import type { BackgroundGeolocationPlugin, Location } from '@capgo/background-geolocation';
import type { LocationProblem, LocationSource, Reading } from '../../web/src/driving/location.ts';

const POINT_EVERY_MS = 5000;
const LOG_PAGE = 500;

interface Options {
  plugin: Pick<
    BackgroundGeolocationPlugin,
    'start' | 'stop' | 'getLocationLog' | 'clearLocationLog' | 'requestPermissions'
  >;
  /** Where Android itself sends each point of this trip. */
  addressOf: (tripId: string) => string;
  token: string;
  notification: () => { title: string; text: string };
}

const toReading = ({ latitude, longitude, accuracy, time }: Location): Reading | null =>
  time === null ? null : { location: [longitude, latitude], accuracyM: accuracy, atMs: time };

/**
 * Android's location service. It works in two ways at once. Android uploads each point by itself,
 * also when the screen is off or the app was swiped away. It also writes each point to a log. The
 * app reads that log when it is awake and sends everything again, so points that Android could not
 * upload without signal are not lost. The server stores a point once.
 */
export function createNativeLocation(options: Options): LocationSource {
  const { plugin, addressOf, token, notification } = options;
  // The plugin refuses a start during a stop, so its calls wait for each other.
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = (job: () => Promise<void>) => {
    queue = queue.then(job).catch(() => undefined);
  };

  return {
    worksInBackground: true,

    watch(onReading, onProblem, tripId) {
      let isOver = false;
      let lastId = 0;

      const readLog = async () => {
        // Entries from the previous round have been stored by now.
        if (lastId > 0) await plugin.clearLocationLog({ upToId: lastId });
        for (;;) {
          const { entries } = await plugin.getLocationLog({ afterId: lastId, limit: LOG_PAGE });
          if (isOver) return;
          for (const entry of entries) {
            lastId = Math.max(lastId, entry.id);
            const reading = toReading(entry);
            if (reading) onReading(reading);
          }
          if (entries.length < LOG_PAGE) return;
        }
      };

      const fail = (error: { code?: string }) => {
        const problem: LocationProblem =
          error.code === 'NOT_AUTHORIZED'
            ? { message: 'app.denied', isFinal: true }
            : { message: 'app.gpsOff', isFinal: false };
        if (!isOver) onProblem(problem);
      };

      inTurn(async () => {
        if (isOver) return;
        try {
          await plugin.requestPermissions({ permissions: ['location', 'notification'] });
          // After a restart of the app, Android may still be sharing for the same trip.
          await plugin.stop();
          const { title, text } = notification();
          await plugin.start(
            {
              backgroundTitle: title,
              backgroundMessage: text,
              minIntervalMs: POINT_EVERY_MS,
              locationLog: true,
              url: addressOf(tripId),
              headers: { Authorization: `Bearer ${token}` },
            },
            (_location, error) => {
              if (error) fail(error);
              else inTurn(readLog);
            },
          );
          await readLog();
        } catch (error) {
          fail(error as { code?: string });
        }
      });

      const wakeUp = () => {
        if (document.visibilityState === 'visible') inTurn(readLog);
      };
      document.addEventListener('visibilitychange', wakeUp);
      return () => {
        isOver = true;
        document.removeEventListener('visibilitychange', wakeUp);
        inTurn(() => plugin.stop());
      };
    },

    clean() {
      inTurn(async () => {
        await plugin.stop();
        await plugin.clearLocationLog();
      });
    },
  };
}
