import { formatINR } from './format';

/**
 * Monthly budget maths. Pure functions only: no network, no storage, no React.
 * The data layer (lib/budgets.ts) and every screen read their numbers from
 * here, so Home, the Budget screen and Insights can never disagree.
 *
 * WHAT COUNTS
 *
 * The caller passes the "counted" spends: confirmed personal expenses plus the
 * user's OWN share of split expenses (the Insights "Overall" scope in
 * lib/analytics.ts). Settlements, voided rows and waiting SMS suggestions are
 * never passed in.
 *
 * DAYS ARE INDIAN DAYS
 *
 * A budget day runs midnight to midnight in Asia/Kolkata (UTC+5:30, no daylight
 * saving), whatever the phone's own time zone says, so a 11:50 PM payment never
 * lands on tomorrow's number. All the date work below is on whole IST days.
 *
 * THE DAILY NUMBER
 *
 * B = monthly budget, S = start day (1 to 28), today's IST day inside the
 * period [start, end] where start is the latest day-S on or before today and
 * end is the day before the next day-S.
 *
 *   daysLeft       = days from today to end, today included
 *   spentBefore    = counted spend in the period on days before today
 *   spentToday     = counted spend today
 *   allowance      = max(0, (B - spentBefore) / daysLeft)
 *   leftToday      = floor10(allowance - spentToday), never below 0
 *   tomorrow       = floor10(max(0, (B - spent so far) / (daysLeft - 1)))
 *
 * The number is recomputed from what is really left, so one big day spreads
 * over the rest of the month and overspending today simply lowers tomorrow.
 */

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 19_800_000; // 5h30m

/** A counted spend. `at` is the moment of the expense (ISO string, Date or ms). */
export interface BudgetSpend {
  at: string | number | Date;
  amount: number;
}

export interface BudgetPeriod {
  /** Whole IST day numbers (days since 1970-01-01 IST). `end` is the last day, inclusive. */
  startDay: number;
  endDay: number;
  todayDay: number;
  /** Days from today to the end of the period, today included. Always >= 1. */
  daysLeft: number;
  /** Total days in the period. */
  daysTotal: number;
  /** The IST day the next period begins, as a day of month (1 to 28). */
  nextStartDayOfMonth: number;
}

export interface BudgetNumbers {
  monthly: number;
  period: BudgetPeriod;
  spentBefore: number;
  spentToday: number;
  /** Spend dated after today but still inside the period. */
  spentLater: number;
  /** Everything counted in the period. */
  spentTotal: number;
  /** Today's whole allowance, rounded down to Rs 10 (before today's spend is taken off). */
  dailyAllowance: number;
  /** What is still free to spend today, rounded down to Rs 10. 0 when today is done. */
  leftToday: number;
  /** True when today's allowance is used up (or the month is). */
  todayDone: boolean;
  /** Tomorrow's allowance, rounded down to Rs 10. null on the last day of the period. */
  tomorrow: number | null;
  isLastDay: boolean;
  /** Amount over the monthly budget, 0 when within it. */
  overBy: number;
  isOverMonth: boolean;
  /** 0 to 1, share of the budget used (capped at 1). */
  usedFraction: number;
  /** True from 90% used, the bar turns amber (never red). */
  nearLimit: boolean;
  /** True on the first day of a period: Home shows the one-day "New month" line. */
  isFirstDayOfPeriod: boolean;
}

export const BUDGET_MAX = 10_000_000;
export const BUDGET_START_DAYS = 28;

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** Whole IST day number for an instant. */
export function istDayNumber(at: string | number | Date): number {
  const ms = at instanceof Date ? at.getTime() : new Date(at).getTime();
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS);
}

/** The instant (ms) an IST day number begins, i.e. 00:00 IST. */
export function istDayStartMs(dayNumber: number): number {
  return dayNumber * DAY_MS - IST_OFFSET_MS;
}

function civil(dayNumber: number): { y: number; m: number; d: number } {
  const dt = new Date(dayNumber * DAY_MS);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth(), d: dt.getUTCDate() };
}

function dayNumberOf(y: number, m: number, d: number): number {
  return Math.round(Date.UTC(y, m, d) / DAY_MS);
}

export function clampStartDay(startDay: number): number {
  if (!Number.isFinite(startDay)) return 1;
  return Math.min(BUDGET_START_DAYS, Math.max(1, Math.floor(startDay)));
}

/** The period that contains `todayDay` for a given start day. */
export function periodFor(todayDay: number, startDay: number): BudgetPeriod {
  const s = clampStartDay(startDay);
  const t = civil(todayDay);
  const startMonth = t.d >= s ? t.m : t.m - 1;
  const start = dayNumberOf(t.y, startMonth, s);
  const nextStart = dayNumberOf(t.y, startMonth + 1, s);
  return {
    startDay: start,
    endDay: nextStart - 1,
    todayDay,
    daysLeft: nextStart - todayDay,
    daysTotal: nextStart - start,
    nextStartDayOfMonth: s,
  };
}

/** The period just before the one containing `todayDay`. */
export function previousPeriodFor(todayDay: number, startDay: number): BudgetPeriod {
  const cur = periodFor(todayDay, startDay);
  return periodFor(cur.startDay - 1, startDay);
}

/** "1st", "2nd", "3rd", "4th", "11th", "22nd"... */
export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

/** Round down to a multiple of 10, tolerating float dust (299.99999 reads as 300). */
export function floor10(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor((n + 1e-6) / 10) * 10;
}

/** Round to the nearest 500, used for the "last month you spent" pre-fill. */
export function roundToNearest500(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n / 500) * 500;
}

export function isValidBudgetAmount(n: number): boolean {
  return Number.isFinite(n) && n > 0 && n <= BUDGET_MAX;
}

function sumWhere(spends: BudgetSpend[], from: number, to: number): number {
  let total = 0;
  for (const s of spends) {
    const amount = Number(s.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const day = istDayNumber(s.at);
    if (Number.isNaN(day) || day < from || day > to) continue;
    total += amount;
  }
  return total;
}

/** Counted spend inside one period (all of it, past and future days). */
export function spentInPeriod(spends: BudgetSpend[], period: BudgetPeriod): number {
  return sumWhere(spends, period.startDay, period.endDay);
}

/**
 * Everything the Home card, the Budget screen and the setup preview show.
 * Returns null when there is no usable budget (zero, negative, not a number),
 * so a bad row can never produce a "NaN left today".
 */
export function computeBudget(input: {
  monthly: number;
  startDay: number;
  now: Date | number;
  spends: BudgetSpend[];
}): BudgetNumbers | null {
  const monthly = Number(input.monthly);
  if (!isValidBudgetAmount(monthly)) return null;

  const todayDay = istDayNumber(input.now);
  if (Number.isNaN(todayDay)) return null;
  const period = periodFor(todayDay, input.startDay);

  const spentBefore = sumWhere(input.spends, period.startDay, todayDay - 1);
  const spentToday = sumWhere(input.spends, todayDay, todayDay);
  const spentLater = sumWhere(input.spends, todayDay + 1, period.endDay);
  const spentTotal = spentBefore + spentToday + spentLater;

  const allowance = Math.max(0, (monthly - spentBefore) / period.daysLeft);
  const leftToday = floor10(allowance - spentToday);
  const isLastDay = period.daysLeft <= 1;
  const tomorrow = isLastDay
    ? null
    : floor10(Math.max(0, (monthly - spentBefore - spentToday - spentLater) / (period.daysLeft - 1)));

  const overBy = Math.max(0, spentTotal - monthly);
  const usedFraction = Math.min(1, spentTotal / monthly);

  return {
    monthly,
    period,
    spentBefore,
    spentToday,
    spentLater,
    spentTotal,
    dailyAllowance: floor10(allowance),
    leftToday,
    todayDone: leftToday <= 0,
    tomorrow,
    isLastDay,
    overBy,
    isOverMonth: spentTotal > monthly,
    usedFraction,
    nearLimit: usedFraction >= 0.9,
    isFirstDayOfPeriod: todayDay === period.startDay,
  };
}

// ---------------------------------------------------------------------------
// Insights numbers: what-ifs, pace, projection, charts. Pure, same inputs.
// ---------------------------------------------------------------------------

/** Non-finite or negative becomes 0 (for amounts the user types into a what-if). */
function nonNegative(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Tomorrow's allowance if today stops exactly at what is left today. null on the last day. */
export function tomorrowFloor(n: BudgetNumbers): number | null {
  if (n.isLastDay) return null;
  const { daysLeft } = n.period;
  const allowance = Math.max(0, (n.monthly - n.spentBefore) / daysLeft);
  const rawLeft = Math.max(0, allowance - n.spentToday);
  return floor10(Math.max(0, (n.monthly - n.spentTotal - rawLeft) / (daysLeft - 1)));
}

export interface WhatIf {
  tomorrow: number | null;
  restPerDay: number | null;
  restDays: number;
  endsOverBy: number;
}

/**
 * "What if I spend moreToday now, and tomorrowSpend tomorrow?"
 * Inputs are clamped to 0 when non-finite or negative.
 */
export function whatIf(n: BudgetNumbers, moreToday: number, tomorrowSpend: number): WhatIf {
  const extraToday = nonNegative(moreToday);
  const extraTomorrow = nonNegative(tomorrowSpend);
  const total = n.spentTotal + extraToday + extraTomorrow;
  const { daysLeft } = n.period;
  const restDays = Math.max(0, daysLeft - 2);
  return {
    tomorrow: n.isLastDay ? null : floor10(Math.max(0, (n.monthly - n.spentTotal - extraToday) / (daysLeft - 1))),
    restPerDay: restDays > 0 ? floor10(Math.max(0, (n.monthly - total) / restDays)) : null,
    restDays,
    endsOverBy: Math.max(0, total - n.monthly),
  };
}

/**
 * Spend against an even pace through the period. aheadBy is positive when under
 * pace and negative when over. It is rounded to the nearest Rs 10 (Math.round,
 * not floor), so it sits close to the real gap. The "+ 0" turns -0 into 0.
 */
export function pace(n: BudgetNumbers): { evenByToday: number; aheadBy: number } {
  const daysElapsed = n.period.todayDay - n.period.startDay + 1;
  const evenByToday = (n.monthly * daysElapsed) / n.period.daysTotal;
  const gap = evenByToday - n.spentTotal;
  return { evenByToday, aheadBy: Math.sign(gap) * Math.round(Math.abs(gap) / 10) * 10 + 0 };
}

/** Where the month lands at today's average daily spend, to the nearest Rs 10. null for the first 3 days. */
export function projection(n: BudgetNumbers): number | null {
  const daysElapsed = n.period.todayDay - n.period.startDay + 1;
  if (daysElapsed < 4) return null;
  return Math.round(((n.spentTotal / daysElapsed) * n.period.daysTotal) / 10) * 10;
}

/** Counted spend per IST day of the period. Index 0 is period.startDay. Length is period.daysTotal. */
export function dailyTotals(spends: BudgetSpend[], period: BudgetPeriod): number[] {
  const totals = new Array<number>(period.daysTotal).fill(0);
  for (const s of spends) {
    const amount = Number(s.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const day = istDayNumber(s.at);
    if (Number.isNaN(day) || day < period.startDay || day > period.endDay) continue;
    totals[day - period.startDay] += amount;
  }
  return totals;
}

export interface CategoryTotal {
  category: string;
  total: number;
  count: number;
}

/**
 * Spend by category, biggest first (ties: name A to Z). Keeps the first `top`
 * and folds the rest into one 'other' row, always last. An existing 'other'
 * in the top is folded in too. With `top` or fewer categories, nothing folds.
 * Bad amounts are skipped. The input is not changed.
 */
export function categoryTotals(spends: { category: string; amount: number }[], top = 5): CategoryTotal[] {
  const byCategory = new Map<string, CategoryTotal>();
  for (const s of spends) {
    const amount = Number(s.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const category = s.category || 'other';
    const row = byCategory.get(category) ?? { category, total: 0, count: 0 };
    row.total += amount;
    row.count += 1;
    byCategory.set(category, row);
  }

  const ranked = [...byCategory.values()].sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    return a.category < b.category ? -1 : a.category > b.category ? 1 : 0;
  });
  if (ranked.length <= top) return ranked;

  const head = ranked.slice(0, top);
  const otherInTop = head.find((r) => r.category === 'other');
  const folded = [...ranked.slice(top), ...(otherInTop ? [otherInTop] : [])];
  return [
    ...head.filter((r) => r.category !== 'other'),
    {
      category: 'other',
      total: folded.reduce((sum, r) => sum + r.total, 0),
      count: folded.reduce((sum, r) => sum + r.count, 0),
    },
  ];
}

/**
 * Setup preview: "About Rs 330 a day for the 18 days left this month."
 * `spentSoFar` is what is already counted in the current period, so setting a
 * budget mid-month uses the same formula as everywhere else.
 */
export function perDayPreview(input: {
  monthly: number;
  startDay: number;
  now: Date | number;
  spentSoFar: number;
}): { perDay: number; daysLeft: number } | null {
  const monthly = Number(input.monthly);
  if (!isValidBudgetAmount(monthly)) return null;
  const todayDay = istDayNumber(input.now);
  if (Number.isNaN(todayDay)) return null;
  const period = periodFor(todayDay, input.startDay);
  const spent = Number.isFinite(input.spentSoFar) ? Math.max(0, input.spentSoFar) : 0;
  return {
    perDay: floor10(Math.max(0, monthly - spent) / period.daysLeft),
    daysLeft: period.daysLeft,
  };
}

/** Total counted spend in the period before the current one (for "Last month you spent"). */
export function lastPeriodSpend(input: {
  startDay: number;
  now: Date | number;
  spends: BudgetSpend[];
}): number {
  const todayDay = istDayNumber(input.now);
  if (Number.isNaN(todayDay)) return 0;
  return spentInPeriod(input.spends, previousPeriodFor(todayDay, input.startDay));
}

// ---------------------------------------------------------------------------
// Words. One place, so Home, Budget and the screen-reader label say the same.
// ---------------------------------------------------------------------------

export interface BudgetCopy {
  /** Big line, "Rs 420 left today". */
  primary: string;
  /** Quiet line under it, "Tomorrow about Rs 455". */
  secondary: string;
  /** Bar caption, "Rs 6,300 of Rs 10,000, 12 days left". */
  bar: string;
  /** Whole card read aloud as one sentence. */
  a11y: string;
}

const rupees = (n: number) => formatINR(n, { decimals: 0 });

export function budgetCopy(n: BudgetNumbers): BudgetCopy {
  const used = `${rupees(Math.min(n.spentTotal, n.monthly))} of ${rupees(n.monthly)}`;
  const days = `${n.period.daysLeft} ${n.period.daysLeft === 1 ? 'day' : 'days'} left`;
  const bar = n.isOverMonth ? `${rupees(n.monthly)} budget, ${days}` : `${used}, ${days}`;

  let primary: string;
  let secondary: string;

  if (n.isOverMonth) {
    primary = `${rupees(n.overBy)} over this month`;
    secondary = `Resets on the ${ordinal(n.period.nextStartDayOfMonth)}.`;
  } else if (n.todayDone) {
    primary = "Today's done";
    secondary = n.isLastDay
      ? `Tomorrow: fresh ${rupees(n.monthly)} month`
      : `Tomorrow about ${rupees(n.tomorrow ?? 0)}`;
  } else {
    primary = `${rupees(n.leftToday)} left today`;
    secondary = n.isLastDay
      ? `Tomorrow: fresh ${rupees(n.monthly)} month`
      : `Tomorrow about ${rupees(n.tomorrow ?? 0)}`;
  }

  const a11y = n.isOverMonth
    ? `${primary}. ${secondary} ${bar}.`
    : `${primary.replace(' left today', ' left to spend today')}. ${secondary}. ${bar}.`;

  return { primary, secondary, bar, a11y };
}

export interface HeroCopy {
  /** "December budget". */
  kicker: string;
  /** Big line, "₹360 left today". */
  primary: string;
  /** One sentence under it. */
  sub: string;
  /** `highlight` cells are the two dynamic daily numbers, drawn stronger. */
  cells: { label: string; value: string; highlight?: boolean }[];
  /** Bar footer, "₹8,320 of ₹15,000 spent". */
  caption: string;
  /** Whole card read aloud. */
  a11y: string;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Copy for the Home hero card. The one place its words come from. */
export function heroCopy(n: BudgetNumbers): HeroCopy {
  const month = MONTH_NAMES[new Date(n.period.startDay * DAY_MS).getUTCMonth()];
  const kicker = `${month} budget`;
  const leftThisMonth = Math.max(0, n.monthly - n.spentTotal);
  const daysLeft = String(n.period.daysLeft);
  // Daily budget = today's whole allowance, fixed for the day. The big line is what is left of it.
  // Both daily numbers are recomputed from real spending: the daily budget from
  // everything spent before today, "from tomorrow" from everything spent up to
  // now. Every rupee spent today lowers "from tomorrow"; spending less keeps it higher.
  const spentCells = (): HeroCopy['cells'] => [
    { label: 'Daily budget', value: rupees(n.dailyAllowance), highlight: true },
    {
      label: 'From tomorrow',
      // n.tomorrow: what is left after everything spent so far, today included, per day after today.
      value: n.isLastDay ? 'Fresh month' : `${rupees(n.tomorrow ?? 0)} a day`,
      highlight: true,
    },
    { label: 'Left this month', value: rupees(leftThisMonth) },
  ];
  const spentCaption = `${rupees(n.spentTotal)} of ${rupees(n.monthly)} spent, ${daysLeft} ${n.period.daysLeft === 1 ? 'day' : 'days'} left`;

  let primary: string;
  let sub: string;
  let cells: HeroCopy['cells'];
  let caption: string;

  if (n.isOverMonth) {
    primary = `${rupees(n.overBy)} over this month`;
    sub = `Resets on the ${ordinal(n.period.nextStartDayOfMonth)}.`;
    cells = [
      { label: 'Spent', value: rupees(n.spentTotal) },
      { label: 'Days left', value: daysLeft },
    ];
    caption = `${rupees(n.monthly)} budget`;
  } else if (n.todayDone) {
    primary = "Today's done";
    sub = n.isLastDay
      ? `You used today's ${rupees(n.dailyAllowance)}. Tomorrow starts a fresh month.`
      : `You used today's ${rupees(n.dailyAllowance)}. Tomorrow gets ${rupees(n.tomorrow ?? 0)}.`;
    cells = spentCells();
    caption = spentCaption;
  } else if (n.isLastDay) {
    primary = `${rupees(n.leftToday)} left today`;
    sub = `Keep today under ${rupees(n.leftToday)}. Tomorrow starts a fresh month.`;
    cells = spentCells();
    caption = spentCaption;
  } else {
    primary = `${rupees(n.leftToday)} left today`;
    // The cell shows tomorrow as things stand; this line says what using the rest of today does to it.
    const ifAllUsed = tomorrowFloor(n) ?? 0;
    sub = ifAllUsed < (n.tomorrow ?? 0)
      ? `Use all ${rupees(n.leftToday)} today and the days after drop to ${rupees(ifAllUsed)} a day.`
      : `Keep today under ${rupees(n.leftToday)}.`;
    cells = spentCells();
    caption = spentCaption;
  }

  const a11y = `${kicker}. ${primary}. ${sub} ${cells.map((c) => `${c.label} ${c.value}`).join('. ')}. ${caption}. Opens monthly budget details.`;

  return { kicker, primary, sub, cells, caption, a11y };
}

// ---------------------------------------------------------------------------
// Monthly budget page: the period label and the "plan the next two days" copy.
// ---------------------------------------------------------------------------

const SHORT_MONTH_NAMES = MONTH_NAMES.map((m) => m.slice(0, 3));

/** "1 to 31 December" when the period sits inside one month, else "15 Dec to 14 Jan". */
export function periodLabel(p: BudgetPeriod): string {
  const start = new Date(p.startDay * DAY_MS);
  const end = new Date(p.endDay * DAY_MS);
  const startMonth = start.getUTCMonth();
  const endMonth = end.getUTCMonth();
  if (startMonth === endMonth) {
    return `${start.getUTCDate()} to ${end.getUTCDate()} ${MONTH_NAMES[endMonth]}`;
  }
  return `${start.getUTCDate()} ${SHORT_MONTH_NAMES[startMonth]} to ${end.getUTCDate()} ${SHORT_MONTH_NAMES[endMonth]}`;
}

export interface SpendQuestionCopy {
  /** First line: what the spend does to today. */
  line: string;
  /** Second line, bold: what it does to the days after. null when there is nothing to say. */
  strong: string | null;
  /** True when the answer is bad news (amber, never red). */
  over: boolean;
}

/**
 * "Thinking of spending X today?" What it does to today and to the days after.
 * null until there is an amount to talk about. Uses the same numbers as the
 * card: `n.tomorrow` is what each later day gets right now.
 */
export function spendQuestionCopy(n: BudgetNumbers, amount: number): SpendQuestionCopy | null {
  const x = nonNegative(amount);
  if (x <= 0) return null;
  const w = whatIf(n, x, 0);

  if (n.isOverMonth) {
    return {
      line: `You are already over budget. This makes it ${rupees(n.overBy + x)} over.`,
      strong: null,
      over: true,
    };
  }
  if (w.endsOverBy > 0) {
    return { line: `That would put the month ${rupees(w.endsOverBy)} over budget.`, strong: null, over: true };
  }

  const overToday = x - n.leftToday;
  const line =
    overToday > 0
      ? `That is ${rupees(overToday)} more than today's budget.`
      : `You would have ${rupees(n.leftToday - x)} left today.`;

  if (n.isLastDay || n.tomorrow === null || w.tomorrow === null) {
    return { line, strong: null, over: overToday > 0 };
  }
  const now = n.tomorrow;
  const after = w.tomorrow;
  const strong =
    after < now
      ? `From tomorrow: ${rupees(after)} a day, down from ${rupees(now)}`
      : `From tomorrow: ${rupees(after)} a day, no change`;
  return { line, strong, over: overToday > 0 };
}
