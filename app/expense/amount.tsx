import React, { useEffect } from 'react';
import { View, Text, Pressable, ActivityIndicator, TextInput, ScrollView, Keyboard, Modal } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useExpense, Payer, Participant, SplitMode } from '../../context/ExpenseContext';
import { supabase } from '../../lib/supabase';
import { loadDraft, isDraftMeaningful } from '../../lib/drafts';
import { useAlert } from '../../components/AppAlert';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { AnimatedListItem } from '../../components/AnimatedListItem';
import { SplitWithRow } from '../../components/expense/SplitWithRow';
import { WhoPaidSheet } from '../../components/expense/WhoPaidSheet';
import { SplitOptionsSheet } from '../../components/expense/SplitOptionsSheet';
import { CATEGORIES, MAX_CATEGORY_LENGTH, fallbackDescription } from '../../lib/categories';
import { formatINR } from '../../lib/format';
import type { RepeatFrequency } from '../../lib/recurringExpenses';
import { useExpenseParticipants } from '../../hooks/useExpenseParticipants';
import { usePostExpense } from '../../hooks/usePostExpense';
import { useSplitComputation, isSamePerson } from '../../hooks/useSplitComputation';

/**
 * Module scope, NOT inside AmountScreen: a component declared in the body is a
 * brand-new type on every render, so every keypad tap would unmount and remount
 * all twelve buttons (the suspected trigger of a Reanimated stack-overflow
 * crash on this screen). Hoisting keeps the type stable.
 */
const KeypadButton = ({ value, onPress, icon, label }: { value?: string; onPress: () => void; icon?: React.ReactNode; label?: string }) => (
  <AnimatedPressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label ?? (value === '.' ? 'Decimal point' : value)}
    className="w-full rounded-2xl flex items-center justify-center border border-white/35 active:scale-95 active:bg-white/90"
    style={{
      height: 46,
      backgroundColor: 'rgba(255, 255, 255, 0.65)',
      shadowColor: '#1c1917',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.05,
      shadowRadius: 12,
      elevation: 1,
    }}
  >
    {value ? (
      <Text className="font-headline-md text-xl text-on-surface">{value}</Text>
    ) : (
      icon
    )}
  </AnimatedPressable>
);

const METHOD_LABEL: Record<SplitMode, string> = {
  equal: 'Equally',
  shares: 'Shares',
  percent: 'Percent',
  exact: 'Exact',
};

const firstName = (name: string) => (name || '').split(' ')[0];

const GLASS = {
  backgroundColor: 'rgba(255, 255, 255, 0.72)',
  borderWidth: 1,
  borderColor: 'rgba(255, 255, 255, 0.35)',
} as const;

export default function AmountScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const {
    amount, setAmount, setGroupId, setEditModeData, editTransactionId,
    description, setDescription, category, setCategory, restoreDraft, discardDraft,
    participants, payer, payers, setPayer, splitMode, groupId: ctxGroupId,
  } = useExpense();
  const { showAlert } = useAlert();

  // Custom category is edited in a dialog against a draft, so cancelling
  // leaves the previously chosen category untouched.
  const [customOpen, setCustomOpen] = React.useState(false);
  const [customDraft, setCustomDraft] = React.useState('');
  const isPreset = CATEGORIES.some(c => c.id === category);

  const saveCustomCategory = () => {
    const value = customDraft.trim();
    if (!value) return;
    setCategory(value);
    setCustomOpen(false);
    Keyboard.dismiss();
  };

  const [isLoading, setIsLoading] = React.useState(false);

  // Launch context. When any of these is set the person already chose who the
  // expense is with, so the "Split with" row is hidden.
  const groupId = (params.groupId as string) || '';
  const groupName = (params.groupName as string) || '';
  const friendId = (params.friendId as string) || '';
  const friendName = (params.friendName as string) || '';
  const isEdit = !!params.editTxId || !!editTransactionId;

  const participantsApi = useExpenseParticipants({ friendId, friendName, paramGroupId: groupId, isEdit });
  const { membersError, membersLoading, membersBlocked, loadParticipants } = participantsApi;

  // Repeat is picked in the split sheet and used when saving.
  const [repeat, setRepeat] = React.useState<RepeatFrequency | null>(null);
  const [payerOpen, setPayerOpen] = React.useState(false);
  const [splitOpen, setSplitOpen] = React.useState(false);

  const { totalAmount, includedParticipants, includedCount, shares, validation, isValidSplit } = useSplitComputation();
  // Sheets and the custom category dialog are RN Modals, which on Android are
  // separate native windows: close them all before leaving for the success screen.
  const closeAllSheets = () => { setPayerOpen(false); setSplitOpen(false); setCustomOpen(false); };
  const { post, isSubmitting } = usePostExpense({ repeat, closeSheets: closeAllSheets });

  const contextLabel = groupName
    ? `In ${groupName}${participants.length > 0 ? ` · ${participants.length} ${participants.length === 1 ? 'person' : 'people'}` : ''}`
    : friendName ? `With ${friendName}` : '';

  // If navigating from a group, set groupId in context immediately
  useEffect(() => {
    if (groupId) {
      setGroupId(groupId);
    }
  }, [groupId]);

  // If the chosen payer is no longer in the split (a friend was deselected, or
  // the circle changed), fall back to You rather than keep a payer who is not
  // part of this expense. Not applied in edit mode or with several payers.
  useEffect(() => {
    if (isEdit || payers.length > 1 || participants.length === 0 || payer.isYou) return;
    if (!participants.some(p => isSamePerson(p, payer))) {
      setPayer({ id: 'you', name: 'You', isYou: true });
    }
  }, [participants, payer, payers.length, isEdit]);

  // Offer to pick up an unfinished expense.
  //
  // Runs once, on entering the flow fresh, not when editing an existing
  // transaction, and not when arriving with an amount already typed, since in
  // both cases there is something in progress that restoring would overwrite.
  //
  // isDraftMeaningful filters out the noise: a draft created by opening this
  // screen and immediately backing out holds nothing worth resuming.
  const draftChecked = React.useRef(false);
  useEffect(() => {
    if (draftChecked.current) return;
    if (params.editTxId || editTransactionId) return;
    if (parseFloat(amount || '0') > 0) return;
    draftChecked.current = true;

    (async () => {
      const draft = await loadDraft();
      if (!isDraftMeaningful(draft)) return;

      const draftAmount = parseFloat(draft!.amount || '0');
      const draftNames = ((draft!.participants || []) as { name?: string; isYou?: boolean }[]).filter(p => !p.isYou).map(p => (p.name || '').split(' ')[0]).filter(Boolean);
      const label = draft!.description?.trim()
        ? `"${draft!.description.trim()}"`
        : draftAmount > 0
          ? formatINR(draftAmount)
          : draftNames.length > 0
            ? `an expense with ${draftNames.length > 3 ? `${draftNames.slice(0, 3).join(', ')} and ${draftNames.length - 3} more` : draftNames.join(', ')}`
            : 'an expense';

      showAlert(
        'Unfinished expense',
        `You were adding ${label} and did not finish. Pick up where you left off?`,
        [
          { text: 'Discard', style: 'destructive', onPress: () => discardDraft() },
          { text: 'Resume', onPress: () => restoreDraft(draft!) },
        ],
      );
    })();
  }, [params.editTxId, editTransactionId]);

  // Set when the transaction being edited could not be loaded. Without it the
  // screen sat there as an empty, editable form that looked ready to edit.
  const [loadError, setLoadError] = React.useState(false);
  // Set once the edit data has loaded. Needed because resetAfterPost() clears
  // editTransactionId in the context; without this, Back to this screen after
  // posting an edit looked "still loading" forever (route param set, context id
  // gone).
  const [editLoaded, setEditLoaded] = React.useState(false);

  useEffect(() => {
    const editTxId = params.editTxId as string;
    if (editTxId && editTxId !== editTransactionId) {
      loadEditData();
    }
  }, [params.editTxId]);

  const loadEditData = async () => {
        const editTxId = params.editTxId as string;
        setLoadError(false);
        setIsLoading(true);
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (!user) throw new Error('Not signed in');

          const { data: tx, error: txError } = await supabase
            .from('transactions')
            .select(`
              id, amount, description, category, paid_by, status, group_id, updated_at,
              transaction_splits (user_id, share_amount)
            `)
            .eq('id', editTxId)
            .single();

          if (txError || !tx) throw txError;

          // Names for the other people on this expense. Best-effort only: the
          // edit must open even if this lookup fails, in which case they keep
          // the generic 'Friend' label exactly as before.
          const profiles: Record<string, { name: string; image?: string }> = {};
          try {
            const otherIds = Array.from(new Set<string>([
              tx.paid_by,
              ...tx.transaction_splits.map((s: any) => s.user_id),
            ])).filter((id) => id && id !== user.id);
            if (otherIds.length > 0) {
              const { data: people } = await supabase
                .from('users')
                .select('id, full_name, avatar_url')
                .in('id', otherIds);
              for (const u of people || []) {
                if (u.full_name) profiles[u.id] = { name: u.full_name, image: u.avatar_url || undefined };
              }
            }
          } catch (nameErr) {
            console.warn('Could not load names for edit:', nameErr);
          }
          const nameOf = (id: string) => (id === user.id ? 'You' : profiles[id]?.name || 'Friend');
          const initialsOf = (name: string) =>
            name.split(' ').map((n) => n.charAt(0)).join('').toUpperCase().slice(0, 2);

          const payerP: Payer = {
            id: tx.paid_by,
            name: nameOf(tx.paid_by),
            image: profiles[tx.paid_by]?.image,
            initials: profiles[tx.paid_by] ? initialsOf(profiles[tx.paid_by].name) : undefined,
            isYou: tx.paid_by === user.id
          };

          const parts: Participant[] = tx.transaction_splits.map((s: any) => ({
            id: s.user_id,
            name: nameOf(s.user_id),
            image: profiles[s.user_id]?.image,
            initials: profiles[s.user_id] ? initialsOf(profiles[s.user_id].name) : undefined,
            included: true,
            isYou: s.user_id === user.id,
            exactAmount: Number(s.share_amount),
          }));

          // Always reopen as exact amounts.
          //
          // This used to check transaction_splits.percentage_share and restore
          // 'percent' mode when it was set — but that column was never
          // written by anything, so it was NULL on every row and this test
          // always took the 'exact' branch anyway. Migration 0026 drops it.
          //
          // Nothing is lost either way. A percentage split is stored as the
          // amounts it produced, and reopening those as exact amounts
          // reproduces the identical shares. The percentages themselves were
          // never persisted, so no column could have restored them.
          const splitMode: SplitMode = 'exact';

          setEditModeData(
            tx.id,
            tx.status,
            tx.amount.toString(),
            tx.description,
            tx.category,
            payerP,
            parts,
            splitMode,
            tx.group_id,
            // The concurrency token. Whatever updated_at reads now is what this
            // edit is based on; record_expense() refuses the save if the stored
            // row has moved on since. See migration 0028.
            (tx as any).updated_at
          );
          setEditLoaded(true);
        } catch (e) {
          console.error("Failed to load tx for edit", e);
          setLoadError(true);
        } finally {
          setIsLoading(false);
        }
  };

  // Editing, but the transaction has not arrived yet: show nothing editable.
  const editPending = !!params.editTxId && params.editTxId !== editTransactionId && !editLoaded;

  const appendValue = (val: string) => {
    if (val === '.') {
      if (amount.includes('.')) return;
      if (amount === '0') setAmount('0.');
      else setAmount(amount + '.');
    } else {
      if (amount === '0') setAmount(val);
      else {
        const parts = amount.split('.');
        if (parts[1] && parts[1].length >= 2) return; // limit to 2 decimal places
        if (parts.length === 1 && parts[0].length >= 9) return; // cap integer part at 9 digits
        setAmount(amount + val);
      }
    }
  };

  const deleteValue = () => {
    if (amount.length === 1) {
      setAmount('0');
    } else {
      setAmount(amount.slice(0, -1));
    }
  };

  const hasAmount = !(parseFloat(amount) <= 0 || amount === '0' || amount === '0.');

  // Why Save is disabled, in the order a person would fix things.
  const blockReason: string | null = !hasAmount
    ? 'Enter an amount'
    : membersLoading ? 'Loading members...'
    : membersError ? "Couldn't load members"
    : participants.length === 0 ? 'Pick who to split with'
    : !isValidSplit ? (validation.problem ?? 'Fix the split to save')
    : null;
  const saveDisabled = !!blockReason || isSubmitting;

  // One-line outcome from the same shares that will be saved.
  const summary = (() => {
    if (!hasAmount || participants.length === 0 || membersBlocked) return null;
    if (!isValidSplit) return { ok: false, text: validation.problem ?? 'This split cannot be saved yet.' };
    const debts = includedParticipants
      .filter(p => !isSamePerson(p, payer) && (shares[p.id] || 0) > 0)
      .map(p => ({ p, amount: shares[p.id] || 0 }));
    if (payer.isYou) {
      if (debts.length === 0) return { ok: true, text: 'No one owes you for this one.' };
      const sum = debts.reduce((t, d) => t + d.amount, 0);
      if (debts.length === 1) return { ok: true, text: `${firstName(debts[0].p.name)} owes you ${formatINR(debts[0].amount)}` };
      const same = debts.every(d => d.amount === debts[0].amount);
      return {
        ok: true,
        text: `${debts.length} people owe you${same ? ` ${formatINR(debts[0].amount)} each` : ''} · you get back ${formatINR(sum)}`,
      };
    }
    const mine = debts.find(d => d.p.isYou);
    const who = firstName(payer.name) || 'They';
    return mine
      ? { ok: true, text: `You owe ${who} ${formatINR(mine.amount)}` }
      : { ok: true, text: `${who} paid. Nothing for you to pay.` };
  })();

  // Closing with nothing typed must not leave behind a draft that only holds
  // the pre-filled people, which would prompt "Unfinished expense" next time.
  const handleClose = () => {
    if (!isEdit && !hasAmount && !description.trim()) {
      // Only drop a draft that holds nothing but the launch pre-fill. People the
      // user picked themselves are worth resuming, so those keep the draft.
      const others = participants.filter(p => !p.isYou);
      const onlyPrefill =
        others.length === 0 ||
        (!!friendId && others.length === 1 && others[0].id === friendId) ||
        (!!groupId && ctxGroupId === groupId);
      if (onlyPrefill) discardDraft();
    }
    router.back();
  };

  if (editPending) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-8" edges={['top', 'bottom']}>
        {loadError ? (
          <>
            <MaterialIcons name="error-outline" size={40} color="#ba1a1a" />
            <Text className="text-lg font-bold text-on-surface mt-3 text-center">Couldn't load this expense</Text>
            <Text className="text-sm text-on-surface-variant mt-1 text-center">
              Check your connection and try again. Nothing has been changed.
            </Text>
            <AnimatedPressable
              onPress={loadEditData}
              className="mt-6 w-full max-w-xs h-14 rounded-2xl items-center justify-center bg-primary"
            >
              <Text className="text-white font-semibold text-base">Retry</Text>
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => router.back()}
              className="mt-3 w-full max-w-xs h-14 rounded-2xl items-center justify-center bg-surface-container-highest"
            >
              <Text className="text-on-surface-variant font-semibold text-base">Close</Text>
            </AnimatedPressable>
          </>
        ) : (
          <ActivityIndicator color="#004c22" />
        )}
      </SafeAreaView>
    );
  }

  const payerLabel = payer.isYou ? 'You' : (payer.name || 'You');
  const splitLabel = `${METHOD_LABEL[splitMode]}${includedCount > 0 ? ` · ${includedCount}` : ''}`;

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      {/* Decorative Blur Orbs */}
      <View className="absolute -top-10 -right-10 w-72 h-72 rounded-full bg-secondary-container/30 blur-3xl opacity-50" />
      <View className="absolute -bottom-10 -left-10 w-64 h-64 rounded-full bg-tertiary-fixed/20 blur-3xl opacity-50" />

      {/* Header */}
      <View className="flex-row items-center justify-between px-5 h-14 w-full z-50">
        <AnimatedPressable
          onPress={handleClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          className="w-10 h-10 items-center justify-center rounded-full hover:bg-surface-container"
        >
          <MaterialIcons name="close" size={24} color="#1c1c19" />
        </AnimatedPressable>
        <View className="flex-1 items-center mx-2">
          <Text className="font-headline-md text-xl text-primary font-semibold">
            {isEdit ? 'Edit expense' : 'Add expense'}
          </Text>
          {contextLabel ? (
            <View className="bg-surface-container rounded-full px-3 py-0.5 self-center max-w-full">
              <Text className="text-xs text-on-surface-variant" numberOfLines={1}>{contextLabel}</Text>
            </View>
          ) : null}
        </View>
        <View className="w-10">
          {isLoading && <ActivityIndicator color="#004c22" size="small" />}
        </View>
      </View>

      {/* Everything scrolls on small phones; on a tall one it fits without. */}
      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12 }}
      >
        <View className="w-full max-w-md mx-auto">
          {/* Amount */}
          <View className="flex-row items-baseline justify-center mt-1">
            <Text className="font-display-lg text-primary opacity-50 text-4xl font-bold mr-1">₹</Text>
            <Text
              className={`font-display-lg text-on-surface tracking-tight font-bold ${amount.length > 7 ? 'text-4xl' : 'text-5xl'}`}
            >
              {amount}
            </Text>
          </View>

          {/* Description and category sit with the amount: both describe the
              same one thing. */}
          <View className="w-full mt-3">
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="What was it for? (optional)"
              placeholderTextColor="rgba(64, 73, 64, 0.4)"
              maxLength={255}
              returnKeyType="done"
              onSubmitEditing={() => Keyboard.dismiss()}
              className="w-full text-base font-semibold text-on-surface px-4 py-3 rounded-2xl"
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.65)',
                borderWidth: 1,
                borderColor: 'rgba(255, 255, 255, 0.35)',
              }}
            />
            {/* A blank description is resolved to the category label (or
                "Expense") when the expense is saved; the draft keeps the raw
                blank value. */}
            {!description.trim() && hasAmount && (
              <Text className="text-on-surface-variant text-xs mt-1 text-center">
                Leave it blank and it will be saved as "{fallbackDescription(category)}".
              </Text>
            )}
          </View>

          {/* Category. Spacing is explicit marginRight per chip rather than a
              `gap` on the content container — gap was not being applied here,
              so the chips ran together against the rounded backgrounds. */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            className="w-full mt-3"
            contentContainerStyle={{ paddingHorizontal: 2, paddingVertical: 2 }}
          >
            {CATEGORIES.map((c, index) => {
              const active = category === c.id;
              return (
                <AnimatedListItem key={c.id} index={index}>
                  <AnimatedPressable
                    onPress={() => setCategory(c.id)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingHorizontal: 14,
                      paddingVertical: 9,
                      borderRadius: 999,
                      marginRight: 10,
                      backgroundColor: active ? '#caead6' : 'rgba(255,255,255,0.7)',
                      borderWidth: 1,
                      borderColor: active ? '#004c22' : 'rgba(0,0,0,0.06)',
                    }}
                  >
                    <MaterialIcons name={c.icon as any} size={16} color={active ? '#004c22' : '#707a6f'} />
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: '600',
                        marginLeft: 7,
                        color: active ? '#004c22' : '#404940',
                      }}
                    >
                      {c.label}
                    </Text>
                  </AnimatedPressable>
                </AnimatedListItem>
              );
            })}

            {/* Custom — opens a dialog. The inline input this replaced was
                rendered inside a vertically-centred flex container and was
                being pushed out of view by the keypad, so tapping Custom
                appeared to do nothing. */}
            <AnimatedPressable
              onPress={() => {
                setCustomDraft(isPreset ? '' : category);
                setCustomOpen(true);
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: 14,
                paddingVertical: 9,
                borderRadius: 999,
                marginRight: 10,
                backgroundColor: !isPreset ? '#caead6' : 'rgba(255,255,255,0.7)',
                borderWidth: 1,
                borderColor: !isPreset ? '#004c22' : 'rgba(0,0,0,0.06)',
              }}
            >
              <MaterialIcons name={!isPreset ? 'edit' : 'add'} size={16} color={!isPreset ? '#004c22' : '#707a6f'} />
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: '600',
                  marginLeft: 7,
                  maxWidth: 130,
                  color: !isPreset ? '#004c22' : '#404940',
                }}
                numberOfLines={1}
              >
                {!isPreset ? category : 'Custom'}
              </Text>
            </AnimatedPressable>
          </ScrollView>

          {/* Split with: quick picks. Hidden when launched from a friend or
              circle, or when editing, because who it is with is already set. */}
          {!isEdit && !friendId && !groupId && <SplitWithRow api={participantsApi} />}

          {membersError && (
            <View className="mt-3 p-3 rounded-xl border border-error/20 bg-error-container/30 flex-row items-center">
              <MaterialIcons name="error-outline" size={20} color="#ba1a1a" />
              <Text className="flex-1 text-sm text-error" style={{ marginLeft: 10 }}>
                Couldn't load this circle's members.
              </Text>
              <AnimatedPressable onPress={() => loadParticipants(ctxGroupId || groupId)} className="px-3 py-2 rounded-full bg-primary">
                <Text className="text-white text-xs font-bold">Retry</Text>
              </AnimatedPressable>
            </View>
          )}

          {/* Paid by / Split pills */}
          <View className="flex-row mt-4" style={{ gap: 10 }}>
            <AnimatedPressable
              onPress={() => setPayerOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`Paid by ${payerLabel}. Change`}
              className="flex-1 flex-row items-center justify-between rounded-2xl px-4 py-2"
              style={GLASS}
            >
              <View className="flex-1 mr-2">
                <Text className="text-[10px] uppercase tracking-wider text-on-surface-variant font-semibold">Paid by</Text>
                <Text className="text-base font-semibold text-on-surface" numberOfLines={1}>{payerLabel}</Text>
              </View>
              <MaterialIcons name="expand-more" size={22} color="#707a6f" />
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => setSplitOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`Split ${splitLabel}. Change`}
              className="flex-1 flex-row items-center justify-between rounded-2xl px-4 py-2"
              style={GLASS}
            >
              <View className="flex-1 mr-2">
                <Text className="text-[10px] uppercase tracking-wider text-on-surface-variant font-semibold">Split</Text>
                <Text className="text-base font-semibold text-on-surface" numberOfLines={1}>{splitLabel}</Text>
              </View>
              <MaterialIcons name="tune" size={20} color="#707a6f" />
            </AnimatedPressable>
          </View>

          {/* One-line outcome */}
          {summary && (
            <View
              accessibilityLiveRegion="polite"
              className="flex-row items-center rounded-xl px-3 py-2 mt-3"
              style={{ backgroundColor: summary.ok ? 'rgba(202,234,214,0.5)' : 'rgba(255,218,214,0.45)' }}
            >
              <MaterialIcons name={summary.ok ? 'check-circle' : 'error-outline'} size={18} color={summary.ok ? '#004c22' : '#ba1a1a'} />
              <Text
                className={`flex-1 text-sm font-semibold ${summary.ok ? 'text-primary' : 'text-error'}`}
                style={{ marginLeft: 8 }}
                numberOfLines={3}
              >
                {summary.text}
              </Text>
            </View>
          )}

          {/* Keypad */}
          <View
            className="w-full mt-3 p-3 rounded-3xl"
            style={{ ...GLASS, backgroundColor: 'rgba(255, 255, 255, 0.65)' }}
          >
            {[['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']].map((row, i) => (
              <View key={i} className="w-full flex-row justify-between" style={{ marginBottom: 8 }}>
                {row.map(k => (
                  <View key={k} className="w-[31%]"><KeypadButton value={k} onPress={() => appendValue(k)} /></View>
                ))}
              </View>
            ))}
            <View className="w-full flex-row justify-between">
              <View className="w-[31%]"><KeypadButton value="." onPress={() => appendValue('.')} /></View>
              <View className="w-[31%]"><KeypadButton value="0" onPress={() => appendValue('0')} /></View>
              <View className="w-[31%]">
                <KeypadButton
                  label="Delete last digit"
                  icon={<MaterialIcons name="backspace" size={22} color="#1c1c19" />}
                  onPress={deleteValue}
                />
              </View>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Custom category dialog */}
        <Modal visible={customOpen} transparent animationType="fade" onRequestClose={() => setCustomOpen(false)}>
          <Pressable
            style={{ flex: 1, backgroundColor: 'rgba(28,28,25,0.45)', justifyContent: 'center', paddingHorizontal: 28 }}
            onPress={() => setCustomOpen(false)}
          >
            <Pressable
              onPress={(e) => e.stopPropagation()}
              style={{ backgroundColor: '#fcf9f4', borderRadius: 24, padding: 22 }}
            >
              <Text className="font-headline-md text-lg font-bold text-on-surface mb-1">Custom category</Text>
              <Text className="text-sm text-on-surface-variant mb-4">Give this expense your own label.</Text>

              <TextInput
                value={customDraft}
                onChangeText={(t) => setCustomDraft(t.slice(0, MAX_CATEGORY_LENGTH))}
                placeholder="e.g. Groceries, Rent, Gifts"
                placeholderTextColor="rgba(64, 73, 64, 0.4)"
                autoFocus
                maxLength={MAX_CATEGORY_LENGTH}
                returnKeyType="done"
                onSubmitEditing={saveCustomCategory}
                style={{
                  backgroundColor: 'rgba(255,255,255,0.9)',
                  borderWidth: 1,
                  borderColor: '#004c22',
                  borderRadius: 14,
                  paddingHorizontal: 14,
                  paddingVertical: 12,
                  fontSize: 15,
                  fontWeight: '600',
                  color: '#1c1c19',
                }}
              />

              <View className="flex-row mt-5" style={{ gap: 10 }}>
                <AnimatedPressable
                  onPress={() => setCustomOpen(false)}
                  style={{ flex: 1, paddingVertical: 13, borderRadius: 14, alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.05)' }}
                >
                  <Text className="font-semibold text-on-surface-variant">Cancel</Text>
                </AnimatedPressable>
                <AnimatedPressable
                  onPress={saveCustomCategory}
                  disabled={customDraft.trim().length === 0}
                  style={{
                    flex: 1,
                    paddingVertical: 13,
                    borderRadius: 14,
                    alignItems: 'center',
                    backgroundColor: customDraft.trim().length === 0 ? 'rgba(0,0,0,0.12)' : '#004c22',
                  }}
                >
                  <Text style={{ color: 'white', fontWeight: '700' }}>Use it</Text>
                </AnimatedPressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>

      {/* Primary action, pinned below the scroll area */}
      <View className="px-5 pt-2 pb-4 w-full max-w-md mx-auto">
        <AnimatedPressable
          scaleTo={0.95}
          disabled={saveDisabled}
          onPress={post}
          accessibilityRole="button"
          accessibilityLabel={blockReason ?? (isEdit ? 'Save changes' : `Save ${formatINR(totalAmount)}`)}
          className={`w-full h-14 rounded-xl flex-row items-center justify-center px-4 ${saveDisabled ? 'bg-outline-variant/30' : 'bg-primary'}`}
        >
          {isSubmitting ? (
            <ActivityIndicator color="white" />
          ) : blockReason ? (
            <Text className="text-sm font-semibold text-on-surface-variant text-center" numberOfLines={2}>{blockReason}</Text>
          ) : (
            <>
              <MaterialIcons name="check" size={22} color="#ffffff" />
              <Text className="font-headline-md text-lg font-semibold text-on-primary" style={{ marginLeft: 8 }}>
                {isEdit ? 'Save changes' : `Save ${formatINR(totalAmount)}`}
              </Text>
            </>
          )}
        </AnimatedPressable>
      </View>

      <WhoPaidSheet visible={payerOpen} onClose={() => setPayerOpen(false)} />
      <SplitOptionsSheet visible={splitOpen} onClose={() => setSplitOpen(false)} repeat={repeat} setRepeat={setRepeat} />
    </SafeAreaView>
  );
}
