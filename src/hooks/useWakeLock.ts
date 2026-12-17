import { useEffect } from 'react';

/**
 * Keeps the screen from dimming while `active`, for reading along on a phone. Asked for again when
 * the page comes back into view, since the browser lets go of it whenever the page is hidden.
 * Does nothing where the browser doesn't offer it.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const request = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock
        .request('screen')
        .then((got) => {
          if (stopped) void got.release();
          else lock = got;
        })
        .catch(() => {
          // Refused (battery saver, say): the screen just dims as usual.
        });
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', request);
      void lock?.release();
    };
  }, [active]);
}
