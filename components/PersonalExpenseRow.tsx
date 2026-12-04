import React from 'react';
import { View, Text } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { AnimatedPressable } from './AnimatedPressable';
import { AnimatedListItem } from './AnimatedListItem';
import { SwipeableRow } from './SwipeableRow';
import { categoryMeta } from '../lib/categories';
import { formatINR, tabularNums } from '../lib/format';
import type { PersonalTransaction } from '../lib/personalTransactions';

const money = (n: number) => formatINR(n);

/** One personal expense in a list: swipe to remove, tap to open. */
export function PersonalExpenseRow({
  row,
  index,
  autoIds,
  onOpen,
  onVoid,
}: {
  row: PersonalTransaction;
  index: number;
  autoIds: Set<string>;
  onOpen: (id: string) => void;
  onVoid: (id: string) => void;
}) {
  const meta = categoryMeta(row.category);
  const unverified = row.confidence !== null && row.confidence < 0.75 && row.editedFields.length === 0;
  return (
    <AnimatedListItem index={index}>
      <SwipeableRow
        onDelete={() => onVoid(row.id)}
        confirmTitle="Remove this expense?"
        confirmMessage="This removes it from your personal spending and Insights. The receipt image stays as a record."
        confirmLabel="Remove"
      >
        <AnimatedPressable
          onPress={() => onOpen(row.id)}
          className="p-4 rounded-2xl flex-row items-center justify-between mb-2"
          style={{
            backgroundColor: '#fefdfc',
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.35)',
          }}
        >
          <View className="flex-row items-center gap-3 flex-1">
            <View className="w-11 h-11 rounded-xl items-center justify-center" style={{ backgroundColor: meta.bg }}>
              <MaterialIcons name={meta.icon as any} size={20} color={meta.color} />
            </View>
            <View className="flex-1 mr-2">
              <Text className="font-semibold text-base text-on-surface" numberOfLines={1}>
                {row.merchant || row.description || 'Untitled'}
              </Text>
              <Text className="text-xs text-on-surface-variant mt-0.5">
                {new Date(row.occurredAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                {row.sourceRef && autoIds.has(row.sourceRef) ? ', added automatically' : ''}
                {unverified && '  •  '}
                {unverified && <Text className="text-amber-600 font-bold">Unverified</Text>}
              </Text>
            </View>
          </View>
          <Text className="font-bold text-base text-on-surface" style={tabularNums}>{money(row.amount)}</Text>
        </AnimatedPressable>
      </SwipeableRow>
    </AnimatedListItem>
  );
}
