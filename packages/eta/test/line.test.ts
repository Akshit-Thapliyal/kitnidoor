import { describe, expect, it } from 'vitest';
import { at } from './at.ts';
import {
  headingAtDeg,
  measureLine,
  offsetFromLineM,
  placesOnLine,
  positionAt,
} from '../src/line.ts';

describe('measureLine', () => {
  it('agrees with PostGIS', () => {
    // ST_Distance on the globe gives 1956.233 m between these two points.
    const line = measureLine([
      [77.2, 28.6],
      [77.22, 28.6],
    ]);
    expect(line.lengthM).toBeCloseTo(1956.233, 1);
  });

  it('adds up the pieces', () => {
    const line = measureLine([at(0), at(300), at(300, 400)]);
    expect(line.distancesM[1]).toBeCloseTo(300, 0);
    expect(line.lengthM).toBeCloseTo(700, 0);
  });
});

describe('placesOnLine', () => {
  const straight = measureLine([at(0), at(500), at(1000)]);

  it('gives the distance along and away', () => {
    const [place, ...others] = placesOnLine(straight, at(250, 30), 75);
    expect(others).toEqual([]);
    expect(place?.distanceM).toBeCloseTo(250, 0);
    expect(place?.offsetM).toBeCloseTo(30, 0);
  });

  it('counts a corner once', () => {
    expect(placesOnLine(straight, at(500, 10), 5000)).toHaveLength(1);
  });

  it('gives both passes on a road used in each direction', () => {
    const outAndBack = measureLine([at(0), at(1000), at(0)]);
    const distances = placesOnLine(outAndBack, at(400, 5), 75).map((p) => Math.round(p.distanceM));
    expect(distances).toEqual([400, 1600]);
  });

  it('survives a repeated point', () => {
    const line = measureLine([at(0), at(0), at(100)]);
    expect(placesOnLine(line, at(50), 75)[0]?.distanceM).toBeCloseTo(50, 0);
  });

  it('measures past the ends to the end point', () => {
    expect(offsetFromLineM(straight, at(1300, 400))).toBeCloseTo(500, 0);
  });
});

describe('positionAt and headingAtDeg', () => {
  const corner = measureLine([at(0), at(100), at(100, 200)]);

  it('walks around a corner and stops at the ends', () => {
    expect(positionAt(corner, 50)?.[0]).toBeCloseTo(at(50)[0], 6);
    expect(positionAt(corner, 200)?.[1]).toBeCloseTo(at(100, 100)[1], 6);
    expect(positionAt(corner, -5)).toEqual(at(0));
    expect(positionAt(corner, 9999)).toEqual(at(100, 200));
    expect(positionAt(measureLine([]), 5)).toBeNull();
  });

  it('faces along the road, also after the last point', () => {
    expect(headingAtDeg(corner, 50)).toBeCloseTo(90, 1);
    expect(headingAtDeg(corner, 150)).toBeCloseTo(0, 1);
    expect(headingAtDeg(corner, 9999)).toBeCloseTo(0, 1);
    expect(headingAtDeg(measureLine([at(0), at(0, -50)]), 10)).toBeCloseTo(180, 1);
    expect(headingAtDeg(measureLine([at(0)]), 0)).toBeNull();
  });
});
