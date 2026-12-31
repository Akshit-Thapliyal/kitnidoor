import { between, Lens, limitCamera, type CameraState } from '../camera.ts';
import { LINE_KINDS, type LineKind, type MapName } from '../city.ts';
import { Ground } from '../ground.ts';
import {
  BYTES_PER_CORNER,
  CHUNKS_ACROSS,
  groundTriangles,
  NUMBERS_PER_SEGMENT,
  type Chunk,
  type LineMesh,
} from '../mesh.ts';
import { projectionAt } from '../projection.ts';
import { sunDirection } from '../sun.ts';
import { listen } from './gestures.ts';
import { bufferOf, Program, textureOf, type Uniform } from './gl.ts';
import { Labels, type Box } from './labels.ts';
import { lightFor, type Colour, type Light } from './light.ts';
import { BUILDINGS, GROUND, LINES, SIDE, SKY } from './shaders.ts';
import type { BasePart, DetailPart, WorkerAnswer, WorkerRequest } from './worker.ts';

export type { CameraState, MapName };

/** Hills are drawn this much higher than they are. Pages must say so. */
export const STEEPNESS = 1.5;

/** Width in metres, the least width in pixels, and which colour. */
const LINE_STYLES: Record<LineKind, [widthM: number, leastPx: number, colour: ColourKey]> = {
  trunk: [20, 2.6, 'trunk'],
  primary: [16, 2.1, 'major'],
  secondary: [13, 1.6, 'major'],
  tertiary: [10, 1.1, 'street'],
  street: [6.5, 1.1, 'street'],
  service: [4, 1.1, 'street'],
  path: [2.2, 1, 'street'],
  river: [22, 1.6, 'water'],
  stream: [5, 1, 'water'],
  rail: [5, 1.5, 'casing'],
};
type ColourKey = 'trunk' | 'major' | 'street' | 'water' | 'casing';

export interface TouchedPlace {
  lng: number;
  lat: number;
  /** Above the sea, without the extra steepness. */
  heightM: number;
  /** The closest named place, and how far it is. */
  near: { name: MapName; distanceM: number } | null;
}

export interface MapOptions {
  baseUrl: string;
  detailUrl: string;
  /** Where the camera starts and where it flies when the map is ready. */
  from: ViewPoint;
  to: ViewPoint;
  time: { dayOfYear: number; hour: number };
  language: 'en' | 'hi';
  /** Jump instead of flying. */
  isCalm: boolean;
  onReady(names: MapName[]): void;
  onDetail(): void;
  onProblem(message: string): void;
  onCamera(camera: CameraState): void;
  onTouch(place: TouchedPlace | null): void;
}
export type ViewPoint = Omit<CameraState, 'x' | 'y'> & { lng: number; lat: number };

/** The camera follows the wish of the reader within about this time. */
const FOLLOW_MS = 95;
const GLIDE_MS = 320;
const DETAIL_REACH_M = 13_000;
const BUILDING_REACH_M = 10_500;

interface Scene {
  ground: Ground;
  center: BasePart['center'];
  names: MapName[];
  labels: Labels;
  drawGround(shared: Record<string, Uniform>): void;
  drawLines: DrawChunks;
  detail: { drawLines: DrawChunks; drawBuildings: DrawChunks; shownAt: number } | null;
}
type DrawChunks = (isSeen: (chunk: Chunk) => boolean) => void;

export class MapView {
  readonly #options: MapOptions;
  readonly #gl: WebGL2RenderingContext;
  readonly #canvas: HTMLCanvasElement;
  readonly #paper: HTMLCanvasElement;
  readonly #area: HTMLElement;
  readonly #programs: Record<'ground' | 'side' | 'sky' | 'lines' | 'buildings', Program>;
  readonly #worker: Worker;
  readonly #cleanUp: (() => void)[] = [];
  #scene: Scene | null = null;
  #light: Light;
  #lens: Lens | null = null;
  #camera: CameraState = { x: 0, y: 0, distanceM: 1, bearingDeg: 0, pitchDeg: 0 };
  /** Where the camera is on its way to. */
  #goal: CameraState = this.#camera;
  /** The height the camera turns around. It follows the ground softly, or bumps would shake it. */
  #baseM = 0;
  #flight: { from: CameraState; to: CameraState; startedAt: number; lastsMs: number } | null = null;
  #glide: { x: number; y: number } | null = null;
  #frame = 0;
  #lastFrameAt = 0;
  #ratio = Math.min(2, devicePixelRatio);
  #slowFrames = 0;
  #isCalm: boolean;

  constructor(area: HTMLElement, options: MapOptions) {
    this.#area = area;
    this.#options = options;
    this.#isCalm = options.isCalm;
    this.#light = this.#lightAt(options.time, 78, 30.3);
    this.#canvas = document.createElement('canvas');
    this.#paper = document.createElement('canvas');
    const gl = this.#canvas.getContext('webgl2', { antialias: true, alpha: false });
    if (!gl) throw new Error('This browser cannot draw in 3D');
    this.#gl = gl;
    this.#programs = {
      ground: new Program(gl, GROUND.vertex, GROUND.fragment),
      side: new Program(gl, SIDE.vertex, SIDE.fragment),
      sky: new Program(gl, SKY.vertex, SKY.fragment),
      lines: new Program(gl, LINES.vertex, LINES.fragment),
      buildings: new Program(gl, BUILDINGS.vertex, BUILDINGS.fragment),
    };
    area.append(this.#canvas, this.#paper);
    this.#canvas.addEventListener('webglcontextlost', () => {
      options.onProblem('The graphics card stopped');
    });

    this.#worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.#worker.addEventListener('message', ({ data }: MessageEvent<WorkerAnswer>) => {
      if (data.part === 'problem') options.onProblem(data.message);
      else if (data.part === 'base') this.#showBase(data);
      else this.#showDetail(data);
    });
    this.#worker.addEventListener('error', () => options.onProblem('The map could not start'));
    const isSmall = matchMedia('(pointer: coarse)').matches;
    this.#worker.postMessage({
      baseUrl: options.baseUrl,
      detailUrl: options.detailUrl,
      // Phones draw a quarter of the triangles. The shading keeps the full detail.
      every: isSmall ? 4 : 2,
      steepness: STEEPNESS,
    } satisfies WorkerRequest);

    const observer = new ResizeObserver(() => this.#wake());
    observer.observe(area);
    this.#cleanUp.push(() => observer.disconnect());
  }

  destroy(): void {
    cancelAnimationFrame(this.#frame);
    this.#worker.terminate();
    for (const cleanUp of this.#cleanUp) cleanUp();
    this.#gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.#canvas.remove();
    this.#paper.remove();
    this.#scene = null;
  }

  // --- What a page can ask for ---

  setTime(time: { dayOfYear: number; hour: number }): void {
    const { lng, lat } = this.#scene?.center ?? { lng: 78, lat: 30.3 };
    this.#light = this.#lightAt(time, lng, lat);
    this.#wake();
  }

  setLanguage(language: 'en' | 'hi'): void {
    if (this.#scene) this.#scene.labels.language = language;
    this.#wake();
  }

  /** Parts of the picture that lie under buttons, in pixels. Names stay out of them. */
  setCovered(boxes: readonly Box[]): void {
    if (this.#scene) this.#scene.labels.covered = boxes;
    this.#wake();
  }

  setCalm(isCalm: boolean): void {
    this.#isCalm = isCalm;
  }

  flyTo(point: Partial<ViewPoint>, lastsMs?: number): void {
    if (!this.#scene) return;
    const { lng, lat, ...rest } = point;
    const goal = { ...this.#camera, ...rest };
    if (lng !== undefined && lat !== undefined) [goal.x, goal.y] = this.#metres(lng, lat);
    const to = limitCamera(goal, this.#scene.ground);
    const from = this.#camera;
    const wayM = Math.hypot(to.x - from.x, to.y - from.y);
    const zooms = Math.abs(Math.log(to.distanceM / from.distanceM));
    this.#glide = null;
    this.#goal = to;
    if (this.#isCalm) this.#camera = to;
    else {
      this.#flight = {
        from,
        to,
        startedAt: performance.now(),
        lastsMs: lastsMs ?? Math.min(3200, 700 + zooms * 500 + Math.sqrt(wayM) * 14),
      };
    }
    this.#wake();
  }

  zoomBy(factor: number): void {
    this.#stopMoving();
    this.#wish({ ...this.#goal, distanceM: this.#goal.distanceM * factor }, true);
  }

  setPin(at: { lng: number; lat: number } | null): void {
    if (!this.#scene) return;
    const [x, y] = at ? this.#metres(at.lng, at.lat) : [0, 0];
    this.#scene.labels.pin = at ? { x, y } : null;
    this.#wake();
  }

  whereIs({ at }: MapName): { lng: number; lat: number } {
    const { lng, lat } = this.#scene?.center ?? { lng: 0, lat: 0 };
    const [placeLng, placeLat] = projectionAt(lng, lat).toLngLat(...at);
    return { lng: placeLng, lat: placeLat };
  }

  describe(lng: number, lat: number): TouchedPlace | null {
    if (!this.#scene) return null;
    const [x, y] = this.#metres(lng, lat);
    let near: TouchedPlace['near'] = null;
    for (const name of this.#scene.names) {
      if (name.name === '' || name.kind === 'river') continue;
      const distanceM = Math.hypot(name.at[0] - x, name.at[1] - y);
      if (!near || distanceM < near.distanceM) near = { name, distanceM };
    }
    return { lng, lat, heightM: this.#scene.ground.heightAt(x, y) / STEEPNESS, near };
  }

  // --- Loading ---

  #showBase(part: BasePart): void {
    const gl = this.#gl;
    if (gl.isContextLost()) return;
    const ground = new Ground(part.heights, part.halfSizeM, 1, 1);
    const picture = Math.sqrt(part.relief.length / 4);
    textureOf(gl, 0, picture, part.relief);
    textureOf(gl, 1, part.cover.size, part.cover.pixels);

    const surface = gl.createVertexArray();
    gl.bindVertexArray(surface);
    bufferOf(gl, gl.ARRAY_BUFFER, ground.heightsM);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 0, 0);
    const triangles = groundTriangles(ground.size);
    bufferOf(gl, gl.ELEMENT_ARRAY_BUFFER, triangles);

    const sides = gl.createVertexArray();
    gl.bindVertexArray(sides);
    const corners = sideCorners(ground);
    bufferOf(gl, gl.ARRAY_BUFFER, corners);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

    const labels = new Labels(this.#paper, part.names, ground);
    labels.language = this.#options.language;
    this.#scene = {
      ground,
      center: part.center,
      names: part.names,
      labels,
      drawGround: (shared) => {
        this.#programs.ground.use({
          ...shared,
          uSize: ground.size,
          uHalfSize: ground.halfSizeM,
          uPicture: picture,
          uSteepness: STEEPNESS,
          uRelief: 0,
          uCover: 1,
        });
        gl.bindVertexArray(surface);
        gl.drawElements(gl.TRIANGLES, triangles.length, gl.UNSIGNED_INT, 0);
        this.#programs.side.use(shared);
        gl.bindVertexArray(sides);
        gl.drawArrays(gl.TRIANGLES, 0, corners.length / 4);
      },
      drawLines: this.#lineDrawer(part.lines),
      detail: null,
    };
    const { from, to } = this.#options;
    const [x, y] = this.#metres(from.lng, from.lat);
    this.#camera = limitCamera({ ...from, x, y }, ground);
    this.#goal = this.#camera;
    this.#baseM = ground.heightAt(this.#camera.x, this.#camera.y);
    this.#cleanUp.push(this.#listen());
    this.flyTo(to, 3600);
    this.#options.onReady(part.names);
  }

  #showDetail({ lines, buildings }: DetailPart): void {
    const gl = this.#gl;
    if (!this.#scene || gl.isContextLost()) return;
    const shape = gl.createVertexArray();
    gl.bindVertexArray(shape);
    bufferOf(gl, gl.ARRAY_BUFFER, buildings.corners);
    for (const at of [0, 1, 2]) gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, BYTES_PER_CORNER, 0);
    gl.vertexAttribPointer(1, 4, gl.BYTE, true, BYTES_PER_CORNER, 16);
    gl.vertexAttribPointer(2, 2, gl.UNSIGNED_SHORT, false, BYTES_PER_CORNER, 20);
    bufferOf(gl, gl.ELEMENT_ARRAY_BUFFER, buildings.triangles);
    this.#scene.detail = {
      drawLines: this.#lineDrawer(lines),
      drawBuildings: (isSeen) => {
        gl.bindVertexArray(shape);
        for (const { first, count } of buildings.chunks.filter(isSeen)) {
          gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
        }
      },
      shownAt: performance.now(),
    };
    this.#options.onDetail();
    this.#wake();
  }

  /** One small rectangle, drawn once for each piece of road with other ends. */
  #lineDrawer({ segments, chunks }: LineMesh): DrawChunks {
    const gl = this.#gl;
    const shape = gl.createVertexArray();
    gl.bindVertexArray(shape);
    const buffer = bufferOf(gl, gl.ARRAY_BUFFER, segments);
    for (const at of [0, 1, 2]) {
      gl.enableVertexAttribArray(at);
      gl.vertexAttribDivisor(at, 1);
    }
    return (isSeen) => {
      gl.bindVertexArray(shape);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (const { first, count } of chunks.filter(isSeen)) {
        const bytes = NUMBERS_PER_SEGMENT * 4;
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, bytes, first * bytes);
        gl.vertexAttribPointer(1, 3, gl.FLOAT, false, bytes, first * bytes + 12);
        gl.vertexAttribPointer(2, 1, gl.FLOAT, false, bytes, first * bytes + 24);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      }
    };
  }

  // --- Moving ---

  #listen(): () => void {
    const planeAt = (px: number, py: number) => this.#lens?.onPlane(px, py, this.#baseM) ?? null;
    return listen(this.#area, {
      start: () => this.#stopMoving(),
      drag: (fromX, fromY, toX, toY) => {
        const [from, to] = [planeAt(fromX, fromY), planeAt(toX, toY)];
        if (!from || !to) return;
        // Near the horizon one pixel is worth kilometres, so a step has a limit.
        const [dx, dy] = [from[0] - to[0], from[1] - to[1]];
        const mostM = this.#goal.distanceM * 0.25;
        const share = Math.min(1, mostM / (Math.hypot(dx, dy) || 1));
        const { x, y } = this.#goal;
        this.#wish({ ...this.#goal, x: x + dx * share, y: y + dy * share }, false);
      },
      release: (velocityX, velocityY) => {
        if (this.#isCalm || Math.hypot(velocityX, velocityY) < 0.15 || !this.#lens) return;
        const { width, height } = this.#lens;
        const from = planeAt(width / 2, height / 2);
        const to = planeAt(width / 2 + velocityX, height / 2 + velocityY);
        if (from && to) this.#glide = { x: from[0] - to[0], y: from[1] - to[1] };
        this.#wake();
      },
      zoom: (factor, px, py, isSmooth) => {
        this.#stopMoving();
        const goal = this.#goal;
        const next = limitCamera({ ...goal, distanceM: goal.distanceM * factor }, this.#ground);
        const real = next.distanceM / goal.distanceM;
        const [x, y] = planeAt(px, py) ?? [goal.x, goal.y];
        const isNear = Math.hypot(x - goal.x, y - goal.y) < goal.distanceM * 2;
        const [ax, ay] = isNear ? [x, y] : [goal.x, goal.y];
        const moved = { x: ax + (goal.x - ax) * real, y: ay + (goal.y - ay) * real };
        this.#wish({ ...goal, ...moved, distanceM: next.distanceM }, isSmooth);
      },
      turn: (bearingDeg, pitchDeg, isSmooth) => {
        this.#stopMoving();
        const goal = this.#goal;
        this.#wish(
          {
            ...goal,
            bearingDeg: goal.bearingDeg + bearingDeg,
            pitchDeg: goal.pitchDeg + pitchDeg,
          },
          isSmooth,
        );
      },
      tap: (px, py) => {
        if (!this.#scene) return;
        // A slow device may not have drawn the last movement yet, so the last picture is no guide.
        const { clientWidth, clientHeight } = this.#area;
        const lens = new Lens(this.#camera, this.#baseM, clientWidth, clientHeight);
        const place = lens.onGround(px, py, this.#ground);
        if (!place) return this.#options.onTouch(null);
        const { lng, lat } = this.#scene.center;
        this.#options.onTouch(
          this.describe(...projectionAt(lng, lat).toLngLat(place[0], place[1])),
        );
      },
      step: (right, up) => {
        this.#stopMoving();
        const turn = (this.#goal.bearingDeg * Math.PI) / 180;
        const stepM = this.#goal.distanceM * 0.16;
        this.#wish(
          {
            ...this.#goal,
            x: this.#goal.x + (right * Math.cos(turn) + up * Math.sin(turn)) * stepM,
            y: this.#goal.y + (up * Math.cos(turn) - right * Math.sin(turn)) * stepM,
          },
          true,
        );
      },
    });
  }

  get #ground(): Ground {
    if (!this.#scene) throw new Error('The map is not ready');
    return this.#scene.ground;
  }

  #metres(lng: number, lat: number) {
    const center = this.#scene?.center ?? { lng, lat };
    return projectionAt(center.lng, center.lat).toMetres(lng, lat);
  }

  #lightAt({ dayOfYear, hour }: MapOptions['time'], lng: number, lat: number): Light {
    return lightFor(sunDirection(dayOfYear, hour, lng, lat));
  }

  #stopMoving(): void {
    if (this.#flight) this.#goal = this.#camera;
    this.#flight = null;
    this.#glide = null;
  }

  #wish(goal: CameraState, isSmooth: boolean): void {
    if (!this.#scene) return;
    this.#goal = limitCamera(goal, this.#scene.ground);
    if (!isSmooth || this.#isCalm) this.#camera = this.#goal;
    this.#wake();
  }

  /** Moves the camera by one moment. Returns true while there is more to come. */
  #move(now: number, passedMs: number): boolean {
    const ground = this.#ground;
    let isMoving = false;
    if (this.#flight) {
      const { from, to, startedAt, lastsMs } = this.#flight;
      const share = Math.min(1, (now - startedAt) / lastsMs);
      const eased = share < 0.5 ? 4 * share ** 3 : 1 - (-2 * share + 2) ** 3 / 2;
      this.#camera = limitCamera(between(from, to, eased), ground);
      if (share === 1) this.#flight = null;
      isMoving = true;
    } else {
      if (this.#glide) {
        const { x, y } = this.#glide;
        const keep = Math.exp(-passedMs / GLIDE_MS);
        const far = (1 - keep) * GLIDE_MS;
        this.#goal = limitCamera(
          { ...this.#goal, x: this.#goal.x + x * far, y: this.#goal.y + y * far },
          ground,
        );
        this.#camera = { ...this.#camera, x: this.#goal.x, y: this.#goal.y };
        this.#glide = { x: x * keep, y: y * keep };
        const isSlow = Math.hypot(x, y) * 1000 < this.#camera.distanceM * 0.01;
        if (isSlow) this.#glide = null;
        isMoving = true;
      }
      const [from, to] = [this.#camera, this.#goal];
      const share = 1 - Math.exp(-passedMs / FOLLOW_MS);
      const turn = ((to.bearingDeg - from.bearingDeg + 540) % 360) - 180;
      const isThere =
        Math.hypot(to.x - from.x, to.y - from.y) < from.distanceM * 0.0004 &&
        Math.abs(to.distanceM / from.distanceM - 1) < 0.0005 &&
        Math.abs(turn) < 0.03 &&
        Math.abs(to.pitchDeg - from.pitchDeg) < 0.03;
      if (isThere) this.#camera = to;
      else {
        // Place and distance must change alike, or the place under the cursor would drift.
        const follow = (a: number, b: number) => a + (b - a) * share;
        this.#camera = {
          x: follow(from.x, to.x),
          y: follow(from.y, to.y),
          distanceM: follow(from.distanceM, to.distanceM),
          bearingDeg: (from.bearingDeg + turn * share + 360) % 360,
          pitchDeg: follow(from.pitchDeg, to.pitchDeg),
        };
        isMoving = true;
      }
    }
    const wantedM = ground.heightAt(this.#camera.x, this.#camera.y);
    const gapM = wantedM - this.#baseM;
    if (this.#isCalm || Math.abs(gapM) < 0.3) this.#baseM = wantedM;
    else {
      this.#baseM += gapM * (1 - Math.exp(-passedMs / 180));
      isMoving = true;
    }
    return isMoving;
  }

  // --- Drawing ---

  /** Pictures are drawn only when something changed, so a resting map uses no power. */
  #wake(): void {
    if (this.#frame || !this.#scene) return;
    this.#frame = requestAnimationFrame((now) => this.#draw(now));
  }

  #draw(now: number): void {
    this.#frame = 0;
    const scene = this.#scene;
    const { clientWidth: width, clientHeight: height } = this.#area;
    if (!scene || width === 0 || height === 0) return;
    const sinceLast = now - this.#lastFrameAt;
    const wasResting = sinceLast > 200;
    const passedMs = wasResting ? 16 : Math.max(1, sinceLast);
    this.#lastFrameAt = now;
    if (!wasResting) this.#keepSmooth(passedMs);

    const isMoving = this.#move(now, passedMs);
    const camera = this.#camera;
    let lens = new Lens(camera, this.#baseM, width, height);
    const tooLowM = scene.ground.heightAt(lens.eye[0], lens.eye[1]) + 25 - lens.eye[2];
    if (tooLowM > 0) lens = new Lens(camera, this.#baseM + tooLowM, width, height);
    this.#lens = lens;

    const gl = this.#gl;
    const [pixelsX, pixelsY] = [Math.round(width * this.#ratio), Math.round(height * this.#ratio)];
    if (this.#canvas.width !== pixelsX || this.#canvas.height !== pixelsY) {
      this.#canvas.width = pixelsX;
      this.#canvas.height = pixelsY;
    }
    gl.viewport(0, 0, pixelsX, pixelsY);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    const light = this.#light;
    const shared: Record<string, Uniform> = {
      uMatrix: lens.matrix,
      uEye: lens.eye,
      uForward: lens.forward,
      uRight: lens.right,
      uUp: lens.up,
      uSpread: [width / 2 / lens.focalPx, height / 2 / lens.focalPx],
      uHazeM: 30_000 + camera.distanceM * 2.6,
      uTowards: light.towards,
      uSunPlace: light.sunPlace,
      uDarkness: light.darkness,
      ...colourUniforms(light),
    };

    gl.depthMask(false);
    this.#programs.sky.use(shared);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
    scene.drawGround(shared);

    const isSeen = this.#viewTest(lens);
    const lines = (draw: DrawChunks, reachM: number) => {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (const isCasing of [true, false]) {
        this.#programs.lines.use({
          ...shared,
          uScreen: [pixelsX, pixelsY],
          uFocal: lens.focalPx * this.#ratio,
          uPixel: this.#ratio,
          uNear: Math.max(4, camera.distanceM * 0.02),
          uCasing: isCasing ? 1.1 : 0,
          uStyles: LINE_KINDS.flatMap((kind) => {
            const [, , colour] = LINE_STYLES[kind];
            const isWater = colour === 'water';
            if (isCasing) return [...light.casing, isWater ? 0 : 0.62];
            return [...light[colour], isWater ? 0.85 : 1];
          }),
          uWidths: LINE_KINDS.flatMap((kind) => LINE_STYLES[kind].slice(0, 2) as number[]),
        });
        draw((chunk) => isSeen(chunk, reachM));
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    };
    const { detail } = scene;
    let grown = 1;
    if (detail) lines(detail.drawLines, DETAIL_REACH_M);
    lines(scene.drawLines, Infinity);
    if (detail) {
      grown = this.#isCalm ? 1 : Math.min(1, (now - detail.shownAt) / 1100);
      this.#programs.buildings.use({ ...shared, uGrown: 1 - (1 - grown) ** 3 });
      detail.drawBuildings((chunk) => isSeen(chunk, BUILDING_REACH_M));
    }

    const isFading = scene.labels.draw(lens, light, Math.min(2, devicePixelRatio), passedMs);
    this.#options.onCamera(camera);
    if (isMoving || isFading || grown < 1) this.#wake();
  }

  /** Is a square of the map in the picture, and close enough? */
  #viewTest(lens: Lens): (chunk: Chunk, reachM: number) => boolean {
    const ground = this.#ground;
    const radiusM = (ground.halfSizeM / CHUNKS_ACROSS) * Math.SQRT2 + 400;
    return ({ x, y }, reachM) => {
      const z = ground.heightAt(x, y);
      const away = [x - lens.eye[0], y - lens.eye[1], z - lens.eye[2]] as const;
      if (Math.hypot(...away) > reachM + radiusM) return false;
      const along = (axis: readonly number[]) =>
        away[0] * (axis[0] ?? 0) + away[1] * (axis[1] ?? 0) + away[2] * (axis[2] ?? 0);
      const depthM = along(lens.forward);
      // Hills make a square taller than a ball around its middle, so upwards there is more room.
      const fits = (offM: number, halfPx: number, spareM: number) => {
        const slope = halfPx / lens.focalPx;
        return Math.abs(offM) - depthM * slope < (radiusM + spareM) * Math.hypot(1, slope);
      };
      return (
        depthM > -radiusM &&
        fits(along(lens.right), lens.width / 2, 0) &&
        fits(along(lens.up), lens.height / 2, 900)
      );
    };
  }

  /** Draws fewer pixels on devices that cannot keep up. */
  #keepSmooth(passedMs: number): void {
    this.#slowFrames = passedMs > 26 ? this.#slowFrames + 1 : Math.max(0, this.#slowFrames - 1);
    if (this.#slowFrames < 24 || this.#ratio <= 1) return;
    this.#ratio = Math.max(1, this.#ratio - 0.35);
    this.#slowFrames = 0;
  }
}

function colourUniforms(light: Light): Record<string, Colour> {
  const names = [
    ...['skyTop', 'skyLow', 'sun', 'ambient', 'valley', 'hill', 'rock', 'forest', 'green'],
    ...['water', 'town', 'wall', 'roof', 'side'],
  ] as ('skyTop' | 'skyLow')[];
  return Object.fromEntries(
    names.map((name) => [`u${name.charAt(0).toUpperCase()}${name.slice(1)}`, light[name]]),
  );
}

/** Walls from the edge of the ground down to one level, with the depth below the surface. */
function sideCorners(ground: Ground): Float32Array {
  const { size, stepM, halfSizeM, heightsM } = ground;
  let lowest = Infinity;
  for (const height of heightsM) lowest = Math.min(lowest, height);
  const bottomM = lowest - 700;
  const last = size - 1;
  const corners: number[] = [];
  const at = (column: number, row: number) =>
    [
      column * stepM - halfSizeM,
      row * stepM - halfSizeM,
      heightsM[row * size + column] ?? 0,
    ] as const;
  const wall = (a: readonly [number, number, number], b: readonly [number, number, number]) => {
    const [topA, topB] = [
      [...a, 0],
      [...b, 0],
    ];
    const [lowA, lowB] = [
      [a[0], a[1], bottomM, a[2] - bottomM],
      [b[0], b[1], bottomM, b[2] - bottomM],
    ];
    corners.push(...topA, ...topB, ...lowA, ...topB, ...lowB, ...lowA);
  };
  for (let step = 0; step < last; step++) {
    wall(at(step, 0), at(step + 1, 0));
    wall(at(step, last), at(step + 1, last));
    wall(at(0, step), at(0, step + 1));
    wall(at(last, step), at(last, step + 1));
  }
  return new Float32Array(corners);
}
