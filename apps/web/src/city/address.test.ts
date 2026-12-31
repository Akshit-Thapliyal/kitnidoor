import { describe, expect, it } from 'vitest';
import { fromHash, scaleFor, toHash } from './address.ts';

const view = { lat: 30.3246, lng: 78.0419, distanceM: 1700, bearingDeg: 12, pitchDeg: 62 };
const from = { lat: 30.288, lng: 77.998 };
const to = { lat: 30.4555, lng: 78.0745 };

describe('the page address', () => {
  it('brings back the view and the way', () => {
    expect(
      toHash({ view, from: null, to: null, by: null, hasLines: false, hasTraffic: false }),
    ).toBe('#30.32460,78.04190,1700m,12,62');
    for (const address of [
      { view, from, to, by: 'scooter' as const, hasLines: false, hasTraffic: false },
      { view: null, from: null, to, by: 'transit' as const, hasLines: false, hasTraffic: false },
      { view, from: null, to: null, by: null, hasLines: true, hasTraffic: false },
      { view: null, from: null, to: null, by: null, hasLines: true, hasTraffic: false },
      { view, from: null, to: null, by: null, hasLines: false, hasTraffic: true },
    ]) {
      expect(fromHash(toHash(address))).toEqual(address);
    }
  });
  it('ignores what makes no sense', () => {
    const nothing = {
      view: null,
      from: null,
      to: null,
      by: null,
      hasLines: false,
      hasTraffic: false,
    };
    for (const hash of [
      '',
      '#',
      '#hello',
      '#1,2,3',
      '#28.6,77.2,1700m,0,0',
      '#to=28.6,77.2&by=boat',
    ]) {
      expect(fromHash(hash)).toEqual(nothing);
    }
  });
});

describe('scaleFor', () => {
  it('picks a round length that fits', () => {
    expect(scaleFor(1, 110)).toEqual({ metres: 100, px: 100 });
    expect(scaleFor(7, 110).metres).toBe(500);
    expect(scaleFor(0.3, 110).metres).toBe(20);
  });
});
