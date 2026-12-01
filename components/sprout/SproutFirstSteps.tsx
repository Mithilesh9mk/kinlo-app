import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { StarterStep, StarterStepId } from '../../lib/sprout/habits';
import { CHEVRON, HAIRLINE, INK, LEAF, MUTED } from './sproutTheme';

export interface SproutFirstStepsProps {
  steps: StarterStep[];
  /** Opens the screen for a step that is not done yet. */
  onStep: (id: StarterStepId) => void;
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
 * The starter checklist ("First steps"). Shows only while a step is left;
 * done steps are struck through and cannot be pressed.
 */
export function SproutFirstSteps({ steps, onStep }: SproutFirstStepsProps) {
  if (!steps.some((s) => !s.done)) return null;
  return (
    <>
      <Text style={sectionStyle}>First steps</Text>
      <View className="liquid-glass rounded-2xl" style={[{ paddingVertical: 6, paddingHorizontal: 16 }]}>
        {steps.map((s, i) => (
          <Pressable
            key={s.id}
            onPress={s.done ? undefined : () => onStep(s.id)}
            disabled={s.done}
            accessibilityRole="button"
            accessibilityState={{ disabled: s.done, checked: s.done }}
            accessibilityLabel={`${s.label}, ${s.done ? 'done' : `plus ${s.points} growth`}`}
            style={[
              {
                minHeight: 44,
                flexDirection: 'row',
                alignItems: 'center',
                paddingVertical: 10,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: HAIRLINE,
              },
            ]}
          >
            <MaterialIcons
              name={s.done ? 'check-circle' : 'radio-button-unchecked'}
              size={22}
              color={s.done ? LEAF : CHEVRON}
            />
            <Text
              style={[
                {
                  flex: 1,
                  marginLeft: 12,
                  fontSize: 15,
                  color: s.done ? MUTED : INK,
                  textDecorationLine: s.done ? 'line-through' : 'none',
                },
              ]}
            >
              {s.label}
            </Text>
            {s.done ? null : (
              <>
                <Text style={[{ fontSize: 12, fontWeight: '700', color: LEAF, marginRight: 4 }]}>+{s.points}</Text>
                <MaterialIcons name="chevron-right" size={20} color={CHEVRON} />
              </>
            )}
          </Pressable>
        ))}
      </View>
    </>
  );
}

export default SproutFirstSteps;
