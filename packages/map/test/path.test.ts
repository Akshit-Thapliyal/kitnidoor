import { describe, expect, it } from 'vitest';
import { awayFromLine, fitCamera, Lens, limitCamera, noteSpot, type Point } from '../src/index.ts';

const straight: Point[] = [
  [0, 0],
  [1000, 0],
];

describe('paths', () => {
  it('measures the distance to a line, also beyond its ends', () => {
    expect(awayFromLine(straight, [500, 30])).toBeCloseTo(30);
    expect(awayFromLine(straight, [1030, 40])).toBeCloseTo(50);
  });
  it('writes the note where the choices are apart', () => {
    const detour: Point[] = [
      [0, 0],
      [600, 0],
      [800, 300],
      [1000, 0],
    ];
    const [x, y] = noteSpot(detour, [straight]);
    expect(y).toBeGreaterThan(150);
    expect(x).toBeGreaterThan(600);
    expect(noteSpot(straight, [])[0]).toBeCloseTo(500, 0);
  });
});

describe('fitCamera', () => {
  const [width, height] = [1200, 800];
  const focalPx = height / 2 / Math.tan((18 * Math.PI) / 180);
  it.each([0, 55])('shows every place beside the panels, tilted by %s degrees', (pitchDeg) => {
    const padding = { left: 440, top: 40, right: 90, bottom: 60 };
    const places: Point[] = [
      [-3000, -2000],
      [4000, 2500],
      [1000, -2500],
    ];
    const lens = new Lens(
      fitCamera(places, { width, height, focalPx }, padding, pitchDeg),
      0,
      width,
      height,
    );
    for (const [x, y] of places) {
      const seen = lens.project([x, y, 0]);
      expect(seen?.x).toBeGreaterThan(padding.left);
      expect(seen?.x).toBeLessThan(width - padding.right);
      expect(seen?.y).toBeGreaterThan(padding.top);
      expect(seen?.y).toBeLessThan(height - padding.bottom);
    }
  });
  it('shows a tilted way below a tall column of words, as on the front page of a phone', () => {
    const phone = { width: 390, height: 1400, focalPx: 2154 };
    const padding = { left: 50, top: 980, right: 50, bottom: 70 };
    const places: Point[] = [
      [0, -6000],
      [3000, 2000],
      [1500, 8500],
    ];
    const lens = new Lens(fitCamera(places, phone, padding, 55), 0, phone.width, phone.height);
    for (const [x, y] of places) {
      const seen = lens.project([x, y, 0]);
      expect(seen?.x).toBeGreaterThan(padding.left - 2);
      expect(seen?.x).toBeLessThan(phone.width - padding.right + 2);
      expect(seen?.y).toBeGreaterThan(padding.top - 2);
      expect(seen?.y).toBeLessThan(phone.height - padding.bottom + 2);
    }
  });
  it('keeps places in the middle of the free part when they do not all fit', () => {
    const phone = { width: 390, height: 844, focalPx: 1299 };
    const padding = { left: 30, top: 106, right: 74, bottom: 522 };
    const camera = limitCamera(
      fitCamera(
        [
          [0, -15_000],
          [0, 15_000],
        ],
        phone,
        padding,
        0,
      ),
    );
    const middle = new Lens(camera, 0, phone.width, phone.height).project([0, 0, 0]);
    expect(middle?.y).toBeCloseTo((padding.top + phone.height - padding.bottom) / 2, 0);
  });
});
