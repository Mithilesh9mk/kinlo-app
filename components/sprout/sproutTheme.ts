/**
 * Sprout screen colour tokens (spec section 5). The Sprout screen takes its
 * colours from here only, never from hex literals in the components. Light
 * theme only for now; a dark set can be added here later without touching screens.
 */
export const INK = '#1c1c19';
export const MUTED = '#404940';
export const PRIMARY = '#004c22';
export const LEAF = '#166534';
/** Streak terracotta: the streak number only. */
export const ACCENT = '#9A3F1C';
/** Stage tint for good moods: a pale leaf, so Sprout has a place to stand. */
export const STAGE_GOOD = '#E7F2E8';
/** Stage tint for quiet moods (droopy, sad, grumpy): calm grey, resting not in trouble. */
export const STAGE_QUIET = '#EBE8E3';
/** White surface for cheer-up card and stat tiles. */
export const CARD = '#FFFFFF';
/** Mood chip dot for quiet moods: calm grey, never alarming. */
export const QUIET_DOT = '#8a8a80';
/** Existing divider colour. */
export const HAIRLINE = 'rgba(0,76,34,0.08)';
/** Chevrons and unchecked icons. */
export const CHEVRON = '#707a6f';

export const RADIUS = { stage: 28, card: 16, pill: 999 } as const;

export const tokens = {
  INK,
  MUTED,
  PRIMARY,
  LEAF,
  ACCENT,
  STAGE_GOOD,
  STAGE_QUIET,
  CARD,
  QUIET_DOT,
  HAIRLINE,
  CHEVRON,
  RADIUS,
} as const;
