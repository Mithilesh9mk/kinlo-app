import React from 'react';
import { View, Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { AnimatedPressable } from './AnimatedPressable';
import { tabularNums } from '../lib/format';
import type { BudgetCopy, BudgetNumbers } from '../lib/budget';

interface Props {
  numbers: BudgetNumbers;
  copy: BudgetCopy;
  /** Set when the numbers come from the offline copy, "as of 9:40 PM". */
  cachedAt?: string | null;
  onPress: () => void;
}

const GREEN = '#004c22';
const AMBER = '#d97706';

/**
 * Home's budget card. It takes the Personal Spending card's slot once a budget
 * exists. The decision: "can I spend on this right now?", so today's amount is
 * the one big line and everything else recedes. Amber from 90% used, never red.
 */
export function BudgetCard({ numbers, copy, cachedAt, onPress }: Props) {
  const asOf = cachedAt
    ? new Date(cachedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
    : null;

  return (
    <AnimatedPressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={copy.a11y}
      className="rounded-2xl p-4"
      style={{ backgroundColor: 'rgba(139,215,155,0.2)', borderWidth: 1, borderColor: 'rgba(0,76,34,0.2)' }}
    >
      <View className="flex-row gap-4 items-center">
        <View className="w-12 h-12 rounded-full bg-white items-center justify-center shadow-sm">
          <MaterialIcons name="savings" size={24} color={GREEN} />
        </View>
        <View className="flex-1">
          <Text className="text-xs font-bold uppercase tracking-wider mb-0.5" style={{ color: GREEN }}>
            This month's budget
          </Text>
          <Text className="text-2xl font-bold text-on-surface" numberOfLines={1} style={tabularNums}>
            {copy.primary}
          </Text>
          <Text className="text-sm text-on-surface-variant" numberOfLines={1} style={tabularNums}>
            {copy.secondary}
          </Text>
        </View>
        <MaterialIcons name="chevron-right" size={24} color={GREEN} />
      </View>
      <View className="mt-3 rounded-full overflow-hidden" style={{ height: 4, backgroundColor: 'rgba(0,76,34,0.12)' }}>
        <View
          style={{
            height: 4,
            width: `${Math.round(numbers.usedFraction * 100)}%`,
            backgroundColor: numbers.nearLimit ? AMBER : GREEN,
            borderRadius: 2,
          }}
        />
      </View>
      <Text className="text-xs text-on-surface-variant mt-1.5" numberOfLines={1} style={tabularNums}>
        {asOf ? `${copy.bar}. As of ${asOf}` : copy.bar}
      </Text>
    </AnimatedPressable>
  );
}
