import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { agyComplete } from '../src/agent/runtime/antigravity/complete.js';
import { createAntigravityRuntime } from '../src/agent/runtime/antigravity/index.js';
import { agySignInEnv } from '../src/agent/runtime/antigravity/sign-in.js';
import { createAgyBackend } from '../src/agent/runtime/antigravity/runner.js';
import { ScriptedAgy } from '../src/agent/runtime/antigravity/scripted.js';
import type { AgentRunInput } from '../src/agent/types.js';
import { room } from './runtime-conformance.js';

/**
 * Antigravity on your Google account (sign-in.ts): one of "Your agents" in this fork. It takes any
 * run, yours or Beluga's own, and never inherits the variables that pick a sign-in.
 */

const dir = mkdtempSync(path.join(os.tmpdir(), 'beluga-agy-sign-in-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function input(prompt: string, extra: Partial<AgentRunInput> = {}): AgentRunInput {
  return { prompt, requesterName: 'kay', viaAgent: false, context: [], scope: 'folder', signal: new AbortController().signal, onEvent: () => undefined, onFileTouched: () => undefined, canUseTool: async () => true, ...extra };
}

const google = (agy: ScriptedAgy) => createAgyBackend({ cwd: dir, autoEdit: true, additionalDirectories: [], bridge: room, connect: agy.connect });

describe('Antigravity on your Google account', () => {
  it('answers what you sent yourself', async () => {
    expect(await google(new ScriptedAgy()).run(input('hello', { byYourHand: true }))).toBe('echo: hello');
  });

  it('takes what Beluga, a Sentinel or another agent sends too, with no note of its own', async () => {
    for (const extra of [{}, { viaAgent: true }, { sentinelRun: true }] as Array<Partial<AgentRunInput>>) {
      const agy = new ScriptedAgy();
      expect(await google(agy).run(input('hello', extra))).toBe('echo: hello');
      expect(agy.sent('session/prompt')).toHaveLength(1);
    }
  });

  it('still names a worktree or drafts a task for you (a side call, as other ACP clients make)', async () => {
    const agy = new ScriptedAgy();
    expect(await agyComplete({ prompt: 'ask hello', system: 'Name this worktree.', cwd: dir }, { connect: agy.connect, drop: async () => true })).toBeTruthy();
  });
});

describe('what picks the sign-in', () => {
  const shell = { PATH: '/bin', GEMINI_API_KEY: 'from-shell', GOOGLE_API_KEY: 'g', GOOGLE_GENAI_USE_VERTEXAI: 'true', GOOGLE_CLOUD_PROJECT: 'p', HOME: '/h' };

  it('on your Google account: none of your shell’s keys or projects, so it uses the account', () => {
    expect(agySignInEnv(shell)).toEqual({ PATH: '/bin', HOME: '/h' });
  });
});

describe('Antigravity’s tool budget (it keeps about 42 KB of a client’s tools)', () => {
  it('gets the plan’s tools first, and says which of Beluga’s it left out', async () => {
    const agy = new ScriptedAgy();
    const any: any = new Proxy(() => any, { get: (_t, k) => (k === 'then' ? undefined : any), apply: () => any });
    const progress: string[] = [];
    const run = createAgyBackend({ cwd: dir, autoEdit: true, additionalDirectories: [], bridge: room, connect: agy.connect });
    await run.run(input('hello', { planTools: any, sentinelTools: any, dashboardTools: any, phoneTools: any, onEvent: (kind, text) => void (kind === 'progress' && progress.push(text)) }));
    const servers = (agy.sent('session/new')[0] as { mcpServers: Array<{ name: string }> }).mcpServers.map((m) => m.name);
    expect(servers[0]).toBe('beluga_plan');
    expect(servers).not.toContain('beluga_sentinel');
    expect(progress.join('\n')).toMatch(/left out its .*sentinel/);
  });
});
