import { describe, expect, it, vi } from 'vitest';
import type { AgentRef } from '../src/protocol.js';
import type { Workspace } from '../src/workspaces/types.js';
import { Board } from '../src/core/board/board.js';
import { Plans } from '../src/core/plans/plans.js';
import { liveFrom, planView } from '../src/core/plans/progress.js';
import { taskAgentSeen } from '../src/core/plans/task-agent.js';
import { Store, initialState } from '../src/core/store.js';
import { encodeFailure } from '../src/shared/run-failure.js';
import type { RuntimeChoice } from '../src/shared/agent-runtimes.js';
import { consultSpecialist } from '../src/fork/workforce/consult.js';
import { WorkforceDirector } from '../src/fork/workforce/director.js';

const RUNTIMES: readonly RuntimeChoice[] = [
  {
    id: 'claude',
    label: 'Claude',
    available: true,
    models: [
      { value: 'opus', label: 'Opus', description: 'Complex architecture' },
      { value: 'sonnet', label: 'Sonnet', description: 'UI and backend workhorse' },
    ],
  },
  {
    id: 'codex',
    label: 'Codex',
    available: true,
    models: [{ value: 'gpt-5-codex', label: 'GPT-5 Codex', description: 'Backend & review' }],
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    available: true,
    models: [{ value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', description: 'Frontier reasoning and UI' }],
  },
];

const makeWs = (id: string, extra: Partial<Workspace>): Workspace =>
  ({
    id,
    projectId: 'p1',
    name: id,
    path: `/tmp/${id}`,
    projectRoot: '/tmp/demo',
    kind: 'chat',
    createdAt: 0,
    external: false,
    ...extra,
  }) as Workspace;

function setupFixture(now = 1_700_000_000_000) {
  const store = new Store(initialState('room'));
  store.dispatch({ type: 'runtimes', runtimes: [...RUNTIMES] });
  store.dispatch({
    type: 'projects',
    projects: [
      {
        id: 'p1',
        name: 'demo',
        root: '/tmp/demo',
        base: 'main',
        workspaces: [
          makeWs('home', { kind: 'chat', agent: { runtime: 'claude', label: 'Claude' }, model: 'opus' }),
          makeWs('wt1', { kind: 'worktree', branch: 'beluga/m1', agent: { runtime: 'claude', label: 'Claude' }, model: 'sonnet' }),
          makeWs('chk1', { kind: 'chat', agent: { runtime: 'codex', label: 'Codex' }, model: 'gpt-5-codex' }),
        ],
      },
    ],
  });

  const board = new Board({ store, dir: null, projectName: () => 'demo', now: () => now });
  const plans = new Plans({ store, dir: null, now: () => now });

  const switched: Array<{ channel: string; agent: AgentRef }> = [];
  const asked: Array<{ channel: string; prompt: string }> = [];
  const verified: Array<{ planId: string; thenApprove: boolean }> = [];
  const fixed: string[] = [];
  let scheduled = 0;

  const switchChannel = (channel: string, agent: AgentRef): void => {
    switched.push({ channel, agent });
    if (!channel.startsWith('ws:')) return;
    const id = channel.slice(3);
    const projects = store.getState().projects.map((p) => ({
      ...p,
      workspaces: p.workspaces.map((w) => {
        if (w.id !== id) return w;
        const { model: _m, ...rest } = w;
        return { ...rest, agent: { runtime: agent.runtime, label: agent.label }, ...(agent.model ? { model: agent.model } : {}) };
      }),
    }));
    store.dispatch({ type: 'projects', projects });
  };

  const director = new WorkforceDirector({
    store,
    plans,
    switchChannel,
    askClaude: (prompt, channel) => {
      asked.push({ channel, prompt });
      return `req-${asked.length}`;
    },
    verifyDraft: (planId, thenApprove) => verified.push({ planId, thenApprove }),
    fixDraft: (planId) => fixed.push(planId),
    schedulePilot: () => {
      scheduled++;
    },
    now: () => now,
  });

  return { store, board, plans, director, switched, asked, verified, fixed, getScheduled: () => scheduled };
}

describe('workforce pipeline: shift handover, task relay & cross-model negotiation', () => {
  it('immediately hands a task over to the next available worker when the active worker hits its usage limit', () => {
    const now = 1_700_000_000_000;
    const fx = setupFixture(now);
    const me = { kind: 'person' as const, id: 'u1', name: 'Owner' };

    const issue = fx.board.create({ projectId: 'p1', title: 'Implement daemon socket protocol', status: 'in_progress' }, me);
    fx.board.linkWorktree(issue.id, 'wt1', { branch: 'beluga/m1', name: 'Milestone wt' }, me);

    let plan = fx.plans.create({ projectId: 'p1', home: 'ws:home', goal: 'Build socket pipeline', autonomy: 'autopilot' }, me);
    const body = {
      title: 'Socket Pipeline',
      goal: 'Build socket pipeline',
      milestones: [
        {
          id: 'm1',
          title: 'Core protocol',
          criteria: ['Tests pass'],
          tasks: [{ id: 't1', title: 'Implement daemon socket protocol', acceptance: ['Protocol works'], blockedBy: [], touches: ['src/core/socket.ts'], estimate: 3, issueId: issue.id }],
        },
      ],
    };
    plan = fx.plans.approved(plan.id, body, me, '1 task');
    const view = planView(plan, fx.store.getState().board, liveFrom(fx.store.getState()));
    const taskView = view.milestones[0]!.tasks[0]!;

    const wokenNotes: string[] = [];
    const handled = fx.director.onLimit.task(
      plan,
      taskView,
      'ws:wt1',
      now + 3_600_000,
      { requestId: 'run-limit-1', status: 'error', ts: now, lastAt: now, text: encodeFailure({ kind: 'usage_limit', resetsAt: now + 3_600_000, detail: 'rate_limit' }, now) },
      (note) => wokenNotes.push(note),
    );

    expect(handled).toBe(true);
    expect(fx.director.bench.restingUntil({ runtime: 'claude', model: 'sonnet' }, now)).toBe(now + 3_600_000);
    expect(fx.switched).toHaveLength(1);
    expect(fx.switched[0]!.channel).toBe('ws:wt1');
    expect(fx.switched[0]!.agent.runtime).not.toBe('claude');
    expect(wokenNotes[0]).toContain('hit its usage limit');

    let homeMarked = false;
    const homeHandled = fx.director.onLimit.home(
      plan,
      { requestId: 'run-home-limit', status: 'error', ts: now, lastAt: now, text: encodeFailure({ kind: 'usage_limit', resetsAt: now + 3_600_000, detail: 'rate_limit' }, now) },
      now + 3_600_000,
      () => {
        homeMarked = true;
      },
    );
    expect(homeHandled).toBe(true);
    expect(homeMarked).toBe(true);
    expect(fx.switched[1]!.channel).toBe('ws:home');
    expect(fx.switched[1]!.agent).toEqual({ runtime: 'antigravity', label: 'Antigravity', model: 'gemini-2.5-pro' });
    expect(fx.asked).toHaveLength(1);

    fx.director.stop();
  });

  it('rotates a milestone checker at once when the checker hits a usage limit, and auto-triggers cross-vendor draft review', () => {
    const now = 1_700_000_000_000;
    const fx = setupFixture(now);
    const me = { kind: 'person' as const, id: 'u1', name: 'Owner' };

    let draftPlan = fx.plans.create({ projectId: 'p1', home: 'ws:home', goal: 'Ship ledger', autonomy: 'autopilot' }, me);
    draftPlan = fx.plans.writeDraft(
      draftPlan.id,
      {
        title: 'Ledger',
        goal: 'Ship ledger',
        milestones: [{ id: 'm1', title: 'Base', criteria: ['Passes'], tasks: [{ id: 't1', title: 'Write schema', acceptance: ['Valid'], blockedBy: [] }] }],
      },
      me,
    );
    fx.store.dispatch({ type: 'agent_event', owner: 'u1', requester: 'u1', channel: 'ws:home', requestId: 'req-draft-1', event: 'started', text: '', ts: now });
    fx.store.dispatch({ type: 'agent_event', owner: 'u1', requester: 'u1', channel: 'ws:home', requestId: 'req-draft-1', event: 'done', text: 'Draft written.', ts: now + 10 });
    expect(fx.verified).toEqual([{ planId: draftPlan.id, thenApprove: true }]);

    const issue = fx.board.create({ projectId: 'p1', title: 'Write schema', status: 'in_review' }, me);
    const activePlan = fx.plans.approved(
      draftPlan.id,
      {
        title: 'Ledger',
        goal: 'Ship ledger',
        milestones: [{ id: 'm1', title: 'Base', criteria: ['Passes'], tasks: [{ id: 't1', title: 'Write schema', acceptance: ['Valid'], blockedBy: [], issueId: issue.id }] }],
      },
      me,
      '1 task',
    );
    fx.plans.setChecker(activePlan.id, 'm1', 'chk1');
    fx.plans.checkAsked(activePlan.id, 'm1');

    const limitErr = encodeFailure({ kind: 'usage_limit', resetsAt: now + 1_800_000, runtime: 'codex', detail: "You've hit your usage limit" }, now);
    fx.store.dispatch({ type: 'agent_event', owner: 'u1', requester: 'u1', channel: 'ws:chk1', requestId: 'req-chk-limit', event: 'started', text: '', ts: now + 20 });
    fx.store.dispatch({ type: 'agent_event', owner: 'u1', requester: 'u1', channel: 'ws:chk1', requestId: 'req-chk-limit', event: 'error', text: limitErr, ts: now + 30 });

    expect(fx.director.bench.restingUntil({ runtime: 'codex', model: 'gpt-5-codex' }, now)).toBe(now + 1_800_000);
    expect(fx.switched.some((s) => s.channel === 'ws:chk1' && s.agent.runtime !== 'codex')).toBe(true);
    expect(fx.getScheduled()).toBeGreaterThan(0);

    fx.director.stop();
  });

  it('shows per-task specialist previews on plan cards and falls back across specialists during mid-task consultation', async () => {
    const now = 1_700_000_000_000;
    const fx = setupFixture(now);

    const seenArch = taskAgentSeen(
      { projectId: 'p1' },
      { task: { title: 'Design merkle DAG consensus', touches: ['src/core/dag.ts'], estimate: 5 } } as never,
      fx.store.getState(),
    );
    expect(seenArch.agent).toBeDefined();

    const fallback = vi
      .fn<(prompt: string, system: string, agent: AgentRef) => Promise<string>>()
      .mockRejectedValueOnce(new Error(encodeFailure({ kind: 'usage_limit', resetsAt: now + 600_000, detail: 'rate_limit' }, now)))
      .mockResolvedValueOnce('Use CSS Grid with `--control-h-regular` token.');

    const answer = await consultSpecialist(
      {
        store: fx.store,
        bench: fx.director.bench,
        agentInChannel: () => ({ runtime: 'codex', label: 'Codex', model: 'gpt-5-codex' }),
        cwdOfChannel: () => undefined,
        askFallback: fallback,
        now: () => now,
      },
      'ws:wt1',
      { domain: 'ui', question: 'How should regular sheet toolbar controls align?' },
    );

    expect(fallback).toHaveBeenCalledTimes(2);
    expect(answer).toContain('Specialist:');
    expect(answer).toContain('--control-h-regular');

    fx.director.stop();
  });
});
