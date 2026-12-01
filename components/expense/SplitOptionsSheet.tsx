import React, { useState } from 'react';
import { View, Text, Modal, Pressable, ScrollView, TextInput, KeyboardAvoidingView, Platform, GestureResponderEvent } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Avatar } from '../Avatar';
import { AnimatedPressable } from '../AnimatedPressable';
import { useExpense, SplitMode } from '../../context/ExpenseContext';
import { useSplitComputation, isSamePerson } from '../../hooks/useSplitComputation';
import { REPEAT_SHORT, type RepeatFrequency } from '../../lib/recurringExpenses';
import { formatINR } from '../../lib/format';

const METHODS: { id: SplitMode; label: string }[] = [
  { id: 'equal', label: 'Equally' },
  { id: 'shares', label: 'Shares' },
  { id: 'percent', label: 'Percent' },
  { id: 'exact', label: 'Exact ₹' },
];

/** "How to split" bottom sheet: today's split.tsx body, minus posting. Done closes it. */
export function SplitOptionsSheet({
  visible,
  onClose,
  repeat,
  setRepeat,
}: {
  visible: boolean;
  onClose: () => void;
  repeat: RepeatFrequency | null;
  setRepeat: (r: RepeatFrequency | null) => void;
}) {
  const { participants, setParticipants, splitMode, setSplitMode, payer, payers, editTransactionId } = useExpense();
  const { totalAmount, shares, validation, isValidSplit } = useSplitComputation();
  const [rawInputs, setRawInputs] = useState<Record<string, string>>({});

  /**
   * Include or exclude someone from the split, the payer included: covering a
   * bill you had no part of is a normal thing to record. Shares are computed
   * over the included participants only.
   */
  const toggleParticipant = (id: string) => {
    setParticipants(participants.map(p =>
      p.id === id ? { ...p, included: !p.included } : p
    ));
  };

  const handleInputChange = (
    id: string,
    field: 'percentageShare' | 'exactAmount' | 'shareUnits',
    value: string,
  ) => {
    // Share counts are whole units, half a share is not a thing anyone means.
    const numValue = field === 'shareUnits'
      ? Math.max(0, Math.floor(parseFloat(value) || 0))
      : Math.max(0, parseFloat(value) || 0);
    setParticipants(participants.map(p =>
      p.id === id ? { ...p, [field]: numValue } : p
    ));
    if (field !== 'shareUnits') {
      setRawInputs(prev => ({ ...prev, [`${id}:${field}`]: value }));
    }
  };

  // The numeric field can't hold half-typed text: "0." parses to 0 and rendering
  // that back ate the dot. The raw text is kept only for display; calculations
  // still read the parsed number. If the number changed some other way the raw
  // text no longer parses to it and is ignored.
  const inputDisplay = (p: { id: string; percentageShare?: number; exactAmount?: number }, field: 'percentageShare' | 'exactAmount') => {
    const num = p[field];
    const raw = rawInputs[`${p.id}:${field}`];
    if (raw !== undefined && /^\d*\.?\d*$/.test(raw) && (parseFloat(raw) || 0) === (num || 0)) return raw;
    return num?.toString() || '';
  };

  const infoText =
    splitMode === 'equal' ? 'Everyone pays the same amount. Any odd paise are spread one at a time.'
    : splitMode === 'shares' ? 'Give people a share each, or more if they should pay more. Only the ratio matters.'
    : splitMode === 'percent' ? 'Allocate by proportion. The percentages must total exactly 100%.'
    : "Type each person's exact amount. The amounts must add up to the total.";

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(28,28,25,0.45)', justifyContent: 'flex-end' }} onPress={onClose}>
          <Pressable
            onPress={(e: GestureResponderEvent) => e.stopPropagation()}
            style={{
              backgroundColor: '#fcf9f4',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              paddingTop: 10,
              paddingHorizontal: 20,
              paddingBottom: 24,
              maxHeight: '88%',
            }}
          >
            <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.15)', marginBottom: 12 }} />

            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-headline-md text-lg font-bold text-on-surface">How to split {formatINR(totalAmount)}</Text>
              <AnimatedPressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Close"
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                className="w-9 h-9 items-center justify-center rounded-full"
              >
                <MaterialIcons name="close" size={22} color="#1c1c19" />
              </AnimatedPressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {/* Method tabs */}
              <View className="flex-row rounded-2xl" style={{ padding: 4, backgroundColor: 'rgba(0,0,0,0.04)' }}>
                {METHODS.map(tab => {
                  const isActive = splitMode === tab.id;
                  return (
                    <AnimatedPressable
                      key={tab.id}
                      onPress={() => setSplitMode(tab.id)}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: isActive }}
                      style={{
                        flex: 1,
                        paddingVertical: 11,
                        borderRadius: 14,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: isActive ? '#004c22' : 'transparent',
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: isActive ? '700' : '500', color: isActive ? '#ffffff' : '#404940' }}>
                        {tab.label}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>

              {/* Participants */}
              <View style={{ marginTop: 14 }}>
                {participants.map(p => {
                  const isActualPayer = isSamePerson(p, payer);
                  const shareVal = shares[p.id] || 0;
                  return (
                    <View key={p.id} className="flex-row items-center justify-between" style={{ paddingVertical: 8, opacity: p.included ? 1 : 0.45 }}>
                      <View className="flex-row items-center flex-1" style={{ marginRight: 8 }}>
                        <AnimatedPressable
                          onPress={() => toggleParticipant(p.id)}
                          accessibilityRole="checkbox"
                          accessibilityLabel={`Include ${p.name}`}
                          accessibilityState={{ checked: p.included }}
                          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        >
                          <MaterialIcons
                            name={p.included ? 'check-box' : 'check-box-outline-blank'}
                            size={26}
                            color={p.included ? '#004c22' : '#707a6f'}
                          />
                        </AnimatedPressable>
                        <View className="rounded-full overflow-hidden bg-secondary-container" style={{ width: 40, height: 40, marginLeft: 12 }}>
                          <Avatar uri={p.image} initials={p.initials || p.name.charAt(0)} size={40} textClassName="text-primary font-bold" />
                        </View>
                        <View style={{ marginLeft: 12, flex: 1 }}>
                          <Text className="text-base font-semibold text-on-surface" numberOfLines={1}>{p.isYou ? 'You' : p.name}</Text>
                          {isActualPayer && <Text className="text-[10px] text-primary font-bold uppercase tracking-wider">Paid the bill</Text>}
                        </View>
                      </View>

                      <View className="items-end justify-center" style={{ minWidth: 96 }}>
                        {splitMode === 'equal' && (
                          <Text className="text-base font-bold text-on-surface">{p.included ? formatINR(shareVal) : formatINR(0)}</Text>
                        )}

                        {splitMode === 'percent' && p.included && (
                          <View className="flex-row items-center rounded-xl px-3" style={{ backgroundColor: '#ffffff', borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' }}>
                            <TextInput
                              value={inputDisplay(p, 'percentageShare')}
                              onChangeText={(val) => handleInputChange(p.id, 'percentageShare', val)}
                              placeholder="0"
                              keyboardType="numeric"
                              className="font-bold text-base text-primary text-right"
                              style={{ minWidth: 40, paddingVertical: 8 }}
                            />
                            <Text className="font-bold text-base text-primary">%</Text>
                          </View>
                        )}

                        {splitMode === 'shares' && p.included && (
                          <View className="items-end">
                            <View className="flex-row items-center rounded-xl px-3" style={{ backgroundColor: '#ffffff', borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' }}>
                              <TextInput
                                value={(p.shareUnits ?? 1).toString()}
                                onChangeText={(val) => handleInputChange(p.id, 'shareUnits', val)}
                                placeholder="1"
                                keyboardType="numeric"
                                className="font-bold text-base text-primary text-right"
                                style={{ minWidth: 32, paddingVertical: 8 }}
                              />
                              <Text className="text-xs text-on-surface-variant" style={{ marginLeft: 4 }}>
                                {(p.shareUnits ?? 1) === 1 ? 'share' : 'shares'}
                              </Text>
                            </View>
                            <Text className="text-xs text-on-surface-variant mt-1">{formatINR(shareVal)}</Text>
                          </View>
                        )}

                        {splitMode === 'exact' && p.included && (
                          <View className="flex-row items-center rounded-xl px-3" style={{ backgroundColor: '#ffffff', borderWidth: 1, borderColor: 'rgba(0,0,0,0.08)' }}>
                            <Text className="font-bold text-base text-primary">₹</Text>
                            <TextInput
                              value={inputDisplay(p, 'exactAmount')}
                              onChangeText={(val) => handleInputChange(p.id, 'exactAmount', val)}
                              placeholder="0.00"
                              keyboardType="numeric"
                              className="font-bold text-base text-primary text-right"
                              style={{ minWidth: 60, paddingVertical: 8 }}
                            />
                          </View>
                        )}

                        {!p.included && splitMode !== 'equal' && (
                          <Text className="text-base font-bold text-on-surface-variant">{formatINR(0)}</Text>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>

              {/* Adds-up status. When it does not reconcile, say by how much. */}
              <View
                className="flex-row items-center rounded-xl px-3 py-3 mt-2"
                style={{ backgroundColor: isValidSplit ? 'rgba(202,234,214,0.5)' : 'rgba(255,218,214,0.45)' }}
                accessibilityLiveRegion="polite"
              >
                <MaterialIcons name={isValidSplit ? 'check-circle' : 'error-outline'} size={18} color={isValidSplit ? '#004c22' : '#ba1a1a'} />
                <Text className={`flex-1 text-sm font-semibold ${isValidSplit ? 'text-primary' : 'text-error'}`} style={{ marginLeft: 8 }}>
                  {isValidSplit ? `Adds up to ${formatINR(totalAmount)}` : (validation.problem ?? 'This split cannot be saved yet.')}
                </Text>
              </View>
              <Text className="text-xs text-on-surface-variant mt-2 leading-relaxed">{infoText}</Text>

              {/* Repeat: only for a new, single-payer expense. */}
              {!editTransactionId && payers.length <= 1 && (
                <View className="rounded-2xl mt-4 p-4" style={{ backgroundColor: 'rgba(255,255,255,0.72)', borderWidth: 1, borderColor: 'rgba(0,0,0,0.06)' }}>
                  <View className="flex-row items-center mb-1" style={{ gap: 8 }}>
                    <MaterialIcons name="autorenew" size={18} color="#004c22" />
                    <Text className="font-bold text-sm text-on-surface">Repeat this expense</Text>
                  </View>
                  <Text className="text-xs text-on-surface-variant mb-3 leading-relaxed">
                    {repeat
                      ? 'The same split is added again each time, when you open Kinlo on or after the due date. Manage it in Profile → Repeating expenses.'
                      : 'For rent, Wi-Fi or a subscription you split every time.'}
                  </Text>
                  <View className="flex-row" style={{ gap: 8 }}>
                    {([null, 'weekly', 'monthly', 'yearly'] as (RepeatFrequency | null)[]).map(opt => {
                      const active = repeat === opt;
                      return (
                        <AnimatedPressable
                          key={opt ?? 'never'}
                          onPress={() => setRepeat(opt)}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active, checked: active }}
                          className={`px-3 py-2 rounded-full border ${active ? 'bg-primary border-primary' : 'bg-white border-outline-variant/40'}`}
                        >
                          <Text className={`text-xs font-semibold ${active ? 'text-white' : 'text-on-surface-variant'}`}>
                            {opt ? REPEAT_SHORT[opt] : 'Never'}
                          </Text>
                        </AnimatedPressable>
                      );
                    })}
                  </View>
                </View>
              )}
            </ScrollView>

            <AnimatedPressable
              scaleTo={0.96}
              onPress={onClose}
              className="w-full h-14 rounded-2xl items-center justify-center bg-primary mt-4"
            >
              <Text className="text-white font-bold text-base">Done</Text>
            </AnimatedPressable>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
