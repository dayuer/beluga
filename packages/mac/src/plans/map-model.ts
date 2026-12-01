// How a milestone's tasks are drawn as a map: bands (rounds of work), in each band columns (a parent
// task with its sub-tasks, a chain of tasks that wait on each other, the loose ones), in each column
// a row per task. A task at work, or waiting for you, is a full card; every other one a slim row whose
// icon says how it's doing. Pure: sizes are plain sums, so the canvas needs no layout engine for it.
import type { TaskView } from '@beluga/core/plans/progress.js';
import { COMPACT_STATES, TASK_CARD } from './plan-layout.js';

export const MAP = { colW: 252, colGap: 12, maxCols: 3, pad: 12, bandHead: 32, bandGap: 12, colHead: 46, rowH: 24, rowGap: 6 } as const;

/** The rounds of work a milestone goes through: the first cut, the fixes after its gate check, the redo of those. */
export type Round = 'base' | 'fix' | 'redo';
export const ROUND_ORDER: readonly Round[] = ['base', 'fix', 'redo'];

/** A task's round, from how its id is written ("b5-fix-mkt-gen-1", "b5-redo-nas-main"): the plan has no field for it yet. */
export function roundOf(taskId: string): Round {
  if (/(^|[-_])redo([-_]|$)/i.test(taskId)) return 'redo';
  if (/(^|[-_])fix([-_]|$)/i.test(taskId)) return 'fix';
  return 'base';
}

/** A full card, not a slim row: at work, stopped, asking, needing you, or ready for you to decide. */
export const isOpen = (t: TaskView): boolean => t.state === 'running' || t.state === 'asking' || t.state === 'idle' || t.state === 'stalled' || (Boolean(t.forYou) && t.state === 'ready');

export interface MapRow {
  readonly task: TaskView;
  /** What the row says: the task's title, less the name its column already has. */
  readonly title: string;
  /** It waits on a task above it in its column: a line joins their icons. */
  readonly chain: boolean;
  readonly open: boolean;
}

export interface MapColumn {
  readonly id: string;
  /** A parent with its sub-tasks, a chain, or the tasks that wait on nothing here. */
  readonly kind: 'group' | 'chain' | 'loose';
  /** A group's parent task: its card is the column's head. */
  readonly head?: TaskView;
  /** A chain's shared name ("MarketingAigcGenerator"), when its titles have one; else empty. */
  readonly title: string;
  readonly count: number;
  readonly done: number;
  readonly review: number;
  readonly rows: readonly MapRow[];
  readonly height: number;
}

export interface MapBand {
  readonly round: Round;
  readonly columns: readonly MapColumn[];
  /** A task in it is at work. */
  readonly live: boolean;
  readonly count: number;
  readonly width: number;
  readonly height: number;
}

export interface MapLayout {
  readonly bands: readonly MapBand[];
  /** More than one round: each band says which. */
  readonly headed: boolean;
  readonly width: number;
  readonly height: number;
}

const prefixOf = (title: string): { readonly name: string; readonly length: number } | undefined => {
  const m = /^(.+?)[：:]\s*/.exec(title);
  return m ? { name: m[1]!, length: m[0].length } : undefined;
};

const rowHeight = (r: { readonly open: boolean }): number => (r.open ? TASK_CARD.height : MAP.rowH);
const columnHeight = (rows: readonly { readonly open: boolean }[]): number => MAP.colHead + rows.reduce((h, r) => h + MAP.rowGap + rowHeight(r), 0);

function column(id: string, kind: MapColumn['kind'], rows: readonly MapRow[], head?: TaskView, title = ''): MapColumn {
  const all = rows.map((r) => r.task);
  return {
    id,
    kind,
    ...(head ? { head } : {}),
    title,
    count: rows.length,
    done: all.filter((t) => COMPACT_STATES.has(t.state)).length,
    review: all.filter((t) => t.state === 'review').length,
    rows,
    height: columnHeight(rows),
  };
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

/** A milestone's tasks as bands of columns, with the room they take. */
export function mapLayout(tasks: readonly TaskView[]): MapLayout {
  const index = new Map(tasks.map((t, i) => [t.task.id, i] as const));
  const kids = new Map<string, TaskView[]>();
  for (const t of tasks) if (t.task.parent && index.has(t.task.parent)) kids.set(t.task.parent, [...(kids.get(t.task.parent) ?? []), t]);
  const child = new Set([...kids.values()].flat().map((t) => t.task.id));
  const byRound = new Map<Round, MapColumn[]>(ROUND_ORDER.map((r) => [r, []]));

  // A parent with sub-tasks: its card, and a row for each.
  for (const t of tasks) {
    const own = kids.get(t.task.id);
    if (!own) continue;
    byRound.get(roundOf(t.task.id))!.push(column(`g:${t.task.id}`, 'group', own.map((k) => ({ task: k, title: k.task.title, chain: false, open: isOpen(k) })), t));
  }

  // The rest, by round: tasks that wait on each other are a chain, the others sit together.
  for (const round of ROUND_ORDER) {
    const rest = tasks.filter((t) => !child.has(t.task.id) && !kids.has(t.task.id) && roundOf(t.task.id) === round);
    const ids = new Set(rest.map((t) => t.task.id));
    const joined = new Map(rest.map((t) => [t.task.id, new Set([t.task.id])] as const));
    for (const t of rest) {
      for (const b of t.task.blockedBy) {
        if (!ids.has(b)) continue;
        const a = joined.get(b)!;
        const c = joined.get(t.task.id)!;
        if (a === c) continue;
        for (const id of c) {
          a.add(id);
          joined.set(id, a);
        }
      }
    }
    const comps = [...new Set(joined.values())].map((set) => rest.filter((t) => set.has(t.task.id)));
    const loose: TaskView[] = [];
    for (const comp of comps.sort((x, y) => index.get(x[0]!.task.id)! - index.get(y[0]!.task.id)!)) {
      if (comp.length < 2) {
        loose.push(...comp);
        continue;
      }
      const ordered = chainOrder(comp);
      const names = ordered.map((t) => prefixOf(t.task.title));
      const shared = names.every((n) => n && n.name === names[0]!.name) ? names[0]!.name : '';
      const seen = new Set<string>();
      const rows = ordered.map((t, i) => {
        const chain = t.task.blockedBy.some((b) => seen.has(b));
        seen.add(t.task.id);
        return { task: t, title: shared ? t.task.title.slice(names[i]!.length) : t.task.title, chain, open: isOpen(t) };
      });
      byRound.get(round)!.push(column(`c:${ordered[0]!.task.id}`, 'chain', rows, undefined, shared));
    }
    if (loose.length) byRound.get(round)!.push(column(`l:${round}`, 'loose', loose.map((t) => ({ task: t, title: t.task.title, chain: false, open: isOpen(t) }))));
  }

  const bands: MapBand[] = [];
  for (const round of ROUND_ORDER) {
    const columns = byRound.get(round)!;
    if (!columns.length) continue;
    const lines: MapColumn[][] = [];
    for (let i = 0; i < columns.length; i += MAP.maxCols) lines.push(columns.slice(i, i + MAP.maxCols));
    const across = Math.min(columns.length, MAP.maxCols);
    bands.push({
      round,
      columns,
      live: columns.some((c) => c.rows.some((r) => r.open && r.task.state === 'running') || (c.head?.state === 'running')),
      count: columns.reduce((n, c) => n + c.count + (c.head ? 1 : 0), 0),
      width: 2 * MAP.pad + across * MAP.colW + (across - 1) * MAP.colGap,
      height: 2 * MAP.pad + lines.reduce((h, l) => h + Math.max(...l.map((c) => c.height)), 0) + (lines.length - 1) * MAP.colGap,
    });
  }
  const headed = bands.length > 1;
  const withHead = bands.map((b) => (headed ? { ...b, height: b.height + MAP.bandHead } : b));
  return {
    bands: withHead,
    headed,
    width: withHead.reduce((w, b) => Math.max(w, b.width), 0),
    height: withHead.reduce((h, b) => h + b.height, 0) + Math.max(0, withHead.length - 1) * MAP.bandGap,
  };
}
