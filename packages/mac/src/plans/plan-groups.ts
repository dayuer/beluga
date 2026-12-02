// A milestone's tasks in groups by the numbering of their ids, for the flowchart: a group is one node
// (its tasks a row each: a slim row, or a full card for one at work or waiting for you), and a task that
// stands alone is a node of its own. A group whose work is all finished is folded to its header; one
// with work to do is open. Pure: every size is a plain sum.
import type { TaskView } from '../../../../src/core/plans/progress.js';
import { COMPACT_STATES, TASK_CARD } from './plan-layout.js';

/** A group node: its header, then (open) its rows with this room around them. A group is never narrower than `minWidth`. */
export const GROUP = { head: 36, pad: 6, row: 28, gap: 3, minWidth: 264 } as const;

/** A full card, not a slim row: at work, stopped, asking, or ready to start. The rest (waiting, in review, done) are slim rows. */
export const isActive = (t: TaskView): boolean => t.state === 'running' || t.state === 'asking' || t.state === 'idle' || t.state === 'stalled' || t.state === 'ready';

/** The agent is done with it: in review, merged into the plan, done or canceled. */
export const finished = (t: TaskView): boolean => t.state === 'review' || COMPACT_STATES.has(t.state);

export interface GroupRow {
  readonly task: TaskView;
  readonly active: boolean;
}

/** Tasks that share the start of their ids ("b5-1" and its sub-tasks, "b5-fix"). */
export interface Group {
  /** The shared start of the ids ("b5-1"). */
  readonly key: string;
  /** The task whose id is the key, when there is one (also the first row): it names the group. */
  readonly head?: TaskView;
  readonly rows: readonly GroupRow[];
  readonly done: number;
  readonly review: number;
}

export type Item = { readonly kind: 'group'; readonly key: string; readonly group: Group } | { readonly kind: 'task'; readonly key: string; readonly task: TaskView };

/** A group's node id in a milestone. */
export const groupNodeId = (milestoneId: string, key: string): string => `g:${milestoneId}/${key}`;

const natural = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

/** The tasks that wait on each other, in the order they can go (ties in the plan's order). */
function chainOrder(tasks: readonly TaskView[]): TaskView[] {
  const ids = new Set(tasks.map((t) => t.task.id));
  const left = [...tasks];
  const out: TaskView[] = [];
  const done = new Set<string>();
  while (left.length) {
    const i = left.findIndex((t) => t.task.blockedBy.every((b) => !ids.has(b) || done.has(b)));
    const [next] = left.splice(i < 0 ? 0 : i, 1);
    out.push(next!);
    done.add(next!.task.id);
  }
  return out;
}

/** How many parts at the start of these ids all share (each keeps at least one more). */
function sharedParts(ids: readonly string[]): number {
  const parts = ids.map((id) => id.split('-'));
  let n = 0;
  while (parts.length && parts.every((p) => p.length > n + 1 && p[n] === parts[0]![n])) n++;
  return n;
}

/**
 * Where an id's group starts and ends: the tasks most ids belong to ("b5-…") share their start, which
 * goes (it's the milestone's own), and the group is the next part ("b5-1", "b5-fix"). An id outside
 * them is its own first part ("auth", or "refund" for "refund-api").
 */
function keying(ids: readonly string[]): { readonly keyOf: (id: string) => string; readonly numbered: (id: string) => boolean } {
  const starts = new Map<string, number>();
  for (const id of ids) {
    const p = id.split('-');
    if (p.length > 1) starts.set(p[0]!, (starts.get(p[0]!) ?? 0) + 1);
  }
  const [lead, count] = [...starts].sort((a, b) => b[1] - a[1])[0] ?? [];
  const mostly = lead !== undefined && count !== undefined && count * 2 >= ids.length ? new Set(ids.filter((id) => id.split('-')[0] === lead && id.includes('-'))) : new Set<string>();
  const shared = sharedParts([...mostly]);
  return { keyOf: (id) => id.split('-').slice(0, mostly.has(id) ? shared + 1 : 1).join('-'), numbered: (id) => mostly.has(id) };
}

/**
 * A milestone's tasks as nodes, in numbered order: a group of the tasks that go together (two or
 * more of the milestone's own numbering, three or more outside it, or a parent with its sub-tasks),
 * else the task by itself.
 */
export function groupItems(tasks: readonly TaskView[]): Item[] {
  const { keyOf, numbered } = keying(tasks.map((t) => t.task.id));
  const ids = new Set(tasks.map((t) => t.task.id));
  // A sub-task goes with its parent, whatever its id says.
  const groupOf = (t: TaskView): string => (t.task.parent && ids.has(t.task.parent) ? keyOf(t.task.parent) : keyOf(t.task.id));
  const byKey = new Map<string, TaskView[]>();
  for (const t of tasks) byKey.set(groupOf(t), [...(byKey.get(groupOf(t)) ?? []), t]);
  const items: Item[] = [];
  for (const [key, list] of byKey) {
    const linked = list.some((t) => t.task.parent && ids.has(t.task.parent));
    const together = linked || list.length >= (numbered(list[0]!.task.id) ? 2 : 3);
    if (!together) {
      for (const task of list) items.push({ kind: 'task', key: task.task.id, task });
      continue;
    }
    const head = list.find((t) => t.task.id === key);
    const rows = chainOrder([...(head ? [head] : []), ...list.filter((t) => t !== head)]).map((task) => ({ task, active: isActive(task) }));
    items.push({ kind: 'group', key, group: { key, ...(head ? { head } : {}), rows, done: rows.filter((r) => COMPACT_STATES.has(r.task.state)).length, review: rows.filter((r) => r.task.state === 'review').length } });
  }
  return items.sort((a, b) => natural(a.key, b.key));
}

/** Open while it has work to do. */
export const groupOpenByDefault = (g: Group): boolean => !g.rows.every((r) => finished(r.task));

/** All of it is finished. */
export const groupFinished = (g: Group): boolean => g.rows.every((r) => finished(r.task));

/** Something in it is being worked on, or waits on you. */
export const groupWorking = (g: Group): boolean => g.rows.map((r) => r.task).some((t) => t.state === 'running' || t.state === 'asking' || t.state === 'idle');

/** A group node's height: its header, and open the rows with room around them. */
export function groupHeight(g: Group, open: boolean): number {
  if (!open || !g.rows.length) return GROUP.head;
  return GROUP.head + GROUP.pad * 2 + g.rows.reduce((h, r) => h + (r.active ? TASK_CARD.height : GROUP.row), 0) + (g.rows.length - 1) * GROUP.gap;
}

/** The lines that matter: one that another path already implies (a→c beside a→b→c) is left out. */
export function reduceLines<T extends { readonly from: string; readonly to: string }>(lines: readonly T[]): T[] {
  const next = new Map<string, string[]>();
  for (const l of lines) next.set(l.from, [...(next.get(l.from) ?? []), l.to]);
  const reaches = (from: string, target: string, skip: T): boolean => {
    const seen = new Set<string>();
    const stack = (next.get(from) ?? []).filter((to) => !(from === skip.from && to === skip.to));
    while (stack.length) {
      const at = stack.pop()!;
      if (at === target) return true;
      if (seen.has(at)) continue;
      seen.add(at);
      stack.push(...(next.get(at) ?? []));
    }
    return false;
  };
  return lines.filter((l) => !reaches(l.from, l.to, l));
}

/** What a group is called: its own task's title, else its first task's (the numbering says the rest). */
export const groupTitle = (g: Group): string => (g.head ?? g.rows[0]?.task)?.task.title ?? g.key;
