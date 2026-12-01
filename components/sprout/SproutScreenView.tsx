import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { StarterStep, StarterStepId } from '../../lib/sprout/habits';
import type { TodayCounts } from '../../lib/sprout/lines';
import { isQuietMood } from '../../lib/sprout/moodLabel';
import type { SproutMood } from '../../lib/sprout/model';
import { SproutStagePanel } from './SproutStagePanel';
import { SproutLevelBlock } from './SproutLevelBlock';
import { SproutCheerUp } from './SproutCheerUp';
import { SproutFirstSteps } from './SproutFirstSteps';
import { SproutStatTiles } from './SproutStatTiles';
import { SproutJourney } from './SproutJourney';
import { SproutDisclosure } from './SproutDisclosure';
import { HowSproutGrows } from './HowSproutGrows';
import { CHEVRON, INK, MUTED } from './sproutTheme';

export interface SproutScreenViewProps {
  /** The Sprout figure and its +N pop (built by the screen). */
  figure: React.ReactNode;
  /** Sprout's speech bubble, or null. */
  bubble: React.ReactNode | null;
  mood: SproutMood;
  hidden: boolean;
  loading: boolean;
  level: number;
  levelName: string;
  eraName: string | null;
  points: number;
  toNext: { remaining: number; nextName: string };
  fraction: number;
  streakDays: number;
  today: TodayCounts;
  starter: StarterStep[];
  onStep: (id: StarterStepId) => void;
  onCheerUp: () => void;
  onOpenSetting: () => void;
}

const sectionStyle = {
  fontSize: 12,
  fontWeight: '700' as const,
  letterSpacing: 1,
  textTransform: 'uppercase' as const,
  color: MUTED,
  marginTop: 24,
  marginBottom: 8,
};

/**
 * Presentational body of the Sprout screen (everything inside its ScrollView),
 * in reading order: stage, level, cheer-up (quiet moods only), first steps,
 * streak and today tiles, the journey, How Sprout grows, Show Sprout. Hidden or
 * loading shows only the stage and How Sprout grows. No data or routing here.
 */
export function SproutScreenView(props: SproutScreenViewProps) {
  const {
    figure, bubble, mood, hidden, loading, level, levelName, eraName, points, toNext, fraction,
    streakDays, today, starter, onStep, onCheerUp, onOpenSetting,
  } = props;
  const showBody = !hidden && !loading;

  return (
    <>
      <SproutStagePanel
        mood={mood}
        hidden={hidden}
        loading={loading}
        figure={figure}
        bubble={bubble}
        onOpenSetting={onOpenSetting}
      />

      {showBody ? (
        <>
          <SproutLevelBlock
            level={level}
            levelName={levelName}
            eraName={eraName}
            points={points}
            toNext={toNext}
            fraction={fraction}
          />
          {isQuietMood(mood) ? <SproutCheerUp onPress={onCheerUp} /> : null}
          <SproutFirstSteps steps={starter} onStep={onStep} />
          <SproutStatTiles streakDays={streakDays} today={today} />
          <Text style={sectionStyle}>The journey</Text>
          <SproutJourney level={level} points={points} />
        </>
      ) : null}

      <View className="liquid-glass rounded-2xl" style={[{ marginTop: 24 }]}>
        <SproutDisclosure title="How Sprout grows">
          <HowSproutGrows />
        </SproutDisclosure>
      </View>

      {showBody ? (
        <Pressable
          onPress={onOpenSetting}
          accessibilityRole="button"
          accessibilityLabel="Show Sprout setting. Opens Profile."
          className="liquid-glass rounded-2xl"
          style={[{ marginTop: 16, padding: 16, flexDirection: 'row', alignItems: 'center' }]}
        >
          <View style={[{ flex: 1 }]}>
            <Text style={[{ fontSize: 15, fontWeight: '600', color: INK }]}>Show Sprout</Text>
            <Text style={[{ fontSize: 12, color: MUTED, marginTop: 2 }]}>Turn Sprout on or off in Profile</Text>
          </View>
          <MaterialIcons name="chevron-right" size={22} color={CHEVRON} />
        </Pressable>
      ) : null}
    </>
  );
}

export default SproutScreenView;
