import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Height of the floating tab bar pill. */
export const TAB_BAR_HEIGHT = 64;

/**
 * Gap between the floating tab bar and the bottom of the usable screen.
 * It is added on top of the device's bottom safe-area inset, so the bar
 * clears the Android gesture bar / 3-button navigation and the iOS home
 * indicator. The minimums match the values used before insets were applied.
 */
export function tabBarBottomOffset(bottomInset: number, os: string = Platform.OS): number {
  return os === 'ios' ? Math.max(26, bottomInset + 8) : Math.max(16, bottomInset + 12);
}

/**
 * Where the tab bar sits and how much space it takes, from one place.
 * - `bottom`: the bar's offset from the bottom edge (use in tabBarStyle).
 * - `reserved`: bar offset + bar height, i.e. the distance from the screen
 *   bottom to the top of the bar. Anything that floats above the bar, or any
 *   scroll content that must clear it, builds on this.
 */
export function useTabBarBottom() {
  const insets = useSafeAreaInsets();
  const bottom = tabBarBottomOffset(insets.bottom);
  return { bottom, reserved: bottom + TAB_BAR_HEIGHT };
}
