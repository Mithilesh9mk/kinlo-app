import React from 'react';
import { View, Text, Modal, Pressable, GestureResponderEvent } from 'react-native';
import { Avatar } from '../Avatar';
import { AnimatedPressable } from '../AnimatedPressable';
import { useExpense, Participant } from '../../context/ExpenseContext';
import { isSamePerson } from '../../hooks/useSplitComputation';

/** "Who paid?" sheet. One tap on a name sets the payer and closes it. */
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
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            paddingTop: 10,
            paddingBottom: 28,
            paddingHorizontal: 20,
            maxHeight: '80%',
          }}
        >
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.15)', marginBottom: 14 }} />

          <Text className="font-headline-md font-bold text-on-surface" style={{ fontSize: 20 }}>Who paid?</Text>
          <Text className="text-sm text-on-surface-variant" style={{ marginTop: 2, marginBottom: 12 }}>
            Tap a name. This closes by itself.
          </Text>

          {payerOptions.map(p => {
            const active = isSamePerson(selectedPayer, p);
            return (
              <AnimatedPressable
                key={p.id}
                onPress={() => choosePayer(p)}
                accessibilityRole="radio"
                accessibilityLabel={p.isYou ? 'You' : p.name}
                accessibilityState={{ selected: active, checked: active }}
                className="flex-row items-center"
                style={{ minHeight: 56, paddingVertical: 6 }}
              >
                <View className="rounded-full items-center justify-center overflow-hidden" style={{ width: 40, height: 40, backgroundColor: '#e3f1e6' }}>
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
                <View
                  style={{
                    width: 22, height: 22, borderRadius: 11, borderWidth: 2,
                    borderColor: active ? '#004c22' : '#bfc9bd',
                    alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {active && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#004c22' }} />}
                </View>
              </AnimatedPressable>
            );
          })}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
