// Shared helpers for the history screens (friend, circle, statement), which
// load the newest rows first and offer "Show more" for older ones.

export const HISTORY_PAGE_SIZE = 50;

// PostgREST puts the filter list in the URL, so a long .in() list has to be
// split across requests.
export const ID_CHUNK_SIZE = 100;

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// Unique ids, newest created_at first. Ties keep a stable order by id.
export function newestFirstIds(rows: { id: string; created_at: string }[]): string[] {
  const seen = new Set<string>();
  const unique = rows.filter(r => (seen.has(r.id) ? false : (seen.add(r.id), true)));
  unique.sort((a, b) => {
    const diff = new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    return diff !== 0 ? diff : a.id < b.id ? -1 : 1;
  });
  return unique.map(r => r.id);
}

// `select(columns).in('id', ids)` split into URL-safe requests. A failed chunk
// is skipped, matching the best-effort name lookups this replaces.
export async function selectByIds<T = any>(
  supabase: any,
  table: string,
  columns: string,
  ids: string[],
): Promise<T[]> {
  const parts = await Promise.all(
    chunk(ids, ID_CHUNK_SIZE).map(async part => {
      const { data } = await supabase.from(table).select(columns).in('id', part);
      return (data || []) as T[];
    }),
  );
  return parts.flat();
}
