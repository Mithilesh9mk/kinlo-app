/**
 * Which home-screen widget layout fits a widget of a given size.
 *
 * THIS FILE MIRRORS `KinloWidgetProvider.layoutFor()` in plugins/withKinloWidget.js
 * (the Kotlin the plugin writes at prebuild). Change a threshold in both, and in
 * tests/widget-layout.test.ts. The Kotlin side uses it on Android 8 to 11; on
 * Android 12+ the same buckets are expressed as the SizeF keys of the responsive
 * RemoteViews map (see the comment there): exactly mini (110,50), row (180,50),
 * wide (320,50), tall (180,110); the system takes the largest-area entry that fits.
 *
 * Sizes are in dp. A widget at least 180dp wide AND 110dp tall gets the tall
 * layout (budget area, then Split, Scan, Manual). Otherwise width decides:
 *   < 180dp          mini  three icon-only buttons (even when tall)
 *   180dp to < 320dp row   icon over label
 *   >= 320dp         wide  icon beside label
 */
export type WidgetLayout = 'mini' | 'row' | 'wide' | 'tall';

export const WIDGET_TALL_MIN_HEIGHT_DP = 110;
export const WIDGET_TALL_MIN_WIDTH_DP = 180;
export const WIDGET_ROW_MIN_WIDTH_DP = 180;
export const WIDGET_WIDE_MIN_WIDTH_DP = 320;

export function widgetLayoutFor(widthDp: number, heightDp: number): WidgetLayout {
  // An unknown size should never leave the widget blank: use today's layout.
  if (!Number.isFinite(widthDp) || !Number.isFinite(heightDp)) return 'row';
  if (heightDp >= WIDGET_TALL_MIN_HEIGHT_DP && widthDp >= WIDGET_TALL_MIN_WIDTH_DP) return 'tall';
  if (widthDp < WIDGET_ROW_MIN_WIDTH_DP) return 'mini';
  if (widthDp < WIDGET_WIDE_MIN_WIDTH_DP) return 'row';
  return 'wide';
}
