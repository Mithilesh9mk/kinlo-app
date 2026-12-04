import React, { useEffect, useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';
import { AnimatedPressable } from './AnimatedPressable';
import { categoryMeta } from '../lib/categories';
import {
  DATE_PRESETS,
  DEFAULT_FILTER,
  SORT_OPTIONS,
  type DatePreset,
  type ExpenseFilter,
  type SortKey,
} from '../lib/expenseFilters';

const GREEN = '#004c22';
const MINT = '#caead6';
const CHIP = '#f0ede9';
const CHIP_TEXT = '#404940';

/**
 * Bottom sheet for filtering and sorting an expense list. Holds a local draft
 * that resets from `value` each time the sheet opens. Nothing is applied until
 * "Show results".
 */
export function ExpenseFilterSheet({
  visible,
  onClose,
  value,
  onApply,
  categoryOptions,
  showDate = true,
  title = 'Filter and sort',
}: {
  visible: boolean;
  onClose: () => void;
  value: ExpenseFilter;
  onApply: (next: ExpenseFilter) => void;
  /** Categories that exist in the rows being filtered, most used first. */
  categoryOptions: { category: string; count: number }[];
  /** false hides the Date section (the Statement page has its own period picker). */
  showDate?: boolean;
  title?: string;
}) {
  const [draft, setDraft] = useState<ExpenseFilter>(value);

  // Reset only on open. Depending on `value` too would wipe taps whenever the
  // parent re-renders with a new object while the sheet is showing.
  useEffect(() => {
    if (visible) setDraft(value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const setDate = (date: DatePreset) => setDraft((d) => ({ ...d, date }));
  const setSort = (sort: SortKey) => setDraft((d) => ({ ...d, sort }));
  const toggleCategory = (category: string) =>
    setDraft((d) => ({
      ...d,
      categories: d.categories.includes(category)
        ? d.categories.filter((c) => c !== category)
        : [...d.categories, category],
    }));

  const apply = () => {
    onApply(draft);
    onClose();
  };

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
          style={{ maxHeight: '88%' }}
          onStartShouldSetResponder={() => true}
        >
          <View className="self-center w-10 h-1 rounded-full bg-outline-variant/60 mb-4" />
          <Text className="font-headline text-lg font-bold text-on-surface mb-3">{title}</Text>

          <ScrollView showsVerticalScrollIndicator={false}>
            {showDate ? (
              <View className="mb-4">
                <Text className="text-sm font-semibold text-on-surface mb-2">Date</Text>
                <View className="flex-row flex-wrap gap-2">
                  {DATE_PRESETS.map((p) => (
                    <Chip
                      key={p.key}
                      label={p.label}
                      selected={draft.date === p.key}
                      onPress={() => setDate(p.key)}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            <View className="mb-4">
              <Text className="text-sm font-semibold text-on-surface mb-2">Category</Text>
              {categoryOptions.length === 0 ? (
                <Text className="text-sm text-on-surface-variant">No categories yet.</Text>
              ) : (
                <ScrollView style={{ maxHeight: 180 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                  <View className="flex-row flex-wrap gap-2">
                    {categoryOptions.map((c) => (
                      <Chip
                        key={c.category}
                        label={categoryMeta(c.category).label}
                        count={c.count}
                        selected={draft.categories.includes(c.category)}
                        onPress={() => toggleCategory(c.category)}
                      />
                    ))}
                  </View>
                </ScrollView>
              )}
            </View>

            <View className="mb-5">
              <Text className="text-sm font-semibold text-on-surface mb-2">Sort</Text>
              <View className="flex-row flex-wrap gap-2">
                {SORT_OPTIONS.map((s) => (
                  <Chip
                    key={s.key}
                    label={s.label}
                    selected={draft.sort === s.key}
                    onPress={() => setSort(s.key)}
                  />
                ))}
              </View>
            </View>
          </ScrollView>

          <View className="flex-row gap-3">
            <AnimatedPressable
              onPress={() => setDraft(DEFAULT_FILTER)}
              accessibilityRole="button"
              accessibilityLabel="Reset filters"
              className="flex-1 items-center justify-center rounded-2xl px-4 py-3 bg-surface-container"
              style={{ minHeight: 44 }}
            >
              <Text className="text-sm font-semibold text-on-surface">Reset</Text>
            </AnimatedPressable>
            <AnimatedPressable
              onPress={apply}
              accessibilityRole="button"
              accessibilityLabel="Show results"
              className="flex-1 items-center justify-center rounded-2xl px-4 py-3"
              style={{ minHeight: 44, backgroundColor: GREEN }}
            >
              <Text className="text-sm font-semibold text-white">Show results</Text>
            </AnimatedPressable>
          </View>
        </View>
      </AnimatedPressable>
    </Modal>
  );
}

function Chip({
  label,
  count,
  selected,
  onPress,
}: {
  label: string;
  count?: number;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <AnimatedPressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={count !== undefined ? `${label}, ${count}` : label}
      className="flex-row items-center rounded-full px-4 py-2"
      style={{
        minHeight: 44,
        backgroundColor: selected ? MINT : CHIP,
        borderWidth: 1,
        borderColor: selected ? GREEN : 'transparent',
      }}
    >
      <Text className="text-sm font-semibold" style={{ color: selected ? GREEN : CHIP_TEXT }}>
        {label}
      </Text>
      {count !== undefined ? (
        <Text className="text-xs ml-1.5" style={{ color: selected ? GREEN : CHIP_TEXT, opacity: 0.7 }}>
          {count}
        </Text>
      ) : null}
    </AnimatedPressable>
  );
}
