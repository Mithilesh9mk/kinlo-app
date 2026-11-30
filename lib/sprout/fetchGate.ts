/**
 * Shares one network fetch between every caller that asks for the same key
 * at about the same time, and reuses a result for `ttlMs` after it lands.
 * PURE (no React / Supabase imports), tested in tests/sprout-fetch-gate.test.ts.
 *
 * Why: Home mounts useSprout (refresh on mount) and wires refresh to
 * useFocusEffect (fires on mount too), so one Home open fetched Sprout counts
 * twice, and other screens fetched again moments later. With the gate the
 * second caller joins the first request, and a caller inside the TTL reuses
 * the last result. Pass `force` right after a logged action (success screens)
 * so the new row is counted.
 */
export interface FetchGate<T> {
  get(key: string, opts?: { force?: boolean }): Promise<T>;
  /** Drop the stored result for a key (or all keys), e.g. on sign-out. */
  clear(key?: string): void;
}

export function createFetchGate<T>(
  fetcher: (key: string) => Promise<T>,
  ttlMs: number,
  now: () => number = Date.now,
): FetchGate<T> {
  const inFlight = new Map<string, Promise<T>>();
  const done = new Map<string, { at: number; value: T }>();

  function start(key: string): Promise<T> {
    const p = fetcher(key).then(
      (value) => {
        // Only the latest request for this key may store its result.
        if (inFlight.get(key) === p) {
          inFlight.delete(key);
          done.set(key, { at: now(), value });
        }
        return value;
      },
      (err) => {
        if (inFlight.get(key) === p) inFlight.delete(key);
        throw err;
      },
    );
    inFlight.set(key, p);
    return p;
  }

  return {
    get(key, opts) {
      const running = inFlight.get(key);
      if (opts?.force) {
        // A forced call must see rows written after a running request began,
        // so it never joins one that started earlier: it starts its own.
        return start(key);
      }
      if (running) return running;
      const hit = done.get(key);
      if (hit && now() - hit.at < ttlMs) return Promise.resolve(hit.value);
      return start(key);
    },
    clear(key) {
      if (key == null) {
        inFlight.clear();
        done.clear();
      } else {
        inFlight.delete(key);
        done.delete(key);
      }
    },
  };
}
