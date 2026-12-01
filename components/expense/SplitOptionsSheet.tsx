import React, { useState } from 'react';
import { View, Text, Modal, Pressable, ScrollView, TextInput, Switch, KeyboardAvoidingView, Platform, GestureResponderEvent } from 'react-native';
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
  { id: 'percent', label: '%' },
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

  const inputBox = { backgroundColor: '#ffffff', borderWidth: 1, borderColor: 'rgba(28,28,25,0.1)', borderRadius: 12, height: 40, width: 112, paddingHorizontal: 12 } as const;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(28,28,25,0.45)', justifyContent: 'flex-end' }} onPress={onClose}>
          <Pressable
            onPress={(e: GestureResponderEvent) => e.stopPropagation()}
            style={{
              backgroundColor: '#fcf9f4',
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              paddingTop: 10,
              paddingHorizontal: 20,
              paddingBottom: 24,
              maxHeight: '88%',
            }}
          >
            <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.15)', marginBottom: 14 }} />

            <Text className="font-headline-md font-bold text-on-surface" style={{ fontSize: 20 }}>Split {formatINR(totalAmount)}</Text>
            <Text className="text-sm text-on-surface-variant" style={{ marginTop: 2, marginBottom: 12 }}>Turn people off to leave them out.</Text>

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {/* Method tabs */}
              <View className="flex-row" style={{ padding: 4, borderRadius: 14, backgroundColor: '#eeebe5' }}>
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
                        minHeight: 40,
                        borderRadius: 10,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: isActive ? '#ffffff' : 'transparent',
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: isActive ? '700' : '600', color: isActive ? '#004c22' : '#5c645c' }}>
                        {tab.label}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>

              {/* Participants */}
              <View style={{ marginTop: 10 }}>
                {participants.map(p => {
                  const isActualPayer = isSamePerson(p, payer);
                  const shareVal = shares[p.id] || 0;
                  const bad = !isValidSplit && p.included && splitMode !== 'equal' && splitMode !== 'shares';
                  const fieldBox = { ...inputBox, ...(bad ? { borderColor: '#a3261b' } : null) };
                  const fieldText = { color: bad ? '#a3261b' : '#1c1c19' };
                  return (
                    <View key={p.id} className="flex-row items-center" style={{ minHeight: 56, paddingVertical: 4 }}>
                      <View className="flex-row items-center flex-1" style={{ marginRight: 8, minWidth: 0, opacity: p.included ? 1 : 0.5 }}>
                        <View className="rounded-full overflow-hidden items-center justify-center" style={{ width: 40, height: 40, backgroundColor: '#e3f1e6' }}>
                          <Avatar uri={p.image} initials={p.initials || p.name.charAt(0)} size={40} textClassName="text-primary font-bold" />
                        </View>
                        <View style={{ marginLeft: 12, flex: 1 }}>
                          <Text className="text-base font-semibold text-on-surface" numberOfLines={1}>{p.isYou ? 'You' : p.name}</Text>
                          {isActualPayer && <Text className="text-xs text-on-surface-variant">Paid the bill</Text>}
                        </View>
                      </View>

                      <View className="items-end justify-center" style={{ marginRight: 10 }}>
                        {splitMode === 'equal' && (
                          <Text className="text-base font-bold text-on-surface" style={{ opacity: p.included ? 1 : 0.5 }}>{p.included ? formatINR(shareVal) : formatINR(0)}</Text>
                        )}

                        {splitMode === 'percent' && (
                          <View className="flex-row items-center justify-end" style={{ ...fieldBox, opacity: p.included ? 1 : 0.5 }}>
                            <TextInput
                              value={p.included ? inputDisplay(p, 'percentageShare') : '0'}
                              editable={p.included}
                              onChangeText={(val) => handleInputChange(p.id, 'percentageShare', val)}
                              placeholder="0"
                              accessibilityLabel={`${p.isYou ? 'You' : p.name} percent`}
                              keyboardType="numeric"
                              className="font-bold text-base text-right"
                              style={{ flex: 1, minWidth: 0, paddingVertical: 0, ...fieldText }}
                            />
                            <Text className="font-bold text-base" style={fieldText}>%</Text>
                          </View>
                        )}

                        {splitMode === 'shares' && (
                          <View className="items-end">
                            <View className="flex-row items-center justify-end" style={{ ...fieldBox, opacity: p.included ? 1 : 0.5 }}>
                              <TextInput
                                value={p.included ? (p.shareUnits ?? 1).toString() : '0'}
                                editable={p.included}
                                onChangeText={(val) => handleInputChange(p.id, 'shareUnits', val)}
                                placeholder="1"
                                accessibilityLabel={`${p.isYou ? 'You' : p.name} shares`}
                                keyboardType="numeric"
                                className="font-bold text-base text-right"
                                style={{ flex: 1, minWidth: 0, paddingVertical: 0, ...fieldText }}
                              />
                              <Text className="text-xs text-on-surface-variant" style={{ marginLeft: 4 }}>
                                {(p.shareUnits ?? 1) === 1 ? 'share' : 'shares'}
                              </Text>
                            </View>
                            {p.included && <Text className="text-xs text-on-surface-variant" style={{ marginTop: 2 }}>{formatINR(shareVal)}</Text>}
                          </View>
                        )}

                        {splitMode === 'exact' && (
                          <View className="flex-row items-center justify-end" style={{ ...fieldBox, opacity: p.included ? 1 : 0.5 }}>
                            <Text className="font-bold text-base" style={fieldText}>₹</Text>
                            <TextInput
                              value={p.included ? inputDisplay(p, 'exactAmount') : '0'}
                              editable={p.included}
                              onChangeText={(val) => handleInputChange(p.id, 'exactAmount', val)}
                              placeholder="0.00"
                              accessibilityLabel={`${p.isYou ? 'You' : p.name} amount`}
                              keyboardType="numeric"
                              className="font-bold text-base text-right"
                              style={{ flex: 1, minWidth: 0, paddingVertical: 0, ...fieldText }}
                            />
                          </View>
                        )}
                      </View>

                      <Switch
                        value={p.included}
                        onValueChange={() => toggleParticipant(p.id)}
                        accessibilityLabel={`Include ${p.isYou ? 'You' : p.name}`}
                        trackColor={{ false: '#d8d5cf', true: '#166534' }}
                        thumbColor="#ffffff"
                      />
                    </View>
                  );
                })}
              </View>

              {/* Adds-up status. When it does not reconcile, say by how much. */}
              <View
                className="flex-row items-center justify-center"
                style={{ marginTop: 8, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, backgroundColor: isValidSplit ? '#e3f1e6' : '#fbe9e6' }}
                accessibilityLiveRegion="polite"
              >
                <MaterialIcons name={isValidSplit ? 'check-circle' : 'error-outline'} size={18} color={isValidSplit ? '#004c22' : '#a3261b'} />
                <Text className="text-sm font-bold" style={{ marginLeft: 8, flexShrink: 1, color: isValidSplit ? '#004c22' : '#a3261b' }}>
                  {isValidSplit ? `Adds up to ${formatINR(totalAmount)}` : (validation.problem ?? 'This split cannot be saved yet.')}
                </Text>
              </View>
              <Text className="text-xs text-on-surface-variant leading-relaxed" style={{ marginTop: 8 }}>{infoText}</Text>

              {/* Repeat: only for a new, single-payer expense. */}
              {!editTransactionId && payers.length <= 1 && (
                <View style={{ marginTop: 12, borderRadius: 12, padding: 12, backgroundColor: '#ffffff', borderWidth: 1, borderColor: 'rgba(28,28,25,0.08)' }}>
                  <View className="flex-row items-center" style={{ gap: 8, marginBottom: repeat ? 4 : 8 }}>
                    <MaterialIcons name="autorenew" size={18} color="#004c22" />
                    <Text className="font-bold text-sm text-on-surface">Repeat</Text>
                  </View>
                  {repeat ? (
                    <Text className="text-xs text-on-surface-variant leading-relaxed" style={{ marginBottom: 8 }}>
                      The same split is added again each time, when you open Kinlo on or after the due date. Manage it in Profile → Repeating expenses.
                    </Text>
                  ) : null}
                  <View className="flex-row" style={{ gap: 8 }}>
                    {([null, 'weekly', 'monthly', 'yearly'] as (RepeatFrequency | null)[]).map(opt => {
                      const active = repeat === opt;
                      return (
                        <AnimatedPressable
                          key={opt ?? 'never'}
                          onPress={() => setRepeat(opt)}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active, checked: active }}
                          className={`px-3 rounded-full border items-center justify-center ${active ? 'bg-primary border-primary' : 'bg-white border-outline-variant/40'}`}
                          style={{ minHeight: 36 }}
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

            {/* Done always closes; Save on the screen stays blocked while invalid. */}
            <AnimatedPressable
              scaleTo={0.96}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={isValidSplit ? 'Done' : `Done. ${validation.problem ?? 'Split needs fixing'}`}
              className="w-full items-center justify-center"
              style={{ minHeight: 54, paddingVertical: 6, paddingHorizontal: 16, borderRadius: 16, marginTop: 12, backgroundColor: isValidSplit ? '#004c22' : '#e8e5df' }}
            >
              <Text className="font-bold text-base text-center" numberOfLines={1} style={{ color: isValidSplit ? '#ffffff' : '#9ca29b' }}>
                {isValidSplit ? 'Done' : (validation.problem && validation.problem.length <= 30 ? validation.problem : 'Fix the split')}
              </Text>
            </AnimatedPressable>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
