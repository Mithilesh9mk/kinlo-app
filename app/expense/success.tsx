import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, Share, Animated, Dimensions, AccessibilityInfo, BackHandler } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { formatINR } from '../../lib/format';
import { Sprout } from '../../components/sprout/Sprout';
import { SproutPlusPop } from '../../components/sprout/SproutPlusPop';
import { useSprout } from '../../lib/sprout/useSprout';
import { useSproutTalk } from '../../lib/sprout/useSproutTalk';
import { milestoneLine } from '../../lib/sprout/habits';
import { maybeAskSettleReminderPermission } from '../../lib/sprout/reminder';
import { supabase } from '../../lib/supabase';
import { useToast } from '../../components/Toast';
import { sendDebtNudge, describeNudgeResult } from '../../lib/debtNudges';
import { getMyInvite } from '../../lib/friendInvites';
import { inviteForOwedMessage } from '../../lib/inviteMessage';
import { getSessionUser } from '../../lib/currentUser';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

// Premium Kinlo color palette
const COLORS = [
  '#8bd79b', // inverse-primary (sage light)
  '#004c22', // primary (forest green)
  '#caead6', // secondary-container (pastel green)
  '#a6f4b5', // primary-fixed (bright sage)
  '#166534', // primary-container (emerald)
  '#27633b', // tertiary-container
];

interface ConfettiConfig {
  id: number;
  left: number;
  color: string;
  size: number;
  anim: Animated.Value;
  rotateAnim: Animated.Value;
}

export default function SuccessScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();

  // These used to fall back to invented values ("₹500.00", "Unknown Friend")
  // that read as a real receipt when a param was missing. A missing param now
  // shows nothing instead of a made-up figure.
  const amountStr = (params.amount as string) || '';
  const amountVal = parseFloat(amountStr);
  const formattedAmount = isNaN(amountVal) ? '' : formatINR(amountVal);

  const description = (params.description as string) || '';
  const splitInfo = (params.splitInfo as string) || '';
  const detailText = (params.detailText as string) || '';
  const friendName = (params.friendName as string) || '';
  const transactionId = (params.transactionId as string) || '';
  // Explicit outcome from the caller: 'added' | 'updated' | 'payment'. Params
  // can arrive as string[], so take the first value. Anything else (or no
  // param) falls back to the old description-based title below.
  const rawKind = Array.isArray(params.kind) ? params.kind[0] : params.kind;
  const kind = typeof rawKind === 'string' ? rawKind : '';
  const titleText =
    kind === 'added' ? 'Expense Added!'
    : kind === 'updated' ? 'Expense Updated!'
    : kind === 'payment' ? 'Payment Recorded!'
    : description.includes('Settlement') ? 'Payment Recorded!' : 'Expense Added!';

  // Sprout reward for the most common action (it used to celebrate only on
  // settle-up). A new expense or payment can earn growth; an edit cannot, so
  // Sprout stays out of the 'updated' case. force: count the row just saved.
  const earns = titleText !== 'Expense Updated!';
  const sprout = useSprout({
    event: titleText === 'Payment Recorded!' ? 'settled' : 'expenseLogged',
    force: true,
    network: earns,
  });
  const talk = useSproutTalk({
    userId: sprout.userId,
    points: sprout.points,
    level: sprout.level,
    toNext: { remaining: sprout.toNext.remaining, nextName: sprout.toNext.nextName },
    counts: sprout.counts,
    hidden: sprout.hidden || !earns,
    loading: sprout.loading,
    mood: sprout.mood,
    justRevived: sprout.justRevived,
    greet: false,
  });
  const { sayText } = talk;
  useEffect(() => {
    if (sprout.milestone != null) sayText(milestoneLine(sprout.milestone), 8000);
  }, [sprout.milestone, sayText]);
  // Natural moment for the settle-up reminder's one-time permission ask: the user
  // just logged something and a balance is open (never on first launch).
  const askedReminder = useRef(false);
  useEffect(() => {
    if (!earns || !sprout.fresh || !sprout.counts || askedReminder.current) return;
    askedReminder.current = true;
    void maybeAskSettleReminderPermission();
  }, [earns, sprout.fresh, sprout.counts]);
  const showSprout = earns && !sprout.hidden && !sprout.loading;
  const sproutCaption = [
    `${sprout.toNext.remaining} to go to ${sprout.toNext.nextName}`,
    sprout.streakDays >= 2 ? `${sprout.streakDays} days in a row` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const { showToast } = useToast();

  // Context for the follow-up actions. All optional: a missing param just
  // means that button is not offered.
  const str = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined;
  const ctxGroupId = str(params.groupId) || '';
  const ctxFriendId = str(params.ctxFriendId) || '';
  const ctxFriendName = str(params.ctxFriendName) || '';
  const remindId = str(params.remindId) || '';
  const remindName = str(params.remindName) || '';
  const remindFirst = remindName.trim().split(/\s+/)[0] || 'friend';
  const isNew = kind === 'added' || (kind === '' && titleText === 'Expense Added!');

  // Group name for the next expense's header label, and whether the person who
  // owes you is on Kinlo yet. Both are cheap reads; if either fails, the
  // label is left out and the Remind button (not Invite) is the fallback,
  // which reports truthfully if they cannot be reached.
  const [groupName, setGroupName] = useState('');
  const [isPlaceholder, setIsPlaceholder] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [inviting, setInviting] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (ctxGroupId) {
          const { data } = await supabase.from('groups').select('title').eq('id', ctxGroupId).maybeSingle();
          if (!cancelled && data?.title) setGroupName(String(data.title));
        }
        if (remindId) {
          const { data } = await supabase.from('users').select('is_placeholder').eq('id', remindId).maybeSingle();
          if (!cancelled && data?.is_placeholder === true) setIsPlaceholder(true);
        }
      } catch {
        /* optional extras only */
      }
    })();
    return () => { cancelled = true; };
  }, [ctxGroupId, remindId]);

  // Animation values
  const checkScale = useRef(new Animated.Value(0)).current;
  const pulseScale = useRef(new Animated.Value(1)).current;
  const pulseOpacity = useRef(new Animated.Value(0.6)).current;
  const cardTranslateY = useRef(new Animated.Value(30)).current;
  const cardOpacity = useRef(new Animated.Value(0)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;
  const buttonsOpacity = useRef(new Animated.Value(0)).current;

  // Confetti particles configuration
  const [confettiParticles, setConfettiParticles] = useState<ConfettiConfig[]>([]);

  useEffect(() => {
    // Generate 15 random confetti configurations
    const particles = Array.from({ length: 15 }).map((_, i) => ({
      id: i,
      left: Math.random() * SCREEN_WIDTH,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      size: Math.random() * 8 + 6, // sizes 6px to 14px
      anim: new Animated.Value(0),
      rotateAnim: new Animated.Value(0),
    }));
    // Confetti is skipped entirely when the OS asks for reduced motion. If the
    // check is unavailable or fails, confetti shows as it always did.
    let cancelled = false;
    const startConfetti = () => {
      if (cancelled) return;
      setConfettiParticles(particles);
      particles.forEach((p) => {
        Animated.parallel([
          Animated.timing(p.anim, {
            toValue: 1,
            duration: Math.random() * 1500 + 2500, // 2.5s - 4.0s
            delay: Math.random() * 600,
            useNativeDriver: true,
          }),
          Animated.timing(p.rotateAnim, {
            toValue: 1,
            duration: Math.random() * 1500 + 2500,
            delay: Math.random() * 600,
            useNativeDriver: true,
          }),
        ]).start();
      });
    };
    try {
      AccessibilityInfo.isReduceMotionEnabled()
        .then(
          (reduceMotion) => { if (!reduceMotion) startConfetti(); },
          () => startConfetti(),
        );
    } catch (_) {
      startConfetti();
    }

    // Start entrance animations
    Animated.sequence([
      // 1. Pop checkmark circle with bounce spring
      Animated.spring(checkScale, {
        toValue: 1,
        tension: 50,
        friction: 6,
        useNativeDriver: true,
      }),
      // 2. Parallel fade in of title, and group card slide up
      Animated.parallel([
        Animated.timing(textOpacity, {
          toValue: 1,
          duration: 400,
          useNativeDriver: true,
        }),
        Animated.timing(cardOpacity, {
          toValue: 1,
          duration: 500,
          useNativeDriver: true,
        }),
        Animated.timing(cardTranslateY, {
          toValue: 0,
          duration: 500,
          useNativeDriver: true,
        }),
      ]),
      // 3. Fade in buttons
      Animated.timing(buttonsOpacity, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
    ]).start();

    // Pulse ring animation loop (starts after checkmark enters)
    Animated.loop(
      Animated.parallel([
        Animated.timing(pulseScale, {
          toValue: 1.4,
          duration: 1000,
          useNativeDriver: true,
        }),
        Animated.timing(pulseOpacity, {
          toValue: 0,
          duration: 1000,
          useNativeDriver: true,
        }),
      ]),
      { iterations: 3 }
    ).start();

    return () => {
      cancelled = true;
    };
  }, []);

  const handleNavigateHome = () => {
    router.replace('/');
  };

  // The success screen sits above the (now emptied) Add expense screen, so the
  // system Back button goes Home rather than back to a blank form.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      handleNavigateHome();
      return true;
    });
    return () => sub.remove();
  }, []);

  const handleViewDetails = () => {
    // Without an id (not passed) there is nothing to open, so behave as Home.
    if (!transactionId) {
      handleNavigateHome();
      return;
    }
    // Home first so Back from the detail returns there, not to the flow.
    router.replace('/');
    router.push({ pathname: `/transaction/${transactionId}` });
  };

  // Start a fresh expense. The form was already emptied after posting
  // (resetAfterPost in split.tsx), so this opens like any new expense, with
  // the same circle or friend pre-selected.
  const handleAddAnother = () => {
    // The old Add expense screen is still underneath (stack is [amount, success])
    // and was opened without this context, so a replace would leave two amount
    // screens stacked. Go Home (closing the whole modal stack) and open a fresh one.
    router.replace('/');
    router.push({
      pathname: '/expense/amount',
      params: ctxGroupId
        ? { groupId: ctxGroupId, groupName }
        : ctxFriendId
          ? { friendId: ctxFriendId, friendName: ctxFriendName }
          : {},
    });
  };

  // Set when the expense saved but its repeat rule did not. A toast, not an
  // alert: an alert is a Modal and the screen was just navigated to.
  const repeatFailedRaw = Array.isArray(params.repeatFailed) ? params.repeatFailed[0] : params.repeatFailed;
  useEffect(() => {
    if (repeatFailedRaw === '1') {
      showToast("Saved, but it won't repeat. You can set it up again from Recurring.");
    }
  }, [repeatFailedRaw]);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const handleRemind = async () => {
    if (reminding || !remindId) return;
    setReminding(true);
    try {
      const { data: authData } = await getSessionUser();
      const senderName = authData?.user?.user_metadata?.full_name || 'Someone';
      const result = await sendDebtNudge(remindId, senderName);
      if (result.reason === 'unreachable' && mountedRef.current) setIsPlaceholder(true);
      showToast(describeNudgeResult(result, remindName || 'this friend'));
    } catch (err: any) {
      console.warn('Could not send reminder:', err?.message);
      showToast('Could not send a reminder right now.');
    } finally {
      if (mountedRef.current) setReminding(false);
    }
  };

  const handleInvite = async () => {
    if (inviting) return;
    setInviting(true);
    try {
      let connectLink: string | null = null;
      try {
        connectLink = (await getMyInvite()).link;
      } catch {
        /* still invite without the connect link */
      }
      // No amount: the share is not known on this screen, so none is quoted.
      await Share.share({ message: inviteForOwedMessage(remindName || null, null, connectLink) });
    } catch (err: any) {
      console.warn('Invite share failed:', err?.message);
    } finally {
      if (mountedRef.current) setInviting(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      {/* Absolute Confetti Overlay */}
      {confettiParticles.map((p) => {
        const yVal = p.anim.interpolate({
          inputRange: [0, 1],
          outputRange: [-20, SCREEN_HEIGHT + 20],
        });
        const xVal = p.anim.interpolate({
          inputRange: [0, 0.5, 1],
          outputRange: [p.left, p.left + (p.id % 2 === 0 ? 30 : -30), p.left],
        });
        const rotateVal = p.rotateAnim.interpolate({
          inputRange: [0, 1],
          outputRange: ['0deg', p.id % 2 === 0 ? '720deg' : '-540deg'],
        });
        const opacityVal = p.anim.interpolate({
          inputRange: [0, 0.8, 1],
          outputRange: [1, 0.8, 0],
        });

        return (
          <Animated.View
            key={p.id}
            style={[
              styles.confetti,
              {
                left: 0,
                transform: [
                  { translateX: xVal },
                  { translateY: yVal },
                  { rotate: rotateVal },
                ],
                opacity: opacityVal,
                backgroundColor: p.color,
                width: p.size,
                height: p.size,
                borderRadius: p.size / 2,
              },
            ]}
          />
        );
      })}

      {/* Main Celebration Content */}
      <View className="flex-1 flex-col items-center justify-center px-6">

        {/* Sprout cheers at the top, far from the buttons (same spot as settle-success). */}
        {showSprout ? (
          <View style={{ position: 'absolute', top: 8, alignSelf: 'center', width: 96, height: 96 }}>
            <Sprout
              stage={sprout.stage}
              mood={sprout.mood}
              blossoms={sprout.blossoms}
              growth={sprout.growth}
              tickKey={sprout.tickKey}
              size={96}
              wilt={sprout.wilt}
              era={sprout.era}
              bigMoment={sprout.bigMoment}
              onAnimationEnd={sprout.markSeen}
            />
            {talk.pop ? (
              <SproutPlusPop key={talk.pop.id} n={talk.pop.n} onDone={talk.clearPop} style={{ top: 0, right: -8 }} />
            ) : null}
          </View>
        ) : null}
        
        {/* Animated Checkmark Circle */}
        <View className="relative mb-6 items-center justify-center" style={{ width: 100, height: 100 }}>
          {/* Animated pulse ring */}
          <Animated.View
            style={[
              styles.pulseRing,
              {
                transform: [{ scale: pulseScale }],
                opacity: pulseOpacity,
              },
            ]}
          />
          {/* Central Check Circle */}
          <Animated.View
            style={[
              styles.checkCircle,
              {
                transform: [{ scale: checkScale }],
              },
            ]}
            className="w-20 h-20 bg-primary-container rounded-full items-center justify-center relative z-10 shadow-lg"
          >
            <MaterialIcons name="check" size={44} color="white" />
          </Animated.View>
        </View>

        {/* Title */}
        <Animated.View style={{ opacity: textOpacity }} className="items-center mb-8">
          <Text className="font-headline-lg text-3xl font-bold text-primary text-center">
            {titleText}
          </Text>
          {showSprout ? (
            <View style={{ alignItems: 'center', marginTop: 10 }} accessibilityLiveRegion="polite">
              <Text style={{ fontSize: 15, fontWeight: '600', color: '#166534', textAlign: 'center', minHeight: 20 }}>
                {talk.line ? talk.line.text : 'Sprout cheers you on!'}
              </Text>
              <Text style={{ fontSize: 12, color: '#404940', marginTop: 2, textAlign: 'center' }}>{sproutCaption}</Text>
            </View>
          ) : null}
        </Animated.View>

        {/* Liquid-Glass Summary Card */}
        <Animated.View
          style={{
            opacity: cardOpacity,
            transform: [{ translateY: cardTranslateY }],
            backgroundColor: 'rgba(255, 255, 255, 0.72)',
            borderWidth: 1,
            borderColor: 'rgba(255, 255, 255, 0.35)',
            shadowColor: '#1c1917',
            shadowOffset: { width: 0, height: 8 },
            shadowOpacity: 0.06,
            shadowRadius: 32,
          }}
          className="w-full max-w-xs rounded-3xl p-6 items-center"
        >
          {/* Amount */}
          {!!formattedAmount && (
            <Text className="font-display-lg text-4xl font-bold text-primary">{formattedAmount}</Text>
          )}
          {!!description && (
            <Text className="font-body text-base text-on-surface-variant text-center mt-1">
              {description}
            </Text>
          )}

          {/* Only shown when the split details were actually passed in */}
          {!!splitInfo && (
            <>
              {/* Divider */}
              <View className="w-full h-[1px] bg-outline-variant/40 my-5" />

              {/* Split / Settlement Info Row */}
              <View className="flex-row items-center justify-center space-x-2.5">
                {!!friendName && (
                  <View className="w-8 h-8 rounded-full bg-secondary-container items-center justify-center overflow-hidden border border-outline-variant/30">
                      <Text className="text-primary font-bold text-sm">
                        {friendName.split(' ').map(n => n.charAt(0)).join('').toUpperCase().slice(0,2)}
                      </Text>
                  </View>
                )}
                <Text className="font-body text-base text-on-surface font-medium">{splitInfo}</Text>
              </View>

              {!!detailText && (
                <Text className="text-xs font-semibold text-on-surface-variant mt-2 text-center">
                  {detailText}
                </Text>
              )}
            </>
          )}
        </Animated.View>
      </View>

      {/* Bottom Action CTAs. No auto-redirect: the screen stays until you choose. */}
      <Animated.View
        style={{ opacity: buttonsOpacity }}
        className="px-6 pb-10 space-y-3 w-full max-w-sm mx-auto"
      >
        {/* Follow-ups: only for a new expense */}
        {isNew ? (
          <View className="flex-row" style={{ gap: 12 }}>
            <AnimatedPressable
              scaleTo={0.9}
              onPress={handleAddAnother}
              accessibilityRole="button"
              accessibilityLabel="Add another expense"
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.72)',
                borderWidth: 1,
                borderColor: 'rgba(255, 255, 255, 0.35)',
              }}
              className="flex-1 h-12 rounded-2xl flex-row items-center justify-center shadow-sm"
            >
              <MaterialIcons name="add" size={20} color="#004c22" />
              <Text className="text-primary font-semibold text-sm" style={{ marginLeft: 6 }}>Add another</Text>
            </AnimatedPressable>
            {remindId ? (
              <AnimatedPressable
                scaleTo={0.9}
                onPress={isPlaceholder ? handleInvite : handleRemind}
                disabled={isPlaceholder ? inviting : reminding}
                accessibilityRole="button"
                accessibilityLabel={isPlaceholder ? `Invite ${remindFirst} to Kinlo` : `Remind ${remindFirst}`}
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.72)',
                  borderWidth: 1,
                  borderColor: 'rgba(255, 255, 255, 0.35)',
                }}
                className="flex-1 h-12 rounded-2xl flex-row items-center justify-center shadow-sm"
              >
                <MaterialIcons name={isPlaceholder ? 'person-add' : 'notifications-none'} size={20} color="#004c22" />
                <Text className="text-primary font-semibold text-sm" style={{ marginLeft: 6 }} numberOfLines={1}>
                  {isPlaceholder
                    ? `Invite ${remindFirst}`
                    : reminding ? 'Sending…' : `Remind ${remindFirst}`}
                </Text>
              </AnimatedPressable>
            ) : null}
          </View>
        ) : null}

        {/* View Details */}
        <AnimatedPressable
          scaleTo={0.9}
          onPress={handleViewDetails}
          style={{
            backgroundColor: 'rgba(255, 255, 255, 0.72)',
            borderWidth: 1,
            borderColor: 'rgba(255, 255, 255, 0.35)',
          }}
          className="w-full h-14 rounded-2xl flex-row items-center justify-center shadow-sm"
        >
          <MaterialIcons name="receipt-long" size={20} color="#004c22" />
          <Text className="text-primary font-semibold text-base" style={{ marginLeft: 8 }}>
            View Details
          </Text>
        </AnimatedPressable>

        {/* Back to Home */}
        <AnimatedPressable
          scaleTo={0.9}
          onPress={handleNavigateHome}
          className="w-full h-14 bg-primary rounded-2xl flex-row items-center justify-center shadow-md overflow-hidden"
        >
          {/* Subtle shimmer effect line */}
          <View style={styles.shimmerEffect} />

          <MaterialIcons name="home" size={20} color="white" />
          <Text className="text-white font-semibold text-base" style={{ marginLeft: 8 }}>
            Back to Home
          </Text>
        </AnimatedPressable>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  confetti: {
    position: 'absolute',
    top: 0,
    zIndex: 60,
  },
  pulseRing: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    borderWidth: 4,
    borderColor: '#caead6', // secondary-container (pastel green)
  },
  checkCircle: {
    // shadow elevation
    elevation: 3,
  },
  shimmerEffect: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    opacity: 0.15,
  },
});
