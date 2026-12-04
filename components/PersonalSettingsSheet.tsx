import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { getCurrentUserId } from '../lib/currentUser';
import { endSplitNudge, getCountSplits, setCountSplits } from '../lib/splitPrefs';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { AnimatedPressable } from './AnimatedPressable';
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

  // "Count my share of splits": off unless the person turns it on. Read each time the sheet opens.
  const [countSplits, setCountSplitsState] = useState(false);
  useEffect(() => {
    if (!visible) return;
    getCurrentUserId().then((uid) => getCountSplits(uid)).then(setCountSplitsState).catch(() => {});
  }, [visible]);
  const toggleCountSplits = async () => {
    const next = !countSplits;
    setCountSplitsState(next);
    try {
      const uid = await getCurrentUserId();
      if (!uid) throw new Error('Not signed in');
      await setCountSplits(uid, next);
      await endSplitNudge(uid);
      budget.refresh();
      showToast(next ? 'Your share of splits now counts' : 'Only personal expenses count now');
    } catch {
      setCountSplitsState((cur) => (cur === next ? !next : cur));
      showToast("Couldn't save, try again");
    }
  };

  // Slide up and fade in on open; slide down and fade out before closing.
  const [mounted, setMounted] = useState(visible);
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(anim, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else {
      Animated.timing(anim, { toValue: 0, duration: 180, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(
        ({ finished }) => {
          if (finished) setMounted(false);
        },
      );
    }
  }, [visible, anim]);
  const sheetHeight = useWindowDimensions().height;
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [sheetHeight, 0] });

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
    <Modal visible={mounted} transparent statusBarTranslucent animationType="none" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.35)', opacity: anim }]}>
          <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        </Animated.View>
        <Animated.View style={{ transform: [{ translateY }] }}>
        <View
          className="bg-background rounded-t-3xl px-6 pt-5 pb-8"
          style={{ maxHeight: sheetHeight * 0.88 }}
        >
          <View className="self-center w-10 h-1 rounded-full bg-outline-variant/60 mb-4" />
          <Text className="font-headline text-lg font-bold text-on-surface mb-3">Personal spending settings</Text>
          <ScrollView style={{ flexGrow: 0 }} showsVerticalScrollIndicator={false}>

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

          <AnimatedPressable
            onPress={toggleCountSplits}
            accessibilityRole="switch"
            accessibilityState={{ checked: countSplits }}
            accessibilityLabel="Count my share of splits"
            className="flex-row items-center justify-between rounded-2xl px-4 py-3 mb-2 bg-surface-container"
            style={{ minHeight: 44 }}
          >
            <View className="flex-1 pr-3">
              <Text className="text-sm font-semibold text-on-surface">Count my share of splits</Text>
              <Text className="text-xs text-on-surface-variant mt-0.5">
                {countSplits
                  ? 'On: your share of split bills counts in your budget, next to personal expenses.'
                  : 'Off: only personal expenses count. Split bills stay in Split.'}
              </Text>
            </View>
            <View className={`w-12 h-6 rounded-full p-1 flex-row items-center ${countSplits ? 'bg-primary justify-end' : 'bg-outline-variant/60 justify-start'}`}>
              <View className="w-4 h-4 bg-white rounded-full shadow-sm" />
            </View>
          </AnimatedPressable>
          </ScrollView>
        </View>
        </Animated.View>
      </View>
    </Modal>
  );
}
