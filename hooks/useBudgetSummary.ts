import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BUDGET_ENABLED } from '../lib/featureFlags';
import { BudgetCopy, BudgetNumbers, budgetCopy } from '../lib/budget';
import { budgetNumbersFor, loadBudgetSnapshot } from '../lib/budgets';
import { getDataVersion, markFetched, shouldRefetch } from '../lib/dataFreshness';

const HINT_KEY = 'kinlo.hint.budget';
const FRESH_KEY = 'home.budget';

/**
 * Home's view of the monthly budget.
 *
 * status
 *  - 'off'      flag is off: render nothing budget-related.
 *  - 'loading'  nothing known yet: Home keeps showing the Personal Spending card.
 *  - 'none'     the read worked and there is no budget.
 *  - 'ready'    numbers + copy are set (live or from the offline copy, see cachedAt).
 *  - 'error'    the read failed and there is no earlier copy (migration missing,
 *               first launch offline): Home behaves as if budgets did not exist.
 *
 * The hint ("Know what you can spend each day") is a one-time card, dismissed
 * per device. It only shows while status is 'none'.
 */
export function useBudgetSummary() {
  const [status, setStatus] = useState<'off' | 'loading' | 'none' | 'ready' | 'error'>(
    BUDGET_ENABLED ? 'loading' : 'off',
  );
  const [numbers, setNumbers] = useState<BudgetNumbers | null>(null);
  const [copy, setCopy] = useState<BudgetCopy | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [hintDismissed, setHintDismissed] = useState<boolean | null>(null);
  const known = useRef(false);

  const refresh = useCallback(async () => {
    if (!BUDGET_ENABLED) return;
    const startedAt = getDataVersion();
    try {
      const { snapshot, cachedAt: at } = await loadBudgetSnapshot();
      const n = budgetNumbersFor(snapshot);
      known.current = true;
      if (!n) {
        setNumbers(null);
        setCopy(null);
        setCachedAt(null);
        setStatus('none');
      } else {
        setNumbers(n);
        setCopy(budgetCopy(n));
        setCachedAt(at);
        setStatus('ready');
      }
      // A cached answer is not a fresh one: leave the key stale so the next focus retries.
      if (!at) markFetched(FRESH_KEY, startedAt);
    } catch (e) {
      console.warn('Budget summary failed:', e);
      if (!known.current) setStatus('error');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (BUDGET_ENABLED && shouldRefetch(FRESH_KEY)) refresh();
    }, [refresh]),
  );

  useEffect(() => {
    AsyncStorage.getItem(HINT_KEY)
      .then((v) => setHintDismissed(v === 'dismissed'))
      .catch(() => setHintDismissed(false));
  }, []);

  const dismissHint = useCallback(() => {
    setHintDismissed(true);
    AsyncStorage.setItem(HINT_KEY, 'dismissed').catch(() => {});
  }, []);

  return {
    status,
    numbers,
    copy,
    cachedAt,
    /** True only when it is safe to offer the hint: read worked, no budget, not dismissed. */
    hintAvailable: status === 'none' && hintDismissed === false,
    dismissHint,
    refresh,
  };
}
