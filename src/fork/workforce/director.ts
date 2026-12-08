import { CLAUDE_AGENT, type AgentRef } from '../../protocol.js';
import { usagesOf } from '../../agent/usage.js';
import type { Plans } from '../../core/plans/plans.js';
import type { Plan, PlanMilestone, PlanRole } from '../../core/plans/model.js';
import { reviewState, roleAgent } from '../../core/plans/model.js';
import type { MilestoneView, TaskView } from '../../core/plans/progress.js';
import { liveFrom } from '../../core/plans/progress.js';
import { workspaceAgent } from '../../core/plans/task-agent.js';
import type { RunInfo } from '../../core/plans/watchdog.js';
import type { Action, Store } from '../../core/store.js';
import { agentName } from '../../shared/agent-label.js';
import { CONTINUE_PROMPT, decodeFailure, resetFromText, resetWords } from '../../shared/run-failure.js';
import { RestBench } from './bench.js';
import { pickWorkerForRole, pickWorkerForTask } from './dispatch.js';
import { collectWorkers, type WorkerProfile, workerKeyOf } from './profiles.js';
import type { WorkforceOnLimit, WorkforcePilot, WorkforceRoles } from './types.js';

/**
 * 流水线排班总调度器（WorkforceDirector）：
 * 统一管理在编工人的任务分派、里程碑内专长接力、全岗位（Builder / Planner / Checker / Reviewer）限额下线休息与替补顶班、
 * 新计划初稿异构交叉会审以及疑难任务自动升档。
 */

const WS = 'ws:';

export interface WorkforceDirectorDeps {
  readonly store: Store;
  readonly plans: Plans;
  /** 静默切换会话的运行智能体（跨 runtime 时由 workbench 自动挂载最近对话交接）。 */
  readonly switchChannel: (channel: string, agent: AgentRef) => void;
  /** 向指定会话发送提示词驱动新一轮运行。 */
  readonly askClaude: (prompt: string, channel: string, echo: boolean) => string | void;
  /** 触发草稿审查（异构交叉会审）与打回修改。 */
  readonly verifyDraft?: (planId: string, thenApprove: boolean) => void;
  readonly fixDraft?: (planId: string) => void;
  /** 重新调度 pilot（例如 Checker 撞限换人后重开一轮检查）。 */
  readonly schedulePilot?: () => void;
  readonly now?: () => number;
}

export class WorkforceDirector implements WorkforcePilot, WorkforceRoles {
  readonly bench = new RestBench();
  readonly onLimit: WorkforceOnLimit;
  /** 已处理过限额换班的请求 ID，防止重复触发。 */
  private readonly handledLimits = new Set<string>();
  /** 已自动发起过初稿异构会审的计划 ID（每个新计划自动发起一次初稿审查，最多自动打回修正一轮）。 */
  private readonly autoReviewed = new Set<string>();
  private readonly autoFixed = new Set<string>();
  /** 记录每个里程碑验收失败次数，连续失败时触发升档。 */
  private readonly failedChecks = new Map<string, { readonly at: number; readonly count: number }>();
  private readonly off: () => void;

  constructor(private readonly deps: WorkforceDirectorDeps) {
    this.onLimit = {
      task: (plan, task, channel, until, run, wake) => this.shiftTaskOnLimit(plan, task, channel, until, run, wake),
      home: (plan, run, until, markResumed) => this.shiftHomeOnLimit(plan, run, until, markResumed),
    };
    this.off = deps.store.onAction((a) => this.onAction(a));
  }

  stop(): void {
    this.off();
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  /** 当前是否开启排班工场（默认开启）。 */
  enabled(): boolean {
    return this.deps.store.getState().prefs.workforce?.enabled !== false;
  }

  /** 收集当前本机全部可用工人画像。 */
  workers(): WorkerProfile[] {
    const st = this.deps.store.getState();
    return collectWorkers(st.runtimes, st.models, st.prefs.workforce);
  }

  /** 查询会话当前正在运行的智能体（未显式设置时回退到项目/全局默认智能体）。 */
  agentInChannel(channel: string): AgentRef {
    const st = this.deps.store.getState();
    if (channel.startsWith(WS)) {
      const id = channel.slice(WS.length);
      for (const p of st.projects) {
        const w = p.workspaces.find((x) => x.id === id);
        if (w) {
          const own = workspaceAgent(w);
          if (own) return own;
          const projAgent = st.prefs.projectAgents?.[p.name];
          if (projAgent) return projAgent;
        }
      }
    }
    return st.prefs.defaultAgent ?? CLAUDE_AGENT;
  }

  private sameWorker(a: AgentRef | undefined, b: AgentRef | undefined): boolean {
    if (!a || !b) return false;
    return workerKeyOf(a) === workerKeyOf(b);
  }

  // ------------------------------------------------------------------ 1. 岗位与任务分派

  /** 为计划的 planner / builder / checker / reviewer 挑选在岗工人（手选的永远优先）。 */
  role(plan: Plan, role: PlanRole, milestone?: PlanMilestone): AgentRef | undefined {
    const explicit = roleAgent(plan, role);
    if (explicit) return explicit;
    if (!this.enabled()) return undefined;
    const workers = this.workers();
    if (workers.length < 2) return undefined;
    const st = this.deps.store.getState();
    const usages = usagesOf(st.self);
    const now = this.now();

    // Checker 优先与实际写代码的里程碑工人（或 Planner）选不同模型家族，实现异构交叉验收
    let avoid: AgentRef | undefined;
    if (role === 'checker') {
      const mWorktree = milestone ? plan.runs[milestone.id]?.agent?.worktree : undefined;
      avoid = mWorktree ? this.agentInChannel(`${WS}${mWorktree}`) : this.agentInChannel(plan.home);
    }
    return pickWorkerForRole(role, {
      workers,
      usages,
      bench: this.bench,
      now,
      ...(avoid ? { preferDifferentVendorFrom: avoid } : {}),
    })?.agent;
  }

  /** 里程碑启动第一个任务时挑选最契合该任务性质的在岗工人。 */
  forStart(plan: Plan, first: TaskView, milestone: MilestoneView): AgentRef | undefined {
    if (plan.agent || first.issue?.agent || !this.enabled()) return undefined;
    const workers = this.workers();
    if (workers.length < 2) return undefined;
    const st = this.deps.store.getState();
    const fails = this.failedChecks.get(`${plan.id}:${milestone.milestone.id}`)?.count ?? 0;
    return pickWorkerForTask(first.task, {
      workers,
      usages: usagesOf(st.self),
      bench: this.bench,
      now: this.now(),
      escalate: fails >= 1,
    })?.agent;
  }

  /** 同一里程碑推进到下一个任务前：若新任务适合另一位专长工人（或原工人已疲劳/休息），自动接力切换。 */
  beforeNext(plan: Plan, milestone: MilestoneView, ready: readonly TaskView[], channel: string): void {
    const nextTask = ready[0];
    if (!nextTask || plan.agent || !this.enabled()) return;
    const explicit = nextTask.issue?.agent;
    const current = this.agentInChannel(channel);
    if (explicit) {
      if (!this.sameWorker(current, explicit)) this.deps.switchChannel(channel, explicit);
      return;
    }
    const workers = this.workers();
    if (workers.length < 2) return;
    const st = this.deps.store.getState();
    const fails = this.failedChecks.get(`${plan.id}:${milestone.milestone.id}`)?.count ?? 0;
    const picked = pickWorkerForTask(nextTask.task, {
      workers,
      usages: usagesOf(st.self),
      bench: this.bench,
      now: this.now(),
      currentAgent: current,
      escalate: fails >= 1,
    });
    if (!picked || this.sameWorker(current, picked.agent)) return;
    this.deps.switchChannel(channel, picked.agent);
    const key = nextTask.issue?.key ?? nextTask.task.id;
    this.deps.plans.note(
      plan.id,
      'note',
      `switched “${milestone.milestone.title}” from ${agentName(current, { model: true })} to ${agentName(picked.agent, { model: true })} for ${key}`,
      { kind: 'beluga' },
    );
  }

  // ------------------------------------------------------------------ 2. 到限下线休息与秒级顶班

  private shiftTaskOnLimit(plan: Plan, task: TaskView, channel: string, until: number, run: RunInfo, wake: (note: string) => void): boolean {
    if (!this.enabled() || this.handledLimits.has(run.requestId)) return false;
    const st = this.deps.store.getState();
    const usages = usagesOf(st.self);
    const now = this.now();
    const current = this.agentInChannel(channel);
    const rested = this.bench.restWorker(current, until, usages, now);

    const workers = this.workers();
    const next = pickWorkerForTask(task.task, {
      workers,
      usages,
      bench: this.bench,
      now,
      excludeKeys: new Set([workerKeyOf(current)]),
    });
    if (!next) return false;

    this.handledLimits.add(run.requestId);
    this.deps.switchChannel(channel, next.agent);
    const fromName = agentName(current, { model: true });
    const toName = agentName(next.agent, { model: true });
    const key = task.issue?.key ?? task.task.id;
    const resetText = resetWords(rested.until, now);
    wake(`${fromName} hit its usage limit (resting until ${resetText}): handed ${key} over to ${toName}`);
    return true;
  }

  private shiftHomeOnLimit(plan: Plan, run: RunInfo, until: number, markResumed: () => void): boolean {
    if (!this.enabled() || this.handledLimits.has(run.requestId)) return false;
    const st = this.deps.store.getState();
    const usages = usagesOf(st.self);
    const now = this.now();
    const current = this.agentInChannel(plan.home);
    const rested = this.bench.restWorker(current, until, usages, now);

    const next = pickWorkerForRole('planner', {
      workers: this.workers(),
      usages,
      bench: this.bench,
      now,
      excludeKeys: new Set([workerKeyOf(current)]),
    });
    if (!next) return false;

    this.handledLimits.add(run.requestId);
    markResumed();
    this.deps.switchChannel(plan.home, next.agent);
    const fromName = agentName(current, { model: true });
    const toName = agentName(next.agent, { model: true });
    this.deps.plans.note(
      plan.id,
      'note',
      `${fromName} hit its usage limit (resting until ${resetWords(rested.until, now)}): ${toName} took over as the plan’s head agent`,
      { kind: 'beluga' },
    );
    this.deps.askClaude(CONTINUE_PROMPT, plan.home, false);
    return true;
  }

  // ------------------------------------------------------------------ 3. 监听 Checker / Reviewer 撞限与初稿异构交叉会审

  private onAction(action: Action): void {
    if (!this.enabled()) return;
    if (action.type === 'plan_put') {
      this.trackCheckFailures(action.plan);
      return;
    }
    if (action.type === 'agent_event' && action.channel) {
      this.onAgentEvent(action.channel);
    }
  }

  /** 记录里程碑连续验收失败次数，驱动后续修复任务自动升档到 frontier 强模型。 */
  private trackCheckFailures(plan: Plan): void {
    for (const [mId, run] of Object.entries(plan.runs)) {
      const check = run?.check;
      if (!check) continue;
      const key = `${plan.id}:${mId}`;
      const prev = this.failedChecks.get(key);
      if (check.verdict === 'pass') {
        this.failedChecks.delete(key);
      } else if (!prev || prev.at < check.at) {
        this.failedChecks.set(key, { at: check.at, count: (prev?.count ?? 0) + 1 });
      }
    }
  }

  private onAgentEvent(channel: string): void {
    const st = this.deps.store.getState();
    if (liveFrom(st).busy(channel)) return;

    const lastAgentItem = [...st.log].reverse().find((l) => l.type === 'agent' && l.channel === channel);
    if (!lastAgentItem || lastAgentItem.type !== 'agent') return;

    // 3a. 检查是否是 Checker 或 Draft Reviewer 撞上了用量限制 -> 立即换在岗异构审查员重跑
    const failure = lastAgentItem.status === 'error' ? decodeFailure(lastAgentItem.text) : undefined;
    if (failure?.kind === 'usage_limit' && !this.handledLimits.has(lastAgentItem.requestId)) {
      if (this.shiftCheckerOrReviewerOnLimit(channel, lastAgentItem.requestId, failure.resetsAt ?? resetFromText(failure.detail, this.now()))) {
        return;
      }
    }

    // 3b. 新计划写出初稿且 Planner 回合正常结束时 -> 自动触发异构模型交叉会审（Cross-Review）
    if (lastAgentItem.status === 'done') {
      this.maybeCrossReviewDraft(channel);
    }
  }

  private shiftCheckerOrReviewerOnLimit(channel: string, requestId: string, until: number | undefined): boolean {
    if (!channel.startsWith(WS)) return false;
    const wsId = channel.slice(WS.length);
    const st = this.deps.store.getState();
    const usages = usagesOf(st.self);
    const now = this.now();

    for (const plan of this.deps.plans.list()) {
      if (plan.paused || plan.movedTo) continue;

      // 里程碑 Checker 撞限
      for (const m of plan.body?.milestones ?? []) {
        const run = plan.runs[m.id];
        if (run?.checker === wsId && run.checkAsked !== undefined && (!run.check || run.check.at < run.checkAsked)) {
          const current = this.agentInChannel(channel);
          const rested = this.bench.restWorker(current, until, usages, now);
          const mWorktree = run.agent?.worktree;
          const avoid = mWorktree ? this.agentInChannel(`${WS}${mWorktree}`) : this.agentInChannel(plan.home);
          const next = pickWorkerForRole('checker', {
            workers: this.workers(),
            usages,
            bench: this.bench,
            now,
            preferDifferentVendorFrom: avoid,
            excludeKeys: new Set([workerKeyOf(current)]),
          });
          if (!next) return false;
          this.handledLimits.add(requestId);
          this.deps.switchChannel(channel, next.agent);
          this.deps.plans.newRound(plan.id, m.id);
          this.deps.plans.note(
            plan.id,
            'note',
            `checker ${agentName(current, { model: true })} hit its usage limit (resting until ${resetWords(rested.until, now)}): ${agentName(next.agent, { model: true })} took over the check of “${m.title}”`,
            { kind: 'beluga' },
          );
          this.deps.schedulePilot?.();
          return true;
        }
      }

      // 草稿 Reviewer 撞限
      if (plan.review?.chat === wsId && plan.review.state === 'reviewing') {
        const current = this.agentInChannel(channel);
        const rested = this.bench.restWorker(current, until, usages, now);
        const avoid = this.agentInChannel(plan.home);
        const next = pickWorkerForRole('checker', {
          workers: this.workers(),
          usages,
          bench: this.bench,
          now,
          preferDifferentVendorFrom: avoid,
          excludeKeys: new Set([workerKeyOf(current)]),
        });
        if (!next || !this.deps.verifyDraft) return false;
        this.handledLimits.add(requestId);
        this.deps.switchChannel(channel, next.agent);
        this.deps.plans.setReview(plan.id, { ...plan.review, state: 'failed' });
        this.deps.plans.note(
          plan.id,
          'note',
          `reviewer ${agentName(current, { model: true })} hit its usage limit (resting until ${resetWords(rested.until, now)}): ${agentName(next.agent, { model: true })} took over verifying the draft`,
          { kind: 'beluga' },
        );
        this.deps.verifyDraft(plan.id, Boolean(plan.review.thenApprove));
        return true;
      }
    }
    return false;
  }

  /**
   * 协商节点一（初稿异构交叉会审）：
   * 1. 当 Planner 完成首版计划草稿时，若本机存在另一名在岗审查工人且开启了 crossReview，自动启动独立审查；
   * 2. 当审查完成且发现具体问题时，若处于 Autopilot 且尚未自动打回过，自动将审查意见发回给 Planner 修改收敛（最多 1 次）。
   */
  private maybeCrossReviewDraft(channel: string): void {
    const st = this.deps.store.getState();
    if (st.prefs.workforce?.crossReview === false) return;
    const workers = this.workers();
    if (workers.length < 2) return;

    for (const plan of this.deps.plans.list()) {
      if (plan.status !== 'draft' || !plan.draft || plan.movedTo) continue;

      // Planner 刚写完首版草稿 -> 触发异构审查
      if (plan.home === channel && !plan.review && !this.autoReviewed.has(plan.id) && this.deps.verifyDraft) {
        const plannerAgent = this.agentInChannel(plan.home);
        const reviewer = pickWorkerForRole('checker', {
          workers,
          usages: usagesOf(st.self),
          bench: this.bench,
          now: this.now(),
          preferDifferentVendorFrom: plannerAgent,
          excludeKeys: new Set([workerKeyOf(plannerAgent)]),
        });
        if (!reviewer) continue;
        this.autoReviewed.add(plan.id);
        this.deps.verifyDraft(plan.id, plan.autonomy === 'autopilot');
        continue;
      }

      // 异构 Reviewer 刚完成审查且发现了 findings -> Autopilot 下自动打回给 Planner 协商修正一次
      if (
        plan.review?.chat &&
        `${WS}${plan.review.chat}` === channel &&
        reviewState(plan) === 'findings' &&
        plan.autonomy === 'autopilot' &&
        !this.autoFixed.has(plan.id) &&
        this.deps.fixDraft
      ) {
        this.autoFixed.add(plan.id);
        this.deps.fixDraft(plan.id);
      }
    }
  }
}
