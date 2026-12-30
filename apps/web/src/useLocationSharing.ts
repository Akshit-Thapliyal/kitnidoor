import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, sendPosition } from './api.ts';
import type { MessageKey } from './i18n/en.ts';

const SEND_EVERY_MS = 5_000;

type Problem = MessageKey | { text: string };

export interface LocationSharing {
  status: 'idle' | 'sharing';
  lastSentAt: number | null;
  problem: Problem | null;
  start: (routeId: string, driverCode: string) => void;
  stop: () => void;
}

/** Sends this device's location while the page is open. Stage 4 adds offline storage. */
export function useLocationSharing(): LocationSharing {
  const [status, setStatus] = useState<LocationSharing['status']>('idle');
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const watchId = useRef<number | null>(null);
  const lastAttemptAt = useRef(0);

  const stop = useCallback(() => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    setStatus('idle');
    setLastSentAt(null);
  }, []);

  useEffect(() => stop, [stop]);

  const start = useCallback(
    (routeId: string, driverCode: string) => {
      if (!window.isSecureContext) return setProblem('drive.insecure');
      if (!('geolocation' in navigator)) return setProblem('drive.unsupported');
      setProblem(null);
      setStatus('sharing');
      lastAttemptAt.current = 0;

      const onPosition = async ({ coords, timestamp }: GeolocationPosition) => {
        if (Date.now() - lastAttemptAt.current < SEND_EVERY_MS) return;
        lastAttemptAt.current = Date.now();
        try {
          const result = await sendPosition(routeId, driverCode, {
            id: crypto.randomUUID(),
            location: [coords.longitude, coords.latitude],
            accuracyM: coords.accuracy,
            recordedAt: new Date(timestamp).toISOString(),
          });
          if (watchId.current === null) return;
          setProblem(result.reason === 'low_accuracy' ? 'drive.weak' : null);
          if (result.accepted) setLastSentAt(Date.now());
        } catch (error) {
          if (watchId.current === null) return;
          if (error instanceof ApiRequestError && error.status < 500 && error.status !== 429) {
            // A wrong code or missing route will not fix itself, so stop and say why.
            stop();
            setProblem({ text: error.message });
          } else {
            setProblem('drive.sendFailed');
          }
        }
      };

      const onError = (error: GeolocationPositionError) => {
        if (error.code === error.PERMISSION_DENIED) {
          stop();
          setProblem('drive.denied');
        } else {
          setProblem('drive.unavailable');
        }
      };

      watchId.current = navigator.geolocation.watchPosition(
        (position) => void onPosition(position),
        onError,
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
      );
    },
    [stop],
  );

  return { status, lastSentAt, problem, start, stop };
}
