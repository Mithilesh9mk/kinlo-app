import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { AnimatedPressable } from './AnimatedPressable';
import { SmsDeclarationSheet } from './SmsDeclarationSheet';
import { useSmsCapture } from '../hooks/useSmsCapture';
import { hideOffer } from '../lib/sms/store';

/**
 * Personal Spending, under the budget: either the one-time offer to turn on
 * SMS capture, or the "Payments to add" row once it is on. Draws nothing in a
 * build without SMS capture, so the screen is exactly as before there.
 */
export function SmsPaymentsBlock() {
  const router = useRouter();
  const sms = useSmsCapture({ scan: true });
  const [sheet, setSheet] = useState(false);

  if (sms.status === 'unavailable') return null;

  const goToPayments = () => router.push('/finance/payments' as any);

  return (
    <>
      {sms.status === 'on' ? (
        sms.waiting > 0 ? (
          <AnimatedPressable
            onPress={goToPayments}
            accessibilityRole="button"
            accessibilityLabel={`Payments to add, ${sms.waiting} waiting`}
            className="flex-row items-center justify-between rounded-2xl px-4 py-3 mb-5 bg-secondary-container"
          >
            <View className="flex-row items-center flex-1">
              <MaterialIcons name="sms" size={20} color="#004c22" />
              <Text className="text-sm font-semibold text-primary ml-3">
                Payments to add ({sms.waiting})
              </Text>
            </View>
            <MaterialIcons name="chevron-right" size={22} color="#004c22" />
          </AnimatedPressable>
        ) : null
      ) : sms.status === 'needs_permission' || !sms.offerHidden ? (
        <View className="rounded-2xl p-4 mb-5 bg-surface-container">
          <Text className="text-base font-semibold text-on-surface">Catch UPI payments automatically</Text>
          <Text className="text-sm text-on-surface-variant mt-1">
            Kinlo suggests expenses from your bank messages. You confirm each one with a tap.
          </Text>
          <View className="flex-row mt-3" style={{ gap: 10 }}>
            <AnimatedPressable
              onPress={() => setSheet(true)}
              accessibilityRole="button"
              accessibilityLabel="Set up SMS capture"
              className="px-4 py-2 rounded-full bg-primary"
            >
              <Text className="text-white text-sm font-semibold">Set up</Text>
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
