import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { isQuietMood, moodLabel } from '../../lib/sprout/moodLabel';
import type { SproutMood } from '../../lib/sprout/model';
import { CARD, INK, LEAF, MUTED, PRIMARY, QUIET_DOT, RADIUS, STAGE_GOOD, STAGE_QUIET } from './sproutTheme';

export interface SproutStagePanelProps {
  mood: SproutMood;
  /** Show Sprout is off: the panel shows the resting note instead of Sprout. */
  hidden: boolean;
  /** Data still loading: the same panel with nothing inside, so no layout jump. */
  loading: boolean;
  /** The Sprout figure and its +N pop (built by the screen). */
  figure: React.ReactNode;
  /** Sprout's speech bubble, or null for the "Tap Sprout to say hi" hint. */
  bubble: React.ReactNode | null;
  onOpenSetting: () => void;
}

const PANEL_MIN_HEIGHT = 300;

/**
 * The tinted stage Sprout stands on. The tint carries the mood (pale leaf for
 * good moods, calm grey for quiet ones), then a mood chip names it in words.
 * Hidden and loading states keep the same panel so the page does not jump.
 */
export function SproutStagePanel({ mood, hidden, loading, figure, bubble, onOpenSetting }: SproutStagePanelProps) {
  const quiet = isQuietMood(mood);
  const base = {
    marginTop: 4,
    minHeight: PANEL_MIN_HEIGHT,
    borderRadius: RADIUS.stage,
    paddingTop: 16,
    paddingBottom: 20,
    paddingHorizontal: 16,
  };

  if (hidden) {
    return (
      <View style={[base, { backgroundColor: STAGE_QUIET, alignItems: 'center', justifyContent: 'center' }]}>
        <Text accessibilityRole="header" style={[{ fontSize: 17, fontWeight: '700', color: INK, textAlign: 'center' }]}>
          Sprout is resting
        </Text>
        <Text style={[{ fontSize: 13, color: MUTED, textAlign: 'center', marginTop: 6, lineHeight: 19 }]}>
          Show Sprout is off, so Sprout stays tucked away. Bring it back any time.
        </Text>
        <Pressable
          onPress={onOpenSetting}
          accessibilityRole="button"
          accessibilityLabel="Open Show Sprout"
          style={[
            {
              marginTop: 16,
              minHeight: 44,
              paddingHorizontal: 20,
              borderRadius: RADIUS.pill,
              borderWidth: 1,
              borderColor: PRIMARY,
              alignItems: 'center',
              justifyContent: 'center',
            },
          ]}
        >
          <Text style={[{ fontSize: 14, fontWeight: '700', color: PRIMARY }]}>Open Show Sprout</Text>
        </Pressable>
      </View>
    );
  }

  if (loading) {
    return <View style={[base, { backgroundColor: quiet ? STAGE_QUIET : STAGE_GOOD }]} />;
  }

  const label = moodLabel(mood);
  return (
    <View style={[base, { backgroundColor: quiet ? STAGE_QUIET : STAGE_GOOD, alignItems: 'center' }]}>
      <View
        style={[
          {
            alignSelf: 'stretch',
            minHeight: 64,
            justifyContent: 'flex-end',
            alignItems: 'center',
            paddingHorizontal: 12,
            paddingBottom: 10,
          },
        ]}
      >
        {bubble ?? <Text style={[{ fontSize: 13, color: MUTED }]}>Tap Sprout to say hi</Text>}
      </View>
      {figure}
      <View
        accessible
        accessibilityLabel={`Sprout feels: ${label}`}
        style={[
          {
            marginTop: 8,
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: CARD,
            borderRadius: RADIUS.pill,
            paddingHorizontal: 12,
            paddingVertical: 6,
          },
        ]}
      >
        <View style={[{ width: 8, height: 8, borderRadius: 4, marginRight: 6, backgroundColor: quiet ? QUIET_DOT : LEAF }]} />
        <Text style={[{ fontSize: 12, fontWeight: '700', color: INK }]}>{label}</Text>
      </View>
    </View>
  );
}

export default SproutStagePanel;
