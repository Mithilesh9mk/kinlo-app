import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { AnimatedPressable } from './AnimatedPressable';
import { BudgetHeroCard, type HeroPayments } from './BudgetHeroCard';
import { Skeleton } from './Skeleton';
import { SplitShareSheet } from './SplitShareSheet';
import type { useBudgetSummary } from '../hooks/useBudgetSummary';

/**
 * Top of Personal Spending. With a budget: the hero card (today's amount, the
 * month's position and any SMS payments waiting). Without one: a single setup
 * card. A placeholder while loading, and nothing with the flag off or when the
 * read failed, so this screen looks as before whenever budgets are not available.
 */
export function BudgetBlock({
  budget,
  payments,
}: {
  budget: ReturnType<typeof useBudgetSummary>;
  /** SMS payments to show inside the hero card. Null hides that row. */
  payments?: HeroPayments | null;
}) {
  const router = useRouter();
  const [shareOpen, setShareOpen] = useState(false);
  const splitTotal = (budget.periodSpends ?? [])
    .filter((s) => s.kind === 'split')
    .reduce((a, s) => a + Number(s.amount), 0);

  if (budget.status === 'ready' && budget.numbers) {
    return (
      <View className="mb-4">
        <BudgetHeroCard
          numbers={budget.numbers}
          cachedAt={budget.cachedAt}
          payments={payments}
          onPress={() => router.push('/budget' as any)}
        />
        {budget.splitHint ? (
          <View className="mt-2 rounded-xl px-4 py-3" style={{ backgroundColor: 'rgba(139,215,155,0.2)' }}>
            <Text className="text-sm text-on-surface">
              Count your share of split expenses in this budget? You can change this any time in settings.
            </Text>
            <View className="flex-row justify-end mt-1">
              <AnimatedPressable
                onPress={() => budget.dismissSplitHint()}
                accessibilityRole="button"
                accessibilityLabel="Not now"
                className="px-3 items-center justify-center"
                style={{ minHeight: 44 }}
              >
                <Text className="text-sm font-semibold text-on-surface-variant">Not now</Text>
              </AnimatedPressable>
              <AnimatedPressable
                onPress={() => budget.changeIncludeSplits(true)}
                accessibilityRole="button"
                accessibilityLabel="Count my share of splits"
                className="px-3 items-center justify-center"
                style={{ minHeight: 44 }}
              >
                <Text className="text-sm font-semibold text-primary">Turn on</Text>
              </AnimatedPressable>
            </View>
          </View>
        ) : null}
        {splitTotal > 0 ? (
          <AnimatedPressable
            onPress={() => setShareOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="See how your split share is counted in the budget"
            className="flex-row items-center justify-between px-4 mt-2 rounded-xl"
            style={{ minHeight: 44, backgroundColor: 'rgba(0,0,0,0.05)' }}
          >
            <Text className="flex-1 text-sm text-on-surface mr-2">
              Includes ₹{Math.round(splitTotal).toLocaleString('en-IN')} from your share of splits
            </Text>
            <Text className="text-sm font-semibold text-primary">See</Text>
          </AnimatedPressable>
        ) : null}
        <SplitShareSheet visible={shareOpen} onClose={() => setShareOpen(false)} spends={budget.periodSpends ?? []} />
      </View>
    );
  }

  if (budget.status === 'loading') {
    return (
      <View className="mb-4">
        <Skeleton height={200} radius={24} />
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
          <Text className="text-xs text-on-surface-variant mt-0.5">Set one monthly number. Kinlo works out today's amount and tomorrow's.</Text>
        </View>
        <Text className="text-sm font-bold text-primary">Set budget</Text>
      </AnimatedPressable>
    );
  }

  return null;
}
