import type { Ground } from './ground.ts';
import { DETAIL_M, WORLD_M } from './tiles.ts';

export type Vector = [x: number, y: number, z: number];

/** Where the camera looks, from how far, and how it is turned. */
export interface CameraState {
  /** The place in the middle of the picture, in metres. */
  x: number;
  y: number;
  distanceM: number;
  /** The direction it looks in, clockwise from north. */
  bearingDeg: number;
  /** 0 looks straight down, 90 would look along the ground. */
  pitchDeg: number;
}

const VIEW_ANGLE = (36 * Math.PI) / 180;
export const LIMITS = { nearestM: 90, furthestM: 130_000, pitchDeg: 84 } as const;
/** The camera never comes closer to the ground than this. */
const CLEARANCE_M = 18;
const SIGHT_M = 200_000;

const add = (a: Vector, b: Vector, factor: number): Vector => [
  a[0] + b[0] * factor,
  a[1] + b[1] * factor,
  a[2] + b[2] * factor,
];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** One moment of the camera: turns places into pixels and pixels into places. */
export class Lens {
  readonly eye: Vector;
  readonly forward: Vector;
  readonly right: Vector;
  readonly up: Vector;
  readonly width: number;
  readonly height: number;
  /** How many pixels a metre takes at a distance of one metre. */
  readonly focalPx: number;
  /**
   * Turns metres into the coordinates of the graphics card, column by column. It expects places
   * measured from the eye: the card counts with 7 digits, too few for centimetres in 100 km.
   */
  readonly matrix: Float32Array;

  constructor(camera: CameraState, groundM: number, width: number, height: number) {
    const bearing = (camera.bearingDeg * Math.PI) / 180;
    const pitch = (camera.pitchDeg * Math.PI) / 180;
    const [sinB, cosB, sinP, cosP] = [
      Math.sin(bearing),
      Math.cos(bearing),
      Math.sin(pitch),
      Math.cos(pitch),
    ];
    this.forward = [sinB * sinP, cosB * sinP, -cosP];
    this.up = [sinB * cosP, cosB * cosP, sinP];
    this.right = [cosB, -sinB, 0];
    this.eye = add([camera.x, camera.y, groundM], this.forward, -camera.distanceM);
    this.width = width;
    this.height = height;
    this.focalPx = height / 2 / Math.tan(VIEW_ANGLE / 2);

    const near = Math.max(2, camera.distanceM * 0.02);
    const far = 260_000;
    const [sx, sy] = [this.focalPx / (width / 2), this.focalPx / (height / 2)];
    const depthScale = (far + near) / (far - near);
    const rows = [
      this.right.map((value) => value * sx),
      this.up.map((value) => value * sy),
      this.forward.map((value) => value * depthScale),
      this.forward,
    ];
    const shifts = [0, 0, (-2 * far * near) / (far - near), 0];
    this.matrix = Float32Array.from({ length: 16 }, (_, at) => {
      const column = Math.floor(at / 4);
      return (column < 3 ? rows[at % 4]?.[column] : shifts[at % 4]) ?? 0;
    });
  }

  /** The pixel of a place, or null if it is behind the camera. */
  project(place: Vector): { x: number; y: number; depthM: number } | null {
    const seen = add(place, this.eye, -1);
    const depthM = dot(seen, this.forward);
    if (depthM < 1) return null;
    return {
      x: this.width / 2 + (dot(seen, this.right) * this.focalPx) / depthM,
      y: this.height / 2 - (dot(seen, this.up) * this.focalPx) / depthM,
      depthM,
    };
  }

  /** Can any part of a box be in the picture? `half` is its size from the middle to each side. */
  sees(middle: Vector, half: Vector): boolean {
    const away = add(middle, this.eye, -1);
    const reach = (axis: Vector) =>
      Math.abs(axis[0]) * half[0] + Math.abs(axis[1]) * half[1] + Math.abs(axis[2]) * half[2];
    if (dot(away, this.forward) < -reach(this.forward)) return false;
    const slopes = [this.width / 2 / this.focalPx, this.height / 2 / this.focalPx];
    return [this.right, this.up].every((side, index) =>
      [1, -1].every((sign) => {
        const out = add(
          side.map((value) => value * sign) as Vector,
          this.forward,
          -(slopes[index] ?? 0),
        );
        return dot(away, out) < reach(out);
      }),
    );
  }

  /** The direction in which a pixel looks, one metre long. */
  rayAt(px: number, py: number): Vector {
    const across = (px - this.width / 2) / this.focalPx;
    const upwards = (this.height / 2 - py) / this.focalPx;
    const ray = add(add(this.forward, this.right, across), this.up, upwards);
    const length = Math.hypot(...ray);
    return [ray[0] / length, ray[1] / length, ray[2] / length];
  }

  /** The place on a level plane under a pixel, or null if the pixel shows sky. */
  onPlane(px: number, py: number, planeM: number): [x: number, y: number] | null {
    const ray = this.rayAt(px, py);
    const distanceM = (planeM - this.eye[2]) / ray[2];
    if (!(distanceM > 0) || distanceM > SIGHT_M) return null;
    const [x, y] = add(this.eye, ray, distanceM);
    return [x, y];
  }

  /** The first place where the sight line of a pixel meets the ground. */
  onGround(px: number, py: number, ground: Ground): Vector | null {
    const ray = this.rayAt(px, py);
    const isBelow = (distanceM: number) => {
      const [x, y, z] = add(this.eye, ray, distanceM);
      return z <= ground.heightAt(x, y);
    };
    let before = 0;
    let after = 10;
    while (!isBelow(after)) {
      before = after;
      // Steps grow with the distance, as the picture shows less detail there.
      after += Math.max(10, after * 0.015);
      if (after > SIGHT_M) return null;
    }
    for (let step = 0; step < 16; step++) {
      const middle = (before + after) / 2;
      if (isBelow(middle)) after = middle;
      else before = middle;
    }
    return add(this.eye, ray, after);
  }
}

/** The lens for a camera that turns around the ground at its target. It never dips into a hill. */
export function lensOf(
  camera: CameraState,
  ground: Ground,
  width: number,
  height: number,
  baseM = ground.heightAt(camera.x, camera.y),
): Lens {
  const lens = new Lens(camera, baseM, width, height);
  const tooLowM = ground.heightAt(lens.eye[0], lens.eye[1]) + CLEARANCE_M - lens.eye[2];
  return tooLowM > 0 ? new Lens(camera, baseM + tooLowM, width, height) : lens;
}

/** So much of the ground a wide screen shows to each side, for each metre of distance. */
const SIDE_SHARE = 0.72;
/**
 * Keeps the target in the part with streets. From high above it stays closer to the middle, so
 * that the edge of the world never comes into view.
 */
export function limitCamera(camera: CameraState): CameraState {
  const distanceM = clamp(camera.distanceM, LIMITS.nearestM, LIMITS.furthestM);
  const reachM = Math.min(DETAIL_M / 2 - 500, WORLD_M * 0.47 - distanceM * SIDE_SHARE);
  return {
    x: clamp(camera.x, -reachM, reachM),
    y: clamp(camera.y, -reachM, reachM),
    distanceM,
    bearingDeg: ((camera.bearingDeg % 360) + 360) % 360,
    pitchDeg: clamp(camera.pitchDeg, 0, LIMITS.pitchDeg),
  };
}

/** A camera part of the way from one view to another. It rises on long ways, as a plane does. */
export function between(from: CameraState, to: CameraState, share: number): CameraState {
  const mix = (a: number, b: number) => a + (b - a) * share;
  const wayM = Math.hypot(to.x - from.x, to.y - from.y);
  const levelM = Math.exp(mix(Math.log(from.distanceM), Math.log(to.distanceM)));
  const riseM = Math.max(0, wayM * 0.9 - Math.max(from.distanceM, to.distanceM));
  const turn = ((to.bearingDeg - from.bearingDeg + 540) % 360) - 180;
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    distanceM: levelM + riseM * Math.sin(Math.PI * share),
    bearingDeg: from.bearingDeg + turn * share,
    pitchDeg: mix(from.pitchDeg, to.pitchDeg),
  };
}
