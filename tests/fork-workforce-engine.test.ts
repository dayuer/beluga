import { describe, expect, it } from 'vitest';
import type { ProviderUsage } from '../src/protocol.js';
import type { RuntimeChoice } from '../src/shared/agent-runtimes.js';
import { RestBench, checkAvailability, hitBucketOf, quotaBucketsOf } from '../src/fork/workforce/bench.js';
import { classifyTask, pickWorkerForRole, pickWorkerForTask } from '../src/fork/workforce/dispatch.js';
import { collectWorkers, inferVendor } from '../src/fork/workforce/profiles.js';

const RUNTIMES: readonly RuntimeChoice[] = [
  {
    id: 'claude',
    label: 'Claude',
    available: true,
    models: [
      { value: 'opus', label: 'Opus', description: 'Most capable for complex work' },
      { value: 'sonnet', label: 'Sonnet', description: 'Balanced daily coding' },
      { value: 'haiku', label: 'Haiku', description: 'Fast and light' },
    ],
  },
  {
    id: 'codex',
    label: 'Codex',
    available: true,
    models: [{ value: 'gpt-5-codex', label: 'GPT-5 Codex', description: 'Backend & code review' }],
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    available: true,
    models: [
      { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', description: 'Deep reasoning and UI' },
      { value: 'claude-sonnet-4-5', label: 'Claude Sonnet', description: 'Anthropic via Antigravity' },
    ],
  },
  {
    id: 'local',
    label: 'Local model',
    available: true,
    models: [
      { value: 'deepseek/deepseek-chat', label: 'DeepSeek V3', description: 'Metered fast coding' },
      { value: 'ollama/qwen2.5-coder:14b', label: 'Qwen Coder 14B', description: 'Local free Ollama model' },
      { value: 'offline/dead-model', label: 'Offline', description: 'Down', why: 'Endpoint not answering' },
    ],
  },
];

describe('workforce profiles & task dispatch', () => {
  it('collects only available models and infers tiers, costs, vendors and domains', () => {
    const workers = collectWorkers(RUNTIMES);
    expect(workers.map((w) => w.key)).toEqual([
      'claude:opus',
      'claude:sonnet',
      'claude:haiku',
      'codex:gpt-5-codex',
      'antigravity:gemini-2.5-pro',
      'antigravity:claude-sonnet-4-5',
      'local:deepseek/deepseek-chat',
      'local:ollama/qwen2.5-coder:14b',
    ]);
    const opus = workers.find((w) => w.key === 'claude:opus')!;
    expect(opus.tier).toBe('frontier');
    expect(opus.vendor).toBe('anthropic');

    const ollama = workers.find((w) => w.key === 'local:ollama/qwen2.5-coder:14b')!;
    expect(ollama.costKind).toBe('free');
    expect(ollama.costWeight).toBe(0);
    expect(ollama.tier).toBe('fast');
  });

  it('routes tasks by nature: complex architecture -> frontier, UI -> UI specialist, light docs/tests -> cheap fast worker', () => {
    const workers = collectWorkers(RUNTIMES);

    const archTask = {
      title: 'Design CRDT merkle ledger state machine',
      touches: ['src/core/ledger/dag.ts'],
      estimate: 5,
    };
    expect(classifyTask(archTask).tier).toBe('frontier');
    const archPicked = pickWorkerForTask(archTask, { workers })!;
    expect(archPicked.tier).toBe('frontier');

    const uiTask = {
      title: 'Adjust sidebar spacing and CSS button tokens',
      touches: ['packages/mac/src/layout/Sidebar.module.css', 'packages/mac/src/layout/Sidebar.tsx'],
      estimate: 2,
    };
    const uiDemand = classifyTask(uiTask);
    expect(uiDemand.domains).toContain('ui');
    expect(uiDemand.tier).toBe('workhorse');
    const uiPicked = pickWorkerForTask(uiTask, { workers })!;
    expect(uiPicked.domains[0]).toBe('ui');

    const docTask = {
      title: 'Update changelog and typo in docs',
      touches: ['docs/readme.md'],
      estimate: 1,
    };
    expect(classifyTask(docTask).tier).toBe('fast');
    const docPicked = pickWorkerForTask(docTask, { workers })!;
    expect(docPicked.tier).toBe('fast');
    expect(docPicked.costWeight).toBe(0); // Free local model wins simple docs work
  });

  it('picks a cross-vendor model for checker when planner/builder is Anthropic', () => {
    const workers = collectWorkers(RUNTIMES);
    const checker = pickWorkerForRole('checker', {
      workers,
      preferDifferentVendorFrom: { runtime: 'claude', label: 'Claude', model: 'sonnet' },
    })!;
    expect(inferVendor(checker.agent.runtime, checker.agent.model)).not.toBe('anthropic');
  });
});

describe('workforce quota buckets & shift handover bench', () => {
  it('isolates Antigravity Gemini bucket from Claude/GPT bucket and Local endpoints from each other', () => {
    const now = 1_700_000_000_000;
    const bench = new RestBench();
    const workers = collectWorkers(RUNTIMES);

    // Antigravity's Claude hits its usage limit -> Gemini on Antigravity stays on duty!
    const restInfo = bench.restWorker({ runtime: 'antigravity', model: 'claude-sonnet-4-5' }, now + 60_000, [], now);
    expect(restInfo.bucket).toBe('antigravity:claude-gpt');
    expect(checkAvailability({ runtime: 'antigravity', model: 'claude-sonnet-4-5' }, [], bench, now).resting).toBe(true);
    expect(checkAvailability({ runtime: 'antigravity', model: 'gemini-2.5-pro' }, [], bench, now).resting).toBe(false);

    // Once reset time arrives, the resting worker automatically returns to work
    expect(checkAvailability({ runtime: 'antigravity', model: 'claude-sonnet-4-5' }, [], bench, now + 60_001).resting).toBe(false);

    // Local endpoint isolation
    expect(quotaBucketsOf({ runtime: 'local', model: 'bigmodel/glm-5' })).toEqual(['local:bigmodel']);
    expect(quotaBucketsOf({ runtime: 'local', model: 'deepseek/deepseek-chat' })).toEqual(['local:deepseek']);
    expect(workers.length).toBeGreaterThan(2);
  });

  it('isolates Claude model-scoped weekly window when global 5h/week still has room, and proactively rests at 100% usage', () => {
    const now = 1_700_000_000_000;
    const usages: ProviderUsage[] = [
      {
        agent: { runtime: 'claude', label: 'Claude' },
        fiveHour: { pct: 45, resetsAt: now + 3_600_000 },
        week: { pct: 60, resetsAt: now + 86_400_000 },
        windows: [{ label: 'Opus weekly', pct: 100, resetsAt: now + 86_400_000 }],
        updatedAt: now,
      },
    ];

    expect(hitBucketOf({ runtime: 'claude', model: 'opus' }, usages)).toBe('claude:opus');
    // Proactive check: Opus is at 100% weekly -> resting without even needing a failed run!
    expect(checkAvailability({ runtime: 'claude', model: 'opus' }, usages, undefined, now).resting).toBe(true);
    // Sonnet still has 55% 5h and 40% week -> stays on duty!
    expect(checkAvailability({ runtime: 'claude', model: 'sonnet' }, usages, undefined, now).resting).toBe(false);

    const workers = collectWorkers(RUNTIMES);
    const hardPicked = pickWorkerForTask({ title: 'Hard protocol refactor', estimate: 5 }, { workers, usages, now })!;
    // Claude Opus is resting, so Antigravity Gemini 2.5 Pro takes the frontier job seamlessly
    expect(hardPicked.key).toBe('antigravity:gemini-2.5-pro');
  });
});
