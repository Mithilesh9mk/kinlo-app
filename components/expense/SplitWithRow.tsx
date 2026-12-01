import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Avatar } from '../Avatar';
import { AnimatedPressable } from '../AnimatedPressable';
import { useExpense } from '../../context/ExpenseContext';
import type { RecentFriend } from '../../lib/expenseLastUsed';
import type { ExpenseParticipantsApi, RecentCircle } from '../../hooks/useExpenseParticipants';

const ITEM_W = 60;
const RING = 56; // 48px avatar + 2px ring + 2px offset, so the ring is never clipped
const AV = 48;

// Warm tint means "circle" and nothing else.
export const CIRCLE_BG = '#f3e6d6';
export const CIRCLE_FG = '#7a4a17';
export const MINT = '#e3f1e6';

const Check = () => (
  <View
    className="absolute bg-primary items-center justify-center border-2 border-white"
    style={{ bottom: 0, right: 0, width: 20, height: 20, borderRadius: 10 }}
  >
    <MaterialIcons name="check" size={11} color="white" />
  </View>
);

/** Avatar with a green ring (offset from the circle) when selected. */
function Ring({ active, children }: { active: boolean; children: React.ReactNode }) {
  return (
    <View style={{ width: RING, height: RING, alignItems: 'center', justifyContent: 'center' }}>
      <View
        style={{
          width: RING,
          height: RING,
          borderRadius: RING / 2,
          borderWidth: 2,
          borderColor: active ? '#004c22' : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {children}
      </View>
      {active && <Check />}
    </View>
  );
}

/**
 * "With" quick picks: recent friends and circles as avatars. Friends
 * multi-select; a circle is single-select and clears friends (and vice versa),
 * the same rule as the full picker. "More" opens that picker unchanged.
 * Renders the label row and the avatars only; the screen supplies the card.
 */
export function SplitWithRow({ api }: { api: ExpenseParticipantsApi }) {
  const router = useRouter();
  const { participants, groupId, setParticipants } = useExpense();

  // Currently selected people are always shown, even if not in the recent list.
  const selectedFriends: RecentFriend[] = groupId
    ? []
    : participants.filter(p => !p.isYou).map(p => ({ id: p.id, name: p.name, image: p.image, initials: p.initials }));
  const selectedIds = new Set(selectedFriends.map(f => f.id));

  const friends: RecentFriend[] = [
    ...selectedFriends,
    ...api.recentFriends.filter(f => !selectedIds.has(f.id)),
  ];

  const circles: RecentCircle[] = [...api.recentCircles];
  if (groupId && !circles.some(c => c.id === groupId)) {
    circles.unshift({ id: groupId, title: api.circleTitles[groupId] || 'Circle' });
  }

  const pickedCount = groupId ? 1 : selectedFriends.length;

  return (
    <View className="w-full">
      <View className="flex-row items-center justify-between" style={{ marginBottom: 8, minHeight: 20 }}>
        <Text className="text-xs font-semibold text-on-surface-variant">
          {pickedCount > 1 ? `With · ${pickedCount} picked` : 'With'}
        </Text>
        {pickedCount > 1 && !groupId && (
          <AnimatedPressable
            onPress={() => setParticipants([])}
            accessibilityRole="button"
            accessibilityLabel="Clear picked people"
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Text className="text-xs font-bold text-primary">Clear</Text>
          </AnimatedPressable>
        )}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingVertical: 2 }}
      >
        {friends.map(f => {
          const active = selectedIds.has(f.id);
          return (
            <AnimatedPressable
              key={f.id}
              onPress={() => api.toggleFriend(f)}
              accessibilityRole="checkbox"
              accessibilityLabel={f.name}
              accessibilityState={{ checked: active }}
              style={{ width: ITEM_W, alignItems: 'center' }}
            >
              <Ring active={active}>
                <View className="items-center justify-center overflow-hidden bg-primary-fixed/40" style={{ width: AV, height: AV, borderRadius: AV / 2, backgroundColor: '#e3f1e6' }}>
                  <Avatar uri={f.image} initials={f.initials || f.name.charAt(0)} textClassName="text-primary font-bold text-sm" />
                </View>
              </Ring>
              <Text className="text-xs text-on-surface-variant" numberOfLines={1} style={{ maxWidth: ITEM_W - 4, marginTop: 2 }}>
                {f.name.split(' ')[0]}
              </Text>
            </AnimatedPressable>
          );
        })}

        {circles.map(c => {
          const active = groupId === c.id;
          return (
            <AnimatedPressable
              key={c.id}
              onPress={() => api.selectCircle(c)}
              accessibilityRole="radio"
              accessibilityLabel={`${c.title} circle`}
              accessibilityState={{ selected: active, checked: active }}
              style={{ width: ITEM_W, alignItems: 'center' }}
            >
              <Ring active={active}>
                <View className="items-center justify-center" style={{ width: AV, height: AV, borderRadius: AV / 2, backgroundColor: CIRCLE_BG }}>
                  <MaterialIcons name="group" size={24} color={CIRCLE_FG} />
                </View>
              </Ring>
              <Text className="text-xs text-on-surface-variant" numberOfLines={1} style={{ maxWidth: ITEM_W - 4, marginTop: 2 }}>
                {c.title}
              </Text>
            </AnimatedPressable>
          );
        })}

        <AnimatedPressable
          onPress={() => router.push('/expense/picker')}
          accessibilityRole="button"
          accessibilityLabel="More friends and circles"
          style={{ width: ITEM_W, alignItems: 'center' }}
        >
          <View style={{ width: RING, height: RING, alignItems: 'center', justifyContent: 'center' }}>
            <View
              className="items-center justify-center"
              style={{ width: AV, height: AV, borderRadius: AV / 2, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#9aa19a' }}
            >
              <MaterialIcons name="search" size={22} color="#404940" />
            </View>
          </View>
          <Text className="text-xs text-on-surface-variant" style={{ marginTop: 2 }}>More</Text>
        </AnimatedPressable>
      </ScrollView>
    </View>
  );
}
