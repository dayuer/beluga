import type { Plan } from '@beluga/core/plans/model.js';
import type { PlanView } from '@beluga/core/plans/progress.js';
import { movePlan } from '@beluga/machines/move-plan.js';
import type { ActionItem } from '../components/SpecMenu.js';
import { toast, useBeluga } from '../lib/beluga.js';
import { useActions } from '../lib/actions.js';
import { type MoveTarget, useMoveTargets } from '../machines/move-targets.js';
import { onMachine } from '../machines/pane-model.js';
import { stepSays } from './use-plans.js';
import { placeMark } from '../machines/MachineMark.js';

/**
 * Move To ▸ in a plan's ••• (BLG-806): your other computers (and This Mac, from a computer's page)
 * that can take it now. It stops at once what's at work in it: each agent commits what it has and
 * writes a hand-off note, which goes with the plan, so nobody waits for a turn to end. The move is
 * the page's busy button, step by step, and opens the plan where it went. A move that fails says
 * why and leaves it where it was.
 */

interface Step {
  readonly run: (what: string, doing: string, task: () => Promise<unknown>, done?: string) => Promise<boolean>;
}

/** Whether anything in the plan runs right now (its agents mid-turn): Move To says its agents stop and leave notes. */
export const somethingRuns = (view: PlanView): boolean => view.active.some((t) => t.state === 'running' || t.state === 'asking') || view.milestones.some((m) => m.agentNow);

export function useMoveTo(plan: Plan, view: PlanView, step: Step): ActionItem | undefined {
  const { home } = useBeluga();
  const actions = useActions();
  const where = useMoveTargets();
  if (where.none || plan.movedTo || plan.status === 'done') return undefined;
  const runs = somethingRuns(view);

  const go = (target: MoveTarget): void =>
    void step.run(`move the plan to ${target.place.name}`, `Moving to ${target.place.name}…`, async () => {
      const to = await where.clientFor(target);
      const moved = await movePlan({
        from: where.fromClient,
        to,
        planId: plan.id,
        fromPlace: where.from,
        toPlace: target.place,
        projectThere: (project) => where.projectOn(target, to, project, (words) => stepSays(plan.id, words)),
        stop: true,
        onStep: (_s, words) => stepSays(plan.id, words),
      });
      toast(home, moved.warning ?? `Moved to ${target.place.name}: it carries on there`, moved.warning ? 'warn' : 'success');
      const page = { kind: 'plan' as const, id: moved.planId };
      actions.run({ type: 'view', view: target.machine ? onMachine(target.machine.id, page) : page });
    });

  return {
    label: 'Move To',
    hint: runs ? 'Its agents stop and leave hand-off notes' : 'Its chat, tasks and progress go with it',
    separate: true,
    disabled: !where.targets.length,
    submenu: where.targets.map((t) => ({ label: t.place.name, mark: placeMark(t.machine), onSelect: () => go(t) })),
    onSelect: () => undefined,
  };
}
