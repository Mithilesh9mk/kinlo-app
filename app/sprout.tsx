import React, { useCallback, useEffect } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Sprout } from '../components/sprout/Sprout';
import { SproutBubble } from '../components/sprout/SproutBubble';
import { SproutPlusPop } from '../components/sprout/SproutPlusPop';
import { SproutScreenView } from '../components/sprout/SproutScreenView';
import { useSprout } from '../lib/sprout/useSprout';
import { useSproutTalk } from '../lib/sprout/useSproutTalk';
import { todayCountsFrom } from '../lib/sprout/lines';
import { milestoneLine } from '../lib/sprout/habits';
import { LOG_EXPENSE_ROUTE, STEP_ROUTES } from '../lib/sprout/stepRoutes';

/**
 * Sprout screen: a header, then the stage (Sprout, its bubble and mood chip),
 * level, cheer-up for quiet moods, first steps, streak and today tiles, the
 * journey, how Sprout grows and the Show Sprout setting. The body lives in
 * SproutScreenView; this screen owns the data hooks and routing.
 */
export default function SproutScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    stage, level, levelName, mood, points, blossoms, growth, fraction, toNext, tickKey,
    hidden, markSeen, refresh, loading, userId, counts, wilt, streakDays, justRevived, era, eraName, bigMoment,
    milestone, starter,
  } = useSprout();

  const next = { remaining: toNext.remaining, nextName: toNext.nextName };
  const talk = useSproutTalk({ userId, points, level, toNext: next, counts, hidden, loading, mood, justRevived });

  const { sayText } = talk;
  useEffect(() => {
    if (milestone != null) sayText(milestoneLine(milestone), 8000);
  }, [milestone, sayText]);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const animating = mood === 'celebrate' || mood === 'growing';
  const today = todayCountsFrom(counts, new Date());

  // Both Show Sprout rows land on the Sprout setting in Profile (same `t` trick as Home).
  const openSproutSetting = () =>
    router.navigate({ pathname: '/(tabs)/profile', params: { focus: 'sprout', t: String(Date.now()) } });

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const bubble = talk.line ? (
    <View style={[{ maxWidth: 300, alignSelf: 'center' }]}>
      <SproutBubble key={talk.line.id} text={talk.line.text} onDismiss={talk.dismiss} tail="bottom" />
    </View>
  ) : null;

  const figure = (
    <View style={[{ width: 200, height: 200 }]}>
      <Sprout
        stage={stage}
        mood={mood}
        blossoms={blossoms}
        growth={growth}
        tickKey={tickKey}
        size={200}
        onTap={talk.onTap}
        accessibilityHint="Tap to play with Sprout"
        onAnimationEnd={animating ? markSeen : undefined}
        wilt={wilt}
        era={era}
        bigMoment={bigMoment}
      />
      {talk.pop ? (
        <SproutPlusPop key={talk.pop.id} n={talk.pop.n} onDone={talk.clearPop} style={{ top: 8, right: 0 }} />
      ) : null}
    </View>
  );

  return (
    <View className="flex-1 bg-surface">
      <View
        style={[{ paddingTop: Math.max(insets.top, 16), paddingHorizontal: 16, paddingBottom: 8, flexDirection: 'row', alignItems: 'center' }]}
      >
        <Pressable
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={[{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' }]}
        >
          <MaterialIcons name="arrow-back" size={24} color="#004c22" />
        </Pressable>
        <Text style={[{ fontSize: 20, fontWeight: '700', color: '#004c22', marginLeft: 8 }]} accessibilityRole="header">
          Sprout
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 16) + 32 }}
        showsVerticalScrollIndicator={false}
      >
        <SproutScreenView
          figure={figure}
          bubble={bubble}
          mood={mood}
          hidden={hidden}
          loading={loading}
          level={level}
          levelName={levelName}
          eraName={eraName}
          points={points}
          toNext={next}
          fraction={fraction}
          streakDays={streakDays}
          today={today}
          starter={starter}
          onStep={(id) => router.push(STEP_ROUTES[id])}
          onCheerUp={() => router.push(LOG_EXPENSE_ROUTE)}
          onOpenSetting={openSproutSetting}
        />
      </ScrollView>
    </View>
  );
}
