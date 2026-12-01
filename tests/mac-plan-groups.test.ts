import { describe, expect, it } from 'vitest';
import type { TaskView } from '../src/core/plans/progress.js';
import { groupFinished, groupItems, groupOpenByDefault, reduceLines } from '../packages/mac/src/plans/plan-groups.js';

const task = (id: string, state = 'done', extra: { parent?: string; blockedBy?: string[] } = {}): TaskView => ({ task: { id, title: id, blockedBy: extra.blockedBy ?? [], ...(extra.parent ? { parent: extra.parent } : {}) }, state }) as unknown as TaskView;

describe('plan groups', () => {
  it('groups tasks by the numbering of their ids and leaves loners alone', () => {
    const items = groupItems([task('b5-1'), task('b5-1-a'), task('b5-1-b'), task('b5-fix'), task('b5-fix-x'), task('b5-gate'), task('auth')]);
    expect(items.map((i) => `${i.kind}:${i.key}`)).toEqual(['task:auth', 'group:b5-1', 'group:b5-fix', 'task:b5-gate']);
  });

  it('opens a group while it has work to do, folds it once all is finished', () => {
    const [open] = groupItems([task('b-1'), task('b-1-a', 'done'), task('b-1-b', 'running')]);
    const [shut] = groupItems([task('b-1'), task('b-1-a', 'done'), task('b-1-b', 'review')]);
    expect(open?.kind === 'group' && groupOpenByDefault(open.group)).toBe(true);
    expect(shut?.kind === 'group' && groupFinished(shut.group)).toBe(true);
  });

  it('drops a line another path already implies', () => {
    const lines = [
      { id: '1', from: 'a', to: 'b' },
      { id: '2', from: 'b', to: 'c' },
      { id: '3', from: 'a', to: 'c' },
    ];
    expect(reduceLines(lines).map((l) => l.id)).toEqual(['1', '2']);
  });
});
