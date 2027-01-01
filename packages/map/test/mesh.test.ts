import { describe, expect, it } from 'vitest';
import { bitsOf, type Area, type Building, type MapLine } from '../src/format.ts';
import {
  areaMesh,
  boxMesh,
  buildingMesh,
  BYTES_PER_BOX,
  BYTES_PER_TREE,
  CHUNK_M,
  lineMesh,
  NUMBERS_PER_AREA_CORNER,
  NUMBERS_PER_CORNER,
  NUMBERS_PER_SEGMENT,
  reliefPicture,
  ROUGH,
  treeMesh,
  trianglesOf,
} from '../src/mesh.ts';
import { signedArea } from '../src/polygon.ts';
import { sunDirection } from '../src/sun.ts';
import { lightFor } from '../src/view/light.ts';
import { overlaps } from '../src/view/labels.ts';

/** 1 m higher for every 10 m to the east. */
const heights = {
  halfSizeM: 1000,
  size: 11,
  metres: Float32Array.from({ length: 121 }, (_, at) => (at % 11) * 20),
};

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
  const { segments, chunks } = lineMesh(lines);
  /** The squares come in any order. This one holds the trunk road and the street. */
  const west = chunks.find(({ x }) => x < 0) ?? { first: -1, count: 0 };
  const east = chunks.find(({ x }) => x > 0);
  const segmentAt = (index: number) => [
    ...segments.slice(index * NUMBERS_PER_SEGMENT, (index + 1) * NUMBERS_PER_SEGMENT),
  ];

  it('are cut so that they follow the ground, and know how far along they are', () => {
    const pieces = Array.from({ length: 15 }, (_, index) => segmentAt(west.first + index));
    const trunk = pieces.filter((segment) => segment[4] === 0);
    expect(trunk).toHaveLength(14);
    for (const [fromX = 0, , toX = 0, , , passedM] of trunk) {
      expect(toX - fromX).toBeCloseTo(600 / 14, 3);
      expect(passedM).toBeCloseTo(fromX + 900, 3);
    }
  });
  it('are sorted into squares, with large roads drawn last', () => {
    expect(chunks).toHaveLength(2);
    expect([west.count, east?.count]).toEqual([15, 2]);
    expect(segmentAt(west.first)[4]).toBe(4);
    expect(segmentAt(west.first + 14)[4]).toBe(0);
  });
});

it('puts every piece of a long river into the square where it lies', () => {
  const points: [number, number][] = [
    [100, 100],
    [30_100, 100],
  ];
  const { segments, chunks } = lineMesh([{ kind: 'river', points }]);
  expect(chunks.length).toBeGreaterThan(3);
  for (const { x, first, count } of chunks) {
    for (let index = first; index < first + count; index++) {
      const fromX = segments[index * NUMBERS_PER_SEGMENT] ?? 0;
      expect(Math.abs(fromX - x)).toBeLessThan(CHUNK_M / 2 + 50);
    }
  }
});

describe('the rough version for far away', () => {
  it('needs few pieces for a winding highway, and hardly moves it', () => {
    const points = Array.from({ length: 401 }, (_, at): [number, number] => [
      at * 10,
      2 * Math.sin(at / 3),
    ]);
    const fine = lineMesh([{ kind: 'trunk', points }]);
    const rough = lineMesh([{ kind: 'trunk', points }], ROUGH);
    const count = ({ segments }: typeof fine) => segments.length / NUMBERS_PER_SEGMENT;
    expect(count(rough)).toBeLessThan(count(fine) / 15);
    expect([...rough.segments.slice(0, 2)]).toEqual([0, 0]);
    expect(rough.segments.at(-NUMBERS_PER_SEGMENT + 2)).toBe(4000);
  });
  it('leaves out roads that are invisible from there', () => {
    const points: [number, number][] = [
      [0, 0],
      [100, 0],
    ];
    const kinds = ['trunk', 'secondary', 'tertiary', 'street', 'stream', 'river', 'rail'] as const;
    const { segments } = lineMesh(
      kinds.map((kind) => ({ kind, points })),
      ROUGH,
    );
    expect(segments).toHaveLength(4 * NUMBERS_PER_SEGMENT);
  });
  it('covers land with fewer triangles', () => {
    const wood: Area = {
      kind: 'park',
      rings: [
        [
          [0, 0],
          [2000, 0],
          [2000, 2000],
          [0, 2000],
        ],
      ],
    };
    const count = (mesh: ReturnType<typeof areaMesh>) => mesh.corners.length;
    expect(count(areaMesh(trianglesOf([wood]), ROUGH))).toBeLessThan(
      count(areaMesh(trianglesOf([wood]))) / 10,
    );
  });
});

describe('land', () => {
  it('is cut into small triangles that cover the same ground', () => {
    const lake: Area = {
      kind: 'water',
      rings: [
        [
          [0, 0],
          [400, 0],
          [400, 300],
          [0, 300],
        ],
        [
          [100, 100],
          [200, 100],
          [200, 200],
        ],
      ],
    };
    const { corners: numbers, chunks } = areaMesh(trianglesOf([lake]));
    expect(chunks.reduce((sum, { count }) => sum + count, 0) * 3).toBe(numbers.length);
    let covered = 0;
    for (let at = 0; at < numbers.length; at += 3 * NUMBERS_PER_AREA_CORNER) {
      const corner = (index: number) => {
        const from = at + index * NUMBERS_PER_AREA_CORNER;
        return [numbers[from] ?? 0, numbers[from + 1] ?? 0] as const;
      };
      const triangle = [corner(0), corner(1), corner(2)];
      covered += Math.abs(signedArea(triangle));
      for (const [index, [x, y]] of triangle.entries()) {
        const [toX, toY] = triangle[(index + 1) % 3]!;
        expect(Math.hypot(toX - x, toY - y)).toBeLessThanOrEqual(100);
      }
    }
    expect(covered).toBeCloseTo(400 * 300 - 5000, 0);
  });
});

describe('buildings', () => {
  const house: Building = {
    heightM: 6,
    ring: [
      [100, 0],
      [100, 10],
      [110, 10],
      [110, 0],
    ],
  };
  it('have four walls and a roof that all face outwards', () => {
    const { corners, roofCorners } = buildingMesh([house], [100, 0]);
    const count = corners.length / NUMBERS_PER_CORNER;
    expect(roofCorners).toBe(2 * 3);
    expect(count).toBe(roofCorners + 4 * 6);
    const cornerAt = (index: number) =>
      [0, 1, 2].map((part) => corners[index * NUMBERS_PER_CORNER + part] ?? 0);
    for (let at = 0; at < count; at += 3) {
      const [a, b, c] = [cornerAt(at), cornerAt(at + 1), cornerAt(at + 2)];
      const [u, v] = [a, a].map((from, side) =>
        from.map((value, part) => ((side === 0 ? b : c)[part] ?? 0) - value),
      );
      const cross = (i: number, j: number) =>
        (u?.[i] ?? 0) * (v?.[j] ?? 0) - (u?.[j] ?? 0) * (v?.[i] ?? 0);
      const facing = [cross(1, 2), cross(2, 0), cross(0, 1)];
      const outwards = [5, 5, 3].map((middle, part) => (a[part] ?? 0) - middle);
      const share = facing.reduce((sum, value, part) => sum + value * (outwards[part] ?? 0), 0);
      expect(share).toBeGreaterThan(0);
      // The written direction agrees with the corners.
      const written = [6, 7].map((part) => corners[at * NUMBERS_PER_CORNER + part] ?? 0);
      const length = Math.hypot(...facing);
      for (const part of [0, 1]) expect(written[part]).toBeCloseTo((facing[part] ?? 0) / length);
    }
  });
  it('draw the sides of the house, and not the cut across its roof', () => {
    const { corners } = buildingMesh([house], [100, 0]);
    const masks = [0, 3].map((corner) => corners[corner * NUMBERS_PER_CORNER + 8] ?? 0);
    const sides = masks.map((mask) => [1, 2, 4].filter((side) => (mask & side) > 0).length);
    expect(sides).toEqual([2, 2]);
  });
  it('fit into twelve bytes as boxes', () => {
    const box = { at: [960, 480] as const, lengthM: 12.5, widthM: 8, angleDeg: 90, heightM: 9.6 };
    const bytes = boxMesh([box], [0, 0], 1920);
    expect(bytes).toHaveLength(BYTES_PER_BOX);
    const view = new DataView(bytes.buffer);
    expect(view.getUint16(0, true) / 65_535).toBeCloseTo(0.5, 4);
    expect(view.getUint16(2, true) / 65_535).toBeCloseTo(0.25, 4);
    expect([view.getUint16(4, true), view.getUint16(6, true)]).toEqual([125, 80]);
    expect((view.getUint8(8) / 255) * 180).toBeCloseTo(90, 0);
    expect(view.getUint8(9) / 2).toBeCloseTo(9.6, 0);
  });
});

it('plants one tree in each marked square, in another order', () => {
  const trees = bitsOf(20, (column) => column < 10);
  const bytes = treeMesh(trees, 2000);
  expect(bytes).toHaveLength(200 * BYTES_PER_TREE);
  const view = new DataView(bytes.buffer);
  const squares = Array.from({ length: 200 }, (_, index) => {
    const place = (byte: number) =>
      Math.floor((view.getUint16(index * BYTES_PER_TREE + byte, true) / 65_535) * 20);
    return place(2) * 20 + place(0);
  });
  expect(new Set(squares).size).toBe(200);
  expect(squares.every((square) => square % 20 < 10)).toBe(true);
  // The first quarter alone is spread over the whole wood.
  expect(new Set(squares.slice(0, 50).map((square) => Math.floor(square / 80))).size).toBe(5);
});

describe('the ground', () => {
  it('knows which way it is tilted', () => {
    const picture = reliefPicture(heights, 1);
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
