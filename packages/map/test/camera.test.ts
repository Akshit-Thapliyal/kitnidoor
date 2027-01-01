import { describe, expect, it } from 'vitest';
import { between, Lens, lensOf, limitCamera, type CameraState } from '../src/camera.ts';
import { Ground, heightIn } from '../src/ground.ts';
import { Motion } from '../src/motion.ts';

const gridOf = (halfSizeM: number, size: number, heightAt: (x: number, y: number) => number) => ({
  halfSizeM,
  size,
  metres: Float32Array.from({ length: size * size }, (_, at) => {
    const place = (index: number) => (index / (size - 1)) * 2 * halfSizeM - halfSizeM;
    return heightAt(place(at % size), place(Math.floor(at / size)));
  }),
});
const groundOf = (heightAt: (x: number, y: number) => number) =>
  new Ground(gridOf(122_880, 65, heightAt), gridOf(61_440, 65, heightAt), 1);
const flat = groundOf(() => 100);
/** Rises to the north, 30 m on every 100 m. */
const slope = groundOf((_, y) => 10_000 + y * 0.3);
const camera: CameraState = { x: 500, y: -300, distanceM: 2000, bearingDeg: 30, pitchDeg: 50 };

describe('the ground', () => {
  it('blends the four heights around a place, and makes them steeper', () => {
    const grid = { halfSizeM: 50, size: 2, metres: Float32Array.from([0, 100, 200, 500]) };
    const ground = new Ground(grid, { ...grid, halfSizeM: 61_440 }, 2);
    expect(ground.heightAt(0, 0)).toBe(400);
    expect(heightIn(grid, -50, -50)).toBe(0);
    expect(heightIn(grid, 25, 50)).toBe(425);
    expect(heightIn(grid, 999, 999)).toBe(500);
  });
  it('turns from fine to coarse without a step', () => {
    const ground = new Ground(
      gridOf(122_880, 3, () => 0),
      gridOf(61_440, 3, () => 100),
      1,
    );
    let last = ground.heightAt(57_500, 0);
    expect(last).toBe(100);
    for (let x = 57_500; x < 62_000; x += 10) {
      const next = ground.heightAt(x, 0);
      expect(Math.abs(next - last)).toBeLessThan(1);
      last = next;
    }
    expect(last).toBe(0);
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
      // The card gets places as seen from the eye.
      [...place.map((value, at) => value - (lens.eye[at] ?? 0)), 1].reduce(
        (sum, v, column) => sum + v * (lens.matrix[column * 4 + row] ?? 0),
        0,
      ),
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

describe('what the lens sees', () => {
  const lens = lensOf({ ...camera, bearingDeg: 0, pitchDeg: 60 }, flat, 800, 600);
  it('is what lies in the picture, or reaches into it', () => {
    expect(lens.sees([500, -300, 100], [1, 1, 1])).toBe(true);
    expect(lens.sees([500, 2600, 100], [1, 1, 1])).toBe(true);
    expect(lens.sees([500, 2750, 100], [1, 1, 1])).toBe(false);
    expect(lens.sees([500, -9000, 100], [1, 1, 1])).toBe(false);
    expect(lens.sees([9000, -300, 100], [1, 1, 1])).toBe(false);
    expect(lens.sees([9000, -300, 100], [8500, 1, 1])).toBe(true);
  });
});

describe('the limits', () => {
  it('keeps the camera on the map', () => {
    const limited = limitCamera({ ...camera, x: 1e6, distanceM: 1, bearingDeg: -90 });
    expect(limited).toMatchObject({ x: 60_940, distanceM: 90, bearingDeg: 270 });
  });
  it('never shows the edge of the world, however high it is and wherever it goes', () => {
    for (const distanceM of [20_000, 90_000, 130_000]) {
      const { x } = limitCamera({ ...camera, x: 1e6, distanceM });
      // Half of the ground that a wide screen shows, from straight above.
      const halfM = Math.tan((18 * Math.PI) / 180) * distanceM * 2.1;
      expect(x + halfM).toBeLessThan(122_880);
    }
  });
  it('rises instead of flying into a hill, and keeps the direction', () => {
    const intoHill = { x: 0, y: 0, distanceM: 6000, bearingDeg: 180, pitchDeg: 84 };
    const { eye, forward } = lensOf(intoHill, slope, 100, 100);
    expect(eye[2]).toBeGreaterThanOrEqual(slope.heightAt(eye[0], eye[1]) + 17.9);
    expect(forward[2]).toBeCloseTo(-Math.cos((84 * Math.PI) / 180));
  });
});

describe('motion', () => {
  const run = (motion: Motion, ms: number) => {
    let isMoving = true;
    for (let now = 0; now < ms; now += 16) isMoving = motion.step(now, 16);
    return isMoving;
  };

  it('reaches a wish softly and then rests', () => {
    const motion = new Motion(camera, flat, false);
    motion.wish({ ...camera, x: 900 }, true);
    motion.step(0, 16);
    expect(motion.camera.x).toBeGreaterThan(500);
    expect(motion.camera.x).toBeLessThan(700);
    expect(run(motion, 2000)).toBe(false);
    expect(motion.camera.x).toBe(900);
  });
  it('follows a finger at once', () => {
    const motion = new Motion(camera, flat, false);
    motion.wish({ ...camera, x: 900 }, false);
    expect(motion.camera.x).toBe(900);
  });
  it('glides on after a swing, and stops when touched', () => {
    const motion = new Motion(camera, flat, false);
    motion.glide(2, 0);
    motion.step(0, 16);
    const { x } = motion.camera;
    expect(x).toBeGreaterThan(520);
    motion.stop();
    expect(run(motion, 100)).toBe(false);
    expect(motion.camera.x).toBe(x);
    motion.glide(2, 0);
    expect(run(motion, 6000)).toBe(false);
  });
  it('orbits only until somebody takes over', () => {
    const motion = new Motion(camera, flat, false);
    motion.isOrbiting = true;
    expect(run(motion, 1600)).toBe(true);
    expect(motion.camera.bearingDeg).toBeGreaterThan(31);
    motion.stop();
    expect(run(motion, 1600)).toBe(false);
  });
  it('jumps when the reader wants no motion', () => {
    const motion = new Motion(camera, flat, true);
    motion.isOrbiting = true;
    motion.fly({ ...camera, x: 9000 }, 0);
    motion.glide(5, 5);
    expect(motion.camera.x).toBe(9000);
    expect(motion.step(16, 16)).toBe(false);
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
