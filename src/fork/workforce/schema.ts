import { z } from 'zod';

/**
 * 智能体排班与协作工场（Workforce）的设置结构。
 * 纯数据与 zod 校验，浏览器安全（Mac 端、手机端与守护进程共用）。
 */

export const WORKER_TIERS = ['frontier', 'workhorse', 'fast'] as const;
export type WorkerTier = (typeof WORKER_TIERS)[number];

export const WORK_DOMAINS = ['architecture', 'backend', 'ui', 'review', 'testing', 'docs'] as const;
export type WorkDomain = (typeof WORK_DOMAINS)[number];

export const COST_KINDS = ['free', 'subscription', 'metered'] as const;
export type CostKind = (typeof COST_KINDS)[number];

/** 用户对单个模型（键为 `runtime:model` 或 `runtime:`）的画像覆盖。 */
export const WorkerProfileOverride = z.object({
  enabled: z.boolean().optional(),
  tier: z.enum(WORKER_TIERS).optional(),
  costKind: z.enum(COST_KINDS).optional(),
  /** 相对成本权重（0 为免费，1–3 低成本，4–6 中等，7–10 昂贵/稀缺配额）。 */
  costWeight: z.number().min(0).max(10).optional(),
  domains: z.array(z.enum(WORK_DOMAINS)).max(WORK_DOMAINS.length).optional(),
});
export type WorkerProfileOverride = z.infer<typeof WorkerProfileOverride>;

/** 排班工场全局设置，保存在 settings.json 的 `workforce` 字段。 */
export const WorkforceSettings = z.object({
  /** 是否启用自动分派与限额自动换班（默认开启）。 */
  enabled: z.boolean().default(true),
  /** 新计划写出初稿后，是否自动由异构模型做一轮交叉会审（默认开启）。 */
  crossReview: z.boolean().default(true),
  /** 按 `runtime:model` 键存储的模型画像微调项。 */
  profiles: z.record(z.string().max(120), WorkerProfileOverride).optional(),
});
export type WorkforceSettings = z.infer<typeof WorkforceSettings>;
