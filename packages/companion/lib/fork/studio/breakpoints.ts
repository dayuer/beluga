/**
 * 手机与平板（Pad）纯几何断点常量与计算（无 React Native 运行时依赖，可在 Node 测试中直接调用）。
 */

/** Pad 横屏多栏布局断点（pt）。 */
export const PAD_BREAKPOINT = 900;

/** 判定物理平板设备的最小短边阈值（pt，如 iPad mini 短边 744pt）。 */
export const TABLET_SHORT_SIDE = 600;

/** Pad 左侧固定导航窄轨宽度（pt）。 */
export const NAV_RAIL_W = 72;

export function isTabletDimensions(width: number, height: number): boolean {
  return Math.min(width, height) >= TABLET_SHORT_SIDE;
}

export function isPadWidth(width: number): boolean {
  return width >= PAD_BREAKPOINT;
}

/** Web 预览容器宽度：窄窗口模拟手机（520pt），宽窗口解锁 Pad 全宽（1440pt）。 */
export function webRootFrameStyle(width: number): {
  readonly maxWidth: number;
  readonly width: '100%';
  readonly alignSelf: 'center';
} {
  return {
    maxWidth: isPadWidth(width) ? 1440 : 520,
    width: '100%',
    alignSelf: 'center',
  };
}
