import type { ConvSummary, PlansView, TasksView, Topic, UsageView } from '../../link/protocol';

/**
 * Studio 手机 + Pad 融合首页纯数据模型：
 * 1. 从 `UsageView[]` 与运行中会话推导 Workforce 工人排班、体力消耗与撞限休息倒计时；
 * 2. 将计划（Plans）、运行工作流（Running）与待验收任务（In Review）编排为支持胶囊筛选与 Pad 舞台联动的统一清单。
 */

export type WorkerShiftStatus = 'working' | 'ready' | 'resting' | 'offline';

export interface WorkerShiftRow {
  readonly key: string;
  readonly provider: string;
  readonly runtime?: string;
  readonly isDefault: boolean;
  readonly status: WorkerShiftStatus;
  /** 当前最紧配额窗口的已用百分比（0–100）。 */
  readonly usedPct: number;
  /** 最紧窗口标签（如 "5h"、"Week"）。 */
  readonly windowLabel?: string;
  /** 是否进入高负荷区（>= 80% 且未满 100%）。 */
  readonly fatigued: boolean;
  /** 撞限休息时的恢复时间戳（epoch ms）。 */
  readonly resetsAt?: number;
  /** 无窗口计费模型（如 Local）的速度或调用摘要。 */
  readonly meta?: string;
}

export interface WorkforceShiftSummary {
  readonly workingCount: number;
  readonly readyCount: number;
  readonly restingCount: number;
  readonly rows: readonly WorkerShiftRow[];
}

/** 从守护进程发来的用量视图与活跃会话推导工人排班与换班状态。 */
export function deriveWorkforceShift(
  usage: readonly UsageView[],
  running: readonly ConvSummary[],
): WorkforceShiftSummary {
  const activeRuntimes = new Set<string>();
  let anyAnonymousWorking = false;
  for (const c of running) {
    if (c.status !== 'working' && c.status !== 'waiting') continue;
    if (c.harness?.runtime) activeRuntimes.add(c.harness.runtime.toLowerCase());
    else anyAnonymousWorking = true;
  }

  const rows: WorkerShiftRow[] = usage.map((u, idx) => {
    const rt = u.runtime?.toLowerCase();
    const key = rt ? `${rt}:${idx}` : `${u.provider.toLowerCase()}:${idx}`;
    if (u.signedIn === false) {
      return {
        key,
        provider: u.provider,
        ...(u.runtime ? { runtime: u.runtime } : {}),
        isDefault: Boolean(u.isDefault),
        status: 'offline',
        usedPct: 0,
        fatigued: false,
      };
    }

    const exhausted = u.windows.filter((w) => w.pct >= 100);
    const hottest = u.windows.reduce<(typeof u.windows)[number] | undefined>(
      (best, w) => (!best || w.pct > best.pct ? w : best),
      undefined,
    );
    const usedPct = Math.min(100, Math.max(0, Math.round(hottest?.pct ?? 0)));

    if (exhausted.length > 0) {
      const wake = exhausted
        .map((w) => w.resetsAt)
        .filter((t): t is number => typeof t === 'number' && t > 0)
        .sort((a, b) => a - b)[0];
      const hitLabel = exhausted[0]?.label;
      return {
        key,
        provider: u.provider,
        ...(u.runtime ? { runtime: u.runtime } : {}),
        isDefault: Boolean(u.isDefault),
        status: 'resting',
        usedPct: 100,
        ...(hitLabel ? { windowLabel: hitLabel } : {}),
        fatigued: false,
        ...(wake !== undefined ? { resetsAt: wake } : {}),
      };
    }

    const isWorking =
      (rt !== undefined && activeRuntimes.has(rt)) ||
      (Boolean(u.isDefault) && anyAnonymousWorking && activeRuntimes.size === 0);

    const meta =
      !u.windows.length && u.tokensPerSec !== undefined
        ? `${Math.round(u.tokensPerSec)} tok/s`
        : u.week?.runs
          ? `${u.week.runs} ${u.week.runs === 1 ? 'run' : 'runs'} / 7d`
          : undefined;

    return {
      key,
      provider: u.provider,
      ...(u.runtime ? { runtime: u.runtime } : {}),
      isDefault: Boolean(u.isDefault),
      status: isWorking ? 'working' : 'ready',
      usedPct,
      ...(hottest?.label ? { windowLabel: hottest.label } : {}),
      fatigued: usedPct >= 80 && usedPct < 100,
      ...(hottest?.resetsAt !== undefined ? { resetsAt: hottest.resetsAt } : {}),
      ...(meta ? { meta } : {}),
    };
  });

  // 若当前有活跃会话但 usage 为空（如尚未拉到配额），至少计入活跃工作流数。
  const workingFromRows = rows.filter((r) => r.status === 'working').length;
  const liveConvs = running.filter((c) => c.status === 'working').length;
  return {
    workingCount: Math.max(workingFromRows, liveConvs),
    readyCount: rows.filter((r) => r.status === 'ready').length,
    restingCount: rows.filter((r) => r.status === 'resting').length,
    rows,
  };
}

export type StudioFilter = 'all' | 'needs' | 'running' | 'review';

export interface StudioFeedItem {
  readonly key: string;
  readonly kind: 'plan' | 'conv' | 'review';
  readonly title: string;
  readonly subtitle: string;
  /** 跳转完整详情页的路由。 */
  readonly href: string;
  /** 驱动 Pad 右上 7 栏舞台订阅的计划主题（如有）。 */
  readonly planTopic?: Topic;
  /** 驱动 Pad 右上 7 栏舞台与右下 4 栏交付物的会话主题（如有）。 */
  readonly convTopic?: Topic;
  readonly progress?: { readonly done: number; readonly total: number };
  readonly needsYou: boolean;
  readonly inReview: boolean;
  readonly freshOutputs: number;
  readonly agentLabel?: string;
}

/** 聚合计划、活跃会话与待验收任务，供 B+C 融合首页的双列网格与单列流共用。 */
export function buildStudioFeed(opts: {
  readonly plans?: PlansView;
  readonly running: readonly ConvSummary[];
  readonly tasks?: TasksView;
  readonly needTopics: ReadonlySet<string>;
}): StudioFeedItem[] {
  const items: StudioFeedItem[] = [];
  const seenConvTopics = new Set<string>();

  for (const p of opts.plans?.plans ?? []) {
    if (p.state === 'archived' || p.state === 'canceled') continue;
    const planTopic = `plan:${p.id}` as Topic;
    const hasNeed = opts.needTopics.has(planTopic) || (p.topic ? opts.needTopics.has(p.topic) : false);
    const inReview = p.state === 'done' || (p.total > 0 && p.done >= p.total && p.state !== 'running');
    if (p.topic) seenConvTopics.add(p.topic);
    items.push({
      key: planTopic,
      kind: 'plan',
      title: p.title,
      subtitle: hasNeed
        ? `Waiting on you · ${p.done}/${p.total}`
        : p.state === 'draft'
          ? 'Drafting plan'
          : `Plan · ${p.done} of ${p.total} done`,
      href: `/plan/${encodeURIComponent(p.id)}`,
      planTopic,
      ...(p.topic ? { convTopic: p.topic } : {}),
      progress: { done: p.done, total: p.total },
      needsYou: hasNeed,
      inReview,
      freshOutputs: 0,
    });
  }

  for (const c of opts.running) {
    if (seenConvTopics.has(c.topic)) continue;
    const hasNeed = Boolean(c.needsYou) || opts.needTopics.has(c.topic);
    items.push({
      key: c.topic,
      kind: 'conv',
      title: c.title,
      subtitle: [c.project, hasNeed ? 'Needs you' : c.last].filter(Boolean).join(' · ') || 'Working',
      href: `/conv/${encodeURIComponent(c.topic.slice(5))}`,
      convTopic: c.topic,
      needsYou: hasNeed,
      inReview: (c.fresh ?? 0) > 0 && c.status !== 'working',
      freshOutputs: c.fresh ?? 0,
      ...(c.harness?.label ? { agentLabel: c.harness.label } : {}),
    });
  }

  for (const proj of opts.tasks?.projects ?? []) {
    const revGroup = proj.groups.find((g) => g.status === 'in_review');
    for (const t of revGroup?.tasks ?? []) {
      items.push({
        key: t.topic,
        kind: 'review',
        title: t.title,
        subtitle: [proj.name, t.key, 'In review'].filter(Boolean).join(' · '),
        href: `/task/${encodeURIComponent(t.id)}`,
        ...(t.conv ? { convTopic: t.conv } : {}),
        ...(t.checks ? { progress: t.checks } : {}),
        needsYou: false,
        inReview: true,
        freshOutputs: 0,
      });
    }
  }

  return items;
}

export function filterStudioFeed(items: readonly StudioFeedItem[], filter: StudioFilter): StudioFeedItem[] {
  switch (filter) {
    case 'needs':
      return items.filter((i) => i.needsYou);
    case 'running':
      return items.filter((i) => i.kind === 'plan' || i.kind === 'conv');
    case 'review':
      return items.filter((i) => i.inReview || i.freshOutputs > 0);
    case 'all':
    default:
      return [...items];
  }
}

/** 计算所有处于运行中计划的总体完成进度（用于首页右上角圆环指标卡）。 */
export function aggregatePlanProgress(plans: PlansView | undefined): {
  readonly activeCount: number;
  readonly done: number;
  readonly total: number;
  readonly ratio: number;
} {
  const list = (plans?.plans ?? []).filter((p) => p.state === 'running' || p.state === 'draft');
  const done = list.reduce((s, p) => s + p.done, 0);
  const total = list.reduce((s, p) => s + p.total, 0);
  return {
    activeCount: list.length,
    done,
    total,
    ratio: total > 0 ? Math.min(1, Math.max(0, done / total)) : 0,
  };
}
