import type { Fix } from '@kitnidoor/routing';
import type { RideKind } from '@kitnidoor/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { browserLocation } from '../driving/location.ts';
import { useScreenOn } from '../driving/useScreenOn.ts';
import type { MessageKey } from '../i18n/en.ts';
import { projection } from './area.ts';
import { askRoads } from './askRoads.ts';
import { loadRecording, saveRecording, type Recording } from './rideStore.ts';
import type { CleanRide } from './router.worker.ts';

/** GPS gives a position each second. One in four seconds is enough, and saves battery. */
const FIX_EVERY_S = 4;
/** The simulated ride runs this much faster than a bus. */
const SIMULATION_SPEED = 30;
const SIMULATION_STEP_MS = 200;
/** From the bus station to Rajpur, right through the city. */
const SIMULATED = { from: [77.998, 30.288], to: [78.0935, 30.391] } as const;

/**
 * Records one ride and lays it onto the roads as it grows. Everything stays on this phone. The
 * recording is saved after each position, so a reload or an empty battery does not lose it.
 */
export function useRecorder() {
  const [recording, setRecording] = useState<Recording | null>(loadRecording);
  const [clean, setClean] = useState<CleanRide | null>(null);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const isRunning = recording !== null && !recording.isOver;
  const isReal = isRunning && !recording.isSimulated;
  useScreenOn(isReal);

  const change = useCallback((next: Recording | null) => {
    setRecording(next);
    if (!next?.isSimulated && !saveRecording(next)) setProblem('ride.noRoom');
  }, []);
  const newest = useRef(recording);
  useEffect(() => {
    newest.current = recording;
  }, [recording]);
  const add = useCallback(
    (fixes: Fix[]) => {
      const now = newest.current;
      if (now && !now.isOver) change({ ...now, fixes: [...now.fixes, ...fixes] });
    },
    [change],
  );

  useEffect(() => {
    if (!isReal) return;
    return browserLocation.watch(
      ({ location, accuracyM, atMs }) => {
        const now = newest.current;
        if (!now) return;
        const timeS = (atMs - Date.parse(now.startedAt)) / 1000;
        const last = now.fixes.at(-1);
        if (timeS < 0 || (last && timeS - last.timeS < FIX_EVERY_S)) return;
        setProblem(null);
        add([{ at: projection.toMetres(...location), timeS, accuracyM }]);
      },
      ({ message }) => setProblem(message),
      '',
    );
  }, [isReal, add]);

  const isPlaying = isRunning && recording.isSimulated;
  useEffect(() => {
    if (!isPlaying) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let isGone = false;
    const [from, to] = [
      projection.toMetres(...SIMULATED.from),
      projection.toMetres(...SIMULATED.to),
    ];
    askRoads({ kind: 'simulate', from, to }).then(
      (fixes) => {
        if (isGone) return;
        const began = performance.now();
        let next = 0;
        timer = setInterval(() => {
          const nowS = ((performance.now() - began) / 1000) * SIMULATION_SPEED;
          const until = fixes.findIndex(({ timeS }) => timeS > nowS);
          const end = until < 0 ? fixes.length : until;
          if (end > next) add(fixes.slice(next, end));
          next = end;
          const now = newest.current;
          if (until < 0 && now) {
            clearInterval(timer);
            change({ ...now, fixes: [...fixes], isOver: true });
          }
        }, SIMULATION_STEP_MS);
      },
      () => setProblem('way.failed'),
    );
    return () => {
      isGone = true;
      clearInterval(timer);
    };
  }, [isPlaying, add, change]);

  // The whole ride is matched again each time. That takes a hundredth of a second, and lets later
  // positions correct earlier ones.
  const fixes = recording?.fixes;
  const isBusy = useRef(false);
  useEffect(() => {
    if (!fixes || fixes.length < 2) return setClean(null);
    if (isBusy.current && isRunning) return;
    isBusy.current = true;
    // The worker answers in order, so the answer for the whole ride is always the last one.
    askRoads({ kind: 'match', fixes })
      .then(
        (ride) => {
          if (newest.current) setClean(ride);
        },
        () => setProblem('way.failed'),
      )
      .finally(() => {
        isBusy.current = false;
      });
  }, [fixes, isRunning]);

  return {
    recording,
    clean,
    problem,
    begin: (kind: RideKind, line: string, waitS: number | null, isSimulated = false) => {
      setProblem(null);
      setClean(null);
      change({
        kind,
        line,
        waitS,
        startedAt: new Date().toISOString(),
        fixes: [],
        isOver: false,
        isSimulated,
      });
    },
    finish: () => recording && change({ ...recording, isOver: true }),
    discard: () => {
      change(null);
      setClean(null);
    },
  };
}
