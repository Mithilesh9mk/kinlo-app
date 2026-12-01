import { getAppDownloadUrl } from './appLinks';
import { formatINR } from './format';

/**
 * Message for a friend who is not on Kinlo yet (a placeholder). Says what they
 * owe, how to get the app, and, when we have it, the personal link that
 * connects them to the sender after install. Amount is omitted when unknown or
 * zero. `connectLink` is optional so the message still works if the invite
 * could not be loaded.
 */
export function inviteForOwedMessage(
  friendName: string | null,
  amountOwed: number | null,
  connectLink?: string | null,
  downloadUrl: string = getAppDownloadUrl(),
): string {
  const first = (friendName || '').trim().split(/\s+/)[0];
  const hi = first ? `Hi ${first}, ` : 'Hi, ';
  const owes =
    amountOwed != null && Number.isFinite(amountOwed) && amountOwed > 0.005
      ? `we're splitting expenses on Kinlo. Your share so far is ${formatINR(amountOwed)}. `
      : `let's split expenses on Kinlo. `;
  const lines = [`${hi}${owes}Get the app: ${downloadUrl}`];
  if (connectLink) lines.push(`Then open this to connect with me: ${connectLink}`);
  return lines.join('\n');
}
