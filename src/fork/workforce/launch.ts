import type { AgentRef } from '../../protocol.js';
import { usagesOf } from '../../agent/usage.js';
import type { Issue } from '../../core/board/model.js';
import type { BoardWork } from '../../core/board/work.js';
import type { Plans } from '../../core/plans/plans.js';
import type { PlansWork } from '../../core/plans/work.js';
import type { Session } from '../../core/session.js';
import type { Store } from '../../core/store.js';
import { consultSpecialist } from './consult.js';
import { WorkforceDirector } from './director.js';
import { pickWorkerForTask } from './dispatch.js';

/**
 * 在守护进程启动时装配排班工场（Workforce），把看板、计划执行器、看门狗和跨界会诊工具连成一体。
 */

export interface LaunchWorkforceOpts {
  readonly session: Session;
  readonly store: Store;
  readonly plans: Plans;
  readonly boardWork: BoardWork;
  readonly getPlanWork: () => PlansWork | undefined;
  readonly now?: () => number;
}

export function launchWorkforce(opts: LaunchWorkforceOpts): WorkforceDirector {
  const director = new WorkforceDirector({
    store: opts.store,
    plans: opts.plans,
    switchChannel: (channel, agent) => void opts.session.workbench?.setAgent(channel, agent, 'quiet'),
    askClaude: (prompt, channel, echo) => opts.session.askForPlan(prompt, channel, echo),
    verifyDraft: (planId, thenApprove) => void opts.getPlanWork()?.verify(planId, thenApprove).catch(() => undefined),
    fixDraft: (planId) => {
      try {
        opts.getPlanWork()?.fixReview(planId);
      } catch {
        // 状态已变更时跳过
      }
    },
    schedulePilot: () => opts.getPlanWork()?.pilot.schedule(),
    ...(opts.now ? { now: opts.now } : {}),
  });

  const pickForIssue = (issue: Issue): AgentRef | undefined => {
    if (issue.agent || !director.enabled()) return undefined;
    // 若该任务属于某个手动锁死了 builder 的计划，尊重计划的 agent
    if (issue.plan) {
      const plan = opts.plans.get(issue.plan.id);
      if (plan?.agent) return plan.agent;
    }
    const workers = director.workers();
    if (workers.length < 2) return undefined;
    const st = opts.store.getState();
    return pickWorkerForTask(
      {
        title: issue.title,
        labels: issue.labels,
        ...(issue.estimate !== undefined ? { estimate: issue.estimate } : {}),
        priority: issue.priority,
        ...(issue.brief.goal ? { goal: issue.brief.goal } : {}),
        ...(issue.brief.context ? { context: issue.brief.context } : {}),
      },
      {
        workers,
        usages: usagesOf(st.self),
        bench: director.bench,
        now: opts.now?.() ?? Date.now(),
      },
    )?.agent;
  };

  opts.boardWork.setWorkforce({
    pickAgent: pickForIssue,
    consult: (channel, input) =>
      consultSpecialist(
        {
          store: opts.store,
          bench: director.bench,
          agentInChannel: (c) => director.agentInChannel(c),
          cwdOfChannel: (c) => {
            if (!c.startsWith('ws:')) return undefined;
            const id = c.slice(3);
            return opts.store.getState().projects.flatMap((p) => p.workspaces).find((w) => w.id === id)?.path;
          },
          askFallback: (prompt, system, agent) => opts.session.standIn({ prompt, system }, agent),
          ...(opts.now ? { now: opts.now } : {}),
        },
        channel,
        input,
      ),
  });

  return director;
}
