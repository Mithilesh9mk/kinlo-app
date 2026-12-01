import React from 'react';
import { Text, View } from 'react-native';
import { nextMilestone } from '../../lib/sprout/habits';
import type { TodayCounts } from '../../lib/sprout/lines';
import { todayBreakdown, todayTotal } from '../../lib/sprout/moodLabel';
import { ACCENT, CARD, INK, MUTED, RADIUS } from './sproutTheme';

export interface SproutStatTilesProps {
  streakDays: number;
  today: TodayCounts;
}

function Tile({
  label,
  value,
  valueColor,
  unit,
  sub,
  a11y,
}: {
  label: string;
  value: number;
  valueColor: string;
  unit: string;
  sub: string;
  a11y: string;
}) {
  return (
    <View
      accessible
      accessibilityLabel={a11y}
      style={[{ flex: 1, minWidth: 0, backgroundColor: CARD, borderRadius: RADIUS.card, padding: 16 }]}
    >
      <Text style={[{ fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: MUTED }]}>
        {label}
      </Text>
      <Text style={[{ fontSize: 30, fontWeight: '800', color: valueColor, marginTop: 4 }]}>{value}</Text>
      <Text style={[{ fontSize: 13, color: INK }]}>{unit}</Text>
      <Text style={[{ fontSize: 12, color: MUTED, marginTop: 6, lineHeight: 17 }]}>{sub}</Text>
    </View>
  );
}

/**
 * Two equal tiles: the settle-up streak and today's actions. Large numbers for
 * the scan value, small labels. Counts only, never amounts. The footnote explains
 * the streak rule once, here, instead of in a long card.
 */
export function SproutStatTiles({ streakDays, today }: SproutStatTilesProps) {
  const ms = nextMilestone(streakDays);
  const streakUnit = streakDays === 1 ? 'day in a row' : 'days in a row';
  const streakSub =
    streakDays === 0
      ? 'Settle up with a friend to start'
      : ms.remaining === 1
        ? `1 more to reach ${ms.target}`
        : `${ms.remaining} more to reach ${ms.target}`;

  const total = todayTotal(today);
  const todayUnit = total === 1 ? 'thing done' : 'things done';
  const todaySub = todayBreakdown(today);

  return (
    <View style={[{ marginTop: 24 }]}>
      <View style={[{ flexDirection: 'row', gap: 12 }]}>
        <Tile
          label="Settle-up streak"
          value={streakDays}
          valueColor={streakDays > 0 ? ACCENT : MUTED}
          unit={streakUnit}
          sub={streakSub}
          a11y={`Settle-up streak: ${streakDays} ${streakUnit}. ${streakSub}.`}
        />
        <Tile
          label="Today"
          value={total}
          valueColor={INK}
          unit={todayUnit}
          sub={todaySub}
          a11y={`Today: ${total} ${todayUnit}. ${todaySub}.`}
        />
      </View>
      <Text style={[{ fontSize: 12, color: MUTED, marginTop: 8, paddingHorizontal: 4, lineHeight: 17 }]}>
        Only settle-up days count. One day off in between is fine, and levels never go down.
      </Text>
    </View>
  );
}

export default SproutStatTiles;
