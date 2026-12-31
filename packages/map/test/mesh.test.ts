import { describe, expect, it } from 'vitest';
import type { Building, MapLine } from '../src/city.ts';
import { Ground } from '../src/ground.ts';
import {
  buildingMesh,
  BYTES_PER_CORNER,
  groundTriangles,
  lineMesh,
  NUMBERS_PER_SEGMENT,
  reliefPicture,
} from '../src/mesh.ts';
import { sunDirection } from '../src/sun.ts';
import { lightFor } from '../src/view/light.ts';
import { overlaps } from '../src/view/labels.ts';

/** 1 m higher for every 10 m to the east. */
const heights = {
  size: 11,
  metres: Float32Array.from({ length: 121 }, (_, at) => (at % 11) * 20),
};
const ground = new Ground(heights, 1000, 1, 1);

describe('roads', () => {
  const lines: MapLine[] = [
    {
      kind: 'trunk',
      points: [
        [-900, -900],
        [-300, -900],
      ],
    },
    {
      kind: 'street',
      points: [
        [-900, -890],
        [-890, -890],
      ],
    },
    {
      kind: 'river',
      points: [
        [900, 900],
        [950, 900],
      ],
    },
  ];
  const { segments, chunks } = lineMesh(lines, ground);
  const segmentAt = (index: number) => [
    ...segments.slice(index * NUMBERS_PER_SEGMENT, (index + 1) * NUMBERS_PER_SEGMENT),
  ];

  it('are cut so that they follow the ground', () => {
    // 600 m at 200 m for each square of the ground.
    const trunk = Array.from({ length: 5 }, (_, index) => segmentAt(index)).filter(
      (segment) => segment[6] === 0,
    );
    expect(trunk).toHaveLength(3);
    for (const [x = 0, , z] of trunk) expect(z).toBeCloseTo((x + 1000) / 10);
  });
  it('are sorted into squares, with large roads drawn last', () => {
    expect(chunks.map(({ count }) => count)).toEqual([4, 1]);
    expect(segmentAt(0)[6]).toBe(4);
    expect(segmentAt(3)[6]).toBe(0);
  });
});

describe('buildings', () => {
  const house: Building = {
    heightM: 6,
    ring: [
      [0, 0],
      [0, 10],
      [10, 10],
      [10, 0],
    ],
  };
  const { corners, triangles, chunks } = buildingMesh([house], ground);
  const view = new DataView(corners);
  const cornerAt = (index: number) =>
    [0, 4, 8, 12].map((byte) => view.getFloat32(index * BYTES_PER_CORNER + byte, true));

  it('have four walls and a roof', () => {
    expect(corners.byteLength).toBe(20 * BYTES_PER_CORNER);
    expect(triangles).toHaveLength(4 * 6 + 2 * 3);
    expect(chunks).toMatchObject([{ first: 0, count: 30 }]);
  });
  it('stand at the lowest corner and have a level roof', () => {
    for (let corner = 16; corner < 20; corner++) expect(cornerAt(corner)[2]).toBeCloseTo(106);
    expect(cornerAt(0)[3]).toBeCloseTo(100);
  });
  it('have walls that face outwards, whichever way round they were drawn', () => {
    for (let wall = 0; wall < 4; wall++) {
      const [x = 0, y = 0] = cornerAt(wall * 4);
      const [toX = 0, toY = 0] = cornerAt(wall * 4 + 1);
      const at = wall * 4 * BYTES_PER_CORNER + 16;
      const outwards =
        ((x + toX) / 2 - 5) * view.getInt8(at) + ((y + toY) / 2 - 5) * view.getInt8(at + 1);
      expect(outwards).toBeGreaterThan(0);
    }
  });
});

describe('the ground', () => {
  it('uses each square once', () => {
    expect([...groundTriangles(2)]).toEqual([0, 1, 2, 1, 3, 2]);
    expect(groundTriangles(5)).toHaveLength(16 * 6);
  });
  it('knows which way it is tilted', () => {
    const picture = reliefPicture(heights, 1000, 1);
    const middle = (5 * 11 + 5) * 4;
    // It rises to the east, so it faces west.
    expect(picture[middle]).toBeLessThan(120);
    expect(picture[middle + 1]).toBeCloseTo(128, -1);
  });
});

describe('the sun over Dehradun', () => {
  const altitude = (day: number, hour: number) =>
    (Math.asin(sunDirection(day, hour, 78.03, 30.32)[2]) * 180) / Math.PI;

  it('stands as high at noon as the season says', () => {
    // 90 - 30.32 + 23.44 in June, and - 23.44 in December. Solar noon is at about 12:20.
    expect(altitude(172, 12.3)).toBeCloseTo(83.1, 0);
    expect(altitude(355, 12.27)).toBeCloseTo(36.2, 0);
  });
  it('rises in the east and sets in the west at known times', () => {
    // 21 June: 5:15 and 19:22. 21 December: 7:07 and 17:21 (upper edge, with refraction).
    for (const [day, rise, set] of [
      [172, 5.25, 19.37],
      [355, 7.12, 17.35],
    ] as const) {
      expect(Math.abs(altitude(day, rise))).toBeLessThan(2);
      expect(Math.abs(altitude(day, set))).toBeLessThan(2);
      expect(sunDirection(day, rise, 78.03, 30.32)[0]).toBeGreaterThan(0.8);
      expect(sunDirection(day, set, 78.03, 30.32)[0]).toBeLessThan(-0.8);
    }
  });
  it('makes night and day', () => {
    expect(lightFor(sunDirection(172, 0, 78.03, 30.32)).darkness).toBe(1);
    expect(lightFor(sunDirection(172, 12, 78.03, 30.32)).darkness).toBe(0);
  });
});

it('sees when two names need the same space', () => {
  const box = { left: 0, top: 0, right: 10, bottom: 10 };
  expect(overlaps(box, { left: 9, top: 9, right: 20, bottom: 20 })).toBe(true);
  expect(overlaps(box, { left: 10, top: 0, right: 20, bottom: 10 })).toBe(false);
});
