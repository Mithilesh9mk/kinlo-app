import React, { useCallback, useRef, useState } from 'react';
import { View, Text, ScrollView, Modal } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { SkeletonCard } from '../../components/Skeleton';
import { useToast } from '../../components/Toast';
import { useAlert } from '../../components/AppAlert';
import { CATEGORIES, categoryMeta } from '../../lib/categories';
import { MEDICAL, SHOPPING } from '../../lib/sms/categorize';
import { formatINR, tabularNums } from '../../lib/format';
import { getCurrentUserId } from '../../lib/currentUser';
import { loadAuto, loadPayeeCategories, loadSmsState, setAutoSeen } from '../../lib/sms/store';
import type { AutoItem } from '../../lib/sms/autoCore';
import { PayeeCategories, Suggestion, categoryFor, setSplitAttempt, waitingSuggestions } from '../../lib/sms/storeCore';
import { saveSmsState } from '../../lib/sms/store';
import { MatchRecord, findLikelyMatch, findMatchSavedSince } from '../../lib/sms/match';
import { fetchMatchRecords } from '../../lib/sms/matchData';
import {
  addAllAsMine,
  setSuggestionCategory,
  removeAutoAdded,
  splitInsteadOfAuto,
  addSuggestionAsMine,
  undoBatch,
  markAddedWithoutSaving,
  skipSuggestion,
  undoAddedSuggestion,
  undoSkip,
} from '../../lib/sms/actions';

type Undo = { id: string; label: string; run: () => Promise<void> };

function whenLabel(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) +
    ', ' + d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

/** Payments the phone saw that are waiting for one tap. Nothing is saved until the user taps. */
export default function PaymentsToAddScreen() {
  const router = useRouter();
  const { showToast } = useToast();
  const { showAlert } = useAlert();
  const [uid, setUid] = useState<string | null>(null);
  const [items, setItems] = useState<Suggestion[] | null>(null);
  const [records, setRecords] = useState<MatchRecord[]>([]);
  const [payeeMap, setPayeeMap] = useState<PayeeCategories>({});
  const [pickFor, setPickFor] = useState<Suggestion | null>(null);
  const [autoItems, setAutoItems] = useState<AutoItem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  // True when the check for payments already in Kinlo could not run (offline).
  const [matchUnknown, setMatchUnknown] = useState(false);
  // True when the list could not be read, so we never say "All caught up" by mistake.
  const [loadFailed, setLoadFailed] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reload = useCallback(async () => {
    const id = await getCurrentUserId();
    setUid(id);
    if (!id) {
      setItems([]);
      return;
    }
    setAutoItems((await loadAuto(id)).items);
    // Looking at this screen counts as having seen what Kinlo added.
    setAutoSeen(id, Date.now()).catch(() => {});
    setPayeeMap(await loadPayeeCategories(id));
    let state = await loadSmsState(id);
    let waiting = waitingSuggestions(state);
    if (waiting.length > 0) {
      const oldest = Math.min(...waiting.map((w) => new Date(w.occurredAt).getTime()));
      const sinceIso = new Date(oldest - 3 * 86400000).toISOString();
      let recs: MatchRecord[] = [];
      try {
        recs = await fetchMatchRecords(sinceIso);
        setMatchUnknown(false);
      } catch {
        recs = [];
        setMatchUnknown(true);
      }
      setRecords(recs);
      // A Split started from a card and saved since: the payment is in Kinlo, so drop the card.
      const attempt = state.splitAttempt;
      if (attempt) {
        const s = waiting.find((w) => w.id === attempt.id);
        if (s && findMatchSavedSince(s, recs, attempt.at)) {
          await markAddedWithoutSaving(id, s.id);
          state = await loadSmsState(id);
          waiting = waitingSuggestions(state);
        }
      }
    }
    setItems(waiting);
    setLoadFailed(false);
  }, []);

  const load = useCallback(() => {
    reload().catch(() => {
      setLoadFailed(true);
      setItems((cur) => cur ?? []);
    });
  }, [reload]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const showUndo = (u: Undo) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(u);
    undoTimer.current = setTimeout(() => setUndo(null), 5000);
  };

  const guard = async (id: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(id);
    try {
      await fn();
    } catch {
      showToast('Could not do that, try again');
    } finally {
      setBusy(null);
      reload().catch(() => {});
    }
  };

  const addMine = (s: Suggestion) =>
    guard(s.id, async () => {
      if (!uid) return;
      const r = await addSuggestionAsMine(uid, s);
      if (r.created) {
        showUndo({
          id: s.id,
          label: `Added ${formatINR(s.amount)} to personal spending`,
          run: () => undoAddedSuggestion(uid, s.id, r.txId),
        });
      } else {
        showToast('Already in Kinlo');
      }
    });

  const notSpending = (s: Suggestion) =>
    guard(s.id, async () => {
      if (!uid) return;
      await skipSuggestion(uid, s.id);
      showUndo({ id: s.id, label: 'Not counted as spending', run: () => undoSkip(uid, s.id) });
    });

  const alreadyAdded = (s: Suggestion) =>
    guard(s.id, async () => {
      if (!uid) return;
      await markAddedWithoutSaving(uid, s.id);
      showUndo({ id: s.id, label: 'Marked as already added', run: () => undoSkip(uid, s.id) });
    });

  const split = (s: Suggestion) =>
    guard(s.id, async () => {
      if (!uid) return;
      const state = await loadSmsState(uid);
      await saveSmsState(uid, setSplitAttempt(state, s.id, Date.now()));
      router.push({
        pathname: '/expense/amount',
        params: { prefillAmount: String(s.amount), prefillNote: s.payee ?? '' },
      } as any);
    });

  const edit = (s: Suggestion) =>
    router.push({
      pathname: '/finance/entry',
      params: {
        id: String(Date.now()),
        smsId: s.id,
        smsAmount: String(s.amount),
        smsMerchant: s.payee ?? '',
        smsAt: s.occurredAt,
        smsCategory: categoryFor(payeeMap, s),
      },
    } as any);

  // Payments that look already added (a "Looks like" match) are left out of "Add all".
  const eligible = (items ?? []).filter((s) => !findLikelyMatch(s, records));
  const eligibleTotal = eligible.reduce((sum, s) => sum + s.amount, 0);

  const addAll = () => {
    if (busy || !uid || eligible.length === 0) return;
    const skipped = (items?.length ?? 0) - eligible.length;
    showAlert(
      `Add ${eligible.length} payment${eligible.length === 1 ? '' : 's'} as yours?`,
      `${formatINR(eligibleTotal)} in total goes to your personal spending and monthly budget.` +
        (skipped > 0 ? ` ${skipped} that look already added stay on the list.` : '') +
        (matchUnknown ? ' Could not check for payments already in Kinlo, so some may be duplicates.' : '') +
        ' You can undo right after.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Add all',
          onPress: () =>
            guard('all', async () => {
              const r = await addAllAsMine(uid, eligible);
              if (r.created.length > 0) {
                const total = eligible
                  .filter((s) => r.created.some((c) => c.id === s.id))
                  .reduce((sum, s) => sum + s.amount, 0);
                showUndo({
                  id: 'all',
                  label: `Added ${r.created.length} payment${r.created.length === 1 ? '' : 's'}, ${formatINR(total)}`,
                  run: async () => {
                    const failed = await undoBatch(uid, r.created);
                    if (failed > 0) showToast(`${failed} could not be undone`);
                  },
                });
              }
              if (r.failed > 0) showToast(`${r.failed} could not be added, they are still on the list`);
              else if (r.created.length === 0) showToast('Already in Kinlo');
            }),
        },
      ],
    );
  };

  const removeAuto = (a: AutoItem) => {
    if (!uid || busy) return;
    showAlert(
      'Remove this expense?',
      `${formatINR(a.amount)}${a.payee ? ` to ${a.payee}` : ''} is taken out of your personal spending and budget, and Kinlo will not suggest it again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => guard(a.id, async () => { await removeAutoAdded(uid, a.id, a.txId); showToast('Removed'); }) },
      ],
    );
  };

  const splitAuto = (a: AutoItem) =>
    guard(a.id, async () => {
      if (!uid) return;
      await splitInsteadOfAuto(uid, a);
      router.push({
        pathname: '/expense/amount',
        params: { prefillAmount: String(a.amount), prefillNote: a.payee ?? '' },
      } as any);
    });

  const onUndo = async () => {
    if (!undo) return;
    const u = undo;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo(null);
    try {
      await u.run();
    } catch {
      showToast('Could not undo, try again');
    }
    reload().catch(() => {});
  };

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <View className="flex-row items-center justify-between px-4 pt-2 pb-2">
        <AnimatedPressable
          onPress={() => router.back()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          className="w-10 h-10 items-center justify-center rounded-full"
          accessibilityLabel="Back"
        >
          <MaterialIcons name="arrow-back" size={22} color="#1c1c19" />
        </AnimatedPressable>
        <Text className="font-headline-md text-base font-semibold text-on-surface">Payments to add</Text>
        <View className="w-10 h-10" />
      </View>

      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 40 }}>
        {items === null ? (
          <View>
            <SkeletonCard height={120} style={{ marginBottom: 12 }} />
            <SkeletonCard height={120} style={{ marginBottom: 12 }} />
            <SkeletonCard height={120} />
          </View>
        ) : loadFailed && items.length === 0 ? (
          <View className="items-center py-16">
            <MaterialIcons name="error-outline" size={40} color="#d97706" />
            <Text className="text-lg font-semibold text-on-surface mt-3">Couldn't load payments</Text>
            <Text className="text-sm text-on-surface-variant mt-1 text-center">Check your connection and try again.</Text>
            <AnimatedPressable
              onPress={load}
              accessibilityRole="button"
              accessibilityLabel="Retry"
              className="items-center justify-center rounded-full px-6 mt-4 bg-primary"
              style={{ minHeight: 44 }}
            >
              <Text className="text-white text-sm font-semibold">Retry</Text>
            </AnimatedPressable>
          </View>
        ) : items.length === 0 && autoItems.length === 0 ? (
          <View className="items-center py-16">
            <MaterialIcons name="check-circle" size={40} color="#004c22" />
            <Text className="text-lg font-semibold text-on-surface mt-3">All caught up</Text>
            <Text className="text-sm text-on-surface-variant mt-1 text-center">
              New debit payments from your phone show up here when you open Kinlo.
            </Text>
          </View>
        ) : (
          items.map((s) => {
            const match = findLikelyMatch(s, records);
            const resolved = categoryFor(payeeMap, s);
            const cat = categoryMeta(resolved);
            const uncategorized = resolved === 'other';
            const disabled = busy === s.id;
            return (
              <View key={s.id} className="bg-white rounded-2xl mb-3 overflow-hidden" style={{ opacity: disabled ? 0.6 : 1 }}>
                <AnimatedPressable
                  onPress={() => edit(s)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit payment of ${formatINR(s.amount)}${s.payee ? ` to ${s.payee}` : ''}`}
                  className="px-4 pt-4 pb-3"
                >
                  <View className="flex-row items-center justify-between">
                    <View className="flex-row items-center flex-1 pr-3">
                      <View className="w-9 h-9 rounded-full items-center justify-center mr-3" style={{ backgroundColor: cat.bg }}>
                        <MaterialIcons name={cat.icon as any} size={18} color={cat.color} />
                      </View>
                      <View className="flex-1">
                        <Text numberOfLines={1} className="text-base font-semibold text-on-surface">
                          {s.payee || 'Payment'}
                        </Text>
                        <Text className="text-xs text-on-surface-variant">
                          {whenLabel(s.occurredAt)}{s.bank ? `, ${s.bank}` : ''}
                        </Text>
                      </View>
                    </View>
                    <Text style={[{ fontSize: 18, fontWeight: '700', color: '#d97706' }, tabularNums]}>
                      {formatINR(s.amount)}
                    </Text>
                  </View>
                  {match ? (
                    <Text className="text-xs text-on-surface-variant mt-3">
                      Looks like {match.label}, {formatINR(match.amount)}, {new Date(match.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </Text>
                  ) : null}
                </AnimatedPressable>
                <View className="flex-row px-4 pb-2">
                  <AnimatedPressable
                    onPress={() => setPickFor(s)}
                    accessibilityRole="button"
                    accessibilityLabel={`Category: ${uncategorized ? 'not set' : cat.label}. Tap to change`}
                    className="flex-row items-center px-3 py-1 rounded-full"
                    style={{ backgroundColor: uncategorized ? '#fef3c7' : cat.bg }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: uncategorized ? '#d97706' : cat.color }}>
                      {uncategorized ? 'Pick category' : cat.label}
                    </Text>
                    <MaterialIcons name="expand-more" size={14} color={uncategorized ? '#d97706' : cat.color} />
                  </AnimatedPressable>
                </View>
                <View className="flex-row flex-wrap items-center px-3 pb-3" style={{ gap: 8 }}>
                  {match ? (
                    <Chip label="Already added" onPress={() => alreadyAdded(s)} kind="primary" />
                  ) : null}
                  <Chip label="Add as mine" onPress={() => addMine(s)} kind={match ? 'outline' : 'primary'} />
                  <Chip label="Split" onPress={() => split(s)} kind="outline" />
                  <Chip label="Not spending" onPress={() => notSpending(s)} kind="link" />
                </View>
              </View>
            );
          })
        )}
        {items !== null && eligible.length >= 2 ? (
          <AnimatedPressable
            onPress={addAll}
            accessibilityRole="button"
            accessibilityLabel={`Add remaining ${eligible.length} as mine, ${formatINR(eligibleTotal)}`}
            className="items-center justify-center rounded-full px-4 mt-1 mb-3 border border-primary"
            style={{ minHeight: 44, opacity: busy ? 0.6 : 1 }}
          >
            <Text className="text-primary text-sm font-semibold" style={tabularNums}>
              {`Add remaining ${eligible.length} as mine, ${formatINR(eligibleTotal)}`}
            </Text>
          </AnimatedPressable>
        ) : null}
        {autoItems.length > 0 ? (
          <View className="mt-4">
            <Text className="text-base font-semibold text-on-surface mb-2">Added automatically ({autoItems.length})</Text>
            {autoItems.map((a) => (
              <View key={a.id} className="bg-white rounded-2xl mb-2 px-4 py-3" style={{ opacity: busy === a.id ? 0.6 : 1 }}>
                <View className="flex-row items-center justify-between">
                  <View className="flex-1 pr-3">
                    <Text numberOfLines={1} className="text-sm font-semibold text-on-surface">{a.payee || 'Payment'}</Text>
                    <Text className="text-xs text-on-surface-variant">{whenLabel(a.occurredAt)}</Text>
                  </View>
                  <Text style={[{ fontSize: 15, fontWeight: '700', color: '#d97706' }, tabularNums]}>{formatINR(a.amount)}</Text>
                </View>
                <View className="flex-row flex-wrap mt-2" style={{ gap: 8 }}>
                  <AnimatedPressable
                    onPress={() => splitAuto(a)}
                    accessibilityRole="button"
                    accessibilityLabel={`Split ${formatINR(a.amount)} instead`}
                    className="px-4 py-2 rounded-full items-center justify-center"
                    style={{ backgroundColor: '#f0eee9', minHeight: 40 }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '600', color: '#1c1c19' }}>Split instead</Text>
                  </AnimatedPressable>
                  <AnimatedPressable
                    onPress={() => removeAuto(a)}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${formatINR(a.amount)} expense`}
                    className="px-4 py-2 rounded-full items-center justify-center"
                    style={{ backgroundColor: '#f0eee9', minHeight: 40 }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '600', color: '#1c1c19' }}>Remove</Text>
                  </AnimatedPressable>
                </View>
              </View>
            ))}
          </View>
        ) : null}
        <Text className="text-xs text-on-surface-variant text-center mt-4">
          Read on your phone. Only payments you add are saved.
        </Text>
      </ScrollView>

      <Modal visible={!!pickFor} transparent animationType="fade" onRequestClose={() => setPickFor(null)}>
        <AnimatedPressable
          onPress={() => setPickFor(null)}
          className="flex-1 justify-end"
          style={{ backgroundColor: 'rgba(0,0,0,0.35)' }}
          accessibilityLabel="Close"
        >
          <View className="bg-background rounded-t-3xl px-6 pt-5 pb-8" onStartShouldSetResponder={() => true}>
            <Text className="font-headline text-lg font-bold text-on-surface mb-1">Category</Text>
            <Text className="text-sm text-on-surface-variant mb-4">
              {pickFor?.payee ? `Kinlo remembers this for ${pickFor.payee}.` : 'Pick one for this payment.'}
            </Text>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {[...CATEGORIES.map((c) => ({ id: c.id, label: c.label })), { id: MEDICAL, label: MEDICAL }, { id: SHOPPING, label: SHOPPING }].map((c) => (
                <AnimatedPressable
                  key={c.id}
                  onPress={() => {
                    const target = pickFor;
                    setPickFor(null);
                    if (target && uid) setSuggestionCategory(uid, target, c.id).then(() => reload()).catch(() => showToast('Could not save the category'));
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={c.label}
                  className="px-4 py-2 rounded-full bg-surface-container-highest"
                >
                  <Text className="text-sm font-semibold text-on-surface">{c.label}</Text>
                </AnimatedPressable>
              ))}
            </View>
          </View>
        </AnimatedPressable>
      </Modal>

      {undo ? (
        <View
          className="absolute left-4 right-4 flex-row items-center justify-between rounded-xl px-4 py-3"
          style={{ bottom: 24, backgroundColor: '#1c1c19' }}
        >
          <Text className="text-sm text-white flex-1 pr-3" numberOfLines={2}>{undo.label}</Text>
          <AnimatedPressable onPress={onUndo} accessibilityRole="button" accessibilityLabel="Undo" hitSlop={8}>
            <Text style={{ color: '#caead6', fontWeight: '700' }}>Undo</Text>
          </AnimatedPressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

type ChipKind = 'primary' | 'outline' | 'link';

function Chip({ label, onPress, kind }: { label: string; onPress: () => void; kind: ChipKind }) {
  const pill = kind !== 'link';
  return (
    <AnimatedPressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      className={`items-center justify-center ${pill ? 'px-4 rounded-full' : 'px-2'}`}
      style={[
        { minHeight: 44 },
        kind === 'primary' ? { backgroundColor: '#004c22' } : null,
        kind === 'outline' ? { borderWidth: 1, borderColor: '#004c22' } : null,
      ]}
    >
      <Text style={{ fontSize: 13, fontWeight: '600', color: kind === 'primary' ? '#fff' : kind === 'outline' ? '#004c22' : '#40493f' }}>
        {label}
      </Text>
    </AnimatedPressable>
  );
}
