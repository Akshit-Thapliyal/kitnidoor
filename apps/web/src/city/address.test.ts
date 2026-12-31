import { describe, expect, it } from 'vitest';
import { fromHash, scaleFor, toHash } from './address.ts';

const VIEW = { lat: 30.3246, lng: 78.0419, distanceM: 1700, bearingDeg: 12, pitchDeg: 62 };

describe('the view in the address', () => {
  it('comes back as it was', () => {
    expect(fromHash(toHash(VIEW))).toEqual(VIEW);
  });
  it.each(['', '#', '#30.3,78', '#28.6,77.2,1700m,0,0', '#a,b,cm,d,e', '#...,78.04,100m,0,0'])(
    'ignores %j',
    (hash) => {
      expect(fromHash(hash)).toBeNull();
    },
  );
  it('ignores a broken escape', () => {
    expect(fromHash('#%E0%A4%A')).toBeNull();
  });
});

describe('scale bar', () => {
  it.each([
    [1, 100, 100],
    [2.4, 100, 200],
    [60, 100, 5000],
  ])('%d m per pixel with %d pixels shows %d m', (metresPerPx, mostPx, metres) => {
    const scale = scaleFor(metresPerPx, mostPx);
    expect(scale.metres).toBe(metres);
    expect(scale.px).toBeLessThanOrEqual(mostPx);
  });
});
