import type { Location, LocationLogEntry } from '@capgo/background-geolocation';
import { expect, it, vi } from 'vitest';
import { createNativeLocation } from '../src/nativeLocation.ts';

/** Stands in for Android: a log that fills while the app sleeps, and a callback when it wakes. */
function fakePhone() {
  let log: LocationLogEntry[] = [];
  let nextId = 1;
  let callback: (location?: Location, error?: Error & { code?: string }) => void = () => undefined;
  const calls: string[] = [];
  const plugin = {
    requestPermissions: () => Promise.resolve({}),
    start: vi.fn((_options: object, onLocation: typeof callback) => {
      calls.push('start');
      callback = onLocation;
      return Promise.resolve();
    }),
    stop: () => {
      calls.push('stop');
      return Promise.resolve();
    },
    getLocationLog: ({ afterId = 0, limit = 1000 } = {}) =>
      Promise.resolve({ entries: log.filter(({ id }) => id > afterId).slice(0, limit) }),
    clearLocationLog: ({ upToId = Infinity } = {}) => {
      log = log.filter(({ id }) => id > upToId);
      return Promise.resolve();
    },
  };
  const record = (time: number) => {
    log.push({
      id: nextId++,
      latitude: 28.6,
      longitude: 77.2,
      accuracy: 5,
      altitude: null,
      altitudeAccuracy: null,
      simulated: false,
      bearing: null,
      speed: null,
      time,
    });
  };
  const source = createNativeLocation({
    plugin,
    addressOf: (tripId) => `https://example.test/${tripId}`,
    token: 'secret',
    notification: () => ({ title: 'Title', text: 'Text' }),
  });
  return {
    plugin,
    calls,
    record,
    source,
    wake: (error?: Error) => callback(undefined, error),
    size: () => log.length,
  };
}

it('starts Android uploads for this trip, with the token of this phone', async () => {
  const phone = fakePhone();
  phone.source.watch(vi.fn(), vi.fn(), 'trip-1');
  await vi.waitFor(() => expect(phone.plugin.start).toHaveBeenCalled());
  expect(phone.plugin.start.mock.calls[0]?.[0]).toMatchObject({
    url: 'https://example.test/trip-1',
    headers: { Authorization: 'Bearer secret' },
    locationLog: true,
    backgroundTitle: 'Title',
  });
});

it('hands over every point that was recorded while the app slept, once and in order', async () => {
  const phone = fakePhone();
  const times: number[] = [];
  phone.source.watch(({ atMs }) => times.push(atMs), vi.fn(), 'trip-1');
  await vi.waitFor(() => expect(phone.calls).toContain('start'));
  for (let time = 1; time <= 1200; time += 1) phone.record(time);
  phone.wake();
  await vi.waitFor(() => expect(times).toHaveLength(1200));
  phone.record(1201);
  phone.wake();
  phone.wake();
  await vi.waitFor(() => expect(times).toHaveLength(1201));
  expect(times).toEqual(Array.from({ length: 1201 }, (_, index) => index + 1));
  // The log does not grow for ever.
  await vi.waitFor(() => expect(phone.size()).toBe(0));
});

it('says what to do without permission', async () => {
  const phone = fakePhone();
  phone.plugin.start.mockRejectedValue(Object.assign(new Error(), { code: 'NOT_AUTHORIZED' }));
  const onProblem = vi.fn();
  phone.source.watch(vi.fn(), onProblem, 'trip-1');
  await vi.waitFor(() =>
    expect(onProblem).toHaveBeenCalledWith({ message: 'app.denied', isFinal: true }),
  );
});

it('stops Android and forgets the points when there is no trip', async () => {
  const phone = fakePhone();
  phone.record(1);
  phone.source.clean?.();
  await vi.waitFor(() => expect(phone.size()).toBe(0));
  expect(phone.calls).toEqual(['stop']);
});
