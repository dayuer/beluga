import { usagesOf } from '@beluga/agent/usage.js';
import { checkAvailability } from '@beluga/fork/workforce/bench.js';
import { collectWorkers, workerKeyOf } from '@beluga/fork/workforce/profiles.js';
import { WORKER_TIERS, type WorkerProfileOverride, type WorkerTier, type WorkforceSettings as WorkforcePrefs } from '@beluga/fork/workforce/schema.js';
import { agentName } from '@beluga/shared/agent-label.js';
import { resetWords } from '@beluga/shared/run-failure.js';
import { Select } from '../../components/Select.js';
import { Button } from '../../components/ui.js';
import { Group, Row, Switch } from '../../dialogs/settings-controls.js';
import { toast, useApi, useApp, useBeluga } from '../../lib/beluga.js';

/**
 * Settings › Agent › Workforce：展示并微调本机所有已接入模型的在岗/休息状态、能力档位与自动排班开关。
 */

const TIER_LABELS: Readonly<Record<WorkerTier, string>> = {
  frontier: 'Frontier',
  workhorse: 'Workhorse',
  fast: 'Fast',
};

export function WorkforceSettings() {
  const api = useApi();
  const { client } = useBeluga();
  const wf = useApp((st) => st.prefs.workforce);
  const runtimes = useApp((st) => st.runtimes);
  const models = useApp((st) => st.models);
  const self = useApp((st) => st.self);

  const enabled = wf?.enabled !== false;
  const crossReview = wf?.crossReview !== false;
  const overrides = wf?.profiles ?? {};
  // 显示全量已安装候选（含被手动关闭排班的模型，方便重新打开）
  const allWorkers = collectWorkers(runtimes, models);
  const usages = usagesOf(self);
  const now = Date.now();

  const save = (next: WorkforcePrefs | null): void => {
    void api.session.setPrefs({ workforce: next }).catch((err: unknown) => toast(client, err instanceof Error ? err.message : String(err), 'error'));
  };

  const patch = (partial: Partial<WorkforcePrefs>): void => {
    save({
      enabled,
      crossReview,
      ...(Object.keys(overrides).length ? { profiles: overrides } : {}),
      ...partial,
    });
  };

  const patchWorker = (key: string, change: Partial<WorkerProfileOverride>): void => {
    const prev = overrides[key] ?? {};
    const merged: WorkerProfileOverride = { ...prev, ...change };
    const nextProfiles = { ...overrides, [key]: merged };
    patch({ profiles: nextProfiles });
  };

  return (
    <Group title="Workforce">
      <Row
        label="Dispatch tasks and rotate on usage limits"
        detail="Assigns each task by its domain, complexity and cost. When a model hits its usage limit, it rests until reset and the next available model takes over at once."
      >
        <Switch label="Dispatch tasks and rotate on usage limits" on={enabled} onChange={(v) => patch({ enabled: v })} />
      </Row>
      <Row
        label="Cross-review new plan drafts"
        detail="A model from another vendor checks each new plan draft for gaps and task boundaries before work starts."
      >
        <Switch label="Cross-review new plan drafts" on={crossReview} onChange={(v) => patch({ crossReview: v })} />
      </Row>
      {enabled && allWorkers.length > 0
        ? allWorkers.map((base) => {
            const key = workerKeyOf(base.agent);
            const ov = overrides[key];
            const workerOn = ov?.enabled !== false;
            const tier = ov?.tier ?? base.tier;
            const domains = ov?.domains?.length ? ov.domains : base.domains;
            const avail = checkAvailability(base.agent, usages, undefined, now);
            const statusWords = !workerOn
              ? 'Off roster'
              : avail.resting
                ? `Resting${avail.until ? ` · resets ${resetWords(avail.until, now)}` : ''}`
                : avail.usedPct > 0
                  ? `On duty · ${avail.usedPct}% used`
                  : 'On duty';
            const detail = `${statusWords} · ${base.costKind} · ${domains.join(', ')}`;
            const title = agentName(base.agent, { model: true });
            return (
              <Row key={key} label={title} detail={detail}>
                <Select
                  size="small"
                  label={`${title} tier`}
                  value={tier}
                  onChange={(v) => patchWorker(key, { tier: v as WorkerTier })}
                  options={WORKER_TIERS.map((t) => ({ value: t, label: TIER_LABELS[t] }))}
                />
                <Switch label={`Include ${title}`} on={workerOn} onChange={(v) => patchWorker(key, { enabled: v })} />
              </Row>
            );
          })
        : null}
      {Object.keys(overrides).length > 0 ? (
        <Row label="Model profiles" detail="Customized tiers or roster switches on this computer.">
          <Button size="small" onClick={() => patch({ profiles: undefined })}>
            Reset Profiles
          </Button>
        </Row>
      ) : null}
    </Group>
  );
}
