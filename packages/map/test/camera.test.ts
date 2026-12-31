import { describe, expect, it } from 'vitest';
import { between, Lens, lensOf, limitCamera, type CameraState } from '../src/camera.ts';
import { Ground } from '../src/ground.ts';

const flat = new Ground({ size: 3, metres: new Float32Array(9).fill(100) }, 10_000, 1, 1);
/** 0 m in the south, 6000 m in the north. */
const slope = new Ground(
  { size: 5, metres: Float32Array.from({ length: 25 }, (_, at) => Math.floor(at / 5) * 1500) },
  10_000,
  1,
  1,
);
const camera: CameraState = { x: 500, y: -300, distanceM: 2000, bearingDeg: 30, pitchDeg: 50 };

describe('the ground', () => {
  it('is exact at grid points and flat on each triangle', () => {
    const heights = { size: 2, metres: Float32Array.from([0, 100, 200, 500]) };
    const ground = new Ground(heights, 50, 1, 2);
    expect(ground.heightAt(-50, -50)).toBe(0);
    expect(ground.heightAt(50, 50)).toBe(1000);
    expect(ground.heightAt(0, 0)).toBe(300);
    expect(ground.heightAt(25, 25)).toBe(650);
    expect(ground.heightAt(999, 999)).toBe(1000);
  });
  it('can use fewer points', () => {
    const coarse = new Ground(
      { size: 5, metres: Float32Array.from({ length: 25 }, (_, at) => at) },
      100,
      2,
      1,
    );
    expect([...coarse.heightsM]).toEqual([0, 2, 4, 10, 12, 14, 20, 22, 24]);
  });
});

describe('the lens', () => {
  it('shows the target in the middle, at the right distance', () => {
    const seen = lensOf(camera, flat, 800, 600).project([500, -300, 100]);
    expect(seen?.x).toBeCloseTo(400);
    expect(seen?.y).toBeCloseTo(300);
    expect(seen?.depthM).toBeCloseTo(2000);
  });

  it('shows north at the top and east on the right when it looks down', () => {
    const lens = new Lens({ ...camera, bearingDeg: 0, pitchDeg: 0 }, 100, 800, 600);
    const north = lens.project([500, 0, 100]);
    const east = lens.project([800, -300, 100]);
    expect(north?.x).toBeCloseTo(400);
    expect(north?.y).toBeLessThan(300);
    expect(east?.x).toBeGreaterThan(400);
    expect(east?.y).toBeCloseTo(300);
  });

  it('gives the graphics card the same pixel as the page', () => {
    const lens = lensOf(camera, flat, 800, 600);
    const place = [900, 250, 160] as const;
    const clip = [0, 1, 2, 3].map((row) =>
      [...place, 1].reduce((sum, v, column) => sum + v * (lens.matrix[column * 4 + row] ?? 0), 0),
    );
    const w = clip[3] ?? 1;
    const seen = lens.project([...place]);
    expect((((clip[0] ?? 0) / w + 1) / 2) * 800).toBeCloseTo(seen?.x ?? 0, 2);
    expect(((1 - (clip[1] ?? 0) / w) / 2) * 600).toBeCloseTo(seen?.y ?? 0, 2);
  });

  it('finds the place under a pixel again, on flat ground and on a slope', () => {
    for (const ground of [flat, slope]) {
      const lens = lensOf(camera, ground, 800, 600);
      const place = lens.onGround(620, 410, ground);
      if (!place) throw new Error('Nothing there');
      expect(ground.heightAt(place[0], place[1])).toBeCloseTo(place[2], 0);
      const seen = lens.project(place);
      expect(seen?.x).toBeCloseTo(620, 0);
      expect(seen?.y).toBeCloseTo(410, 0);
    }
  });

  it('finds nothing in the sky or behind the camera', () => {
    const lens = lensOf({ ...camera, pitchDeg: 78 }, flat, 800, 600);
    expect(lens.onGround(400, 0, flat)).toBeNull();
    expect(lens.onPlane(400, 0, 100)).toBeNull();
    expect(lens.project([500 - 9000, -300 - 9000, 100])).toBeNull();
  });
});

describe('the limits', () => {
  it('keeps the camera on the map', () => {
    const limited = limitCamera({ ...camera, x: 1e6, distanceM: 1, bearingDeg: -90 }, flat);
    expect(limited).toMatchObject({ x: 8500, distanceM: 180, bearingDeg: 270 });
  });
  it('looks down more steeply instead of flying into a hill', () => {
    const intoHill = { x: 0, y: 0, distanceM: 6000, bearingDeg: 180, pitchDeg: 78 };
    const limited = limitCamera(intoHill, slope);
    const { eye } = lensOf(limited, slope, 100, 100);
    expect(limited.pitchDeg).toBeLessThan(78);
    expect(eye[2]).toBeGreaterThanOrEqual(slope.heightAt(eye[0], eye[1]) + 40);
  });
});

describe('a flight', () => {
  const to = { x: 8000, y: 0, distanceM: 1000, bearingDeg: 350, pitchDeg: 0 };
  it('starts and ends exactly at the two views', () => {
    const start = between(camera, to, 0);
    expect(start).toMatchObject({ ...camera, distanceM: expect.closeTo(2000) as number });
    const end = between(camera, to, 1);
    expect(end).toMatchObject({ x: 8000, y: 0, pitchDeg: 0 });
    expect(end.distanceM).toBeCloseTo(1000);
  });
  it('rises on the way and turns the short way round', () => {
    const half = between(camera, to, 0.5);
    expect(half.distanceM).toBeGreaterThan(2000);
    expect(half.bearingDeg).toBeCloseTo(10);
  });
});
