import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { CHEER_UP_BODY, CHEER_UP_BUTTON, CHEER_UP_TITLE } from '../../lib/sprout/moodLabel';
import { CARD, INK, LEAF, MUTED, PRIMARY, RADIUS } from './sproutTheme';

export interface SproutCheerUpProps {
  /** Opens the expense flow. */
  onPress: () => void;
}

/**
 * Shown only for quiet moods. Says how a quiet Sprout perks up (an expense),
 * with one button. Never guilt: the copy lives in lib/sprout/moodLabel.ts.
 */
export function SproutCheerUp({ onPress }: SproutCheerUpProps) {
  return (
    <View
      style={[
        {
          marginTop: 24,
          backgroundColor: CARD,
          borderRadius: RADIUS.card,
          borderLeftWidth: 3,
          borderLeftColor: LEAF,
          padding: 16,
        },
      ]}
    >
      <Text style={[{ fontSize: 15, fontWeight: '700', color: INK }]}>{CHEER_UP_TITLE}</Text>
      <Text style={[{ fontSize: 13, color: MUTED, marginTop: 4, lineHeight: 19 }]}>{CHEER_UP_BODY}</Text>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={CHEER_UP_BUTTON}
        style={[
          {
            alignSelf: 'flex-start',
            marginTop: 12,
            minHeight: 44,
            paddingHorizontal: 20,
            borderRadius: RADIUS.pill,
            backgroundColor: PRIMARY,
            alignItems: 'center',
            justifyContent: 'center',
          },
        ]}
      >
        <Text style={[{ fontSize: 14, fontWeight: '700', color: CARD }]}>{CHEER_UP_BUTTON}</Text>
      </Pressable>
    </View>
  );
}

export default SproutCheerUp;
