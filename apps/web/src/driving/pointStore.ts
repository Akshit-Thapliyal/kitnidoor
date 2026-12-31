import type { NewPosition } from '@kitnidoor/shared';

export interface StoredPoint {
  key: number;
  tripId: string;
  point: NewPosition;
}

/** Points that the server has not confirmed yet, oldest first. */
export interface PointStore {
  add(tripId: string, point: NewPosition): Promise<void>;
  oldest(limit: number): Promise<StoredPoint[]>;
  remove(keys: number[]): Promise<void>;
  /** Drops everything that waits for one trip. */
  removeTrip(tripId: string): Promise<void>;
  count(): Promise<number>;
}

const STORE = 'points';

const finished = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The phone storage failed'));
  });

function open(): Promise<IDBDatabase> {
  const request = indexedDB.open('kitnidoor', 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore(STORE, { keyPath: 'key', autoIncrement: true });
  };
  return finished(request);
}

function databaseStore(database: IDBDatabase): PointStore {
  const store = (mode: IDBTransactionMode) => database.transaction(STORE, mode).objectStore(STORE);
  return {
    async add(tripId, point) {
      await finished(store('readwrite').add({ tripId, point }));
    },
    oldest: (limit) => finished(store('readonly').getAll(null, limit) as IDBRequest<StoredPoint[]>),
    async remove(keys) {
      const points = store('readwrite');
      await Promise.all(keys.map((key) => finished(points.delete(key))));
    },
    async removeTrip(tripId) {
      const points = store('readwrite');
      const all = (await finished(points.getAll())) as StoredPoint[];
      const old = all.filter((stored) => stored.tripId === tripId);
      await Promise.all(old.map(({ key }) => finished(points.delete(key))));
    },
    count: () => finished(store('readonly').count()),
  };
}

/** Kept in the browser's database, so that points survive a reload or a crash without signal. */
export function openPointStore(): PointStore {
  const chosen =
    'indexedDB' in window
      ? open().then(databaseStore, memoryPointStore)
      : Promise.resolve(memoryPointStore());
  return {
    add: async (tripId, point) => (await chosen).add(tripId, point),
    oldest: async (limit) => (await chosen).oldest(limit),
    remove: async (keys) => (await chosen).remove(keys),
    removeTrip: async (tripId) => (await chosen).removeTrip(tripId),
    count: async () => (await chosen).count(),
  };
}

/** For browsers that block storage, such as some private windows, and for tests. */
export function memoryPointStore(): PointStore {
  let points: StoredPoint[] = [];
  let nextKey = 1;
  return {
    add(tripId, point) {
      points.push({ key: nextKey++, tripId, point });
      return Promise.resolve();
    },
    oldest: (limit) => Promise.resolve(points.slice(0, limit)),
    remove(keys) {
      points = points.filter(({ key }) => !keys.includes(key));
      return Promise.resolve();
    },
    removeTrip(tripId) {
      points = points.filter((stored) => stored.tripId !== tripId);
      return Promise.resolve();
    },
    count: () => Promise.resolve(points.length),
  };
}
