import React from 'react';
import { View, Text, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Avatar } from '../Avatar';
import { AnimatedPressable } from '../AnimatedPressable';
import { useExpense } from '../../context/ExpenseContext';
import type { RecentFriend } from '../../lib/expenseLastUsed';
import type { ExpenseParticipantsApi, RecentCircle } from '../../hooks/useExpenseParticipants';

const ITEM_W = 68;

const Check = () => (
  <View
    className="absolute bg-primary items-center justify-center border-2 border-white"
    style={{ bottom: -2, right: -2, width: 20, height: 20, borderRadius: 10 }}
  >
    <MaterialIcons name="check" size={12} color="white" />
  </View>
);

/**
 * "Split with" quick picks: recent friends and circles as avatars. Friends
 * multi-select; a circle is single-select and clears friends (and vice versa),
 * the same rule as the full picker. "More" opens that picker unchanged.
 * Hidden by the screen when launched from a friend/circle or when editing.
 */
export function SplitWithRow({ api }: { api: ExpenseParticipantsApi }) {
  const router = useRouter();
  const { participants, groupId } = useExpense();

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

  return (
    <View className="w-full mt-4">
      <Text className="text-xs uppercase tracking-wider font-semibold text-on-surface-variant mb-2">Split with</Text>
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
              style={{ width: ITEM_W, alignItems: 'center', marginRight: 6 }}
            >
              <View>
                <View
                  className="items-center justify-center overflow-hidden bg-secondary-container"
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 26,
                    borderWidth: 2,
                    borderColor: active ? '#004c22' : 'transparent',
                  }}
                >
                  <Avatar uri={f.image} initials={f.initials || f.name.charAt(0)} textClassName="text-primary font-bold text-sm" />
                </View>
                {active && <Check />}
              </View>
              <Text className="text-xs text-on-surface-variant mt-1" numberOfLines={1} style={{ maxWidth: ITEM_W - 4 }}>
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
              style={{ width: ITEM_W, alignItems: 'center', marginRight: 6 }}
            >
              <View>
                <View
                  className="items-center justify-center"
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 16,
                    backgroundColor: '#f1e0cf',
                    borderWidth: 2,
                    borderColor: active ? '#004c22' : 'transparent',
                  }}
                >
                  <MaterialIcons name="group" size={26} color="#8a4b17" />
                </View>
                {active && <Check />}
              </View>
              <Text className="text-xs text-on-surface-variant mt-1" numberOfLines={1} style={{ maxWidth: ITEM_W - 4 }}>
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
          <View
            className="items-center justify-center"
            style={{ width: 52, height: 52, borderRadius: 26, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#707a6f' }}
          >
            <MaterialIcons name="search" size={24} color="#404940" />
          </View>
          <Text className="text-xs text-on-surface-variant mt-1">More</Text>
        </AnimatedPressable>
      </ScrollView>
    </View>
  );
}
