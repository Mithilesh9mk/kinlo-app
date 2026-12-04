import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, RefreshControl } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { Skeleton } from '../../components/Skeleton';
import { useToast } from '../../components/Toast';
import { useAlert } from '../../components/AppAlert';
import { formatINR, tabularNums } from '../../lib/format';
import { friendlyError, logError } from '../../lib/friendlyError';
import { budgetCopy, istDayNumber, periodFor } from '../../lib/budget';
import { BudgetSnapshot, budgetNumbersFor, lastPeriodSpendFor, loadBudgetSnapshot, removeBudget } from '../../lib/budgets';

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayLabel(at: string | number | Date): string {
  const d = new Date(new Date(at).getTime() + 19_800_000); // IST civil date
  return `${d.getUTCDate()} ${MONTH_LABELS[d.getUTCMonth()]}`;
}

function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });
}

/**
 * Budget screen. The decision: "am I on track this month?". Today's amount
 * leads, the month bar is the reference point, and the latest counted
 * expenses show what moved it. The same words as the Home card come from
 * budgetCopy().
 */
export default function BudgetScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const { showAlert } = useAlert();

  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [snapshot, setSnapshot] = useState<BudgetSnapshot | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const hasData = useRef(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else if (!hasData.current) setState('loading');
    try {
      const res = await loadBudgetSnapshot();
      setSnapshot(res.snapshot);
      setCachedAt(res.cachedAt);
      hasData.current = true;
      setState('ready');
    } catch (e) {
      logError('budget load', e);
      if (!hasData.current) setState('error');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const numbers = useMemo(() => (snapshot ? budgetNumbersFor(snapshot) : null), [snapshot]);
  const copy = numbers ? budgetCopy(numbers) : null;

  const thisMonth = useMemo(() => {
    if (!snapshot || !numbers) return [];
    return snapshot.spends
      .filter((s) => {
        const day = istDayNumber(s.at);
        return day >= numbers.period.startDay && day <= numbers.period.endDay;
      })
      .slice(0, 5);
  }, [snapshot, numbers]);

  const lastSpend = snapshot?.budget ? Math.round(lastPeriodSpendFor(snapshot.spends, snapshot.budget.startDay)) : 0;

  const confirmRemove = () => {
    if (!snapshot?.budget) return;
    showAlert(
      `Remove your ${formatINR(snapshot.budget.monthlyAmount, { decimals: 0 })} budget?`,
      'Your expenses stay.',
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await removeBudget();
              showToast('Budget removed');
              router.back();
            } catch (e) {
              logError('remove budget', e);
              showToast(friendlyError(e, "Couldn't remove the budget. Try again."));
            }
          },
        },
      ],
    );
  };

  const barColor = numbers?.nearLimit ? '#d97706' : '#004c22';

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <View className="flex-row items-center justify-between px-5 h-16">
        <AnimatedPressable
          onPress={() => router.back()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          className="w-10 h-10 items-center justify-center rounded-full"
          accessibilityLabel="Back"
        >
          <MaterialIcons name="arrow-back" size={22} color="#1c1c19" />
        </AnimatedPressable>
        <Text className="font-headline-md text-base font-semibold text-on-surface">Budget</Text>
        <View className="w-10 h-10" />
      </View>

      <ScrollView
        className="flex-1 px-6"
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {state === 'loading' && (
          <View className="gap-3">
            <Skeleton height={170} radius={24} />
            <Skeleton height={56} radius={16} />
            <Skeleton height={56} radius={16} />
          </View>
        )}

        {state === 'error' && (
          <View className="items-center py-10 px-4">
            <MaterialIcons name="error-outline" size={40} color="#b91c1c" />
            <Text className="text-on-surface font-bold text-base mb-1 mt-3">Couldn't load your budget</Text>
            <Text className="text-on-surface-variant text-center text-sm">Check your connection and try again.</Text>
            <AnimatedPressable onPress={() => load()} className="mt-5 bg-primary px-6 py-3 rounded-xl">
              <Text className="text-white font-semibold text-sm">Retry</Text>
            </AnimatedPressable>
          </View>
        )}

        {state === 'ready' && !snapshot?.budget && (
          <View className="items-center py-10 px-4">
            <MaterialIcons name="savings" size={40} color="#004c22" />
            <Text className="text-on-surface font-bold text-lg mb-1 mt-3">No budget yet</Text>
            <Text className="text-on-surface-variant text-center text-sm max-w-xs">
              Set one monthly number. Kinlo works out today's amount.
            </Text>
            <AnimatedPressable onPress={() => router.push('/budget/setup' as any)} className="mt-5 bg-primary px-6 py-3 rounded-xl">
              <Text className="text-white font-semibold text-sm">Set budget</Text>
            </AnimatedPressable>
          </View>
        )}

        {state === 'ready' && numbers && copy && snapshot?.budget && (
          <>
            {/* Hero: today's amount first, tomorrow second, month bar as the reference. */}
            <View
              className="rounded-3xl p-5 mt-1"
              style={{ backgroundColor: '#ffffff', borderWidth: 1, borderColor: 'rgba(0,76,34,0.14)' }}
              accessible
              accessibilityLabel={copy.a11y}
            >
              <Text className="text-xs font-bold uppercase tracking-wider mb-1" style={{ color: '#004c22' }}>This month's budget</Text>
              <Text className="font-headline text-4xl font-bold text-on-surface" style={tabularNums}>{copy.primary}</Text>
              <Text className="text-base text-on-surface-variant mt-1" style={tabularNums}>{copy.secondary}</Text>

              <View className="mt-5 rounded-full overflow-hidden" style={{ height: 6, backgroundColor: 'rgba(0,76,34,0.12)' }}>
                <View style={{ height: 6, width: `${Math.round(numbers.usedFraction * 100)}%`, backgroundColor: barColor, borderRadius: 3 }} />
              </View>
              <Text className="text-xs text-on-surface-variant mt-2" style={tabularNums}>{copy.bar}</Text>
            </View>

            {numbers.isFirstDayOfPeriod && lastSpend > 0 && (
              <Text className="text-sm text-on-surface-variant mt-3 px-1" style={tabularNums}>
                New month. Last month you spent {formatINR(lastSpend, { decimals: 0 })}.
              </Text>
            )}

            {cachedAt && (
              <Text className="text-xs text-on-surface-variant mt-3 px-1">
                You're offline. Numbers as of {timeLabel(cachedAt)}.
              </Text>
            )}

            {/* What moved the number. */}
            <View className="flex-row items-center justify-between mt-8 mb-2 px-1">
              <Text className="font-headline text-base font-bold text-on-surface">This month</Text>
              <AnimatedPressable
                onPress={() =>
                  router.push({
                    pathname: '/(tabs)/analytics',
                    params: { scope: 'overall', window: '6m', month: 'current', t: String(Date.now()) },
                  })
                }
                hitSlop={10}
                accessibilityLabel="See all expenses in Insights"
              >
                <Text className="text-sm font-semibold text-primary">See all</Text>
              </AnimatedPressable>
            </View>

            {thisMonth.length === 0 ? (
              <Text className="text-sm text-on-surface-variant px-1">Nothing counted yet this month.</Text>
            ) : (
              <View className="rounded-2xl bg-surface-container overflow-hidden">
                {thisMonth.map((s, i) => (
                  <View
                    key={s.id}
                    className={`flex-row items-center px-4 py-3 ${i > 0 ? 'border-t border-outline-variant/30' : ''}`}
                  >
                    <View className="flex-1 pr-3">
                      <Text className="text-sm font-semibold text-on-surface" numberOfLines={1}>{s.label}</Text>
                      <Text className="text-xs text-on-surface-variant">
                        {dayLabel(s.at)}{s.kind === 'split' ? ', your share' : ''}
                      </Text>
                    </View>
                    <Text className="text-sm font-bold text-on-surface" style={tabularNums}>{formatINR(s.amount, { decimals: 0 })}</Text>
                  </View>
                ))}
              </View>
            )}

            <View className="mt-8 gap-3">
              <AnimatedPressable
                onPress={() => router.push('/budget/setup' as any)}
                accessibilityRole="button"
                className="py-3.5 rounded-2xl items-center border border-outline-variant bg-surface-container"
              >
                <Text className="text-on-surface font-semibold text-base">Edit budget</Text>
              </AnimatedPressable>
              <AnimatedPressable onPress={confirmRemove} accessibilityRole="button" className="py-3 items-center">
                <Text className="font-semibold text-sm" style={{ color: '#b91c1c' }}>Remove budget</Text>
              </AnimatedPressable>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
