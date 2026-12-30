import type { Coordinates } from '@kitnidoor/shared';
import type { MessageKey } from '../i18n/en.ts';

export interface Reading {
  location: Coordinates;
  accuracyM: number;
  atMs: number;
}

export interface LocationProblem {
  message: MessageKey;
  /** True if it will not start to work by itself, for example without permission. */
  isFinal: boolean;
}

/** Where readings come from: the browser here, or Android's location service in the driver app. */
export interface LocationSource {
  /** True if it goes on with the screen off. */
  worksInBackground: boolean;
  /** Starts at once and returns a function that stops it. */
  watch: (
    onReading: (reading: Reading) => void,
    onProblem: (problem: LocationProblem) => void,
    tripId: string,
  ) => () => void;
  /** Ends what an earlier run of the app may have left behind. Called when there is no trip. */
  clean?: () => void;
}

export const browserLocation: LocationSource = {
  worksInBackground: false,
  watch(onReading, onProblem) {
    const fail = (message: MessageKey, isFinal = true) => {
      onProblem({ message, isFinal });
      return () => undefined;
    };
    if (!window.isSecureContext) return fail('drive.insecure');
    if (!('geolocation' in navigator)) return fail('drive.unsupported');
    const watchId = navigator.geolocation.watchPosition(
      ({ coords, timestamp }) =>
        onReading({
          location: [coords.longitude, coords.latitude],
          accuracyM: coords.accuracy,
          atMs: timestamp,
        }),
      (error) => {
        if (error.code === error.PERMISSION_DENIED) fail('drive.denied');
        else fail('drive.unavailable', false);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  },
};
