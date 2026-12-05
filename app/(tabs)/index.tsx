import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { View, Text, ScrollView, TextInput, FlatList, ActivityIndicator, RefreshControl, Modal, Pressable } from 'react-native';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { AnimatedListItem } from '../../components/AnimatedListItem';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTabBarBottom } from '../../hooks/useTabBarBottom';
import { useSmsCapture } from '../../hooks/useSmsCapture';
import { useRouter, useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Contacts from 'expo-contacts/legacy';
import { useGlobalBalances } from '../../context/GlobalBalancesContext';
import { supabase } from '../../lib/supabase';
import { getRelatedUsers } from '../../lib/friendFetcher';
import { fetchBalances } from '../../lib/balances';
import { fetchUnreadActivityCount } from '../../lib/activity';
import { fetchPendingConnectionCount } from '../../lib/connections';
import { personalMonthSummary } from '../../lib/personalTransactions';
import { withOfflineFallback } from '../../lib/offlineCache';
import { Avatar } from '../../components/Avatar';
import AddFriendModal from '../../components/AddFriendModal';
import { AddNumberCard } from '../../components/AddNumberCard';
import { SproutHomeCard } from '../../components/sprout/SproutHomeCard';
import { Skeleton, SkeletonListRow } from '../../components/Skeleton';
import { OfflineBanner } from '../../components/OfflineBanner';
import { FirstRunHintCard } from '../../components/FirstRunHintCard';
import { useFirstRunHints } from '../../lib/useFirstRunHints';
import { formatINR, tabularNums } from '../../lib/format';
import { getSessionUser } from '../../lib/currentUser';
import { getDataVersion, markFetched, shouldRefetch } from '../../lib/dataFreshness';

interface Friend {
  id: string;
  name: string;
  fullName: string;
  phoneNumber: string;
  balance: number;
  status: 'owed' | 'owes' | 'settled';
  image?: string;
  initials?: string;
}

interface RecentActivity {
  id: string;
  description: string;
  amount: number;
  category: string;
  paidByName: string;
  isOwed: boolean;
  displayAmount: number;
  date: string;
  counterpartyId?: string;
  groupId?: string;
  groupName?: string;
  friendName?: string;
  locationLabel?: string;
  status?: string;
  /**
   * 'expense' or 'settlement'. This field was missing entirely, so the
   * settlement check on the card always read undefined and every payment
   * rendered as an ordinary expense — including the payments icon, which had
   * never worked for the same reason.
   */
  type?: string;
}

const getBorderColor = (friend: Friend) => {
  if (friend.status === 'owed') return 'border-primary';
  if (friend.status === 'owes') return 'border-error';
  return 'border-[#bfc9bd]';
};

const getBalanceTextColor = (friend: Friend) => {
  if (friend.status === 'owed') return 'text-primary';
  if (friend.status === 'owes') return 'text-error';
  return 'text-on-surface-variant';
};

const getBalanceLabel = (friend: Friend) => {
  // Whole rupees, except under ₹1 where rounding would show a coloured ₹0.
  const decimals = Math.abs(friend.balance) < 1 ? 2 : 0;
  if (friend.status === 'owed') return formatINR(friend.balance, { decimals, signed: true });
  if (friend.status === 'owes') return formatINR(-friend.balance, { decimals });
  return 'Settled';
};

// One avatar in the friends strip. Memoized so a balance refresh only
// re-renders the chips whose friend actually changed.
const FriendChip = React.memo(function FriendChip({
  friend,
  label,
  index,
  onOpen,
}: {
  friend: Friend;
  label: string;
  index: number;
  onOpen: (friend: Friend) => void;
}) {
  return (
    <AnimatedListItem index={index}>
      <AnimatedPressable onPress={() => onOpen(friend)} className="items-center gap-1.5">
        <View
          className={`w-16 h-16 rounded-full border-[3px] p-[2px] bg-surface ${getBorderColor(friend)}`}
        >
          <Avatar uri={friend.image} initials={friend.initials} />
        </View>
        <View className="items-center">
          <Text className="text-xs font-semibold text-on-surface max-w-[80px]" numberOfLines={1}>{label}</Text>
          <Text className={`text-[10px] font-bold mt-0.5 ${getBalanceTextColor(friend)}`} style={tabularNums}>
            {getBalanceLabel(friend)}
          </Text>
        </View>
      </AnimatedPressable>
    </AnimatedListItem>
  );
});

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { reserved: tabBarReserved } = useTabBarBottom();
  const router = useRouter();
  // Count of phone payments waiting to be added (0 unless SMS capture is on); badge on the personal-spending icon.
  const { waiting: smsWaiting } = useSmsCapture();
  const { totalBalance, outstanding: balanceRows, loading: balancesLoading, error: balancesError, cachedAt: balancesCachedAt, refreshBalances } = useGlobalBalances();
  // The context keeps the previous snapshot when a refresh fails, so `error`
  // alone can't tell "no data ever" from "stale-but-real data". Only show the
  // error branch if a balance has never loaded successfully this session and
  // no offline cache is standing in for it.
  const balanceEverLoaded = useRef(false);
  // The context goes back to loading when the signed-in user changes, so a
  // new user starts without the previous one's "loaded" flag.
  if (balancesLoading) balanceEverLoaded.current = false;
  else if (!balancesError) balanceEverLoaded.current = true;
  const balanceFailed = !!balancesError && !balancesLoading && !balanceEverLoaded.current && !balancesCachedAt;

  // Oldest cachedAt across every source feeding this screen — the one
  // OfflineBanner shown reflects the stalest thing on the page, not just
  // whichever fetch happened to fail last. Each source writes its own slot
  // (null = live) rather than one shared boolean, since Home has four
  // independent fetches that can each fail or recover on their own.
  const [staleSources, setStaleSources] = useState<Record<'recent' | 'monthly' | 'today', string | null>>({
    recent: null,
    monthly: null,
    today: null,
  });
  const staleAt = useMemo(() => {
    const all = [balancesCachedAt, staleSources.recent, staleSources.monthly, staleSources.today]
      .filter((v): v is string => !!v);
    if (all.length === 0) return null;
    return all.reduce((oldest, v) => (Date.parse(v) < Date.parse(oldest) ? v : oldest));
  }, [balancesCachedAt, staleSources]);

  // Home had no loading state at all — it rendered empty containers until data
  // arrived, so a slow connection looked like an empty account rather than a
  // loading one. These drive the placeholders below.
  const [activityLoading, setActivityLoading] = useState(true);

  // A failed fetch used to only console.error, leaving the 0 / [] initial
  // state on screen, which read as "no activity" and "₹0 spent". 'failed' is
  // only ever set when nothing has loaded yet — a failed refresh after a good
  // load keeps the data already in state.
  const [loadStatus, setLoadStatus] = useState<Record<'recent' | 'monthly' | 'today', 'pending' | 'ok' | 'failed'>>({
    recent: 'pending',
    monthly: 'pending',
    today: 'pending',
  });
  const markLoad = useCallback((key: 'recent' | 'monthly' | 'today', ok: boolean) => {
    setLoadStatus((prev) => {
      const next = ok ? 'ok' : prev[key] === 'ok' ? 'ok' : 'failed';
      return prev[key] === next ? prev : { ...prev, [key]: next };
    });
  }, []);

  // Was a hardcoded lh3.googleusercontent.com preset URL — an ephemeral
  // AI-generated link that eventually 404s. Avatar's onError already caught
  // the failure and fell back to initials, but only after one failed network
  // attempt and a visible flash. null skips straight to initials, and is now
  // the common case since onboarding/avatar.tsx defaults to skip.
  const [userAvatar, setUserAvatar] = useState<string | null>(null);

  useEffect(() => {
    async function loadUserAvatar() {
      try {
        const storedAv = await AsyncStorage.getItem('onboarding_avatar');
        if (storedAv) {
          setUserAvatar(storedAv);
        }
      } catch (e) {
        console.error('Failed to load home avatar:', e);
      }
    }
    loadUserAvatar();
  }, []);

  const [userFirstName, setUserFirstName] = useState('');
  useEffect(() => {
    async function loadUserName() {
      try {
        const { data: authData } = await getSessionUser();
        const userId = authData?.user?.id;
        if (!userId) return;
        const { data } = await supabase
          .from('users')
          .select('full_name')
          .eq('id', userId)
          .maybeSingle();
        if (data?.full_name) setUserFirstName(data.full_name.split(' ')[0]);
      } catch (e) {
        console.error('Failed to load home greeting name:', e);
      }
    }
    loadUserName();
  }, []);

  // "Late night" rather than "Good night" for the small hours — this app
  // opens to check a balance, not to say goodnight to.
  const greeting = (() => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return 'Good morning';
    if (hour >= 12 && hour < 17) return 'Good afternoon';
    if (hour >= 17 && hour < 22) return 'Good evening';
    return 'Late night';
  })();

  const [friendsList, setFriendsList] = useState<Friend[]>([]);
  const [recentActivity, setRecentActivity] = useState<RecentActivity[]>([]);
  // Circles the user belongs to. null = unknown (not loaded or the query failed):
  // the checklist then treats the step as not done (fail closed).
  const [circleCount, setCircleCount] = useState<number | null>(null);
  const [monthlySpend, setMonthlySpend] = useState(0);
  // This month's personal spending, driving the card below. null = not
  // loaded yet, so the card renders nothing rather than flashing "₹0.00"
  // for a moment on every open.
  const [personalSummary, setPersonalSummary] = useState<{ total: number; count: number } | null>(null);

  const openFriend = useCallback((friend: Friend) => {
    router.push({
      pathname: `/friend/${friend.id}`,
      params: {
        friendName: friend.fullName,
        friendPhone: friend.phoneNumber
      }
    });
  }, [router]);

  // Friends strip: people with a balance first (largest first), then settled
  // friends in their existing order. Works on a copy — state is not mutated.
  // When two shown friends share a first name, the label gets the first
  // letter of the last name ("Priya S") so they can be told apart.
  const stripFriends = useMemo(() => {
    const active = friendsList
      .filter((f) => f.status !== 'settled')
      .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
    const settled = friendsList.filter((f) => f.status === 'settled');
    const shown = [...active, ...settled].slice(0, 10);
    const firstNameCounts = new Map<string, number>();
    shown.forEach((f) => {
      const key = (f.name || '').trim().toLowerCase();
      firstNameCounts.set(key, (firstNameCounts.get(key) ?? 0) + 1);
    });
    return shown.map((f) => {
      const key = (f.name || '').trim().toLowerCase();
      let label = f.name;
      if ((firstNameCounts.get(key) ?? 0) > 1) {
        const parts = (f.fullName || '').trim().split(/\s+/);
        const lastInitial = parts.length > 1 ? parts[parts.length - 1].charAt(0).toUpperCase() : '';
        if (lastInitial) label = `${f.name} ${lastInitial}`;
      }
      return { friend: f, label };
    });
  }, [friendsList]);

  // First-run guidance cards. Only trust "no activity" once the live load has
  // finished — not while loading, and not when showing offline-cached data.
  const { showSplit, showPersonal, dismiss: dismissHint } = useFirstRunHints({
    activityReady: !activityLoading && staleSources.recent === null && loadStatus.recent !== 'failed',
    activityCount: recentActivity.length,
  });

  // Balances come from the shared snapshot (lib/balances.ts) so this list and
  // the headline total below it are the same numbers. This used to run its own
  // ledger query with `.is('group_id', null)`, which quietly disagreed with the
  // total and with the settle-up picker.
  const fetchFriends = useCallback(async () => {
    const startedAt = getDataVersion();
    try {
      const { friends } = await fetchBalances();
      setFriendsList(
        friends.map((f) => ({
          id: f.id,
          name: f.name,
          fullName: f.fullName,
          phoneNumber: f.phoneNumber,
          balance: Math.abs(f.balance),
          status: f.status,
          image: f.avatarUrl,
          initials: f.initials,
        }))
      );
      markFetched('home.friends', startedAt);
    } catch (e) {
      console.error('Failed to fetch friends:', e);
    }
  }, []);

  // Re-fetch friends when the home screen is focused, unless they were loaded
  // under 30 s ago and nothing has changed since (save flows and the live
  // balance listener call markDataChanged). Pull-to-refresh always refetches.
  useFocusEffect(
    useCallback(() => {
      if (shouldRefetch('home.friends')) fetchFriends();
    }, [fetchFriends])
  );

  // Refreshed on every focus so coming back from Activity — which marks
  // everything read on open — clears the badge immediately, and coming back
  // from anywhere else picks up anything new since the last check.
  const [unreadActivityCount, setUnreadActivityCount] = useState(0);
  // Kept separately from the badge total so Home can surface the pending
  // requests as their own row — a decision waiting, not just a number.
  const [pendingConnectionCount, setPendingConnectionCount] = useState(0);
  const fetchUnreadActivity = useCallback(async () => {
    const startedAt = getDataVersion();
    try {
      // Connection requests count toward the badge, but unlike events they
      // aren't cleared by opening Activity — they stay until answered, which
      // is the point: one is news, the other is a decision waiting on you.
      const [unread, pendingConnections] = await Promise.all([
        fetchUnreadActivityCount(),
        fetchPendingConnectionCount(),
      ]);
      setUnreadActivityCount(unread + pendingConnections);
      setPendingConnectionCount(pendingConnections);
      markFetched('home.unread', startedAt);
    } catch (e) {
      console.error('Failed to fetch unread activity count:', e);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (shouldRefetch('home.unread')) fetchUnreadActivity();
    }, [fetchUnreadActivity])
  );

  // Re-fetch recent activity every time home screen is focused
  // Phase 1B fix: Use two targeted queries instead of global fetch + JS filter
  const fetchRecentActivity = useCallback(async () => {
    const startedAt = getDataVersion();
    try {
      const { data: recent, cachedAt } = await withOfflineFallback(
        'home.recentActivity',
        fetchRecentActivityLive,
      );
      setRecentActivity(recent);
      // An offline-cache fallback is not fresh data, so it must not defer the next load.
      if (!cachedAt) markFetched('home.recent', startedAt);
      setStaleSources((prev) => ({ ...prev, recent: cachedAt }));
      markLoad('recent', true);
      // Only the first-run checklist needs the circle count, so skip the query
      // once there is activity. Failure leaves it null (step shown as not done).
      if (recent.length === 0) {
        try {
          const { data: authData } = await getSessionUser();
          const uid = authData?.user?.id;
          if (uid) {
            const { count, error } = await supabase
              .from('group_members')
              .select('group_id', { count: 'exact', head: true })
              .eq('user_id', uid);
            setCircleCount(error ? null : (count ?? 0));
          }
        } catch {
          setCircleCount(null);
        }
      }
    } catch (e) {
      console.error('Failed to fetch recent activity:', e);
      markLoad('recent', false);
    } finally {
      // In `finally` so a failed load stops showing placeholders too — a
      // skeleton that never resolves is worse than an empty state.
      setActivityLoading(false);
    }
  }, [markLoad]);

  const fetchRecentActivityLive = useCallback(async (): Promise<RecentActivity[]> => {
      const { data: authData } = await getSessionUser();
      const userId = authData?.user?.id;
      if (!userId) return [];

      // Query 1: Transactions where I am the payer
      const { data: paidByMe, error: err1 } = await supabase
        .from('transactions')
        .select(`
          id, amount, description, category, paid_by, group_id, created_at, status, type,
          transaction_splits (user_id, share_amount)
        `)
        .eq('paid_by', userId)
        .order('created_at', { ascending: false })
        .limit(20);

      // Query 2: Transactions where I have a split (someone else paid)
      const { data: splitWithMe, error: err2 } = await supabase
        .from('transactions')
        .select(`
          id, amount, description, category, paid_by, group_id, created_at, status, type,
          transaction_splits!inner (user_id, share_amount)
        `)
        .eq('transaction_splits.user_id', userId)
        .neq('paid_by', userId)
        .order('created_at', { ascending: false })
        .limit(20);

      if ((err1 && err2) || (!paidByMe && !splitWithMe)) return [];

      // Merge and deduplicate by transaction ID
      const txMap = new Map<string, any>();
      for (const tx of (paidByMe || [])) {
        txMap.set(tx.id, tx);
      }
      for (const tx of (splitWithMe || [])) {
        if (!txMap.has(tx.id)) {
          txMap.set(tx.id, tx);
        }
      }

      // Sort by created_at descending, take first 20
      const involving = [...txMap.values()]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .slice(0, 20);

      // Collect ALL user IDs and group IDs we need names for
      const allUserIds = new Set<string>();
      const groupIds = new Set<string>();
      for (const tx of involving) {
        allUserIds.add(tx.paid_by);
        if (tx.group_id) {
          groupIds.add(tx.group_id);
        }
        const splits = tx.transaction_splits || [];
        for (const s of splits) {
          allUserIds.add((s as any).user_id);
        }
      }

      // Fetch user profiles
      const { data: userProfiles } = await supabase
        .from('users')
        .select('id, full_name')
        .in('id', [...allUserIds]);

      const nameMap: Record<string, string> = {};
      if (userProfiles) {
        for (const p of userProfiles) {
          nameMap[p.id] = p.full_name || 'Unknown';
        }
      }

      // Fetch group titles
      const groupMap: Record<string, string> = {};
      if (groupIds.size > 0) {
        const { data: groupsData } = await supabase
          .from('groups')
          .select('id, title')
          .in('id', [...groupIds]);
        if (groupsData) {
          for (const g of groupsData) {
            groupMap[g.id] = g.title;
          }
        }
      }

      const recent: RecentActivity[] = involving.slice(0, 10).map((tx) => {
        const isPayerMe = tx.paid_by === userId;
        const splits = tx.transaction_splits || [];
        let displayAmount = 0;
        let isOwed = false;
        let counterpartyId = '';
        let friendName = '';
        let locationLabel = '';
        const groupId = tx.group_id || undefined;
        const groupName = groupId ? (groupMap[groupId] || 'Circle') : undefined;

        // If I paid, others owe me (Total - My Share)
        if (isPayerMe) {
          const mySplit = splits.find((s: any) => s.user_id === userId);
          const myShare = mySplit ? Number(mySplit.share_amount) : 0;
          displayAmount = Number(tx.amount) - myShare;
          isOwed = true;
          
          // Try to guess the counterparty if possible, otherwise leave it to the UI
          const otherShares = splits.filter((s: any) => s.user_id !== userId);
          if (otherShares.length > 0) {
            counterpartyId = (otherShares[0] as any).user_id;

            // Name everyone, not whoever Postgres returned first. This used to
            // read `nameMap[otherShares[0].user_id]`, so a three-way dinner was
            // labelled "with Sarvesh" — true of one participant and misleading
            // about the other two.
            const names = otherShares.map(
              (sp: any) => (nameMap[sp.user_id] || 'Friend').split(' ')[0],
            );
            friendName =
              names.length === 1 ? names[0]
              : names.length === 2 ? `${names[0]} and ${names[1]}`
              : `${names[0]} and ${names.length - 1} others`;
          }
        } else {
          // If friend paid, I owe them my share
          const mySplit = splits.find((s: any) => s.user_id === userId);
          displayAmount = mySplit ? Number(mySplit.share_amount) : 0;
          isOwed = false;
          counterpartyId = tx.paid_by;
          friendName = nameMap[tx.paid_by] || 'Friend';
        }

        if (groupId && groupName) {
          locationLabel = `in ${groupName}`;
        } else if (friendName) {
          locationLabel = `with ${friendName}`;
        }

        return {
          id: tx.id,
          description: tx.description,
          amount: Number(tx.amount),
          category: tx.category || 'other',
          paidByName: isPayerMe ? 'You' : (nameMap[tx.paid_by] || 'Someone'),
          isOwed,
          displayAmount,
          date: new Date(tx.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
          counterpartyId: counterpartyId || undefined,
          groupId,
          groupName,
          friendName,
          locationLabel,
          status: tx.status || 'active',
          type: (tx as any).type || 'expense'
        };
      });

      return recent;
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (shouldRefetch('home.recent')) fetchRecentActivity();
    }, [fetchRecentActivity])
  );

  // Feeds the Personal Spending card below. Refetched on focus once stale or
  // after a save (see markDataChanged), so the total is current the moment you
  // come back from adding an expense, by either entry path.
  const fetchPersonalSummary = useCallback(async () => {
    const startedAt = getDataVersion();
    try {
      setPersonalSummary(await personalMonthSummary());
      markFetched('home.personal', startedAt);
    } catch (e) {
      console.error('Failed to load personal spending summary:', e);
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      if (shouldRefetch('home.personal')) fetchPersonalSummary();
    }, [fetchPersonalSummary])
  );

  // Shared by Monthly Spend and Today's Spend below. Split into two queries
  // (mine as payer, mine as a split-only participant) rather than a single
  // `.or('paid_by.eq.X,transaction_splits.user_id.eq.X')` — that clause
  // filters an *embedded* table inside a top-level `.or()`, which PostgREST
  // doesn't honor without an inner join, so it silently dropped every
  // transaction where the user only had a split and hadn't paid. Same fix
  // already applied to fetchRecentActivity above; this tile still had the
  // broken version.
  const fetchSpendSince = useCallback(async (sinceISO: string): Promise<number> => {
    const { data: authData } = await getSessionUser();
    const userId = authData?.user?.id;
    if (!userId) return 0;

    const [{ data: paidByMe, error: paidErr }, { data: splitWithMe, error: splitErr }] = await Promise.all([
      supabase
        .from('transactions')
        .select('id, amount, paid_by, transaction_splits (user_id, share_amount)')
        .eq('paid_by', userId)
        .neq('type', 'settlement')
        .gte('created_at', sinceISO),
      supabase
        .from('transactions')
        .select('id, amount, paid_by, transaction_splits!inner (user_id, share_amount)')
        .eq('transaction_splits.user_id', userId)
        .neq('paid_by', userId)
        .neq('type', 'settlement')
        .gte('created_at', sinceISO),
    ]);

    // A failed query used to fall through as null -> a fake "₹0 spent" that was
    // then cached. Throw so the tile shows '—' (or the offline cache) instead.
    if (paidErr || splitErr) throw (paidErr || splitErr);

    const txMap = new Map<string, any>();
    for (const tx of paidByMe || []) txMap.set(tx.id, tx);
    for (const tx of splitWithMe || []) if (!txMap.has(tx.id)) txMap.set(tx.id, tx);

    let total = 0;
    for (const tx of txMap.values()) {
      const splits = tx.transaction_splits || [];
      const mySplit = splits.find((s: any) => s.user_id === userId);
      total += mySplit ? Number(mySplit.share_amount) : (tx.paid_by === userId ? Number(tx.amount) : 0);
    }
    return total;
  }, []);

  const fetchMonthlySpend = useCallback(async () => {
    try {
      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const { data, cachedAt } = await withOfflineFallback(
        'home.monthlySpend',
        () => fetchSpendSince(startOfMonth),
      );
      setMonthlySpend(data);
      setStaleSources((prev) => ({ ...prev, monthly: cachedAt }));
      markLoad('monthly', true);
    } catch (e) {
      console.error('Failed to fetch monthly spend:', e);
      markLoad('monthly', false);
    }
  }, [fetchSpendSince, markLoad]);

  const [todaySpend, setTodaySpend] = useState(0);
  const fetchTodaySpend = useCallback(async () => {
    try {
      const now = new Date();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      const { data, cachedAt } = await withOfflineFallback(
        'home.todaySpend',
        () => fetchSpendSince(startOfDay),
      );
      setTodaySpend(data);
      setStaleSources((prev) => ({ ...prev, today: cachedAt }));
      markLoad('today', true);
    } catch (e) {
      console.error('Failed to fetch today spend:', e);
      markLoad('today', false);
    }
  }, [fetchSpendSince, markLoad]);

  useEffect(() => {
    fetchMonthlySpend();
    fetchTodaySpend();
  }, [fetchMonthlySpend, fetchTodaySpend]);

  // Pull-to-refresh. Re-runs every fetch on this screen in parallel; each
  // one already has its own try/catch, so nothing here needs to. Balances
  // go through the shared context's own refresh rather than a duplicate
  // query, so Home stays in agreement with every other screen that reads it.
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([
      fetchFriends(),
      fetchUnreadActivity(),
      fetchRecentActivity(),
      fetchPersonalSummary(),
      fetchMonthlySpend(),
      fetchTodaySpend(),
      refreshBalances(),
    ]);
    setRefreshing(false);
  }, [fetchFriends, fetchUnreadActivity, fetchRecentActivity, fetchPersonalSummary, fetchMonthlySpend, fetchTodaySpend, refreshBalances]);

  // Modal Input State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  // Balance detail sheet: who owes whom. Opened by tapping the Home balance.
  const [isBalanceSheetOpen, setIsBalanceSheetOpen] = useState(false);
  const [isFabMenuOpen, setIsFabMenuOpen] = useState(false);

  const categoryIcons: Record<string, string> = {
    food: 'restaurant',
    travel: 'flight',
    home: 'home',
    entertainment: 'movie',
    shopping: 'shopping-bag',
    other: 'receipt-long',
  };

  const getBalanceCardLabel = () => {
    if (totalBalance > 0) return "You are owed";
    if (totalBalance < 0) return 'You owe';
    return 'Settled';
  };

  const getBalanceCardAmount = () => {
    // Magnitude only: the "You owe" label already carries the direction, so a
    // signed value reads as a double negative ("YOU OWE -₹450.00").
    return formatINR(Math.abs(totalBalance));
  };

  // Net hides what to chase vs what to pay. Show the split only when both
  // sides exist; with one side the net already says it.
  let splitOwed = 0;
  let splitOwe = 0;
  for (const f of balanceRows) {
    if (f.balance > 0) splitOwed += f.balance;
    else if (f.balance < 0) splitOwe += -f.balance;
  }
  const showBalanceSplit = splitOwed > 0.005 && splitOwe > 0.005;

  // Brand-new account: no activity loaded yet, and the load itself did not
  // fail. Same condition that renders the "Get started" checklist in the
  // recent-activity list below, so the two cannot disagree.
  const getStartedVisible = !activityLoading && loadStatus.recent !== 'failed' && recentActivity.length === 0;
  // Settle Up stays visible once balances are known, even when nothing is owed
  // (Add expense lives on the + button). Hidden only while loading or failed.
  const hideSettleUp = balancesLoading || balanceFailed;

  // Plain label: /settle-up can't be preselected from the aggregate home
  // balance (a friend's balance may span scopes; friend/[id] makes the user pick).
  const settleUpLabel = 'Settle Up';
  const settleUpA11yLabel = 'Settle up';

  const getBalanceCardColor = () => {
    if (totalBalance > 0) return 'text-primary';
    if (totalBalance < 0) return 'text-error';
    return 'text-on-surface-variant';
  };

  return (
    <View className="flex-1 bg-surface">
      {/* Header */}
      {/* The avatar and the settings gear that used to sit here both pushed
          /profile, which the Profile tab already reaches — three controls,
          one destination. The tab is now the single way in. The avatar stays
          as identity, not navigation. */}
      <View
        className="px-6 pb-4 flex-row items-center bg-surface/90 z-20"
        style={{ paddingTop: Math.max(insets.top, 24) }}
      >
        <View className="w-10 h-10 rounded-full overflow-hidden border-2 border-white shadow-sm">
          <Avatar uri={userAvatar} initials={(userFirstName || '').charAt(0).toUpperCase() || undefined} />
        </View>
        <Text className="ml-3" numberOfLines={1}>
          <Text className="font-bold text-2xl text-primary tracking-tight">Kinlo</Text>
          <Text className="font-semibold text-base text-surface-tint"> - The Split</Text>
        </Text>

        <View className="ml-auto flex-row items-center gap-2">
          {/* Personal spending used to live three taps deep in Profile —
              invisible next to the one thing everyone already reaches for
              here, "add an expense". Same size/shape as search and history
              beside it, so it reads as a peer of those, not an afterthought
              — a text pill was tried first but risked overflowing this row
              on narrower phones since the title has no width limit. */}
          <AnimatedPressable
            onPress={() => router.push('/finance')}
            className="w-10 h-10 rounded-full items-center justify-center active:bg-surface-container"
            accessibilityLabel="Personal spending"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <MaterialIcons name="document-scanner" size={22} color="#004c22" />
            {smsWaiting > 0 ? (
              <View
                className="absolute items-center justify-center rounded-full bg-primary"
                style={{ top: 2, right: 0, minWidth: 16, height: 16, paddingHorizontal: 4 }}
              >
                <Text className="text-white font-bold" style={{ fontSize: 10 }}>{smsWaiting > 9 ? '9+' : smsWaiting}</Text>
              </View>
            ) : null}
          </AnimatedPressable>

          {/* Universal search — friends, groups, split expenses, and
              personal expenses, each labelled by type (app/search.tsx). The
              "View All" button in the friends strip below still goes
              straight to /friends for browsing everyone; this is for
              finding one specific thing across all four. */}
          <AnimatedPressable
            onPress={() => router.push('/search')}
            className="w-10 h-10 rounded-full items-center justify-center active:bg-surface-container"
            accessibilityLabel="Search"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <MaterialIcons name="search" size={24} color="#004c22" />
          </AnimatedPressable>

          {/* The history log. Distinct from "See all" below, which opens the
              Statement — that is every transaction; this is what changed. */}
          <AnimatedPressable
            onPress={() => router.push('/activity')}
            className="w-10 h-10 rounded-full items-center justify-center active:bg-surface-container"
            accessibilityLabel={
              unreadActivityCount > 0
                ? `Activity, ${unreadActivityCount} unread`
                : 'Activity'
            }
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <MaterialIcons name="history" size={24} color="#004c22" />
            {unreadActivityCount > 0 && (
              <View
                className="absolute top-0.5 right-0.5 bg-error rounded-full items-center justify-center px-1"
                style={{ minWidth: 16, height: 16 }}
              >
                <Text className="text-white font-bold" style={{ fontSize: 10, lineHeight: 12 }}>
                  {unreadActivityCount > 9 ? '9+' : unreadActivityCount}
                </Text>
              </View>
            )}
          </AnimatedPressable>
        </View>
      </View>

      <OfflineBanner cachedAt={staleAt} />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: tabBarReserved + 40 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#004c22" />
        }
      >

        <Text className="px-6 pt-3 pb-1 font-bold text-lg text-surface-tint">
          {greeting}{userFirstName ? `, ${userFirstName}` : ''}
        </Text>

        {/* Friends row: a horizontally-scrolling strip plus a fixed "View
            All" button outside it. View All used to be the last item INSIDE
            the ScrollView — on Android, a tap there competes with that
            ScrollView's own horizontal-pan gesture recognition (two scroll
            axes nested inside each other fighting over the touch responder),
            and adding nestedScrollEnabled only reduced, not eliminated, the
            misfires users kept hitting. Moving it to a sibling View outside
            the ScrollView removes it from that contention entirely — it's
            still inside the page's outer vertical ScrollView like every
            other button here, which was never the problem axis. */}
        <View className="flex-row items-center pl-6 mb-4">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ gap: 16, paddingVertical: 8 }}
          >
            {/* Add Friend Button */}
            <AnimatedPressable
              onPress={() => setIsAddModalOpen(true)}
              className="items-center gap-1.5"
            >
              <View className="w-16 h-16 rounded-full border-[2.5px] border-dashed border-primary bg-surface items-center justify-center">
                <MaterialIcons name="person-add" size={28} color="#004c22" />
              </View>
              <Text className="text-xs font-semibold text-primary">Add</Text>
            </AnimatedPressable>

            {/* Dynamic Friends List */}
            {stripFriends.map(({ friend, label: friendLabel }, friendIndex) => (
              <FriendChip key={friend.id} friend={friend} label={friendLabel} index={friendIndex} onOpen={openFriend} />
            ))}
          </ScrollView>

          {/* The search icon in the header above is the reachable-in-zero-
              scrolls entry point to the same screen. This stays as a second,
              always-visible way to reach it — distinct intent (browse the
              rest) from search, so it keeps its own icon rather than
              duplicating that one. Previously gated on length > 10, which
              meant no way to reach the full list at all below that count. */}
          {friendsList.length > 0 && (
            <AnimatedPressable
              onPress={() => router.push('/friends')}
              className="items-center gap-1.5 pl-4 pr-6"
              hitSlop={12}
            >
              {/* No active: styling here — this View sits INSIDE the
                  AnimatedPressable above, not as the pressable itself. On
                  native, NativeWind's active: variant needs to track its own
                  touch state, which meant this inner View was claiming the
                  responder to show ITS press effect and never let the tap
                  bubble up to the outer AnimatedPressable's onPress — the
                  actual cause of "tapping the circle does nothing, tapping
                  the text works" (the icon sat inside this View, the label
                  didn't). The outer AnimatedPressable already provides its
                  own scale-press animation for the whole button; this was
                  redundant as well as broken. Every other active: usage in
                  this codebase is on the pressable component itself — this
                  was the one exception. */}
              <View className="w-16 h-16 rounded-full border-[2.5px] border-outline-variant/50 bg-surface-container items-center justify-center">
                <MaterialIcons name="arrow-forward" size={26} color="#404940" />
              </View>
              <Text className="text-xs font-semibold text-on-surface-variant">View All</Text>
            </AnimatedPressable>
          )}
        </View>

        {/* Balance Card */}
        <View className="px-6 mb-6">
          <View className="liquid-glass rounded-3xl p-6 items-center">
            <Text className="text-sm font-medium text-on-surface-variant uppercase tracking-wider mb-2">{getBalanceCardLabel()}</Text>
            {balancesLoading ? (
              <Skeleton width={186} height={44} radius={12} style={{ marginBottom: 24 }} />
            ) : balanceFailed ? (
              // "—", not "All settled ₹0.00": a failed load is not the same as
              // owing nothing.
              <View className="items-center mb-6">
                <Text className="text-5xl font-bold text-on-surface-variant">—</Text>
                <Text className="text-xs text-on-surface-variant mt-2">Couldn't refresh your balance</Text>
                <AnimatedPressable
                  onPress={refreshBalances}
                  className="flex-row items-center px-4 py-2 rounded-full bg-error/10 mt-3"
                  accessibilityRole="button"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <MaterialIcons name="refresh" size={14} color="#ba1a1a" />
                  <Text className="font-bold text-[10px] uppercase tracking-wide text-error ml-1">Retry</Text>
                </AnimatedPressable>
              </View>
            ) : (
              <AnimatedPressable
                onPress={() => balanceRows.length > 0 && setIsBalanceSheetOpen(true)}
                disabled={balanceRows.length === 0}
                className="items-center"
                accessibilityRole="button"
                accessibilityLabel={balanceRows.length > 0 ? `${getBalanceCardLabel()} ${getBalanceCardAmount()}. See who owes whom` : `${getBalanceCardLabel()} ${getBalanceCardAmount()}`}
              >
                <Text
                  className={`text-5xl font-bold ${showBalanceSplit ? 'mb-2' : balanceRows.length > 0 ? 'mb-1' : 'mb-6'} ${getBalanceCardColor()}`}
                  style={tabularNums}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >{getBalanceCardAmount()}</Text>
                {showBalanceSplit && (
                  <Text className="text-xs text-on-surface-variant mb-1" style={tabularNums}>
                    {`Owed ${formatINR(splitOwed)} · You owe ${formatINR(splitOwe)}`}
                  </Text>
                )}
                {balanceRows.length > 0 && (
                  <View className="flex-row items-center mb-5">
                    <Text className="text-xs font-semibold text-primary">See who</Text>
                    <MaterialIcons name="chevron-right" size={16} color="#004c22" />
                  </View>
                )}
              </AnimatedPressable>
            )}
            <View className="flex-row gap-3 w-full">
              {!hideSettleUp && (
                <AnimatedPressable
                  onPress={() => router.push('/settle-up')}
                  className="flex-1 bg-primary py-3.5 px-3 rounded-2xl items-center shadow-sm"
                  accessibilityRole="button"
                  accessibilityLabel={settleUpA11yLabel}
                >
                  <Text
                    className="text-white font-semibold text-base"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}
                  >{settleUpLabel}</Text>
                </AnimatedPressable>
              )}
              <AnimatedPressable 
                onPress={() => router.push('/statement')}
                className="flex-1 liquid-glass py-3.5 rounded-2xl items-center"
              >
                <Text className="text-primary font-semibold text-base">Statement</Text>
              </AnimatedPressable>
            </View>
          </View>
        </View>

        {/* Sprout hero: third card (friends strip, balance, Sprout), so the habit card never
            outranks "who do I owe". Renders nothing when Show Sprout is off. */}
        <View className="px-6">
          <SproutHomeCard className="mt-1 mb-3" />
        </View>

        {/* A pending connection request is a decision waiting on the user, so
            it gets its own row here rather than only a count in the history
            badge. Opens Activity, where the requests are listed and answered.
            Renders nothing when there are none. */}
        {pendingConnectionCount > 0 && (
          <View className="px-6 mt-1 mb-1">
            <AnimatedPressable
              onPress={() => router.push('/activity')}
              className="liquid-glass rounded-2xl p-4 flex-row items-center gap-3"
              accessibilityRole="button"
              accessibilityLabel={`Connection request waiting. ${pendingConnectionCount} ${pendingConnectionCount === 1 ? 'person wants' : 'people want'} to connect. Review`}
            >
              <View className="w-10 h-10 rounded-full items-center justify-center bg-surface-container">
                <MaterialIcons name="person-add" size={20} color="#004c22" />
              </View>
              <View className="flex-1">
                <Text className="font-semibold text-sm text-on-surface" numberOfLines={1}>
                  Connection request waiting
                </Text>
                <Text className="text-xs text-on-surface-variant mt-0.5" numberOfLines={1}>
                  {pendingConnectionCount === 1
                    ? '1 person wants to connect — review'
                    : `${pendingConnectionCount} people want to connect — review`}
                </Text>
              </View>
              <MaterialIcons name="chevron-right" size={20} color="#707a6f" />
            </AnimatedPressable>
          </View>
        )}

        {/* Own-number nudge: renders nothing unless the number is missing. */}
        <View className="px-6">
          <AddNumberCard className="mt-1 mb-3" />
        </View>

        {/* Personal Spending card — amber. While the first-run "Track your own
            spending" hint is showing and there is nothing to report, the card
            would say the same thing, so it waits until the hint is dismissed
            or the first expense exists. */}
        {personalSummary !== null && !(showPersonal && personalSummary.count === 0) && (
          <View className="px-6 mb-4">
            {/* Raised "slab": the outer View is the darker bottom edge (paddingBottom
                reveals it) plus the drop shadow; the pressable is the amber face.
                Plain Views only — no gradient lib, so this ships over the air. */}
            <View
              style={{
                borderRadius: 20,
                backgroundColor: '#b45309',
                paddingBottom: 5,
                shadowColor: '#b45309',
                shadowOpacity: 0.45,
                shadowRadius: 14,
                shadowOffset: { width: 0, height: 8 },
                elevation: 8,
              }}
            >
              <AnimatedPressable
                onPress={() => router.push('/finance')}
                accessibilityRole="button"
                accessibilityLabel="Personal spending"
                className="p-4 flex-row gap-4 items-center overflow-hidden"
                style={[{ backgroundColor: '#f59e0b', borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.45)' }]}
              >
                {/* Glossy highlight across the top half */}
                <View
                  pointerEvents="none"
                  style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '45%', backgroundColor: 'rgba(255,255,255,0.22)' }}
                />
                <View
                  className="items-center justify-center"
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: 16,
                    backgroundColor: '#fff6e6',
                    borderBottomWidth: 3,
                    borderBottomColor: '#d6a24a',
                  }}
                >
                  <MaterialIcons
                    name={personalSummary.count === 0 ? 'document-scanner' : 'account-balance-wallet'}
                    size={26}
                    color="#b45309"
                  />
                </View>
                <View className="flex-1">
                  {/* Label chip — dark pill on the amber face so the card's
                      name is the first thing read, before the figure. */}
                  <View
                    className="flex-row items-center self-start mb-1.5"
                    style={{ backgroundColor: '#2b1503', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 }}
                  >
                    <Text className="text-xs font-bold uppercase tracking-wider" style={{ color: '#fde68a' }}>Personal Spending</Text>
                  </View>
                  {/* Once there is data the card reports it instead of repeating
                      a prompt the user has already acted on — that is what earns
                      it a permanent slot on Home rather than being a first-run
                      nudge that disappears. */}
                  {personalSummary.count === 0 ? (
                    <>
                      <Text className="font-bold text-base" numberOfLines={1} style={{ color: '#2b1503' }}>
                        Track your own money
                      </Text>
                      <Text className="text-xs" numberOfLines={1} style={{ color: '#5c2f05' }}>
                        Scan a screenshot to start
                      </Text>
                    </>
                  ) : (
                    <>
                      <Text className="font-bold text-2xl" numberOfLines={1} style={[tabularNums, { color: '#2b1503' }]}>
                        {formatINR(personalSummary.total)}
                      </Text>
                      <Text className="text-xs" numberOfLines={1} style={{ color: '#5c2f05' }}>
                        {personalSummary.count} expense{personalSummary.count === 1 ? '' : 's'} this month · only you
                      </Text>
                    </>
                  )}
                </View>
                <View
                  className="items-center justify-center"
                  style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#2b1503' }}
                >
                  <MaterialIcons name="arrow-forward" size={18} color="#fde68a" />
                </View>
              </AnimatedPressable>
            </View>
          </View>
        )}

        {/* Insights tile — the split month figure, full width; tapping it opens
            the split breakdown in Insights. Today's split is a small sub-line
            that only appears when today's amount rounds to at least ₹1, or "Today —" when today's
            load failed (so a failure is still visible, as before). The separate
            Today tile was folded into this one to make room. */}
        <View className="px-6 mb-6">
          <AnimatedPressable
            onPress={() => router.push({
              pathname: '/(tabs)/analytics',
              params: { scope: 'split', window: '6m', month: 'current', t: String(Date.now()) },
            })}
            className="w-full liquid-glass rounded-2xl px-4 py-2.5 flex-row items-center"
          >
            <View className="w-7 h-7 rounded-full bg-surface mr-3 items-center justify-center">
              <MaterialIcons name="trending-up" size={14} color="#004c22" />
            </View>
            <View className="flex-1">
              <Text className="text-[11px] font-medium text-on-surface-variant uppercase tracking-wider" numberOfLines={1}>This month (split)</Text>
              {loadStatus.today === 'failed' ? (
                <Text className="text-[11px] text-on-surface-variant" style={tabularNums}>Today —</Text>
              ) : Math.abs(todaySpend) >= 0.5 ? (
                <Text className="text-[11px] text-on-surface-variant" style={tabularNums}>{`Today ${formatINR(todaySpend, { decimals: 0 })}`}</Text>
              ) : null}
            </View>
            <Text className="text-base font-bold text-on-surface" style={tabularNums}>{loadStatus.monthly === 'failed' ? '—' : formatINR(monthlySpend, { decimals: 0 })}</Text>
          </AnimatedPressable>
        </View>

        {/* First-run guidance — dismissible, per device; hides itself once the
            user has any splits / personal entries. The "Your first split" card
            is held back while the "Get started" checklist is showing (it
            covers the same step); the personal hint stays, as it is the only
            Home entry point to /finance for a new account. */}
        {(showSplit || showPersonal) && (
          <View className="px-6 mb-6 gap-3">
            {showSplit && !getStartedVisible && (
              <FirstRunHintCard
                icon="group-add"
                accent="#004c22"
                backgroundColor="rgba(139,215,155,0.2)"
                borderColor="rgba(0,76,34,0.2)"
                title="Your first split"
                body="Add an expense and split it with a friend."
                ctaLabel="Add an expense"
                onCta={() => router.push('/expense/amount')}
                onDismiss={() => dismissHint('split')}
              />
            )}
            {showPersonal && (
              <FirstRunHintCard
                icon="document-scanner"
                accent="#d97706"
                backgroundColor="rgba(217,119,6,0.14)"
                borderColor="rgba(217,119,6,0.35)"
                title="Track your own spending"
                body="Scan a payment screenshot to log a personal expense."
                ctaLabel="Start tracking"
                onCta={() => router.push('/finance')}
                onDismiss={() => dismissHint('personal')}
              />
            )}
          </View>
        )}

        {/* The static "Smart Split" suggestion card was removed in the Home
            declutter: its only action was /statement, already reached by the
            balance card's Statement button and Recent Activity's See all. */}

        {/* Recent Activity */}
        <View className="px-6 mb-4">
          <View className="flex-row justify-between items-center mb-4">
            <Text className="font-semibold text-xl text-on-surface">Recent Activity</Text>
            <AnimatedPressable onPress={() => router.push('/statement')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text className="text-primary font-semibold text-sm">See all</Text>
            </AnimatedPressable>
          </View>

          <View className="gap-3">
            {activityLoading ? (
              [0, 1, 2, 3].map(i => (
                <View key={i} className="liquid-glass rounded-2xl px-4">
                  <SkeletonListRow avatarSize={44} />
                </View>
              ))
            ) : loadStatus.recent === 'failed' ? (
              // Not the empty state: that copy is only true after a successful
              // load that returned zero rows.
              <View className="bg-error/5 p-5 rounded-2xl border border-error/20 items-center">
                <Text className="text-sm font-bold text-error">Couldn't load recent activity</Text>
                <AnimatedPressable
                  onPress={() => { setActivityLoading(true); fetchRecentActivity(); }}
                  className="flex-row items-center px-4 py-2 rounded-full bg-error/10 mt-3"
                  accessibilityRole="button"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <MaterialIcons name="refresh" size={14} color="#ba1a1a" />
                  <Text className="font-bold text-[10px] uppercase tracking-wide text-error ml-1">Retry</Text>
                </AnimatedPressable>
              </View>
            ) : recentActivity.length === 0 ? (
              // First-run guide: a new account has no activity, so say what to do
              // next instead of just "nothing here". Three real entry points; the
              // friend step ticks itself once there is a friend.
              <View className="liquid-glass rounded-2xl p-5">
                <Text className="font-bold text-base text-on-surface">Get started</Text>
                <Text className="text-xs text-on-surface-variant mt-0.5 mb-3">Three quick steps and Kinlo is working for you.</Text>
                {[
                  {
                    key: 'friend',
                    icon: 'person-add',
                    title: 'Add a friend',
                    sub: 'Someone you split bills with',
                    done: friendsList.length > 0,
                    go: () => router.push('/friends' as any),
                  },
                  {
                    key: 'circle',
                    icon: 'groups',
                    title: 'Create a circle',
                    sub: 'A trip, flat or group of friends',
                    done: (circleCount ?? 0) > 0,
                    go: () => router.push('/group/create' as any),
                  },
                  {
                    key: 'expense',
                    icon: 'receipt-long',
                    title: 'Add your first expense',
                    sub: 'Split it any way you like',
                    // This card only renders while there is no activity, so no
                    // expense exists yet; it flips as soon as one does.
                    done: recentActivity.length > 0,
                    go: () => router.push('/expense/amount'),
                  },
                ].map((step, i, arr) => (
                  <AnimatedPressable
                    key={step.key}
                    onPress={step.go}
                    className={`flex-row items-center py-3 ${i < arr.length - 1 ? 'border-b border-outline-variant/25' : ''}`}
                  >
                    <View className={`w-10 h-10 rounded-full items-center justify-center ${step.done ? 'bg-primary' : 'bg-secondary-container'}`}>
                      <MaterialIcons name={(step.done ? 'check' : step.icon) as any} size={20} color={step.done ? '#ffffff' : '#004c22'} />
                    </View>
                    <View className="flex-1 ml-3">
                      <Text className="font-semibold text-sm text-on-surface">{step.title}</Text>
                      <Text className="text-xs text-on-surface-variant">{step.sub}</Text>
                    </View>
                    <MaterialIcons name="chevron-right" size={20} color="#707a6f" />
                  </AnimatedPressable>
                ))}
              </View>
            ) : (
              recentActivity.map((item, itemIndex) => {
                const isVoided = item.status === 'voided';
                const isSettlement = (item as any).type === 'settlement';

                return (
                  <AnimatedListItem key={item.id} index={itemIndex}>
                  <AnimatedPressable
                    onPress={() => {
                      // Open the expense itself, not one of its participants.
                      // This used to jump to a single counterpartyId, so a
                      // three-person expense landed you in one friend's history
                      // with no sign the others were involved.
                      router.push({ pathname: `/transaction/${item.id}` });
                    }}
                    className={`rounded-2xl p-4 flex-row items-center gap-3 ${isVoided ? 'opacity-50' : ''}`}
                    style={{
                      backgroundColor: 'rgba(255, 255, 255, 0.72)', // liquid-glass for active
                      borderColor: 'rgba(255, 255, 255, 0.4)',
                    }}
                  >
                    <View className={`w-10 h-10 rounded-full items-center justify-center ${isVoided ? 'bg-outline-variant/30' : 'bg-surface-container'}`}>
                      <MaterialIcons 
                        name={((item as any).type === 'settlement'
                          ? 'payments' 
                          : (categoryIcons[item.category] || 'receipt-long')) as any} 
                        size={20} 
                        color={isVoided ? "#9ca3af" : "#004c22"} 
                      />
                    </View>
                    <View className="flex-1">
                      <Text className={`font-semibold text-sm ${isVoided ? 'text-outline line-through' : 'text-on-surface'}`} numberOfLines={1}>
                        {isSettlement
                          ? (item.paidByName === 'You' ? `You paid ${item.friendName?.split(' ')[0] || 'a friend'}` : `${item.paidByName?.split(' ')[0]} paid you`)
                          : item.description}
                      </Text>
                      {/* One caption: who paid, which circle, when. The amount is already on
                          the right-hand side, so it is not repeated here. The date comes
                          last but friendName is deliberately omitted: it means "who owes
                          you" when you paid and "who you owe" when someone else paid, so
                          it was ambiguous, and the payer cue + title already name people.
                          Settlements carry the people in their title, so they only get a
                          'Payment' tag. groupName is undefined for non-group expenses. */}
                      <Text className="text-xs text-on-surface-variant mt-0.5" numberOfLines={1}>
                        {[
                          isSettlement
                            ? 'Payment'
                            : item.paidByName === 'You'
                              ? 'You paid'
                              : item.paidByName && item.paidByName !== 'Someone' && item.paidByName !== 'Unknown'
                                ? `${item.paidByName.split(' ')[0]} paid`
                                : null,
                          item.groupName || null,
                          item.date,
                        ].filter(Boolean).join(' · ')}
                      </Text>
                      {/* A settlement is money changing hands, not a new charge.
                          Showing it with the same owe/owed wording made settling
                          look like it had created another debt. Status is only shown
                          where the signed amount does not already say it; an open
                          balance is carried by that amount's sign and colour. */}
                      {(isVoided || isSettlement || item.status === 'settled' || item.displayAmount <= 0) && (
                        <Text className={`text-xs font-semibold mt-0.5 ${isVoided ? 'text-outline' : 'text-primary'}`} style={tabularNums}>
                          {isVoided ? 'Voided' : isSettlement ? 'Settled up' : 'Settled'}
                        </Text>
                      )}
                    </View>
                    {isSettlement ? (
                      <Text className="font-bold text-base" style={[tabularNums, { color: isVoided ? '#9ca3af' : '#4d5a51' }]}>
                        {formatINR(item.amount)}
                      </Text>
                    ) : (
                      <Text className={`font-bold text-base ${isVoided ? 'text-outline' : (item.displayAmount === 0 ? 'text-[#404940]' : (item.isOwed ? 'text-primary' : 'text-error'))}`} style={tabularNums}>
                        {formatINR(item.displayAmount > 0 && !item.isOwed ? -item.displayAmount : item.displayAmount, { signed: true })}
                      </Text>
                    )}
                  </AnimatedPressable>
                  </AnimatedListItem>
                );
              })
            )}
          </View>
        </View>
      </ScrollView>

      {/* Floating Action Button with a small pop-out: Add expense / Settle up */}
      <AnimatedPressable
        onPress={() => setIsFabMenuOpen(true)}
        className="absolute right-6 w-16 h-16 rounded-2xl bg-primary items-center justify-center shadow-lg z-30"
        style={{ bottom: tabBarReserved + 20 }}
        accessibilityRole="button"
        accessibilityLabel="Add expense or settle up"
        accessibilityState={{ expanded: isFabMenuOpen }}
      >
        <MaterialIcons name="add" size={32} color="white" />
      </AnimatedPressable>

      <Modal visible={isFabMenuOpen} transparent animationType="fade" onRequestClose={() => setIsFabMenuOpen(false)}>
        <Pressable
          className="flex-1 bg-black/30"
          onPress={() => setIsFabMenuOpen(false)}
          accessibilityRole="button"
          accessibilityLabel="Close menu"
        />
        <View className="absolute right-6 bg-background rounded-2xl shadow-lg overflow-hidden" style={{ minWidth: 190, bottom: tabBarReserved + 96 }}>
          <AnimatedPressable
            onPress={() => { setIsFabMenuOpen(false); router.push('/expense/amount'); }}
            className="flex-row items-center px-4 border-b border-outline-variant/30"
            style={{ minHeight: 52 }}
            accessibilityRole="button"
            accessibilityLabel="Add expense"
          >
            <MaterialIcons name="receipt-long" size={22} color="#004c22" />
            <Text className="ml-3 text-base font-semibold text-on-surface">Add expense</Text>
          </AnimatedPressable>
          <AnimatedPressable
            onPress={() => { setIsFabMenuOpen(false); router.push('/settle-up'); }}
            className="flex-row items-center px-4"
            style={{ minHeight: 52 }}
            accessibilityRole="button"
            accessibilityLabel="Settle up"
          >
            <MaterialIcons name="payments" size={22} color="#004c22" />
            <Text className="ml-3 text-base font-semibold text-on-surface">Settle up</Text>
          </AnimatedPressable>
        </View>
      </Modal>

      {/* Balance detail: who owes whom. Opened from the balance on the card
          above, so the Home screen stays calm. Rows come from the same
          outstanding list Settle Up uses, largest first. */}
      <Modal visible={isBalanceSheetOpen} transparent animationType="slide" onRequestClose={() => setIsBalanceSheetOpen(false)}>
        <View className="flex-1 justify-end bg-black/40">
          <AnimatedPressable className="flex-1" onPress={() => setIsBalanceSheetOpen(false)} accessibilityLabel="Close" />
          <View className="bg-background rounded-t-3xl px-6 pt-5" style={{ paddingBottom: Math.max(insets.bottom, 16) + 8, maxHeight: '75%' }}>
            <View className="flex-row items-center justify-between mb-3">
              <Text className="text-lg font-bold text-on-surface">Who owes whom</Text>
              <AnimatedPressable onPress={() => setIsBalanceSheetOpen(false)} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12}>
                <MaterialIcons name="close" size={22} color="#404940" />
              </AnimatedPressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {[...balanceRows]
                .sort((x, y) => Math.abs(y.balance) - Math.abs(x.balance))
                .map((f) => {
                  const owedToMe = f.balance > 0;
                  return (
                    <AnimatedPressable
                      key={f.id}
                      onPress={() => {
                        setIsBalanceSheetOpen(false);
                        router.push({ pathname: '/friend/[id]', params: { id: f.id, friendName: f.name, friendPhone: f.phoneNumber } } as any);
                      }}
                      className="flex-row items-center py-3 border-b border-outline-variant/30"
                      accessibilityRole="button"
                      accessibilityLabel={`${f.name} ${owedToMe ? 'owes you' : 'you owe'} ${formatINR(Math.abs(f.balance))}`}
                    >
                      <View className="w-10 h-10 mr-3">
                        <Avatar uri={f.avatarUrl} initials={f.initials} />
                      </View>
                      <View className="flex-1 pr-2">
                        <Text className="font-semibold text-base text-on-surface" numberOfLines={1}>{f.name}</Text>
                        <Text className="text-xs text-on-surface-variant">{owedToMe ? 'owes you' : 'you owe'}</Text>
                      </View>
                      <Text className={`font-bold text-base ${owedToMe ? 'text-primary' : 'text-error'}`} style={tabularNums}>
                        {owedToMe ? '+' : '-'}{formatINR(Math.abs(f.balance))}
                      </Text>
                    </AnimatedPressable>
                  );
                })}
            </ScrollView>
            <AnimatedPressable
              onPress={() => {
                setIsBalanceSheetOpen(false);
                router.push('/settle-up');
              }}
              className="bg-primary py-3.5 rounded-2xl items-center mt-4"
              accessibilityRole="button"
              accessibilityLabel="Settle up"
            >
              <Text className="text-white font-semibold text-base">Settle Up</Text>
            </AnimatedPressable>
          </View>
        </View>
      </Modal>

      {/* Add Friend Full Modal */}
      <AddFriendModal 
        isOpen={isAddModalOpen} 
        onClose={() => setIsAddModalOpen(false)} 
        onSuccess={fetchFriends} 
      />
    </View>
  );
}
