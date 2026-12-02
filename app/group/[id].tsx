import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, ScrollView, Modal, TextInput, RefreshControl } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { Avatar } from '../../components/Avatar';
import { Skeleton, SkeletonListRow } from '../../components/Skeleton';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { AnimatedListItem } from '../../components/AnimatedListItem';
import { SwipeableRow } from '../../components/SwipeableRow';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { useGlobalBalances } from '../../context/GlobalBalancesContext';
import { useToast } from '../../components/Toast';
import { useAlert } from '../../components/AppAlert';
import { dispatchPushNotification } from '../../lib/pushDispatcher';
import {
  fetchGroupMembers,
  addGroupMembers,
  removeGroupMember,
  renameGroup,
  GroupMember,
} from '../../lib/groups';
import { getRelatedUsers } from '../../lib/friendFetcher';
import { fetchBalanceMap } from '../../lib/balances';
import { readCache, writeCache, isLikelyNetworkError } from '../../lib/offlineCache';
import { OfflineBanner } from '../../components/OfflineBanner';
import { formatINR, tabularNums } from '../../lib/format';
import GroupInviteModal from '../../components/GroupInviteModal';
import { friendlyError, logError } from '../../lib/friendlyError';
import { getSessionUser } from '../../lib/currentUser';
import { HISTORY_PAGE_SIZE, selectByIds } from '../../lib/historyPaging';

// DB-native category ids, matching the `category` column values this screen
// already maps to labels below — not create.tsx's own UI ids (which get
// translated to these before saving), so no second translation layer here.
const EDIT_CATEGORIES: { id: string; icon: string; label: string }[] = [
  { id: 'trip', icon: 'flight', label: 'Travel' },
  { id: 'food', icon: 'restaurant', label: 'Food' },
  { id: 'home', icon: 'home', label: 'Home' },
  { id: 'other', icon: 'category', label: 'Other' },
];
// The ledger is computed in Postgres now (recalculate_group_settlements); this
// screen only renders what the database stores.
export interface SimplifiedTransfer {
  fromId: string;
  fromName: string;
  fromAvatarUrl?: string;
  toId: string;
  toName: string;
  toAvatarUrl?: string;
  amount: number;
}

interface Transaction {
  id: string;
  description: string;
  totalAmount: number;
  share: number; // Positive = You are owed, Negative = You owe
  paidBy: string;
  paidByUserId: string; // Actual UUID of the payer
  addedBy: string; // 'You' or other names
  time: string;
  icon: string;
  timestamp: number; // Unix Epoch timestamp (ms)
  status?: string;
  /** 'expense' or 'settlement' — settlements are payments, not new charges. */
  type?: string;
  /** The current user's own share_amount on this row (0 if not in the split). */
  myShare?: number;
}

const GROUP_TX_SELECT = `
  id,
  amount,
  description,
  category,
  paid_by,
  created_at,
  status,
  type,
  transaction_splits (user_id, share_amount)
`;

// Every expense in the circle, just the columns the spend totals need. Read in
// blocks of 1000 so PostgREST's default row cap can never silently cut the
// totals short.
async function fetchGroupSpendRows(
  supabase: any,
  groupId: string,
): Promise<{ rows: any[]; error: { message: string } | null }> {
  const PAGE = 1000;
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select('amount, paid_by, status, type, transaction_splits (user_id, share_amount)')
      .eq('group_id', groupId)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) return { rows, error };
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return { rows, error: null };
}

function formatGroupTx(t: any, currentUserId: string, payerNames: Record<string, string>): Transaction {
    const isPayerMe = t.paid_by === currentUserId;
    const splits = t.transaction_splits || [];
    
    // Share calculation
    let shareAmt = 0;
    const mySplit = splits.find((s: any) => s.user_id === currentUserId);
    const myShareAmount = mySplit ? Number(mySplit.share_amount) : 0;
    
    if (isPayerMe) {
      const othersSplits = splits.filter((s: any) => s.user_id !== currentUserId);
      shareAmt = othersSplits.reduce((sum: number, s: any) => sum + Number(s.share_amount), 0);
    } else {
      shareAmt = -myShareAmount;
    }

    const categoryIcons: Record<string, string> = {
      'food': 'restaurant',
      'travel': 'flight',
      'home': 'home',
      'other': 'receipt-long'
    };
    const isSettlement = (t as any).type === 'settlement';
    const payerDisplayName = isPayerMe ? 'You' : (payerNames[t.paid_by] || 'Friend');

    return {
      id: t.id,
      description: t.description,
      totalAmount: Number(t.amount),
      share: shareAmt,
      myShare: myShareAmount,
      paidBy: payerDisplayName,
      paidByUserId: t.paid_by,
      addedBy: payerDisplayName,
      time: new Date(t.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      icon: isSettlement ? 'payments' : (categoryIcons[t.category] || 'receipt-long'),
      timestamp: new Date(t.created_at).getTime(),
      status: t.status,
      type: (t as any).type || 'expense'
    };
}

interface GroupData {
  title: string;
  categoryLabel: string;
  /** Raw DB category id (trip/food/home/other) — categoryLabel is derived from this. */
  category: string;
  memberCount: number;
  totalSpend: number;
  userBalance: number; // Positive = Owed, Negative = Owe, 0 = Settled
  spentByYou: number;
  yourShare: number;
  transactions: Transaction[];
  /** null/undefined = live. An ISO timestamp = this is a cached fallback. */
  cachedAt?: string | null;
}


const ONE_DAY = 24 * 60 * 60 * 1000;


type TimelineFilter = '30days' | '6months' | '1year' | 'all';

// One history row. Memoized so paging in more rows or an unrelated state
// change does not re-render every row already on screen.
const GroupTxRow = React.memo(function GroupTxRow({
  tx,
  index,
  onDelete,
  onPress,
}: {
  tx: Transaction;
  index: number;
  onDelete: (tx: Transaction) => void;
  onPress: (tx: Transaction) => void;
}) {
  const isVoided = tx.status === 'voided';
  const isSettlementRow = tx.type === 'settlement';
  // A settlement is money changing hands, not a new charge.
  // Describing it as "you are owed" / "you owe" made settling
  // look like it had created another debt.
  const shareText = isVoided
    ? 'Voided'
    : isSettlementRow
      ? 'Settled up'
      : (tx.share > 0 ? `You are owed ${formatINR(tx.share)}` : tx.share < 0 ? `You owe ${formatINR(Math.abs(tx.share))}` : 'Settled');
  const isYouPaid = tx.paidBy === 'You';
  

  return (
    <AnimatedListItem index={index}>
    <SwipeableRow
      onDelete={() => onDelete(tx)}
      disabled={isVoided}
      confirmTitle="Void this expense?"
      // Deliberately covers both outcomes: handleDeleteTx only
      // voids when you added the expense, and otherwise sends a
      // request to whoever did. Promising "balances update, this
      // cannot be undone" would be false on that second path.
      confirmMessage="If you added this, it will be voided and balances updated for everyone. If someone else did, they'll be asked to approve."
      confirmLabel="Continue"
    >
    <AnimatedPressable
      onPress={() => !isVoided && onPress(tx)}
      className={`p-5 rounded-2xl flex-row items-center justify-between ${isVoided ? 'opacity-50' : ''}`}
      style={{
        backgroundColor: '#fefdfc',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.35)',
        shadowColor: '#1c1917',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 1,
        marginBottom: 16
      }}
    >
      <View className="flex-row items-center gap-4 flex-1">
        <View className={`w-12 h-12 bg-surface-container rounded-xl items-center justify-center ${isVoided ? 'bg-outline-variant/30' : ''}`}>
          <MaterialIcons name={tx.icon as any} size={24} color={isVoided ? "#9ca3af" : "#004c22"} />
        </View>
        <View className="flex-1 mr-2">
          <Text className={`font-body-md font-semibold text-base ${isVoided ? 'text-outline line-through' : 'text-on-background'}`} numberOfLines={1}>
            {isSettlementRow
              ? (isYouPaid ? 'You made a payment' : `${tx.paidBy.split(' ')[0]} made a payment`)
              : tx.description}
          </Text>
          <Text className="font-label-sm text-xs text-on-surface-variant mt-1" numberOfLines={1}>
            {isSettlementRow ? `Payment • ${tx.time}` : `${tx.time} • Paid by ${tx.paidBy}`}
            {!isSettlementRow && tx.status === 'settled' && ' • '}
            {!isSettlementRow && tx.status === 'settled' && (
              <Text className="text-primary font-bold">Settled</Text>
            )}
            {isVoided && ' • '}
            {isVoided && (
              <Text className="text-error font-bold tracking-tight">Voided by {tx.addedBy}</Text>
            )}
          </Text>
        </View>
      </View>
      <View className="items-end justify-center">
        <Text style={tabularNums} className={`font-body-md font-bold text-base ${
          isVoided ? 'text-outline' : (isSettlementRow ? 'text-on-background' : tx.share > 0 ? 'text-primary' : tx.share < 0 ? 'text-error' : 'text-on-background')
        }`}>{formatINR(tx.totalAmount)}</Text>
        <Text style={tabularNums} className={`font-label-sm text-xs mt-1 font-semibold ${
          isVoided ? 'text-outline' : (isSettlementRow ? 'text-primary' : tx.share > 0 ? 'text-primary' : tx.share < 0 ? 'text-error' : 'text-on-surface-variant')
        }`}>
          {shareText}
        </Text>
      </View>
    </AnimatedPressable>
    </SwipeableRow>
    </AnimatedListItem>
  );
});

export default function GroupDetailScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams();
  const { refreshBalances } = useGlobalBalances();
  const { id } = params; // e.g. 'euro-trip-24'

  const groupId = id as string;

  // Group Details with dynamic updates
  const [groupsData, setGroupsData] = useState<Record<string, GroupData>>({});
  const [timeline, setTimeline] = useState<TimelineFilter>('1year');
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);

  const [settlements, setSettlements] = useState<SimplifiedTransfer[]>([]);

  // This screen rendered its fallback group object while loading, so an
  // unfinished fetch looked identical to a group with no expenses.
  const [txLoading, setTxLoading] = useState(true);
  // This screen had no error state at all before — a failed fetch left
  // txLoading false and the fallback (empty, ₹0) group object rendered
  // silently, indistinguishable from a group with genuinely nothing in it.
  const [txError, setTxError] = useState<string | null>(null);
  // True once a load has succeeded (or fell back to cache). Separates "never
  // loaded" from "loaded, a later refresh failed" so a failed refresh keeps the
  // data on screen, and "no expenses" / "settled" only ever follow a real load.
  const [loadedOnce, setLoadedOnce] = useState(false);
  // Bumping this changes the focus callback below, which re-runs the existing
  // fetch — retry and pull-to-refresh reuse it rather than duplicating it.
  const [reloadTick, setReloadTick] = useState(0);

  // Gates the header title. Without this, the very first render always used
  // the fallback below — which, absent a route param, derived a "title" by
  // splitting the raw group UUID on hyphens. Now the header shows a skeleton
  // instead of that garbled string until the real row loads.
  const [titleReady, setTitleReady] = useState(!!params.title);
  const [isSettleSheetOpen, setIsSettleSheetOpen] = useState(false);

  // Whether this group settles up by the fewest transfers, or keeps each debt
  // with the person it arose from. The setting belongs to the group rather than
  // the viewer — the two modes disagree about who pays whom, so two members on
  // different settings would settle inconsistently.
  const [simplifyDebts, setSimplifyDebts] = useState(true);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  // Overall (all scopes) net per other user, from the shared engine. null until
  // loaded or if it failed: the "Overall ..." notes then simply do not render.
  const [overallMap, setOverallMap] = useState<Record<string, number> | null>(null);

  // Collaborative Permission state machines
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [isActionSheetOpen, setIsActionSheetOpen] = useState(false);
  const [isRequestPopupOpen, setIsRequestPopupOpen] = useState(false);

  // Group settings: rename, category, member list, add/remove.
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [isSettingsSheetOpen, setIsSettingsSheetOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('other');
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const [isAddMembersSheetOpen, setIsAddMembersSheetOpen] = useState(false);
  const [addMemberSearch, setAddMemberSearch] = useState('');
  const [addMemberCandidates, setAddMemberCandidates] = useState<
    { id: string; name: string; avatar: string; initials: string }[]
  >([]);
  const [selectedNewMemberIds, setSelectedNewMemberIds] = useState<string[]>([]);
  const [isAddingMembers, setIsAddingMembers] = useState(false);
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  // "Show more" for the history list: how many rows are loaded, and the names
  // already resolved for them.
  const [hasMoreTxs, setHasMoreTxs] = useState(false);
  const [loadingMoreTxs, setLoadingMoreTxs] = useState(false);
  const loadedTxCount = React.useRef(0);
  // Bumped by every focus load; a Show more that started before it is discarded.
  const loadGeneration = React.useRef(0);
  const loadingMoreRef = React.useRef(false);
  const payerNamesRef = React.useRef<Record<string, string>>({});

  // Own effect rather than folded into fetchLiveGroupData below — this also
  // needs to be callable on its own after an add/remove, without re-running
  // the whole transaction fetch. Doubles as the fix for the header's "• N
  // Members" count, which was a stale route param and never this screen's
  // own live data before.
  const loadMembers = useCallback(async () => {
    const cacheKey = `groupMembers.${groupId}`;
    try {
      const list = await fetchGroupMembers(groupId);
      setMembers(list);
      await writeCache(cacheKey, list);
      setGroupsData(prev => {
        const base = prev[groupId];
        if (!base) return prev;
        return { ...prev, [groupId]: { ...base, memberCount: list.length } };
      });
    } catch (e) {
      console.error('Failed to load group members:', e);
      const cached = isLikelyNetworkError(e) ? await readCache<GroupMember[]>(cacheKey) : null;
      if (cached) {
        setMembers(cached.data);
        setGroupsData(prev => {
          const base = prev[groupId];
          if (!base) return prev;
          return { ...prev, [groupId]: { ...base, memberCount: cached.data.length } };
        });
      }
    }
  }, [groupId]);

  // Load real transactions and simplified settlements from Supabase for this group
  // Uses useFocusEffect so data refreshes when navigating back from settle-up
  useFocusEffect(
    useCallback(() => {
      async function fetchLiveGroupData() {
        loadGeneration.current += 1;
        try {
          const { supabase } = await import('../../lib/supabase');
          const { data: authData } = await getSessionUser();
          const currentUserId = authData?.user?.id;
          if (!currentUserId) {
            throw new Error('You appear to be signed out. Sign in again to see this circle.');
          }
          setUserId(currentUserId);

          // This screen used to never read its own groups row — the heading
          // came from route params, and navigating here without them (the
          // normal case, from the Groups tab) fell back to deriving a title
          // from the raw UUID, split on hyphens and title-cased. That reads
          // as an id because it is one. Reading the real row fixes it.
          const groupCategoryLabels: Record<string, string> = {
            trip: 'Travel',
            home: 'Home',
            food: 'Food',
          };

          // Independent reads run together. Only the newest page of expenses
          // is fetched for the list; the spend totals come from a separate
          // lightweight read of every live row, so paging never changes them.
          // The balance comes from the ledger (below), not from either list.
          // Read the settlements the database actually stores, rather than
          // recomputing them here with a second (float-based) algorithm. The
          // ledger is written atomically by recalculate_group_settlements();
          // recomputing locally is what let the screen and the database show
          // different numbers for the same group.
          const [groupRes, txRes, ledgerRes, totalsRes] = await Promise.all([
            supabase
              .from('groups')
              .select('title, category, simplify_debts')
              .eq('id', groupId)
              .maybeSingle(),
            // One extra row tells us whether "Show more" has anything to load.
            supabase
              .from('transactions')
              .select(GROUP_TX_SELECT)
              .eq('group_id', groupId)
              .order('created_at', { ascending: false })
              .order('id')
              .range(0, HISTORY_PAGE_SIZE),
            supabase
              .from('simplified_settlements')
              .select('debtor_id, creditor_id, amount')
              .eq('group_id', groupId),
            fetchGroupSpendRows(supabase, groupId),
          ]);

          const groupRow = groupRes.data;
          if (groupRow) {
            setSimplifyDebts(groupRow.simplify_debts !== false);
            setGroupsData(prev => ({
              ...prev,
              [groupId]: {
                ...(prev[groupId] || group),
                title: groupRow.title,
                category: groupRow.category || 'other',
                categoryLabel: groupCategoryLabels[groupRow.category] || 'Other',
              },
            }));
          }

          if (txRes.error) {
            throw new Error(txRes.error.message);
          }
          if (ledgerRes.error) throw ledgerRes.error;
          if (totalsRes.error) throw new Error(totalsRes.error.message);

          const allRows = txRes.data ?? [];
          const txs = allRows.slice(0, HISTORY_PAGE_SIZE);
          setHasMoreTxs(allRows.length > HISTORY_PAGE_SIZE);
          loadedTxCount.current = txs.length;
          loadGeneration.current += 1;
          const ledger = ledgerRes.data;

          // One name lookup for the payers on screen and everyone in the
          // ledger (used to be three separate queries, one after another).
          const nameIds = new Set<string>();
          for (const t of txs) {
            if (t.paid_by !== currentUserId) nameIds.add(t.paid_by);
          }
          for (const row of ledger ?? []) {
            nameIds.add(row.debtor_id);
            nameIds.add(row.creditor_id);
          }
          const names: Record<string, string> = {};
          if (nameIds.size > 0) {
            const usersData = await selectByIds<any>(supabase, 'users', 'id, full_name', [...nameIds]);
            for (const u of usersData) {
              names[u.id] = u.full_name || 'Friend';
            }
          }
          payerNamesRef.current = names;

          const formatted: Transaction[] = txs.map(t => formatGroupTx(t, currentUserId, names));

          // Update state
          setGroupsData(prev => {
            const baseGroup = prev[groupId] || group;

            // Spend totals count live expenses only. Voided rows are fetched
            // on purpose — the list renders them struck through — but they
            // must not reach any figure. Settlements are money moving between
            // members rather than new spending, so they are excluded too.
            //
            // The query above has no status filter, and this loop used to
            // have none either: every voided expense stayed in the totals.
            // Totals cover every live row, not just the page on screen.
            let totalGroupSpend = 0, spentByYou = 0, yourShare = 0;
            for (const r of totalsRes.rows) {
              if (r.status === 'voided' || r.type === 'settlement') continue;
              totalGroupSpend += Number(r.amount);
              if (r.paid_by === currentUserId) spentByYou += Number(r.amount);
              // Your own portion of each live expense, from transaction_splits.
              const mine = (r.transaction_splits || []).find((sp: any) => sp.user_id === currentUserId);
              yourShare += mine ? Number(mine.share_amount) : 0;
            }
            // Newest first — same omission as the friend screen had.
            const allTxs = [...formatted].sort((a, b) => b.timestamp - a.timestamp);

            return {
              ...prev,
              [groupId]: {
                ...baseGroup,
                transactions: allTxs,
                totalSpend: totalGroupSpend,
                spentByYou: spentByYou,
                yourShare: yourShare,
                cachedAt: null,
                // userBalance is set from the ledger below. It is
                // deliberately not computed here — see the comment at the
                // ledger read.
              }
            };
          });

          const nameFor = (uid: string) =>
            uid === currentUserId ? 'You' : (names[uid] || 'Friend');

          const dynamicSettlements: SimplifiedTransfer[] = (ledger ?? []).map(row => ({
            fromId: row.debtor_id,
            fromName: nameFor(row.debtor_id),
            toId: row.creditor_id,
            toName: nameFor(row.creditor_id),
            amount: Number(row.amount) || 0,
          }));

          setSettlements(dynamicSettlements);

          // Display-only: the total with each person across every scope, so a
          // circle row can say when it differs from the friend page. Fails soft.
          try {
            setOverallMap(await fetchBalanceMap(currentUserId));
          } catch {
            setOverallMap(null);
          }

          // Your position in this group comes from the ledger, and only from
          // the ledger.
          //
          // It used to be re-derived here by summing every transaction row
          // this screen had fetched — with no status filter, so a voided
          // expense stayed in "You are owed" indefinitely while Home and
          // Friends, which read simplified_settlements, showed the corrected
          // figure. The same group, two screens, two numbers. It was also the
          // only balance in the app not coming from the shared engine, which
          // lib/balances.ts explicitly exists to prevent.
          //
          // simplified_settlements is written atomically by the recalculate /
          // admin_rebuild functions and already excludes voided rows, so
          // reading it is both correct and consistent by construction.
          let myGroupBalance = 0;
          for (const row of ledger ?? []) {
            const amt = Number(row.amount) || 0;
            if (row.creditor_id === currentUserId) myGroupBalance += amt;
            else if (row.debtor_id === currentUserId) myGroupBalance -= amt;
          }

          setGroupsData(prev => {
            const baseGroup = prev[groupId];
            if (!baseGroup) return prev;
            return {
              ...prev,
              [groupId]: {
                ...baseGroup,
                userBalance: myGroupBalance, cachedAt: null,
              }
            };
          });

          // Cache the fully-assembled group (title, spend figures,
          // transactions, balance) now that every stage above has
          // succeeded — read back via a pass-through updater since state
          // set above is applied asynchronously and this needs the merged
          // result, not a stale closure over an earlier partial version.
          setGroupsData(prev => {
            const finalGroup = prev[groupId];
            if (finalGroup) void writeCache(`groupDetail.${groupId}`, { ...finalGroup, cachedAt: null });
            return prev;
          });
          setTxError(null);
          setLoadedOnce(true);
        } catch (err: any) {
          console.error('Error loading dynamic group data:', err);
          const cached = isLikelyNetworkError(err)
            ? await readCache<GroupData>(`groupDetail.${groupId}`)
            : null;
          if (cached) {
            setGroupsData(prev => ({
              ...prev,
              [groupId]: { ...cached.data, cachedAt: cached.cachedAt },
            }));
            setHasMoreTxs(false);
            setTxError(null);
            setLoadedOnce(true);
          } else {
            logError('group', err);
            setTxError(friendlyError(err, 'Could not load this circle.'));
          }
        } finally {
          // In `finally` so a failed load stops showing placeholders — a
          // skeleton that never resolves is worse than an empty state.
          setTxLoading(false);
          setTitleReady(true);
        }
      }

      fetchLiveGroupData();
      loadMembers();
    }, [groupId, loadMembers, reloadTick])
  );

  // Secondary line under a circle row that involves the viewer. circleSigned is
  // positive when they owe you in this circle, negative when you owe them.
  // Returns null when the overall figure matches this circle's (within Rs 1).
  const overallNote = (otherId: string, otherName: string, circleSigned: number): string | null => {
    if (!overallMap) return null;
    const overall = overallMap[otherId] ?? 0;
    if (Math.abs(overall - circleSigned) < 1) return null;
    const first = (otherName || '').split(' ')[0] || 'them';
    if (Math.abs(overall) < 1) return 'Overall you two are settled';
    return overall > 0
      ? `Overall ${first} owes you ${formatINR(overall)}`
      : `Overall you owe ${first} ${formatINR(Math.abs(overall))}`;
  };

  // What to show as the amount on a viewer row, so nobody pays the circle
  // figure when they owe that person less overall (the rest is offset by what
  // is owed the other way outside this circle). circleSigned as above.
  //  - overall smaller, same direction: show the overall amount, circle amount
  //    as a caption, and prefill settle-up with the overall amount.
  //  - overall larger, same direction: circle amount stays (only this much can
  //    be settled here), overall as a caption.
  //  - otherwise (unknown, equal, settled or opposite): circle amount only.
  const payView = (otherId: string, circleSigned: number): { amount: number; caption: string | null; suggested: number } => {
    const circleAmt = Math.abs(circleSigned);
    const plain = { amount: circleAmt, caption: null, suggested: circleAmt };
    if (!overallMap) return plain;
    const overall = overallMap[otherId] ?? 0;
    if (Math.abs(overall - circleSigned) < 1) return plain;
    const sameDirection = Math.abs(overall) >= 1 && (overall > 0) === (circleSigned > 0);
    if (!sameDirection) return plain;
    const overallAmt = Math.abs(overall);
    if (overallAmt < circleAmt) {
      return { amount: overallAmt, caption: `${formatINR(circleAmt)} in this circle`, suggested: overallAmt };
    }
    return { amount: circleAmt, caption: `${formatINR(overallAmt)} overall`, suggested: circleAmt };
  };

  const { showToast: triggerToast } = useToast();
  const { showAlert } = useAlert();

  // Row handlers close over screen state, so rows get stable wrappers that
  // call the latest versions; this is what lets GroupTxRow stay memoized.
  const rowHandlers = React.useRef({ onDelete: (_tx: Transaction) => {}, onPress: (_tx: Transaction) => {} });
  const onRowDelete = React.useCallback((tx: Transaction) => rowHandlers.current.onDelete(tx), []);
  const onRowPress = React.useCallback((tx: Transaction) => rowHandlers.current.onPress(tx), []);

  const loadMoreTxs = async () => {
    if (loadingMoreRef.current || !userId) return;
    loadingMoreRef.current = true;
    const generation = loadGeneration.current;
    setLoadingMoreTxs(true);
    try {
      const { supabase } = await import('../../lib/supabase');
      const from = loadedTxCount.current;
      const { data, error } = await supabase
        .from('transactions')
        .select(GROUP_TX_SELECT)
        .eq('group_id', groupId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, from + HISTORY_PAGE_SIZE);
      if (error) throw new Error(error.message);
      const rows = data ?? [];
      const page = rows.slice(0, HISTORY_PAGE_SIZE);

      // Names for payers not resolved yet.
      const missing = [...new Set(page.map(t => t.paid_by as string))]
        .filter(id => id !== userId && !(id in payerNamesRef.current));
      if (missing.length > 0) {
        const users = await selectByIds<any>(supabase, 'users', 'id, full_name', missing);
        for (const u of users) payerNamesRef.current[u.id] = u.full_name || 'Friend';
      }

      // A focus reload replaced the list while this was loading.
      if (generation !== loadGeneration.current) return;

      const formatted = page.map(t => formatGroupTx(t, userId, payerNamesRef.current));
      loadedTxCount.current = from + page.length;
      setHasMoreTxs(rows.length > HISTORY_PAGE_SIZE);
      setGroupsData(prev => {
        const base = prev[groupId];
        if (!base) return prev;
        const have = new Set(base.transactions.map(t => t.id));
        const merged = [...base.transactions, ...formatted.filter(t => !have.has(t.id))];
        return { ...prev, [groupId]: { ...base, transactions: merged.sort((a, b) => b.timestamp - a.timestamp) } };
      });
    } catch (err) {
      console.warn('Could not load older expenses:', err);
      triggerToast('Could not load older expenses.');
    } finally {
      loadingMoreRef.current = false;
      setLoadingMoreTxs(false);
    }
  };

  // Resolve active group details
  let group = groupsData[groupId];
  if (!group) {
    // No UUID-derived guess here — a wrong-looking name is worse than none.
    // The header renders a skeleton instead of this until titleReady.
    const title = (params.title as string) || '';
    const categoryLabel = (params.categoryLabel as string) || 'Other';
    const memberCount = parseInt(params.memberCount as string || '4');
    group = {
      title,
      categoryLabel,
      category: 'other',
      memberCount,
      totalSpend: 0,
      userBalance: 0,
      spentByYou: 0,
      yourShare: 0,
      transactions: []
    };
  }

  const retryLoad = () => {
    setTxError(null);
    setTxLoading(true);
    setReloadTick(t => t + 1);
  };
  // Balance/totals are unknown until a load succeeds; the fallback group object
  // holds zeros that would otherwise read as "Circle settled" / ₹0.00.
  const dataUnknown = !loadedOnce && (txLoading || !!txError);

  // GRP-01: transfers that involve the viewer, for the balance card's
  // "who do I pay / who pays me" rows. Same predicate as the settle sheet.
  const myTransfers = !dataUnknown && userId
    ? settlements.filter(s => s.fromId === userId || s.toId === userId)
    : [];

  // Headline: the sum of what the rows below actually ask for (each capped at
  // the overall amount with that person, see payView). null when it matches
  // the circle's own figure or the overall map is not loaded.
  const headlineAdjusted = (() => {
    if (!overallMap || myTransfers.length === 0) return null;
    let sum = 0;
    for (const s of myTransfers) {
      const paying = s.fromId === userId;
      const pv = payView(paying ? s.toId : s.fromId, paying ? -s.amount : s.amount);
      sum += paying ? -pv.amount : pv.amount;
    }
    if (Math.abs(sum - group.userBalance) < 1 || Math.abs(sum) < 0.005) return null;
    return sum;
  })();
  const shownBalance = headlineAdjusted ?? group.userBalance;

  const handleAddExpense = () => {
    // Navigate to expense amount setting pass selected group info
    router.push({
      pathname: '/expense/amount',
      params: {
        groupId: groupId,
        groupName: group.title
      }
    });
  };

  const handleSaveSettings = async () => {
    if (!editTitle.trim()) return;
    setIsSavingSettings(true);
    try {
      await renameGroup({ groupId, title: editTitle.trim(), category: editCategory });
      setGroupsData(prev => {
        const base = prev[groupId] || group;
        const label = EDIT_CATEGORIES.find(c => c.id === editCategory)?.label || 'Other';
        return {
          ...prev,
          [groupId]: { ...base, title: editTitle.trim(), category: editCategory, categoryLabel: label },
        };
      });
      triggerToast('Circle updated');
      setIsSettingsSheetOpen(false);
    } catch (e: any) {
      // Plain client write, not a crafted RPC message — could be a raw RLS
      // or constraint error. Log it, don't show it.
      console.error('Failed to rename group:', e?.message);
      triggerToast('Could not update this circle. Please try again.');
    } finally {
      setIsSavingSettings(false);
    }
  };

  // Positive = owed to them, negative = they owe, within this group. Read
  // from `settlements` — the same simplified_settlements rows userBalance is
  // computed from above, not a second calculation of it.
  const getMemberNetBalance = (memberId: string): number => {
    let net = 0;
    for (const s of settlements) {
      if (s.toId === memberId) net += s.amount;
      if (s.fromId === memberId) net -= s.amount;
    }
    return net;
  };

  // GRP-09: per-member net balance for the People strip on the main screen.
  // Uses getMemberNetBalance above (the same ledger-based helper the settings
  // remove guard uses) and formats with formatINR's default decimals, so these
  // figures match the balance card exactly.
  // Empty while balance data is unknown, when served from cache (the cache
  // holds no ledger rows, so per-member figures would wrongly read "Settled"),
  // or when the circle has fewer than two members.
  const peopleRows = !dataUnknown && !group.cachedAt && members.length >= 2
    ? members
        .map(m => {
          const firstName = (m.fullName || '').trim().split(/\s+/)[0] || 'Friend';
          return {
            userId: m.userId,
            name: m.userId === userId ? 'You' : firstName,
            initial: (m.fullName || '?').trim().charAt(0).toUpperCase() || '?',
            avatarUrl: m.avatarUrl,
            net: getMemberNetBalance(m.userId),
          };
        })
        .sort((a, b) => Math.abs(b.net) - Math.abs(a.net))
    : [];

  // The database already refuses this (0029's trigger, on the DELETE itself,
  // no matter who asks) — but finding that out only after tapping Remove or
  // Leave, as a raw rejection, isn't a warning. Checking first and saying so
  // upfront is the actual ask; the trigger stays as the real enforcement
  // underneath it, in case the balance changes between this check and the
  // confirm.
  const describeOutstanding = (net: number) =>
    net > 0
      ? `owed ${formatINR(net)} in this circle`
      : `owes ${formatINR(Math.abs(net))} in this circle`;

  const handleRemoveMember = (memberId: string, memberName: string) => {
    const net = getMemberNetBalance(memberId);
    if (Math.abs(net) > 0.005) {
      showAlert(
        'Settle up first',
        `${memberName} is still ${describeOutstanding(net)}. Everyone needs to be settled up with the whole circle before they can be removed.`,
        [{ text: 'OK' }]
      );
      return;
    }

    showAlert(
      'Remove member?',
      `Remove ${memberName} from this circle?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setRemovingMemberId(memberId);
            try {
              await removeGroupMember({ groupId, memberId });
              await loadMembers();
              triggerToast(`${memberName} removed from the circle`);
            } catch (e: any) {
              logError('group', e);
              triggerToast(friendlyError(e, 'Could not remove this member.'));
            } finally {
              setRemovingMemberId(null);
            }
          },
        },
      ]
    );
  };

  const handleLeaveGroup = () => {
    if (!userId) return;
    const net = getMemberNetBalance(userId);
    if (Math.abs(net) > 0.005) {
      showAlert(
        'Settle up first',
        `You're still ${describeOutstanding(net)}. Settle up with everyone in the circle before you can leave.`,
        [
          { text: 'OK' },
          {
            text: 'Settle Up',
            onPress: () => {
              setIsSettingsSheetOpen(false);
              setIsSettleSheetOpen(true);
            },
          },
        ]
      );
      return;
    }

    showAlert(
      'Leave this circle?',
      'You will no longer see this circle or its expenses.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: async () => {
            try {
              await removeGroupMember({ groupId, memberId: userId });
              setIsSettingsSheetOpen(false);
              triggerToast('You left the circle');
              router.replace('/groups');
            } catch (e: any) {
              logError('group', e);
              triggerToast(friendlyError(e, 'Could not leave this circle.'));
            }
          },
        },
      ]
    );
  };

  const loadAddMemberCandidates = useCallback(async () => {
    try {
      const users = await getRelatedUsers(userId || '', 'id, full_name, avatar_url');
      const existingIds = new Set(members.map(m => m.userId));
      setAddMemberCandidates(
        (users || [])
          .filter((u: any) => !existingIds.has(u.id))
          .map((u: any) => ({
            id: u.id,
            name: u.full_name || 'User',
            avatar: u.avatar_url || '',
            initials: (u.full_name || 'U').split(' ').map((n: string) => n.charAt(0)).join('').toUpperCase().slice(0, 2),
          }))
      );
    } catch (e) {
      console.error('Failed to load contacts for group:', e);
    }
  }, [userId, members]);

  const handleToggleNewMember = (id: string) => {
    setSelectedNewMemberIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleConfirmAddMembers = async () => {
    if (selectedNewMemberIds.length === 0) return;
    setIsAddingMembers(true);
    try {
      await addGroupMembers({ groupId, memberIds: selectedNewMemberIds });
      await loadMembers();
      triggerToast(
        selectedNewMemberIds.length === 1 ? 'Member added' : `${selectedNewMemberIds.length} members added`
      );
      setSelectedNewMemberIds([]);
      setAddMemberSearch('');
      setIsAddMembersSheetOpen(false);
    } catch (e: any) {
      // Same reasoning as renameGroup above — plain client write, log raw,
      // show generic.
      console.error('Failed to add members:', e?.message);
      triggerToast('Could not add members. Please try again.');
    } finally {
      setIsAddingMembers(false);
    }
  };

  // Stateful timeline calculations
  const getFilteredTransactions = () => {
    const NOW = Date.now();
    const limit = {
      '30days': 30 * ONE_DAY,
      '6months': 180 * ONE_DAY,
      '1year': 365 * ONE_DAY,
      'all': Infinity
    }[timeline];

    return group.transactions.filter(t => {
      const elapsed = NOW - t.timestamp;
      return elapsed <= limit;
    });
  };

  const handleTxPress = (tx: Transaction) => {
    setSelectedTx(tx);
    setIsActionSheetOpen(true);
  };

  const handleDeleteTx = async (txOverride?: Transaction) => {
    const tx = txOverride ?? selectedTx;
    setIsActionSheetOpen(false);
    if (!tx) return;

    try {
      const { supabase } = await import('../../lib/supabase');
      const { data: authData } = await getSessionUser();
      const userId = authData?.user?.id;

      // Real auth check - creator path vs non-creator path
      // Note: Because we use mocked transactions, we fall back to 'You' check if userId isn't available
      const isCreator = userId ? userId === tx.paidByUserId : tx.addedBy === 'You';

      if (isCreator) {
        // Creator Path
        if (userId) {
          // One call: status change and group ledger rebuild in a single
          // database transaction. Previously an update() followed by a separate
          // recalculateGroupSettlements(), where a failure of the second was
          // logged and swallowed — leaving the expense voided, the ledger
          // stale, and the user told it had worked.
          // See migrations/0015_void_transaction.sql.
          const { voidTransaction } = await import('../../lib/recalculateSettlements');
          const voidError = await voidTransaction(tx.id);

          if (voidError) {
            console.error('Void transaction error:', voidError.message);
            triggerToast('Could not void this expense. Please try again.');
            return;
          }

          await refreshBalances();
        }

        // Local state UI update
        const updatedTxs = group.transactions.map(t =>
          t.id === tx.id ? { ...t, status: 'voided' } : t
        );

        // Spend totals, live rows only. The list holds just the newest page,
        // so take this expense out of the totals already on screen rather than
        // re-summing the rows.
        let totalGroupSpend = group.totalSpend, spentByYou = group.spentByYou, yourShare = group.yourShare;
        if (tx.status !== 'voided' && tx.type !== 'settlement') {
          totalGroupSpend -= tx.totalAmount;
          if (tx.paidBy === 'You') spentByYou -= tx.totalAmount;
          yourShare -= tx.myShare ?? 0;
        }

        // Re-read the position from the ledger that void_transaction just
        // rebuilt, rather than re-deriving it here. What stood here divided
        // each expense by memberCount — a naive equal split that ignored the
        // actual transaction_splits entirely, so any unequal or partial split
        // produced a wrong figure the moment anything was voided. It was a
        // third independent balance implementation in a codebase that is
        // supposed to have one.
        let myGroupBalance = group.userBalance;
        try {
          const { data: ledgerRows } = await supabase
            .from('simplified_settlements')
            .select('debtor_id, creditor_id, amount')
            .eq('group_id', groupId);

          myGroupBalance = 0;
          for (const row of ledgerRows ?? []) {
            const amt = Number(row.amount) || 0;
            if (row.creditor_id === userId) myGroupBalance += amt;
            else if (row.debtor_id === userId) myGroupBalance -= amt;
          }
        } catch (ledgerErr) {
          console.warn('Could not re-read group ledger after void:', ledgerErr);
        }

        setGroupsData(prev => ({
          ...prev,
          [groupId]: {
            ...group,
            transactions: updatedTxs,
            totalSpend: totalGroupSpend,
            userBalance: myGroupBalance,
            spentByYou: spentByYou,
            yourShare: yourShare
          }
        }));

        triggerToast('Expense voided successfully!');

        // Trigger P-6: Send Notification to group members about deletion
        const { data: members } = await supabase.from('group_members').select('user_id').eq('group_id', groupId);
        const memberIds = (members || []).map(m => m.user_id).filter(id => id !== userId);
        
        if (memberIds.length > 0) {
          dispatchPushNotification(
            memberIds,
            'Expense Deleted',
            `${authData?.user?.user_metadata?.full_name || 'Someone'} deleted the expense: ${tx.description}.`
          );
        }

      } else {
        // Non-Creator Path (Intercept). If this was triggered from a swipe
        // (tx passed explicitly, not from the tap-driven Actions Sheet),
        // selectedTx won't be populated yet — the request popup and
        // handleSendRequest below both read it for display/notification.
        if (tx !== selectedTx) setSelectedTx(tx);
        setIsRequestPopupOpen(true);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSendRequest = async () => {
    setIsRequestPopupOpen(false);
    triggerToast(`Request sent to ${selectedTx?.addedBy}!`);

    // Trigger P-6: Notify Creator
    try {
      if (selectedTx?.paidByUserId) {
        dispatchPushNotification(
          [selectedTx.paidByUserId],
          'Deletion Request 🗑️',
          `Someone requested to delete: ${selectedTx.description}. Tap to approve.`,
          { action: 'approve_delete' }
        );
      }
    } catch (e) {
      console.log('Error pushing to creator', e);
    }
  };

  const filteredTxs = getFilteredTransactions();
  rowHandlers.current = { onDelete: (tx) => handleDeleteTx(tx), onPress: (tx) => handleTxPress(tx) };

  return (
    <View className="flex-1 bg-background">
      {/* Top App Bar */}
      <View 
        className="px-5 pb-4 flex-row justify-between items-center z-50 border-b border-white/35 shadow-sm"
        style={{ 
          paddingTop: Math.max(insets.top, 24),
          backgroundColor: 'rgba(252, 249, 244, 0.72)' 
        }}
      >
        <View className="flex-1 flex-row items-center gap-4 min-w-0">
          <AnimatedPressable 
            onPress={() => router.back()}
            accessibilityLabel="Back"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            className="w-10 h-10 items-center justify-center rounded-full active:bg-surface-container"
          >
            <MaterialIcons name="arrow-back" size={24} color="#004c22" />
          </AnimatedPressable>
          <View className="flex-1 min-w-0 mx-2 justify-center">
            {titleReady
              ? <Text numberOfLines={1} className="font-headline-md font-bold text-primary text-xl" accessibilityRole="header">{group.title || 'Circle'}</Text>
              : <Skeleton width={140} height={20} radius={6} />}
          </View>
        </View>
        <View className="flex-row items-center gap-4">
          <AnimatedPressable
            onPress={() => {
              setEditTitle(group.title);
              setEditCategory(group.category || 'other');
              setIsSettingsSheetOpen(true);
            }}
            className="w-10 h-10 rounded-full border border-outline-variant bg-surface-container items-center justify-center active:bg-surface-container-high"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="Circle settings"
          >
            <MaterialIcons name="settings" size={20} color="#004c22" />
          </AnimatedPressable>
        </View>
      </View>

      <OfflineBanner cachedAt={group.cachedAt} />
      {txError && !txLoading && loadedOnce && (
        <View className="mx-6 mt-2 mb-1 px-3 py-2 rounded-xl bg-error-container flex-row items-center justify-between">
          <Text className="text-xs font-medium text-error flex-1 mr-3">Couldn't refresh. Showing the last loaded data.</Text>
          <AnimatedPressable onPress={retryLoad} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text className="text-xs font-bold text-error">Retry</Text>
          </AnimatedPressable>
        </View>
      )}

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={
          <RefreshControl refreshing={txLoading && loadedOnce} onRefresh={retryLoad} tintColor="#004c22" colors={['#004c22']} />
        }
      >
        <View className="px-5 pt-8 max-w-7xl mx-auto w-full">
          
          {/* Header Section */}
          <View className="mb-8 flex-col md:flex-row md:items-end justify-between">
            <View>
              <View className="flex-row items-center gap-2 mb-2">
                <View className="bg-secondary-container px-3 py-1 rounded-full">
                  <Text className="text-on-secondary-container font-label-sm text-xs">{group.categoryLabel}</Text>
                </View>
                <Text className="text-on-surface-variant font-label-sm text-xs">• {group.memberCount} Members</Text>
              </View>
              {titleReady
                ? <Text className="font-headline-lg-mobile text-3xl text-on-background mb-1 font-bold">{group.title}</Text>
                : <Skeleton width={160} height={28} radius={6} style={{ marginBottom: 4 }} />}
            </View>
            <AnimatedPressable 
              onPress={handleAddExpense}
              className="hidden md:flex flex-row items-center bg-primary px-6 py-3 rounded-2xl gap-2 mt-4 md:mt-0"
            >
              <MaterialIcons name="add" size={20} color="white" />
              <Text className="text-white font-label-md font-semibold text-base">Add Expense</Text>
            </AnimatedPressable>
          </View>

          {/* Balance Card - Liquid Glass */}
          <View 
            className={`p-8 rounded-3xl overflow-hidden ${myTransfers.length > 0 ? 'mb-3' : 'mb-8'}`}
            style={{
              // Opaque, not translucent — a semi-transparent background
              // paired with Android's `elevation` is a known rendering bug
              // there (elevation's shadow/outline math assumes an opaque
              // background). Same color, precomputed opaque over this app's
              // #fcf9f4 page background.
              backgroundColor: '#fefdfc',
              borderWidth: 1,
              borderColor: 'rgba(255, 255, 255, 0.35)',
              shadowColor: '#1c1917',
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.06,
              shadowRadius: 32,
              elevation: 2,
            }}
          >
            <View className="absolute -top-24 -right-24 w-64 h-64 bg-primary/10 rounded-full blur-3xl" />
            <View className="flex-col md:flex-row justify-between md:items-center gap-6 md:gap-0 z-10">
              <View className="items-center md:items-start">
                <Text className="font-label-md text-sm text-on-surface-variant uppercase tracking-wider mb-2">Your Balance</Text>
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={tabularNums} className={`font-display-lg text-5xl font-bold mb-4 ${
                  dataUnknown ? 'text-on-surface-variant' : shownBalance > 0 ? 'text-primary' : shownBalance < 0 ? 'text-error' : 'text-on-surface-variant'
                }`}>
                  {dataUnknown ? '—' : shownBalance > 0 || shownBalance < 0 ? formatINR(shownBalance, { signed: true }) : 'Settled'}
                </Text>
                {!dataUnknown && (
                  <Text className="text-xs text-on-surface-variant -mt-3 mb-3">
                    {headlineAdjusted !== null
                      ? `Overall. ${formatINR(group.userBalance, { signed: true })} in this circle alone`
                      : 'In this circle only'}
                  </Text>
                )}
                {dataUnknown ? (
                  <Text className="text-sm text-on-surface-variant">
                    {txLoading ? 'Loading balance…' : "Couldn't load your balance"}
                  </Text>
                ) : (
                <View className="flex-row items-center gap-2">
                  <View className={`flex-row items-center gap-2 px-4 py-2 rounded-xl ${
                    group.userBalance > 0.005 ? 'bg-[#DCFCE7]' : group.userBalance < -0.005 ? 'bg-error-container' : 'bg-surface-container-high'
                  }`}>
                    <MaterialIcons 
                      name={group.userBalance > 0.005 ? "check-circle" : group.userBalance < -0.005 ? "info" : "account-balance"} 
                      size={18} 
                      color={group.userBalance > 0.005 ? "#004c22" : group.userBalance < -0.005 ? "#ba1a1a" : "#707a6f"} 
                    />
                    <Text className={`font-label-md font-semibold text-sm ${
                      group.userBalance > 0.005 ? 'text-primary' : group.userBalance < -0.005 ? 'text-error' : 'text-on-surface-variant'
                    }`}>
                      {group.userBalance > 0.005 ? 'You are owed' : group.userBalance < -0.005 ? 'You owe' : 'Settled'}
                    </Text>
                  </View>
                  
                </View>
                )}
                {!dataUnknown && Math.abs(group.userBalance) > 0.005 && (
                  <AnimatedPressable
                    onPress={() => setIsSettleSheetOpen(true)}
                    className="w-full bg-primary h-12 rounded-xl active:scale-95 duration-100 flex-row items-center justify-center gap-2 mt-4"
                  >
                    <MaterialIcons name="payments" size={18} color="white" />
                    <Text style={tabularNums} className="text-white font-semibold text-base">{`Settle ${formatINR(Math.abs(group.userBalance))}`}</Text>
                  </AnimatedPressable>
                )}
              </View>

              <View className="flex-row gap-4">
                <View className="bg-surface/50 p-4 rounded-2xl border border-white/40 flex-1 md:flex-none">
                  <View className="flex-row items-center gap-1 mb-1">
                    <Text className="font-label-sm text-xs text-on-surface-variant">Spent by you</Text>
                    <AnimatedPressable
                      onPress={() => showAlert(
                        'Spent by you',
                        "Only counts expenses you added and paid for. Settle Up payments aren't included here since they clear an existing balance rather than add a new expense.",
                        [{ text: 'Got it' }]
                      )}
                      hitSlop={8}
                    >
                      <MaterialIcons name="info-outline" size={14} color="#707a6f" />
                    </AnimatedPressable>
                  </View>
                  <Text style={tabularNums} className="font-headline-md text-xl font-bold text-on-background">
                    {dataUnknown ? '—' : formatINR(group.spentByYou)}
                  </Text>
                </View>
                <View className="bg-surface/50 p-4 rounded-2xl border border-white/40 flex-1 md:flex-none">
                  <Text className="font-label-sm text-xs text-on-surface-variant mb-1">Your share</Text>
                  <Text style={tabularNums} className="font-headline-md text-xl font-bold text-on-background">
                    {dataUnknown ? '—' : formatINR(group.yourShare)}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* GRP-01: who to pay / who pays you, straight from the balance card.
              Same rows and navigation as the Settle Up sheet; renders nothing
              when no transfer involves the viewer. */}
          {myTransfers.length > 0 && (
            <View className="mb-5">
              {myTransfers.slice(0, 3).map((s, index) => {
                const isYouPaying = s.fromId === userId;
                const otherName = isYouPaying ? s.toName : s.fromName;
                return (
                  <AnimatedPressable
                    key={`balance-settle-${index}`}
                    onPress={() => {
                      router.push({
                        pathname: '/settle-up',
                        params: {
                          friendId: isYouPaying ? s.toId : s.fromId,
                          friendName: otherName,
                          balance: s.amount.toFixed(2),
                          suggested: payView(isYouPaying ? s.toId : s.fromId, isYouPaying ? -s.amount : s.amount).suggested.toFixed(2),
                          status: isYouPaying ? 'owes' : 'owed',
                          groupId: groupId,
                          groupName: group.title
                        }
                      });
                    }}
                    className="p-4 rounded-2xl flex-row justify-between items-center bg-white border border-outline-variant/20 mb-3"
                    style={{
                      shadowColor: '#1c1917',
                      shadowOffset: { width: 0, height: 2 },
                      shadowOpacity: 0.04,
                      shadowRadius: 8,
                      elevation: 1,
                    }}
                  >
                    <View className="flex-row items-center gap-3 flex-1 mr-3">
                      <Avatar
                        uri={isYouPaying ? s.toAvatarUrl : s.fromAvatarUrl}
                        initials={(otherName || '?').charAt(0).toUpperCase()}
                        size={36}
                      />
                      <View className="flex-1">
                        <Text numberOfLines={1} className="font-semibold text-on-surface text-base">
                          {isYouPaying ? `Pay ${otherName}` : `${otherName} pays you`}
                        </Text>
                        {(() => {
                          const note = overallNote(isYouPaying ? s.toId : s.fromId, otherName, isYouPaying ? -s.amount : s.amount);
                          return note ? <Text className="text-xs text-on-surface-variant">{note}</Text> : null;
                        })()}
                      </View>
                    </View>
                    {(() => {
                      const pv = payView(isYouPaying ? s.toId : s.fromId, isYouPaying ? -s.amount : s.amount);
                      return (
                        <View className="items-end">
                          <View className="flex-row items-center">
                            <MaterialIcons name={isYouPaying ? 'arrow-upward' : 'arrow-downward'} size={16} color={isYouPaying ? '#ba1a1a' : '#004c22'} />
                            <Text style={tabularNums} className={`font-bold text-lg ${isYouPaying ? 'text-error' : 'text-primary'}`}>
                              {formatINR(pv.amount)}
                            </Text>
                          </View>
                          {pv.caption ? (
                            <Text style={tabularNums} className="text-xs text-on-surface-variant">{pv.caption}</Text>
                          ) : null}
                        </View>
                      );
                    })()}
                  </AnimatedPressable>
                );
              })}
              {myTransfers.length > 3 && (
                <AnimatedPressable
                  onPress={() => setIsSettleSheetOpen(true)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  className="self-start"
                >
                  <Text className="text-primary text-sm font-semibold">{`See all ${myTransfers.length} payments`}</Text>
                </AnimatedPressable>
              )}
            </View>
          )}

          {/* All-time spend sits under the balance card so the user's own
              position leads. */}
          <Text style={tabularNums} className="font-body-md text-on-surface-variant mb-6">
            Total Circle Spend (all time): {dataUnknown ? '—' : formatINR(group.totalSpend)}
          </Text>

          {/* GRP-09: read-only People strip. Each member's net balance in this
              circle, same sign as the balance card. Chips are not tappable;
              add and remove stay in Circle Settings. */}
          {peopleRows.length > 0 && (
            <View className="mb-8">
              <Text className="font-headline-md text-2xl font-semibold mb-4">People</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingRight: 20 }}
              >
                {peopleRows.map(p => {
                  const settled = Math.abs(p.net) <= 0.005;
                  const amountText = settled
                    ? 'Settled'
                    : formatINR(p.net, { signed: true });
                  const owed = p.net > 0;
                  const a11yLabel = `${p.name}, ${
                    settled
                      ? 'settled'
                      : owed
                        ? 'is owed ' + formatINR(Math.abs(p.net))
                        : 'owes ' + formatINR(Math.abs(p.net))
                  }`;
                  return (
                    <View
                      key={p.userId}
                      accessible
                      accessibilityLabel={a11yLabel}
                      className="flex-row items-center gap-2 pl-2 pr-3 py-2 mr-3 rounded-2xl bg-white/50 border border-outline-variant/20"
                    >
                      <Avatar
                        uri={p.avatarUrl}
                        initials={p.initial}
                        size={32}
                        textClassName="text-primary font-bold text-xs"
                      />
                      <View className="max-w-[96px]">
                        <Text numberOfLines={1} className="font-semibold text-on-surface text-sm">
                          {p.name}
                        </Text>
                        <View className="flex-row items-center">
                          {!settled && (
                            <MaterialIcons name={owed ? 'arrow-downward' : 'arrow-upward'} size={12} color={owed ? '#004c22' : '#ba1a1a'} />
                          )}
                          <Text
                            numberOfLines={1}
                            style={tabularNums}
                            className={`text-xs font-semibold ${
                              settled ? 'text-on-surface-variant' : owed ? 'text-primary' : 'text-error'
                            }`}
                          >
                            {amountText}
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            </View>
          )}

          {/* Transactions List */}
          <View>
            <View className="flex-row justify-between items-center mb-6">
              <Text className="font-headline-md text-2xl font-semibold">Recent Transactions</Text>
              
              {/* Timeline filter trigger badge dropdown */}
              <AnimatedPressable 
                onPress={() => setIsFilterSheetOpen(true)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                className="flex-row items-center gap-1 bg-surface-container-high px-3 py-1.5 rounded-full border border-outline-variant/30 active:scale-95"
              >
                <MaterialIcons name="calendar-today" size={12} color="#004c22" />
                <Text className="text-primary text-[10px] font-bold uppercase tracking-wider pl-1">
                  {timeline === '30days' ? '30 Days' : timeline === '6months' ? '6 Months' : timeline === '1year' ? '1 Year' : 'All Time'}
                </Text>
                <MaterialIcons name="keyboard-arrow-down" size={14} color="#004c22" />
              </AnimatedPressable>
            </View>

            {txLoading && filteredTxs.length === 0 ? (
              [0, 1, 2, 3].map(i => (
                <View
                  key={`skeleton-${i}`}
                  className="p-5 rounded-2xl"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.72)',
                    borderWidth: 1,
                    borderColor: 'rgba(0,0,0,0.05)',
                    marginBottom: 12,
                  }}
                >
                  <SkeletonListRow avatarSize={48} />
                </View>
              ))
            ) : txError && !loadedOnce ? (
              // A failed load must not read as "No expenses yet".
              <View className="p-8 items-center bg-white/40 border border-dashed border-outline-variant/60 rounded-3xl">
                <MaterialIcons name="error-outline" size={40} color="#ba1a1a" />
                <Text className="text-on-surface font-bold text-lg mb-1 mt-3">Couldn't load this circle's expenses</Text>
                <Text className="text-on-surface-variant text-center max-w-xs text-sm">{txError}</Text>
                <AnimatedPressable onPress={retryLoad} className="mt-5 bg-primary px-6 py-3 rounded-xl">
                  <Text className="text-white font-semibold">Retry</Text>
                </AnimatedPressable>
              </View>
            ) : filteredTxs.length === 0 ? (
              // Empty State for newly created groups
              <View className="p-8 items-center bg-white/40 border border-dashed border-outline-variant/60 rounded-3xl">
                <View className="w-12 h-12 rounded-full bg-secondary-container items-center justify-center mb-3">
                  <MaterialIcons name="receipt-long" size={24} color="#004c22" />
                </View>
                <Text className="font-semibold text-on-surface text-base mb-1">No expenses yet</Text>
                <Text className="text-sm text-on-surface-variant/80 text-center max-w-[240px]">
                  Add your first shared expense to this circle{members.length <= 1 ? ', or invite the people you split with.' : '.'}
                </Text>
                <View className="flex-row gap-3 mt-5">
                  <AnimatedPressable onPress={handleAddExpense} className="bg-primary px-5 py-3 rounded-xl" accessibilityRole="button">
                    <Text className="text-white font-semibold">Add expense</Text>
                  </AnimatedPressable>
                  {members.length <= 1 && (
                    <AnimatedPressable
                      onPress={() => setIsInviteOpen(true)}
                      className="px-5 py-3 rounded-xl border border-outline-variant/40 bg-white/70"
                      accessibilityRole="button"
                    >
                      <Text className="text-on-surface font-semibold">Invite</Text>
                    </AnimatedPressable>
                  )}
                </View>
              </View>
            ) : (
              <View className="gap-4">
                {filteredTxs.map((tx, txIndex) => (
                  <GroupTxRow
                    key={tx.id}
                    tx={tx}
                    index={txIndex}
                    onDelete={onRowDelete}
                    onPress={onRowPress}
                  />
                ))}
                {hasMoreTxs && (
                  <AnimatedPressable
                    onPress={loadMoreTxs}
                    disabled={loadingMoreTxs}
                    className="py-3 rounded-xl items-center border border-outline-variant/60 bg-white/40"
                  >
                    <Text className="text-primary font-semibold text-sm">
                      {loadingMoreTxs ? 'Loading...' : 'Show more'}
                    </Text>
                  </AnimatedPressable>
                )}
              </View>
            )}
          </View>

        </View>
      </ScrollView>

      {/* Floating Action Button (Mobile) */}
      <AnimatedPressable 
        onPress={handleAddExpense}
        className="md:hidden absolute bottom-6 right-6 w-16 h-16 rounded-full bg-primary items-center justify-center shadow-lg z-30 active:scale-95 duration-100"
      >
        <MaterialIcons name="add" size={32} color="white" />
      </AnimatedPressable>

      {/* 1. Timeline Filter Sheet Bottom Modal */}
      <Modal
        visible={isFilterSheetOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsFilterSheetOpen(false)}
      >
        <AnimatedPressable
          className="flex-1 bg-black/40 justify-end"
          onPress={() => setIsFilterSheetOpen(false)}
        >
          <View 
            className="w-full rounded-t-3xl p-6"
            style={{ backgroundColor: '#fcf9f4', borderTopWidth: 1, borderTopColor: 'rgba(255, 255, 255, 0.4)' }}
          >
            {/* Top drag indicator */}
            <View className="w-10 h-1 bg-outline-variant/60 rounded-full self-center mb-6" />

            <Text className="font-headline text-lg font-bold text-on-surface mb-2">Timeline Filter</Text>
            <Text className="text-sm text-on-surface-variant mb-6">Select a period to filter circle transactions</Text>

            <View className="gap-3">
              {([
                { key: '30days', label: 'Past 30 Days' },
                { key: '6months', label: 'Past 6 Months' },
                { key: '1year', label: 'Past 1 Year (Default)' },
                { key: 'all', label: 'All Time' }
              ] as const).map((opt) => {
                const isActive = timeline === opt.key;
                return (
                  <AnimatedPressable
                    key={opt.key}
                    onPress={() => {
                      setTimeline(opt.key);
                      setIsFilterSheetOpen(false);
                    }}
                    className="p-4 rounded-2xl flex-row justify-between items-center"
                    style={{
                      backgroundColor: isActive ? 'rgba(202, 234, 214, 0.2)' : 'rgba(255,255,255,0.6)',
                      borderWidth: 1,
                      borderColor: isActive ? '#004c22' : 'rgba(255, 255, 255, 0.35)',
                      marginBottom: 10
                    }}
                  >
                    <Text className={`font-semibold text-base ${isActive ? 'text-primary' : 'text-on-surface'}`}>
                      {opt.label}
                    </Text>
                    {isActive && <MaterialIcons name="check-circle" size={20} color="#004c22" />}
                  </AnimatedPressable>
                );
              })}
            </View>
          </View>
        </AnimatedPressable>
      </Modal>

      {/* 2. Collaborative Actions Sheet (Edit / Delete) */}
      <Modal
        visible={isActionSheetOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsActionSheetOpen(false)}
      >
        <AnimatedPressable
          className="flex-1 bg-black/40 justify-end"
          onPress={() => setIsActionSheetOpen(false)}
        >
          <View 
            className="w-full rounded-t-3xl p-6"
            style={{ backgroundColor: '#fcf9f4', borderTopWidth: 1, borderTopColor: 'rgba(255, 255, 255, 0.4)' }}
          >
            <View className="w-10 h-1 bg-outline-variant/60 rounded-full self-center mb-6" />

            {selectedTx && (
              <View className="mb-6 items-center">
                <Text className="font-headline text-lg font-bold text-on-surface text-center px-4">{selectedTx.description}</Text>
                <Text className="text-sm text-on-surface-variant mt-1">
                  Added by {selectedTx.addedBy === 'You' ? 'You' : selectedTx.addedBy}
                </Text>
              </View>
            )}

            <View className="gap-4">
              {/* Every participant and their share, with a settle action each.
                  In a group where you paid, the old flow could not name a
                  single counterparty and just showed a toast pointing
                  elsewhere; this replaces that dead end. */}
              {selectedTx && (
                <AnimatedPressable
                  onPress={() => {
                    setIsActionSheetOpen(false);
                    router.push({ pathname: `/transaction/${selectedTx.id}` });
                  }}
                  className="w-full h-14 rounded-2xl flex-row items-center px-4"
                  style={{ backgroundColor: 'rgba(0,0,0,0.05)', marginBottom: 10 }}
                >
                  <MaterialIcons name="receipt-long" size={22} color="#004c22" />
                  <Text className="text-primary font-semibold text-base" style={{ marginLeft: 10 }}>
                    View full expense
                  </Text>
                </AnimatedPressable>
              )}

              {/* There is deliberately no "Settle this Expense" button here.
                  A group expense has no single counterparty, so this sheet
                  cannot ask the right question, and the button that used to sit
                  here got the answer wrong three ways:

                    * it was gated on `status !== 'settled'` — one flag for the
                      whole row, so settling with one member hid the button for
                      everyone else who still owed;
                    * it offered `Math.abs(selectedTx.share)`, which when you
                      are the payer is what *everyone* owes you — on a five-way
                      expense it proposed settling four people's shares against
                      one person;
                    * and whenever you were the payer it could not name a
                      counterparty at all, so it dead-ended on a toast telling
                      you to go somewhere else.

                  Two correct paths already exist and cover every case:
                    · "View full expense" above — per participant, clamped to
                      what each actually still owes within this group's ledger;
                    · "Settle Up" on the balance card — the simplified
                      transfers, for clearing a whole position at once. */}

              <AnimatedPressable
                onPress={() => {
                  setIsActionSheetOpen(false);
                  if (selectedTx) {
                    router.push({
                      pathname: '/expense/amount',
                      params: { editTxId: selectedTx.id }
                    });
                  }
                }}
                className="w-full h-14 bg-white/70 border border-outline-variant/30 rounded-2xl flex-row items-center px-4"
                style={{ marginBottom: 10 }}
              >
                <MaterialIcons name="edit" size={22} color="#004c22" />
                <Text className="text-on-surface font-semibold text-base pl-3" style={{ marginLeft: 8 }}>
                  Edit Expense
                </Text>
              </AnimatedPressable>

              <AnimatedPressable
                onPress={() => handleDeleteTx()}
                className="w-full h-14 bg-[#FEE2E2] rounded-2xl flex-row items-center px-4"
              >
                <MaterialIcons name="delete" size={22} color="#DC2626" />
                <Text className="text-error font-semibold text-base pl-3" style={{ marginLeft: 8 }}>
                  Delete Transaction
                </Text>
              </AnimatedPressable>
            </View>
          </View>
        </AnimatedPressable>
      </Modal>

      {/* Group Settle Up Bottom Sheet Modal */}
      <Modal
        visible={isSettleSheetOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsSettleSheetOpen(false)}
      >
        <AnimatedPressable
          className="flex-1 bg-black/40 justify-end"
          onPress={() => setIsSettleSheetOpen(false)}
        >
          <View 
            className="w-full rounded-t-3xl p-6"
            style={{ backgroundColor: '#fcf9f4', borderTopWidth: 1, borderTopColor: 'rgba(255, 255, 255, 0.4)' }}
          >
            {/* Top drag indicator */}
            <View className="w-10 h-1 bg-outline-variant/60 rounded-full self-center mb-6" />

            <Text className="font-headline text-lg font-bold text-on-surface mb-2">Circle Settlements</Text>
            <Text className="text-sm text-on-surface-variant mb-4">Select a settlement to record payment</Text>

            {/* How this group settles up (§17.2). Changing it rebuilds the
                group ledger, so the list below and everyone else's balances
                update together — which is why the setting belongs to the group
                rather than to whoever happens to be looking. */}
            <View
              className="flex-row rounded-2xl mb-2"
              style={{ padding: 4, backgroundColor: 'rgba(0,0,0,0.04)' }}
            >
              {([
                { simplify: true, label: 'Fewest payments' },
                { simplify: false, label: 'Pay who you owe' },
              ]).map(mode => {
                const isActive = simplifyDebts === mode.simplify;
                return (
                  <AnimatedPressable
                    key={String(mode.simplify)}
                    disabled={switchingMode || isActive}
                    onPress={() => {
                      // GRP-03: group-wide, ledger-rewriting switch — confirm first.
                      showAlert(
                        'Change how this circle settles?',
                        mode.simplify
                          ? 'This changes the circle for everyone, not just you. Debts will be combined so the circle settles in as few payments as possible, and who pays whom will be recalculated for all members. You may be asked to pay someone you did not buy anything from.'
                          : 'This changes the circle for everyone, not just you. Each debt will stay with the person it came from, so who pays whom will be recalculated for all members. There may be more payments, but each one matches an actual expense.',
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Switch',
                            onPress: async () => {
                              setSwitchingMode(true);
                              const { setGroupSimplification } = await import('../../lib/recalculateSettlements');
                              const err = await setGroupSimplification(groupId, mode.simplify);
                              setSwitchingMode(false);
                              if (err) {
                                logError('group', err);
                                triggerToast(friendlyError(err, 'Could not change how this circle settles up.'));
                                return;
                              }
                              setSimplifyDebts(mode.simplify);
                              await refreshBalances();
                              setIsSettleSheetOpen(false);
                              triggerToast(mode.simplify
                                ? 'Now settling with the fewest payments.'
                                : 'Now settling directly with each person.');
                            },
                          },
                        ]
                      );
                    }}
                    style={{
                      flex: 1,
                      paddingVertical: 10,
                      borderRadius: 14,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: isActive ? '#004c22' : 'transparent',
                      opacity: switchingMode ? 0.6 : 1,
                    }}
                  >
                    <Text style={{
                      fontSize: 13,
                      fontWeight: isActive ? '700' : '500',
                      color: isActive ? '#ffffff' : '#404940',
                    }}>
                      {mode.label}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>

            <Text className="text-xs text-on-surface-variant mb-6 leading-relaxed">
              {simplifyDebts
                ? 'Debts are combined so the circle settles in as few payments as possible. You may be asked to pay someone you did not buy anything from.'
                : 'Each debt stays with the person it came from. More payments, but every one matches an actual expense.'}
              {' This applies to everyone in the circle.'}
            </Text>

            <ScrollView className="max-h-[300px]" contentContainerStyle={{ paddingBottom: 24 }}>
              {settlements.length === 0 ? (
                <Text className="text-on-surface-variant text-center py-6">No pending settlements found in this circle.</Text>
              ) : (
                <>
                {/* Only transfers that involve the viewer are actionable. RLS lets
                    any group member read the whole group ledger, so a transfer
                    between two other members (e.g. Raj -> Priya) is also loaded
                    here; it must never be shown as money paid to You. */}
                {settlements.filter(s => s.fromId === userId || s.toId === userId).map((s, index) => {
                  const isYouPaying = s.fromId === userId;

                  return (
                    <AnimatedListItem key={`settle-${index}`} index={index}>
                    <AnimatedPressable
                      onPress={() => {
                        setIsSettleSheetOpen(false);
                        router.push({
                          pathname: '/settle-up',
                          params: {
                            friendId: isYouPaying ? s.toId : s.fromId,
                            friendName: isYouPaying ? s.toName : s.fromName,
                            balance: s.amount.toFixed(2),
                            suggested: payView(isYouPaying ? s.toId : s.fromId, isYouPaying ? -s.amount : s.amount).suggested.toFixed(2),
                            status: isYouPaying ? 'owes' : 'owed',
                            groupId: groupId,
                            groupName: group.title
                          }
                        });
                      }}
                      className="p-4 rounded-2xl flex-row justify-between items-center bg-white border border-outline-variant/20 mb-3"
                      style={{
                        shadowColor: '#1c1917',
                        shadowOffset: { width: 0, height: 2 },
                        shadowOpacity: 0.04,
                        shadowRadius: 8,
                        elevation: 1,
                      }}
                    >
                      <View className="flex-row items-center gap-3">
                        <MaterialIcons 
                          name={isYouPaying ? "arrow-upward" : "arrow-downward"} 
                          size={20} 
                          color={isYouPaying ? "#ba1a1a" : "#004c22"} 
                        />
                        <View>
                          <Text className="font-semibold text-on-surface text-base">
                            {isYouPaying ? `Pay ${s.toName}` : `${s.fromName} pays You`}
                          </Text>
                          <Text className="text-xs text-on-surface-variant">
                            {isYouPaying ? 'Record your payment' : 'Record payment received'}
                          </Text>
                          {(() => {
                            const note = overallNote(isYouPaying ? s.toId : s.fromId, isYouPaying ? s.toName : s.fromName, isYouPaying ? -s.amount : s.amount);
                            return note ? <Text className="text-xs text-on-surface-variant">{note}</Text> : null;
                          })()}
                        </View>
                      </View>
                      {(() => {
                        const pv = payView(isYouPaying ? s.toId : s.fromId, isYouPaying ? -s.amount : s.amount);
                        return (
                          <View className="items-end">
                            <Text style={tabularNums} className={`font-bold text-lg ${isYouPaying ? 'text-error' : 'text-primary'}`}>
                              {formatINR(pv.amount)}
                            </Text>
                            {pv.caption ? (
                              <Text style={tabularNums} className="text-xs text-on-surface-variant">{pv.caption}</Text>
                            ) : null}
                          </View>
                        );
                      })()}
                    </AnimatedPressable>
                    </AnimatedListItem>
                  );
                })}
                {userId !== null && settlements.some(s => s.fromId !== userId && s.toId !== userId) && (
                  <>
                    <Text className="text-xs text-on-surface-variant mb-3">Between others</Text>
                    {settlements.filter(s => s.fromId !== userId && s.toId !== userId).map((s, index) => (
                      <View
                        key={`settle-other-${index}`}
                        className="p-4 rounded-2xl flex-row justify-between items-center bg-white border border-outline-variant/20 mb-3"
                        style={{
                          shadowColor: '#1c1917',
                          shadowOffset: { width: 0, height: 2 },
                          shadowOpacity: 0.04,
                          shadowRadius: 8,
                          elevation: 1,
                        }}
                      >
                        <Text className="font-semibold text-on-surface-variant text-base">
                          {`${s.fromName} pays ${s.toName}`}
                        </Text>
                        <Text style={tabularNums} className="font-bold text-lg text-on-surface-variant">
                          {formatINR(s.amount)}
                        </Text>
                      </View>
                    ))}
                  </>
                )}
                </>
              )}
            </ScrollView>
          </View>
        </AnimatedPressable>
      </Modal>

      {/* 3. Intercept Collaborative Permissions (Edit/Delete Request Popup) */}
      <Modal
        visible={isRequestPopupOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsRequestPopupOpen(false)}
      >
        <View className="flex-1 bg-black/40 justify-center items-center px-6">
          <View 
            className="w-full max-w-sm rounded-3xl p-6"
            style={{
              backgroundColor: '#fcf9f4',
              borderWidth: 1,
              borderColor: 'rgba(255, 255, 255, 0.4)',
              elevation: 4
            }}
          >
            <View className="w-12 h-12 bg-error-container/40 rounded-full items-center justify-center self-center mb-4">
              <MaterialIcons name="lock-outline" size={24} color="#BA1A1A" />
            </View>

            <Text className="font-headline text-lg font-bold text-on-surface text-center mb-2">Request Permission?</Text>
            <Text className="text-sm text-on-surface-variant text-center leading-relaxed mb-6">
              Only <Text className="font-bold">{selectedTx?.addedBy}</Text> can modify this expense directly since they recorded it. Would you like to send a deletion request to {selectedTx?.addedBy.split(' ')[0]}?
            </Text>

            <View className="flex-row gap-3">
              <AnimatedPressable 
                onPress={() => setIsRequestPopupOpen(false)}
                className="flex-1 h-12 rounded-xl border border-outline-variant items-center justify-center active:scale-95 bg-white/40"
              >
                <Text className="text-on-surface-variant font-semibold text-sm">Cancel</Text>
              </AnimatedPressable>
              <AnimatedPressable 
                onPress={handleSendRequest}
                className="flex-1 h-12 bg-primary rounded-xl items-center justify-center active:scale-95 shadow-sm"
              >
                <Text className="text-white font-semibold text-sm">Send Request</Text>
              </AnimatedPressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Group Settings — rename, category, member list, add/remove, leave.
          Any member can do all of this, not just whoever created the group;
          the one exception (removing someone with a non-zero balance in this
          group) is enforced by the database, not by anything checked here. */}
      <Modal
        visible={isSettingsSheetOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsSettingsSheetOpen(false)}
      >
        <AnimatedPressable
          className="flex-1 bg-black/40 justify-end"
          onPress={() => setIsSettingsSheetOpen(false)}
        >
          <View
            className="w-full rounded-t-3xl p-6"
            style={{ backgroundColor: '#fcf9f4', borderTopWidth: 1, borderTopColor: 'rgba(255, 255, 255, 0.4)', maxHeight: '85%' }}
          >
            <View className="w-10 h-1 bg-outline-variant/60 rounded-full self-center mb-6" />
            <Text className="font-headline text-lg font-bold text-on-surface mb-4">Circle Settings</Text>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text className="font-label-sm text-xs font-semibold text-on-surface-variant uppercase tracking-wider mb-2">
                Circle Name
              </Text>
              <TextInput
                value={editTitle}
                onChangeText={setEditTitle}
                placeholder="Circle name"
                placeholderTextColor="rgba(64, 73, 64, 0.4)"
                className="w-full bg-white/70 border border-outline-variant/30 rounded-2xl px-4 py-3 font-body text-base text-on-surface mb-5"
              />

              <Text className="font-label-sm text-xs font-semibold text-on-surface-variant uppercase tracking-wider mb-2">
                Category
              </Text>
              <View className="flex-row flex-wrap gap-2 mb-5">
                {EDIT_CATEGORIES.map(cat => {
                  const isActive = editCategory === cat.id;
                  return (
                    <AnimatedPressable
                      key={cat.id}
                      onPress={() => setEditCategory(cat.id)}
                      className={`flex-row items-center h-11 px-4 rounded-full border ${
                        isActive ? 'bg-[#DCFCE7] border-primary/30' : 'bg-white/40 border-outline-variant/30'
                      }`}
                    >
                      <MaterialIcons name={cat.icon as any} size={18} color={isActive ? '#004c22' : '#404940'} />
                      <Text className={`font-semibold text-sm ml-2 ${isActive ? 'text-primary' : 'text-on-surface-variant'}`}>
                        {cat.label}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
              </View>

              <AnimatedPressable
                onPress={handleSaveSettings}
                disabled={isSavingSettings || !editTitle.trim()}
                className="w-full h-12 bg-primary rounded-2xl items-center justify-center mb-6"
                style={{ opacity: isSavingSettings || !editTitle.trim() ? 0.6 : 1 }}
              >
                <Text className="text-white font-semibold text-sm">
                  {isSavingSettings ? 'Saving…' : 'Save Changes'}
                </Text>
              </AnimatedPressable>

              <View className="flex-row items-center justify-between mb-3">
                <Text className="font-label-sm text-xs font-semibold text-on-surface-variant uppercase tracking-wider">
                  Members ({members.length})
                </Text>
                <AnimatedPressable
                  onPress={() => {
                    loadAddMemberCandidates();
                    setIsAddMembersSheetOpen(true);
                  }}
                  className="flex-row items-center"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <MaterialIcons name="person-add" size={16} color="#004c22" />
                  <Text className="text-primary font-semibold text-xs ml-1">Add</Text>
                </AnimatedPressable>
              </View>

              <AnimatedPressable
                onPress={() => {
                  // Close this sheet first; a second Modal opened on top of it
                  // can misbehave on Android.
                  setIsSettingsSheetOpen(false);
                  setTimeout(() => setIsInviteOpen(true), 350);
                }}
                className="flex-row items-center p-3 mb-3 bg-white/50 border border-outline-variant/20 rounded-2xl"
              >
                <MaterialIcons name="qr-code-2" size={20} color="#004c22" />
                <Text className="text-primary font-semibold text-sm ml-3">Invite with QR or link</Text>
              </AnimatedPressable>

              <View className="gap-2 mb-6">
                {members.map((m, index) => (
                  <AnimatedListItem key={m.userId} index={index}>
                  <View
                    className="flex-row items-center justify-between p-3 bg-white/50 border border-outline-variant/20 rounded-2xl"
                  >
                    <View className="flex-row items-center gap-3 flex-1">
                      <Avatar
                        uri={m.avatarUrl}
                        initials={(m.fullName || '?').charAt(0).toUpperCase()}
                        size={36}
                        textClassName="text-primary font-bold text-xs"
                      />
                      <Text className="font-semibold text-on-surface text-sm flex-1" numberOfLines={1}>
                        {m.fullName}{m.userId === userId ? ' (You)' : ''}
                      </Text>
                    </View>
                    {m.userId !== userId && (
                      <AnimatedPressable
                        onPress={() => handleRemoveMember(m.userId, m.fullName)}
                        disabled={removingMemberId === m.userId}
                        className="w-8 h-8 items-center justify-center"
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityLabel={`Remove ${m.fullName}`}
                      >
                        <MaterialIcons name="close" size={18} color="#ba1a1a" />
                      </AnimatedPressable>
                    )}
                  </View>
                  </AnimatedListItem>
                ))}
              </View>

              <AnimatedPressable
                onPress={handleLeaveGroup}
                className="w-full h-12 bg-[#FEE2E2] rounded-2xl items-center justify-center mb-2"
              >
                <Text className="text-error font-semibold text-sm">Leave Circle</Text>
              </AnimatedPressable>
              {/* Members can be added without asking them first, so say plainly
                  that staying is their choice. */}
              <Text className="text-xs text-on-surface-variant text-center leading-relaxed mb-2">
                Anyone added to a circle can leave it at any time, once they have settled up with everyone.
              </Text>
            </ScrollView>
          </View>
        </AnimatedPressable>
      </Modal>

      <GroupInviteModal
        isOpen={isInviteOpen}
        onClose={() => setIsInviteOpen(false)}
        groupId={groupId}
        groupTitle={group.title || 'Circle'}
      />

      {/* Add Members — filtered to people not already in this group. */}
      <Modal
        visible={isAddMembersSheetOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsAddMembersSheetOpen(false)}
      >
        <AnimatedPressable
          className="flex-1 bg-black/40 justify-end"
          onPress={() => setIsAddMembersSheetOpen(false)}
        >
          <View
            className="w-full rounded-t-3xl p-6"
            style={{ backgroundColor: '#fcf9f4', borderTopWidth: 1, borderTopColor: 'rgba(255, 255, 255, 0.4)', maxHeight: '85%' }}
          >
            <View className="w-10 h-1 bg-outline-variant/60 rounded-full self-center mb-6" />
            <Text className="font-headline text-lg font-bold text-on-surface mb-4">Add Members</Text>

            <TextInput
              value={addMemberSearch}
              onChangeText={setAddMemberSearch}
              placeholder="Search friends by name..."
              placeholderTextColor="rgba(64, 73, 64, 0.4)"
              className="w-full bg-white/70 border border-outline-variant/30 rounded-2xl px-4 py-3 font-body text-base text-on-surface mb-4"
            />

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 320 }}>
              <View className="gap-2 mb-4">
                {addMemberCandidates
                  .filter(c => c.name.toLowerCase().includes(addMemberSearch.toLowerCase()))
                  .map((c, index) => {
                    const isSelected = selectedNewMemberIds.includes(c.id);
                    return (
                      <AnimatedListItem key={c.id} index={index}>
                      <AnimatedPressable
                        onPress={() => handleToggleNewMember(c.id)}
                        className="p-3 rounded-2xl flex-row items-center justify-between"
                        style={{
                          backgroundColor: isSelected ? 'rgba(202, 234, 214, 0.3)' : 'rgba(255, 255, 255, 0.5)',
                          borderWidth: 1,
                          borderColor: isSelected ? '#004c22' : 'rgba(0,0,0,0.05)',
                        }}
                      >
                        <View className="flex-row items-center gap-3">
                          <Avatar
                            uri={c.avatar}
                            initials={c.initials}
                            size={36}
                            textClassName="text-primary font-bold text-xs"
                          />
                          <Text className="font-semibold text-on-surface text-sm">{c.name}</Text>
                        </View>
                        <View
                          className={`w-6 h-6 rounded-full border-2 items-center justify-center ${
                            isSelected ? 'bg-primary border-primary' : 'border-outline-variant'
                          }`}
                        >
                          {isSelected && <MaterialIcons name="check" size={14} color="white" />}
                        </View>
                      </AnimatedPressable>
                      </AnimatedListItem>
                    );
                  })}
                {addMemberCandidates.length === 0 && (
                  <Text className="text-sm text-on-surface-variant text-center py-6">
                    Everyone you're connected to is already in this circle.
                  </Text>
                )}
              </View>
            </ScrollView>

            <AnimatedPressable
              onPress={handleConfirmAddMembers}
              disabled={isAddingMembers || selectedNewMemberIds.length === 0}
              className="w-full h-12 bg-primary rounded-2xl items-center justify-center"
              style={{ opacity: isAddingMembers || selectedNewMemberIds.length === 0 ? 0.6 : 1 }}
            >
              <Text className="text-white font-semibold text-sm">
                {isAddingMembers ? 'Adding…' : `Add (${selectedNewMemberIds.length} selected)`}
              </Text>
            </AnimatedPressable>
          </View>
        </AnimatedPressable>
      </Modal>
    </View>
  );
}
