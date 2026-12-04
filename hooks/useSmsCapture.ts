import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getCurrentUserId } from '../lib/currentUser';
import { CaptureStatus, captureStatus, scanNow } from '../lib/sms/capture';
import { getAutoSeen, getCheckpoint, isOfferHidden, loadAuto, loadSmsState } from '../lib/sms/store';
import { unseenAuto } from '../lib/sms/autoCore';
import { waitingSuggestions } from '../lib/sms/storeCore';

/** SMS capture as a screen sees it. 'unavailable' means: draw nothing SMS-related. */
export function useSmsCapture(opts: { scan?: boolean } = {}) {
  const [status, setStatus] = useState<CaptureStatus>('unavailable');
  const [waiting, setWaiting] = useState(0);
  const [waitingTotal, setWaitingTotal] = useState(0);
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(null);
  const [offerHidden, setOfferHidden] = useState(true);
  const [autoOn, setAutoOn] = useState(false);
  const [autoCount, setAutoCount] = useState(0);
  const [unseen, setUnseen] = useState({ count: 0, total: 0 });
  const [uid, setUid] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const id = await getCurrentUserId();
      setUid(id);
      if (!id) {
        setStatus('unavailable');
        return;
      }
      const s = await captureStatus(id);
      setStatus(s);
      if (s === 'unavailable') return;
      if (opts.scan && s === 'on') await scanNow(id);
      const waitingList = waitingSuggestions(await loadSmsState(id));
      setWaiting(waitingList.length);
      setWaitingTotal(waitingList.reduce((sum, w) => sum + w.amount, 0));
      setLastCheckedAt(await getCheckpoint(id));
      setOfferHidden(await isOfferHidden(id));
      const auto = await loadAuto(id);
      setAutoOn(auto.on);
      setAutoCount(auto.items.length);
      setUnseen(unseenAuto(auto, await getAutoSeen(id)));
    } catch {
      /* SMS UI just stays as it was */
    }
  }, [opts.scan]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  return { status, waiting, waitingTotal, lastCheckedAt, offerHidden, autoOn, autoCount, unseen, uid, refresh };
}
