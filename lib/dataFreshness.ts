// Tiny "is what's on screen still fresh?" signal, so a screen that stays
// mounted (Home, behind instant tab switching) can skip refetching on every
// focus. Save flows call markDataChanged(); a screen calls shouldRefetch(key)
// before loading and markFetched(key) when a load finishes.
//
// Pull-to-refresh and first mount should always fetch and ignore this.

const DEFAULT_MAX_AGE_MS = 30000;

let version = 0;
let changedAt = 0;
const fetched = new Map<string, { at: number; version: number }>();

/** Something that shows on Home was created, edited or deleted. */
export function markDataChanged(now: number = Date.now()): void {
  version += 1;
  changedAt = now;
}

export function getDataVersion(): number {
  return version;
}

export function getLastChangeAt(): number {
  return changedAt;
}

/**
 * Record a finished load. Pass the version read (getDataVersion) when the load
 * STARTED: a change that lands mid-load then still counts as newer than the
 * data, so the next focus refetches.
 */
export function markFetched(key: string, startedAtVersion: number = version, now: number = Date.now()): void {
  fetched.set(key, { at: now, version: startedAtVersion });
}

/** True on first use, after any change since the last load, or once the data is older than maxAgeMs. */
export function shouldRefetch(key: string, maxAgeMs: number = DEFAULT_MAX_AGE_MS, now: number = Date.now()): boolean {
  const last = fetched.get(key);
  if (!last) return true;
  if (last.version !== version) return true;
  return now - last.at >= maxAgeMs;
}

/**
 * Forget everything (sign-out, user change, tests). The version only ever
 * goes up, so a load that began before the reset and finishes after it
 * records an older version and can never count as fresh for the next user.
 */
export function resetDataFreshness(): void {
  version += 1;
  changedAt = 0;
  fetched.clear();
}
