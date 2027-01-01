import { between, limitCamera, type CameraState } from './camera.ts';
import type { Ground } from './ground.ts';

/** The camera follows the wish of the reader within about this time. */
const FOLLOW_MS = 95;
const GLIDE_MS = 420;
const ORBIT_DEG_PER_S = 1.6;

const turnBetween = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

interface Flight {
  from: CameraState;
  to: CameraState;
  startedAt: number;
  lastsMs: number;
}

/** Moves the camera: flights, gliding after a swing, and a soft follow of every wish. */
export class Motion {
  camera: CameraState;
  /** Where the camera is on its way to. */
  goal: CameraState;
  /** The height the camera turns around. It follows the ground softly, or bumps would shake it. */
  baseM: number;
  isCalm: boolean;
  /** Turns slowly around the city until the reader takes over. */
  isOrbiting = false;
  #flight: Flight | null = null;
  #glide: { x: number; y: number } | null = null;
  readonly #ground: Ground;

  constructor(camera: CameraState, ground: Ground, isCalm: boolean) {
    this.camera = limitCamera(camera);
    this.goal = this.camera;
    this.#ground = ground;
    this.baseM = ground.heightAt(this.camera.x, this.camera.y);
    this.isCalm = isCalm;
  }

  stop(): void {
    if (this.#flight) this.goal = this.camera;
    this.#flight = null;
    this.#glide = null;
    this.isOrbiting = false;
  }

  wish(goal: CameraState, isSmooth: boolean): void {
    this.goal = limitCamera(goal);
    if (!isSmooth || this.isCalm) this.camera = this.goal;
  }

  fly(goal: CameraState, now: number, lastsMs?: number): void {
    this.stop();
    const to = limitCamera(goal);
    const from = this.camera;
    const wayM = Math.hypot(to.x - from.x, to.y - from.y);
    const zooms = Math.abs(Math.log(to.distanceM / from.distanceM));
    this.goal = to;
    if (this.isCalm) {
      this.camera = to;
      return;
    }
    const usualMs = Math.min(3400, 700 + zooms * 500 + Math.sqrt(wayM) * 14);
    this.#flight = { from, to, startedAt: now, lastsMs: lastsMs ?? usualMs };
  }

  /** Goes on with this speed in metres per millisecond, and slows down. */
  glide(x: number, y: number): void {
    if (!this.isCalm) this.#glide = { x, y };
  }

  /** Moves by one moment. Returns true while there is more to come. */
  step(now: number, passedMs: number): boolean {
    const isMoving = this.#flight
      ? this.#fly(now, this.#flight)
      : [this.#slide(passedMs), this.#follow(passedMs)].some(Boolean);
    return this.#settle(passedMs) || isMoving;
  }

  #fly(now: number, flight: Flight): boolean {
    const { from, to, startedAt, lastsMs } = flight;
    const share = Math.min(1, Math.max(0, now - startedAt) / lastsMs);
    const eased = share < 0.5 ? 4 * share ** 3 : 1 - (-2 * share + 2) ** 3 / 2;
    this.camera = limitCamera(between(from, to, eased));
    if (share === 1) this.#flight = null;
    return true;
  }

  #slide(passedMs: number): boolean {
    if (this.isOrbiting && !this.isCalm) {
      const bearingDeg = this.goal.bearingDeg + (ORBIT_DEG_PER_S * passedMs) / 1000;
      this.goal = limitCamera({ ...this.goal, bearingDeg });
    }
    if (!this.#glide) return this.isOrbiting && !this.isCalm;
    const { x, y } = this.#glide;
    const keep = Math.exp(-passedMs / GLIDE_MS);
    const far = (1 - keep) * GLIDE_MS;
    this.goal = limitCamera({ ...this.goal, x: this.goal.x + x * far, y: this.goal.y + y * far });
    this.camera = { ...this.camera, x: this.goal.x, y: this.goal.y };
    const isSlow = Math.hypot(x, y) * 1000 < this.camera.distanceM * 0.008;
    this.#glide = isSlow ? null : { x: x * keep, y: y * keep };
    return true;
  }

  #follow(passedMs: number): boolean {
    const [from, to] = [this.camera, this.goal];
    const share = 1 - Math.exp(-passedMs / FOLLOW_MS);
    const turn = turnBetween(from.bearingDeg, to.bearingDeg);
    const isThere =
      Math.hypot(to.x - from.x, to.y - from.y) < from.distanceM * 0.0004 &&
      Math.abs(to.distanceM / from.distanceM - 1) < 0.0005 &&
      Math.abs(turn) < 0.03 &&
      Math.abs(to.pitchDeg - from.pitchDeg) < 0.03;
    if (isThere) {
      this.camera = to;
      return false;
    }
    // Place and distance must change alike, or the place under the cursor would drift.
    const follow = (a: number, b: number) => a + (b - a) * share;
    this.camera = {
      x: follow(from.x, to.x),
      y: follow(from.y, to.y),
      distanceM: follow(from.distanceM, to.distanceM),
      bearingDeg: (from.bearingDeg + turn * share + 360) % 360,
      pitchDeg: follow(from.pitchDeg, to.pitchDeg),
    };
    return true;
  }

  #settle(passedMs: number): boolean {
    const wantedM = this.#ground.heightAt(this.camera.x, this.camera.y);
    const gapM = wantedM - this.baseM;
    if (this.isCalm || Math.abs(gapM) < 0.3) {
      this.baseM = wantedM;
      return false;
    }
    this.baseM += gapM * (1 - Math.exp(-passedMs / 180));
    return true;
  }
}
