import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, ScrollView, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AnimatedPressable } from './AnimatedPressable';
import { getCurrentUserId } from '../lib/currentUser';
import { enableCapture } from '../lib/sms/capture';

/**
 * The disclosure shown before Kinlo asks Android for the Read SMS permission.
 *
 * Short view first, "Read all" for the full text. "Agree and continue" works
 * from either view and goes straight to the Android permission dialog, then
 * calls onEnabled so the caller can open the destination page. Closing the
 * sheet (Not now, back, swipe, tap outside) is NOT consent and records nothing.
 */

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Called once the permission is granted (consent recorded, first scan done). */
  onEnabled: () => void;
}

type View_ = 'short' | 'full' | 'denied' | 'blocked';

const FULL: { title: string; body: string }[] = [
  { title: 'What Kinlo reads', body: 'Only bank and UPI messages that say money was debited from your account. OTPs, chats and personal messages are ignored.' },
  { title: 'When', body: 'When you open Kinlo, while SMS capture is on.' },
  { title: 'Where it stays', body: 'Messages are read and understood on your phone. Message text is never uploaded, stored or shared.' },
  { title: 'What is saved', body: 'Only payments you add, or that you let Kinlo add automatically if you turn that on: the amount, who was paid, the date and the category. Nothing else leaves your phone.' },
  { title: 'Automatic adding (optional)', body: 'Off by default. If you turn it on in Personal Spending, new payments are added without a tap. You can remove any of them later, and turn it off any time.' },
  { title: 'Why', body: 'To suggest expenses for your personal spending and monthly budget. Never for ads, and never sold.' },
  { title: 'Your control', body: 'Turn it off any time in Profile. You can delete every expense added this way. You can also take the permission back in Android settings.' },
];

export function SmsDeclarationSheet({ visible, onClose, onEnabled }: Props) {
  const router = useRouter();
  const [view, setView] = useState<View_>('short');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible) {
      setView('short');
      setBusy(false);
    }
  }, [visible]);

  const agree = async (via: 'short' | 'full') => {
    if (busy) return;
    setBusy(true);
    try {
      const uid = await getCurrentUserId();
      if (!uid) {
        onClose();
        return;
      }
      const outcome = await enableCapture(uid, via);
      if (outcome === 'granted') {
        onClose();
        onEnabled();
      } else {
        setView(outcome === 'blocked' ? 'blocked' : 'denied');
      }
    } finally {
      setBusy(false);
    }
  };

  const agreeVia: 'short' | 'full' = view === 'full' ? 'full' : 'short';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
      <AnimatedPressable
        onPress={() => { if (!busy) onClose(); }}
        className="flex-1 justify-end"
        style={{ backgroundColor: 'rgba(0,0,0,0.35)' }}
        accessibilityLabel="Close"
      >
        <View
          className="bg-background rounded-t-3xl px-6 pt-5 pb-8"
          style={{ maxHeight: '88%' }}
          onStartShouldSetResponder={() => true}
        >
          {view === 'denied' || view === 'blocked' ? (
            <>
              <Text className="font-headline text-lg font-bold text-on-surface mb-1">SMS capture is off</Text>
              <Text className="text-sm text-on-surface-variant mb-4">
                {view === 'denied'
                  ? 'Android did not give Kinlo the permission. Nothing was read. You can try again, or keep adding expenses yourself.'
                  : 'Android will not ask again. You can allow it in Kinlo settings, or keep adding expenses yourself.'}
              </Text>
              {view === 'blocked' ? (
                <Text className="text-xs text-on-surface-variant mb-4">
                  If the SMS switch is greyed out: Settings, Apps, Kinlo, the three dots, then Allow restricted settings.
                </Text>
              ) : null}
              <View style={{ gap: 10 }}>
                {view === 'denied' ? (
                  <Btn label="Try again" primary busy={busy} onPress={() => agree(agreeVia)} />
                ) : (
                  <Btn label="Open settings" primary onPress={() => { Linking.openSettings().catch(() => {}); }} />
                )}
                <Btn label="Not now" onPress={onClose} />
              </View>
            </>
          ) : (
            <>
              <Text className="font-headline text-lg font-bold text-on-surface mb-1">Let Kinlo suggest your UPI payments</Text>
              {view === 'short' ? (
                <Text className="text-sm text-on-surface-variant mb-5">
                  Kinlo can read your bank and UPI debit messages on this phone and suggest them as expenses. You confirm each one with a tap. Messages stay on your phone, and only payments you add are saved. Adding them automatically is a separate setting that stays off unless you turn it on.
                </Text>
              ) : (
                <ScrollView className="mb-4" style={{ flexGrow: 0 }}>
                  {FULL.map((r) => (
                    <View key={r.title} className="mb-3">
                      <Text className="text-sm font-semibold text-on-surface">{r.title}</Text>
                      <Text className="text-sm text-on-surface-variant">{r.body}</Text>
                    </View>
                  ))}
                  <Text className="text-xs text-on-surface-variant">
                    By tapping Agree, you let Kinlo ask Android for the Read SMS permission.
                  </Text>
                  <AnimatedPressable
                    onPress={() => {
                      onClose();
                      router.push('/legal/privacy' as any);
                    }}
                    accessibilityRole="link"
                    accessibilityLabel="Privacy Policy"
                    className="justify-center"
                    style={{ minHeight: 44 }}
                  >
                    <Text className="text-sm font-semibold text-primary">Privacy Policy</Text>
                  </AnimatedPressable>
                </ScrollView>
              )}
              <Text className="text-xs text-on-surface-variant text-center mb-2">Android will ask you to allow SMS next.</Text>
              <Btn label="Agree and continue" primary busy={busy} onPress={() => agree(agreeVia)} />
              <View className="flex-row justify-center mt-1" style={{ gap: 8 }}>
                {view === 'short' ? <TextBtn label="Read all" onPress={() => setView('full')} /> : null}
                <TextBtn label="Not now" onPress={() => { if (!busy) onClose(); }} />
              </View>
            </>
          )}
        </View>
      </AnimatedPressable>
    </Modal>
  );
}

function Btn({ label, onPress, primary, busy }: { label: string; onPress: () => void; primary?: boolean; busy?: boolean }) {
  return (
    <AnimatedPressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className={`items-center justify-center rounded-2xl ${primary ? 'bg-primary' : 'bg-surface-container-highest'}`}
      style={{ height: 48 }}
    >
      {busy ? (
        <ActivityIndicator color="#fff" />
      ) : (
        <Text className={`text-base font-semibold ${primary ? 'text-white' : 'text-on-surface'}`}>{label}</Text>
      )}
    </AnimatedPressable>
  );
}

function TextBtn({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <AnimatedPressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="items-center justify-center px-5"
      style={{ minHeight: 44 }}
    >
      <Text className="text-base font-semibold text-primary">{label}</Text>
    </AnimatedPressable>
  );
}
