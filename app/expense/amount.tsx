import React, { useEffect } from 'react';
import { View, Text, Pressable, ActivityIndicator, TextInput, ScrollView, Keyboard, Modal } from 'react-native';
import { useRouter, useLocalSearchParams, useNavigation } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useExpense, Payer, Participant, SplitMode } from '../../context/ExpenseContext';
import { supabase } from '../../lib/supabase';
import { loadDraft, isDraftMeaningful } from '../../lib/drafts';
import { useAlert } from '../../components/AppAlert';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { Avatar } from '../../components/Avatar';
import { SplitWithRow, CIRCLE_BG, CIRCLE_FG, MINT } from '../../components/expense/SplitWithRow';
import { WhoPaidSheet } from '../../components/expense/WhoPaidSheet';
import { SplitOptionsSheet } from '../../components/expense/SplitOptionsSheet';
import { CATEGORIES, MAX_CATEGORY_LENGTH, fallbackDescription } from '../../lib/categories';
import { formatINR } from '../../lib/format';
import type { RepeatFrequency } from '../../lib/recurringExpenses';
import { useExpenseParticipants } from '../../hooks/useExpenseParticipants';
import { usePostExpense } from '../../hooks/usePostExpense';
import { useSplitComputation, isSamePerson } from '../../hooks/useSplitComputation';
import { getSessionUser } from '../../lib/currentUser';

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
    className="w-full flex items-center justify-center active:bg-black/5"
    style={{ height: 50, borderRadius: 12 }}
  >
    {value ? (
      <Text className="text-on-surface" style={{ fontSize: 22, fontWeight: '600' }}>{value}</Text>
    ) : (
      icon
    )}
  </AnimatedPressable>
);

const METHOD_WORD: Record<SplitMode, string> = {
  equal: 'equally',
  shares: 'by shares',
  percent: 'by percent',
  exact: 'exactly',
};

const firstName = (name: string) => (name || '').split(' ')[0];

const HAIRLINE = 'rgba(28,28,25,0.08)';
const MUTED = '#9aa19a';

/** "1200." -> "1,200." with Indian grouping, keeping what was typed after the point. */
function displayAmount(raw: string): string {
  const [int, frac] = raw.split('.');
  const grouped = Number(int || '0').toLocaleString('en-IN');
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

/** Tappable word inside the "Paid by you, split equally" sentence. */
const Token = ({ label, onPress, a11y }: { label: string; onPress: () => void; a11y: string }) => (
  <AnimatedPressable
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={a11y}
    hitSlop={{ top: 12, bottom: 12, left: 4, right: 4 }}
    className="flex-row items-center"
    style={{ flexShrink: 1, marginHorizontal: 4 }}
  >
    <Text
      numberOfLines={1}
      style={{ fontSize: 14, fontWeight: '700', color: '#1c1c19', textDecorationLine: 'underline', textDecorationStyle: 'dotted', flexShrink: 1 }}
    >
      {label}
    </Text>
    <MaterialIcons name="expand-more" size={16} color="#404940" />
  </AnimatedPressable>
);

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
  const [catOpen, setCatOpen] = React.useState(false);

  const { totalAmount, includedParticipants, includedCount, shares, validation, isValidSplit } = useSplitComputation();
  // Sheets and the custom category dialog are RN Modals, which on Android are
  // separate native windows: close them all before leaving for the success screen.
  const closeAllSheets = () => { setPayerOpen(false); setSplitOpen(false); setCustomOpen(false); setCatOpen(false); };
  const { post, isSubmitting } = usePostExpense({ repeat, closeSheets: closeAllSheets });

  const groupTitle = groupName || (ctxGroupId ? participantsApi.circleTitles[ctxGroupId] : '') || '';
  const inCircle = !!groupId || (!isEdit && !!ctxGroupId);
  const circleChip = groupTitle
    ? `${groupTitle}${participants.length > 0 ? ` · ${participants.length} ${participants.length === 1 ? 'person' : 'people'}` : ''}`
    : '';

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
  // Arriving from "Payments to add" with the amount and payee of a phone
  // payment: fill them in once. If an unfinished expense is saved, the normal
  // resume prompt below runs instead and nothing is prefilled, so that draft is
  // never overwritten.
  const prefillAmount = typeof params.prefillAmount === 'string' ? params.prefillAmount : '';
  const prefillNote = typeof params.prefillNote === 'string' ? params.prefillNote : '';
  const prefilled = React.useRef(false);
  useEffect(() => {
    if (prefilled.current || !prefillAmount || params.editTxId || editTransactionId) return;
    prefilled.current = true;
    loadDraft().then((draft) => {
      if (isDraftMeaningful(draft)) return;
      setAmount(prefillAmount);
      if (prefillNote) setDescription(prefillNote);
    }).catch(() => {});
  }, [prefillAmount, prefillNote]);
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
          const { data: { user } } = await getSessionUser();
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
      if (inCircle) return { ok: true, text: `You get back ${formatINR(sum)}` };
      return { ok: true, text: `${debts.length} people owe you ${formatINR(sum)}` };
    }
    const mine = debts.find(d => d.p.isYou);
    const who = firstName(payer.name) || 'They';
    return mine
      ? { ok: true, text: `You owe ${who} ${formatINR(mine.amount)}` }
      : { ok: true, text: `${who} paid. Nothing for you to pay.` };
  })();

  // Closing with nothing typed must not leave behind a draft that only holds
  // the pre-filled people, which would prompt "Unfinished expense" next time.
  // Runs from beforeRemove, so the X button, Android hardware back and a swipe
  // all share it. It fires only when this screen is removed, not when pushing
  // to a picker or the success screen. Skipped while saving; after a save the
  // form is already reset and the draft already discarded, so it is a no-op.
  const discardPrefillOnlyDraft = () => {
    if (isEdit || isSubmitting || hasAmount || description.trim()) return;
    // Only drop a draft that holds nothing but the launch pre-fill. People the
    // user picked themselves are worth resuming, so those keep the draft.
    const others = participants.filter(p => !p.isYou);
    const onlyPrefill =
      others.length === 0 ||
      (!!friendId && others.length === 1 && others[0].id === friendId) ||
      (!!groupId && ctxGroupId === groupId);
    if (onlyPrefill) discardDraft();
  };
  const discardPrefillRef = React.useRef(discardPrefillOnlyDraft);
  discardPrefillRef.current = discardPrefillOnlyDraft;
  const navigation = useNavigation();
  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', () => { discardPrefillRef.current(); });
    return unsub;
  }, [navigation]);

  const handleClose = () => {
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

  const payerWord = payer.isYou ? 'you' : (firstName(payer.name) || 'you');
  const splitWord = METHOD_WORD[splitMode];
  const catMeta = CATEGORIES.find(c => c.id === category);
  const catIcon = (catMeta ? catMeta.icon : 'edit') as any;
  const catLabel = catMeta ? catMeta.label : category;

  const shown = displayAmount(amount);
  const amountSize = shown.length <= 7 ? 52 : shown.length <= 9 ? 44 : shown.length <= 11 ? 38 : 32;

  // Who the expense is with, for the Save button suffix.
  const others = participants.filter(p => !p.isYou && p.included);
  const saveSuffix = !blockReason
    ? (inCircle && groupTitle ? `in ${groupTitle}` : others.length === 1 ? `with ${firstName(others[0].name)}` : others.length > 1 ? `with ${others.length}` : '')
    : '';

  // Fixed context (launched from a circle or friend, or editing): no picker, show who.
  const fixedContext = isEdit || !!friendId || !!groupId;
  const allEqual = splitMode === 'equal' && includedParticipants.length > 0;
  const eachShare = allEqual && isValidSplit && hasAmount ? shares[includedParticipants[0].id] : undefined;
  const contextPeople = friendId && !isEdit ? participants.filter(p => p.id === friendId) : participants;

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      {/* Header */}
      <View className="flex-row items-center justify-between px-5 w-full z-50" style={{ height: 56 }}>
        <AnimatedPressable
          onPress={handleClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
          className="items-center justify-center rounded-full"
          style={{ width: 44, height: 44, marginLeft: -8 }}
        >
          <MaterialIcons name="close" size={24} color="#707a6f" />
        </AnimatedPressable>
        <View className="flex-1 items-center mx-2">
          {isEdit || (!groupId && !friendId) ? (
            <Text className="text-on-surface" style={{ fontSize: 16, fontWeight: '700' }}>
              {isEdit ? 'Edit expense' : 'Add expense'}
            </Text>
          ) : groupId ? (
            <View className="flex-row items-center self-center rounded-full px-3" style={{ backgroundColor: CIRCLE_BG, height: 30, maxWidth: '100%' }}>
              <MaterialIcons name="group" size={15} color={CIRCLE_FG} />
              <Text style={{ fontSize: 13, fontWeight: '700', color: CIRCLE_FG, marginLeft: 6, flexShrink: 1 }} numberOfLines={1}>
                {circleChip || 'Circle'}
              </Text>
            </View>
          ) : (
            <View className="flex-row items-center self-center rounded-full px-3" style={{ backgroundColor: MINT, height: 30, maxWidth: '100%' }}>
              <MaterialIcons name="person-outline" size={15} color="#004c22" />
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#004c22', marginLeft: 6, flexShrink: 1 }} numberOfLines={1}>
                {friendName ? `With ${friendName}` : 'With friend'}
              </Text>
            </View>
          )}
        </View>
        <View style={{ width: 36, alignItems: 'flex-end' }}>
          {isLoading && <ActivityIndicator color="#004c22" size="small" />}
        </View>
      </View>

      {/* Fits a tall phone without scrolling; scrolls on a small one. */}
      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 20, paddingBottom: 8 }}
      >
        <View className="w-full max-w-md mx-auto flex-1">
          {/* Amount */}
          <View className="flex-row items-baseline justify-center" style={{ marginTop: 2, paddingHorizontal: 8 }}>
            <Text style={{ fontSize: Math.round(amountSize * 0.55), fontWeight: '700', marginRight: 2, color: hasAmount ? MUTED : '#c9ccc7' }}>₹</Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              accessibilityLabel={`Amount ${shown} rupees`}
              style={{ fontSize: amountSize, fontWeight: '700', color: hasAmount ? '#1c1c19' : '#c9ccc7', letterSpacing: -1, flexShrink: 1 }}
            >
              {shown}
            </Text>
          </View>

          {/* Consequence pill, or a hint, or the validation error */}
          <View className="items-center justify-center" style={{ minHeight: 40, marginTop: 6 }}>
            {summary ? (
              <View
                accessibilityLiveRegion="polite"
                className="rounded-full px-4 justify-center"
                style={{ minHeight: 32, paddingVertical: 6, backgroundColor: summary.ok ? MINT : '#fbe9e6', maxWidth: '100%' }}
              >
                <Text
                  className="text-center"
                  style={{ fontSize: 14, fontWeight: '700', color: summary.ok ? '#004c22' : '#a3261b' }}
                  numberOfLines={2}
                >
                  {summary.text}
                </Text>
              </View>
            ) : (
              <Text style={{ fontSize: 13, color: MUTED }}>Type the amount, then pick who</Text>
            )}
          </View>

          {/* One card: who it is with, paid by, split */}
          <View style={{ marginTop: 10, backgroundColor: '#ffffff', borderRadius: 20, borderWidth: 1, borderColor: HAIRLINE, padding: 14 }}>
            {!fixedContext ? (
              <SplitWithRow api={participantsApi} />
            ) : (
              <View>
                <Text className="text-xs font-semibold text-on-surface-variant" style={{ marginBottom: 8 }}>{inCircle ? 'Split' : 'With'}</Text>
                <View className="flex-row items-center" style={{ minHeight: 36 }}>
                  <View className="flex-row items-center">
                    {contextPeople.slice(0, 4).map((p, i) => (
                      <View
                        key={p.id}
                        className="rounded-full overflow-hidden items-center justify-center"
                        style={{ width: 32, height: 32, marginLeft: i === 0 ? 0 : -8, backgroundColor: inCircle ? CIRCLE_BG : MINT, borderWidth: 2, borderColor: '#ffffff' }}
                      >
                        <Avatar uri={p.image} initials={p.initials || p.name.charAt(0)} textClassName={`font-bold text-[11px] ${inCircle ? 'text-on-surface' : 'text-primary'}`} />
                      </View>
                    ))}
                    {contextPeople.length > 4 && (
                      <Text className="text-xs font-semibold text-on-surface-variant" style={{ marginLeft: 6 }}>+{contextPeople.length - 4}</Text>
                    )}
                  </View>
                  {eachShare !== undefined && (
                    <Text style={{ fontSize: 13, color: '#5c645c', marginLeft: 10, flexShrink: 1 }} numberOfLines={1}>
                      {formatINR(eachShare)} each
                    </Text>
                  )}
                </View>
              </View>
            )}

            {membersError && (
              <View className="flex-row items-center" style={{ marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: '#fbe9e6' }}>
                <MaterialIcons name="error-outline" size={18} color="#a3261b" />
                <Text className="flex-1 text-sm" style={{ marginLeft: 8, color: '#a3261b' }}>
                  Couldn't load this circle's members.
                </Text>
                <AnimatedPressable
                  onPress={() => loadParticipants(ctxGroupId || groupId)}
                  className="px-3 rounded-full bg-primary items-center justify-center"
                  style={{ minHeight: 36 }}
                >
                  <Text className="text-white text-xs font-bold">Retry</Text>
                </AnimatedPressable>
              </View>
            )}

            <View style={{ height: 1, backgroundColor: HAIRLINE, marginVertical: 10 }} />

            {/* "Paid by you, split equally": each bold word opens its sheet */}
            <View className="flex-row items-center flex-wrap" style={{ minHeight: 28 }}>
              <Text style={{ fontSize: 14, color: '#5c645c' }}>Paid by</Text>
              <Token label={payerWord} onPress={() => setPayerOpen(true)} a11y={`Paid by ${payerWord}. Change`} />
              <Text style={{ fontSize: 14, color: '#9aa19a' }}>·</Text>
              <Text style={{ fontSize: 14, color: '#5c645c', marginLeft: 4 }}>split</Text>
              <Token label={splitWord} onPress={() => setSplitOpen(true)} a11y={`Split ${splitWord}. Change`} />
            </View>
          </View>

          {/* Category and description on one line */}
          <View className="flex-row items-center" style={{ marginTop: 10, gap: 8 }}>
            <AnimatedPressable
              onPress={() => { Keyboard.dismiss(); setCatOpen(true); }}
              accessibilityRole="button"
              accessibilityLabel={`Category ${catLabel}. Change`}
              className="flex-row items-center"
              style={{ height: 44, borderRadius: 12, backgroundColor: '#ffffff', borderWidth: 1, borderColor: HAIRLINE, paddingHorizontal: 10, maxWidth: 140 }}
            >
              <MaterialIcons name={catIcon} size={18} color="#004c22" />
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#1c1c19', marginLeft: 6, flexShrink: 1 }} numberOfLines={1}>{catLabel}</Text>
              <MaterialIcons name="expand-more" size={16} color="#707a6f" style={{ marginLeft: 2 }} />
            </AnimatedPressable>
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder={hasAmount && !description.trim() ? `Saved as "${fallbackDescription(category)}"` : 'What was it for? (optional)'}
              placeholderTextColor="#9aa19a"
              maxLength={255}
              returnKeyType="done"
              onSubmitEditing={() => Keyboard.dismiss()}
              accessibilityLabel="Description"
              numberOfLines={1}
              className="flex-1 text-on-surface"
              style={{
                height: 44,
                borderRadius: 12,
                backgroundColor: '#ffffff',
                borderWidth: 1,
                borderColor: HAIRLINE,
                paddingHorizontal: 12,
                paddingVertical: 0,
                fontSize: 14,
                fontWeight: '600',
              }}
            />
          </View>

          <View style={{ flexGrow: 1, minHeight: 8 }} />

          {/* Keypad: plain numbers */}
          <View className="w-full" style={{ marginTop: 6 }}>
            {[['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']].map((row, i) => (
              <View key={i} className="w-full flex-row justify-between">
                {row.map(k => (
                  <View key={k} className="w-[32%]"><KeypadButton value={k} onPress={() => appendValue(k)} /></View>
                ))}
              </View>
            ))}
            <View className="w-full flex-row justify-between">
              <View className="w-[32%]"><KeypadButton value="." onPress={() => appendValue('.')} /></View>
              <View className="w-[32%]"><KeypadButton value="0" onPress={() => appendValue('0')} /></View>
              <View className="w-[32%]">
                <KeypadButton
                  label="Delete last digit"
                  icon={<MaterialIcons name="backspace" size={22} color="#9aa19a" />}
                  onPress={deleteValue}
                />
              </View>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Category picker */}
      <Modal visible={catOpen} transparent animationType="fade" onRequestClose={() => setCatOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(28,28,25,0.45)', justifyContent: 'flex-end' }} onPress={() => setCatOpen(false)}>
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={{ backgroundColor: '#fcf9f4', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 10, paddingHorizontal: 20, paddingBottom: 28 }}
          >
            <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.15)', marginBottom: 14 }} />
            <Text className="font-bold text-on-surface" style={{ fontSize: 20, marginBottom: 6 }}>Category</Text>
            {CATEGORIES.map(c => {
              const active = category === c.id;
              return (
                <AnimatedPressable
                  key={c.id}
                  onPress={() => { setCategory(c.id); setCatOpen(false); }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active, checked: active }}
                  className="flex-row items-center"
                  style={{ minHeight: 52 }}
                >
                  <MaterialIcons name={c.icon as any} size={22} color={active ? '#004c22' : '#707a6f'} />
                  <Text className="flex-1 text-base text-on-surface" style={{ marginLeft: 14, fontWeight: active ? '700' : '500' }}>{c.label}</Text>
                  {active && <MaterialIcons name="check" size={22} color="#004c22" />}
                </AnimatedPressable>
              );
            })}
            <AnimatedPressable
              onPress={() => {
                setCustomDraft(isPreset ? '' : category);
                setCatOpen(false);
                setCustomOpen(true);
              }}
              accessibilityRole="button"
              className="flex-row items-center"
              style={{ minHeight: 52 }}
            >
              <MaterialIcons name={!isPreset ? 'edit' : 'add'} size={22} color={!isPreset ? '#004c22' : '#707a6f'} />
              <Text className="flex-1 text-base text-on-surface" numberOfLines={1} style={{ marginLeft: 14, fontWeight: !isPreset ? '700' : '500' }}>
                {!isPreset ? category : 'Custom'}
              </Text>
              {!isPreset && <MaterialIcons name="check" size={22} color="#004c22" />}
            </AnimatedPressable>
          </Pressable>
        </Pressable>
      </Modal>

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
      <View className="px-5 pt-2 pb-3 w-full max-w-md mx-auto">
        <AnimatedPressable
          scaleTo={0.97}
          disabled={saveDisabled}
          onPress={post}
          accessibilityRole="button"
          accessibilityLabel={blockReason ?? (isEdit ? 'Save changes' : `Save ${formatINR(totalAmount)}${saveSuffix ? ' ' + saveSuffix : ''}`)}
          className="w-full flex-row items-center justify-center px-4"
          style={{ height: 54, borderRadius: 16, backgroundColor: saveDisabled ? '#e8e5df' : '#004c22' }}
        >
          {isSubmitting ? (
            <ActivityIndicator color={saveDisabled ? '#9ca29b' : 'white'} />
          ) : blockReason ? (
            <Text className="text-center" style={{ fontSize: 15, fontWeight: '600', color: '#9ca29b' }} numberOfLines={2}>{blockReason}</Text>
          ) : (
            <>
              <Text style={{ fontSize: 17, fontWeight: '700', color: '#ffffff' }}>
                {isEdit ? 'Save changes' : `Save ${formatINR(totalAmount)}`}
              </Text>
              {!isEdit && saveSuffix ? (
                <Text style={{ fontSize: 12, fontWeight: '500', color: 'rgba(255,255,255,0.75)', marginLeft: 8, flexShrink: 1 }} numberOfLines={1}>{saveSuffix}</Text>
              ) : null}
            </>
          )}
        </AnimatedPressable>
      </View>

      <WhoPaidSheet visible={payerOpen} onClose={() => setPayerOpen(false)} />
      <SplitOptionsSheet visible={splitOpen} onClose={() => setSplitOpen(false)} repeat={repeat} setRepeat={setRepeat} />
    </SafeAreaView>
  );
}
