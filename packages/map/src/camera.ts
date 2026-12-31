import type { Ground } from './ground.ts';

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
export const LIMITS = { nearestM: 180, furthestM: 42_000, pitchDeg: 78 } as const;
/** The camera never comes closer to a hillside than this. */
const CLEARANCE_M = 40;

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
  /** Turns metres into the coordinates of the graphics card, column by column. */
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

    const near = Math.max(4, camera.distanceM * 0.02);
    const far = 90_000;
    const [sx, sy] = [this.focalPx / (width / 2), this.focalPx / (height / 2)];
    const depthScale = (far + near) / (far - near);
    const rows = [
      this.right.map((value) => value * sx),
      this.up.map((value) => value * sy),
      this.forward.map((value) => value * depthScale),
      this.forward,
    ];
    const shifts = [
      -dot(this.right, this.eye) * sx,
      -dot(this.up, this.eye) * sy,
      -dot(this.forward, this.eye) * depthScale - (2 * far * near) / (far - near),
      -dot(this.forward, this.eye),
    ];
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
    if (!(distanceM > 0) || distanceM > 80_000) return null;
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
    let after = 20;
    while (!isBelow(after)) {
      before = after;
      // Steps grow with the distance, as the picture shows less detail there.
      after += Math.max(20, after * 0.02);
      if (after > 80_000) return null;
    }
    for (let step = 0; step < 16; step++) {
      const middle = (before + after) / 2;
      if (isBelow(middle)) after = middle;
      else before = middle;
    }
    const place = add(this.eye, ray, after);
    const isOnMap = Math.max(Math.abs(place[0]), Math.abs(place[1])) <= ground.halfSizeM;
    return isOnMap ? place : null;
  }
}

export const lensOf = (camera: CameraState, ground: Ground, width: number, height: number) =>
  new Lens(camera, ground.heightAt(camera.x, camera.y), width, height);

/** Keeps the camera on the map and out of the hills. */
export function limitCamera(camera: CameraState, ground: Ground): CameraState {
  const reachM = ground.halfSizeM - 1500;
  const limited = {
    x: clamp(camera.x, -reachM, reachM),
    y: clamp(camera.y, -reachM, reachM),
    distanceM: clamp(camera.distanceM, LIMITS.nearestM, LIMITS.furthestM),
    bearingDeg: ((camera.bearingDeg % 360) + 360) % 360,
    pitchDeg: clamp(camera.pitchDeg, 0, LIMITS.pitchDeg),
  };
  while (limited.pitchDeg > 0) {
    const [x, y, z] = lensOf(limited, ground, 100, 100).eye;
    if (z >= ground.heightAt(x, y) + CLEARANCE_M) break;
    limited.pitchDeg = Math.max(0, limited.pitchDeg - 1);
  }
  return limited;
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
