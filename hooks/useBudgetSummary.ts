import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { BUDGET_ENABLED } from '../lib/featureFlags';
import { BudgetCopy, BudgetNumbers, budgetCopy } from '../lib/budget';
import { budgetNumbersFor, loadBudgetSnapshot, type CountedSpend } from '../lib/budgets';
import { istDayNumber } from '../lib/budget';
import { syncBudgetWidget } from '../lib/widgetSync';
import {
  getIncludeSplits,
  getSplitHintShown,
  setIncludeSplits,
  setSplitHintShown,
  shouldShowSplitHint,
  SPLIT_HINT_MAX_SHOWS,
} from '../lib/budgetPrefs';


/**
 * The monthly budget as Personal Spending shows it.
 *
 * status
 *  - 'off'      flag is off: render nothing budget-related.
 *  - 'loading'  nothing known yet: the block renders nothing.
 *  - 'none'     the read worked and there is no budget.
 *  - 'ready'    numbers + copy are set (live or from the offline copy, see cachedAt).
 *  - 'error'    the read failed and there is no earlier copy (migration missing,
 *               first launch offline): the block renders nothing.
 */
export function useBudgetSummary() {
  const [status, setStatus] = useState<'off' | 'loading' | 'none' | 'ready' | 'error'>(
    BUDGET_ENABLED ? 'loading' : 'off',
  );
  const [numbers, setNumbers] = useState<BudgetNumbers | null>(null);
  const [copy, setCopy] = useState<BudgetCopy | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  // Counted spends inside the current period (personal and the user's split share).
  const [periodSpends, setPeriodSpends] = useState<CountedSpend[]>([]);
  const [includeSplits, setIncludeSplitsState] = useState(false);
  const [splitHint, setSplitHint] = useState(false);
  const known = useRef(false);

  const refresh = useCallback(async () => {
    if (!BUDGET_ENABLED) return;
    try {
      const { snapshot, cachedAt: at } = await loadBudgetSnapshot();
      const inc = await getIncludeSplits();
      setIncludeSplitsState(inc);
      // The hint counts one show per visit with a budget on screen, up to a few times.
      if (!inc && snapshot.budget) {
        const shown = await getSplitHintShown();
        if (shouldShowSplitHint(shown, inc)) {
          setSplitHint(true);
          setSplitHintShown(shown + 1);
        } else {
          setSplitHint(false);
        }
      } else {
        setSplitHint(false);
      }
      const n = budgetNumbersFor(snapshot);
      known.current = true;
      // Keep the home-screen widget in step with what this screen now shows.
      syncBudgetWidget({ numbers: n });
      if (!n) {
        setNumbers(null);
        setCopy(null);
        setCachedAt(null);
        setPeriodSpends([]);
        setStatus('none');
      } else {
        setNumbers(n);
        setCopy(budgetCopy(n));
        setCachedAt(at);
        setPeriodSpends(
          snapshot.spends.filter((sp) => {
            const d = istDayNumber(sp.at);
            return d >= n.period.startDay && d <= n.period.endDay && Number(sp.amount) > 0;
          }),
        );
        setStatus('ready');
      }
    } catch (e) {
      console.warn('Budget summary failed:', e);
      if (!known.current) setStatus('error');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      // Every focus: the screen that owns this hook remounts, and a save or
      // remove on the setup screen must show up the moment the user is back.
      if (BUDGET_ENABLED) refresh();
    }, [refresh]),
  );

  /** Turn the split-share setting on or off, then re-read so every number follows. */
  const changeIncludeSplits = useCallback(
    async (on: boolean) => {
      setIncludeSplitsState(on);
      setSplitHint(false);
      await setIncludeSplits(on);
      await setSplitHintShown(SPLIT_HINT_MAX_SHOWS);
      await refresh();
    },
    [refresh],
  );

  /** "Not now" on the hint: it will not come back; the switch stays in settings. */
  const dismissSplitHint = useCallback(async () => {
    setSplitHint(false);
    await setSplitHintShown(SPLIT_HINT_MAX_SHOWS);
  }, []);

  return {
    status,
    includeSplits,
    splitHint,
    changeIncludeSplits,
    dismissSplitHint,
    numbers,
    copy,
    cachedAt,
    periodSpends,
    refresh,
  };
}
