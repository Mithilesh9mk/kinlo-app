import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { View, Text, ScrollView, RefreshControl } from 'react-native';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { SkeletonListRow } from '../../components/Skeleton';
import { CategoryBars } from '../../components/CategoryBars';
import { PersonalExpenseRow } from '../../components/PersonalExpenseRow';
import { ExpenseFilterSheet } from '../../components/ExpenseFilterSheet';
import { useToast } from '../../components/Toast';
import { useAlert } from '../../components/AppAlert';
import { categoryMeta } from '../../lib/categories';
import { formatINR, tabularNums } from '../../lib/format';
import { categoryTotals } from '../../lib/budget';
import {
  listPersonalTransactions,
  voidPersonalTransaction,
  uploadReceiptImage,
  uploadReceiptImageBytes,
  receiptImagePath,
  newTransactionId,
  encodeBase64,
  PersonalTransaction,
} from '../../lib/personalTransactions';
import { stashPendingReceiptImage, registerReceiptUpload } from '../../lib/pendingReceiptImage';
import { saveReceiptDraft, listReceiptDrafts, deleteReceiptDraft, ReceiptDraft } from '../../lib/receiptDrafts';
import { prepareReceiptImage } from '../../lib/imagePrep';
import { File } from 'expo-file-system';
import { withOfflineFallback } from '../../lib/offlineCache';
import { OfflineBanner } from '../../components/OfflineBanner';
import { BudgetBlock } from '../../components/BudgetBlock';
import type { HeroPayments } from '../../components/BudgetHeroCard';
import { SmsPaymentsBlock } from '../../components/SmsPaymentsBlock';
import { PersonalSettingsSheet } from '../../components/PersonalSettingsSheet';
import { useBudgetSummary } from '../../hooks/useBudgetSummary';
import { useSmsCapture } from '../../hooks/useSmsCapture';
import { getCurrentUserId } from '../../lib/currentUser';
import { loadAuto, setAutoSeen } from '../../lib/sms/store';
import { bumpSplitNudge, endSplitNudge, getCountSplits, getSplitNudgeShown } from '../../lib/splitPrefs';
import { shouldShowSplitNudge } from '../../lib/splitPrefsCore';
import {
  DEFAULT_FILTER,
  activeFilterCount,
  categoryCounts,
  describeFilter,
  filterRows,
  sortRows,
  type ExpenseFilter,
  type RowFacts,
} from '../../lib/expenseFilters';

const AUTO_SCAN_KEY = 'kinlo.finance.autoScan.v1';

// The split-setting nudge counts one showing per app launch, not per return to this screen,
// and keeps the same show/hide answer for the whole launch.
let splitNudgeCountedThisLaunch = false;
let splitNudgeThisLaunch: boolean | null = null;
/** Rows shown on this screen; the rest live on the "All expenses" page. */
const MONTH_LIST_LIMIT = 10;

const money = (n: number) => formatINR(n);

const factsOf = (r: PersonalTransaction): RowFacts => ({
  category: r.category || 'other',
  amount: r.amount,
  at: new Date(r.occurredAt).getTime(),
});

type Period = 'week' | 'month' | 'all';

// Relative age for an unsaved scan; falls back to the absolute date if
// createdAt can't be parsed.
function scanAgeLabel(createdAt: string | number): string {
  const created = new Date(createdAt);
  if (isNaN(created.getTime())) return 'Unsaved scan';
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(new Date()) - startOfDay(created)) / 86400000);
  if (days <= 0) return 'Scanned today';
  if (days === 1) return 'Scanned yesterday';
  return `Scanned ${days} days ago`;
}

export default function FinanceHomeScreen() {
  const router = useRouter();
  const budget = useBudgetSummary();
  const sms = useSmsCapture({ scan: true });
  // With a budget and SMS capture on, the budget hero card carries the payments,
  // so the separate banner and "Payments to add" row stay out.
  const heroShowsPayments = budget.status === 'ready' && !!budget.numbers && sms.status === 'on';
  const payments: HeroPayments | null = !heroShowsPayments
    ? null
    : sms.waiting > 0
      ? {
          kind: 'waiting',
          count: sms.waiting,
          total: sms.waitingTotal,
          onPress: () => router.push('/finance/payments' as any),
        }
      : sms.unseen.count > 0
        ? {
            kind: 'added',
            count: sms.unseen.count,
            total: sms.unseen.total,
            onReview: () => {
              if (sms.uid) setAutoSeen(sms.uid, Date.now()).catch(() => {});
              router.push('/finance/payments' as any);
            },
            onDismiss: async () => {
              if (sms.uid) await setAutoSeen(sms.uid, Date.now());
              sms.refresh();
            },
          }
        : null;
  const { action } = useLocalSearchParams<{ action?: string }>();
  const { showToast } = useToast();
  const { showAlert } = useAlert();
  const [settingsOpen, setSettingsOpen] = useState(false);

  // A small note under the gear for the first few visits, pointing at the new
  // "Count my share of splits" setting. Gone once it is on, closed or opened.
  const [splitNudge, setSplitNudge] = useState(false);
  useFocusEffect(useCallback(() => {
    let live = true;
    (async () => {
      const uid = await getCurrentUserId();
      if (!uid) return;
      const on = await getCountSplits(uid);
      if (splitNudgeThisLaunch === null) splitNudgeThisLaunch = shouldShowSplitNudge(await getSplitNudgeShown(uid), on);
      const show = splitNudgeThisLaunch && !on;
      if (live) setSplitNudge(show);
      if (show && !splitNudgeCountedThisLaunch) {
        splitNudgeCountedThisLaunch = true;
        await bumpSplitNudge(uid);
      }
    })().catch(() => {});
    return () => {
      live = false;
    };
  }, []));
  const closeSplitNudge = (openSettings: boolean) => {
    setSplitNudge(false);
    splitNudgeThisLaunch = false;
    getCurrentUserId().then((uid) => (uid ? endSplitNudge(uid) : undefined)).catch(() => {});
    if (openSettings) setSettingsOpen(true);
  };

  const [rows, setRows] = useState<PersonalTransaction[]>([]);
  // Payment codes of expenses Kinlo added automatically, for the small label on the list.
  const [autoIds, setAutoIds] = useState<Set<string>>(new Set());
  useFocusEffect(useCallback(() => {
    getCurrentUserId().then((id) => (id ? loadAuto(id) : null)).then((a) => setAutoIds(new Set((a?.items ?? []).map((i) => i.id)))).catch(() => {});
  }, []));
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  // True once any load has succeeded; a later failure then keeps the rows.
  const hasLoadedRef = useRef(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [drafts, setDrafts] = useState<ReceiptDraft[]>([]);
  const [period, setPeriod] = useState<Period>('month');
  // Category filter (from "Where it went" or the filter sheet) and sort for the
  // list. Only categories and sort are used here; the list is always this month.
  const [filter, setFilter] = useState<ExpenseFilter>(DEFAULT_FILTER);
  const [filterOpen, setFilterOpen] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    // Only show the loading state until something has loaded once; coming back
    // to the screen with good data on it shouldn't blank to "Loading…".
    else if (!hasLoadedRef.current) setLoadState('loading');
    try {
      const { data, cachedAt: resultCachedAt } = await withOfflineFallback(
        'finance.personalTransactions',
        () => listPersonalTransactions(),
      );
      setRows(data);
      setCachedAt(resultCachedAt);
      hasLoadedRef.current = true;
      setRefreshFailed(false);
      setLoadState('ready');
    } catch (e) {
      console.error('Failed to load personal transactions:', e);
      // Why: once rows exist, a failed refresh must not wipe them or turn the
      // headline into a false ₹0.00 — keep them and flag a retry banner.
      // Only a first load with nothing to show is a full 'error'.
      if (hasLoadedRef.current) {
        setRefreshFailed(true);
        setLoadState('ready');
      } else {
        setLoadState('error');
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      listReceiptDrafts().then(setDrafts).catch(() => {});
    }, [load])
  );

  /** Confirmed rows inside the selected window: the one definition the total, the category bars and the list all read from. */
  const periodRows = useMemo(() => {
    const now = new Date();
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - 6);
    weekStart.setHours(0, 0, 0, 0);
    return rows.filter((r) => {
      if (r.status !== 'confirmed') return false;
      if (period === 'all') return true;
      const d = new Date(r.occurredAt);
      return period === 'week'
        ? d >= weekStart
        : d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });
  }, [rows, period]);

  const periodTotal = useMemo(() => periodRows.reduce((sum, r) => sum + r.amount, 0), [periodRows]);

  // Top categories for the bars; the rest fold into one 'other' row.
  const categoryShown = useMemo(
    () => categoryTotals(periodRows.map((r) => ({ category: r.category || 'other', amount: r.amount }))),
    [periodRows],
  );
  // Named categories the bars show. Any other category falls under the 'other' bar.
  const topIds = useMemo(
    () => new Set(categoryShown.filter((r) => r.category !== 'other').map((r) => r.category)),
    [categoryShown],
  );

  // This month's rows, then the filter, then the sort. The list shows the first few.
  const monthRows = useMemo(
    () => filterRows(rows, factsOf, { categories: [], date: 'this_month' }, new Date()),
    [rows],
  );
  const matchingRows = useMemo(
    () => sortRows(filterRows(monthRows, factsOf, { categories: filter.categories, date: 'all' }, new Date()), factsOf, filter.sort),
    [monthRows, filter],
  );
  const shownRows = matchingRows.slice(0, MONTH_LIST_LIMIT);

  // Ids behind the folded "Other" bar: every category in the chart that is not a named bar, plus 'other'.
  const foldedIds = useMemo(() => {
    const ids = new Set<string>(['other']);
    for (const r of periodRows) {
      const key = r.category || 'other';
      if (!topIds.has(key)) ids.add(key);
    }
    return ids;
  }, [periodRows, topIds]);

  // The bar the filter matches: a named bar, the folded "Other" bar, or none.
  const barSelected = useMemo<string | null>(() => {
    const cats = filter.categories;
    if (cats.length === 0) return null;
    if (cats.length === 1 && topIds.has(cats[0])) return cats[0];
    if (cats.length === foldedIds.size && cats.every((c) => foldedIds.has(c))) return 'other';
    return null;
  }, [filter.categories, topIds, foldedIds]);

  const onBarSelect = (category: string | null) => {
    if (category === null) setFilter((f) => ({ ...f, categories: [] }));
    else if (category === 'other') setFilter((f) => ({ ...f, categories: Array.from(foldedIds) }));
    else setFilter((f) => ({ ...f, categories: [category] }));
  };

  const filterCount = activeFilterCount(filter, { ignoreDate: true });
  const filterText = describeFilter(filter, (c) => categoryMeta(c).label, { ignoreDate: true });
  const clearFilter = () => setFilter(DEFAULT_FILTER);
  const monthCategoryOptions = useMemo(
    () => categoryCounts(monthRows, (r) => r.category || 'other'),
    [monthRows],
  );

  const handleVoid = async (id: string) => {
    try {
      await voidPersonalTransaction(id);
      setRows((prev) => prev.filter((r) => r.id !== id));
      showToast('Removed from personal spending');
    } catch (e) {
      console.error('Failed to void personal transaction:', e);
      showToast('Could not remove this — try again');
    }
  };

  const handleAddFromScreenshot = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      showAlert(
        'Photos access needed',
        'Kinlo needs access to your photos to pick a payment screenshot. Enable it in your device Settings.',
      );
      return;
    }

    // No quality/base64 options here — prepareReceiptImage below does the
    // real downscale+recompress; asking the picker to also compress would
    // only add a second, redundant JPEG re-encode.
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });

    if (result.canceled || !result.assets?.[0]?.uri) return;
    const uri = result.assets[0].uri;

    const autoScan = (await AsyncStorage.getItem(AUTO_SCAN_KEY)) !== 'false';
    const txId = newTransactionId();

    setUploading(true);
    try {
      let base64: string;
      let mimeType: string;
      let uploadUri: string | null = null;
      try {
        const prepared = await prepareReceiptImage(uri);
        ({ base64, mimeType } = prepared);
        uploadUri = prepared.uri;
      } catch (e) {
        console.error('Image compression failed, falling back to original:', e);
        base64 = encodeBase64(new Uint8Array(await new File(uri).arrayBuffer()));
        mimeType = 'image/jpeg';
      }

      // Stash for entry.tsx to scan/preview from immediately, and let the
      // Storage upload (the audit-trail copy) happen in the background
      // rather than blocking navigation on it. Upload straight from the
      // compressed file when there is one — passing base64 instead would
      // make the upload decode it back in JS, blocking this thread right as
      // we navigate.
      stashPendingReceiptImage(txId, base64, mimeType);
      const path = await receiptImagePath(txId);
      // Local-only draft so the screenshot survives a failed scan or leaving
      // the review screen (see lib/receiptDrafts.ts).
      saveReceiptDraft(txId, path, base64, mimeType).catch((e) => console.error('Could not save receipt draft:', e));
      const upload = uploadUri
        ? new File(uploadUri).bytes().then((bytes) => uploadReceiptImageBytes(txId, bytes))
        : uploadReceiptImage(txId, base64);
      registerReceiptUpload(txId, upload);
      upload
        .catch((e) => console.error('Background receipt upload failed:', e))
        .finally(() => {
          // The compressed file on disk was only ever a read source for the
          // upload above — entry.tsx previews from the in-memory stash, not
          // this path. Once the upload settles (success or failure) it's a
          // plaintext payment screenshot with no further purpose.
          if (uploadUri) {
            try { new File(uploadUri).delete(); } catch {}
          }
        });

      router.push({
        pathname: '/finance/entry',
        params: { id: txId, path, autoScan: autoScan ? '1' : '0' },
      });
    } catch (e) {
      console.error('Failed to prepare receipt image:', e);
      showToast('Could not upload that image — try again');
    } finally {
      setUploading(false);
    }
  };

  const handleEnterManually = () => {
    router.push({ pathname: '/finance/entry', params: { id: newTransactionId() } });
  };

  // The home-screen widget opens kinlo://finance?action=scan|manual so one tap
  // lands straight in the picker or the entry form. The param is cleared once
  // handled so tapping the widget again (app still open) fires again.
  useEffect(() => {
    if (action !== 'scan' && action !== 'manual') return;
    router.setParams({ action: undefined });
    if (action === 'scan') handleAddFromScreenshot();
    else handleEnterManually();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action]);

  return (
    <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
      <View className="flex-row items-center justify-between px-5 h-16">
        <AnimatedPressable
          onPress={() => router.back()}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          className="w-10 h-10 items-center justify-center rounded-full"
        >
          <MaterialIcons name="arrow-back" size={22} color="#1c1c19" />
        </AnimatedPressable>
        <Text className="font-headline-md text-lg font-semibold text-on-surface">Personal Spending</Text>
        <View className="flex-row items-center gap-2">
          <AnimatedPressable
            onPress={() => (splitNudge ? closeSplitNudge(true) : setSettingsOpen(true))}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Personal spending settings"
            className="w-10 h-10 items-center justify-center rounded-full"
          >
            <MaterialIcons name="settings" size={22} color="#1c1c19" />
          </AnimatedPressable>
          {/* Mirrors the "Personal" pill on Home — the same toggle, in
              reverse, so this never reads as a dead end back to Profile. */}
          <AnimatedPressable
            onPress={() => router.push('/')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            className="flex-row items-center gap-1.5 pl-2.5 pr-3 h-9 rounded-full bg-secondary-container"
            accessibilityLabel="Split expenses"
          >
            <MaterialIcons name="call-split" size={16} color="#004c22" />
            <Text className="text-primary font-bold text-xs">Split</Text>
          </AnimatedPressable>
        </View>
      </View>

      {splitNudge ? (
        <View className="items-end px-5 mb-2">
          {/* Little arrow pointing up at the gear. */}
          <View
            style={{
              width: 0,
              height: 0,
              marginRight: 112,
              borderLeftWidth: 7,
              borderRightWidth: 7,
              borderBottomWidth: 7,
              borderLeftColor: 'transparent',
              borderRightColor: 'transparent',
              borderBottomColor: '#004c22',
            }}
          />
          <View className="flex-row items-center rounded-2xl pl-3 pr-1" style={{ backgroundColor: '#004c22', maxWidth: 320, minHeight: 44 }}>
            <AnimatedPressable
              onPress={() => closeSplitNudge(true)}
              accessibilityRole="button"
              accessibilityLabel="New setting: count your share of split bills. Opens settings."
              className="flex-1 py-2"
            >
              <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '700' }}>New: count your share of splits</Text>
              <Text style={{ color: '#ffffff', fontSize: 11, opacity: 0.85, marginTop: 1 }}>Off for now. Tap to turn it on in settings.</Text>
            </AnimatedPressable>
            <AnimatedPressable
              onPress={() => closeSplitNudge(false)}
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              hitSlop={8}
              className="w-9 h-9 items-center justify-center"
            >
              <MaterialIcons name="close" size={16} color="#ffffff" />
            </AnimatedPressable>
          </View>
        </View>
      ) : null}

      <OfflineBanner cachedAt={cachedAt} />

      {loadState === 'ready' && refreshFailed && (
        <View className="flex-row items-center justify-between mx-5 mb-2 px-3 py-2 rounded-xl bg-surface-container border border-outline-variant/30">
          <Text className="flex-1 text-xs text-on-surface-variant mr-2">Couldn't refresh — showing what we had</Text>
          <AnimatedPressable onPress={() => load(true)} className="px-3 py-1.5 rounded-lg bg-primary">
            <Text className="text-white font-bold text-xs">Retry</Text>
          </AnimatedPressable>
        </View>
      )}

      <ScrollView
        className="flex-1 px-5"
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {/* Monthly budget: the hero card, or the setup card. A placeholder while
            loading, nothing when the flag is off or the read fails. */}
        <BudgetBlock budget={budget} payments={payments} />
        <SmsPaymentsBlock sms={sms} hidePaymentRows={heroShowsPayments} />

        <View className="flex-row gap-3 mb-6">
          <AnimatedPressable
            onPress={handleEnterManually}
            className="flex-1 flex-row items-center justify-center gap-2 py-3.5 rounded-2xl bg-primary"
          >
            <MaterialIcons name="add" size={18} color="#ffffff" />
            <Text className="text-white font-bold text-sm">Add expense</Text>
          </AnimatedPressable>
          <AnimatedPressable
            onPress={handleAddFromScreenshot}
            disabled={uploading}
            className="flex-1 flex-row items-center justify-center gap-2 py-3.5 rounded-2xl"
            style={{ backgroundColor: 'rgba(0,0,0,0.05)' }}
          >
            <MaterialIcons name="document-scanner" size={18} color="#404940" />
            <Text className="text-on-surface font-bold text-sm">{uploading ? 'Uploading…' : 'Scan screenshot'}</Text>
          </AnimatedPressable>
        </View>

        {drafts.length > 0 && (
          <View className="mb-5 rounded-2xl bg-surface-container border border-outline-variant/30 p-4">
            <Text className="text-sm font-semibold text-on-surface mb-1">Unsaved scans</Text>
            <Text className="text-xs text-on-surface-variant mb-3">
              Saved on this device only. Open one to scan or finish it.
            </Text>
            {drafts.map((d) => (
              <View key={d.id} className="flex-row items-center gap-2 mb-2">
                <AnimatedPressable
                  className="flex-1 flex-row items-center gap-2 min-h-[44px] py-1.5 px-3 rounded-xl bg-surface-container-highest"
                  accessibilityRole="button"
                  accessibilityLabel="Finish scan"
                  onPress={() =>
                    router.push({ pathname: '/finance/entry', params: { id: d.id, path: d.path, autoScan: '0' } })
                  }
                >
                  <MaterialIcons name="receipt-long" size={18} color="#004c22" />
                  <View className="flex-1">
                    <Text className="text-sm text-on-surface" numberOfLines={1}>
                      {scanAgeLabel(d.createdAt)}
                    </Text>
                    <Text className="text-xs text-on-surface-variant" numberOfLines={1}>
                      Tap to finish
                    </Text>
                  </View>
                  <MaterialIcons name="chevron-right" size={18} color="#404940" />
                </AnimatedPressable>
                <AnimatedPressable
                  className="w-11 h-11 rounded-xl items-center justify-center bg-surface-container-highest"
                  accessibilityRole="button"
                  accessibilityLabel="Discard scan"
                  onPress={() =>
                    showAlert('Discard this scan?', "It is saved only on this device and can't be recovered.", [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Discard',
                        style: 'destructive',
                        onPress: async () => {
                          await deleteReceiptDraft(d.id).catch(() => {});
                          setDrafts((prev) => prev.filter((x) => x.id !== d.id));
                        },
                      },
                    ])
                  }
                >
                  <MaterialIcons name="delete-outline" size={18} color="#404940" />
                </AnimatedPressable>
              </View>
            ))}
          </View>
        )}

        {/* Where it went: the period total split by category. Tapping a bar
            filters the expense list below by that category. */}
        {loadState === 'ready' && rows.length > 0 && (
          <View
            className="p-5 rounded-3xl mb-5"
            style={{
              backgroundColor: '#fefdfc',
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.4)',
              shadowColor: '#1c1917',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.05,
              shadowRadius: 12,
              elevation: 2,
            }}
          >
            <View className="flex-row items-center justify-between mb-3">
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text className="font-headline-md text-base font-bold text-on-surface" numberOfLines={1}>Where it went</Text>
                <Text className="text-xs text-on-surface-variant mt-0.5" numberOfLines={1}>Your own spending only</Text>
              </View>
              <View className="flex-row p-1 rounded-2xl self-start" style={{ backgroundColor: 'rgba(0,0,0,0.05)', flexShrink: 0 }}>
                {(['week', 'month', 'all'] as Period[]).map((p) => {
                  const active = period === p;
                  return (
                    <AnimatedPressable
                      key={p}
                      onPress={() => { setPeriod(p); setFilter((f) => ({ ...f, categories: [] })); }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                        borderRadius: 12,
                        backgroundColor: active ? '#caead6' : 'transparent',
                        borderWidth: active ? 1 : 0,
                        borderColor: '#004c22',
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#004c22' : '#707a6f' }}>
                        {p === 'week' ? 'Week' : p === 'month' ? 'Month' : 'All'}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>
            </View>

            <View className="flex-row items-baseline gap-2 mb-4">
              <Text
                className="font-headline-md text-3xl font-bold text-primary"
                style={[tabularNums, { flexShrink: 1 }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
              >
                {money(periodTotal)}
              </Text>
              <Text className="text-xs text-on-surface-variant font-medium">
                {periodRows.length === 0
                  ? 'No expenses'
                  : `personal, ${periodRows.length} expense${periodRows.length === 1 ? '' : 's'}`}
              </Text>
            </View>

            {periodRows.length === 0 ? (
              <Text className="text-sm text-on-surface-variant">No expenses in this period.</Text>
            ) : (
              <CategoryBars rows={categoryShown} selected={barSelected} onSelect={onBarSelect} />
            )}

            {barSelected !== null && (
              <View className="flex-row mt-3">
                <AnimatedPressable
                  onPress={() => onBarSelect(null)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Clear category filter"
                  className="flex-row items-center gap-1 bg-primary/10 rounded-full px-3 py-1.5"
                >
                  <Text className="text-xs font-bold text-primary">{categoryMeta(barSelected).label}</Text>
                  <MaterialIcons name="close" size={12} color="#004c22" />
                </AnimatedPressable>
              </View>
            )}
          </View>
        )}

        {loadState === 'loading' && (
          <View className="gap-2">
            <SkeletonListRow />
            <SkeletonListRow />
            <SkeletonListRow />
          </View>
        )}

        {loadState === 'error' && (
          <View className="items-center py-8 px-6">
            <MaterialIcons name="error-outline" size={40} color="#b91c1c" />
            <Text className="text-on-surface font-bold text-lg mb-1 mt-3">Could not load your spending</Text>
            <Text className="text-on-surface-variant text-center max-w-xs text-sm">
              Check your connection and try again.
            </Text>
            <AnimatedPressable onPress={() => load()} className="mt-5 bg-primary px-6 py-3 rounded-xl">
              <Text className="text-white font-semibold">Try Again</Text>
            </AnimatedPressable>
          </View>
        )}

        {loadState === 'ready' && rows.length === 0 && (
          <View className="items-center py-10 gap-3">
            <View className="w-16 h-16 rounded-full bg-secondary-container items-center justify-center">
              <MaterialIcons name="document-scanner" size={28} color="#004c22" />
            </View>
            <View className="gap-1">
              <Text className="text-base font-bold text-on-surface text-center">No personal expenses yet</Text>
              <Text className="text-sm text-on-surface-variant text-center">
                Scan a payment screenshot and Kinlo will fill in the amount, merchant, and category for you.
              </Text>
            </View>
            <AnimatedPressable
              onPress={handleAddFromScreenshot}
              disabled={uploading}
              className="flex-row items-center gap-2 px-4 py-2.5 rounded-xl bg-primary mt-1"
            >
              <MaterialIcons name="document-scanner" size={16} color="#ffffff" />
              <Text className="text-white font-bold text-xs">{uploading ? 'Uploading…' : 'Scan a payment screenshot'}</Text>
            </AnimatedPressable>
          </View>
        )}

        {loadState === 'ready' && rows.length > 0 && (
          <View className="mb-5">
            <View className="flex-row items-center justify-between mb-2 pl-1">
              <View className="flex-1 flex-row items-baseline gap-2 pr-2">
                <Text className="font-bold text-base text-on-surface">This month</Text>
                <Text className="text-xs text-on-surface-variant">
                  {`${matchingRows.length} expense${matchingRows.length === 1 ? '' : 's'}`}
                </Text>
              </View>
              <AnimatedPressable
                onPress={() => setFilterOpen(true)}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel="Filter and sort"
                className="w-11 h-11 items-center justify-center rounded-full"
              >
                <MaterialIcons name="tune" size={22} color="#1c1c19" />
                {filterCount > 0 && (
                  <View
                    style={{
                      position: 'absolute',
                      top: 4,
                      right: 2,
                      minWidth: 16,
                      height: 16,
                      borderRadius: 8,
                      paddingHorizontal: 3,
                      backgroundColor: '#004c22',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ color: '#ffffff', fontSize: 10, fontWeight: '700' }}>{filterCount}</Text>
                  </View>
                )}
              </AnimatedPressable>
            </View>

            {filterCount > 0 && (
              <View className="flex-row items-center justify-between mb-2 pl-1">
                <Text className="flex-1 text-xs text-on-surface-variant mr-2" numberOfLines={2}>
                  {filterText}
                </Text>
                <AnimatedPressable
                  onPress={clearFilter}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Clear filters"
                  className="px-2 py-1"
                >
                  <Text className="text-xs font-bold text-primary">Clear</Text>
                </AnimatedPressable>
              </View>
            )}

            {monthRows.length === 0 ? (
              <View className="p-4 rounded-2xl bg-surface-container border border-outline-variant/30">
                <Text className="text-sm text-on-surface-variant">No expenses this month yet.</Text>
              </View>
            ) : matchingRows.length === 0 ? (
              <View className="p-4 rounded-2xl bg-surface-container border border-outline-variant/30 items-start gap-3">
                <Text className="text-sm text-on-surface-variant">Nothing matches this filter.</Text>
                <AnimatedPressable
                  onPress={clearFilter}
                  accessibilityRole="button"
                  accessibilityLabel="Clear filters"
                  className="px-4 py-2 rounded-xl bg-primary"
                >
                  <Text className="text-white font-bold text-xs">Clear</Text>
                </AnimatedPressable>
              </View>
            ) : (
              shownRows.map((row, index) => (
                <PersonalExpenseRow
                  key={row.id}
                  row={row}
                  index={index}
                  autoIds={autoIds}
                  onOpen={(id) => router.push(`/finance/${id}`)}
                  onVoid={handleVoid}
                />
              ))
            )}

            {matchingRows.length > shownRows.length && (
              <Text className="text-xs text-on-surface-variant mt-1 mb-2 pl-1">
                {`Showing ${shownRows.length} of ${matchingRows.length} this month`}
              </Text>
            )}

            <AnimatedPressable
              onPress={() => router.push('/finance/history' as any)}
              accessibilityRole="button"
              accessibilityLabel="See all expenses"
              className="flex-row items-center justify-center py-3.5 rounded-2xl mt-2"
              style={{ backgroundColor: 'rgba(0,0,0,0.05)' }}
            >
              <Text className="text-on-surface font-bold text-sm">See all expenses</Text>
            </AnimatedPressable>
          </View>
        )}
      </ScrollView>

      <PersonalSettingsSheet
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        sms={sms}
        budget={budget}
      />

      <ExpenseFilterSheet
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        value={filter}
        onApply={setFilter}
        showDate={false}
        title="Filter and sort this month"
        categoryOptions={monthCategoryOptions}
      />
    </SafeAreaView>
  );
}
