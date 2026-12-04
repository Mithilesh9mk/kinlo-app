import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { AnimatedPressable } from './AnimatedPressable';
import { SmsDeclarationSheet } from './SmsDeclarationSheet';
import type { useSmsCapture } from '../hooks/useSmsCapture';
import { hideOffer, setAutoSeen } from '../lib/sms/store';
import { formatINR } from '../lib/format';

/**
 * Personal Spending, under the budget: either the one-time offer to turn on
 * SMS capture, or the "Payments to add" row once it is on. Draws nothing in a
 * build without SMS capture, so the screen is exactly as before there.
 */
export function SmsPaymentsBlock({
  sms,
  hidePaymentRows = false,
}: {
  sms: ReturnType<typeof useSmsCapture>;
  /** True when the budget hero card already shows the payments (banner and row both hidden). */
  hidePaymentRows?: boolean;
}) {
  const router = useRouter();
  const [sheet, setSheet] = useState(false);

  if (sms.status === 'unavailable') return null;

  const goToPayments = () => router.push('/finance/payments' as any);

  return (
    <>
      {sms.status === 'on' ? (
        <>
          {/* The hero card shows the waiting line, or the added line when nothing waits. With both, the added banner stays here so Review and Dismiss stay reachable. */}
          {(!hidePaymentRows || sms.waiting > 0) && sms.unseen.count > 0 ? (
            <View className="flex-row items-center rounded-2xl px-4 py-3 mb-3 bg-secondary-container">
              <AnimatedPressable
                onPress={() => {
                  if (sms.uid) setAutoSeen(sms.uid, Date.now()).catch(() => {});
                  goToPayments();
                }}
                accessibilityRole="button"
                accessibilityLabel="Review payments Kinlo added"
                className="flex-1"
              >
                <Text className="text-sm font-semibold text-primary">
                  Kinlo added {sms.unseen.count} payment{sms.unseen.count === 1 ? '' : 's'}, {formatINR(sms.unseen.total)}. Review
                </Text>
              </AnimatedPressable>
              <AnimatedPressable
                onPress={async () => {
                  if (sms.uid) await setAutoSeen(sms.uid, Date.now());
                  sms.refresh();
                }}
                accessibilityRole="button"
                accessibilityLabel="Dismiss"
                hitSlop={8}
                className="pl-3"
              >
                <MaterialIcons name="close" size={18} color="#004c22" />
              </AnimatedPressable>
            </View>
          ) : null}
          {!hidePaymentRows && (sms.waiting > 0 || sms.autoCount > 0) ? (
            <AnimatedPressable
              onPress={goToPayments}
              accessibilityRole="button"
              accessibilityLabel={`Payments to add, ${sms.waiting} waiting, ${sms.autoCount} added automatically`}
              className="flex-row items-center justify-between rounded-2xl px-4 py-3 mb-3 bg-secondary-container"
            >
              <View className="flex-row items-center flex-1">
                <MaterialIcons name="sms" size={20} color="#004c22" />
                <Text className="text-sm font-semibold text-primary ml-3">
                  {sms.waiting > 0 ? `Payments to add (${sms.waiting})` : `Added automatically (${sms.autoCount})`}
                </Text>
              </View>
              <MaterialIcons name="chevron-right" size={22} color="#004c22" />
            </AnimatedPressable>
          ) : null}
          <View className="mb-5" />
        </>
      ) : sms.status === 'needs_permission' || !sms.offerHidden ? (
        <View className="rounded-2xl p-4 mb-5 bg-surface-container">
          <Text className="text-base font-semibold text-on-surface">
            {sms.status === 'needs_permission' ? 'SMS access is off' : 'Let Kinlo suggest your UPI payments'}
          </Text>
          <Text className="text-sm text-on-surface-variant mt-1">
            {sms.status === 'needs_permission'
              ? 'SMS access was turned off in Android. Turn it back on to keep getting payment suggestions.'
              : 'Kinlo suggests expenses from your bank messages. You confirm each one with a tap.'}
          </Text>
          <View className="flex-row mt-3" style={{ gap: 10 }}>
            <AnimatedPressable
              onPress={() => setSheet(true)}
              accessibilityRole="button"
              accessibilityLabel={sms.status === 'needs_permission' ? 'Turn on SMS capture again' : 'Set up SMS capture'}
              className="px-4 py-2 rounded-full bg-primary"
            >
              <Text className="text-white text-sm font-semibold">
                {sms.status === 'needs_permission' ? 'Turn on again' : 'Set up'}
              </Text>
            </AnimatedPressable>
            {sms.status === 'off' ? (
              <AnimatedPressable
                onPress={async () => {
                  if (sms.uid) await hideOffer(sms.uid);
                  sms.refresh();
                }}
                accessibilityRole="button"
                accessibilityLabel="Not now"
                className="px-4 py-2 rounded-full bg-surface-container-highest"
              >
                <Text className="text-on-surface text-sm font-semibold">Not now</Text>
              </AnimatedPressable>
            ) : null}
          </View>
        </View>
      ) : null}

      <SmsDeclarationSheet
        visible={sheet}
        onClose={() => {
          setSheet(false);
          sms.refresh();
        }}
        onEnabled={goToPayments}
      />
    </>
  );
}
