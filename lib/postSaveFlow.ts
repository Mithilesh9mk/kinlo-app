/**
 * What happens after an expense row is confirmed saved, as plain functions so
 * the order can be tested without a device.
 *
 * Why this exists: Add expense is one screen, so the success navigation is
 * issued from the FIRST route of the modal stack. Every await between "saved"
 * and "navigate" used to be unbounded, so one hung call left the Save button
 * spinning forever. Nothing here may wait on the network without a limit.
 */

export class TimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} timed out after ${ms}ms`);
    this.name = 'TimeoutError';
  }
}

/** Rejects with TimeoutError if `work` has not settled within `ms`. */
export function withTimeout<T>(work: PromiseLike<T> | T, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(label, ms)), ms);
    Promise.resolve(work).then(
      v => { clearTimeout(timer); resolve(v); },
      e => { clearTimeout(timer); reject(e); },
    );
  });
}

/** Upper bounds, in ms. The save RPC is the only one whose timeout is an error. */
export const SAVE_TIMEOUT_MS = 20000;
export const AUTH_TIMEOUT_MS = 10000;
export const FOLLOW_UP_TIMEOUT_MS = 5000;

export interface PostSaveSteps {
  /** Closes every sheet / dialog still open on the compose screen. */
  closeSheets: () => void;
  /** Rotates caches the next screens read from. May hang or throw. */
  refresh: () => Promise<unknown>;
  /** Drops the stored draft. Runs right before navigate, so the still-editable form cannot autosave a new one in between. */
  discardDraft: () => void;
  /** Goes to the success screen. Called exactly once. */
  navigate: () => void;
  /** Used only if navigate() throws: lands somewhere safe instead of leaving a filled form. */
  fallbackNavigate?: () => void;
  /** Empties the form. Runs after navigate so the screen does not flash empty. */
  reset: () => void;
  timeoutMs?: number;
  /** Pause after closing sheets so Android finishes tearing down the Modal windows. */
  settleMs?: number;
}

/**
 * Sequence after a successful save. Always ends in navigate() then reset(),
 * even when refresh() throws or never settles. If navigate() throws, the form
 * is still reset (so a second Save cannot duplicate) and fallbackNavigate()
 * is tried.
 */
export async function runPostSave(steps: PostSaveSteps): Promise<void> {
  steps.closeSheets();
  // Navigating in the same tick as a Modal closing can leave a blank native window on Android.
  await new Promise<void>(r => setTimeout(r, steps.settleMs ?? 80));
  try {
    await withTimeout(steps.refresh(), steps.timeoutMs ?? FOLLOW_UP_TIMEOUT_MS, 'refreshBalances');
  } catch (e) {
    console.warn('Balance refresh after save failed:', e);
  }
  steps.discardDraft();
  try {
    steps.navigate();
  } catch (e) {
    console.warn('Navigation to success failed:', e);
    steps.reset();
    try {
      steps.fallbackNavigate?.();
    } catch (e2) {
      console.warn('Fallback navigation failed:', e2);
    }
    return;
  }
  steps.reset();
}
