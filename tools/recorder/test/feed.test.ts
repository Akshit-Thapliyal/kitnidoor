import bindings from 'gtfs-realtime-bindings';
import { describe, expect, it } from 'vitest';
import { fileNameFor, NewRowsFilter, parseFeed } from '../src/feed.ts';

const { FeedMessage } = bindings.transit_realtime;

// Invented buses in the real feed format. No Delhi data is stored in this repository.
const feed = (...vehicles: { id: string; route?: string; at?: number }[]) =>
  FeedMessage.encode(
    FeedMessage.fromObject({
      header: { gtfsRealtimeVersion: '2.0', timestamp: 1000 },
      entity: vehicles.map(({ id, route, at = 1000 }) => ({
        id,
        vehicle: {
          vehicle: { id },
          position: { latitude: 28.6, longitude: 77.2 },
          timestamp: at,
          ...(route && { trip: { tripId: `${route}_1`, routeId: route } }),
        },
      })),
    }),
  ).finish();

describe('parseFeed', () => {
  it('keeps chosen routes and drops buses with no trip', () => {
    const rows = parseFeed(
      feed({ id: 'A', route: '641' }, { id: 'B', route: '999' }, { id: 'C' }),
      new Set(['641']),
    );
    expect(rows).toEqual([
      {
        vehicle: 'A',
        route: '641',
        trip: '641_1',
        stopSequence: null,
        // The feed stores 32-bit numbers, so a coordinate can shift by up to about half a metre.
        lng: expect.closeTo(77.2, 5) as number,
        lat: expect.closeTo(28.6, 5) as number,
        at: 1000,
      },
    ]);
  });

  it('throws on data that is not a feed, so the gap is logged', () => {
    expect(() => parseFeed(new TextEncoder().encode('<html>busy</html>'), new Set())).toThrow();
  });
});

it('NewRowsFilter keeps each reported position once', () => {
  const filter = new NewRowsFilter();
  const at = (time: number) => parseFeed(feed({ id: 'A', route: '1', at: time }), new Set(['1']));
  expect(filter.keepNew(at(1000))).toHaveLength(1);
  expect(filter.keepNew(at(1000))).toHaveLength(0);
  expect(filter.keepNew(at(990))).toHaveLength(0);
  expect(filter.keepNew(at(1030))).toHaveLength(1);
});

it('names files by the date in India, not in UTC', () => {
  expect(fileNameFor(new Date('2027-01-01T19:00:00Z'))).toBe('2027-01-02.jsonl.gz');
});
