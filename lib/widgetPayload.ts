import type { BudgetNumbers } from './budget';

/**
 * What the home-screen widget needs to draw the budget area of its tall layout.
 * Written as JSON to SharedPreferences ("kinlo_widget" / "budget") by
 * modules/kinlo-widget and read by KinloWidgetProvider (plugins/withKinloWidget.js).
 * Keep the field names in step with that Kotlin. Whole rupees only.
 */
export interface BudgetWidgetPayload {
  v: 1;
  state: 'ok' | 'over' | 'none';
  /** What is left of the monthly budget, never below 0 (same as heroCopy). */
  leftMonth: number;
  /** Rupees over the monthly budget, 0 when within it. */
  overBy: number;
  /** Free to spend today, rounded down to Rs 10. */
  leftToday: number;
  todayDone: boolean;
  /** IST day number (days since 1970-01-01 IST) of the last day of the period. 0 when state is none. */
  periodEndDay: number;
  /** Epoch ms when this payload was built. */
  writtenAt: number;
}

export function budgetWidgetPayload(n: BudgetNumbers | null, now: Date | number = new Date()): BudgetWidgetPayload {
  const writtenAt = now instanceof Date ? now.getTime() : now;
  if (!n) {
    return { v: 1, state: 'none', leftMonth: 0, overBy: 0, leftToday: 0, todayDone: false, periodEndDay: 0, writtenAt };
  }
  return {
    v: 1,
    state: n.isOverMonth ? 'over' : 'ok',
    leftMonth: Math.max(0, Math.round(n.monthly - n.spentTotal)),
    overBy: Math.max(0, Math.round(n.overBy)),
    leftToday: Math.max(0, Math.round(n.leftToday)),
    todayDone: n.todayDone,
    periodEndDay: n.period.endDay,
    writtenAt,
  };
}
