// A milestone's tasks as a mind map, left to right: the milestone at the root, then its groups, then
// a leaf for each task. A task's group comes from how its id is numbered ("b5-1" with its sub-tasks
// "b5-1-ecom-svc-a", "b5-fix-…", "b5-redo-…"): the id less what every task of the milestone shares,
// up to its next part. A group whose work is all finished is folded to one node with its count; one
// with work still to do, or at work, is open. A task at work, or waiting for you, is a full card; any
// other a slim row whose icon says how it's doing. Pure: every size is a plain sum, so the canvas
// needs no layout engine for it.
// Relative, not @beluga/core: the root's tests and typecheck read this file too.
import type { TaskView } from '../../../../src/core/plans/progress.js';
import { COMPACT_STATES, TASK_CARD } from './plan-layout.js';

export const TREE = { rootW: 150, groupW: 190, leafW: 252, gap: 34, pad: 12, rootH: 96, groupH: 52, leafH: 24, leafGap: 4, blockGap: 8 } as const;

/** A full card, not a slim row: at work, stopped, asking, needing you, or ready for you to decide. */
export const isOpen = (t: TaskView): boolean => t.state === 'running' || t.state === 'asking' || t.state === 'idle' || t.state === 'stalled' || (Boolean(t.forYou) && t.state === 'ready');

/** The agent is done with it: in review, merged into the plan, done or canceled. */
export const finished = (t: TaskView): boolean => t.state === 'review' || COMPACT_STATES.has(t.state);

export interface MapRow {
  readonly task: TaskView;
  /** What the leaf says: the task's title, less the name its group already has. */
  readonly title: string;
  readonly open: boolean;
}

/** A group of tasks that share the start of their ids: "b5-1" and its sub-tasks, or "b5-fix". */
export interface MapColumn {
  readonly id: string;
  /** A group with a task of its own (its id is the group's): that task's state is the group's. */
  readonly kind: 'group' | 'module';
  /** The shared start of the ids ("b5-1"). */
  readonly key: string;
  readonly head?: TaskView;
  readonly count: number;
  readonly done: number;
  readonly review: number;
  readonly rows: readonly MapRow[];
}

export interface TreeNode {
  readonly id: string;
  readonly kind: 'root' | 'group' | 'leaf';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** A group: its branch is showing. */
  readonly open?: boolean;
  readonly col?: MapColumn;
  readonly row?: MapRow;
  readonly count?: number;
  /** A task at work is on this branch. */
  readonly live?: boolean;
}

export interface TreeLink {
  readonly id: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly live: boolean;
}

export interface MapCounts {
  readonly total: number;
  readonly done: number;
  readonly review: number;
  readonly working: number;
  readonly waiting: number;
}

export interface MapLayout {
  readonly nodes: readonly TreeNode[];
  readonly links: readonly TreeLink[];
  readonly counts: MapCounts;
  readonly width: number;
  readonly height: number;
}

export interface MapOptions {
  /** What you opened or folded by hand (a group's id): else a branch is open while it has work to do. */
  readonly open?: (id: string) => boolean | undefined;
}

function column(key: string, kind: MapColumn['kind'], rows: readonly MapRow[], head?: TaskView): MapColumn {
  const all = rows.map((r) => r.task);
  return { id: `g:${key}`, kind, key, ...(head ? { head } : {}), count: rows.length, done: all.filter((t) => COMPACT_STATES.has(t.state)).length, review: all.filter((t) => t.state === 'review').length, rows };
}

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

/** A group, or a task of its own: what hangs from the milestone. */
export type MapItem = { readonly kind: 'col'; readonly key: string; readonly col: MapColumn } | { readonly kind: 'row'; readonly key: string; readonly row: MapRow };

const natural = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });

/** How many parts at the start of these ids all share (each keeps at least one more). */
function sharedParts(ids: readonly string[]): number {
  const parts = ids.map((id) => id.split('-'));
  let n = 0;
  while (parts.length && parts.every((p) => p.length > n + 1 && p[n] === parts[0]![n])) n++;
  return n;
}

/**
 * Where an id's group starts and ends: the tasks most ids belong to ("b5-…") share their start, which goes
 * (it's the milestone's own), and the group is the next part ("b5-1", "b5-fix"). An id outside them is its own
 * first part ("auth", or "refund" for "refund-api").
 */
function groupKey(ids: readonly string[]): (id: string) => string {
  const starts = new Map<string, number>();
  for (const id of ids) {
    const p = id.split('-');
    if (p.length > 1) starts.set(p[0]!, (starts.get(p[0]!) ?? 0) + 1);
  }
  const [lead, count] = [...starts].sort((a, b) => b[1] - a[1])[0] ?? [];
  const mostly = lead !== undefined && count !== undefined && count * 2 >= ids.length ? new Set(ids.filter((id) => id.split('-')[0] === lead && id.includes('-'))) : new Set<string>();
  const shared = sharedParts([...mostly]);
  return (id) => id.split('-').slice(0, mostly.has(id) ? shared + 1 : 1).join('-');
}

/** A milestone's tasks in groups by the numbering of their ids; a group of one task is that task. */
export function groupItems(tasks: readonly TaskView[]): MapItem[] {
  const keyOf = groupKey(tasks.map((t) => t.task.id));
  const ids = new Set(tasks.map((t) => t.task.id));
  // A sub-task goes with its parent, whatever its id says.
  const groupOf = (t: TaskView): string => (t.task.parent && ids.has(t.task.parent) ? keyOf(t.task.parent) : keyOf(t.task.id));
  const byKey = new Map<string, TaskView[]>();
  for (const t of tasks) byKey.set(groupOf(t), [...(byKey.get(groupOf(t)) ?? []), t]);
  const items: MapItem[] = [];
  for (const [key, list] of byKey) {
    const head = list.find((t) => t.task.id === key);
    const rest = chainOrder(list.filter((t) => t !== head));
    const row = (t: TaskView): MapRow => ({ task: t, title: t.task.title, open: isOpen(t) });
    if (list.length === 1) items.push({ kind: 'row', key, row: row(list[0]!) });
    else items.push({ kind: 'col', key, col: column(key, head ? 'group' : 'module', rest.map(row), head) });
  }
  return items.sort((a, b) => natural(a.key, b.key));
}

const leafHeight = (row: MapRow): number => (row.open ? TASK_CARD.height : TREE.leafH);
const stack = (heights: readonly number[], gap: number): number => heights.reduce((s, h) => s + h, 0) + Math.max(0, heights.length - 1) * gap;

/** A milestone's tasks as a tree, each node with its place and the lines between them. */
export function mapLayout(tasks: readonly TaskView[], options: MapOptions = {}): MapLayout {
  const counts: MapCounts = {
    total: tasks.length,
    done: tasks.filter((t) => COMPACT_STATES.has(t.state)).length,
    review: tasks.filter((t) => t.state === 'review').length,
    working: tasks.filter((t) => t.state === 'running').length,
    waiting: tasks.filter((t) => !finished(t) && t.state !== 'running').length,
  };
  const items = groupItems(tasks);
  if (!items.length) return { nodes: [], links: [], counts, width: 0, height: 0 };
  const xRoot = TREE.pad;
  const xGroup = xRoot + TREE.rootW + TREE.gap;
  const xLeaf = xGroup + TREE.groupW + TREE.gap;

  const groupOpen = (c: MapColumn): boolean => options.open?.(c.id) ?? !c.rows.every((r) => finished(r.task));
  const itemHeight = (it: MapItem): number => (it.kind === 'row' ? leafHeight(it.row) : groupOpen(it.col) ? Math.max(TREE.groupH, stack(it.col.rows.map(leafHeight), TREE.leafGap)) : TREE.groupH);
  const total = Math.max(TREE.rootH, stack(items.map(itemHeight), TREE.blockGap));

  const nodes: TreeNode[] = [];
  const links: TreeLink[] = [];
  const link = (from: TreeNode, to: TreeNode): void => {
    links.push({ id: `${from.id}>${to.id}`, x1: from.x + from.w, y1: from.y + from.h / 2, x2: to.x, y2: to.y + to.h / 2, live: to.live === true });
  };
  const root: TreeNode = { id: 'root', kind: 'root', x: xRoot, y: TREE.pad + (total - TREE.rootH) / 2, w: TREE.rootW, h: TREE.rootH, count: counts.total, live: counts.working > 0 };
  nodes.push(root);
  let y = TREE.pad + (total - stack(items.map(itemHeight), TREE.blockGap)) / 2;
  for (const it of items) {
    const height = itemHeight(it);
    if (it.kind === 'row') {
      // A task of its own hangs straight from the milestone, as wide as a group and its leaves.
      const leaf: TreeNode = { id: `t:${it.row.task.task.id}`, kind: 'leaf', x: xGroup, y, w: TREE.groupW + TREE.gap + TREE.leafW, h: height, row: it.row, live: it.row.task.state === 'running' };
      nodes.push(leaf);
      link(root, leaf);
    } else {
      const c = it.col;
      const open = groupOpen(c);
      const node: TreeNode = { id: c.id, kind: 'group', x: xGroup, y: y + (height - TREE.groupH) / 2, w: TREE.groupW, h: TREE.groupH, open, col: c, count: c.count, live: c.rows.some((r) => r.task.state === 'running') || c.head?.state === 'running' };
      nodes.push(node);
      link(root, node);
      if (open) {
        let ly = y + (height - stack(c.rows.map(leafHeight), TREE.leafGap)) / 2;
        for (const row of c.rows) {
          const h = leafHeight(row);
          const leaf: TreeNode = { id: `t:${row.task.task.id}`, kind: 'leaf', x: xLeaf, y: ly, w: TREE.leafW, h, row, live: row.task.state === 'running' };
          nodes.push(leaf);
          link(node, leaf);
          ly += h + TREE.leafGap;
        }
      }
    }
    y += height + TREE.blockGap;
  }
  return { nodes, links, counts, width: xLeaf + TREE.leafW + TREE.pad, height: 2 * TREE.pad + total };
}
