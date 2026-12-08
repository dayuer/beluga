import type { AgentRef, NamedUsageWindow, ProviderUsage } from '../../protocol.js';

/**
 * 工人配额桶与休息席（RestBench）：
 * 智能体跟工人一样有用量限制，到了上限就下线进休息席，到重置时间自动返岗上线。
 * 精确区分不同配额桶（如 Antigravity 的 Gemini 桶 vs Claude/GPT 桶、Claude 分模型周窗口、Local 不同 endpoint），
 * 避免一个子桶限流误伤同运行时的其他满血模型。浏览器安全。
 */

/** 未提供明确重置时间时的默认冷却休息时长（30 分钟）。 */
export const DEFAULT_REST_MS = 30 * 60_000;
/** 配额窗口达到该百分比时视为耗尽，不再派新活。 */
export const EXHAUSTED_PCT = 100;
/** 配额窗口达到该百分比时开始加疲劳惩罚分，优先把活派给体力更充沛的工人。 */
export const FATIGUE_START_PCT = 80;

/** 返回某个工人运行时所依赖的所有配额桶键（任一桶在休息，该工人即处于休息状态）。 */
export function quotaBucketsOf(agent: Pick<AgentRef, 'runtime' | 'model'>): string[] {
  const rt = agent.runtime;
  const m = (agent.model ?? '').toLowerCase();
  if (rt === 'local') {
    const endpoint = m.split('/')[0] || 'default';
    return [`local:${endpoint}`];
  }
  if (rt === 'antigravity') {
    const group = /\b(claude|opus|sonnet|haiku|gpt|o1|o3|o4)\b/.test(m) ? 'claude-gpt' : 'gemini';
    return ['antigravity', `antigravity:${group}`];
  }
  if (rt === 'claude') {
    const buckets = ['claude'];
    if (/\bfable\b/.test(m)) buckets.push('claude:fable');
    else if (/\bopus\b/.test(m)) buckets.push('claude:opus');
    else if (/\bsonnet\b/.test(m)) buckets.push('claude:sonnet');
    else if (/\bhaiku\b/.test(m)) buckets.push('claude:haiku');
    return buckets;
  }
  return [rt];
}

/** 匹配某个模型对应的 ProviderUsage 具名子窗口（如 Claude 的 "Opus weekly" 或 Antigravity 的 "Gemini Models"）。 */
function matchingWindows(agent: Pick<AgentRef, 'runtime' | 'model'>, windows: readonly NamedUsageWindow[] | undefined): NamedUsageWindow[] {
  if (!windows?.length) return [];
  const m = (agent.model ?? '').toLowerCase();
  if (agent.runtime === 'antigravity') {
    const wantClaudeGpt = /\b(claude|opus|sonnet|haiku|gpt|o1|o3|o4)\b/.test(m);
    return windows.filter((w) => {
      const g = (w.group ?? w.label).toLowerCase();
      return wantClaudeGpt ? /\b(claude|gpt)\b/.test(g) : /\bgemini\b/.test(g);
    });
  }
  if (agent.runtime === 'claude') {
    const family = ['fable', 'opus', 'sonnet', 'haiku'].find((f) => m.includes(f));
    if (!family) return [];
    return windows.filter((w) => w.label.toLowerCase().includes(family));
  }
  return [...windows];
}

/**
 * 当某个工人运行中撞上 `usage_limit` 时，判定应该把哪个配额桶送去休息：
 * - Antigravity：只送它所属的模型组桶（Gemini 满了不影响 Claude/GPT，反之亦然）；
 * - Local：只送该 endpoint 桶；
 * - Claude：若总 5h/周未满而该模型的专属周窗口已满（>= 99%），只送该模型桶，留住其他模型继续干活；否则送整个 `claude`。
 */
export function hitBucketOf(agent: Pick<AgentRef, 'runtime' | 'model'>, usages: readonly ProviderUsage[] = []): string {
  const buckets = quotaBucketsOf(agent);
  if (agent.runtime === 'local') return buckets[0]!;
  if (agent.runtime === 'antigravity') return buckets[1] ?? 'antigravity';
  if (agent.runtime === 'claude' && buckets.length > 1) {
    const u = usages.find((x) => x.agent.runtime === 'claude');
    const subFull = matchingWindows(agent, u?.windows).some((w) => w.pct >= 99);
    const globalFull = (u?.fiveHour?.pct ?? 0) >= 99 || (u?.week?.pct ?? 0) >= 99;
    if (subFull && !globalFull) return buckets[1]!;
  }
  return buckets[0]!;
}

export interface WorkerAvailability {
  /** 是否正在休息席下线休息。 */
  readonly resting: boolean;
  /** 预计睡醒返岗时间（epoch ms）。 */
  readonly until?: number;
  /** 体力消耗百分比（0–100），用于疲劳降权。 */
  readonly usedPct: number;
  /** 疲劳扣分（0 表示精力充沛，越高越倾向让别的工人先上）。 */
  readonly fatiguePenalty: number;
}

/** 内存中的工人休息席：记录因撞限而下线休息的配额桶及其恢复时间，到点自动销假返岗。 */
export class RestBench {
  private readonly buckets = new Map<string, number>();

  /** 将某个配额桶送去休息，直到 `until`（若已在休息，取较晚的恢复时间或更新为最新明确时间）。 */
  rest(bucket: string, until: number): void {
    this.buckets.set(bucket, until);
  }

  /** 将撞限的工人对应的配额桶送去休息，返回恢复时间戳。 */
  restWorker(agent: Pick<AgentRef, 'runtime' | 'model'>, until: number | undefined, usages: readonly ProviderUsage[] = [], now = Date.now()): { readonly bucket: string; readonly until: number } {
    const bucket = hitBucketOf(agent, usages);
    const wakeAt = until && until > now ? until : now + DEFAULT_REST_MS;
    this.rest(bucket, wakeAt);
    return { bucket, until: wakeAt };
  }

  /** 清理已到点睡醒的配额桶，返回该工人若仍在休息时的恢复时间。 */
  restingUntil(agent: Pick<AgentRef, 'runtime' | 'model'>, now = Date.now()): number | undefined {
    let latest: number | undefined;
    for (const b of quotaBucketsOf(agent)) {
      const until = this.buckets.get(b);
      if (until === undefined) continue;
      if (now >= until) {
        this.buckets.delete(b);
        continue;
      }
      if (latest === undefined || until > latest) latest = until;
    }
    return latest;
  }

  /** 当前所有休息中的配额桶快照（清理过期后）。 */
  snapshot(now = Date.now()): ReadonlyMap<string, number> {
    for (const [b, until] of this.buckets) if (now >= until) this.buckets.delete(b);
    return new Map(this.buckets);
  }

  /** 当所有工人都休息时，最早醒来复工的那一个的时间戳。 */
  earliestWake(now = Date.now()): number | undefined {
    let earliest: number | undefined;
    for (const [, until] of this.snapshot(now)) {
      if (earliest === undefined || until < earliest) earliest = until;
    }
    return earliest;
  }

  clear(): void {
    this.buckets.clear();
  }
}

/**
 * 综合休息席记录（Reactive）与实时 ProviderUsage 面板数据（Proactive），判断工人的在岗状态与疲劳度。
 */
export function checkAvailability(
  agent: Pick<AgentRef, 'runtime' | 'model'>,
  usages: readonly ProviderUsage[] = [],
  bench?: RestBench,
  now = Date.now(),
): WorkerAvailability {
  const benchUntil = bench?.restingUntil(agent, now);
  const provider = usages.find((u) => u.agent.runtime === agent.runtime);
  const candidates: Array<{ readonly pct: number; readonly resetsAt?: number }> = [];
  if (provider?.fiveHour) candidates.push(provider.fiveHour);
  if (provider?.week) candidates.push(provider.week);
  for (const w of matchingWindows(agent, provider?.windows)) candidates.push(w);

  let maxPct = 0;
  let quotaUntil: number | undefined;
  for (const w of candidates) {
    // 如果窗口的 resetsAt 已经过了当前时间，说明窗口已重置但面板尚未刷新，不再视为耗尽
    if (w.resetsAt !== undefined && w.resetsAt > 0 && now >= w.resetsAt) continue;
    if (w.pct > maxPct) maxPct = w.pct;
    if (w.pct >= EXHAUSTED_PCT) {
      const reset = w.resetsAt && w.resetsAt > now ? w.resetsAt : now + DEFAULT_REST_MS;
      if (quotaUntil === undefined || reset > quotaUntil) quotaUntil = reset;
    }
  }

  const until = benchUntil && quotaUntil ? Math.max(benchUntil, quotaUntil) : (benchUntil ?? quotaUntil);
  if (until !== undefined && now < until) {
    return { resting: true, until, usedPct: Math.max(maxPct, 100), fatiguePenalty: 1000 };
  }
  const fatiguePenalty = maxPct >= FATIGUE_START_PCT ? Math.round((maxPct - FATIGUE_START_PCT) * 1.5) : 0;
  return { resting: false, usedPct: maxPct, fatiguePenalty };
}
