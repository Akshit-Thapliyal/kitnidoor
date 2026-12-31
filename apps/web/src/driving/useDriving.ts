import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiRequestError, endTrip, sendPoints } from '../api.ts';
import type { MessageKey } from '../i18n/en.ts';
import type { LocationSource } from './location.ts';
import { openPointStore } from './pointStore.ts';
import { PointSender } from './sender.ts';

/** GPS gives a reading every second. One in five seconds is enough, and saves battery and data. */
const POINT_EVERY_MS = 4_500;
const SEND_EVERY_MS = 5_000;

/** The trip that the driver has ended on this phone, until the server knows it too. */
const ENDING_KEY = 'kitnidoor.ending';

export type DrivingProblem = MessageKey | ApiRequestError;

export interface Driving {
  /** When the server last confirmed a point. */
  lastSentAt: number | null;
  /** Points on this phone that the server does not have yet. */
  waiting: number;
  isOffline: boolean;
  problem: DrivingProblem | null;
  isEnding: boolean;
  /** Stops reading the location at once, sends what is left and ends the trip. */
  end: () => void;
}

/** Holds the screen on. Browsers stop giving locations once it is off. */
function useScreenOn(isNeeded: boolean) {
  useEffect(() => {
    if (!isNeeded || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let isOver = false;
    const request = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (isOver) await lock.release();
      } catch {
        // Refused when the battery is low. The page also asks to keep the screen on.
      }
    };
    void request();
    // The browser drops the lock whenever the page is hidden.
    const again = () => void request();
    document.addEventListener('visibilitychange', again);
    return () => {
      isOver = true;
      document.removeEventListener('visibilitychange', again);
      void lock?.release();
    };
  }, [isNeeded]);
}

/** Shares this phone's location for one trip, for as long as the component is shown. */
export function useDriving(
  slug: string,
  tripId: string,
  source: LocationSource,
  onEnded: () => void,
): Driving {
  const [state, setState] = useState<Omit<Driving, 'end' | 'isEnding'>>({
    lastSentAt: null,
    waiting: 0,
    isOffline: false,
    problem: null,
  });
  const [isEnding, setIsEnding] = useState(() => localStorage.getItem(ENDING_KEY) === tripId);
  const change = useCallback(
    (update: Partial<typeof state>) => setState((before) => ({ ...before, ...update })),
    [],
  );
  const [tools] = useState(() => {
    const store = openPointStore();
    return { store, sender: new PointSender(store, (id, points) => sendPoints(slug, id, points)) };
  });
  /** Called for each new point too, because timers sleep while an app is in the background. */
  const sendNow = useRef<() => void>(() => undefined);
  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onEndedRef.current = () => {
      localStorage.removeItem(ENDING_KEY);
      onEnded();
    };
  });
  useScreenOn(!isEnding && !source.worksInBackground);

  useEffect(() => {
    if (isEnding) {
      // After a reload, Android may still be sharing from before.
      source.clean?.();
      return;
    }
    let lastPointMs = 0;
    return source.watch(
      ({ location, accuracyM, atMs }) => {
        if (atMs - lastPointMs < POINT_EVERY_MS) return;
        lastPointMs = atMs;
        const recordedAt = new Date(atMs).toISOString();
        const point = { id: crypto.randomUUID(), location, accuracyM, recordedAt };
        tools.store.add(tripId, point).then(
          () => sendNow.current(),
          () => change({ problem: 'drive.storage' }),
        );
      },
      ({ message }) => change({ problem: message }),
      tripId,
    );
  }, [tools, tripId, source, isEnding, change]);

  useEffect(() => {
    let isOver = false;
    const tick = async () => {
      const outcome = await tools.sender.flush(tripId);
      const waiting = await tools.store.count();
      if (isOver) return;
      change({ waiting, isOffline: outcome.kind === 'offline' });
      if (outcome.kind === 'sent') {
        change({ lastSentAt: Date.now(), problem: outcome.isWeak ? 'drive.weak' : null });
      }
      if (outcome.kind === 'refused') {
        if (outcome.error.code === 'trip_ended') return onEndedRef.current();
        change({ problem: outcome.error });
      }
      if (!isEnding || outcome.kind === 'offline') return;
      try {
        await endTrip(slug, tripId);
        onEndedRef.current();
      } catch (error) {
        if (error instanceof ApiRequestError) change({ problem: error });
        else change({ isOffline: true });
      }
    };
    let isBusy = false;
    let isAskedAgain = false;
    const run = () => {
      // A point that comes in during a sending should not wait for the next tick.
      isAskedAgain = isBusy;
      if (isBusy) return;
      isBusy = true;
      tick()
        .catch(() => change({ problem: 'drive.storage' }))
        .finally(() => {
          isBusy = false;
          if (isAskedAgain && !isOver) run();
        });
    };
    sendNow.current = run;
    run();
    const timer = setInterval(run, SEND_EVERY_MS);
    window.addEventListener('online', run);
    return () => {
      isOver = true;
      clearInterval(timer);
      window.removeEventListener('online', run);
    };
  }, [tools, slug, tripId, isEnding, change]);

  const end = () => {
    localStorage.setItem(ENDING_KEY, tripId);
    setIsEnding(true);
  };
  return { ...state, isEnding, end };
}
