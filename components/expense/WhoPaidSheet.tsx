import React from 'react';
import { View, Text, Modal, Pressable, GestureResponderEvent } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Avatar } from '../Avatar';
import { AnimatedPressable } from '../AnimatedPressable';
import { AnimatedListItem } from '../AnimatedListItem';
import { useExpense, Participant } from '../../context/ExpenseContext';
import { isSamePerson } from '../../hooks/useSplitComputation';

/** "Who paid the bill?" pop-up. One tap on a name sets the payer and closes it. */
export function WhoPaidSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { payer: selectedPayer, setPayer, participants } = useExpense();

  const payerOptions = participants.length > 0
    ? participants
    : [{ id: 'you', name: 'You', isYou: true, included: true } as Participant];

  const choosePayer = (p: Participant) => {
    setPayer({
      id: p.id,
      name: p.name,
      image: p.image,
      initials: p.initials,
      isYou: p.isYou,
    });
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        style={{ flex: 1, backgroundColor: 'rgba(28,28,25,0.45)', justifyContent: 'flex-end' }}
        onPress={onClose}
      >
        <Pressable
          onPress={(e: GestureResponderEvent) => e.stopPropagation()}
          style={{
            backgroundColor: '#fcf9f4',
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingTop: 10,
            paddingBottom: 32,
            paddingHorizontal: 20,
          }}
        >
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.15)', marginBottom: 16 }} />

          <Text className="font-headline-md text-lg font-bold text-on-surface mb-1">Who paid the bill?</Text>
          <Text className="text-sm text-on-surface-variant mb-4">
            Whoever paid is owed by everyone else in the split.
          </Text>

          {payerOptions.map((p, index) => {
            const active = isSamePerson(selectedPayer, p);
            return (
              <AnimatedListItem key={p.id} index={index}>
                <AnimatedPressable
                  onPress={() => choosePayer(p)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active, checked: active }}
                  className="flex-row items-center py-3 px-3 rounded-2xl mb-1"
                  style={{
                    backgroundColor: active ? '#caead6' : 'transparent',
                    borderWidth: 1,
                    borderColor: active ? '#004c22' : 'transparent',
                  }}
                >
                  <View className="w-10 h-10 rounded-full items-center justify-center overflow-hidden bg-secondary-container">
                    <Avatar
                      uri={p.image}
                      initials={p.initials || p.name?.charAt(0) || '?'}
                      textClassName="text-primary font-bold text-sm"
                    />
                  </View>
                  <Text
                    className="font-semibold text-on-surface text-base"
                    style={{ marginLeft: 14, flex: 1 }}
                    numberOfLines={1}
                  >
                    {p.isYou ? 'You' : p.name}
                  </Text>
                  {active && <MaterialIcons name="check-circle" size={22} color="#004c22" />}
                </AnimatedPressable>
              </AnimatedListItem>
            );
          })}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
