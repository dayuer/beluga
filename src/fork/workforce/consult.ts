import type { AgentRef } from '../../protocol.js';
import { runtimeFor } from '../../agent/runtime/registry.js';
import { usagesOf } from '../../agent/usage.js';
import type { Store } from '../../core/store.js';
import { agentName } from '../../shared/agent-label.js';
import { classifyRun, decodeFailure } from '../../shared/run-failure.js';
import type { RestBench } from './bench.js';
import { pickWorkerForDemand } from './dispatch.js';
import { collectWorkers, workerKeyOf } from './profiles.js';
import type { ConsultInput } from './types.js';

/**
 * 跨界专家只读会诊执行器（consult_specialist）：
 * 当正在写代码的智能体遇到非自身擅长领域的细节（如后端模型碰到复杂 CSS/AppKit，或快模型碰到复杂状态机边界）时，
 * 自动挑选本机在岗、擅长该领域且优先异构厂商的专家模型，在只读模式下查看相关文件并给出精炼方案。
 * 若选中的专家恰好撞上用量限制，立即将其送入休息席并自动顺延给下一位在岗专家，不中断当前任务。
 */

const CONSULT_TIMEOUT_MS = 90_000;
const MAX_TRIES = 3;

export interface ConsultDeps {
  readonly store: Store;
  readonly bench: RestBench;
  readonly agentInChannel: (channel: string) => AgentRef;
  readonly cwdOfChannel: (channel: string) => string | undefined;
  /** 回退调用通道（如通过 session.standIn 调用本地 endpoint 或默认模型）。 */
  readonly askFallback?: (prompt: string, system: string, agent: AgentRef) => Promise<string>;
  readonly now?: () => number;
}

const SYSTEM_PROMPT =
  'You are a specialist peer agent consulted mid-task by another coding agent. ' +
  'Read only the relevant files if needed (Read, Glob, Grep only; never edit anything), then give a direct, concrete, actionable answer ' +
  '(exact file paths, edge cases, recommended approach) in under 350 words.';

export async function consultSpecialist(deps: ConsultDeps, channel: string, input: ConsultInput): Promise<string> {
  const st = deps.store.getState();
  if (st.prefs.workforce?.enabled === false) {
    return 'Workforce specialist consultation is turned off in Settings: proceed with your own best judgment.';
  }
  const workers = collectWorkers(st.runtimes, st.models, st.prefs.workforce);
  const caller = deps.agentInChannel(channel);
  const tried = new Set<string>([workerKeyOf(caller)]);
  const cwd = deps.cwdOfChannel(channel);
  const now = deps.now?.() ?? Date.now();
  const usages = usagesOf(st.self);

  const prompt = [
    `Domain requested: ${input.domain}`,
    input.context ? `Context:\n${input.context.trim()}` : '',
    `Question:\n${input.question.trim()}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    const expert = pickWorkerForDemand(
      { tier: input.domain === 'architecture' || input.domain === 'review' ? 'frontier' : 'workhorse', domains: [input.domain], needsImages: false },
      {
        workers,
        usages,
        bench: deps.bench,
        now,
        preferDifferentVendorFrom: caller,
        excludeKeys: tried,
      },
    );
    if (!expert) break;
    tried.add(expert.key);

    try {
      const answer = await callExpert(expert.agent, prompt, cwd, deps.askFallback);
      if (answer?.trim()) {
        return `[Specialist: ${agentName(expert.agent, { model: true })} · ${input.domain}]\n\n${answer.trim()}`;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const decoded = decodeFailure(msg) ?? classifyRun({ error: msg }, now);
      if (decoded.kind === 'usage_limit') {
        deps.bench.restWorker(expert.agent, decoded.resetsAt, usages, now);
      }
      // 顺延尝试下一位在岗专家
    }
  }
  return 'No other specialist model is currently available (others may be resting at their usage limit). Proceed using your own judgment and record any open trade-off in the task brief.';
}

async function callExpert(
  agent: AgentRef,
  prompt: string,
  cwd: string | undefined,
  askFallback?: (prompt: string, system: string, agent: AgentRef) => Promise<string>,
): Promise<string | undefined> {
  const rt = agent.runtime === 'local' ? undefined : runtimeFor(agent.runtime);
  if (rt?.complete && cwd) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), CONSULT_TIMEOUT_MS);
    timer.unref?.();
    try {
      return await rt.complete({
        prompt,
        system: SYSTEM_PROMPT,
        cwd,
        ...(agent.model ? { model: agent.model } : {}),
        tools: ['Read', 'Glob', 'Grep'],
        allowedTools: ['Read', 'Glob', 'Grep'],
        maxTurns: 4,
        signal: ac.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }
  if (askFallback) {
    return await askFallback(prompt, SYSTEM_PROMPT, agent);
  }
  return undefined;
}
