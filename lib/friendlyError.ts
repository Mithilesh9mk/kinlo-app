// Turns any thrown value into a short, friendly sentence that is safe to show.
// Pure on purpose (no React Native imports) so it runs under `npx tsx --test`.
// Raw database, server and network text must never reach the UI: log it with
// logError() and show friendlyError() instead.

declare const __DEV__: boolean | undefined;

const GENERIC = 'Something went wrong. Please try again.';
const NETWORK = "Can't reach the server. Check your connection and try again.";
const RATE_LIMITED = 'Too many tries in a row. Give it a minute and try again.';
const SESSION = 'Your session has ended. Please sign in again.';
const NO_ACCESS = "You don't have access to that.";

/** An error whose message was written for the user. Safe to show as is. */
export class UserFacingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserFacingError';
    Object.setPrototypeOf(this, UserFacingError.prototype);
  }
}

// Server messages (from `raise exception`) that already read well.
const ALLOWED_SERVER_MESSAGES: string[] = [
  'That connection request no longer exists',
  'You can keep up to 20 repeating expenses.',
  'The person who added you needs to confirm first. You can accept once they have.',
  'Both people must accept before the accounts can be connected',
  'That contact has already been connected to an account',
  'That connection request is not yours',
  'That connection request is not yours to answer',
  'That connection request has already been resolved',
  'That connection request is no longer open',
  'Only a declined request can be sent again',
  'You can only add an expense you paid for or have a share in.',
  'A placeholder contact cannot claim another placeholder',
];

// Lower-case server messages mapped to friendly copy (matched as patterns).
const MAPPED_SERVER_MESSAGES: Array<[RegExp, string]> = [
  [/^(not a member of group .+|not a member of this group)$/i, "You're no longer in this circle."],
  [/^(amount must be positive|settlement amount must be positive)$/i, 'Enter an amount above zero.'],
  [/^you can only add people you are connected with$/i, "You can only add people you're connected with."],
  [/^splits total .+ but the expense is .+$/i, "The split doesn't add up to the total. Check the amounts."],
];

const ALLOWED = new Map(ALLOWED_SERVER_MESSAGES.map((m) => [m.trim().toLowerCase(), m]));

function rawMessage(err: unknown): string {
  if (err == null) return '';
  if (typeof err === 'string') return err;
  const m = (err as any)?.message;
  return typeof m === 'string' ? m : '';
}

function statusOf(err: unknown): number | undefined {
  const s = (err as any)?.status ?? (err as any)?.statusCode;
  return typeof s === 'number' ? s : undefined;
}

export function friendlyError(err: unknown, fallback: string = GENERIC): string {
  if (err instanceof UserFacingError) return err.message;

  const msg = rawMessage(err).trim();
  const lower = msg.toLowerCase();
  const status = statusOf(err);
  const code = String((err as any)?.code ?? '');

  if (
    status === 0 ||
    /network request failed|failed to fetch|timed out|timeout|network error|networkerror/.test(lower)
  ) {
    return NETWORK;
  }
  if (/rate_limited|too many requests/.test(lower) || status === 429) return RATE_LIMITED;
  if (
    /jwt expired|authentication required|not signed in/.test(lower) ||
    status === 401 ||
    code === 'PGRST301'
  ) {
    return SESSION;
  }
  if (
    /not_allowed|permission denied|row-level security|row level security/.test(lower) ||
    status === 403
  ) {
    return NO_ACCESS;
  }

  const allowed = ALLOWED.get(lower);
  if (allowed) return allowed;
  for (const [re, copy] of MAPPED_SERVER_MESSAGES) if (re.test(msg)) return copy;

  return fallback;
}

/** Dev-only logging of the raw error. Never shown to the user. */
export function logError(context: string, err: unknown): void {
  if (typeof __DEV__ !== 'undefined' && __DEV__) {
    console.warn(`[${context}]`, err);
  }
}
