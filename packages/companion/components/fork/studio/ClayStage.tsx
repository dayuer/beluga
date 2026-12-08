import { router } from 'expo-router';
import { ArrowUp, ArrowUpRight, Check, CircleDot, Eye, Layers, Workflow } from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import Svg, { Circle, Ellipse, Line, Path, Polygon, Rect } from 'react-native-svg';
import type { StudioFeedItem, WorkforceShiftSummary } from '../../../lib/fork/studio/shift-model';
import { useView } from '../../../lib/hooks';
import { calls } from '../../../lib/link/calls';
import type { ConvView, PlanView, Topic } from '../../../lib/link/protocol';
import { store } from '../../../lib/store';
import { color, elevation, radius } from '../../../lib/theme';
import { convHref, Prose, StepTicker } from '../../Conv';
import { OutputsTopic, Thumb } from '../../Outputs';
import { Segments } from '../../Segments';
import { Card, haptic, Pill, Press, StatusDot, T } from '../../ui';

/**
 * 1. `ProgressRing`：与 Studio 移动端一致的圆环进度指示器；
 * 2. `ClayPipelineGraphic`：零配色、零毛玻璃的等轴测纯白立体流水线白模主视觉占位；
 * 3. `PadStageViewport`：Pad 横屏右上 7 栏多态舞台（融合 B 的全局白模沙盘 + C 的原地交付预览与内联追问）。
 */

export function ProgressRing({
  done,
  total,
  size = 40,
  waiting = false,
}: {
  readonly done: number;
  readonly total: number;
  readonly size?: number;
  readonly waiting?: boolean;
}) {
  const strokeWidth = 3;
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const ratio = total > 0 ? Math.min(1, Math.max(0, done / total)) : 0;
  const offset = c * (1 - ratio);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color.hairlineStrong} strokeWidth={strokeWidth} fill="none" />
        {ratio > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={waiting ? color.warn : color.text}
            strokeWidth={strokeWidth}
            strokeDasharray={`${c} ${c}`}
            strokeDashoffset={offset}
            strokeLinecap="round"
            fill="none"
          />
        ) : null}
      </Svg>
      <T v="caption" c={color.text} style={{ position: 'absolute', fontSize: 10.5, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
        {total > 0 ? `${done}/${total}` : '0'}
      </T>
    </View>
  );
}

/** 纯白无材质等轴测流水线立体白模 SVG（仅使用主题中性灰白 Token，无发光或渐变）。 */
export function ClayPipelineGraphic({
  compact = false,
  workingCount = 0,
  restingCount = 0,
}: {
  readonly compact?: boolean;
  readonly workingCount?: number;
  readonly restingCount?: number;
}) {
  const w = compact ? 104 : 300;
  const h = compact ? 74 : 146;
  return (
    <Svg width={w} height={h} viewBox="0 0 300 146">
      {/* 柔和投影底盘 */}
      <Ellipse cx="150" cy="124" rx="116" ry="15" fill={color.sunken} />
      {/* 等轴测白模基座侧壁与顶面 */}
      <Path
        d="M46 98 L150 124 L254 98 L254 109 L150 135 L46 109 Z"
        fill={color.bg}
        stroke={color.hairlineStrong}
        strokeWidth="1.2"
      />
      <Polygon
        points="46,98 150,72 254,98 150,124"
        fill={elevation.card.surface}
        stroke={color.text3}
        strokeWidth="1.2"
      />
      {/* 规划工位立方白模（左） */}
      <Rect
        x="78"
        y="46"
        width="38"
        height="42"
        rx="4"
        fill={elevation.card.surface}
        stroke={color.text2}
        strokeWidth="1.3"
      />
      <Line x1="116" y1="67" x2="132" y2="67" stroke={color.text3} strokeWidth="1.2" strokeDasharray="3 3" />
      {/* 主力实现工位高塔白模（中） */}
      <Rect
        x="132"
        y="28"
        width="44"
        height="60"
        rx="5"
        fill={elevation.card.surface}
        stroke={color.text}
        strokeWidth="1.4"
      />
      <Rect x="140" y="38" width="28" height="8" rx="2" fill={color.sunken} />
      <Rect x="140" y="51" width="20" height="8" rx="2" fill={color.sunken} />
      <Line x1="176" y1="67" x2="194" y2="67" stroke={color.text3} strokeWidth="1.2" strokeDasharray="3 3" />
      {/* 验收与换班球体白模（右） */}
      <Circle
        cx="214"
        cy="66"
        r="20"
        fill={elevation.card.surface}
        stroke={color.text2}
        strokeWidth="1.3"
      />
      {/* 极简状态标点：在岗绿点 / 撞限休息琥珀点 */}
      {workingCount > 0 ? <Circle cx="154" cy="20" r="4" fill={color.ok} /> : null}
      {restingCount > 0 ? <Circle cx="214" cy="38" r="4" fill={color.warn} /> : null}
    </Svg>
  );
}

type StageMode = 'stage' | 'preview' | 'plan';

export function PadStageViewport({
  selected,
  shift,
  needsCount,
  defaultAssistantTopic,
}: {
  readonly selected?: StudioFeedItem;
  readonly shift: WorkforceShiftSummary;
  readonly needsCount: number;
  readonly defaultAssistantTopic?: Topic;
}) {
  const [mode, setMode] = useState<StageMode>('stage');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const convView = useView<ConvView>(selected?.convTopic)?.data;
  const planView = useView<PlanView>(selected?.planTopic)?.data;
  const outputs = convView?.outputs ?? [];
  const milestones = planView?.milestones ?? [];
  const lastClaudeTurn = [...(convView?.turns ?? [])].reverse().find((t) => t.who === 'claude' && t.prose.text);
  const liveTurn = [...(convView?.turns ?? [])].reverse().find((t) => t.who === 'claude' && t.status === 'working');

  // 选中了带交付物的会话时，若用户切在 preview 或 plan 则保持，默认仍可一键切换三态。
  const effectiveMode: StageMode =
    mode === 'plan' && !selected?.planTopic
      ? selected?.convTopic
        ? 'preview'
        : 'stage'
      : mode;

  const replyTopic = selected?.convTopic ?? planView?.topic ?? defaultAssistantTopic;

  const submitFollowUp = () => {
    const text = draft.trim();
    if (!text || !replyTopic || sending) return;
    setSending(true);
    haptic.commit();
    void store
      .call(calls.send(replyTopic, text))
      .then(() => {
        setDraft('');
        store.toast({ text: 'Sent to studio agent', tone: 'ok' });
      })
      .catch((e: Error) => store.toast({ text: e.message, tone: 'error' }))
      .finally(() => setSending(false));
  };

  return (
    <Card style={{ flex: 1, padding: 14, gap: 12, justifyContent: 'space-between' }}>
      {/* 顶部模式切换 + 打开完整页入口 */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Segments
            value={effectiveMode}
            onChange={(m) => setMode(m)}
            options={[
              { key: 'stage', label: 'Studio stage', Icon: Layers },
              { key: 'preview', label: 'Live preview', Icon: Eye, ...(outputs.length ? { badge: outputs.length } : {}) },
              ...(selected?.planTopic || milestones.length
                ? [{ key: 'plan' as const, label: 'Milestones', Icon: Workflow, ...(milestones.length ? { badge: milestones.length } : {}) }]
                : []),
            ]}
          />
        </View>
        {selected ? (
          <Press
            onPress={() => router.push(selected.href as never)}
            accessibilityLabel="Open full screen"
            style={{
              height: 34,
              paddingHorizontal: 10,
              borderRadius: radius.s,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              backgroundColor: color.sunken,
            }}
          >
            <T v="caption" c={color.text} style={{ fontWeight: '600' }}>
              Open
            </T>
            <ArrowUpRight color={color.text2} size={14} />
          </Press>
        ) : null}
      </View>

      {/* 主视口区域：白模沙盘 / 实时交付预览 / 计划里程碑 */}
      {effectiveMode === 'stage' ? (
        <View
          style={{
            flex: 1,
            minHeight: 176,
            borderRadius: radius.m,
            borderWidth: StyleSheet.hairlineWidth * 2,
            borderColor: color.hairline,
            backgroundColor: color.bg,
            padding: 12,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ClayPipelineGraphic workingCount={shift.workingCount} restingCount={shift.restingCount} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
            <StatusDot c={shift.workingCount > 0 ? color.ok : color.text3} size={7} />
            <T v="caption" c={color.text2} numberOfLines={1}>
              {selected
                ? `${selected.title} · ${selected.subtitle}`
                : `${shift.workingCount} working · ${shift.readyCount} ready${shift.restingCount ? ` · ${shift.restingCount} resting` : ''}${needsCount ? ` · ${needsCount} waiting on you` : ''}`}
            </T>
          </View>
        </View>
      ) : effectiveMode === 'preview' ? (
        <ScrollView style={{ flex: 1, maxHeight: 200 }} contentContainerStyle={{ gap: 10 }}>
          {selected ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <T v="heading" numberOfLines={1} style={{ flex: 1, fontSize: 15 }}>
                {selected.title}
              </T>
              {selected.agentLabel ? <Pill label={selected.agentLabel} /> : null}
            </View>
          ) : null}
          {liveTurn?.step ? <StepTicker step={liveTurn.step} /> : null}
          {outputs.length ? (
            <OutputsTopic.Provider value={selected?.convTopic}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {outputs.slice(0, 8).map((o) => (
                  <Thumb key={o.ref} o={o} group={outputs} w={98} h={98} />
                ))}
              </ScrollView>
            </OutputsTopic.Provider>
          ) : null}
          {lastClaudeTurn ? (
            <View style={{ padding: 10, borderRadius: radius.m, backgroundColor: color.sunken }}>
              <Prose prose={lastClaudeTurn.prose} size={13.5} color={color.text2} />
            </View>
          ) : !outputs.length ? (
            <View style={{ paddingVertical: 28, alignItems: 'center', gap: 6 }}>
              <T v="callout" c={color.text2}>
                {selected ? 'No deliverables attached yet' : 'Select a plan or active request below to inspect its live preview'}
              </T>
              {selected?.convTopic ? (
                <Press onPress={() => router.push(convHref(selected.convTopic!))}>
                  <T v="caption" c={color.info} style={{ fontWeight: '600' }}>
                    Open conversation ›
                  </T>
                </Press>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      ) : (
        <ScrollView style={{ flex: 1, maxHeight: 200 }} contentContainerStyle={{ gap: 8 }}>
          {milestones.length ? (
            milestones.map((m, idx) => {
              const mDone = m.tasks.filter((t) => t.state === 'done').length;
              return (
                <View
                  key={m.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingVertical: 8,
                    paddingHorizontal: 10,
                    borderRadius: radius.s,
                    backgroundColor: color.sunken,
                  }}
                >
                  {m.state === 'done' ? <Check color={color.ok} size={15} /> : <CircleDot color={color.text2} size={15} />}
                  <View style={{ flex: 1 }}>
                    <T v="callout" c={color.text} numberOfLines={1} style={{ fontWeight: '600', fontSize: 13.5 }}>
                      {`${idx + 1}. ${m.title}`}
                    </T>
                    <T v="caption" numberOfLines={1}>
                      {m.agentNow?.text ?? `${mDone}/${m.tasks.length} tasks done`}
                    </T>
                  </View>
                  <Pill label={m.state} tone={m.state === 'waiting' ? 'butter' : 'plain'} />
                </View>
              );
            })
          ) : (
            <View style={{ paddingVertical: 28, alignItems: 'center' }}>
              <T v="callout" c={color.text2}>
                Milestones will appear here once the plan is drafted.
              </T>
            </View>
          )}
        </ScrollView>
      )}

      {/* 融合 C 优点：舞台底部常驻内联追问与指令条（无需跳页） */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingLeft: 12,
          paddingRight: 6,
          height: 42,
          borderRadius: radius.m,
          borderWidth: 1,
          borderColor: color.hairlineStrong,
          backgroundColor: color.bg,
        }}
      >
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={submitFollowUp}
          returnKeyType="send"
          editable={Boolean(replyTopic) && !sending}
          placeholder={
            selected
              ? `Follow up on "${selected.title}"…`
              : replyTopic
                ? 'Ask your studio or steer the pipeline…'
                : 'Select an item or tap + New request…'
          }
          placeholderTextColor={color.text3}
          style={{ flex: 1, color: color.text, fontSize: 13.5, paddingVertical: 6 }}
        />
        <Press
          onPress={submitFollowUp}
          disabled={!draft.trim() || !replyTopic || sending}
          accessibilityLabel="Send follow-up"
          style={{
            width: 30,
            height: 30,
            borderRadius: 15,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: draft.trim() && replyTopic ? color.primary : color.sunken,
          }}
        >
          <ArrowUp color={draft.trim() && replyTopic ? color.onPrimary : color.text3} size={16} strokeWidth={2.2} />
        </Press>
      </View>
    </Card>
  );
}
