import { describe, expect, it } from 'vitest';
import type { TaskView } from '../src/core/plans/progress.js';
import { MAP, isOpen, mapLayout, roundOf } from '../packages/mac/src/plans/map-model.js';
import { TASK_CARD } from '../packages/mac/src/plans/plan-layout.js';

const task = (id: string, extra: { state?: string; parent?: string; after?: string[]; title?: string } = {}): TaskView =>
  ({ task: { id, title: extra.title ?? id, acceptance: [], blockedBy: extra.after ?? [], ...(extra.parent ? { parent: extra.parent } : {}) }, milestoneId: 'm', state: extra.state ?? 'review', waitsOn: [] }) as unknown as TaskView;

describe('a milestone as a map of bands and columns', () => {
  it('a task’s round comes from how its id is written', () => {
    expect([roundOf('b5-1-svc'), roundOf('b5-fix-gen-1'), roundOf('b5-redo-nas'), roundOf('prefix-x')]).toEqual(['base', 'fix', 'redo', 'base']);
  });

  it('a parent with sub-tasks is a group column; tasks that wait on each other are a chain; the rest sit together', () => {
    const tasks = [task('p'), task('p-a', { parent: 'p' }), task('p-b', { parent: 'p' }), task('x1', { title: 'Gen：one' }), task('x2', { after: ['x1'], title: 'Gen：two' }), task('solo')];
    const [band] = mapLayout(tasks).bands;
    expect(band!.columns.map((c) => [c.kind, c.rows.map((r) => r.task.task.id)])).toEqual([
      ['group', ['p-a', 'p-b']],
      ['chain', ['x1', 'x2']],
      ['loose', ['solo']],
    ]);
    const chain = band!.columns[1]!;
    expect(chain.title).toBe('Gen');
    expect(chain.rows.map((r) => [r.title, r.chain])).toEqual([['one', false], ['two', true]]);
  });

  it('rounds are bands, in the order the work went; one round has no band heads', () => {
    const one = mapLayout([task('a'), task('b')]);
    expect(one.headed).toBe(false);
    const rounds = mapLayout([task('a'), task('m-redo-x'), task('m-fix-y')]);
    expect(rounds.headed).toBe(true);
    expect(rounds.bands.map((b) => b.round)).toEqual(['base', 'fix', 'redo']);
  });

  it('a task at work is a full card, a finished one a slim row, and the sizes add up', () => {
    expect(isOpen(task('a', { state: 'running' }))).toBe(true);
    expect(isOpen(task('a', { state: 'review' }))).toBe(false);
    const col = mapLayout([task('a', { state: 'running' }), task('b', { state: 'done' })]).bands[0]!.columns[0]!;
    expect(col.height).toBe(MAP.colHead + MAP.rowGap + TASK_CARD.height + MAP.rowGap + MAP.rowH);
  });

  it('columns wrap past the most a band holds across', () => {
    const tasks = Array.from({ length: MAP.maxCols + 1 }, (_, i) => [task(`p${i}`), task(`p${i}-k`, { parent: `p${i}` })]).flat();
    const { bands, width } = mapLayout(tasks);
    expect(bands[0]!.columns).toHaveLength(MAP.maxCols + 1);
    expect(width).toBe(2 * MAP.pad + MAP.maxCols * MAP.colW + (MAP.maxCols - 1) * MAP.colGap);
    const tallest = bands[0]!.columns[0]!.height;
    expect(bands[0]!.height).toBe(2 * MAP.pad + 2 * tallest + MAP.colGap);
  });
});
