import type { AgentRef } from '../../protocol.js';
import type { RuntimeChoice, RuntimeModel } from '../../shared/agent-runtimes.js';
import type { CostKind, WorkDomain, WorkerProfileOverride, WorkerTier, WorkforceSettings } from './schema.js';

/**
 * 模型画像库：识别每个已接入智能体/模型的能力档位、成本性质、擅长领域和厂商家族。
 * 浏览器安全，不依赖任何 Node 模块。
 */

export type VendorFamily = 'anthropic' | 'openai' | 'google' | 'deepseek' | 'zhipu' | 'moonshot' | 'qwen' | 'other';

export interface WorkerProfile {
  /** 唯一排班键：`runtime:model`（默认模型时为 `runtime:`）。 */
  readonly key: string;
  readonly agent: AgentRef;
  readonly tier: WorkerTier;
  readonly vendor: VendorFamily;
  readonly costKind: CostKind;
  /** 0（免费）到 10（最昂贵或配额最稀缺）。 */
  readonly costWeight: number;
  readonly domains: readonly WorkDomain[];
  /** 是否支持读取图片/截图进行视觉验证。 */
  readonly promptImages: boolean;
}

export const workerKeyOf = (agent: Pick<AgentRef, 'runtime' | 'model'>): string => `${agent.runtime}:${agent.model ?? ''}`;

/** 根据 runtime 与模型名识别底层厂商家族，用于异构审查与交叉会审避开同源盲区。 */
export function inferVendor(runtime: string, model = ''): VendorFamily {
  const s = `${runtime} ${model}`.toLowerCase();
  if (/\b(claude|opus|sonnet|haiku|fable|anthropic)\b/.test(s)) return 'anthropic';
  if (/\b(gpt|o1|o3|o4|codex|openai)\b/.test(s)) return 'openai';
  if (/\b(gemini|antigravity|google|carbon|gemma)\b/.test(s)) return 'google';
  if (/\bdeepseek\b/.test(s)) return 'deepseek';
  if (/\b(glm|zhipu|bigmodel)\b/.test(s)) return 'zhipu';
  if (/\b(kimi|moonshot)\b/.test(s)) return 'moonshot';
  if (/\b(qwen|tongyi|dashscope)\b/.test(s)) return 'qwen';
  return 'other';
}

interface InferredTraits {
  readonly tier: WorkerTier;
  readonly costKind: CostKind;
  readonly costWeight: number;
  readonly domains: readonly WorkDomain[];
}

/** 根据运行时和模型标识推断默认档位、成本和擅长领域。 */
export function inferTraits(runtime: string, model = '', description = ''): InferredTraits {
  const m = model.toLowerCase();
  const all = `${runtime} ${m} ${description.toLowerCase()}`;
  const isOllama = runtime === 'local' && (m.startsWith('ollama/') || /\bollama\b|\bfree\b/.test(all));
  const baseCostKind: CostKind = isOllama ? 'free' : runtime === 'local' || runtime === 'opencode' ? 'metered' : 'subscription';

  // 1. Frontier 旗舰推理与架构档
  if (/\b(opus|fable|o3(?!-mini)|gpt-5(?:\.\d+)?-pro|gemini-[\d.]+-pro|ultra|deep-?think|carbon)\b/.test(all)) {
    const vendor = inferVendor(runtime, model);
    const domains: WorkDomain[] =
      vendor === 'google' || vendor === 'anthropic'
        ? ['architecture', 'backend', 'ui', 'review']
        : ['architecture', 'backend', 'review', 'testing'];
    return {
      tier: 'frontier',
      costKind: baseCostKind,
      costWeight: isOllama ? 0 : baseCostKind === 'metered' ? 8 : 7,
      domains,
    };
  }

  // 2. Fast 高速低成本档
  if (/\b(haiku|flash|mini|nano|lite|instant|turbo|small|7b|8b|14b)\b/.test(all)) {
    return {
      tier: 'fast',
      costKind: baseCostKind,
      costWeight: isOllama ? 0 : baseCostKind === 'metered' ? 1 : 2,
      domains: /\b(gemini|claude|ui)\b/.test(all) ? ['testing', 'docs', 'ui', 'backend'] : ['testing', 'docs', 'backend'],
    };
  }

  // 3. Workhorse 主力研发档（Sonnet、Codex、GPT-5、GLM、DeepSeek、Kimi、Qwen 等）
  if (runtime === 'codex' || /\bcodex\b/.test(m)) {
    return {
      tier: 'workhorse',
      costKind: baseCostKind,
      costWeight: isOllama ? 0 : 4,
      domains: ['backend', 'review', 'testing', 'architecture'],
    };
  }
  if (/\b(glm|deepseek|kimi|qwen)\b/.test(all)) {
    return {
      tier: 'workhorse',
      costKind: baseCostKind,
      costWeight: isOllama ? 0 : 2,
      domains: ['backend', 'testing', 'docs', 'ui'],
    };
  }
  if (/\b(sonnet|claude)\b/.test(all) || runtime === 'claude') {
    // Claude 默认未带模型后缀时按主力 Sonnet 对待
    return {
      tier: 'workhorse',
      costKind: baseCostKind,
      costWeight: isOllama ? 0 : 4,
      domains: ['ui', 'backend', 'architecture', 'testing', 'docs'],
    };
  }
  if (runtime === 'antigravity' || /\bgemini\b/.test(all)) {
    return {
      tier: 'workhorse',
      costKind: baseCostKind,
      costWeight: isOllama ? 0 : 3,
      domains: ['ui', 'backend', 'testing', 'docs', 'review'],
    };
  }
  return {
    tier: isOllama ? 'fast' : 'workhorse',
    costKind: baseCostKind,
    costWeight: isOllama ? 0 : 3,
    domains: ['backend', 'testing', 'docs'],
  };
}

/** 合并内置画像与用户的自定义覆盖项；若被禁用则返回 undefined。 */
export function buildWorkerProfile(
  agent: AgentRef,
  opts: { readonly description?: string; readonly override?: WorkerProfileOverride } = {},
): WorkerProfile | undefined {
  if (opts.override?.enabled === false) return undefined;
  const key = workerKeyOf(agent);
  const base = inferTraits(agent.runtime, agent.model, opts.description);
  return {
    key,
    agent,
    tier: opts.override?.tier ?? base.tier,
    vendor: inferVendor(agent.runtime, agent.model),
    costKind: opts.override?.costKind ?? base.costKind,
    costWeight: opts.override?.costWeight ?? base.costWeight,
    domains: opts.override?.domains?.length ? opts.override.domains : base.domains,
    promptImages: true,
  };
}

/**
 * 从本机当前的 runtimes 与 Claude models 列表收集全部就绪的在编工人画像。
 * 不可用的 runtime 和带 `why`（离线 endpoint）的模型会被自动跳过。
 */
export function collectWorkers(
  runtimes: readonly RuntimeChoice[] | undefined,
  claudeModels: readonly RuntimeModel[] = [],
  settings?: WorkforceSettings,
): WorkerProfile[] {
  if (!runtimes?.length) return [];
  const overrides = settings?.profiles ?? {};
  const out: WorkerProfile[] = [];
  const seen = new Set<string>();

  const push = (agent: AgentRef, description?: string): void => {
    const key = workerKeyOf(agent);
    if (seen.has(key)) return;
    seen.add(key);
    const override = overrides[key] ?? (agent.model ? undefined : overrides[agent.runtime]);
    const profile = buildWorkerProfile(agent, { ...(description ? { description } : {}), ...(override ? { override } : {}) });
    if (profile) out.push(profile);
  };

  for (const rt of runtimes) {
    if (!rt.available) continue;
    const models = rt.id === 'claude' && (!rt.models || !rt.models.length) ? claudeModels : (rt.models ?? []);
    const usable = models.filter((m) => !m.why);
    if (!usable.length) {
      // 没有枚举出子模型的运行时（如部分自定义 ACP 或默认登录态），作为一个默认工人入编
      if (rt.id !== 'local') push({ runtime: rt.id, label: rt.label });
      continue;
    }
    for (const m of usable) {
      // value === '' 代表运行时默认模型：如果已经有具名模型（如 opus/sonnet/haiku），不重复塞入空别名
      if (!m.value && usable.some((x) => Boolean(x.value))) continue;
      push({ runtime: rt.id, label: rt.label, ...(m.value ? { model: m.value } : {}) }, `${m.label} ${m.description}`);
    }
  }
  return out;
}
