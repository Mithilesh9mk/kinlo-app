/**
 * Marks an intentional action (a split or personal expense added by hand, or a
 * settle-up) so a quiet Sprout perks up. Local only: never touches the
 * database, points or friends' view. Fails soft.
 */
import { supabase } from '../supabase';
import { istDay } from './model';
import { setLastIntentDay } from './prefs';

export async function markIntentionalAction(): Promise<void> {
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user?.id;
    if (uid) await setLastIntentDay(uid, istDay(new Date()));
  } catch {
    /* cosmetic feature; ignore */
  }
}
