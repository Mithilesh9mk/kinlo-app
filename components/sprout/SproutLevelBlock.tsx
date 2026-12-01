import React from 'react';
import { Text, View } from 'react-native';
import { SproutProgress } from './SproutProgress';
import { INK, LEAF, MUTED } from './sproutTheme';

export interface SproutLevelBlockProps {
  level: number;
  levelName: string;
  /** Current era name (e.g. "Fruiting"), or null before the first era. */
  eraName: string | null;
  points: number;
  toNext: { remaining: number; nextName: string };
  /** Progress to the next level, 0 to 1. */
  fraction: number;
}

/**
 * Level name, progress and points. No card: it sits on the page under the stage,
 * so points are visible text (not only in the screen reader label).
 */
export function SproutLevelBlock({ level, levelName, eraName, points, toNext, fraction }: SproutLevelBlockProps) {
  const eyebrow = `LEVEL ${level}${eraName ? ` · ${eraName.toUpperCase()} ERA` : ''}`;
  const pointsText = `${points} ${points === 1 ? 'point' : 'points'}`;
  const a11y = `${levelName}, level ${level}${eraName ? `, ${eraName} era` : ''}. ${pointsText}. ${toNext.remaining} to go to ${toNext.nextName}.`;
  return (
    <View accessible accessibilityLabel={a11y} style={[{ marginTop: 20, paddingHorizontal: 4 }]}>
      <Text style={[{ fontSize: 12, fontWeight: '700', letterSpacing: 1, color: LEAF }]}>{eyebrow}</Text>
      <Text style={[{ fontSize: 26, fontWeight: '800', color: INK, marginTop: 2 }]}>{levelName}</Text>
      <SproutProgress fraction={fraction} />
      <View style={[{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }]}>
        <Text style={[{ fontSize: 13, color: MUTED }]}>{pointsText}</Text>
        <Text style={[{ fontSize: 13, color: MUTED }]}>{`${toNext.remaining} to go to ${toNext.nextName}`}</Text>
      </View>
    </View>
  );
}

export default SproutLevelBlock;
