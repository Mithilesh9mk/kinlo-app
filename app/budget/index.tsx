import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, ScrollView, RefreshControl } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { OfflineBanner } from '../../components/OfflineBanner';
import { CategoryBars } from '../../components/CategoryBars';
import { DailyBars } from '../../components/DailyBars';
import { Skeleton, SkeletonCard } from '../../components/Skeleton';
import { useSmsCapture } from '../../hooks/useSmsCapture';
import { formatINR, tabularNums } from '../../lib/format';
import { logError } from '../../lib/friendlyError';
import {
  categoryTotals,
  dailyTotals,
  istDayNumber,
  ordinal,
  pace,
  periodLabel,
  spendQuestionCopy,
  projection,
} from '../../lib/budget';
import { budgetNumbersFor, loadBudgetSnapshot, type BudgetSnapshot } from '../../lib/budgets';

const GREEN = '#004c22';
const AMBER_TEXT = '#b45309';
const AMBER_BAR = '#d97706';
const MUTED = '#707a6f';
const CHIPS = [200, 500, 1000];
const CARD_STYLE = {
  backgroundColor: '#fefdfc',
  borderWidth: 1,
  borderColor: 'rgba(255,255,255,0.4)',
  shadowColor: '#1c1917',
  shadowOffset: { width: 0, height: 4 },
  shadowOpacity: 0.05,
  shadowRadius: 12,
  elevation: 2,
};

const rupees = (n: number) => formatINR(n, { decimals: 0 });
const dayWord = (n: number) => (n === 1 ? 'day' : 'days');

function Card({ children }: { children: React.ReactNode }) {
  return (
    <View className="p-5 rounded-3xl mb-5" style={CARD_STYLE}>
      {children}
    </View>
  );
}

function KpiCard({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <View
      className="flex-1 rounded-2xl px-3 py-3"
      style={
        highlight
          ? { backgroundColor: '#caead6', borderWidth: 1, borderColor: 'rgba(0,76,34,0.25)' }
          : { backgroundColor: '#fefdfc', borderWidth: 1, borderColor: 'rgba(0,0,0,0.05)' }
      }
    >
      <Text className="text-xs" style={{ color: highlight ? GREEN : '#404940' }}>{label}</Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[{ fontSize: highlight ? 18 : 16, fontWeight: '800', color: highlight ? GREEN : '#1c1c19', marginTop: 4 }, tabularNums]}
      >
        {value}
      </Text>
    </View>
  );
}

function AmountField({
  label,
  value,
  onChange,
  accessibilityLabel,
}: {
  label: string;
  value: string;
  onChange: (digits: string) => void;
  accessibilityLabel: string;
}) {
  return (
    <View className="flex-1">
      <Text className="text-xs text-on-surface-variant mb-1">{label}</Text>
      <View className="flex-row items-center px-3 rounded-xl" style={{ minHeight: 44, backgroundColor: '#f0ede9' }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: '#404940', marginRight: 2 }}>₹</Text>
        <TextInput
          value={value}
          onChangeText={(t) => onChange(t.replace(/\D/g, '').replace(/^0+/, '').slice(0, 7))}
          keyboardType="number-pad"
          maxLength={7}
          placeholder="0"
          placeholderTextColor="#c9ccc7"
          accessibilityLabel={accessibilityLabel}
          style={[{ flex: 1, fontSize: 16, fontWeight: '700', color: '#1c1c19', paddingVertical: 10 }, tabularNums]}
        />
      </View>
    </View>
  );
}

/**
 * The monthly budget page: where the month stands, the daily numbers, a
 * planner for the next two days, the pace and where the money went. Opened
 * from the Personal Spending hero and from Profile.
 */
export default function MonthlyBudgetScreen() {
  const router = useRouter();
  const sms = useSmsCapture();

  const [snapshot, setSnapshot] = useState<BudgetSnapshot | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [moreToday, setMoreToday] = useState('');
  // The amount the person asked about by pressing Calculate. Editing the amount clears it, so a stale answer never shows.
  const [asked, setAsked] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const res = await loadBudgetSnapshot();
      setSnapshot(res.snapshot);
      setCachedAt(res.cachedAt);
    } catch (e) {
      logError('budget page load', e);
      setLoadFailed(true);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const numbers = snapshot ? budgetNumbersFor(snapshot) : null;
  const needsSetup = snapshot !== null && numbers === null;

  useEffect(() => {
    if (needsSetup) router.replace('/budget/setup' as any);
  }, [needsSetup, router]);

  if (needsSetup) {
    return <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']} />;
  }

  const header = (
    <View className="flex-row items-center justify-between px-5 h-16">
      <AnimatedPressable
        onPress={() => router.back()}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        className="w-10 h-10 items-center justify-center rounded-full"
        accessibilityLabel="Back"
      >
        <MaterialIcons name="arrow-back" size={22} color="#1c1c19" />
      </AnimatedPressable>
      <Text className="font-headline-md text-base font-semibold text-on-surface">Monthly budget</Text>
      {numbers ? (
        <AnimatedPressable
          onPress={() => router.push('/budget/setup' as any)}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          className="w-10 h-10 items-center justify-center rounded-full"
          accessibilityRole="button"
          accessibilityLabel="Edit budget"
        >
          <MaterialIcons name="edit" size={20} color="#1c1c19" />
        </AnimatedPressable>
      ) : (
        <View className="w-10 h-10" />
      )}
    </View>
  );

  if (!snapshot || !numbers) {
    return (
      <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
        {header}
        {loadFailed ? (
          <View className="flex-1 items-center justify-center px-8">
            <MaterialIcons name="error-outline" size={40} color="#b91c1c" />
            <Text className="text-on-surface font-bold text-base mt-3 mb-1">Couldn't load your budget</Text>
            <Text className="text-on-surface-variant text-center text-sm">Check your connection and try again.</Text>
            <AnimatedPressable onPress={load} className="mt-5 bg-primary px-6 py-3 rounded-xl">
              <Text className="text-white font-semibold text-sm">Retry</Text>
            </AnimatedPressable>
          </View>
        ) : (
          <View className="flex-1 px-5 pt-2">
            <Skeleton width={140} height={12} />
            <View className="mt-3">
              <Skeleton width={200} height={34} />
            </View>
            <View className="mt-4">
              <Skeleton height={8} radius={4} />
            </View>
            <View className="mt-8">
              <SkeletonCard height={140} />
            </View>
            <View className="mt-5">
              <SkeletonCard height={180} />
            </View>
          </View>
        )}
      </SafeAreaView>
    );
  }

  const { period, monthly, spentTotal, overBy, isOverMonth } = numbers;
  const spendsInPeriod = snapshot.spends.filter((s) => {
    const day = istDayNumber(s.at);
    return day >= period.startDay && day <= period.endDay;
  });
  const dayIndex = period.todayDay - period.startDay;
  const evenPerDay = monthly / period.daysTotal;
  const paceNow = pace(numbers);
  // Live: what is left after everything spent so far (today included), per day after today.
  const fromTomorrowAmount = numbers.tomorrow;
  const fromTomorrow = numbers.isLastDay ? 'Fresh month' : `${rupees(fromTomorrowAmount ?? 0)} a day`;
  const evenFraction = Math.min(1, Math.max(0, paceNow.evenByToday / monthly));

  let paceLine: { text: string; color: string };
  if (isOverMonth) {
    paceLine = {
      text: `${rupees(overBy)} over, ${period.daysLeft} ${dayWord(period.daysLeft)} left. Resets on the ${ordinal(period.nextStartDayOfMonth)}.`,
      color: AMBER_TEXT,
    };
  } else if (numbers.isFirstDayOfPeriod) {
    paceLine = { text: `New month. About ${rupees(numbers.dailyAllowance)} a day.`, color: MUTED };
  } else if (paceNow.aheadBy > 0) {
    paceLine = { text: `${rupees(paceNow.aheadBy)} under an even pace`, color: GREEN };
  } else if (paceNow.aheadBy < 0) {
    paceLine = { text: `${rupees(-paceNow.aheadBy)} over an even pace`, color: AMBER_TEXT };
  } else {
    paceLine = { text: 'On an even pace', color: MUTED };
  }

  const extraToday = Number(moreToday) || 0;
  const answer = asked === null ? null : spendQuestionCopy(numbers, asked);

  const estimate = projection(numbers);
  const elapsed = period.todayDay - period.startDay + 1;

  const categories = categoryTotals(spendsInPeriod);
  const splitShare = spendsInPeriod
    .filter((s) => s.kind === 'split')
    .reduce((acc, s) => acc + Number(s.amount), 0);

  const waitingText = `${sms.waiting} ${sms.waiting === 1 ? 'payment' : 'payments'} to add, ${rupees(sms.waitingTotal)}. Not counted yet`;

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      {header}
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
          />
        }
      >
        <OfflineBanner cachedAt={cachedAt} />

        <View className="px-5 pt-3">
          {/* Where the month stands */}
          <Text className="text-xs font-semibold text-on-surface-variant">{`${periodLabel(period)}, ${period.daysLeft} ${dayWord(period.daysLeft)} left`}</Text>
          <View className="flex-row items-baseline flex-wrap mt-1">
            <Text style={[{ fontSize: 26, fontWeight: '800', color: '#1c1c19' }, tabularNums]}>{rupees(spentTotal)}</Text>
            <Text style={{ fontSize: 13, color: '#404940', marginLeft: 6 }}>of {rupees(monthly)}</Text>
          </View>
          <View className="mt-3" style={{ height: 8 }}>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: '#e5e2dd', overflow: 'hidden' }}>
              <View
                style={{
                  height: 8,
                  width: `${numbers.usedFraction * 100}%`,
                  backgroundColor: numbers.nearLimit || isOverMonth ? AMBER_BAR : GREEN,
                }}
              />
            </View>
            {!isOverMonth && (
              <View
                style={{
                  position: 'absolute',
                  left: `${evenFraction * 100}%`,
                  top: -3,
                  height: 14,
                  width: 2,
                  marginLeft: -1,
                  borderRadius: 1,
                  backgroundColor: '#1c1c19',
                }}
              />
            )}
          </View>
          <Text className="text-sm mt-2" style={{ color: paceLine.color }}>
            {paceLine.text}
          </Text>

          {!isOverMonth && (
            <View className="flex-row gap-2 mt-5 mb-5">
              <KpiCard label="Daily budget" value={rupees(numbers.dailyAllowance)} highlight />
              <KpiCard label="Left today" value={rupees(numbers.leftToday)} />
              <KpiCard label="From tomorrow" value={fromTomorrow} highlight />
            </View>
          )}

          {/* Each day this month */}
          <Card>
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-semibold text-base text-on-surface">Each day this month</Text>
              {!isOverMonth && !numbers.isLastDay ? (
                <View className="rounded-full px-2.5 py-1" style={{ backgroundColor: '#caead6', flexShrink: 1, marginLeft: 8 }}>
                  <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[{ fontSize: 12, fontWeight: '800', color: GREEN }, tabularNums]}>
                    {rupees(fromTomorrowAmount ?? 0)} a day from tomorrow
                  </Text>
                </View>
              ) : null}
            </View>
            <DailyBars
              totals={dailyTotals(spendsInPeriod, period)}
              evenPerDay={evenPerDay}
              todayIndex={dayIndex}
              futurePerDay={isOverMonth || numbers.isLastDay ? undefined : fromTomorrowAmount ?? undefined}
            />
            <Text className="text-xs text-on-surface-variant mt-3">
              Dashed line: the even amount, {rupees(Math.round(evenPerDay))} a day. Amber days went over it. Hollow bars are the days to come, at what each gets from what is left now. Every expense lowers them.
            </Text>
          </Card>

          {/* At this pace */}
          <Card>
            <Text className="font-semibold text-base text-on-surface">At this pace</Text>
            {estimate === null ? (
              <Text className="text-sm mt-2" style={{ color: MUTED }}>
                Shows from day 4, once there is enough to go on.
              </Text>
            ) : isOverMonth ? (
              <Text className="text-base font-bold mt-2" style={[{ color: AMBER_TEXT }, tabularNums]}>
                You'd end around {rupees(estimate)}.
              </Text>
            ) : (
              <>
                <Text
                  className="text-base font-bold mt-2"
                  style={[{ color: estimate > monthly ? AMBER_TEXT : '#1c1c19' }, tabularNums]}
                >
                  {`You'd end around ${rupees(estimate)}, about ${rupees(Math.abs(monthly - estimate))} ${estimate <= monthly ? 'under' : 'over'}.`}
                </Text>
                <Text className="text-xs mt-1" style={{ color: MUTED }}>
                  Estimate from your first {elapsed} days.
                </Text>
              </>
            )}
          </Card>

          {/* Thinking of spending X today? One question, answered when Calculate is pressed. */}
          <Card>
            <Text className="font-semibold text-base text-on-surface">Thinking of spending something today?</Text>
            <Text className="text-xs text-on-surface-variant mt-1">
              Pick or type an amount, then press Calculate to see what it does to today and to the days after.
            </Text>
            <View className="mt-3">
              <AmountField
                label="Amount"
                value={moreToday}
                onChange={(v) => { setMoreToday(v); setAsked(null); }}
                accessibilityLabel="Amount you are thinking of spending today, in rupees"
              />
              <View className="flex-row flex-wrap gap-2 mt-3">
                {CHIPS.map((c) => {
                  const on = extraToday === c;
                  return (
                    <AnimatedPressable
                      key={c}
                      onPress={() => { setMoreToday(on ? '' : String(c)); setAsked(null); }}
                      accessibilityRole="button"
                      accessibilityLabel={`Try spending ${rupees(c)} today`}
                      accessibilityState={{ selected: on }}
                      scaleTo={0.96}
                      style={{
                        minHeight: 44,
                        paddingHorizontal: 14,
                        justifyContent: 'center',
                        borderRadius: 999,
                        backgroundColor: on ? '#caead6' : '#f0ede9',
                      }}
                    >
                      <Text style={[{ fontSize: 13, fontWeight: '600', color: on ? GREEN : '#404940' }, tabularNums]}>
                        {rupees(c)}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>
            </View>
            <AnimatedPressable
              onPress={() => setAsked(extraToday)}
              disabled={extraToday <= 0}
              accessibilityRole="button"
              accessibilityLabel="Calculate"
              accessibilityState={{ disabled: extraToday <= 0 }}
              className="items-center justify-center rounded-2xl mt-4"
              style={{ minHeight: 48, backgroundColor: extraToday > 0 ? GREEN : '#cfd6cd' }}
            >
              <Text style={{ fontSize: 14, fontWeight: '700', color: extraToday > 0 ? '#ffffff' : '#707a6f' }}>
                Calculate now
              </Text>
            </AnimatedPressable>
            {answer ? (
              <View
                className="rounded-2xl px-4 py-3 mt-4"
                style={{ backgroundColor: answer.over ? '#fdecd3' : '#caead6' }}
                accessibilityLiveRegion="polite"
              >
                <Text style={{ fontSize: 14, color: answer.over ? '#7a3e05' : GREEN }}>{answer.line}</Text>
                {answer.strong !== null && (
                  <Text
                    style={[
                      { fontSize: 17, fontWeight: '700', marginTop: 4, color: answer.over ? '#7a3e05' : GREEN },
                      tabularNums,
                    ]}
                  >
                    {answer.strong}
                  </Text>
                )}
              </View>
            ) : null}
          </Card>

          {/* Where it went */}
          <Card>
            <View className="flex-row items-baseline justify-between mb-3">
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text className="font-semibold text-base text-on-surface" numberOfLines={1}>Where it went</Text>
              </View>
              <Text className="text-xs" style={{ color: MUTED, flexShrink: 0 }}>counted in budget</Text>
            </View>
            {categories.length === 0 ? (
              <Text className="text-sm" style={{ color: MUTED }}>Nothing counted yet this month.</Text>
            ) : (
              <CategoryBars rows={categories} />
            )}
            {splitShare > 0 && (
              <Text className="text-xs mt-3" style={[{ color: MUTED }, tabularNums]}>
                {`${rupees(splitShare)} of this is your share of splits.`}
              </Text>
            )}
          </Card>

          {sms.status === 'on' && sms.waiting > 0 && (
            <AnimatedPressable
              onPress={() => router.push('/finance/payments' as any)}
              accessibilityRole="button"
              accessibilityLabel={waitingText}
              scaleTo={0.98}
              className="flex-row items-center justify-between px-4 mb-5"
              style={{ minHeight: 44, paddingVertical: 10, borderRadius: 14, backgroundColor: '#caead6' }}
            >
              <Text style={[{ flex: 1, fontSize: 13, fontWeight: '600', color: GREEN }, tabularNums]}>{waitingText}</Text>
              <MaterialIcons name="chevron-right" size={20} color={GREEN} />
            </AnimatedPressable>
          )}

          <AnimatedPressable
            onPress={() => router.push('/budget/setup' as any)}
            accessibilityRole="button"
            className="py-4 rounded-2xl items-center bg-surface-container-highest"
          >
            <Text className="text-on-surface font-semibold text-base">Edit budget</Text>
          </AnimatedPressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
