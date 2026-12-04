import React from 'react';
import { View, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { AnimatedPressable } from './AnimatedPressable';
import { BudgetCard } from './BudgetCard';
import { tabularNums, formatINR } from '../lib/format';
import type { useBudgetSummary } from '../hooks/useBudgetSummary';

/**
 * Top of Personal Spending. With a budget: today's amount (tap to edit) and a
 * quiet line saying what counts. Without one: a single setup card. Nothing
 * while loading, with the flag off, or when the read failed, so this screen
 * looks as before whenever budgets are not available.
 */
export function BudgetBlock({
  budget,
  waiting,
}: {
  budget: ReturnType<typeof useBudgetSummary>;
  /** SMS payments waiting to be added. Shown as one line under the card. */
  waiting?: { count: number; total: number } | null;
}) {
  const router = useRouter();

  if (budget.status === 'ready' && budget.numbers && budget.copy) {
    return (
      <View className="mb-5">
        <BudgetCard
          numbers={budget.numbers}
          copy={budget.copy}
          cachedAt={budget.cachedAt}
          onPress={() => router.push('/budget/setup' as any)}
        />
        {waiting && waiting.count > 0 ? (
          <AnimatedPressable
            onPress={() => router.push('/finance/payments' as any)}
            accessibilityRole="button"
            accessibilityLabel={`${waiting.count} ${waiting.count === 1 ? 'payment' : 'payments'} waiting, ${formatINR(waiting.total, { decimals: 0 })}. Open payments to add`}
            className="flex-row items-center justify-between rounded-2xl px-4 mt-2 bg-secondary-container"
            style={{ minHeight: 44 }}
          >
            <View className="flex-row items-center flex-1">
              <MaterialIcons name="sms" size={18} color="#004c22" />
              <Text className="text-sm font-semibold text-primary ml-3" style={tabularNums}>
                {`${waiting.count} ${waiting.count === 1 ? 'payment' : 'payments'} waiting, ${formatINR(waiting.total, { decimals: 0 })}`}
              </Text>
            </View>
            <MaterialIcons name="chevron-right" size={22} color="#004c22" />
          </AnimatedPressable>
        ) : null}
        <Text className="text-xs text-on-surface-variant mt-2 px-1">Includes your share of splits. Tap to edit.</Text>
      </View>
    );
  }

  if (budget.status === 'none') {
    return (
      <AnimatedPressable
        onPress={() => router.push('/budget/setup' as any)}
        accessibilityRole="button"
        accessibilityLabel="Set a monthly budget. Know what you can spend each day."
        className="rounded-2xl p-4 mb-5 flex-row gap-4 items-center"
        style={{ backgroundColor: 'rgba(139,215,155,0.2)', borderWidth: 1, borderColor: 'rgba(0,76,34,0.2)' }}
      >
        <View className="w-12 h-12 rounded-full bg-white items-center justify-center shadow-sm">
          <MaterialIcons name="savings" size={24} color="#004c22" />
        </View>
        <View className="flex-1">
          <Text className="font-semibold text-on-surface">Know what you can spend each day</Text>
          <Text className="text-xs text-on-surface-variant mt-0.5">Set one monthly number. Kinlo works out today's amount.</Text>
        </View>
        <Text className="text-sm font-bold text-primary">Set budget</Text>
      </AnimatedPressable>
    );
  }

  return null;
}
