import { Dimensions, useWindowDimensions } from 'react-native';
import {
  isPadWidth,
  isTabletDimensions,
  NAV_RAIL_W,
  PAD_BREAKPOINT,
  TABLET_SHORT_SIDE,
  webRootFrameStyle,
} from './breakpoints';

export { isPadWidth, isTabletDimensions, NAV_RAIL_W, PAD_BREAKPOINT, TABLET_SHORT_SIDE, webRootFrameStyle };

export function isTabletDevice(): boolean {
  const { width, height } = Dimensions.get('window');
  return isTabletDimensions(width, height);
}

export function useStudioViewport(): {
  readonly width: number;
  readonly height: number;
  readonly pad: boolean;
  readonly tablet: boolean;
} {
  const { width, height } = useWindowDimensions();
  return {
    width,
    height,
    pad: isPadWidth(width),
    tablet: isTabletDimensions(width, height),
  };
}
