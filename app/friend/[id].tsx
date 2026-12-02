import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, Modal, Share } from 'react-native';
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
import { dispatchPushNotification } from '../../lib/pushDispatcher';
import { fetchBalanceMap, fetchBalanceRows, balanceMapForScope, statusFor } from '../../lib/balances';
import { readCache, writeCache, isLikelyNetworkError } from '../../lib/offlineCache';
import { OfflineBanner } from '../../components/OfflineBanner';
import { sendDebtNudge, describeNudgeResult } from '../../lib/debtNudges';
import { formatINR, tabularNums } from '../../lib/format';
import { getMyInvite } from '../../lib/friendInvites';
import { inviteForOwedMessage } from '../../lib/inviteMessage';
import { SproutCompare } from '../../components/sprout/SproutCompare';
import { useSprout } from '../../lib/sprout/useSprout';
import { fetchFriendSprout, type FriendSprout } from '../../lib/sprout/friends';
import { friendlyError, logError } from '../../lib/friendlyError';
import { getSessionUser } from '../../lib/currentUser';
import { HISTORY_PAGE_SIZE, ID_CHUNK_SIZE, chunk, newestFirstIds, selectByIds } from '../../lib/historyPaging';

// Transaction with exact Date tags for mindful timeline filtering
interface Transaction {
  id: string;
  description: string;
  totalAmount: number;
  share: number;
  paidBy: string;
  paidByUserId: string; // Actual UUID of the payer
  addedBy: string; // 'You' or friend's name
  time: string;
  icon: string;
  timestamp: number; // Unix Epoch timestamp (ms)
  status?: string;
  /** 'expense' or 'settlement' — settlements are payments, not new charges. */
  type?: string;
  /** null = a direct 1-on-1 expense; otherwise the group this was created in. */
  group_id?: string | null;
  groupName?: string | null;
}

// Ids of every expense this friend is part of, newest first. Two cheap id-only
// queries (splits they are in, expenses they paid) replace downloading every
// expense the caller can see. RLS still decides what is visible, and the screen
// re-checks below that both people are involved.
async function fetchFriendTxIds(supabase: any, friendId: string): Promise<string[]> {
  const PAGE = 1000; // PostgREST's default row cap
  const paid: { id: string; created_at: string }[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select('id, created_at')
      .eq('paid_by', friendId)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    paid.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  const splitIds = new Set<string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transaction_splits')
      .select('transaction_id')
      .eq('user_id', friendId)
      .order('transaction_id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const r of data || []) splitIds.add(r.transaction_id);
    if (!data || data.length < PAGE) break;
  }
  const known = new Set(paid.map(p => p.id));
  const extra = chunk(Array.from(splitIds).filter(id => !known.has(id)), ID_CHUNK_SIZE);
  const extraRows = await Promise.all(extra.map(async ids => {
    const { data, error } = await supabase.from('transactions').select('id, created_at').in('id', ids);
    if (error) throw new Error(error.message);
    return (data || []) as { id: string; created_at: string }[];
  }));
  return newestFirstIds([...paid, ...extraRows.flat()]);
}

// Loads full rows for the next ids (newest first) until a page of rows that
// involve both people is filled or the ids run out. Returns what was consumed
// so the caller can keep the rest for "Show more".
function formatFriendTx(
  t: any,
  userId: string,
  finalFriendId: string,
  friendName: string | undefined,
  groupTitleMap: Record<string, string>,
): Transaction {
  const isPayerMe = t.paid_by === userId;
  const splits = t.transaction_splits || [];
  
  // Share calculation: Use total amount minus my share if I paid to bypass RLS hiding friend's split.
  //
  // Settlements need no special case. A settlement is just a
  // transaction whose payer is whoever handed over the money, and
  // "paid_by = X, split.user_id = Y" already means "Y owes X" —
  // the same encoding as any expense, so the branch below gets the
  // sign right for both.
  //
  // This used to infer direction from `description.includes('with
  // You.')` instead, because settle-up.tsx wrote every settlement
  // with paid_by = the caller regardless of who actually paid. That
  // string check quietly corrected the display while the stored row
  // stayed wrong, which is why the balances looked fine and the
  // ledger did not. 0005 fixes the write; keeping the compensation
  // on top of it would flip the sign back. See
  // migrations/0005_record_settlement.sql.
  // Scoped to THIS pair only.
  //
  // The old version used `t.amount - myShare` when I paid, which is
  // what *everyone* owes me — on a three-person expense that
  // included a third party's share. So this screen showed an
  // inflated figure, and settling from here tried to settle the
  // whole expense rather than just what this friend owes.
  //
  // Only the two of us matter here:
  //   I paid      -> this friend owes me their own share
  //   they paid   -> I owe them my own share
  //   someone else paid -> no debt between us from this expense
  const mySplit = splits.find((s: any) => s.user_id === userId);
  const friendSplit = splits.find((s: any) => s.user_id === finalFriendId);

  let shareAmt = 0;
  if (isPayerMe) {
    shareAmt = friendSplit ? Number(friendSplit.share_amount) : 0;
  } else if (t.paid_by === finalFriendId) {
    shareAmt = mySplit ? -Number(mySplit.share_amount) : 0;
  } else {
    shareAmt = 0;
  }

  const categoryIcons: Record<string, string> = {
    'food': 'restaurant',
    'travel': 'flight',
    'home': 'home',
    'other': 'receipt-long'
  };
  const hasSettlementIcon = (t as any).type === 'settlement';

  return {
    id: t.id,
    description: t.description,
    totalAmount: Number(t.amount),
    share: shareAmt,
    paidBy: isPayerMe ? 'You' : (friendName || 'Friend'),
    paidByUserId: t.paid_by,
    addedBy: isPayerMe ? 'You' : (friendName || 'Friend'),
    time: new Date(t.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
    icon: hasSettlementIcon ? 'payments' : (categoryIcons[t.category] || 'receipt-long'),
    timestamp: new Date(t.created_at).getTime(),
    status: t.status || 'active',
    type: (t as any).type || 'expense',
    group_id: (t as any).group_id ?? null,
    groupName: (t as any).group_id ? (groupTitleMap[(t as any).group_id] || 'Circle') : null,
  };
}

async function loadFriendTxPage(
  supabase: any,
  ids: string[],
  userId: string,
  friendId: string,
  friendName: string | undefined,
  groupTitleMap: Record<string, string>,
): Promise<{ formatted: Transaction[]; remaining: string[] }> {
  const formatted: Transaction[] = [];
  let offset = 0;
  while (offset < ids.length && formatted.length < HISTORY_PAGE_SIZE) {
    const slice = ids.slice(offset, offset + HISTORY_PAGE_SIZE);
    offset += slice.length;
    const { data: txs, error } = await supabase
      .from('transactions')
      .select(`
        id,
        amount,
        description,
        category,
        paid_by,
        created_at,
        status,
        type,
        group_id,
        transaction_splits (user_id, share_amount)
      `)
      .in('id', slice)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    // Filter 1-on-1 transactions between me and this friend
    const matched = (txs || []).filter((t: any) => {
      const isPayerMe = t.paid_by === userId;
      const isPayerFriend = t.paid_by === friendId;
      const splits = t.transaction_splits || [];

      // Check if both users are involved somehow
      const involvesMe = isPayerMe || splits.some((s: any) => s.user_id === userId);
      const involvesFriend = isPayerFriend || splits.some((s: any) => s.user_id === friendId);

      return involvesMe && involvesFriend;
    });

    // Resolve group titles for any group-originated rows so they can be
    // labeled below, mirroring the groupMap pattern in statement.tsx.
    const groupIds = Array.from(
      new Set(matched.map((t: any) => t.group_id).filter((g: any) => g && !groupTitleMap[g]) as string[])
    );
    if (groupIds.length > 0) {
      const groups = await selectByIds<any>(supabase, 'groups', 'id, title', groupIds);
      for (const g of groups) groupTitleMap[g.id] = g.title || 'Circle';
    }

    for (const t of matched) formatted.push(formatFriendTx(t, userId, friendId, friendName, groupTitleMap));

    // Never hand back more than one page: rows past it go back to the front
    // of the unconsumed ids, ahead of the older slices not read yet.
    if (formatted.length > HISTORY_PAGE_SIZE) {
      const dropped = formatted.splice(HISTORY_PAGE_SIZE).map(t => t.id);
      return { formatted, remaining: [...dropped, ...ids.slice(offset)] };
    }
  }
  return { formatted, remaining: ids.slice(offset) };
}

type ScopeBreakdown = { label: string; balance: number; groupId?: string }[];

// The balance with this friend split by scope (direct plus each circle), from
// the scoped ledger rows. The total is the sum of every scope, which is
// exactly what fetchBalanceMap computes.
async function buildScopeBreakdown(
  supabase: any,
  ledgerRows: Awaited<ReturnType<typeof fetchBalanceRows>>,
  userId: string,
  friendId: string,
  groupTitleMap: Record<string, string>,
): Promise<{ breakdown: ScopeBreakdown; totalBalance: number }> {
  const directBal = balanceMapForScope(ledgerRows, userId, null)[friendId] || 0;
  const ledgerGroupIds = Array.from(
    new Set(ledgerRows.filter(r => r.group_id).map(r => r.group_id as string))
  );
  const ledgerGroupBals = ledgerGroupIds.map(gid => ({
    gid,
    bal: balanceMapForScope(ledgerRows, userId, gid)[friendId] || 0,
  }));
  const totalBalance = ledgerGroupBals.reduce((sum, g) => sum + g.bal, directBal);

  // Same scopes, order and zero filter as handleSettleUp's chooser.
  const openGroupBals = ledgerGroupBals.filter(g => Math.abs(g.bal) > 0.005);
  const breakdown: ScopeBreakdown = [];
  if (Math.abs(directBal) > 0.005) breakdown.push({ label: 'Direct', balance: directBal });
  if (openGroupBals.length > 0) {
    // Titles already resolved cover most circles; only look up ones with no
    // shared history. Display-only, so a failure here just falls back to the
    // chooser's own default label.
    const missing = openGroupBals.map(g => g.gid).filter(gid => !groupTitleMap[gid]);
    if (missing.length > 0) {
      try {
        const extra = await selectByIds<any>(supabase, 'groups', 'id, title', missing);
        for (const g of extra) groupTitleMap[g.id] = g.title || 'Circle';
      } catch {
        // keep default labels
      }
    }
    for (const g of openGroupBals) {
      breakdown.push({ label: groupTitleMap[g.gid] || 'Circle', balance: g.bal, groupId: g.gid });
    }
  }
  return { breakdown, totalBalance };
}

interface FriendData {
  name: string;
  phone: string;
  avatarUrl?: string;
  initials?: string;
  balance: number;
  status: 'owed' | 'owes' | 'settled';
  transactions: Transaction[];
  /** null/undefined = live. An ISO timestamp = this is a cached fallback. */
  cachedAt?: string | null;
}


const ONE_DAY = 24 * 60 * 60 * 1000;


type TimelineFilter = '30days' | '6months' | '1year' | 'all';

// One history row. Memoized so paging in more rows or an unrelated state
// change does not re-render every row already on screen.
const FriendTxRow = React.memo(function FriendTxRow({
  tx,
  index,
  friendName,
  onDelete,
  onPress,
}: {
  tx: Transaction;
  index: number;
  friendName: string;
  onDelete: (tx: Transaction) => void;
  onPress: (tx: Transaction) => void;
}) {
  const isPositive = tx.share > 0;
  const isVoided = tx.status === 'voided' || tx.status === 'rejected' || tx.status === 'disputed';
  const isSettlement = tx.type === 'settlement';

  return (
    <AnimatedListItem index={index}>
    <View
      className={`p-4 rounded-2xl flex-col ${isVoided ? 'opacity-50' : ''}`}
      style={{
        // Opaque, not translucent — a semi-transparent
        // background paired with Android's `elevation` is a
        // known rendering bug there. Same color, precomputed
        // opaque over this app's #fcf9f4 page background.
        backgroundColor: '#fefdfc',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.35)',
        shadowColor: '#1c1917',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 8,
        elevation: 1,
        marginBottom: 12
      }}
    >
      <SwipeableRow
        onDelete={() => onDelete(tx)}
        disabled={isVoided}
        confirmTitle="Void this expense?"
        // Same dual-outcome caveat as the group screen: a
        // non-creator's delete sends a request rather than
        // voting anything, so the copy must hold for both.
        confirmMessage="If you added this, it will be voided and your balance updated. If your friend did, they'll be asked to approve."
        confirmLabel="Continue"
      >
      <AnimatedPressable
        onPress={() => !isVoided && onPress(tx)}
        className="flex-row items-center justify-between"
      >
        <View className="flex-row items-center gap-4 flex-1">
          <View className={`w-12 h-12 bg-surface rounded-full items-center justify-center overflow-hidden ${isVoided ? 'bg-outline-variant/30' : ''}`}>
            <MaterialIcons 
              name={tx.icon as any} 
              size={24} 
              color={isVoided ? "#9ca3af" : (isPositive ? "#004c22" : "#707a6f")} 
            />
          </View>
           <View className="flex-1 mr-2">
             <Text className={`font-semibold text-base ${isVoided ? 'text-outline line-through' : 'text-on-surface'}`} numberOfLines={1}>
               {isSettlement
                 ? (tx.paidBy === 'You' ? `You paid ${friendName.split(' ')[0]}` : `${tx.paidBy.split(' ')[0]} paid you`)
                 : tx.description}
             </Text>
             <Text className="text-xs text-on-surface-variant mt-0.5" numberOfLines={1} style={tabularNums}>
               {isSettlement
                 ? `Payment · ${tx.time}`
                 : `${tx.paidBy} paid ${formatINR(tx.totalAmount)} • ${tx.time}${tx.groupName ? ' • ' + tx.groupName : ''}`}
               {!isSettlement && tx.status === 'settled' && ' • '}
               {!isSettlement && tx.status === 'settled' && (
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
          {/* A settlement is money changing hands, not a new
              charge. Showing it with the same +/- owe colouring
              as an expense made settling look like it had added
              another debt. */}
          {isSettlement ? (
            <View className="items-end">
              <Text className="font-headline-md font-bold text-base" style={[{ color: isVoided ? '#9ca3af' : '#4d5a51' }, tabularNums]}>
                {formatINR(Math.abs(tx.share))}
              </Text>
              <View
                className="flex-row items-center px-2 py-0.5 rounded-full mt-1"
                style={{ backgroundColor: '#caead6' }}
              >
                <MaterialIcons name="check" size={11} color="#004c22" />
                <Text className="text-[10px] font-bold text-primary" style={{ marginLeft: 3 }}>SETTLED</Text>
              </View>
            </View>
          ) : (
            <Text className={`font-headline-md font-bold text-base ${isVoided ? 'text-outline' : (isPositive ? 'text-primary' : 'text-error')}`} style={tabularNums}>
              {isPositive ? '+' : '-'}{formatINR(Math.abs(tx.share))}
            </Text>
          )}
        </View>
      </AnimatedPressable>
      </SwipeableRow>
    </View>
    </AnimatedListItem>
  );
});

export default function FriendDetailScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id, friendName, friendPhone } = useLocalSearchParams<{ id: string; friendName?: string; friendPhone?: string }>();
  const { refreshBalances } = useGlobalBalances();

  const friendId = id as string;

  // Track friends dynamic transaction history states locally
  const [friendsData, setFriendsData] = useState<Record<string, FriendData>>({});

  // Whether this friend's transactions have actually come back from the
  // server yet. Without this the screen cannot tell "balance is genuinely
  // zero" from "the fetch failed or hasn't finished", and the fallback
  // friend object below (balance: 0, status: 'settled') makes the second
  // case look exactly like the first — which is how Settle Up came to say
  // "All settled up!" for a friend the user actually owes money to.
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  // Bumped by Retry. It is a dependency of the focus callback below, so
  // changing it re-runs the exact same fetch rather than a second code path.
  const [loadNonce, setLoadNonce] = useState(0);
  // Ids of older expenses not loaded yet (newest first), for "Show more".
  const pendingTxIds = React.useRef<string[]>([]);
  // Bumped by every focus load; a Show more that started before it is discarded.
  const loadGeneration = React.useRef(0);
  const loadingMoreRef = React.useRef(false);
  const [hasMoreTxs, setHasMoreTxs] = useState(false);
  const [loadingMoreTxs, setLoadingMoreTxs] = useState(false);
  const [timeline, setTimeline] = useState<TimelineFilter>('1year');
  const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);

  // The signed-in user's id, needed outside the fetch closure below to
  // compute a per-scope (direct vs. each shared group) balance breakdown
  // when Settle Up is pressed.
  const [myUserId, setMyUserId] = useState<string | null>(null);

  // Settle Up must target one scope at a time — group debt and direct debt
  // are independently reconciled ledgers that the settlement RPC will not
  // net together. When a friend has more than one non-zero scope, this
  // sheet lets the user pick which one to settle.
  interface SettleScope {
    groupId: string | null;
    label: string;
    balance: number;
  }
  const [settleScopes, setSettleScopes] = useState<SettleScope[]>([]);
  const [isSettleScopeSheetOpen, setIsSettleScopeSheetOpen] = useState(false);

  // Display-only composition of the header balance: the same scopes the
  // Settle Up chooser lists (direct + each shared circle), with the same
  // zero filter and labels. Filled by the load below from the ledger rows it
  // already reads; never used to settle anything.
  const [scopeBreakdown, setScopeBreakdown] = useState<{ label: string; balance: number; groupId?: string }[]>([]);

  // Collaborative Permission Sheets
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [isActionSheetOpen, setIsActionSheetOpen] = useState(false);
  const [isRequestPopupOpen, setIsRequestPopupOpen] = useState(false);

  const [nudgeSending, setNudgeSending] = useState(false);

  // A placeholder friend has no Kinlo account, so a reminder cannot reach them.
  // Unknown (query blocked, offline) counts as "not a placeholder": no invite button.
  const [isPlaceholder, setIsPlaceholder] = useState(false);
  const [inviteSharing, setInviteSharing] = useState(false);
  useEffect(() => {
    setIsPlaceholder(false);
    if (!friendId) return;
    let cancelled = false;
    (async () => {
      try {
        const { supabase } = await import('../../lib/supabase');
        const { data } = await supabase.from('users').select('is_placeholder').eq('id', friendId).maybeSingle();
        if (!cancelled && data?.is_placeholder === true) setIsPlaceholder(true);
      } catch {
        /* fail soft */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [friendId]);

  // Sprout comparison: cosmetic, fails soft, never depends on money data.
  const mySprout = useSprout();
  const [friendSprout, setFriendSprout] = useState<FriendSprout | null>(null);
  useEffect(() => {
    setFriendSprout(null);
    // Only real linked friends have a user id (UUID); skip placeholders.
    const isUserId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(friendId || '');
    if (!isUserId || mySprout.loading || mySprout.hidden) return;
    let cancelled = false;
    fetchFriendSprout(friendId).then(s => {
      if (!cancelled) setFriendSprout(s);
    });
    return () => {
      cancelled = true;
    };
  }, [friendId, mySprout.loading, mySprout.hidden]);

  // Load real transactions from Supabase
  useFocusEffect(
    React.useCallback(() => {
      async function fetchLiveTransactions() {
      loadGeneration.current += 1;
      try {
        const { supabase } = await import('../../lib/supabase');
        const { data: authData } = await getSessionUser();
        const userId = authData?.user?.id;
        if (!userId) {
          throw new Error('You appear to be signed out. Sign in again to see this balance.');
        }
        setMyUserId(userId);

        const finalFriendId = friendId;

        // Only expenses this friend is part of, newest first, 50 at a time.
        // The old query downloaded every expense the caller can see (with
        // splits) on every visit and filtered it here. The id list is cheap;
        // the rest is fetched on "Show more". The balance below comes from the
        // ledger, never from this list, so paging cannot change it.
        //
        // No .is('group_id', null) here: that used to exclude every
        // group-originated expense between this pair, even when both people
        // are participants in the same group expense. That's why a group
        // expense could be invisible on this screen while still showing up in
        // the combined balance below.
        const allIds = await fetchFriendTxIds(supabase, finalFriendId);
        const groupTitleMap: Record<string, string> = {};
        const { formatted, remaining } = await loadFriendTxPage(
          supabase, allIds, userId, finalFriendId, friendName, groupTitleMap,
        );
        pendingTxIds.current = remaining;
        loadGeneration.current += 1;
        setHasMoreTxs(remaining.length > 0);

        // The balance comes from the ledger, not from summing the rows
        // above. Those two used to be computed separately and drifted
        // apart, which is how this screen could show a figure that Home
        // and Settle Up disagreed with. The transaction list below is
        // still built locally — it is a history view, not the balance.
        //
        // Read as scoped ledger rows (one request, same table and filter as
        // fetchBalanceMap) so the header can also show which scopes the
        // figure is made of. The total is the sum of every scope, which is
        // exactly what fetchBalanceMap computes.
        const ledgerRows = await fetchBalanceRows(userId);
        const { breakdown, totalBalance } = await buildScopeBreakdown(supabase, ledgerRows, userId, finalFriendId, groupTitleMap);
        setScopeBreakdown(breakdown);

        const cacheKey = `friendDetail.${friendId}`;
        let nextFriend: FriendData | null = null;
        setFriendsData(prev => {
          const baseFriend = prev[friendId] || { name: friendName || 'Unknown', phone: friendPhone || '' };
          nextFriend = {
            ...baseFriend,
            // Newest first. Nothing sorted these before, so rows arrived in
            // whatever order Postgres returned and a just-added expense
            // could appear part-way down the list.
            transactions: [...formatted].sort((a, b) => b.timestamp - a.timestamp),
            balance: Math.abs(totalBalance),
            status: totalBalance > 0 ? 'owed' : totalBalance < 0 ? 'owes' : 'settled',
            cachedAt: null,
          };
          return { ...prev, [friendId]: nextFriend };
        });
        if (nextFriend) await writeCache(cacheKey, nextFriend);
        setLoadState('ready');
        setLoadError(null);
      } catch (err: any) {
        console.error('Error loading dynamic transactions:', err);
        pendingTxIds.current = [];
        setHasMoreTxs(false);
        const cached = isLikelyNetworkError(err)
          ? await readCache<FriendData>(`friendDetail.${friendId}`)
          : null;
        if (cached) {
          setFriendsData(prev => ({
            ...prev,
            [friendId]: { ...cached.data, cachedAt: cached.cachedAt },
          }));
          setLoadState('ready');
          setLoadError(null);
        } else {
          setLoadState('error');
          logError('friend', err);
          setLoadError(friendlyError(err, 'Could not load this balance.'));
        }
      }
    }

    fetchLiveTransactions();
  }, [friendId, friendName, loadNonce]));

  const { showToast: triggerToast } = useToast();

  // True only once real data (live or cached) is in state. Before that the
  // fallback friend object below is a guess (balance 0 / 'settled'), so the
  // header must not present it as fact.
  const hasData = !!friendsData[friendId];

  const retryLoad = () => {
    setLoadError(null);
    // With no data yet, go back to the skeleton. With stale data on screen,
    // keep it visible: 'ready' hides the banner, and a second failure sets
    // 'error' again so the banner returns.
    setLoadState(hasData ? 'ready' : 'loading');
    setLoadNonce(n => n + 1);
  };

  // Row handlers close over screen state, so rows get stable wrappers that
  // call the latest versions; this is what lets FriendTxRow stay memoized.
  const rowHandlers = React.useRef({ onDelete: (_tx: Transaction) => {}, onPress: (_tx: Transaction) => {} });
  const onRowDelete = React.useCallback((tx: Transaction) => rowHandlers.current.onDelete(tx), []);
  const onRowPress = React.useCallback((tx: Transaction) => rowHandlers.current.onPress(tx), []);

  const loadMoreTxs = async () => {
    if (loadingMoreRef.current || !myUserId || pendingTxIds.current.length === 0) return;
    loadingMoreRef.current = true;
    const generation = loadGeneration.current;
    setLoadingMoreTxs(true);
    try {
      const { supabase } = await import('../../lib/supabase');
      const { formatted, remaining } = await loadFriendTxPage(
        supabase, pendingTxIds.current, myUserId, friendId, friendName, {},
      );
      // A focus reload replaced the list while this was loading.
      if (generation !== loadGeneration.current) return;
      pendingTxIds.current = remaining;
      setHasMoreTxs(remaining.length > 0);
      setFriendsData(prev => {
        const base = prev[friendId];
        if (!base) return prev;
        const have = new Set(base.transactions.map(t => t.id));
        const merged = [...base.transactions, ...formatted.filter(t => !have.has(t.id))];
        return { ...prev, [friendId]: { ...base, transactions: merged.sort((a, b) => b.timestamp - a.timestamp) } };
      });
    } catch (err) {
      console.warn('Could not load older transactions:', err);
      triggerToast('Could not load older transactions.');
    } finally {
      loadingMoreRef.current = false;
      setLoadingMoreTxs(false);
    }
  };

  // Resolve current active friend data
  let friend = friendsData[friendId];
  if (!friend) {
    // No UUID-derived guess here — a wrong-looking name is worse than none.
    // The header renders a skeleton instead of this until loadState settles.
    const name = friendName || '';
    const phone = friendPhone || '';
    const initials = name ? name.split(' ').map(n => n.charAt(0)).join('').toUpperCase().slice(0, 2) : '';
    friend = {
      name,
      phone,
      balance: 0,
      status: 'settled',
      transactions: [],
      initials
    };
  }

  const handleAddExpense = () => {
    router.push({
      pathname: '/expense/amount',
      params: {
        friendId: friendId,
        friendName: friend.name
      }
    });
  };

  const navigateToSettleUp = (scope: { groupId: string | null; label: string; balance: number }) => {
    setIsSettleScopeSheetOpen(false);
    router.push({
      pathname: '/settle-up',
      params: {
        friendId: friendId,
        friendName: friend.name,
        balance: Math.abs(scope.balance).toFixed(2),
        status: scope.balance > 0 ? 'owed' : 'owes',
        groupId: scope.groupId || undefined,
        groupName: scope.groupId ? scope.label : undefined,
      }
    });
  };

  const handleSettleUp = async () => {
    // Never report "settled" on the strength of data we don't have. The
    // fallback friend object is balance: 0 / status: 'settled', so without
    // these two guards an unfinished or failed load is reported to the user
    // as a zero balance — telling someone they owe nothing when they do.
    if (loadState === 'loading') {
      triggerToast('Still loading this balance — try again in a moment.');
      return;
    }
    if (loadState === 'error') {
      triggerToast(loadError ? `Could not load balance: ${loadError}` : 'Could not load this balance. Pull to refresh and try again.');
      return;
    }

    if (friend.status === 'settled' || friend.balance <= 0.01) {
      triggerToast('All settled up! No outstanding balance.');
      return;
    }

    if (!myUserId) {
      triggerToast('Still loading — try again in a moment.');
      return;
    }

    // The balance shown above sums every scope together (direct + each
    // shared group), but the settlement RPC only ever settles one scope per
    // call — group debt and direct debt are independently reconciled
    // ledgers that are never netted against each other. Settling straight
    // off the combined total (as this used to do) tried to clear a scope
    // that was often still zero, which the DB correctly rejected as
    // "already square" even though the friend genuinely owed money in a
    // different scope.
    try {
      const rows = await fetchBalanceRows(myUserId);

      const scopes: { groupId: string | null; label: string; balance: number }[] = [];

      const directBal = balanceMapForScope(rows, myUserId, null)[friendId] || 0;
      if (Math.abs(directBal) > 0.005) {
        scopes.push({ groupId: null, label: 'Direct', balance: directBal });
      }

      const groupIds = Array.from(
        new Set(rows.filter(r => r.group_id).map(r => r.group_id as string))
      );
      const groupBalances = groupIds
        .map(gid => ({ gid, bal: balanceMapForScope(rows, myUserId, gid)[friendId] || 0 }))
        .filter(g => Math.abs(g.bal) > 0.005);

      if (groupBalances.length > 0) {
        const { supabase } = await import('../../lib/supabase');
        const groups = await selectByIds<any>(supabase, 'groups', 'id, title', groupBalances.map(g => g.gid));
        const groupTitleMap: Record<string, string> = {};
        for (const g of groups) groupTitleMap[g.id] = g.title || 'Circle';
        for (const g of groupBalances) {
          scopes.push({ groupId: g.gid, label: groupTitleMap[g.gid] || 'Circle', balance: g.bal });
        }
      }

      if (scopes.length === 0) {
        // The combined total said non-zero, but every individual scope
        // rounds to zero (a rounding edge case) — treat as settled rather
        // than showing an empty chooser.
        triggerToast('All settled up! No outstanding balance.');
        return;
      }

      if (scopes.length === 1) {
        navigateToSettleUp(scopes[0]);
        return;
      }

      setSettleScopes(scopes);
      setIsSettleScopeSheetOpen(true);
    } catch (err) {
      console.error('Could not compute settle-up scopes:', err);
      triggerToast('Could not check this balance. Please try again.');
    }
  };

  // Core Functionality Audit's payment-reminder gap (P1 #5) / engagement
  // audit feature A. send_debt_nudge() (0052) already proves the debt and
  // enforces the per-pair cooldown; this just calls it and surfaces the
  // result. Gated on friend.status === 'owed' in the JSX below, but the RPC
  // re-derives the debt itself from simplified_settlements — the same
  // source lib/balances.ts reads — so a stale client-side status can never
  // send a reminder for a debt that no longer exists.
  const handleSendReminder = async () => {
    if (nudgeSending || !friendId) return;
    setNudgeSending(true);
    try {
      const { data: authData } = await getSessionUser();
      const senderName = authData?.user?.user_metadata?.full_name || 'Someone';

      const result = await sendDebtNudge(friendId, senderName);
      if (result.reason === 'unreachable') setIsPlaceholder(true);
      triggerToast(describeNudgeResult(result, friend.name || 'this friend'));
    } catch (err: any) {
      console.error('Could not send reminder:', err);
      triggerToast('Could not send a reminder right now.');
    } finally {
      setNudgeSending(false);
    }
  };

  // Invite a friend who is not on Kinlo, with what they owe and where to get the app.
  const handleInviteFriend = async () => {
    if (inviteSharing) return;
    setInviteSharing(true);
    try {
      let connectLink: string | null = null;
      try {
        connectLink = (await getMyInvite()).link;
      } catch {
        /* still invite without the connect link */
      }
      const owed = friend.status === 'owed' ? friend.balance : null;
      await Share.share({ message: inviteForOwedMessage(friend.name || null, owed, connectLink) });
    } catch (err: any) {
      console.warn('Invite share failed:', err?.message);
    } finally {
      setInviteSharing(false);
    }
  };

  // Timeline Filtering math
  const getFilteredTransactions = () => {
    const NOW = Date.now();
    const limit = {
      '30days': 30 * ONE_DAY,
      '6months': 180 * ONE_DAY,
      '1year': 365 * ONE_DAY,
      'all': Infinity
    }[timeline];

    return friend.transactions.filter(t => {
      const elapsed = NOW - t.timestamp;
      return elapsed <= limit;
    });
  };

  const handleTxPress = (tx: Transaction) => {
    setSelectedTx(tx);
    setIsActionSheetOpen(true);
  };

  // Perform Delete / Request permission
  const handleDeleteTx = async (txOverride?: Transaction) => {
    const tx = txOverride ?? selectedTx;
    setIsActionSheetOpen(false);
    if (!tx) return;

    if (tx.addedBy === 'You') {
      try {
        const { data: authData } = await getSessionUser();
        const currentUserId = authData?.user?.id;

        // One call: the status change and the rebuild of every affected pair
        // happen in a single database transaction.
        //
        // This used to be an update() followed by a separate
        // recalculatePairSettlements(friendId), with the rebuild in a catch
        // that logged "non-critical" and fell through to a success toast. Two
        // things were wrong with that. A failure between the two left the
        // expense voided and the ledger stale, permanently and silently. And
        // the scope came from this screen rather than from the expense: on a
        // three-person expense the third party kept their share of something
        // that no longer counted. See migrations/0015_void_transaction.sql.
        const { voidTransaction } = await import('../../lib/recalculateSettlements');
        const voidError = await voidTransaction(tx.id);

        if (voidError) {
          console.error('Void failed:', voidError.message);
          triggerToast('Could not void this transaction. Please try again.');
          return;
        }

        await refreshBalances();

        // Direct action permitted: mark item as voided
        const updatedTxs = friend.transactions.map(t =>
          t.id === tx.id ? { ...t, status: 'voided' } : t
        );

        // Re-read the balance from the ledger the RPC above just rebuilt,
        // rather than re-summing the rows locally. Summing here is what let
        // this screen drift away from Home and Settle Up in the first place.
        let newBalance = friend.balance;
        try {
          const { supabase } = await import('../../lib/supabase');
          const ledgerRows = await fetchBalanceRows(currentUserId as string);
          const titles: Record<string, string> = {};
          for (const sc of scopeBreakdown) if (sc.groupId) titles[sc.groupId] = sc.label;
          const rebuilt = await buildScopeBreakdown(supabase, ledgerRows, currentUserId as string, friendId as string, titles);
          newBalance = rebuilt.totalBalance;
          setScopeBreakdown(rebuilt.breakdown);
        } catch (balErr) {
          console.warn('Could not re-read balance after void:', balErr);
        }

        setFriendsData(prev => ({
          ...prev,
          [friendId]: {
            ...friend,
            transactions: updatedTxs,
            balance: Math.abs(newBalance),
            status: statusFor(newBalance)
          }
        }));

        triggerToast('Transaction voided successfully!');
        
        // P-6: Notify friend about deleted expense
        if (tx.paidByUserId) {
          const counterpartyId = tx.paidByUserId === currentUserId ? friendId : tx.paidByUserId;
          dispatchPushNotification(
            [counterpartyId],
            'Expense Deleted',
            `${authData?.user?.user_metadata?.full_name || 'Someone'} deleted the expense: ${tx.description}.`
          );
        }
      } catch (err) {
        console.error('Error voiding transaction:', err);
        triggerToast('Failed to void transaction.');
      }
    } else {
      // Intercept with Collaborative Permission Modal. If this was triggered
      // from a swipe (tx passed explicitly, not via the tap-driven Actions
      // Sheet), selectedTx won't be populated yet — the request popup and
      // handleSendRequest below both read it for display/notification.
      if (tx !== selectedTx) setSelectedTx(tx);
      setIsRequestPopupOpen(true);
    }
  };


  const handleSendRequest = () => {
    setIsRequestPopupOpen(false);
    triggerToast(`Request sent to ${friend.name}!`);
    
    // P-6: Notify Creator
    if (selectedTx?.paidByUserId) {
      dispatchPushNotification(
        [selectedTx.paidByUserId],
        'Deletion Request 🗑️',
        `Someone requested to delete: ${selectedTx.description}. Tap to approve.`,
        { action: 'approve_delete' }
      );
    }
  };

  const filteredTxs = getFilteredTransactions();
  rowHandlers.current = { onDelete: (tx) => handleDeleteTx(tx), onPress: (tx) => handleTxPress(tx) };

  // "How this adds up" block under the big header amount: the header is the
  // total across every scope, so list each scope. Hidden if the parts no longer
  // sum to the header (e.g. after a void changes the balance until the next
  // reload), so it can never contradict the number above it.
  const headerSignedTotal =
    friend.status === 'owed' ? friend.balance : friend.status === 'owes' ? -friend.balance : 0;
  const breakdownSum = scopeBreakdown.reduce((sum, s) => sum + s.balance, 0);
  const showBreakdown =
    hasData &&
    friend.status !== 'settled' &&
    scopeBreakdown.length > 0 &&
    Math.abs(breakdownSum - headerSignedTotal) <= 1;
  const phraseINR = (n: number) => `${n > 0 ? 'owes you' : 'you owe'} ${formatINR(Math.abs(n))}`;
  const renderBreakdown = () => {
    if (!showBreakdown) return null;
    if (scopeBreakdown.length === 1) {
      const only = scopeBreakdown[0];
      return (
        <Text className="text-xs text-on-surface-variant text-center mt-1 max-w-full" numberOfLines={1}>
          {only.groupId ? `All of this is in ${only.label}` : 'All of this is direct, outside circles'}
        </Text>
      );
    }
    const rowCls = 'flex-row items-center justify-between gap-3 py-1.5';
    return (
      <View className="w-full mt-3 px-4 py-3 rounded-xl bg-surface-container-low">
        <Text className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider mb-1">How this adds up</Text>
        {scopeBreakdown.map((s, i) => {
          const inner = (
            <>
              <Text className="flex-1 text-sm text-on-surface" numberOfLines={1}>{s.groupId ? s.label : 'Outside circles'}</Text>
              <Text className={`text-sm font-semibold ${s.balance > 0 ? 'text-primary' : 'text-error'}`} style={tabularNums} numberOfLines={1}>{phraseINR(s.balance)}</Text>
            </>
          );
          return s.groupId ? (
            <AnimatedPressable
              key={`${s.groupId}-${i}`}
              onPress={() => router.push({ pathname: `/group/${s.groupId}`, params: { title: s.label } })}
              className={rowCls}
            >
              {inner}
            </AnimatedPressable>
          ) : (
            <View key={`direct-${i}`} className={rowCls}>{inner}</View>
          );
        })}
        <View className={`${rowCls} border-t border-outline-variant mt-1 pt-2`}>
          <Text className="flex-1 text-sm font-bold text-on-surface">Total</Text>
          <Text className={`text-sm font-bold ${headerSignedTotal > 0 ? 'text-primary' : 'text-error'}`} style={tabularNums} numberOfLines={1}>{phraseINR(headerSignedTotal)}</Text>
        </View>
      </View>
    );
  };

  // Button emphasis follows the balance: while money is owed either way, Settle
  // Up is the filled primary action. Zero or not-yet-loaded keeps today's styling.
  const emphasiseSettle = hasData && friend.status !== 'settled' && friend.balance > 0.01;

  return (
    <View className="flex-1 bg-background">
      {/* Top App Bar */}
      <View 
        className="px-5 pb-4 flex-row justify-between items-center z-50 border-b border-outline-variant/35 shadow-sm"
        style={{ 
          paddingTop: Math.max(insets.top, 24),
          backgroundColor: 'rgba(252, 249, 244, 0.72)' 
        }}
      >
        <View className="flex-row items-center gap-4">
          <AnimatedPressable 
            onPress={() => router.back()}
            className="w-10 h-10 items-center justify-center rounded-full active:bg-surface-container"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <MaterialIcons name="arrow-back" size={24} color="#004c22" />
          </AnimatedPressable>
          <Text className="font-headline-md font-bold text-primary text-xl">Kinlo</Text>
        </View>
        <View className="w-10 h-10 rounded-full border border-outline-variant bg-surface-container items-center justify-center overflow-hidden">
          <Avatar
            uri={friend.avatarUrl}
            initials={friend.initials}
            textClassName="text-primary font-bold text-sm"
          />
        </View>
      </View>

      <OfflineBanner cachedAt={friend.cachedAt} />

      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 120 }}>
        <View className="px-5 pt-8 max-w-xl mx-auto w-full flex-col items-center">
          
          {/* Friend Profile Header */}
          <View className="items-center mb-6 w-full">
            <View className="w-20 h-20 rounded-full border-2 border-white shadow-sm mb-4 bg-secondary-container items-center justify-center overflow-hidden">
              <Avatar
                uri={friend.avatarUrl}
                initials={friend.initials}
                textClassName="text-primary font-bold text-2xl"
              />
            </View>
            {friend.name
              ? <Text className="text-2xl font-bold text-on-surface mb-1">{friend.name}</Text>
              : <Skeleton width={140} height={22} radius={6} style={{ marginBottom: 4 }} />}
            {friend.phone ? (
              <Text className="text-sm text-on-surface-variant mb-4">{friend.phone}</Text>
            ) : (
              <View className="mb-4" />
            )}

            {/* Net Balance Status Badge. Without loaded data, never claim a
                status: skeleton while loading, a neutral dash on failure. */}
            {!hasData && loadState !== 'error' && (
              <View className="flex-col items-center">
                <Skeleton width={96} height={26} radius={13} style={{ marginBottom: 8 }} />
                <Skeleton width={150} height={40} radius={8} />
              </View>
            )}

            {!hasData && loadState === 'error' && (
              <View className="flex-col items-center">
                <View className="flex-row items-center gap-2 bg-surface-container-highest px-4 py-1.5 rounded-full mb-2">
                  <View className="w-2 h-2 rounded-full bg-outline" />
                  <Text className="text-on-surface-variant font-semibold text-xs uppercase tracking-wider">Balance unavailable</Text>
                </View>
                <Text className="text-4xl font-bold text-outline">—</Text>
              </View>
            )}

            {hasData && friend.status === 'owed' && (
              <View className="flex-col items-center">
                <View className="flex-row items-center gap-2 bg-[#DCFCE7] px-4 py-1.5 rounded-full mb-2">
                  <View className="w-2 h-2 rounded-full bg-primary" />
                  <Text className="text-primary font-semibold text-xs uppercase tracking-wider">You are owed</Text>
                </View>
                <Text className="text-4xl font-bold text-primary" style={tabularNums} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{formatINR(friend.balance, { signed: true })}</Text>
                <AnimatedPressable
                  onPress={handleSendReminder}
                  disabled={nudgeSending}
                  className="flex-row items-center gap-1.5 mt-3 px-4 py-2 rounded-full bg-primary-container active:scale-95 duration-100"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <MaterialIcons name="notifications-none" size={16} color="white" />
                  <Text className="text-white font-semibold text-xs">
                    {nudgeSending ? 'Sending…' : 'Send Reminder'}
                  </Text>
                </AnimatedPressable>
                {renderBreakdown()}
                {isPlaceholder && (
                  <AnimatedPressable
                    onPress={handleInviteFriend}
                    disabled={inviteSharing}
                    accessibilityRole="button"
                    accessibilityLabel={`Invite ${friend.name || 'friend'} to Kinlo`}
                    className="flex-row items-center gap-1.5 mt-2 px-4 py-2 rounded-full border border-primary active:scale-95 duration-100"
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <MaterialIcons name="person-add-alt" size={16} color="#004c22" />
                    <Text className="text-primary font-semibold text-xs" numberOfLines={1}>
                      {`Invite ${((friend.name || '').trim().split(/\s+/)[0]) || 'friend'} · ${formatINR(friend.balance)}`}
                    </Text>
                  </AnimatedPressable>
                )}
                {friend.balance > 0.01 && (
                  <Text className="text-xs text-on-surface-variant text-center mt-2 max-w-full" numberOfLines={1}>
                    {(() => {
                      const first = (friend.name || '').trim().split(/\s+/)[0];
                      const who = !first || first === 'Unknown' ? 'this friend' : first;
                      return `Reminds ${who} of ${formatINR(friend.balance)}`;
                    })()}
                  </Text>
                )}
              </View>
            )}

            {hasData && friend.status === 'owes' && (
              <View className="flex-col items-center">
                <View className="flex-row items-center gap-2 bg-error-container px-4 py-1.5 rounded-full mb-2">
                  <View className="w-2 h-2 rounded-full bg-error" />
                  <Text className="text-error font-semibold text-xs uppercase tracking-wider">You owe</Text>
                </View>
                <Text className="text-4xl font-bold text-error" style={tabularNums} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{formatINR(-Math.abs(friend.balance))}</Text>
                {renderBreakdown()}
              </View>
            )}

            {hasData && friend.status === 'settled' && (
              <View className="flex-col items-center">
                <View className="flex-row items-center gap-2 bg-surface-container-highest px-4 py-1.5 rounded-full mb-2">
                  <View className="w-2 h-2 rounded-full bg-outline" />
                  <Text className="text-on-surface-variant font-semibold text-xs uppercase tracking-wider">Settled</Text>
                </View>
                <Text className="text-4xl font-bold text-outline">Settled</Text>
              </View>
            )}
          </View>

          {/* Action Buttons */}
          <View className="flex-row gap-3 w-full mb-8">
            <AnimatedPressable 
              onPress={handleAddExpense}
              className={emphasiseSettle
                ? 'flex-1 py-3.5 rounded-2xl items-center border border-outline-variant bg-white/40 active:scale-95 duration-100'
                : 'flex-1 bg-primary py-3.5 rounded-2xl items-center shadow-md shadow-primary/20 active:scale-95 duration-100'}
            >
              <Text className={emphasiseSettle ? 'text-on-surface font-semibold text-base' : 'text-white font-semibold text-base'}>Add Expense</Text>
            </AnimatedPressable>
            <AnimatedPressable 
              onPress={handleSettleUp}
              className={emphasiseSettle
                ? 'flex-1 bg-primary py-3.5 rounded-2xl items-center shadow-md shadow-primary/20 active:scale-95 duration-100'
                : 'flex-1 py-3.5 rounded-2xl items-center border active:scale-95 duration-100'}
              style={emphasiseSettle ? undefined : {
                backgroundColor: 'rgba(255, 255, 255, 0.72)',
                borderColor: 'rgba(255, 255, 255, 0.35)',
              }}
            >
              <Text
                className={emphasiseSettle ? 'text-white font-semibold text-base' : 'text-primary font-semibold text-base'}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={hasData && friend.balance > 0.01 ? tabularNums : undefined}
              >{hasData && friend.balance > 0.01 ? `Settle ${formatINR(friend.balance)}` : 'Settle Up'}</Text>
            </AnimatedPressable>
          </View>

          <View className="w-full h-px bg-outline-variant/30 mb-6" />

          {!mySprout.loading && !mySprout.hidden && friendSprout && (
            <View className="w-full mb-6">
              <SproutCompare
                me={{ stage: mySprout.stage, blossoms: mySprout.blossoms, points: mySprout.points, level: mySprout.level, levelName: mySprout.levelName }}
                friend={friendSprout}
                friendName={friend.name}
              />
            </View>
          )}

          {/* Transaction History Section Header with Filter Pill */}
          <View className="w-full">
            <View className="flex-row items-center justify-between mb-4">
              <Text className="font-headline-md text-lg font-semibold text-on-surface">Transaction History</Text>
              
              {/* Timeline Filter Trigger Badge */}
              <AnimatedPressable 
                onPress={() => setIsFilterSheetOpen(true)}
                className="flex-row items-center gap-1 bg-surface-container-high px-3 py-1.5 rounded-full border border-outline-variant/30 active:scale-95"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <MaterialIcons name="calendar-today" size={12} color="#004c22" />
                <Text className="text-primary text-[10px] font-bold uppercase tracking-wider pl-1">
                  {timeline === '30days' ? '30 Days' : timeline === '6months' ? '6 Months' : timeline === '1year' ? '1 Year' : 'All Time'}
                </Text>
                <MaterialIcons name="keyboard-arrow-down" size={14} color="#004c22" />
              </AnimatedPressable>
            </View>
            
            {/* Stateful Transaction Card Feeds */}
            <View className="gap-4">
              {/* A refresh failed but earlier data is still showing: keep it,
                  and say it may be out of date instead of replacing it. */}
              {loadState === 'error' && hasData && (
                <View className="flex-row items-center justify-between px-4 py-3 rounded-2xl bg-error-container">
                  <Text className="flex-1 text-error text-xs font-medium pr-3">
                    Couldn't refresh. What you see may be out of date.
                  </Text>
                  <AnimatedPressable onPress={retryLoad} className="px-3 py-1.5 rounded-full bg-error" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                    <Text className="text-white font-semibold text-xs">Retry</Text>
                  </AnimatedPressable>
                </View>
              )}
              {loadState === 'loading' ? (
                // Distinct from the empty state below on purpose. "No
                // transactions" and "not loaded yet" mean opposite things, and
                // this screen already guards against conflating them elsewhere.
                [0, 1, 2, 3].map(i => (
                  <View
                    key={`skeleton-${i}`}
                    className="p-4 rounded-2xl"
                    style={{
                      backgroundColor: 'rgba(255,255,255,0.72)',
                      borderWidth: 1,
                      borderColor: 'rgba(0,0,0,0.05)',
                      marginBottom: 12,
                    }}
                  >
                    <SkeletonListRow avatarSize={44} />
                  </View>
                ))
              ) : loadState === 'error' && !hasData ? (
                // Never fall through to "No transactions" on a failed load —
                // that says there is no history when we simply could not get it.
                <View className="py-10 px-6 items-center justify-center bg-white/40 border border-dashed border-outline-variant/60 rounded-3xl">
                  <MaterialIcons name="error-outline" size={36} color="#b91c1c" />
                  <Text className="text-on-surface font-bold text-base mb-1 mt-3">Could not load history</Text>
                  <Text className="text-on-surface-variant text-center text-sm">
                    {`Couldn't load your history${friend.name ? ` with ${friend.name}` : ''}. Their balance isn't shown because it may be out of date.`}
                  </Text>
                  <AnimatedPressable onPress={retryLoad} className="mt-4 bg-primary px-6 py-3 rounded-xl">
                    <Text className="text-white font-semibold">Try Again</Text>
                  </AnimatedPressable>
                </View>
              ) : filteredTxs.length === 0 ? (
                <View className="py-12 items-center justify-center bg-white/40 border border-dashed border-outline-variant/60 rounded-3xl">
                  <MaterialIcons name="event-busy" size={32} color="#707a6f" className="mb-2" />
                  <Text className="text-on-surface-variant font-medium text-sm">No transactions in selected timeline</Text>
                  {hasData && friend.status !== 'settled' && timeline !== 'all' && friend.transactions.length > 0 && (
                    <Text className="text-on-surface-variant text-center text-xs mt-2 px-6">
                      Your balance includes older activity — change the timeline to see it.
                    </Text>
                  )}
                </View>
              ) : (
                filteredTxs.map((tx, txIndex) => (
                  <FriendTxRow
                    key={tx.id}
                    tx={tx}
                    index={txIndex}
                    friendName={friend.name}
                    onDelete={onRowDelete}
                    onPress={onRowPress}
                  />
                ))
              )}
              {hasData && hasMoreTxs && loadState !== 'loading' && (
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
          </View>

        </View>
      </ScrollView>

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
            {/* Top drag pill indicator */}
            <View className="w-10 h-1 bg-outline-variant/60 rounded-full self-center mb-6" />

            <Text className="font-headline text-lg font-bold text-on-surface mb-2">Timeline Filter</Text>
            <Text className="text-sm text-on-surface-variant mb-6">Select a period to display transaction histories</Text>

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
                <Text className="font-headline text-lg font-bold text-on-surface">{selectedTx.description}</Text>
                <Text className="text-sm text-on-surface-variant mt-1">
                  Added by {selectedTx.addedBy === 'You' ? 'You' : selectedTx.addedBy}
                </Text>
              </View>
            )}

            <View className="gap-4">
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

              {selectedTx && Math.abs(selectedTx.share) > 0 && selectedTx.status !== 'settled' && (
                <AnimatedPressable
                  onPress={() => {
                    setIsActionSheetOpen(false);
                    router.push({
                      pathname: '/settle-up',
                      params: {
                        friendId: friendId,
                        friendName: friend.name,
                        balance: Math.abs(selectedTx.share).toFixed(2),
                        status: selectedTx.share > 0 ? 'owed' : 'owes',
                        groupId: selectedTx.group_id || undefined,
                        groupName: selectedTx.groupName || undefined,
                        transactionId: selectedTx.id,
                        transactionDescription: selectedTx.description
                      }
                    });
                  }}
                  className="w-full h-14 bg-primary rounded-2xl flex-row items-center px-4"
                  style={{ marginBottom: 10 }}
                >
                  <MaterialIcons name="check-circle" size={22} color="white" />
                  <Text className="text-white font-semibold text-base pl-3" style={{ marginLeft: 8 }}>
                    Settle this Expense ({formatINR(Math.abs(selectedTx.share))})
                  </Text>
                </AnimatedPressable>
              )}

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
                <MaterialIcons name="delete" size={22} color="#ba1a1a" />
                <Text className="text-error font-semibold text-base pl-3" style={{ marginLeft: 8 }}>
                  Delete Transaction
                </Text>
              </AnimatedPressable>
            </View>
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
              <MaterialIcons name="lock-outline" size={24} color="#ba1a1a" />
            </View>

            <Text className="font-headline text-lg font-bold text-on-surface text-center mb-2">Request Permission?</Text>
            <Text className="text-sm text-on-surface-variant text-center leading-relaxed mb-6">
              Only <Text className="font-bold">{friend.name}</Text> can modify this expense directly since they recorded it. Would you like to send a request to {friend.name.split(' ')[0]}?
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

      {/* 4. Settle Scope Chooser — shown only when this friend's balance spans
             more than one scope (direct + one or more shared groups). Each
             scope is an independently reconciled ledger and the settle-up
             RPC will not net them together, so the user picks one. */}
      <Modal
        visible={isSettleScopeSheetOpen}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setIsSettleScopeSheetOpen(false)}
      >
        <AnimatedPressable
          className="flex-1 bg-black/40 justify-end"
          onPress={() => setIsSettleScopeSheetOpen(false)}
        >
          <View
            className="w-full rounded-t-3xl p-6"
            style={{ backgroundColor: '#fcf9f4', borderTopWidth: 1, borderTopColor: 'rgba(255, 255, 255, 0.4)' }}
          >
            <View className="w-10 h-1 bg-outline-variant/60 rounded-full self-center mb-6" />
            <Text className="font-headline text-lg font-bold text-on-surface mb-2">Settle which balance?</Text>
            <Text className="text-sm text-on-surface-variant mb-6">
              You and {friend.name.split(' ')[0]} have separate balances in different places — pick one to settle.
            </Text>

            <View className="gap-3">
              {settleScopes.map((scope) => {
                const owed = scope.balance > 0;
                return (
                  <AnimatedPressable
                    key={scope.groupId ?? 'direct'}
                    onPress={() => navigateToSettleUp(scope)}
                    className="p-4 rounded-2xl flex-row justify-between items-center"
                    style={{
                      backgroundColor: 'rgba(255,255,255,0.6)',
                      borderWidth: 1,
                      borderColor: 'rgba(255, 255, 255, 0.35)',
                      marginBottom: 10,
                    }}
                  >
                    <View>
                      <Text className="font-semibold text-base text-on-surface">{scope.label}</Text>
                      <Text className="text-xs text-on-surface-variant mt-0.5">{owed ? 'You are owed' : 'You owe'}</Text>
                    </View>
                    <Text className={`font-headline-md font-bold text-base ${owed ? 'text-primary' : 'text-error'}`} style={tabularNums}>
                      {owed ? '+' : '-'}{formatINR(Math.abs(scope.balance))}
                    </Text>
                  </AnimatedPressable>
                );
              })}
            </View>
          </View>
        </AnimatedPressable>
      </Modal>
    </View>
  );
}
