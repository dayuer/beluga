import type { AgentRef, ProviderUsage } from '../../protocol.js';
import type { Priority } from '../../core/board/model.js';
import type { PlanRole } from '../../core/plans/model.js';
import type { RestBench } from './bench.js';
import { checkAvailability } from './bench.js';
import { type VendorFamily, type WorkerProfile, inferVendor, workerKeyOf } from './profiles.js';
import type { WorkDomain, WorkerTier } from './schema.js';

/**
 * 任务性质识别与工人排班分派器（纯函数，浏览器安全）。
 * 根据任务的涉及文件（touches）、标签、估点、优先级和文本特征，匹配最合适且在岗的智能体工人。
 */

export interface TaskLike {
  readonly title?: string;
  readonly goal?: string;
  readonly context?: string;
  readonly acceptance?: readonly string[];
  readonly touches?: readonly string[];
  readonly labels?: readonly string[];
  readonly estimate?: number;
  readonly priority?: Priority;
}

export interface TaskDemand {
  readonly tier: WorkerTier;
  readonly domains: readonly WorkDomain[];
  readonly needsImages: boolean;
}

/** 从任务的元数据与描述中自动推断所需的档位、领域专长和视觉要求（零人工配置即可工作）。 */
export function classifyTask(task: TaskLike): TaskDemand {
  const domains = new Set<WorkDomain>();
  const touches = task.touches ?? [];
  const labels = (task.labels ?? []).map((l) => l.toLowerCase());
  const text = [task.title ?? '', task.goal ?? '', task.context ?? '', ...(task.acceptance ?? [])].join(' ').toLowerCase();

  for (const file of touches) {
    const f = file.toLowerCase();
    if (/\.(css|scss|less|tsx|jsx|svg|html)$/.test(f) || /(?:^|\/)(?:packages\/mac|packages\/companion|ui|views|components|dialogs|styles)\//.test(f)) {
      domains.add('ui');
    }
    if (/\.(rs|sql|proto)$/.test(f) || /(?:^|\/)(?:src\/core|src\/agent|src\/net|src\/daemon|src\/ipc|src\/workspaces|src-tauri)\//.test(f)) {
      domains.add('backend');
    }
    if (/\.(test|spec)\.[jt]sx?$/.test(f) || /(?:^|\/)(?:tests|e2e|__tests__)\//.test(f)) {
      domains.add('testing');
    }
    if (/\.md$/.test(f) || /(?:^|\/)docs\//.test(f)) {
      domains.add('docs');
    }
  }

  for (const l of labels) {
    if (/\b(ui|ux|design|css|mac|frontend|companion)\b/.test(l)) domains.add('ui');
    if (/\b(arch|architecture|spec|protocol|design-doc)\b/.test(l)) domains.add('architecture');
    if (/\b(backend|core|rust|net|api|db|daemon|perf)\b/.test(l)) domains.add('backend');
    if (/\b(review|security|audit)\b/.test(l)) domains.add('review');
    if (/\b(test|qa|e2e|flake)\b/.test(l)) domains.add('testing');
    if (/\b(doc|docs|readme|i18n)\b/.test(l)) domains.add('docs');
  }

  if (!domains.size) {
    if (/\b(css|layout|button|sheet|menu|modal|theme|icon|screen|样式|界面|组件|弹窗|侧栏|画布)\b/.test(text)) domains.add('ui');
    if (/\b(architecture|protocol|schema|merkle|dag|crdt|state machine|架构|协议|状态机|设计稿)\b/.test(text)) domains.add('architecture');
    if (/\b(audit|security|review|vulnerability|审查|安全|漏洞)\b/.test(text)) domains.add('review');
    if (/\b(unit test|vitest|playwright|e2e|测试|用例)\b/.test(text)) domains.add('testing');
    if (/\b(readme|documentation|changelog|文档|说明)\b/.test(text)) domains.add('docs');
    if (!domains.size) domains.add('backend');
  }

  // 复杂度档位判定
  const hardLabel = labels.some((l) => /\b(hard|complex|architecture|security|critical)\b/.test(l));
  const hardWords = /\b(race condition|deadlock|cryptograph|merkle|crdt|concurrency|refactor.*architecture|死锁|并发冲突|核心重构|跨模块架构)\b/.test(text);
  const easyOnly = (domains.size === 1 && (domains.has('docs') || domains.has('testing'))) && (task.estimate ?? 2) <= 1;

  let tier: WorkerTier = 'workhorse';
  if ((task.estimate !== undefined && task.estimate >= 5) || task.priority === 'urgent' || hardLabel || hardWords || domains.has('architecture')) {
    tier = 'frontier';
  } else if (easyOnly || (task.estimate === 1 && task.priority === 'low')) {
    tier = 'fast';
  }

  const needsImages = /\b(screenshot|visual|pixel|look at.*image|截图|走查|视觉对比)\b/.test(text);
  return { tier, domains: [...domains], needsImages };
}

export interface DispatchContext {
  readonly workers: readonly WorkerProfile[];
  readonly usages?: readonly ProviderUsage[];
  readonly bench?: RestBench;
  readonly now?: number;
  /** 当前会话正在使用的模型（同一里程碑 worktree 内若分差不大则保留上下文，减少无谓切换）。 */
  readonly currentAgent?: AgentRef;
  /** 希望避开的厂商家族（用于审查/交叉会审/跨界会诊，优先选异构模型）。 */
  readonly preferDifferentVendorFrom?: AgentRef;
  /** 排除特定的工人键（如刚停滞失败、需要换人或升档时排除原工人）。 */
  readonly excludeKeys?: ReadonlySet<string>;
  /** 强制升档（任务卡壳或验收不过时，优先选 frontier 档）。 */
  readonly escalate?: boolean;
}

const TIER_RANK: Readonly<Record<WorkerTier, number>> = { fast: 1, workhorse: 2, frontier: 3 };

/** 计算单个在岗工人对特定任务需求的匹配总分（休息中的工人返回 -Infinity）。 */
export function scoreWorker(worker: WorkerProfile, demand: TaskDemand, ctx: DispatchContext): number {
  if (ctx.excludeKeys?.has(worker.key)) return Number.NEGATIVE_INFINITY;
  if (demand.needsImages && !worker.promptImages) return Number.NEGATIVE_INFINITY;

  const avail = checkAvailability(worker.agent, ctx.usages, ctx.bench, ctx.now);
  if (avail.resting) return Number.NEGATIVE_INFINITY;

  const targetTier: WorkerTier = ctx.escalate ? 'frontier' : demand.tier;
  const wRank = TIER_RANK[worker.tier];
  const tRank = TIER_RANK[targetTier];

  // 1. 档位匹配分：能力刚好匹配最高，杀鸡用牛刀扣成本分，能力不足在复杂任务上重罚
  let tierScore = 0;
  if (wRank === tRank) tierScore = 40;
  else if (wRank > tRank) tierScore = 32 - (wRank - tRank) * 6; // 超配可用，但让位于同档高性价比模型
  else tierScore = 40 - (tRank - wRank) * 28; // 低配接高难任务重扣分，仅在强模型全休息时兜底

  // 2. 擅长领域命中分（按主次位置加权）
  let domainScore = 0;
  for (const d of demand.domains) {
    const idx = worker.domains.indexOf(d);
    if (idx === 0) domainScore += 22;
    else if (idx === 1) domainScore += 16;
    else if (idx > 1) domainScore += 10;
  }
  if (demand.domains.length > 1) domainScore = Math.round(domainScore / Math.sqrt(demand.domains.length));

  // 3. 成本敏感度：简单/常规任务奖励低成本工人；高难或升档任务弱化成本权重，确保质量优先
  const costFactor = targetTier === 'fast' ? 3.0 : targetTier === 'workhorse' ? 1.5 : 0.5;
  const costPenalty = Math.round(worker.costWeight * costFactor);

  // 4. 上下文连续性加分：同一 worktree 里若当前工人本就能很好胜任，不折腾切换
  const continuityBonus =
    !ctx.escalate && ctx.currentAgent && workerKeyOf(ctx.currentAgent) === worker.key && wRank >= tRank ? 8 : 0;

  // 5. 异构模型加分：用于 Checker / Reviewer / 专家会诊，优先选不同模型家族
  let diversityBonus = 0;
  if (ctx.preferDifferentVendorFrom) {
    const otherVendor: VendorFamily = inferVendor(ctx.preferDifferentVendorFrom.runtime, ctx.preferDifferentVendorFrom.model);
    if (worker.vendor !== otherVendor) diversityBonus = 28;
    else if (workerKeyOf(ctx.preferDifferentVendorFrom) !== worker.key) diversityBonus = 8;
  }

  return tierScore + domainScore - costPenalty - avail.fatiguePenalty + continuityBonus + diversityBonus;
}

/** 为具体任务挑选最佳在岗工人。所有工人都下线休息时返回 undefined。 */
export function pickWorkerForTask(task: TaskLike, ctx: DispatchContext): WorkerProfile | undefined {
  const demand = classifyTask(task);
  return pickWorkerForDemand(demand, ctx);
}

/** 按明确需求挑选得分最高的在岗工人。 */
export function pickWorkerForDemand(demand: TaskDemand, ctx: DispatchContext): WorkerProfile | undefined {
  let best: WorkerProfile | undefined;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const w of ctx.workers) {
    const s = scoreWorker(w, demand, ctx);
    if (s > bestScore) {
      bestScore = s;
      best = w;
    }
  }
  return best;
}

/**
 * 为计划的三大岗位（planner / builder / checker）挑选默认在岗工人：
 * - planner：frontier + architecture
 * - builder：workhorse + backend/ui
 * - checker：workhorse/frontier + review，且优先与 builder/planner 异构家族
 */
export function pickWorkerForRole(role: PlanRole, ctx: DispatchContext): WorkerProfile | undefined {
  if (role === 'planner') {
    return pickWorkerForDemand({ tier: 'frontier', domains: ['architecture', 'backend'], needsImages: false }, ctx);
  }
  if (role === 'checker') {
    return pickWorkerForDemand({ tier: 'workhorse', domains: ['review', 'testing'], needsImages: false }, ctx);
  }
  return pickWorkerForDemand({ tier: 'workhorse', domains: ['backend', 'ui'], needsImages: false }, ctx);
}
