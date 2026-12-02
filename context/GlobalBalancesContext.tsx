import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from 'react';
import { AppState } from 'react-native';
import { supabase } from '../lib/supabase';
import { fetchBalances, FriendBalance } from '../lib/balances';
import { friendlyError, logError } from '../lib/friendlyError';
import { markDataChanged, resetDataFreshness } from '../lib/dataFreshness';

// One ledger rewrite changes many rows, so realtime events arrive in bursts.
// Wait for the burst to settle and refetch once.
const REALTIME_DEBOUNCE_MS = 500;

/**
 * Holds the balance snapshot for the whole app.
 *
 * Everything comes from lib/balances.ts, so the headline total and the
 * per-friend rows are guaranteed to be the same numbers. Screens should read
 * `friends` / `outstanding` from here rather than querying
 * simplified_settlements themselves — five separate copies of that query is
 * what previously let Home show a balance while Settle Up showed none.
 */
export interface GlobalBalancesState {
  totalBalance: number;
  friends: FriendBalance[];
  /** Only counterparties with a real outstanding balance. */
  outstanding: FriendBalance[];
  loading: boolean;
  error: string | null;
  /** null when the current snapshot is live; an ISO timestamp when it's a cached fallback. */
  cachedAt: string | null;
  refreshBalances: () => Promise<void>;
}

const GlobalBalancesContext = createContext<GlobalBalancesState | undefined>(undefined);

export const GlobalBalancesProvider = ({ children }: { children: ReactNode }) => {
  const [totalBalance, setTotalBalance] = useState(0);
  const [friends, setFriends] = useState<FriendBalance[]>([]);
  const [outstanding, setOutstanding] = useState<FriendBalance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  // Who the current snapshot belongs to. A request that finishes after the
  // user changed or signed out is dropped instead of showing their data.
  const userIdRef = useRef<string | null>(null);

  const refreshBalances = useCallback(async () => {
    const requestedFor = userIdRef.current;
    try {
      const snapshot = await fetchBalances();
      if (userIdRef.current !== requestedFor) return;
      setTotalBalance(snapshot.totalBalance);
      setFriends(snapshot.friends);
      setOutstanding(snapshot.outstanding);
      setCachedAt(snapshot.cachedAt ?? null);
      setError(null);
    } catch (err: any) {
      if (userIdRef.current !== requestedFor) return;
      console.warn('Balance refresh error:', err);
      // Keep the previous snapshot rather than zeroing it. Showing ₹0 on a
      // failed refresh reads as "you are settled up", which is a lie.
      logError('GlobalBalancesContext', err);
      setError(friendlyError(err, 'Could not refresh balances.'));
    } finally {
      if (userIdRef.current === requestedFor) setLoading(false);
    }
  }, []);

  // Only fetch and subscribe while signed in. The session is read locally;
  // the listener only sets state (no supabase calls inside it).
  const [userId, setUserId] = useState<string | null>(null);
  const applyUser = (id: string | null) => {
    userIdRef.current = id;
    setUserId(id);
  };
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) applyUser(data?.session?.user?.id ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      applyUser(session?.user?.id ?? null);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    // Signed out or a different user: drop the previous user's snapshot so it
    // can't flash for the next one.
    setTotalBalance(0);
    setFriends([]);
    setOutstanding([]);
    setCachedAt(null);
    setError(null);
    setLoading(true);
    resetDataFreshness();
    if (!userId) return;

    refreshBalances();

    // The ledger is rewritten server-side by the recalculate RPCs, so react to
    // it directly rather than trying to predict when it changed.
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inBackground = false;

    const onLedgerChange = () => {
      markDataChanged();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        refreshBalances();
      }, REALTIME_DEBOUNCE_MS);
    };
    const subscribe = () => {
      if (channel) return;
      channel = supabase
        .channel('public-changes')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'simplified_settlements' },
          onLedgerChange
        )
        .subscribe();
    };
    const unsubscribe = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (channel) {
        supabase.removeChannel(channel);
        channel = null;
      }
    };

    subscribe();

    // No socket while backgrounded; on return, resubscribe and catch up with
    // one refresh for anything missed meanwhile.
    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'background') {
        inBackground = true;
        unsubscribe();
      } else if (state === 'active' && inBackground) {
        inBackground = false;
        subscribe();
        markDataChanged();
        refreshBalances();
      }
    });

    return () => {
      appStateSub.remove();
      unsubscribe();
    };
  }, [userId, refreshBalances]);

  const value = useMemo(
    () => ({ totalBalance, friends, outstanding, loading, error, cachedAt, refreshBalances }),
    [totalBalance, friends, outstanding, loading, error, cachedAt, refreshBalances]
  );

  return (
    <GlobalBalancesContext.Provider value={value}>
      {children}
    </GlobalBalancesContext.Provider>
  );
};

export const useGlobalBalances = () => {
  const context = useContext(GlobalBalancesContext);
  if (context === undefined) {
    throw new Error('useGlobalBalances must be used within a GlobalBalancesProvider');
  }
  return context;
};
