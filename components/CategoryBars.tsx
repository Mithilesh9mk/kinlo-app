import React from 'react';
import { View, Text, type DimensionValue } from 'react-native';
import { AnimatedPressable } from './AnimatedPressable';
import { categoryMeta } from '../lib/categories';
import { formatINR, tabularNums } from '../lib/format';
import type { CategoryTotal } from '../lib/budget';

interface CategoryBarsProps {
  rows: CategoryTotal[];
  /** The selected category key, when rows are tappable. */
  selected?: string | null;
  /** Makes rows tappable. Tapping the selected row again clears it (null). */
  onSelect?: (category: string | null) => void;
}

const TRACK = '#eeebe6';
const LABEL_WIDTH = 76;
const AMOUNT_WIDTH = 64;

/** Spend by category as horizontal bars. Plain Views only, no chart library. */
export function CategoryBars({ rows, selected = null, onSelect }: CategoryBarsProps) {
  if (rows.length === 0) return null;

  const max = Math.max(...rows.map((r) => r.total));
  const sum = rows.reduce((acc, r) => acc + r.total, 0);
  const anySelected = selected !== null;

  return (
    <View>
      {rows.map((row) => {
        const meta = categoryMeta(row.category);
        const amount = formatINR(row.total, { decimals: 0 });
        const share = sum > 0 ? (row.total / sum) * 100 : 0;
        const fill: DimensionValue = `${Math.max(3, (row.total / max) * 100)}%`;
        const isSelected = selected === row.category;
        const dim = anySelected && !isSelected;
        const a11y = `${meta.label}, ${amount}, ${Math.round(share)} percent`;

        const body = (
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6, opacity: dim ? 0.45 : 1 }}>
            <Text
              numberOfLines={1}
              style={{ width: LABEL_WIDTH, fontSize: 12.5, color: '#1c1c19', fontWeight: isSelected ? '700' : '500' }}
            >
              {meta.label}
            </Text>
            <View style={{ flex: 1, height: 9, borderRadius: 5, backgroundColor: TRACK, overflow: 'hidden', marginHorizontal: 8 }}>
              <View style={{ width: fill, height: 9, borderRadius: 5, backgroundColor: meta.color }} />
            </View>
            <Text
              numberOfLines={1}
              style={[{ width: AMOUNT_WIDTH, textAlign: 'right', fontSize: 11.5, fontWeight: '700', color: '#1c1c19' }, tabularNums]}
            >
              {amount}
            </Text>
          </View>
        );

        if (!onSelect) {
          return (
            <View key={row.category} accessible accessibilityLabel={a11y}>
              {body}
            </View>
          );
        }

        return (
          <AnimatedPressable
            key={row.category}
            onPress={() => onSelect(isSelected ? null : row.category)}
            accessibilityRole="button"
            accessibilityLabel={a11y}
            accessibilityState={{ selected: isSelected }}
            scaleTo={0.98}
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            {body}
          </AnimatedPressable>
        );
      })}
    </View>
  );
}
