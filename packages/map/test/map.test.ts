import { describe, expect, it } from 'vitest';
import { ByteReader, ByteWriter } from '../src/bytes.ts';
import { bitAt, bitsOf, decodePart, emptyPart, encodePart, type MapPart } from '../src/format.ts';
import { joinHoles, signedArea, simplify, triangulate } from '../src/polygon.ts';
import { projectionAt, type Point } from '../src/projection.ts';

const PART: MapPart = {
  origin: [-1920, 3840],
  heights: [
    {
      halfSizeM: 30_720,
      size: 3,
      metres: Float32Array.from([640, 641.5, 700, 639, 655, 710, 0, -3, 2200.5]),
    },
    { halfSizeM: 122_880, size: 2, metres: Float32Array.from([1, 2, 3, 4]) },
  ],
  glow: { size: 2, pixels: Uint8Array.from([0, 255, 17, 128]) },
  blocks: bitsOf(5, (column, row) => column === row),
  lines: [
    {
      kind: 'trunk',
      isOneWay: true,
      isBridge: false,
      points: [
        [-14_000, 9000.5],
        [-13_990, 9001],
        [120, -3],
      ],
    },
    {
      kind: 'rail',
      isOneWay: false,
      isBridge: true,
      points: [
        [0, 0],
        [1.5, -1.5],
      ],
    },
  ],
  areas: [
    {
      kind: 'water',
      rings: [
        [
          [0, 0],
          [90, 0],
          [90, 90.5],
        ],
        [
          [60, 20],
          [80, 20],
          [80, 40],
        ],
      ],
    },
  ],
  ways: [
    {
      kind: 'primary',
      name: 'Rajpur Road',
      nameHi: 'राजपुर रोड',
      ref: 'NH7',
      points: [
        [0, 0],
        [400, 900.5],
      ],
    },
  ],
  buildings: [
    {
      heightM: 9,
      ring: [
        [10, 10],
        [20, 10],
        [20, 25],
        [10, 25],
      ],
    },
  ],
  boxes: [
    { at: [-1900.125, 3900.5], lengthM: 12.5, widthM: 8, angleDeg: 179, heightM: 6 },
    { at: [-1890, 3899], lengthM: 9, widthM: 9, angleDeg: 0, heightM: 3 },
  ],
  trees: bitsOf(3, (column) => column === 1),
  names: [
    { kind: 'suburb', at: [5, -5], name: 'Rajpur', nameHi: 'राजपुर', angleDeg: 0, fame: 7 },
    { kind: 'road', at: [50, 5], name: 'Haridwar Road', nameHi: '', angleDeg: -42, fame: 0 },
  ],
};

describe('the map file', () => {
  it('gives back exactly what was written', () => {
    expect(decodePart(encodePart(PART))).toEqual(PART);
    expect(decodePart(encodePart(emptyPart()))).toEqual(emptyPart());
  });

  it('refuses other files and files that were cut off', () => {
    expect(() => decodePart(new TextEncoder().encode('<!doctype html>'))).toThrow('not a map');
    const whole = encodePart(PART);
    expect(() => decodePart(whole.slice(0, whole.length - 4))).toThrow('ends too early');
  });

  it('skips a section that it does not know', () => {
    const newer = Uint8Array.from([...encodePart(PART), 99, 2, 1, 1]);
    expect(decodePart(newer)).toEqual(PART);
  });

  it('keeps yes and no for every square', () => {
    const bits = bitsOf(7, (column, row) => (column * row) % 3 === 1);
    for (let at = 0; at < 49; at++) {
      const [column, row] = [at % 7, Math.floor(at / 7)];
      expect(bitAt(bits, column, row)).toBe((column * row) % 3 === 1);
    }
  });

  it('writes numbers of every size', () => {
    const numbers = [0, 1, -1, 63, -64, 64, 127, 128, 16_383, 16_384, -2_000_000, 2_147_483_647];
    const out = new ByteWriter();
    for (const number of numbers) out.signed(number);
    const from = new ByteReader(out.finish());
    expect(numbers.map(() => from.signed())).toEqual(numbers);
    expect(from.isAtEnd).toBe(true);
    expect(() => out.unsigned(-1)).toThrow(RangeError);
  });
});

describe('the projection', () => {
  const { toMetres, toLngLat } = projectionAt(78.03, 30.35);
  it('measures in real metres near the middle', () => {
    const [x, y] = toMetres(78.03, 30.36);
    expect(x).toBeCloseTo(0);
    // One degree of latitude on this sphere is 111.32 km.
    expect(y / 1113.2).toBeCloseTo(1, 3);
  });
  it('goes there and back', () => {
    const [lng, lat] = toLngLat(...toMetres(77.91, 30.46));
    expect(lng).toBeCloseTo(77.91, 9);
    expect(lat).toBeCloseTo(30.46, 9);
  });
});

describe('shapes', () => {
  it('with a hole keep the hole', () => {
    const square = (from: number, to: number): Point[] => [
      [from, from],
      [to, from],
      [to, to],
      [from, to],
    ];
    // Both turn the same way, as they often do in the source.
    const ring = joinHoles([square(0, 100), square(40, 60), square(10, 20)]);
    expect(Math.abs(signedArea(ring))).toBeCloseTo(100 * 100 - 20 * 20 - 10 * 10);
    expect(areaOf(ring, triangulate(ring))).toBeCloseTo(100 * 100 - 20 * 20 - 10 * 10);
  });

  const areaOf = (ring: Point[], triangles: number[]) => {
    let sum = 0;
    for (let at = 0; at < triangles.length; at += 3) {
      const corners = triangles.slice(at, at + 3).flatMap((index) => {
        const point = ring[index];
        return point ? [point] : [];
      });
      sum += Math.abs(signedArea(corners));
    }
    return sum;
  };

  it.each<[string, Point[]]>([
    [
      'a square',
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
    ],
    [
      'a square the other way round',
      [
        [0, 10],
        [10, 10],
        [10, 0],
        [0, 0],
      ],
    ],
    [
      'an L',
      [
        [0, 0],
        [20, 0],
        [20, 5],
        [5, 5],
        [5, 20],
        [0, 20],
      ],
    ],
    [
      'a U',
      [
        [0, 0],
        [30, 0],
        [30, 30],
        [20, 30],
        [20, 10],
        [10, 10],
        [10, 30],
        [0, 30],
      ],
    ],
    [
      'a point in the middle of a side',
      [
        [0, 0],
        [5, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
    ],
  ])('covers %s exactly with triangles', (_name, ring) => {
    const triangles = triangulate(ring);
    expect(triangles).toHaveLength((ring.length - 2) * 3);
    expect(areaOf(ring, triangles)).toBeCloseTo(Math.abs(signedArea(ring)));
  });

  it('ends even if the shape crosses itself', () => {
    expect(
      triangulate([
        [0, 0],
        [10, 10],
        [10, 0],
        [0, 10],
      ]),
    ).toHaveLength(6);
  });

  it('keeps corners and drops points on a straight line', () => {
    const line: Point[] = [
      [0, 0],
      [50, 0.4],
      [100, 0],
      [100, 80],
    ];
    expect(simplify(line, 1)).toEqual([
      [0, 0],
      [100, 0],
      [100, 80],
    ]);
  });
});
