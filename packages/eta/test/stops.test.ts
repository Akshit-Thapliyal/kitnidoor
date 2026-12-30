import { describe, expect, it } from 'vitest';
import { measureLine, type Position } from '../src/line.ts';
import { at } from './at.ts';
import { placeStops } from '../src/stops.ts';

const distances = (path: Position[], stops: Position[]) => {
  const result = placeStops(measureLine(path), stops);
  return result.ok ? result.distancesM.map((distance) => Math.round(distance)) : result;
};

describe('placeStops', () => {
  it('measures stops beside a straight road', () => {
    expect(distances([at(0), at(1000)], [at(0, 10), at(400, -20), at(1000)])).toEqual([
      0, 400, 1000,
    ]);
  });

  it('puts the last stop of a loop at the end and not back at the start', () => {
    const square = [at(0), at(500), at(500, 500), at(0, 500), at(0)];
    expect(distances(square, [at(0), at(500, 250), at(0, 0)])).toEqual([0, 750, 2000]);
  });

  it('uses the order to tell the way out from the way back', () => {
    const outAndBack = [at(0), at(1000), at(0)];
    expect(distances(outAndBack, [at(300), at(1000), at(300, 8)])).toEqual([300, 1000, 1700]);
    expect(distances(outAndBack, [at(300), at(200)])).toEqual([300, 1800]);
  });

  it('prefers the closer road when either would fit', () => {
    // Two parallel roads 60 m apart. The stop is 5 m from the second one.
    const hairpin = [at(0), at(1000), at(1000, 60), at(0, 60)];
    expect(distances(hairpin, [at(0), at(500, 55)])).toEqual([0, 1560]);
  });

  it('names a stop that is too far from the line, with the distance', () => {
    const result = placeStops(measureLine([at(0), at(1000)]), [at(0), at(500, 80)]);
    expect(result).toMatchObject({ ok: false, index: 1, problem: 'too_far' });
    expect(result).toHaveProperty('offsetM', expect.closeTo(80, 0));
    expect(distances([at(0), at(1000)], [at(0), at(500, 74)])).toEqual([0, 500]);
  });

  it('names the first stop that is out of order', () => {
    expect(distances([at(0), at(1000)], [at(0), at(800), at(300)])).toMatchObject({
      index: 2,
      problem: 'out_of_order',
    });
  });

  it('refuses two stops at the same place', () => {
    expect(distances([at(0), at(1000)], [at(300), at(301)])).toMatchObject({
      problem: 'out_of_order',
    });
  });
});
