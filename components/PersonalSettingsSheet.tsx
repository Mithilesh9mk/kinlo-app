import React from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { AnimatedPressable } from './AnimatedPressable';
import { SheetModal } from './SheetModal';
import { useAlert } from './AppAlert';
import { useToast } from './Toast';
import type { useSmsCapture } from '../hooks/useSmsCapture';
import type { useBudgetSummary } from '../hooks/useBudgetSummary';
import { formatINR } from '../lib/format';
import { ordinal } from '../lib/budget';
import { setAutoAdd } from '../lib/sms/actions';

/**
 * Personal Spending settings, opened from the gear in the header. Holds the
 * automatic-payments switch and the SMS and budget links that used to sit on
 * the main screen. Rows only appear when they apply.
 */
export function PersonalSettingsSheet({
  visible,
  onClose,
  sms,
  budget,
}: {
  visible: boolean;
  onClose: () => void;
  sms: ReturnType<typeof useSmsCapture>;
  budget: ReturnType<typeof useBudgetSummary>;
}) {
  const router = useRouter();
  const { showAlert } = useAlert();
  const { showToast } = useToast();

  const smsOn = sms.status === 'on';
  const budgetReady = budget.status === 'ready' && !!budget.numbers;
  const nothingToSetUp = !smsOn && !budgetReady;

  const saveFailed = () => {
    sms.refresh();
    showToast("Couldn't save, try again");
  };

  const toggleAuto = () => {
    if (!sms.uid) return;
    const uid = sms.uid;
    if (sms.autoOn) {
      setAutoAdd(uid, false).then(() => sms.refresh()).catch(saveFailed);
      return;
    }
    showAlert(
      'Add payments automatically?',
      'From now on, new bank payments are added to your personal spending and budget without asking. Payments already waiting stay for you to review. You can remove any of them later, and turn this off any time.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Turn on', onPress: () => setAutoAdd(uid, true).then(() => sms.refresh()).catch(saveFailed) },
      ],
    );
  };

  const go = (path: string) => {
    onClose();
    router.push(path as any);
  };

  const lastChecked = sms.lastCheckedAt
    ? `Watching for bank payments. Last checked ${new Date(sms.lastCheckedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()}.`
    : 'Watching for bank payments.';

  return (
    <SheetModal visible={visible} onClose={onClose}>
          <Text className="font-headline text-lg font-bold text-on-surface mb-3">Personal spending settings</Text>

          {budgetReady ? (
            <AnimatedPressable
              onPress={() => budget.changeIncludeSplits(!budget.includeSplits).catch(saveFailed)}
              accessibilityRole="switch"
              accessibilityState={{ checked: budget.includeSplits }}
              accessibilityLabel="Count my share of splits"
              className="flex-row items-center justify-between rounded-2xl px-4 py-3 mb-2 bg-surface-container"
              style={{ minHeight: 44 }}
            >
              <View className="flex-1 pr-3">
                <Text className="text-sm font-semibold text-on-surface">Count my share of splits</Text>
                <Text className="text-xs text-on-surface-variant mt-0.5">
                  {budget.includeSplits
                    ? 'Your share of split expenses counts in this budget.'
                    : 'Off: only your own spending counts in this budget.'}
                </Text>
              </View>
              <View className={`w-12 h-6 rounded-full p-1 flex-row items-center ${budget.includeSplits ? 'bg-primary justify-end' : 'bg-outline-variant/60 justify-start'}`}>
                <View className="w-4 h-4 bg-white rounded-full shadow-sm" />
              </View>
            </AnimatedPressable>
          ) : null}

          {smsOn ? (
            <AnimatedPressable
              onPress={toggleAuto}
              disabled={!sms.uid}
              accessibilityRole="switch"
              accessibilityState={{ checked: sms.autoOn, disabled: !sms.uid }}
              accessibilityLabel="Add payments automatically"
              className="flex-row items-center justify-between rounded-2xl px-4 py-3 mb-2 bg-surface-container"
              style={{ minHeight: 44, opacity: sms.uid ? 1 : 0.5 }}
            >
              <View className="flex-1 pr-3">
                <Text className="text-sm font-semibold text-on-surface">Add payments automatically</Text>
                <Text className="text-xs text-on-surface-variant mt-0.5">
                  {sms.autoOn
                    ? 'New bank payments are added for you. Remove any you do not want.'
                    : 'Off: you confirm each payment with a tap.'}
                </Text>
              </View>
              <View className={`w-12 h-6 rounded-full p-1 flex-row items-center ${sms.autoOn ? 'bg-primary justify-end' : 'bg-outline-variant/60 justify-start'}`}>
                <View className="w-4 h-4 bg-white rounded-full shadow-sm" />
              </View>
            </AnimatedPressable>
          ) : null}

          {smsOn ? (
            <AnimatedPressable
              onPress={() => go('/finance/payments')}
              accessibilityRole="button"
              accessibilityLabel="Payments Kinlo added"
              className="flex-row items-center justify-between rounded-2xl px-4 py-3 mb-2 bg-surface-container"
              style={{ minHeight: 44 }}
            >
              <View className="flex-1 pr-3">
                <Text className="text-sm font-semibold text-on-surface">Payments Kinlo added</Text>
                <Text className="text-xs text-on-surface-variant mt-0.5">{lastChecked}</Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color="#004c22" />
            </AnimatedPressable>
          ) : null}

          {budgetReady && budget.numbers ? (
            <AnimatedPressable
              onPress={() => go('/budget/setup')}
              accessibilityRole="button"
              accessibilityLabel="Monthly budget, edit"
              className="flex-row items-center justify-between rounded-2xl px-4 py-3 mb-2 bg-surface-container"
              style={{ minHeight: 44 }}
            >
              <View className="flex-1 pr-3">
                <Text className="text-sm font-semibold text-on-surface">Monthly budget</Text>
                <Text className="text-xs text-on-surface-variant mt-0.5">
                  {`${formatINR(budget.numbers.monthly, { decimals: 0 })}, month starts on the ${ordinal(budget.numbers.period.nextStartDayOfMonth)}`}
                </Text>
              </View>
              <Text className="text-sm font-semibold text-primary">Edit</Text>
            </AnimatedPressable>
          ) : null}

          {smsOn ? (
            <AnimatedPressable
              onPress={() => go('/(tabs)/profile')}
              accessibilityRole="button"
              accessibilityLabel="SMS suggestions, manage in Profile"
              className="flex-row items-center justify-between rounded-2xl px-4 py-3 mb-2 bg-surface-container"
              style={{ minHeight: 44 }}
            >
              <View className="flex-1 pr-3">
                <Text className="text-sm font-semibold text-on-surface">SMS suggestions</Text>
                <Text className="text-xs text-on-surface-variant mt-0.5">On. Manage or delete in Profile</Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color="#004c22" />
            </AnimatedPressable>
          ) : null}

          {nothingToSetUp ? (
            <Text className="text-sm text-on-surface-variant py-2">Nothing to set up here yet.</Text>
          ) : null}
    </SheetModal>
  );
}
