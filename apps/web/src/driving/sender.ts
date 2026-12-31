import { MAX_POINTS_PER_BATCH, type BatchResult, type NewPosition } from '@kitnidoor/shared';
import { ApiRequestError } from '../api.ts';
import type { PointStore } from './pointStore.ts';

export type SendOutcome =
  | { kind: 'sent'; isWeak: boolean }
  /** Nothing was waiting. */
  | { kind: 'idle' }
  /** No signal, or the server is busy. The points stay and are tried again. */
  | { kind: 'offline' }
  /** The server refused in a way that trying again will not change. */
  | { kind: 'refused'; error: ApiRequestError };

/** Another try can succeed after these answers. */
const isTemporary = (error: unknown) =>
  !(error instanceof ApiRequestError) || error.status >= 500 || error.status === 429;
/** The points are fine, but this person or phone may not send them now. */
const needsLogin = (error: ApiRequestError) => error.status === 401 || error.status === 403;

/**
 * Sends waiting points in order. A point is removed only after the server has confirmed it. If the
 * answer is lost, the same points go again, and the server ignores the ones it already has.
 */
export class PointSender {
  readonly #store: PointStore;
  readonly #send: (tripId: string, points: NewPosition[]) => Promise<BatchResult>;
  #running: Promise<SendOutcome> | null = null;

  constructor(
    store: PointStore,
    send: (tripId: string, points: NewPosition[]) => Promise<BatchResult>,
  ) {
    this.#store = store;
    this.#send = send;
  }

  /** Sends what is waiting, also from earlier trips. Only one sending runs at a time, so batches cannot overtake each other. */
  flush(currentTripId: string): Promise<SendOutcome> {
    this.#running ??= this.#sendAll(currentTripId).finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  async #sendAll(currentTripId: string): Promise<SendOutcome> {
    let outcome: SendOutcome = { kind: 'idle' };
    for (;;) {
      const waiting = await this.#store.oldest(MAX_POINTS_PER_BATCH);
      const tripId = waiting[0]?.tripId;
      if (!tripId) return outcome;
      const batch = waiting.filter((stored) => stored.tripId === tripId);
      const keys = batch.map((stored) => stored.key);
      try {
        const { isWeak } = await this.#send(
          tripId,
          batch.map((stored) => stored.point),
        );
        outcome = { kind: 'sent', isWeak };
      } catch (error) {
        if (!(error instanceof ApiRequestError) || isTemporary(error)) return { kind: 'offline' };
        if (needsLogin(error)) return { kind: 'refused', error };
        // Keeping points that the server will never take would block every later one.
        if (error.code === 'trip_ended') await this.#store.removeTrip(tripId);
        else await this.#store.remove(keys);
        // What happened to an earlier trip must not disturb this one.
        if (tripId === currentTripId) return { kind: 'refused', error };
        continue;
      }
      await this.#store.remove(keys);
    }
  }
}
