import { describe, expect, it } from 'vitest';
import { GROUP, TASK_CARD, groupBodyHeight, groupSize } from '../packages/mac/src/plans/plan-layout.js';

describe('a parent task with its sub-tasks under its card', () => {
  it('a closed group is one summary row; an open one adds a row per sub-task', () => {
    expect(groupBodyHeight(11, false)).toBe(GROUP.pad * 2 + GROUP.head);
    expect(groupBodyHeight(3, true) - groupBodyHeight(2, true)).toBe(GROUP.row + GROUP.rowGap);
  });

  it('the parent box is its card, the gap, then the group', () => {
    const size = groupSize(300, 4, true);
    expect(size).toEqual({ width: 300, height: TASK_CARD.height + GROUP.gap + groupBodyHeight(4, true) });
  });
});
