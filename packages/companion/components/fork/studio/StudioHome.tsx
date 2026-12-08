import { router } from 'expo-router';
import { ChevronRight, CircleCheck, Eye, Laptop, MessagesSquare, Plus, Settings, Users, Workflow } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStudioViewport } from '../../../lib/fork/studio/layout';
import {
  aggregatePlanProgress,
  buildStudioFeed,
  deriveWorkforceShift,
  filterStudioFeed,
  type StudioFeedItem,
  type StudioFilter,
  type WorkerShiftRow,
  type WorkforceShiftSummary,
} from '../../../lib/fork/studio/shift-model';
import { until, useAllNeeds, useLink, useSupports, useView } from '../../../lib/hooks';
import type { ConvSummary, ConvView, HomeView, NeedsYou, PlansView, TasksView } from '../../../lib/link/protocol';
import { displayName } from '../../../lib/names';
import { color, ink, radius, TAB_BAR_H } from '../../../lib/theme';
import { AgentMarkIcon, runtimeMark } from '../../AgentMark';
import { convHref, StepTicker } from '../../Conv';
import { NumbersHome } from '../../Dashboard';
import { MacChatsSheet } from '../../MacChats';
import { Mark } from '../../Mark';
import { answer, NeedButtons, NeedFace, NeedsStack } from '../../Needs';
import { OutputsTopic, Thumb } from '../../Outputs';
import { AwayBand, Screen, StatusShade, useScrolled } from '../../Screen';
import { Segments } from '../../Segments';
import { SentinelHome } from '../../Sentinels';
import { UpdatePill, UpdateSheet } from '../../Update';
import { UsageSheet } from '../../Usage';
import { Card, IconBadge, Pill, Press, StatusDot, T } from '../../ui';
import { ClayPipelineGraphic, PadStageViewport, ProgressRing } from './ClayStage';

/**
 * Studio × Beluga 手机与 Pad 双端首页（B 构图主骨架 + C 优点融合）：
 * - 手机端（< 900pt）：顶部在线头 → 工作室流水线白模横卡 → 2×2 双拼指标卡（Needs You / Plans）→ 胶囊筛选 + 行内拍板与需求流 → 底部 52pt「+ New request」拇指主按钮；
 * - Pad 横屏（>= 900pt）：上半 5:7（左置顶内联拍板与新需求，右多态白模/交付预览舞台与追问条）+ 下半 8:4（左胶囊筛选与双列卡片联动选中，右工人限额换班与交付物双页签）。
 */

const FILTER_OPTIONS: readonly { key: StudioFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'needs', label: 'Needs you' },
  { key: 'running', label: 'Running' },
  { key: 'review', label: 'Review' },
];

export function StudioHome() {
  const { pad } = useStudioViewport();
  const insets = useSafeAreaInsets();
  const { scrolled, onScroll } = useScrolled();
  const [usageOpen, setUsageOpen] = useState(false);
  const [chatsOpen, setChatsOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [filter, setFilter] = useState<StudioFilter>('all');
  const [selectedKey, setSelectedKey] = useState<string | undefined>();
  const [rightTab, setRightTab] = useState<'shift' | 'files'>('shift');
  const [needIdx, setNeedIdx] = useState(0);

  const link = useLink();
  const home = useView<HomeView>('home');
  const plans = useView<PlansView>('plans');
  const tasksSupported = useSupports('tasks');
  const tasks = useView<TasksView>(tasksSupported ? 'tasks' : undefined);
  const sentinelOn = useSupports('sentinel');

  const h = home?.data;
  const needs = useAllNeeds(h?.needsYou);
  const linked = link.phase === 'open';
  const asleep = link.phase === 'asleep';
  const macName = h?.mac.name ?? link.mac?.name ?? link.pairing?.macName ?? 'Your Studio';
  const userName = displayName(h?.me.name);

  const shift = useMemo(() => deriveWorkforceShift(h?.usage ?? [], h?.running ?? []), [h?.usage, h?.running]);
  const planStats = useMemo(() => aggregatePlanProgress(plans?.data), [plans?.data]);

  const needTopics = useMemo(() => {
    const s = new Set<string>();
    for (const n of needs) if (n.topic) s.add(n.topic);
    return s;
  }, [needs]);

  const feed = useMemo(() => {
    const baseOpts = {
      running: h?.running ?? [],
      needTopics,
      ...(plans?.data ? { plans: plans.data } : {}),
      ...(tasks?.data ? { tasks: tasks.data } : {}),
    };
    return buildStudioFeed(baseOpts);
  }, [plans?.data, h?.running, tasks?.data, needTopics]);

  const visibleFeed = useMemo(() => filterStudioFeed(feed, filter), [feed, filter]);
  const selectedItem = useMemo(
    () => feed.find((i) => i.key === selectedKey) ?? visibleFeed[0] ?? feed[0],
    [feed, visibleFeed, selectedKey],
  );

  // 为右下角「交付物」面板订阅当前选中或最近有产出的会话。
  const fallbackOutputTopic = useMemo(
    () => h?.running.find((c) => (c.fresh ?? 0) > 0)?.topic ?? h?.running[0]?.topic,
    [h?.running],
  );
  const inspectedConv = useView<ConvView>(pad ? (selectedItem?.convTopic ?? fallbackOutputTopic) : undefined)?.data;
  const deliverables = inspectedConv?.outputs ?? [];

  const activeNeed: NeedsYou | undefined = needs.length ? needs[needIdx % needs.length] : undefined;

  return (
    <Screen>
      <StatusShade scrolled={scrolled} />
      {pad ? (
        <PadBentoBody
          insetsTop={insets.top}
          insetsBottom={insets.bottom}
          onScroll={onScroll}
          macName={macName}
          userName={userName}
          linked={linked}
          asleep={asleep}
          dialing={link.phase === 'dialing'}
          homeLoaded={Boolean(h)}
          homeAt={home?.at}
          assistant={h?.assistant}
          macChatsCount={h?.macChats?.length ?? 0}
          onOpenChats={() => setChatsOpen(true)}
          onOpenUpdate={() => setUpdateOpen(true)}
          onOpenUsage={() => setUsageOpen(true)}
          needs={needs}
          activeNeed={activeNeed}
          onNextNeed={() => setNeedIdx((i) => i + 1)}
          shift={shift}
          filter={filter}
          onChangeFilter={setFilter}
          items={visibleFeed}
          selected={selectedItem}
          onSelect={(item) => {
            if (selectedItem?.key === item.key) router.push(item.href as never);
            else setSelectedKey(item.key);
          }}
          rightTab={rightTab}
          onChangeRightTab={setRightTab}
          deliverables={deliverables}
          deliverablesTopic={selectedItem?.convTopic ?? fallbackOutputTopic}
        />
      ) : (
        <PhoneBentoBody
          insetsTop={insets.top}
          insetsBottom={insets.bottom}
          onScroll={onScroll}
          macName={macName}
          linked={linked}
          asleep={asleep}
          dialing={link.phase === 'dialing'}
          homeLoaded={Boolean(h)}
          homeAt={home?.at}
          assistant={h?.assistant}
          macChatsCount={h?.macChats?.length ?? 0}
          onOpenChats={() => setChatsOpen(true)}
          onOpenUpdate={() => setUpdateOpen(true)}
          onOpenUsage={() => setUsageOpen(true)}
          needs={needs}
          shift={shift}
          planStats={planStats}
          filter={filter}
          onChangeFilter={setFilter}
          items={visibleFeed}
          sentinelOn={sentinelOn}
        />
      )}

      <UsageSheet usage={h?.usage ?? []} visible={usageOpen} onClose={() => setUsageOpen(false)} />
      <MacChatsSheet window visible={chatsOpen} onClose={() => setChatsOpen(false)} />
      <UpdateSheet visible={updateOpen} onClose={() => setUpdateOpen(false)} />
    </Screen>
  );
}

/** 筛选胶囊栏（C 方案核心效率组件，双端共用）。 */
function FilterPillBar({
  value,
  onChange,
  needsCount,
  reviewCount,
}: {
  readonly value: StudioFilter;
  readonly onChange: (f: StudioFilter) => void;
  readonly needsCount: number;
  readonly reviewCount: number;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {FILTER_OPTIONS.map((opt) => {
        const active = value === opt.key;
        const count = opt.key === 'needs' ? needsCount : opt.key === 'review' ? reviewCount : 0;
        const text = count > 0 ? `${opt.label} · ${count}` : opt.label;
        return (
          <Press
            key={opt.key}
            onPress={() => onChange(opt.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={{
              height: 30,
              paddingHorizontal: 12,
              borderRadius: radius.pill,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: active ? color.primary : color.card,
              borderWidth: active ? 0 : StyleSheet.hairlineWidth * 2,
              borderColor: color.hairlineStrong,
            }}
          >
            <T v="caption" c={active ? color.onPrimary : color.text2} style={{ fontWeight: active ? '600' : '500' }}>
              {text}
            </T>
          </Press>
        );
      })}
    </ScrollView>
  );
}

/** 单行工人排班与限额冷却条。 */
function WorkerShiftItem({ row }: { readonly row: WorkerShiftRow }) {
  const resting = row.status === 'resting';
  const working = row.status === 'working';
  const barTone = resting ? 'rose' : row.fatigued ? 'butter' : 'mint';
  const statusLabel = resting
    ? `Resting${row.resetsAt ? ` · ${until(row.resetsAt)}` : ''}`
    : row.status === 'offline'
      ? 'Not signed in'
      : working
        ? `Working · ${row.usedPct}%`
        : row.meta ?? (row.windowLabel ? `Ready · ${row.usedPct}%` : 'Ready');

  return (
    <View style={{ gap: 5 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        {row.runtime ? <AgentMarkIcon mark={runtimeMark(row.runtime)} size={14} color={color.text2} /> : <Users color={color.text2} size={14} />}
        <T v="caption" c={color.text} numberOfLines={1} style={{ flex: 1, fontWeight: '600' }}>
          {row.provider}
          {row.isDefault ? ' · Default' : ''}
        </T>
        <T v="caption" c={resting ? color.warn : working ? color.ok : color.text3} style={{ fontVariant: ['tabular-nums'] }}>
          {statusLabel}
        </T>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: color.sunken, overflow: 'hidden' }}>
        <View
          style={{
            height: 6,
            width: `${Math.max(row.status === 'offline' ? 0 : 4, row.usedPct)}%`,
            borderRadius: 3,
            backgroundColor: ink[barTone],
            opacity: resting ? 0.75 : 0.55,
          }}
        />
      </View>
    </View>
  );
}

/** 需求/计划卡片（手机单列与 Pad 双列复用）。 */
function FeedItemCard({
  item,
  selected,
  onPress,
  onOpenFull,
}: {
  readonly item: StudioFeedItem;
  readonly selected?: boolean;
  readonly onPress: () => void;
  readonly onOpenFull?: () => void;
}) {
  return (
    <Press onPress={onPress}>
      <Card
        style={{
          padding: 13,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 11,
          ...(selected ? { borderWidth: 1.75, borderColor: color.text } : {}),
        }}
      >
        {item.progress ? (
          <ProgressRing done={item.progress.done} total={item.progress.total} size={38} waiting={item.needsYou} />
        ) : (
          <IconBadge Icon={item.kind === 'review' ? Eye : Workflow} tone={item.needsYou ? 'butter' : 'sky'} size={36} />
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <T v="callout" c={color.text} numberOfLines={1} style={{ fontWeight: '600' }}>
            {item.title}
          </T>
          <T v="caption" c={item.needsYou ? color.warn : color.text2} numberOfLines={1}>
            {item.subtitle}
          </T>
        </View>
        {item.freshOutputs > 0 ? <Pill label={`${item.freshOutputs} new`} tone="butter" /> : null}
        {onOpenFull ? (
          <Press onPress={onOpenFull} hitSlop={8} accessibilityLabel="Open details">
            <ChevronRight color={color.text3} size={18} />
          </Press>
        ) : (
          <ChevronRight color={color.text3} size={18} />
        )}
      </Card>
    </Press>
  );
}

function AskMacCompactRow({
  c,
  chats,
  onChats,
}: {
  readonly c: ConvSummary;
  readonly chats: number;
  readonly onChats: () => void;
}) {
  const working = c.status === 'working' || c.status === 'waiting';
  const many = useSupports('macChats');
  return (
    <Press onPress={() => router.push(convHref(c.topic) as never)} onLongPress={many ? onChats : undefined} accessibilityLabel="Ask your Mac">
      <Card style={{ paddingVertical: 10, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <IconBadge Icon={Laptop} tone="sky" size={32} />
        <View style={{ flex: 1 }}>
          <T v="callout" c={color.text} numberOfLines={1} style={{ fontWeight: '600' }}>
            Ask your Mac
          </T>
          {working ? <StepTicker step={c.last ?? 'Working'} size={12} /> : <T v="caption" numberOfLines={1}>{c.last ?? 'Quick chat or screenshots'}</T>}
        </View>
        {many ? (
          <Press
            onPress={onChats}
            hitSlop={8}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingHorizontal: 9, borderRadius: 15, backgroundColor: color.sunken }}
          >
            <MessagesSquare color={color.text2} size={14} />
            {chats > 1 ? (
              <T v="caption" c={color.text2} style={{ fontWeight: '700' }}>
                {chats}
              </T>
            ) : null}
          </Press>
        ) : (
          <ChevronRight color={color.text3} size={17} />
        )}
      </Card>
    </Press>
  );
}

/** ==================== 手机竖屏版（< 900pt）：B 的 Bento + 52pt 大按钮 + C 的胶囊与行内拍板 ==================== */
function PhoneBentoBody({
  insetsTop,
  insetsBottom,
  onScroll,
  macName,
  linked,
  asleep,
  dialing,
  homeLoaded,
  homeAt,
  assistant,
  macChatsCount,
  onOpenChats,
  onOpenUpdate,
  onOpenUsage,
  needs,
  shift,
  planStats,
  filter,
  onChangeFilter,
  items,
  sentinelOn,
}: {
  readonly insetsTop: number;
  readonly insetsBottom: number;
  readonly onScroll: ReturnType<typeof useScrolled>['onScroll'];
  readonly macName: string;
  readonly linked: boolean;
  readonly asleep: boolean;
  readonly dialing: boolean;
  readonly homeLoaded: boolean;
  readonly homeAt: number | undefined;
  readonly assistant: ConvSummary | undefined;
  readonly macChatsCount: number;
  readonly onOpenChats: () => void;
  readonly onOpenUpdate: () => void;
  readonly onOpenUsage: () => void;
  readonly needs: readonly NeedsYou[];
  readonly shift: WorkforceShiftSummary;
  readonly planStats: ReturnType<typeof aggregatePlanProgress>;
  readonly filter: StudioFilter;
  readonly onChangeFilter: (f: StudioFilter) => void;
  readonly items: readonly StudioFeedItem[];
  readonly sentinelOn: boolean;
}) {
  const dockBottom = TAB_BAR_H + Math.max(insetsBottom, 6);
  const reviewCount = items.filter((i) => i.inReview || i.freshOutputs > 0).length;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        onScroll={onScroll}
        scrollEventThrottle={32}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingTop: insetsTop + 10,
          paddingBottom: dockBottom + 76,
          gap: 12,
        }}
      >
        {/* 顶部在线状态栏 */}
        <View style={{ paddingHorizontal: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Mark size={34} intro={false} />
            <View style={{ flex: 1 }}>
              <T v="heading" numberOfLines={1}>
                {macName}
              </T>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <StatusDot c={linked ? color.ok : dialing ? color.warn : color.text3} size={7} />
              <T v="caption" c={color.text2}>
                {linked ? 'Online' : asleep ? 'Asleep' : dialing ? 'Linking' : 'Away'}
              </T>
            </View>
            <Press
              onPress={() => router.push('/settings')}
              accessibilityLabel="Settings"
              hitSlop={8}
              style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: color.card }}
            >
              <Settings color={color.text2} size={18} />
            </Press>
          </View>
          <UpdatePill onPress={onOpenUpdate} />
          <AwayBand at={homeAt} />
        </View>

        {!homeLoaded ? (
          <Card style={{ marginHorizontal: 16, padding: 20 }}>
            <T v="heading">Reaching your studio…</T>
            <T v="callout" style={{ marginTop: 4 }}>
              Pipeline status and requests will appear here.
            </T>
          </Card>
        ) : (
          <>
            {/* B 骨架：首屏工作室白模状态横卡（点按展开工人排班与用量详情） */}
            <View style={{ paddingHorizontal: 16 }}>
              <Press onPress={onOpenUsage} accessibilityLabel="Workforce shift status">
                <Card style={{ paddingVertical: 12, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <View style={{ flex: 1, gap: 3 }}>
                    <T v="caption" c={color.text2}>
                      AI pipeline · auto-shift
                    </T>
                    <T v="heading" style={{ fontSize: 17 }}>
                      {`${shift.workingCount} working · ${shift.readyCount} ready`}
                    </T>
                    <T v="caption" c={shift.restingCount > 0 ? color.warn : color.text3} numberOfLines={1}>
                      {shift.restingCount > 0
                        ? `${shift.restingCount} at limit, cooling down automatically`
                        : 'Quota rotation active · tap for worker roster'}
                    </T>
                  </View>
                  <ClayPipelineGraphic compact workingCount={shift.workingCount} restingCount={shift.restingCount} />
                </Card>
              </Press>
            </View>

            {/* B 骨架：2×2 双拼指标方块（Needs you + Plans 进度环） */}
            <View style={{ paddingHorizontal: 16, flexDirection: 'row', gap: 10 }}>
              <Press onPress={() => (needs.length > 0 ? onChangeFilter('needs') : router.push('/needs'))} style={{ flex: 1 }}>
                <Card style={{ padding: 14, minHeight: 84, justifyContent: 'space-between' }}>
                  <T v="caption" c={needs.length ? color.warn : color.text2}>
                    Needs you
                  </T>
                  <T v="title" style={{ fontVariant: ['tabular-nums'] }}>
                    {needs.length}
                  </T>
                  <T v="caption" numberOfLines={1}>
                    {needs.length ? 'Tap to review & decide' : 'All clear'}
                  </T>
                </Card>
              </Press>

              <Press onPress={() => router.push('/plans')} style={{ flex: 1 }}>
                <Card style={{ padding: 14, minHeight: 84, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flex: 1, justifyContent: 'space-between', gap: 4 }}>
                    <T v="caption" c={color.text2}>
                      Plans
                    </T>
                    <T v="heading" style={{ fontSize: 18, fontVariant: ['tabular-nums'] }}>
                      {planStats.activeCount}
                    </T>
                    <T v="caption" numberOfLines={1}>
                      {planStats.total ? `${planStats.done}/${planStats.total} tasks` : 'View all'}
                    </T>
                  </View>
                  <ProgressRing done={planStats.done} total={planStats.total} size={42} />
                </Card>
              </Press>
            </View>

            {assistant ? (
              <View style={{ paddingHorizontal: 16 }}>
                <AskMacCompactRow c={assistant} chats={macChatsCount} onChats={onOpenChats} />
              </View>
            ) : null}

            {/* 融合 C 优点：分段筛选胶囊 */}
            <View style={{ paddingHorizontal: 16 }}>
              <FilterPillBar value={filter} onChange={onChangeFilter} needsCount={needs.length} reviewCount={reviewCount} />
            </View>

            {/* 置顶内联拍板卡（支持直接行内点按钮或左右滑） */}
            {(filter === 'all' || filter === 'needs') && needs.length > 0 ? <NeedsStack items={needs} /> : null}

            {/* 过滤后的计划与活跃需求流 */}
            <Animated.View layout={LinearTransition.duration(180)} style={{ paddingHorizontal: 16, gap: 9 }}>
              {items.length > 0 ? (
                items.map((item) => <FeedItemCard key={item.key} item={item} onPress={() => router.push(item.href as never)} />)
              ) : filter !== 'needs' || needs.length === 0 ? (
                <Card style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <IconBadge Icon={CircleCheck} tone="mint" />
                  <View style={{ flex: 1 }}>
                    <T v="callout" c={color.text} style={{ fontWeight: '600' }}>
                      Nothing in this view
                    </T>
                    <T v="caption">Tap + New request below to start a plan or task.</T>
                  </View>
                </Card>
              ) : null}
            </Animated.View>

            {sentinelOn && filter === 'all' ? <SentinelHome /> : null}
            {sentinelOn && filter === 'all' ? <NumbersHome /> : null}
          </>
        )}
      </ScrollView>

      {/* B 骨架：底部拇指区 52pt 实底主动作条（New Request） */}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          left: 16,
          right: 16,
          bottom: dockBottom + 10,
        }}
      >
        <Press
          onPress={() => router.push('/ask')}
          accessibilityLabel="New request"
          style={{
            height: 52,
            borderRadius: radius.m,
            backgroundColor: color.primary,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          <Plus color={color.onPrimary} size={20} strokeWidth={2.2} />
          <T v="heading" c={color.onPrimary} style={{ fontSize: 15.5 }}>
            New request
          </T>
        </Press>
      </View>
    </View>
  );
}

/** ==================== Pad 横屏版（>= 900pt）：5:7 多态舞台 + 8:4 零跳转联动 Bento ==================== */
function PadBentoBody({
  insetsTop,
  insetsBottom,
  onScroll,
  macName,
  userName,
  linked,
  asleep,
  dialing,
  homeLoaded,
  homeAt,
  assistant,
  macChatsCount,
  onOpenChats,
  onOpenUpdate,
  onOpenUsage,
  needs,
  activeNeed,
  onNextNeed,
  shift,
  filter,
  onChangeFilter,
  items,
  selected,
  onSelect,
  rightTab,
  onChangeRightTab,
  deliverables,
  deliverablesTopic,
}: {
  readonly insetsTop: number;
  readonly insetsBottom: number;
  readonly onScroll: ReturnType<typeof useScrolled>['onScroll'];
  readonly macName: string;
  readonly userName: string | undefined;
  readonly linked: boolean;
  readonly asleep: boolean;
  readonly dialing: boolean;
  readonly homeLoaded: boolean;
  readonly homeAt: number | undefined;
  readonly assistant: ConvSummary | undefined;
  readonly macChatsCount: number;
  readonly onOpenChats: () => void;
  readonly onOpenUpdate: () => void;
  readonly onOpenUsage: () => void;
  readonly needs: readonly NeedsYou[];
  readonly activeNeed: NeedsYou | undefined;
  readonly onNextNeed: () => void;
  readonly shift: WorkforceShiftSummary;
  readonly filter: StudioFilter;
  readonly onChangeFilter: (f: StudioFilter) => void;
  readonly items: readonly StudioFeedItem[];
  readonly selected: StudioFeedItem | undefined;
  readonly onSelect: (item: StudioFeedItem) => void;
  readonly rightTab: 'shift' | 'files';
  readonly onChangeRightTab: (t: 'shift' | 'files') => void;
  readonly deliverables: NonNullable<ConvView['outputs']>;
  readonly deliverablesTopic: ConvSummary['topic'] | undefined;
}) {
  const reviewCount = items.filter((i) => i.inReview || i.freshOutputs > 0).length;

  return (
    <ScrollView
      onScroll={onScroll}
      scrollEventThrottle={32}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingTop: Math.max(insetsTop, 16),
        paddingBottom: Math.max(insetsBottom, 24),
        paddingHorizontal: 20,
        gap: 14,
      }}
    >
      {/* Pad 顶栏 */}
      <Animated.View entering={FadeIn.duration(160)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <T v="title" style={{ fontSize: 21 }}>
            {macName}
          </T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: color.card }}>
            <StatusDot c={linked ? color.ok : dialing ? color.warn : color.text3} size={7} />
            <T v="caption" c={color.text2}>
              {linked ? 'Studio online' : asleep ? 'Asleep' : dialing ? 'Linking' : 'Away'}
            </T>
          </View>
          {userName ? <T v="caption" c={color.text3}>{`· ${userName}`}</T> : null}
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Press onPress={onOpenUsage}>
            <Pill
              label={`${shift.workingCount} working · ${shift.restingCount} resting`}
              tone={shift.restingCount > 0 ? 'butter' : 'plain'}
            />
          </Press>
          {assistant ? (
            <Press
              onPress={() => router.push(convHref(assistant.topic) as never)}
              onLongPress={onOpenChats}
              style={{ height: 34, paddingHorizontal: 12, borderRadius: radius.s, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: color.card, borderWidth: StyleSheet.hairlineWidth, borderColor: color.hairlineStrong }}
            >
              <Laptop color={color.text2} size={15} />
              <T v="caption" c={color.text} style={{ fontWeight: '600' }}>
                {macChatsCount > 1 ? `Mac chats (${macChatsCount})` : 'Ask your Mac'}
              </T>
            </Press>
          ) : null}
        </View>
      </Animated.View>

      <UpdatePill onPress={onOpenUpdate} />
      <AwayBand at={homeAt} />

      {!homeLoaded ? (
        <Card style={{ padding: 24 }}>
          <T v="heading">Reaching your studio…</T>
          <T v="callout" style={{ marginTop: 4 }}>
            Your projects, live stage and worker roster will appear here.
          </T>
        </Card>
      ) : (
        <>
          {/* 上半屏 5 : 7 不对称切分：左 5 栏待拍板与新需求，右 7 栏多态白模/实时预览舞台 */}
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'stretch' }}>
            <View style={{ flex: 5, gap: 12, justifyContent: 'space-between' }}>
              <Card style={{ flex: 1, padding: 16, gap: 12, justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <T v="heading" style={{ fontSize: 15.5 }}>
                    {needs.length ? `Needs you (${needs.length})` : 'Decisions & gates'}
                  </T>
                  {needs.length > 1 ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Press onPress={onNextNeed} hitSlop={8}>
                        <T v="caption" c={color.text2} style={{ fontWeight: '600' }}>
                          Next ›
                        </T>
                      </Press>
                      <Press onPress={() => router.push('/needs')} hitSlop={8}>
                        <T v="caption" c={color.info} style={{ fontWeight: '600' }}>
                          All
                        </T>
                      </Press>
                    </View>
                  ) : null}
                </View>

                {activeNeed ? (
                  <View style={{ gap: 12 }}>
                    <NeedFace item={activeNeed} more />
                    <NeedButtons item={activeNeed} onAnswer={(tone) => answer(activeNeed, tone)} />
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 }}>
                    <IconBadge Icon={CircleCheck} tone="mint" />
                    <View style={{ flex: 1 }}>
                      <T v="callout" c={color.text} style={{ fontWeight: '600' }}>
                        No blockers waiting on you
                      </T>
                      <T v="caption">Workers are advancing active milestones automatically.</T>
                    </View>
                  </View>
                )}
              </Card>

              <Press
                onPress={() => router.push('/ask')}
                accessibilityLabel="New request"
                style={{
                  height: 50,
                  borderRadius: radius.m,
                  backgroundColor: color.primary,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                }}
              >
                <Plus color={color.onPrimary} size={19} strokeWidth={2.2} />
                <T v="heading" c={color.onPrimary} style={{ fontSize: 15 }}>
                  New request
                </T>
              </Press>
            </View>

            <View style={{ flex: 7 }}>
              <PadStageViewport
                {...(selected ? { selected } : {})}
                shift={shift}
                needsCount={needs.length}
                {...(assistant?.topic ? { defaultAssistantTopic: assistant.topic } : {})}
              />
            </View>
          </View>

          {/* 下半屏 8 : 4 不对称切分：左 8 栏双列需求联动网格，右 4 栏工人排班 + 交付物面板 */}
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
            <Card style={{ flex: 8, padding: 16, gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <FilterPillBar value={filter} onChange={onChangeFilter} needsCount={needs.length} reviewCount={reviewCount} />
                <Press onPress={() => router.push('/plans')} hitSlop={8}>
                  <T v="caption" c={color.info} style={{ fontWeight: '600' }}>
                    All plans ›
                  </T>
                </Press>
              </View>

              {items.length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  {items.map((item) => (
                    <View key={item.key} style={{ width: '48.8%', flexGrow: 1 }}>
                      <FeedItemCard
                        item={item}
                        selected={selected?.key === item.key}
                        onPress={() => onSelect(item)}
                        onOpenFull={() => router.push(item.href as never)}
                      />
                    </View>
                  ))}
                </View>
              ) : (
                <View style={{ paddingVertical: 24, alignItems: 'center' }}>
                  <T v="callout" c={color.text2}>
                    No matching plans or active conversations.
                  </T>
                </View>
              )}
            </Card>

            <Card style={{ flex: 4, padding: 16, gap: 12 }}>
              <Segments
                value={rightTab}
                onChange={onChangeRightTab}
                options={[
                  { key: 'shift', label: 'Workforce' },
                  { key: 'files', label: 'Deliverables', ...(deliverables.length ? { badge: deliverables.length } : {}) },
                ]}
              />

              {rightTab === 'shift' ? (
                <View style={{ gap: 12 }}>
                  {shift.rows.length > 0 ? (
                    shift.rows.map((row) => <WorkerShiftItem key={row.key} row={row} />)
                  ) : (
                    <T v="caption" c={color.text2}>
                      Worker quota telemetry will appear once agents report usage.
                    </T>
                  )}
                  <Press
                    onPress={onOpenUsage}
                    style={{
                      paddingTop: 8,
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: color.hairline,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <T v="caption" c={color.text2} style={{ fontWeight: '600' }}>
                      Manage default worker & quotas
                    </T>
                    <ChevronRight color={color.text3} size={15} />
                  </Press>
                </View>
              ) : deliverables.length > 0 ? (
                <OutputsTopic.Provider value={deliverablesTopic}>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {deliverables.slice(0, 6).map((o) => (
                      <Thumb key={o.ref} o={o} group={deliverables} w={92} h={92} />
                    ))}
                  </View>
                </OutputsTopic.Provider>
              ) : (
                <View style={{ paddingVertical: 18, gap: 4 }}>
                  <T v="callout" c={color.text2}>
                    No deliverables yet
                  </T>
                  <T v="caption">
                    Screenshots, builds and exported reports from the selected item show here.
                  </T>
                </View>
              )}
            </Card>
          </View>
        </>
      )}
    </ScrollView>
  );
}
