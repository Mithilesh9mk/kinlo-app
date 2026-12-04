import React, { useCallback, useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { AnimatedPressable } from './AnimatedPressable';
import { SmsDeclarationSheet } from './SmsDeclarationSheet';
import { useToast } from './Toast';
import { useAlert } from './AppAlert';
import { useSmsCapture } from '../hooks/useSmsCapture';
import { disableCapture } from '../lib/sms/capture';
import { countSmsPersonalTransactions, deleteSmsPersonalTransactions } from '../lib/personalTransactions';

/**
 * Profile: the "Suggest payments from SMS" switch and "Delete expenses added from SMS".
 * Draws nothing in a build without SMS capture. Same row look as the
 * neighbouring "Auto-scan screenshots" switch.
 */
export function SmsProfileRows() {
  const router = useRouter();
  const sms = useSmsCapture();
  const { showToast } = useToast();
  const { showAlert } = useAlert();
  const [sheet, setSheet] = useState(false);
  const [smsCount, setSmsCount] = useState(0);

  const loadCount = useCallback(() => {
    countSmsPersonalTransactions().then(setSmsCount).catch(() => {});
  }, []);

  useEffect(() => {
    if (sms.status !== 'unavailable') loadCount();
  }, [sms.status, loadCount]);

  if (sms.status === 'unavailable') return null;

  const on = sms.status === 'on';

  const toggle = () => {
    if (!on) {
      setSheet(true);
      return;
    }
    showAlert('Turn off SMS capture?', 'Kinlo stops reading messages and forgets the payments waiting to be added. Expenses you already added stay.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Turn off',
        style: 'destructive',
        onPress: async () => {
          if (!sms.uid) return;
          const revoked = await disableCapture(sms.uid);
          showToast(revoked ? 'SMS capture off. Android takes the permission back when you close Kinlo.' : 'SMS capture off. You can also remove the permission in Android settings.');
          sms.refresh();
        },
      },
    ]);
  };

  const deleteAll = () => {
    showAlert(
      `Delete ${smsCount} expense${smsCount === 1 ? '' : 's'} added from SMS?`,
      'These are removed from your personal spending and budget. Expenses you typed or scanned stay. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteSmsPersonalTransactions();
              setSmsCount(0);
              showToast('Deleted');
            } catch {
              showToast('Could not delete, try again');
            }
          },
        },
      ],
    );
  };

  return (
    <>
      <AnimatedPressable
        onPress={toggle}
        activeOpacity={0.8}
        accessibilityRole="switch"
        accessibilityState={{ checked: on }}
        className="flex-row items-center justify-between py-3 border-b border-outline-variant/30 pb-4"
      >
        <View className="flex-row items-center gap-4 flex-1 pr-3">
          <View className="w-10 h-10 rounded-xl bg-secondary-container items-center justify-center">
            <MaterialIcons name="sms" size={20} color="#004c22" />
          </View>
          <View className="flex-1">
            <Text className="font-semibold text-base text-on-surface">Suggest payments from SMS</Text>
            <Text className="text-xs text-on-surface-variant">
              {sms.status === 'needs_permission'
                ? 'Allow SMS access to continue. Messages stay on your phone.'
                : `Messages stay on your phone. Auto-add: ${sms.autoOn ? 'on' : 'off'}, change in Personal Spending.`}
            </Text>
          </View>
        </View>
        <View className={`w-12 h-6 rounded-full p-1 flex-row items-center ${on ? 'bg-primary justify-end' : 'bg-outline-variant/60 justify-start'}`}>
          <View className="w-4 h-4 bg-white rounded-full shadow-sm" />
        </View>
      </AnimatedPressable>

      {smsCount > 0 ? (
        <AnimatedPressable
          onPress={deleteAll}
          accessibilityRole="button"
          className="flex-row items-center py-3 border-b border-outline-variant/30 pb-4"
        >
          <View className="w-10 h-10 rounded-xl bg-secondary-container items-center justify-center mr-4">
            <MaterialIcons name="delete-outline" size={20} color="#004c22" />
          </View>
          <Text className="font-semibold text-base text-on-surface flex-1">Delete expenses added from SMS ({smsCount})</Text>
        </AnimatedPressable>
      ) : null}

      <SmsDeclarationSheet
        visible={sheet}
        onClose={() => {
          setSheet(false);
          sms.refresh();
        }}
        onEnabled={() => router.push('/finance/payments' as any)}
      />
    </>
  );
}
