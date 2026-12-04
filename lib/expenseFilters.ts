/**
 * Filter and sort maths for expense lists. Pure, no React.
 *
 * Every function returns a new array and never mutates its input. Dates are
 * bucketed in the phone's local time, the same way the screens group rows by
 * `new Date(x).getMonth()`.
 */

export type SortKey = 'newest' | 'oldest' | 'highest' | 'lowest';

export const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'newest', label: 'Newest first' },
  { key: 'oldest', label: 'Oldest first' },
  { key: 'highest', label: 'Highest amount' },
  { key: 'lowest', label: 'Lowest amount' },
];

export type DatePreset = 'this_month' | 'last_month' | 'last_3_months' | 'all';

export const DATE_PRESETS: { key: DatePreset; label: string }[] = [
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'last_3_months', label: 'Last 3 months' },
  { key: 'all', label: 'All time' },
];

export interface ExpenseFilter {
  categories: string[];
  sort: SortKey;
  date: DatePreset;
}

export const DEFAULT_FILTER: ExpenseFilter = { categories: [], sort: 'newest', date: 'all' };

/** One row's facts, as the filter sees them. at = epoch ms. */
export interface RowFacts {
  category: string;
  amount: number;
  at: number;
}

/**
 * Inclusive start, exclusive end, both epoch ms in local time. `null` means
 * unbounded on that side.
 */
export function dateRange(
  preset: DatePreset,
  now: Date,
): { from: number | null; to: number | null } {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (preset) {
    case 'this_month':
      return { from: new Date(y, m, 1).getTime(), to: new Date(y, m + 1, 1).getTime() };
    case 'last_month':
      return { from: new Date(y, m - 1, 1).getTime(), to: new Date(y, m, 1).getTime() };
    case 'last_3_months':
      return { from: new Date(y, m - 2, 1).getTime(), to: new Date(y, m + 1, 1).getTime() };
    case 'all':
    default:
      return { from: null, to: null };
  }
}

const categoryOf = (category: string | null | undefined): string => category || 'other';

/** Keeps rows whose category is selected (empty = all) and whose date is in range. */
export function filterRows<T>(
  rows: T[],
  facts: (r: T) => RowFacts,
  f: Pick<ExpenseFilter, 'categories' | 'date'>,
  now: Date,
): T[] {
  const { from, to } = dateRange(f.date, now);
  const wanted = new Set(f.categories);
  return rows.filter((r) => {
    const row = facts(r);
    if (wanted.size > 0 && !wanted.has(categoryOf(row.category))) return false;
    if (from !== null && row.at < from) return false;
    if (to !== null && row.at >= to) return false;
    return true;
  });
}

const finite = (n: number): number => (Number.isFinite(n) ? n : 0);

/**
 * Stable sort. Amount ties fall back to newest first, then to original order.
 */
export function sortRows<T>(rows: T[], facts: (r: T) => RowFacts, sort: SortKey): T[] {
  const indexed = rows.map((r, i) => {
    const row = facts(r);
    return { r, i, at: row.at, amount: finite(row.amount) };
  });
  indexed.sort((a, b) => {
    let primary = 0;
    switch (sort) {
      case 'oldest':
        primary = a.at - b.at;
        break;
      case 'highest':
        primary = b.amount - a.amount;
        break;
      case 'lowest':
        primary = a.amount - b.amount;
        break;
      case 'newest':
      default:
        primary = b.at - a.at;
        break;
    }
    if (primary !== 0) return primary;
    if (sort === 'highest' || sort === 'lowest') {
      const byDate = b.at - a.at;
      if (byDate !== 0) return byDate;
    }
    return a.i - b.i;
  });
  return indexed.map((x) => x.r);
}

/** Row count per category, most used first, then by name. */
export function categoryCounts<T>(
  rows: T[],
  category: (r: T) => string,
): { category: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const c = categoryOf(category(r));
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return Array.from(counts, ([name, count]) => ({ category: name, count })).sort(
    (a, b) => b.count - a.count || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0),
  );
}

/** How many filter controls differ from their default. */
export function activeFilterCount(f: ExpenseFilter, opts?: { ignoreDate?: boolean }): number {
  return (
    (f.categories.length > 0 ? 1 : 0) +
    (f.sort !== 'newest' ? 1 : 0) +
    (!opts?.ignoreDate && f.date !== 'all' ? 1 : 0)
  );
}

/** Short summary such as "Food, Travel, Highest amount, Last month". '' when nothing is active. */
export function describeFilter(
  f: ExpenseFilter,
  labelOf: (category: string) => string,
  opts?: { ignoreDate?: boolean },
): string {
  const parts: string[] = [];
  const n = f.categories.length;
  if (n > 0) {
    const labels = f.categories.map(labelOf);
    if (n > 2) parts.push(`${labels[0]}, ${labels[1]} +${n - 2}`);
    else parts.push(labels.join(', '));
  }
  if (f.sort !== 'newest') {
    const sort = SORT_OPTIONS.find((o) => o.key === f.sort);
    if (sort) parts.push(sort.label);
  }
  if (!opts?.ignoreDate && f.date !== 'all') {
    const date = DATE_PRESETS.find((o) => o.key === f.date);
    if (date) parts.push(date.label);
  }
  return parts.join(', ');
}
