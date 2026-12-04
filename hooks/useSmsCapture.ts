import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getCurrentUserId } from '../lib/currentUser';
import { CaptureStatus, captureStatus, scanNow } from '../lib/sms/capture';
import { isOfferHidden, loadSmsState } from '../lib/sms/store';
import { waitingSuggestions } from '../lib/sms/storeCore';

/** SMS capture as a screen sees it. 'unavailable' means: draw nothing SMS-related. */
export function useSmsCapture(opts: { scan?: boolean } = {}) {
  const [status, setStatus] = useState<CaptureStatus>('unavailable');
  const [waiting, setWaiting] = useState(0);
  const [offerHidden, setOfferHidden] = useState(true);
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
      setWaiting(waitingSuggestions(await loadSmsState(id)).length);
      setOfferHidden(await isOfferHidden(id));
    } catch {
      /* SMS UI just stays as it was */
    }
  }, [opts.scan]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  return { status, waiting, offerHidden, uid, refresh };
}
