import { router, Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { House, Layers, MessageCircle, Plus, Settings, Users } from 'lucide-react-native';
import { Platform, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NAV_RAIL_W, useStudioViewport, webRootFrameStyle } from '../../../lib/fork/studio/layout';
import { useView, useVisibleNeeds } from '../../../lib/hooks';
import type { HomeView } from '../../../lib/link/protocol';
import { color } from '../../../lib/theme';
import { Mark } from '../../Mark';
import { TabBar } from '../../TabBar';
import { haptic, Press } from '../../ui';

/**
 * 手机与 Pad 双端自适应页签壳层：
 * - 手机 / 窄屏（< 900pt）：保持原有的底部 5 槽拇指 TabBar；
 * - Pad 横屏（>= 900pt）：将导航收拢为左侧 72pt 实色导航窄轨（Navigation Rail），释放平板纵向全画布。
 */

const ICONS = { index: House, work: Layers, chats: MessageCircle, people: Users } as const;
const LABELS = { index: 'Home', work: 'Work', chats: 'Chats', people: 'People' } as const;

export function useRootWebStyle(): ViewStyle | undefined {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' ? webRootFrameStyle(width) : undefined;
}

function PadNavRail({ state, navigateToTab }: Pick<BottomTabBarProps, 'state' | 'navigateToTab'>) {
  const insets = useSafeAreaInsets();
  const home = useView<HomeView>('home');
  const needs = useVisibleNeeds(home?.data.needsYou);
  const badges: Record<string, number> = {
    index: needs.length,
    work: home?.data.unread.work ?? 0,
    chats: home?.data.unread.chats ?? 0,
    people: 0,
  };

  const renderItem = (route: (typeof state.routes)[number], i: number) => {
    const name = route.name as keyof typeof ICONS;
    const Icon = ICONS[name] ?? House;
    const active = state.index === i;
    const badge = badges[name] ?? 0;
    return (
      <Press
        key={route.key}
        onPress={() => !active && navigateToTab(route.key)}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        accessibilityLabel={LABELS[name]}
        style={{
          width: 56,
          height: 52,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 3,
          backgroundColor: active ? color.sunken : 'transparent',
        }}
      >
        <View>
          <Icon color={active ? color.text : color.text3} size={21} strokeWidth={active ? 2 : 1.75} />
          {badge > 0 ? (
            <View
              style={{
                position: 'absolute',
                top: -5,
                right: -10,
                minWidth: 17,
                height: 17,
                paddingHorizontal: 4,
                borderRadius: 9,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: name === 'index' ? color.error : color.text,
                borderWidth: 2,
                borderColor: color.bar,
              }}
            >
              <Text style={{ color: color.bar, fontSize: 10, fontWeight: '800' }}>
                {badge > 9 ? '9+' : badge}
              </Text>
            </View>
          ) : null}
        </View>
        <Text style={{ fontSize: 10.5, fontWeight: active ? '600' : '500', color: active ? color.text : color.text3 }}>
          {LABELS[name]}
        </Text>
      </Press>
    );
  };

  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        width: NAV_RAIL_W + insets.left,
        paddingLeft: insets.left,
        paddingTop: Math.max(insets.top, 14),
        paddingBottom: Math.max(insets.bottom, 14),
        backgroundColor: color.bar,
        borderRightWidth: StyleSheet.hairlineWidth,
        borderRightColor: color.hairlineStrong,
        alignItems: 'center',
        justifyContent: 'space-between',
        zIndex: 20,
      }}
    >
      <View style={{ alignItems: 'center', gap: 10 }}>
        <View style={{ marginBottom: 6 }}>
          <Mark size={30} intro={false} />
        </View>
        {state.routes.slice(0, 2).map((r, i) => renderItem(r, i))}
        <Press
          haptics={false}
          onPress={() => {
            haptic.commit();
            router.push('/ask');
          }}
          accessibilityLabel="New request"
          style={{
            width: 42,
            height: 42,
            borderRadius: 21,
            marginVertical: 4,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: color.primary,
          }}
        >
          <Plus color={color.onPrimary} size={21} strokeWidth={2} />
        </Press>
        {state.routes.slice(2).map((r, i) => renderItem(r, i + 2))}
      </View>

      <Press
        onPress={() => router.push('/settings')}
        accessibilityLabel="Settings"
        hitSlop={8}
        style={{
          width: 40,
          height: 40,
          borderRadius: 20,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.sunken,
        }}
      >
        <Settings color={color.text2} size={19} />
      </Press>
    </View>
  );
}

export function StudioTabsLayout() {
  const { pad } = useStudioViewport();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      tabBar={(props) => (pad ? <PadNavRail state={props.state} navigateToTab={props.navigateToTab} /> : <TabBar {...props} />)}
      screenOptions={{
        headerShown: false,
        sceneStyle: {
          backgroundColor: color.bg,
          ...(pad ? { marginLeft: NAV_RAIL_W + insets.left } : {}),
        },
        animation: 'shift',
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="work" options={{ title: 'Work' }} />
      <Tabs.Screen name="chats" options={{ title: 'Chats' }} />
      <Tabs.Screen name="people" options={{ title: 'People' }} />
    </Tabs>
  );
}
