import { BUDGET_ENABLED } from './featureFlags';
import type { BudgetNumbers } from './budget';
import { budgetNumbersFor, loadBudgetSnapshot } from './budgets';
import { setWidgetBudget } from './widgetBridge';
import { budgetWidgetPayload } from './widgetPayload';

/**
 * Push today's budget numbers to the home-screen widget. Never throws.
 *
 * Pass `known` when the caller already computed the numbers (the Budget hook
 * does) to skip a second read. `numbers: null` means "read worked, no budget".
 * If the read fails the last payload on the phone is left alone.
 */
export async function syncBudgetWidget(known?: { numbers: BudgetNumbers | null }): Promise<void> {
  if (!BUDGET_ENABLED) return;
  try {
    const numbers = known ? known.numbers : budgetNumbersFor((await loadBudgetSnapshot()).snapshot);
    setWidgetBudget(JSON.stringify(budgetWidgetPayload(numbers, new Date())));
  } catch {
    // Keep whatever the widget already shows.
  }
}

/** Sign-out: the widget must not keep showing the previous person's money. */
export function clearBudgetWidget(): void {
  setWidgetBudget(null);
}
