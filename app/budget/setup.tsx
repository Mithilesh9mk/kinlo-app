import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, ScrollView, ActivityIndicator, Modal, KeyboardAvoidingView, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { useToast } from '../../components/Toast';
import { useAlert } from '../../components/AppAlert';
import { formatINR, tabularNums } from '../../lib/format';
import { friendlyError, logError } from '../../lib/friendlyError';
import {
  BUDGET_MAX,
  BUDGET_START_DAYS,
  isValidBudgetAmount,
  ordinal,
  perDayPreview,
  roundToNearest500,
} from '../../lib/budget';
import {
  CountedSpend,
  lastPeriodSpendFor,
  loadCurrentBudget,
  loadSpendsForSetup,
  removeBudget,
  saveBudget,
  spentSoFarFor,
} from '../../lib/budgets';

const CHIPS = [5000, 10000, 15000, 20000];
const MAX_DIGITS = String(BUDGET_MAX).length;

const grouped = (digits: string) => (digits ? Number(digits).toLocaleString('en-IN') : '');

/**
 * Budget setup / edit. One question, one number. The decision is "what is a
 * realistic monthly number", so the first thing under the field is what the
 * user really spent last month, and the preview turns the number into the
 * per-day amount they will see on Home.
 */
export default function BudgetSetupScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const { showAlert } = useAlert();

  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [spends, setSpends] = useState<CountedSpend[]>([]);
  const [digits, setDigits] = useState('');
  const [startDay, setStartDay] = useState(1);
  const [edited, setEdited] = useState(false);
  const [dayOpen, setDayOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const [existing, loaded] = await Promise.all([loadCurrentBudget(), loadSpendsForSetup()]);
      setSpends(loaded);
      if (existing) {
        setEditing(true);
        setDigits(String(Math.round(existing.monthlyAmount)));
        setStartDay(existing.startDay);
      } else {
        const last = roundToNearest500(lastPeriodSpendFor(loaded, 1));
        if (last > 0) setDigits(String(Math.min(last, BUDGET_MAX)));
      }
    } catch (e) {
      logError('budget setup load', e);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const amount = digits ? Number(digits) : 0;
  const valid = isValidBudgetAmount(amount);
  const lastSpend = useMemo(() => Math.round(lastPeriodSpendFor(spends, startDay)), [spends, startDay]);
  const preview = useMemo(
    () => (valid ? perDayPreview({ monthly: amount, startDay, now: new Date(), spentSoFar: spentSoFarFor(spends, startDay) }) : null),
    [valid, amount, startDay, spends],
  );
  const showChips = lastSpend <= 0;

  const setAmount = (text: string) => {
    setDigits(text.replace(/\D/g, '').replace(/^0+/, '').slice(0, MAX_DIGITS));
    setEdited(true);
    setSaveError(null);
  };

  const handleSave = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await saveBudget(amount, startDay);
      if (editing) {
        showToast('Budget updated');
        router.back();
      } else {
        showToast(preview ? `Budget set. About ${formatINR(preview.perDay, { decimals: 0 })} a day.` : 'Budget set');
        router.dismissTo('/finance');
      }
    } catch (e) {
      logError('save budget', e);
      setSaveError(friendlyError(e, "Couldn't save your budget. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const confirmRemove = () => {
    showAlert(
      `Remove your ${formatINR(amount, { decimals: 0 })} budget?`,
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
              // Not back(): that could land on the budget page, which sends people with no budget straight back here.
              router.dismissTo('/finance');
            } catch (e) {
              logError('remove budget', e);
              showToast(friendlyError(e, "Couldn't remove the budget. Try again."));
            }
          },
        },
      ],
    );
  };

  const buttonLabel = valid
    ? `${editing ? 'Save' : 'Set'} ${formatINR(amount, { decimals: 0 })} budget`
    : amount > BUDGET_MAX
      ? `Up to ${formatINR(BUDGET_MAX, { decimals: 0 })}`
      : 'Enter an amount';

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
        <Text className="font-headline-md text-base font-semibold text-on-surface">Monthly budget</Text>
        <View className="w-10 h-10" />
      </View>

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#004c22" />
        </View>
      ) : loadFailed ? (
        <View className="flex-1 items-center justify-center px-8">
          <MaterialIcons name="error-outline" size={40} color="#b91c1c" />
          <Text className="text-on-surface font-bold text-base mt-3 mb-1">Couldn't load your budget</Text>
          <Text className="text-on-surface-variant text-center text-sm">Check your connection and try again.</Text>
          <AnimatedPressable onPress={load} className="mt-5 bg-primary px-6 py-3 rounded-xl">
            <Text className="text-white font-semibold text-sm">Retry</Text>
          </AnimatedPressable>
        </View>
      ) : (
        <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView className="flex-1 px-6" contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
            <Text className="font-headline text-2xl font-bold text-on-surface mt-2 mb-6">
              How much do you want to spend in a month?
            </Text>

            {/* Same big-number field as Add expense, so it feels familiar. */}
            <View className="flex-row items-baseline justify-center mb-2">
              <Text style={{ fontSize: 28, fontWeight: '700', marginRight: 4, color: digits ? '#404940' : '#c9ccc7' }}>₹</Text>
              <TextInput
                value={grouped(digits)}
                onChangeText={setAmount}
                placeholder="0"
                placeholderTextColor="#c9ccc7"
                keyboardType="number-pad"
                maxLength={MAX_DIGITS + 4}
                autoFocus={!editing}
                accessibilityLabel="Monthly budget in rupees"
                style={[{ fontSize: 52, fontWeight: '700', color: '#1c1c19', minWidth: 80, textAlign: 'center' }, tabularNums]}
              />
            </View>

            {/* What they really spent, as the reference point for the number. */}
            {lastSpend > 0 ? (
              <View className="flex-row items-center justify-center mb-6">
                <Text className="text-sm text-on-surface-variant" style={tabularNums}>
                  Last month you spent {formatINR(lastSpend, { decimals: 0 })}
                </Text>
                {edited && roundToNearest500(lastSpend) !== amount && roundToNearest500(lastSpend) > 0 && (
                  <AnimatedPressable
                    onPress={() => {
                      setDigits(String(Math.min(roundToNearest500(lastSpend), BUDGET_MAX)));
                      setSaveError(null);
                    }}
                    hitSlop={10}
                    className="ml-2"
                    accessibilityLabel="Use last month's spend as the budget"
                  >
                    <Text className="text-sm font-semibold text-primary">Use this</Text>
                  </AnimatedPressable>
                )}
              </View>
            ) : (
              <View className="mb-6" />
            )}

            {showChips && (
              <View className="flex-row gap-2 mb-6">
                {CHIPS.map((c) => (
                  <AnimatedPressable
                    key={c}
                    onPress={() => {
                      setDigits(String(c));
                      setEdited(true);
                      setSaveError(null);
                    }}
                    className={`flex-1 items-center py-2.5 rounded-xl ${amount === c ? 'bg-primary' : 'bg-surface-container-highest'}`}
                    accessibilityLabel={`Set budget to ${formatINR(c, { decimals: 0 })}`}
                  >
                    <Text className={`text-xs font-bold ${amount === c ? 'text-white' : 'text-on-surface'}`} style={tabularNums}>
                      {formatINR(c, { decimals: 0 })}
                    </Text>
                  </AnimatedPressable>
                ))}
              </View>
            )}

            <AnimatedPressable
              onPress={() => setDayOpen(true)}
              className="flex-row items-center justify-between py-3.5 px-4 rounded-2xl bg-surface-container mb-4"
              accessibilityRole="button"
              accessibilityLabel={`Month starts on the ${ordinal(startDay)}. Change`}
            >
              <Text className="text-sm font-semibold text-on-surface">Month starts on</Text>
              <View className="flex-row items-center">
                <Text className="text-sm font-semibold text-primary mr-1">{ordinal(startDay)}</Text>
                <MaterialIcons name="chevron-right" size={20} color="#707a6f" />
              </View>
            </AnimatedPressable>

            {/* Turns the number into the thing they will see every day. */}
            <View style={{ minHeight: 44 }}>
              {preview && (
                <Text className="text-base font-semibold text-on-surface" style={tabularNums}>
                  About {formatINR(preview.perDay, { decimals: 0 })} a day for the {preview.daysLeft} {preview.daysLeft === 1 ? 'day' : 'days'} left this month.
                </Text>
              )}
            </View>

            <Text className="text-xs text-on-surface-variant mt-2">Counts your personal spending. Your share of splits counts too if you turn that on in Personal Spending settings.</Text>
          </ScrollView>

          <View className="px-6 pb-4 pt-2">
            {saveError && <Text className="text-sm text-red-700 mb-2 text-center">{saveError}</Text>}
            <AnimatedPressable
              onPress={handleSave}
              disabled={!valid || saving}
              accessibilityRole="button"
              className={`py-4 rounded-2xl items-center ${valid && !saving ? 'bg-primary' : 'bg-primary/40'}`}
            >
              {saving ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text className="text-white font-semibold text-base" style={tabularNums}>{buttonLabel}</Text>
              )}
            </AnimatedPressable>
            {editing && (
              <AnimatedPressable onPress={confirmRemove} accessibilityRole="button" className="py-3 items-center mt-1">
                <Text className="font-semibold text-sm" style={{ color: '#b91c1c' }}>Remove budget</Text>
              </AnimatedPressable>
            )}
          </View>
        </KeyboardAvoidingView>
      )}

      {/* Start day: 1 to 28 so every month has the day. */}
      <Modal visible={dayOpen} transparent animationType="fade" onRequestClose={() => setDayOpen(false)}>
        <AnimatedPressable
          onPress={() => setDayOpen(false)}
          className="flex-1 justify-end"
          style={{ backgroundColor: 'rgba(0,0,0,0.35)' }}
          accessibilityLabel="Close"
        >
          <View className="bg-background rounded-t-3xl px-6 pt-5 pb-8" onStartShouldSetResponder={() => true}>
            <Text className="font-headline text-lg font-bold text-on-surface mb-1">Month starts on</Text>
            <Text className="text-sm text-on-surface-variant mb-4">Pick your salary day or the 1st.</Text>
            <View className="flex-row flex-wrap" style={{ marginHorizontal: -4 }}>
              {Array.from({ length: BUDGET_START_DAYS }, (_, i) => i + 1).map((d) => (
                <View key={d} style={{ width: '14.28%', padding: 4 }}>
                  <AnimatedPressable
                    onPress={() => {
                      setStartDay(d);
                      setDayOpen(false);
                    }}
                    className={`items-center justify-center rounded-xl ${startDay === d ? 'bg-primary' : 'bg-surface-container-highest'}`}
                    style={{ height: 44 }}
                    accessibilityLabel={`${ordinal(d)} of the month`}
                  >
                    <Text className={`text-sm font-bold ${startDay === d ? 'text-white' : 'text-on-surface'}`} style={tabularNums}>{d}</Text>
                  </AnimatedPressable>
                </View>
              ))}
            </View>
          </View>
        </AnimatedPressable>
      </Modal>
    </SafeAreaView>
  );
}
