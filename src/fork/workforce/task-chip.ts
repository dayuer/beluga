import type { AgentRef, Profile } from '../../protocol.js';
import type { Priority } from '../../core/board/model.js';
import type { RuntimeChoice, RuntimeModel } from '../../shared/agent-runtimes.js';
import { usagesOf } from '../../agent/usage.js';
import { pickWorkerForTask, type TaskLike } from './dispatch.js';
import { collectWorkers } from './profiles.js';
import type { WorkforceSettings } from './schema.js';

/**
 * 任务卡片上的预计分派智能体预览（浏览器安全，供 src/core/plans/task-agent.ts 调用）。
 * 当计划未手动锁死 builder、本机有至少 2 名可用工人且开启了排班工场时，按任务性质实时算出谁会接手该任务。
 */

interface ChipTaskInput {
  readonly task?: TaskLike;
  readonly issue?: {
    readonly agent?: AgentRef;
    readonly title?: string;
    readonly labels?: readonly string[];
    readonly estimate?: number;
    readonly priority?: Priority;
    readonly brief?: { readonly goal?: string; readonly context?: string; readonly acceptance?: string };
  };
}

interface ChipAppState {
  readonly runtimes?: readonly RuntimeChoice[];
  readonly models?: readonly RuntimeModel[];
  readonly self?: Pick<Profile, 'usage' | 'usages'>;
  readonly prefs?: {
    readonly projectAgents?: Readonly<Record<string, AgentRef>>;
    readonly workforce?: WorkforceSettings;
  };
}

export function forkTaskAgent(plan: { readonly agent?: AgentRef }, t: ChipTaskInput, st: ChipAppState): AgentRef | undefined {
  if (plan.agent) return undefined;
  const wf = st.prefs?.workforce;
  if (wf?.enabled === false) return undefined;
  const workers = collectWorkers(st.runtimes, st.models ?? [], wf);
  if (workers.length < 2) return undefined;

  const taskLike: TaskLike | undefined =
    t.task ??
    (t.issue
      ? {
          ...(t.issue.title ? { title: t.issue.title } : {}),
          ...(t.issue.labels ? { labels: t.issue.labels } : {}),
          ...(t.issue.estimate !== undefined ? { estimate: t.issue.estimate } : {}),
          ...(t.issue.priority ? { priority: t.issue.priority } : {}),
          ...(t.issue.brief?.goal ? { goal: t.issue.brief.goal } : {}),
          ...(t.issue.brief?.context ? { context: t.issue.brief.context } : {}),
        }
      : undefined);
  if (!taskLike) return undefined;

  const picked = pickWorkerForTask(taskLike, {
    workers,
    usages: usagesOf(st.self),
  });
  return picked?.agent;
}
