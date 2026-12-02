import React, { useRef, useEffect, useState } from 'react';
import { View, Text, Animated, Easing } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { formatINR } from '../lib/format';
import { Sprout } from '../components/sprout/Sprout';
import { useSprout } from '../lib/sprout/useSprout';
import { supabase } from '../lib/supabase';
import { useToast } from '../components/Toast';
import { sendDebtNudge, describeNudgeResult } from '../lib/debtNudges';
import { getSessionUser } from '../lib/currentUser';

/**
 * Confirmation after recording a payment.
 *
 * Settling used to drop you straight back onto the previous screen with no
 * acknowledgement, so there was no moment that said the payment had been
 * recorded, in which direction, or what was left over — you had to read the
 * balance and infer it. Adding an expense already ends on a success screen;
 * money moving between people deserves at least the same.
 */
export default function SettleSuccessScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();

  const amount = parseFloat((params.amount as string) || '0');
  const friendName = (params.friendName as string) || 'your friend';
  const youPaid = (params.youPaid as string) === 'true';
  const remaining = parseFloat((params.remaining as string) || '0');
  // Optional. Total still open with this friend across every scope (direct +
  // circles). Absent (NaN) means "unknown" and the screen behaves as it always
  // did, judging only the scope that was just settled.
  const overallRemaining = params.overallRemaining != null
    ? parseFloat(params.overallRemaining as string)
    : NaN;
  const groupId = (params.groupId as string) || '';
  const friendId = (params.friendId as string) || '';

  // The hook refreshes its counts on mount, so they include this settlement.
  const sprout = useSprout({ event: 'settled', force: true });

  const checkScale = useRef(new Animated.Value(0)).current;
  const ringScale = useRef(new Animated.Value(0.6)).current;
  const ringOpacity = useRef(new Animated.Value(0.5)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const contentY = useRef(new Animated.Value(24)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.spring(checkScale, { toValue: 1, useNativeDriver: true, speed: 12, bounciness: 12 }),
      Animated.parallel([
        Animated.timing(contentOpacity, { toValue: 1, duration: 380, useNativeDriver: true }),
        Animated.timing(contentY, { toValue: 0, duration: 380, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    ]).start();

    Animated.loop(
      Animated.parallel([
        Animated.timing(ringScale, { toValue: 1.35, duration: 1800, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        Animated.timing(ringOpacity, { toValue: 0, duration: 1800, easing: Easing.out(Easing.ease), useNativeDriver: true }),
      ])
    ).start();
  }, []);

  const goBack = () => {
    if (groupId) {
      router.replace(`/group/${groupId}`);
    } else if (friendId && friendId !== 'unknown') {
      router.replace({ pathname: `/friend/${friendId}`, params: { friendName } });
    } else {
      router.replace('/');
    }
  };

  const firstName = friendName.split(' ')[0];
  const scopeCleared = remaining <= 0.005;
  // This scope is clear but the friend still has an open balance elsewhere:
  // say so rather than claiming the two of you are square.
  const othersOpen = scopeCleared && Number.isFinite(overallRemaining) && overallRemaining > 0.005;
  const isCleared = scopeCleared && !othersOpen;

  const { showToast } = useToast();
  const [reminding, setReminding] = useState(false);
  // The other person still owes you: you were paid (not you paying), they have a
  // real id, and something is left in this scope. The overall figure has no direction, so
  // it is not used: a balance open elsewhere could be one you owe.
  const stillOwesYou =
    !youPaid &&
    !!friendId && friendId !== 'unknown' &&
    remaining > 0.005;

  const handleRemind = async () => {
    if (reminding) return;
    setReminding(true);
    try {
      const { data: authData } = await getSessionUser();
      const senderName = authData?.user?.user_metadata?.full_name || 'Someone';
      const result = await sendDebtNudge(friendId, senderName);
      showToast(describeNudgeResult(result, firstName));
    } catch (err: any) {
      console.warn('Could not send reminder:', err?.message);
      showToast('Could not send a reminder right now.');
    } finally {
      setReminding(false);
    }
  };

  // Fresh expense with the same circle or friend. Nothing to reset: settling
  // does not touch the expense form.
  // Circle name for the next expense's header label. Optional: omitted if the read fails.
  const [groupName, setGroupName] = useState('');
  useEffect(() => {
    if (!groupId) return;
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.from('groups').select('title').eq('id', groupId).maybeSingle();
        if (!cancelled && data?.title) setGroupName(String(data.title));
      } catch {
        /* optional extra only */
      }
    })();
    return () => { cancelled = true; };
  }, [groupId]);

  const handleAddAnother = () => {
    router.replace({
      pathname: '/expense/amount',
      params: groupId
        ? (groupName ? { groupId, groupName } : { groupId })
        : friendId && friendId !== 'unknown'
          ? { friendId, friendName }
          : {},
    });
  };

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <View className="flex-1 items-center justify-center px-8">

        {/* Sprout celebration: overlaid at the top (far from the buttons) so the layout below is untouched */}
        {!sprout.hidden && !sprout.loading ? (
          <View style={{ position: 'absolute', top: 8, alignSelf: 'center' }}>
            <Sprout
              stage={sprout.stage}
              mood={sprout.mood}
              blossoms={sprout.blossoms}
              size={96}
              onAnimationEnd={sprout.markSeen}
            />
          </View>
        ) : null}

        {/* Check with a pulsing ring */}
        <View className="items-center justify-center" style={{ width: 140, height: 140 }}>
          <Animated.View
            style={{
              position: 'absolute',
              width: 120,
              height: 120,
              borderRadius: 999,
              backgroundColor: '#caead6',
              transform: [{ scale: ringScale }],
              opacity: ringOpacity,
            }}
          />
          <Animated.View
            style={{
              width: 96,
              height: 96,
              borderRadius: 999,
              backgroundColor: '#004c22',
              alignItems: 'center',
              justifyContent: 'center',
              transform: [{ scale: checkScale }],
            }}
          >
            <MaterialIcons name="check" size={52} color="#ffffff" />
          </Animated.View>
        </View>

        <Animated.View
          style={{ opacity: contentOpacity, transform: [{ translateY: contentY }], width: '100%' }}
          className="items-center"
        >
          <Text className="font-headline-lg text-3xl font-bold text-primary text-center mt-6">
            Payment recorded
          </Text>

          <Text className="text-base text-on-surface-variant text-center mt-2 leading-relaxed">
            {youPaid
              ? `You paid ${firstName} ${formatINR(amount)}.`
              : `${firstName} paid you ${formatINR(amount)}.`}
          </Text>

          {/* Where things stand now */}
          <View
            className="w-full rounded-3xl px-6 py-5 mt-7"
            style={{
              backgroundColor: 'rgba(255,255,255,0.72)',
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.45)',
            }}
          >
            <Text className="font-label-sm text-xs uppercase tracking-wider text-on-surface-variant font-bold text-center">
              {othersOpen
                ? 'This balance is cleared'
                : isCleared ? 'You are all square' : `Still outstanding with ${firstName}`}
            </Text>

            {othersOpen ? (
              <>
                <Text className="font-display-lg text-3xl font-bold text-center mt-1" style={{ color: '#004c22' }}>
                  {formatINR(overallRemaining)}
                </Text>
                <Text className="text-base text-on-surface-variant text-center mt-2 leading-relaxed">
                  {`still open with ${firstName}`}
                </Text>
              </>
            ) : isCleared ? (
              <View className="flex-row items-center justify-center mt-2">
                <MaterialIcons name="done-all" size={20} color="#1f6c3a" />
                <Text className="font-headline-md text-lg font-bold" style={{ color: '#1f6c3a', marginLeft: 8 }}>
                  Nothing left to settle
                </Text>
              </View>
            ) : (
              <Text className="font-display-lg text-3xl font-bold text-center mt-1" style={{ color: '#004c22' }}>
                {formatINR(remaining)}
              </Text>
            )}
          </View>

          <View className="w-full mt-8" style={{ gap: 12 }}>
            <AnimatedPressable
              onPress={goBack}
              className="w-full rounded-2xl items-center justify-center"
              style={{ backgroundColor: '#004c22', paddingVertical: 16 }}
            >
              <Text className="text-white font-bold text-base">Done</Text>
            </AnimatedPressable>

            <AnimatedPressable
              onPress={handleAddAnother}
              accessibilityRole="button"
              className="w-full rounded-2xl items-center justify-center"
              style={{ backgroundColor: 'rgba(0,0,0,0.05)', paddingVertical: 16 }}
            >
              <Text className="font-semibold text-on-surface-variant text-base">Add another expense</Text>
            </AnimatedPressable>

            {stillOwesYou ? (
              <AnimatedPressable
                onPress={handleRemind}
                disabled={reminding}
                accessibilityRole="button"
                className="w-full rounded-2xl items-center justify-center"
                style={{ backgroundColor: 'rgba(0,0,0,0.05)', paddingVertical: 16 }}
              >
                <Text className="font-semibold text-on-surface-variant text-base">
                  {reminding ? 'Sending…' : `Remind ${firstName}`}
                </Text>
              </AnimatedPressable>
            ) : null}

            <AnimatedPressable
              onPress={() => router.replace('/')}
              className="w-full rounded-2xl items-center justify-center"
              style={{ backgroundColor: 'rgba(0,0,0,0.05)', paddingVertical: 16 }}
            >
              <Text className="font-semibold text-on-surface-variant text-base">Back to home</Text>
            </AnimatedPressable>
          </View>
        </Animated.View>
      </View>
    </SafeAreaView>
  );
}
