import React from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';
import { AnimatedPressable } from './AnimatedPressable';
import { categoryMeta } from '../lib/categories';
import type { CountedSpend } from '../lib/budgets';

const fmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

/**
 * Shows how the budget's "spent" number is made up: the user's own expenses
 * plus their share of split expenses. Kept apart from the personal list so
 * the two totals never look like a mismatch.
 */
export function SplitShareSheet({
  visible,
  onClose,
  spends,
}: {
  visible: boolean;
  onClose: () => void;
  spends: CountedSpend[];
}) {
  const split = spends.filter((s) => s.kind === 'split');
  const own = spends.filter((s) => s.kind === 'personal');
  const splitTotal = split.reduce((a, s) => a + Number(s.amount), 0);
  const ownTotal = own.reduce((a, s) => a + Number(s.amount), 0);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <AnimatedPressable
        onPress={onClose}
        className="flex-1 justify-end"
        style={{ backgroundColor: 'rgba(0,0,0,0.35)' }}
        accessibilityLabel="Close"
      >
        <View
          className="bg-background rounded-t-3xl px-6 pt-5 pb-8"
          style={{ maxHeight: '85%' }}
          onStartShouldSetResponder={() => true}
        >
          <View className="self-center w-10 h-1 rounded-full bg-outline-variant/60 mb-4" />
          <Text className="font-headline text-lg font-bold text-on-surface mb-1">What counts in your budget</Text>
          <Text className="text-sm text-on-surface-variant mb-4">
            Your own spending plus your share of split expenses, this month.
          </Text>

          <View className="rounded-2xl p-4 mb-4" style={{ backgroundColor: '#f0ede9' }}>
            <View className="flex-row justify-between mb-2">
              <Text className="text-sm text-on-surface">Your own spending</Text>
              <Text className="text-sm font-semibold text-on-surface">{fmt(ownTotal)}</Text>
            </View>
            <View className="flex-row justify-between mb-2">
              <Text className="text-sm text-on-surface">Your share of splits</Text>
              <Text className="text-sm font-semibold text-on-surface">{fmt(splitTotal)}</Text>
            </View>
            <View className="h-px bg-outline-variant/40 my-1" />
            <View className="flex-row justify-between mt-1">
              <Text className="text-sm font-bold text-on-surface">Counted in budget</Text>
              <Text className="text-sm font-bold text-on-surface">{fmt(ownTotal + splitTotal)}</Text>
            </View>
          </View>

          <Text className="text-sm font-semibold text-on-surface mb-2">Your share of splits</Text>
          <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 320 }}>
            {split.length === 0 ? (
              <Text className="text-sm text-on-surface-variant">No split expenses this month.</Text>
            ) : (
              split.map((s) => (
                <View key={s.id} className="flex-row items-center justify-between py-2.5">
                  <View className="flex-1 mr-3">
                    <Text className="text-sm text-on-surface" numberOfLines={1}>{s.label}</Text>
                    <Text className="text-xs text-on-surface-variant">
                      {categoryMeta(s.category).label} · {new Date(s.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </Text>
                  </View>
                  <Text className="text-sm font-semibold text-on-surface">{fmt(Number(s.amount))}</Text>
                </View>
              ))
            )}
          </ScrollView>

          <AnimatedPressable
            onPress={onClose}
            accessibilityRole="button"
            className="rounded-xl items-center justify-center mt-4"
            style={{ minHeight: 48, backgroundColor: '#004c22' }}
          >
            <Text className="text-white font-semibold">Done</Text>
          </AnimatedPressable>
        </View>
      </AnimatedPressable>
    </Modal>
  );
}
