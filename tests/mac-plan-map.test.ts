import { describe, expect, it } from 'vitest';
import type { TaskView } from '../src/core/plans/progress.js';
import { TREE, finished, groupItems, isOpen, mapLayout } from '../packages/mac/src/plans/map-model.js';
import { TASK_CARD } from '../packages/mac/src/plans/plan-layout.js';

const task = (id: string, extra: { state?: string; parent?: string; after?: string[]; title?: string } = {}): TaskView =>
  ({ task: { id, title: extra.title ?? id, acceptance: [], blockedBy: extra.after ?? [], ...(extra.parent ? { parent: extra.parent } : {}) }, milestoneId: 'm', state: extra.state ?? 'review', waitsOn: [] }) as unknown as TaskView;

const shape = (tasks: readonly TaskView[]) => groupItems(tasks).map((it) => (it.kind === 'row' ? [it.key] : [it.key, it.col.kind, it.col.rows.map((r) => r.task.task.id)]));

describe('a milestone as a mind map, grouped by the numbering of its task ids', () => {
  it('a task’s group is its id less what the milestone’s ids share, up to the next part; a lone task hangs by itself', () => {
    const tasks = [task('b5-1'), task('b5-1-a'), task('b5-1-b'), task('b5-0'), task('b5-fix-x'), task('b5-fix-y')];
    expect(shape(tasks)).toEqual([['b5-0'], ['b5-1', 'group', ['b5-1-a', 'b5-1-b']], ['b5-fix', 'module', ['b5-fix-x', 'b5-fix-y']]]);
  });

  it('groups come in numbered order (2 before 10), and a sub-task goes with its parent whatever its id says', () => {
    const tasks = [task('b5-10'), task('b5-10-a'), task('b5-2'), task('b5-2-a'), task('b5-odd', { parent: 'b5-2' })];
    expect(shape(tasks).map((g) => g[0])).toEqual(['b5-2', 'b5-10']);
    const first = groupItems(tasks)[0];
    expect(first?.kind === 'col' ? first.col.rows.map((r) => r.task.task.id) : []).toEqual(['b5-2-a', 'b5-odd']);
  });

  it('an id outside the milestone’s numbering is grouped by its own first part', () => {
    const tasks = [task('b5-1'), task('b5-1-a'), task('b5-2'), task('b5-2-a'), task('refund-api'), task('refund-button'), task('auth')];
    expect(shape(tasks).map((g) => g[0])).toEqual(['auth', 'b5-1', 'b5-2', 'refund']);
  });

  it('a group whose work is all finished is folded, one with work to do is open, and a hand-made choice wins', () => {
    const tasks = [task('g-1'), task('g-1-a', { state: 'review' }), task('g-1-b', { state: 'done' }), task('g-2'), task('g-2-a', { state: 'review' }), task('g-2-b', { state: 'blocked' })];
    const leaves = (open?: (id: string) => boolean | undefined) => mapLayout(tasks, open ? { open } : {}).nodes.filter((n) => n.kind === 'leaf').map((n) => n.row!.task.task.id);
    expect(leaves()).toEqual(['g-2-a', 'g-2-b']);
    expect(leaves((id) => (id === 'g:g-1' ? true : undefined))).toEqual(['g-1-a', 'g-1-b', 'g-2-a', 'g-2-b']);
    expect(leaves((id) => (id === 'g:g-2' ? false : undefined))).toEqual([]);
    expect([finished(task('a', { state: 'review' })), finished(task('a', { state: 'blocked' })), isOpen(task('a', { state: 'running' })), isOpen(task('a'))]).toEqual([true, false, true, false]);
  });

  it('a task at work is a full card, and the sizes add up down a branch', () => {
    const tasks = [task('g-1'), task('g-1-a', { state: 'running' }), task('g-1-b', { state: 'blocked' })];
    const { nodes, height } = mapLayout(tasks);
    const leaves = nodes.filter((n) => n.kind === 'leaf');
    expect(leaves.map((n) => n.h)).toEqual([TASK_CARD.height, TREE.leafH]);
    expect(leaves[1]!.y - leaves[0]!.y).toBe(TASK_CARD.height + TREE.leafGap);
    expect(height).toBe(2 * TREE.pad + Math.max(TREE.rootH, TASK_CARD.height + TREE.leafGap + TREE.leafH));
  });

  it('nothing to draw for a milestone with no tasks', () => {
    expect(mapLayout([])).toMatchObject({ nodes: [], links: [], width: 0, height: 0 });
  });
});
