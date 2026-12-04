import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, RefreshControl } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { PersonalExpenseRow } from '../../components/PersonalExpenseRow';
import { ExpenseFilterSheet } from '../../components/ExpenseFilterSheet';
import { SkeletonListRow } from '../../components/Skeleton';
import { OfflineBanner } from '../../components/OfflineBanner';
import { useToast } from '../../components/Toast';
import { categoryMeta } from '../../lib/categories';
import { formatINR, tabularNums } from '../../lib/format';
import {
  listPersonalTransactions,
  voidPersonalTransaction,
  PersonalTransaction,
} from '../../lib/personalTransactions';
import { withOfflineFallback } from '../../lib/offlineCache';
import { getCurrentUserId } from '../../lib/currentUser';
import { loadAuto } from '../../lib/sms/store';
import {
  DATE_PRESETS,
  DEFAULT_FILTER,
  activeFilterCount,
  categoryCounts,
  describeFilter,
  filterRows,
  sortRows,
  type ExpenseFilter,
  type RowFacts,
} from '../../lib/expenseFilters';

/** Rows revealed per "Show more" tap. */
const PAGE = 30;

const money = (n: number) => formatINR(n);

const factsOf = (r: PersonalTransaction): RowFacts => ({
  category: r.category || 'other',
  amount: r.amount,
  at: new Date(r.occurredAt).getTime(),
});

function monthLabel(iso: string) {
  return new Date(iso).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export default function FinanceHistoryScreen() {
  const router = useRouter();
  const { showToast } = useToast();

  const [rows, setRows] = useState<PersonalTransaction[]>([]);
  // Payment codes of expenses Kinlo added automatically, for the small label on each row.
  const [autoIds, setAutoIds] = useState<Set<string>>(new Set());
  useFocusEffect(useCallback(() => {
    getCurrentUserId().then((id) => (id ? loadAuto(id) : null)).then((a) => setAutoIds(new Set((a?.items ?? []).map((i) => i.id)))).catch(() => {});
  }, []));

  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  // True once any load has succeeded; a later failure then keeps the rows.
  const hasLoadedRef = useRef(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [filter, setFilter] = useState<ExpenseFilter>(DEFAULT_FILTER);
  const [visibleCount, setVisibleCount] = useState(PAGE);
  const [filterOpen, setFilterOpen] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    // Only show the loading state until something has loaded once; coming back
    // to the screen with good data on it shouldn't blank to "Loading…".
    else if (!hasLoadedRef.current) setLoadState('loading');
    try {
      const { data, cachedAt: resultCachedAt } = await withOfflineFallback(
        'finance.personalTransactions',
        () => listPersonalTransactions(),
      );
      setRows(data);
      setCachedAt(resultCachedAt);
      hasLoadedRef.current = true;
      setRefreshFailed(false);
      setLoadState('ready');
    } catch (e) {
      console.error('Failed to load personal transactions:', e);
      // Once rows exist, a failed refresh keeps them and flags a retry banner.
      if (hasLoadedRef.current) {
        setRefreshFailed(true);
        setLoadState('ready');
      } else {
        setLoadState('error');
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Any filter change goes back to the first page.
  const changeFilter = (next: (f: ExpenseFilter) => ExpenseFilter) => {
    setFilter(next);
    setVisibleCount(PAGE);
  };
  const clearFilter = () => changeFilter(() => DEFAULT_FILTER);

  const matching = useMemo(
    () => sortRows(filterRows(rows, factsOf, filter, new Date()), factsOf, filter.sort),
    [rows, filter],
  );
  const total = useMemo(
    () => matching.reduce((sum, r) => (r.status === 'confirmed' ? sum + r.amount : sum), 0),
    [matching],
  );
  const visible = matching.slice(0, visibleCount);
  const categoryOptions = useMemo(() => categoryCounts(rows, (r) => r.category || 'other'), [rows]);

  // Newest and oldest read best under month headings; amount sorts stay flat.
  const byMonth = filter.sort === 'newest' || filter.sort === 'oldest';
  const groups: { label: string | null; items: PersonalTransaction[] }[] = [];
  for (const row of visible) {
    const label = byMonth ? monthLabel(row.occurredAt) : null;
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(row);
    else groups.push({ label, items: [row] });
  }

  const filterCount = activeFilterCount(filter);
  const otherFilterCount = activeFilterCount(filter, { ignoreDate: true });
  const otherFilterText = describeFilter(filter, (c) => categoryMeta(c).label, { ignoreDate: true });
  const expenseWord = matching.length === 1 ? 'expense' : 'expenses';

  const handleVoid = async (id: string) => {
    try {
      await voidPersonalTransaction(id);
      setRows((prev) => prev.filter((r) => r.id !== id));
      showToast('Removed from personal spending');
    } catch (e) {
      console.error('Failed to void personal transaction:', e);
      showToast('Could not remove this, try again');
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <View className="flex-row items-center justify-between px-5 h-16">
        <AnimatedPressable
          onPress={() => router.back()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Back"
          className="w-10 h-10 items-center justify-center rounded-full"
        >
          <MaterialIcons name="arrow-back" size={22} color="#1c1c19" />
        </AnimatedPressable>
        <Text className="font-headline-md text-lg font-semibold text-on-surface">All expenses</Text>
        <AnimatedPressable
          onPress={() => setFilterOpen(true)}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel="Filter and sort"
          className="w-11 h-11 items-center justify-center rounded-full"
        >
          <MaterialIcons name="tune" size={22} color="#1c1c19" />
          {filterCount > 0 && (
            <View
              style={{
                position: 'absolute',
                top: 4,
                right: 2,
                minWidth: 16,
                height: 16,
                borderRadius: 8,
                paddingHorizontal: 3,
                backgroundColor: '#004c22',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '700' }}>{filterCount}</Text>
            </View>
          )}
        </AnimatedPressable>
      </View>

      <OfflineBanner cachedAt={cachedAt} />

      {loadState === 'ready' && refreshFailed && (
        <View className="flex-row items-center justify-between mx-5 mb-2 px-3 py-2 rounded-xl bg-surface-container border border-outline-variant/30">
          <Text className="flex-1 text-xs text-on-surface-variant mr-2">Couldn't refresh, showing what we had</Text>
          <AnimatedPressable onPress={() => load(true)} className="px-3 py-1.5 rounded-lg bg-primary">
            <Text className="text-white font-bold text-xs">Retry</Text>
          </AnimatedPressable>
        </View>
      )}

      {/* Quick date ranges. Sits above the list so it stays in view while scrolling. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8 }}
      >
        {DATE_PRESETS.map((p) => {
          const selected = filter.date === p.key;
          return (
            <AnimatedPressable
              key={p.key}
              onPress={() => changeFilter((f) => ({ ...f, date: p.key }))}
              accessibilityRole="button"
              accessibilityLabel={p.label}
              accessibilityState={{ selected }}
              className="rounded-full px-4 justify-center"
              style={{
                minHeight: 40,
                marginRight: 8,
                backgroundColor: selected ? '#caead6' : '#f0ede9',
                borderWidth: 1,
                borderColor: selected ? '#004c22' : 'transparent',
              }}
            >
              <Text className="text-sm font-semibold" style={{ color: selected ? '#004c22' : '#404940' }}>
                {p.label}
              </Text>
            </AnimatedPressable>
          );
        })}
      </ScrollView>

      <View className="px-5 pt-1 pb-3">
        <Text className="text-sm font-semibold text-on-surface" style={tabularNums}>
          {`${matching.length} ${expenseWord}, ${money(total)}`}
        </Text>
        {otherFilterCount > 0 && (
          <View className="flex-row items-center justify-between mt-1">
            <Text className="flex-1 text-xs text-on-surface-variant mr-2" numberOfLines={2}>
              {otherFilterText}
            </Text>
            <AnimatedPressable
              onPress={clearFilter}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Clear filters"
              className="px-2 py-1"
            >
              <Text className="text-xs font-bold text-primary">Clear</Text>
            </AnimatedPressable>
          </View>
        )}
      </View>

      <ScrollView
        className="flex-1 px-5"
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {loadState === 'loading' && (
          <View className="gap-2">
            <SkeletonListRow />
            <SkeletonListRow />
            <SkeletonListRow />
          </View>
        )}

        {loadState === 'error' && (
          <View className="items-center py-8 px-6">
            <MaterialIcons name="error-outline" size={40} color="#b91c1c" />
            <Text className="text-on-surface font-bold text-lg mb-1 mt-3">Could not load your spending</Text>
            <Text className="text-on-surface-variant text-center max-w-xs text-sm">
              Check your connection and try again.
            </Text>
            <AnimatedPressable onPress={() => load()} className="mt-5 bg-primary px-6 py-3 rounded-xl">
              <Text className="text-white font-semibold">Try Again</Text>
            </AnimatedPressable>
          </View>
        )}

        {loadState === 'ready' && rows.length === 0 && (
          <View className="items-center py-10 gap-2">
            <Text className="text-base font-bold text-on-surface text-center">No personal expenses yet</Text>
            <Text className="text-sm text-on-surface-variant text-center">
              Add an expense from Personal Spending to see it here.
            </Text>
          </View>
        )}

        {loadState === 'ready' && rows.length > 0 && matching.length === 0 && (
          <View className="p-4 rounded-2xl bg-surface-container border border-outline-variant/30 items-start gap-3 mt-2">
            <Text className="text-sm text-on-surface-variant">Nothing matches these filters.</Text>
            <AnimatedPressable
              onPress={clearFilter}
              accessibilityRole="button"
              accessibilityLabel="Clear filters"
              className="px-4 py-2 rounded-xl bg-primary"
            >
              <Text className="text-white font-bold text-xs">Clear</Text>
            </AnimatedPressable>
          </View>
        )}

        {loadState === 'ready' &&
          groups.map((group) => (
            <View key={group.label ?? 'all'} className="mb-5">
              {group.label !== null && (
                <Text className="text-xs font-bold text-on-surface-variant uppercase tracking-wide mb-2 pl-1">
                  {group.label}
                </Text>
              )}
              {group.items.map((row, index) => (
                <PersonalExpenseRow
                  key={row.id}
                  row={row}
                  index={index}
                  autoIds={autoIds}
                  onOpen={(id) => router.push(`/finance/${id}`)}
                  onVoid={handleVoid}
                />
              ))}
            </View>
          ))}

        {loadState === 'ready' && matching.length > visibleCount && (
          <AnimatedPressable
            onPress={() => setVisibleCount((c) => c + PAGE)}
            accessibilityRole="button"
            accessibilityLabel="Show more expenses"
            className="flex-row items-center justify-center py-3.5 rounded-2xl mt-1"
            style={{ backgroundColor: 'rgba(0,0,0,0.05)' }}
          >
            <Text className="text-on-surface font-bold text-sm">Show more</Text>
          </AnimatedPressable>
        )}
      </ScrollView>

      <ExpenseFilterSheet
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        value={filter}
        onApply={(next) => changeFilter(() => next)}
        categoryOptions={categoryOptions}
        title="Filter and sort"
      />
    </SafeAreaView>
  );
}
