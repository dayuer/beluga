import type { AgentRef } from '../../protocol.js';
import type { Issue } from '../../core/board/model.js';
import type { Plan, PlanMilestone, PlanRole } from '../../core/plans/model.js';
import type { MilestoneView, TaskView } from '../../core/plans/progress.js';
import type { RunInfo } from '../../core/plans/watchdog.js';
import type { WorkDomain } from './schema.js';

/**
 * 上游模块（pilot / watchdog / work / board）与排班工场（Workforce）之间的极薄钩子接口。
 * 保证每个上游文件只需 1–3 行可选调用。
 */

export interface WorkforceOnLimit {
  /**
   * 任务运行撞上用量限制（usage limit）时：将当前配额桶送去休息，当场切换该通道到在岗替补工人并立即调用 `wake` 继续推进。
   * 返回 true 表示已成功换人顶班，流水线不停；返回 false 表示全员都在休息，退回等待最早恢复时间。
   */
  task(plan: Plan, task: TaskView, channel: string, until: number, run: RunInfo, wake: (note: string) => void): boolean;
  /**
   * 计划主控会话（plan.home）撞上用量限制时：原主控下线休息，切换到下一位在岗强模型并立即续跑。
   */
  home(plan: Plan, run: RunInfo, until: number, markResumed: () => void): boolean;
}

export interface WorkforcePilot {
  /** 里程碑启动第一个任务时挑选最佳在岗工人（未启用或仅单模型时返回 undefined）。 */
  forStart?(plan: Plan, first: TaskView, milestone: MilestoneView): AgentRef | undefined;
  /** 同一里程碑推进到下一批就绪任务前，按新任务专长或在岗状态接力切换 worktree 的智能体。 */
  beforeNext?(plan: Plan, milestone: MilestoneView, ready: readonly TaskView[], channel: string): void;
  /** 任务与主控会话撞上用量限制时的秒级换班钩子。 */
  readonly onLimit?: WorkforceOnLimit;
}

export interface WorkforceRoles {
  /** 当计划未手动锁死某岗位智能体时，为其挑选在岗工人（checker/reviewer 自动优先选异构模型家族）。 */
  role(plan: Plan, role: PlanRole, milestone?: PlanMilestone): AgentRef | undefined;
}

export interface ConsultInput {
  readonly domain: WorkDomain;
  readonly question: string;
  readonly context?: string;
}

/** 供执行任务的智能体调用的跨界只读会诊函数。 */
export type ConsultSpecialistFn = (channel: string, input: ConsultInput) => Promise<string>;

export interface BoardWorkforce {
  /** 启动看板任务或里程碑共享 worktree 时，为未指定智能体的任务挑选最佳在岗工人。 */
  pickAgent(issue: Issue): AgentRef | undefined;
  /** 自有任务运行时的跨界专家会诊。 */
  readonly consult?: ConsultSpecialistFn;
}
