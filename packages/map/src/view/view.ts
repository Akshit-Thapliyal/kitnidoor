import { Lens, lensOf, type CameraState, type Vector } from '../camera.ts';
import type { MapName } from '../format.ts';
import { Motion } from '../motion.ts';
import {
  awayFromLine,
  fitCamera,
  type MapFlow,
  type MapMark,
  type MapPath,
  type Padding,
} from '../path.ts';
import { projectionAt, type Point, type Projection } from '../projection.ts';
import { sunDirection } from '../sun.ts';
import { DETAIL_M } from '../tiles.ts';
import { listen } from './gestures.ts';
import { Labels, type Box } from './labels.ts';
import { lightFor, type Light } from './light.ts';
import { Loader } from './loader.ts';
import { powerOf, Scene, WEAK } from './scene.ts';
import type { BasePart, Part } from './worker.ts';

export type { CameraState, MapName };

/** Hills are drawn this much higher than they are. Pages must say so. */
export const STEEPNESS = 1.5;

export interface TouchedPlace {
  lng: number;
  lat: number;
  /** Above the sea, without the extra steepness. */
  heightM: number;
  /** The closest named place, and how far it is. */
  near: { name: MapName; distanceM: number } | null;
}
export type ViewPoint = Omit<CameraState, 'x' | 'y'> & { lng: number; lat: number };

export interface MapOptions {
  /** The place that all metres are counted from. */
  center: { lng: number; lat: number };
  /** The address of a map file. */
  urlOf: (name: string) => string;
  /** Where the camera starts, and where it flies when the map is ready. */
  from: ViewPoint;
  to: ViewPoint;
  /** Turns slowly around the first view until somebody touches the map. */
  isOrbiting: boolean;
  /** False leaves out the large file that sharpens the ground, where the map is only a picture. */
  hasFineGround: boolean;
  time: { dayOfYear: number; hour: number };
  language: 'en' | 'hi';
  /** No movement that nobody asked for. */
  isCalm: boolean;
  onReady(names: MapName[]): void;
  /** Everything for the present picture is there. */
  onComplete(): void;
  onProblem(message: string): void;
  /** The graphics card was reset, for example after sleep. The page can start a new view. */
  onLost(): void;
  onCamera(camera: CameraState, metresPerPx: number): void;
  /** The first touch of the reader. */
  onTakeOver(): void;
  /** Any touch, with the ground under it. Returning true means that the page has used it. */
  onTap?(at: { lng: number; lat: number } | null, px: number, py: number): boolean;
  onTouch(place: TouchedPlace | null): void;
  /** A path, or the note on it, was touched. */
  onPath(id: string): void;
}

/** Water and light go on when nobody moves the map, but at half speed to spare the battery. */
const RESTING_FRAME_MS = 30;
const REQUEST_EVERY_MS = 140;

interface Stage {
  scene: Scene;
  labels: Labels;
  motion: Motion;
  names: MapName[];
}

export class MapView {
  readonly #options: MapOptions;
  readonly #area: HTMLElement;
  readonly #canvas = document.createElement('canvas');
  readonly #paper = document.createElement('canvas');
  readonly #gl: WebGL2RenderingContext;
  readonly #loader: Loader;
  readonly #projection: Projection;
  readonly #cleanUp: (() => void)[] = [];
  #stage: Stage | null = null;
  #light: Light;
  #frame = 0;
  #lastFrameAt = 0;
  #requestedAt = 0;
  #ratio = Math.min(2, devicePixelRatio);
  #slowFrames = 0;
  #isCalm: boolean;
  #isLively = true;
  #isComplete = false;
  #seconds = 40;
  #photo = 0;
  #wantedPhoto = 0;
  #isInSight = true;
  #quiet = 0;
  #wantedQuiet = 0;
  /** Names are drawn again only when something about them changed. */
  #areNamesStale = true;
  /** The camera for which they were drawn. */
  #namesCamera: CameraState | null = null;
  /** The ground that a finger holds. */
  #held = { planeM: 0, distanceM: 1 };

  constructor(area: HTMLElement, options: MapOptions) {
    this.#area = area;
    this.#options = options;
    this.#isCalm = options.isCalm;
    this.#projection = projectionAt(options.center.lng, options.center.lat);
    this.#light = this.#lightAt(options.time);
    const gl = this.#canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      stencil: true,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('This browser cannot draw in 3D');
    this.#gl = gl;
    area.append(this.#canvas, this.#paper);
    const stop = new AbortController();
    this.#cleanUp.push(() => stop.abort());
    this.#canvas.addEventListener(
      'webglcontextlost',
      (event) => {
        event.preventDefault();
        options.onLost();
      },
      { signal: stop.signal },
    );
    document.addEventListener('visibilitychange', () => this.#wake(), { signal: stop.signal });

    this.#loader = new Loader(
      (key, part) => this.#receive(key, part),
      (key, message) => {
        // A missing picture or street leaves a hole that a coarser one fills. The base is needed.
        if (key === 'base' || key === '') options.onProblem(message);
      },
    );
    this.#loader.want([
      { kind: 'base', key: 'base', url: options.urlOf('base.kdm'), steepness: STEEPNESS },
    ]);
    const observer = new ResizeObserver(() => this.#refresh());
    observer.observe(area);
    this.#cleanUp.push(() => observer.disconnect());
    // Nothing is drawn while the reader has scrolled past the map.
    const sight = new IntersectionObserver(([seen]) => {
      this.#isInSight = seen?.isIntersecting ?? true;
      this.#wake();
    });
    sight.observe(area);
    this.#cleanUp.push(() => sight.disconnect());
  }

  destroy(): void {
    cancelAnimationFrame(this.#frame);
    this.#loader.stop();
    for (const cleanUp of this.#cleanUp) cleanUp();
    // Browsers allow only a few 3D pictures at once, so this one is given back right away.
    this.#gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.#canvas.remove();
    this.#paper.remove();
    this.#stage = null;
  }

  // --- What a page can ask for ---

  setTime(time: { dayOfYear: number; hour: number }): void {
    this.#light = this.#lightAt(time);
    this.#refresh();
  }

  setLanguage(language: 'en' | 'hi'): void {
    if (this.#stage) this.#stage.labels.language = language;
    this.#refresh();
  }

  /** Parts of the picture that lie under buttons, in pixels. Names stay out of them. */
  setCovered(boxes: readonly Box[]): void {
    if (this.#stage) this.#stage.labels.covered = boxes;
    this.#refresh();
  }

  setCalm(isCalm: boolean): void {
    this.#isCalm = isCalm;
    if (this.#stage) this.#stage.motion.isCalm = isCalm;
    this.#wake();
  }

  /** Flowing water, and light that runs along a route. */
  setLively(isLively: boolean): void {
    this.#isLively = isLively;
    this.#wake();
  }

  setSatellite(isSatellite: boolean): void {
    this.#wantedPhoto = isSatellite ? 1 : 0;
    if (this.#isCalm) this.#photo = this.#wantedPhoto;
    this.#wake();
  }

  /** Dims the map, so that lines on it stand out. */
  setQuiet(isQuiet: boolean): void {
    this.#wantedQuiet = isQuiet ? 1 : 0;
    if (this.#isCalm) this.#quiet = this.#wantedQuiet;
    this.#refresh();
  }

  flyTo(point: Partial<ViewPoint>, lastsMs?: number): void {
    if (!this.#stage) return;
    const { motion } = this.#stage;
    const { lng, lat, ...rest } = point;
    const goal = { ...motion.camera, ...rest };
    if (lng !== undefined && lat !== undefined) {
      [goal.x, goal.y] = this.#projection.toMetres(lng, lat);
    }
    motion.fly(goal, performance.now(), lastsMs);
    this.#wake();
  }

  zoomBy(factor: number): void {
    const { motion } = this.#stage ?? {};
    motion?.stop();
    motion?.wish({ ...motion.goal, distanceM: motion.goal.distanceM * factor }, true);
    this.#wake();
  }

  turnBy(bearingDeg: number, pitchDeg: number, isSmooth = true): void {
    const { motion } = this.#stage ?? {};
    if (!motion) return;
    motion.stop();
    const { goal } = motion;
    motion.wish(
      {
        ...goal,
        bearingDeg: goal.bearingDeg + bearingDeg,
        pitchDeg: goal.pitchDeg + pitchDeg,
      },
      isSmooth,
    );
    this.#wake();
  }

  /** The view that the reader chose, to come back to it later. Null while the opening one turns. */
  get viewPoint(): ViewPoint | null {
    if (!this.#stage || this.#stage.motion.isOrbiting) return null;
    const { x, y, ...rest } = this.#stage.motion.camera;
    const [lng, lat] = this.#projection.toLngLat(x, y);
    return { lng, lat, ...rest };
  }

  /** Ways over the map, such as the choices of a route, and marks at their ends and stops. */
  setPaths(paths: readonly MapPath[], marks: readonly MapMark[]): void {
    if (!this.#stage) return;
    const { scene, labels } = this.#stage;
    scene.setPaths(paths, performance.now());
    labels.paths = paths;
    labels.marks = marks;
    this.#refresh();
  }

  /** Usual traffic, or the slow parts of one way. */
  setFlows(flows: readonly MapFlow[]): void {
    this.#stage?.scene.setFlows(flows);
    this.#refresh();
  }

  /** Flies to where all these places can be seen beside the panels of the page. */
  fit(places: readonly Point[], padding: Padding): void {
    if (!this.#stage || places.length === 0) return;
    const { clientWidth: width, clientHeight: height } = this.#area;
    const { motion } = this.#stage;
    const { focalPx } = new Lens(motion.camera, 0, width, height);
    const pitchDeg = Math.min(55, motion.goal.pitchDeg);
    motion.fly(fitCamera(places, { width, height, focalPx }, padding, pitchDeg), performance.now());
    this.#wake();
  }

  /** Heights above the sea along a line, for a profile. */
  heightsAlong(line: readonly Point[]): number[] {
    const ground = this.#stage?.scene.ground;
    return ground ? line.map(([x, y]) => ground.heightAt(x, y) / STEEPNESS) : [];
  }

  setPin(at: { lng: number; lat: number } | null): void {
    if (!this.#stage) return;
    const [x, y] = at ? this.#projection.toMetres(at.lng, at.lat) : [0, 0];
    this.#stage.labels.pin = at ? { x, y } : null;
    this.#refresh();
  }

  /** Marks where the reader is. Returns false if that is outside the part with streets. */
  setSelf(at: { lng: number; lat: number; accuracyM: number }): boolean {
    const [x, y] = this.#projection.toMetres(at.lng, at.lat);
    if (!this.#stage || Math.max(Math.abs(x), Math.abs(y)) > DETAIL_M / 2) return false;
    this.#stage.labels.self = { x, y, accuracyM: at.accuracyM };
    this.#refresh();
    return true;
  }

  whereIs({ at }: MapName): { lng: number; lat: number } {
    const [lng, lat] = this.#projection.toLngLat(...at);
    return { lng, lat };
  }

  /** Where a place stands in the picture now, in pixels. Null if it is behind the reader. */
  screenOf(lng: number, lat: number): { x: number; y: number } | null {
    if (!this.#stage) return null;
    const [x, y] = this.#projection.toMetres(lng, lat);
    const seen = this.#lensNow().project([x, y, this.#stage.scene.ground.heightAt(x, y)]);
    return seen && { x: seen.x, y: seen.y };
  }

  /** The place under a pixel. Null over the sky, and where the map has no streets. */
  placeAt(px: number, py: number): { lng: number; lat: number } | null {
    if (!this.#stage) return null;
    const place = this.#lensNow().onGround(px, py, this.#stage.scene.ground);
    if (!place || Math.max(Math.abs(place[0]), Math.abs(place[1])) > DETAIL_M / 2) return null;
    const [lng, lat] = this.#projection.toLngLat(place[0], place[1]);
    return { lng, lat };
  }

  /** A slow device may not have drawn the last movement yet, so the last picture is no guide. */
  #lensNow(): Lens {
    const { motion, scene } = this.#stage!;
    const { clientWidth, clientHeight } = this.#area;
    return lensOf(motion.camera, scene.ground, clientWidth, clientHeight, motion.baseM);
  }

  describe(lng: number, lat: number): TouchedPlace | null {
    if (!this.#stage) return null;
    const { names, scene } = this.#stage;
    const [x, y] = this.#projection.toMetres(lng, lat);
    let near: TouchedPlace['near'] = null;
    for (const name of names) {
      if (name.name === '' || name.kind === 'river') continue;
      const distanceM = Math.hypot(name.at[0] - x, name.at[1] - y);
      if (!near || distanceM < near.distanceM) near = { name, distanceM };
    }
    return { lng, lat, heightM: scene.ground.heightAt(x, y) / STEEPNESS, near };
  }

  // --- Loading ---

  #receive(key: string, part: Part): void {
    if (this.#gl.isContextLost()) return;
    if (part.kind === 'base') this.#start(part);
    else this.#stage?.scene.add(key, part, performance.now());
    if (part.kind === 'fine') this.#stage?.labels.measureGround();
    this.#requestedAt = 0;
    this.#refresh();
  }

  #start(base: BasePart): void {
    const { from, to, language, isOrbiting } = this.#options;
    const power = powerOf(this.#gl);
    if (power === WEAK) this.#ratio = 0.6;
    const scene = new Scene(this.#gl, base, STEEPNESS, power);
    const labels = new Labels(this.#paper, base.names, base.ways, scene.ground);
    labels.language = language;
    const [x, y] = this.#projection.toMetres(from.lng, from.lat);
    const motion = new Motion({ ...from, x, y }, scene.ground, this.#isCalm);
    // Nobody can go to a place on a sign, so the search must not find it.
    const names = base.names.filter(({ kind }) => kind !== 'sign');
    this.#stage = { scene, labels, motion, names };
    this.#cleanUp.push(this.#listen(this.#stage));
    this.flyTo(to, 3800);
    motion.isOrbiting = isOrbiting;
    this.#options.onReady(names);
  }

  // --- Moving ---

  #listen({ scene, labels, motion }: Stage): () => void {
    const { ground } = scene;
    const lensNow = () => this.#lensNow();
    /**
     * The place under a finger, on a level plane through the ground that it first touched. Close to
     * the horizon the plane runs away to infinity, so there it bends down.
     */
    const heldAt = (lens: Lens, px: number, py: number) => {
      const { planeM, distanceM } = this.#held;
      const ray = lens.rayAt(px, py);
      const dropM = Math.max(lens.eye[2] - planeM, distanceM * 0.14);
      const far = Math.min(distanceM * 3, dropM / Math.max(0.02, -ray[2]));
      return [lens.eye[0] + ray[0] * far, lens.eye[1] + ray[1] * far] as const;
    };
    const hold = (px: number, py: number) => {
      const lens = lensNow();
      const mostM = motion.camera.distanceM * 4;
      const place = lens.onGround(px, py, ground);
      const awayM = place
        ? Math.hypot(place[0] - lens.eye[0], place[1] - lens.eye[1], place[2] - lens.eye[2])
        : Infinity;
      this.#held =
        place && awayM < mostM
          ? { planeM: place[2], distanceM: awayM }
          : { planeM: motion.baseM, distanceM: mostM };
    };
    const takeOver = () => {
      motion.stop();
      this.#options.onTakeOver();
    };
    return listen(this.#area, {
      start: (px, py) => {
        takeOver();
        hold(px, py);
      },
      drag: (fromX, fromY, toX, toY) => {
        const lens = lensNow();
        const [from, to] = [heldAt(lens, fromX, fromY), heldAt(lens, toX, toY)];
        const { goal } = motion;
        motion.wish({ ...goal, x: goal.x + from[0] - to[0], y: goal.y + from[1] - to[1] }, false);
        this.#wake();
      },
      release: (px, py, velocityX, velocityY) => {
        if (Math.hypot(velocityX, velocityY) < 0.12) return;
        const lens = lensNow();
        const [from, to] = [heldAt(lens, px, py), heldAt(lens, px + velocityX, py + velocityY)];
        motion.glide(from[0] - to[0], from[1] - to[1]);
        this.#wake();
      },
      zoom: (factor, px, py, isSmooth) => {
        takeOver();
        hold(px, py);
        const { goal } = motion;
        const before = goal.distanceM;
        motion.wish({ ...goal, distanceM: before * factor }, isSmooth);
        const real = motion.goal.distanceM / before;
        const [x, y] = heldAt(lensNow(), px, py);
        motion.wish(
          { ...motion.goal, x: x + (goal.x - x) * real, y: y + (goal.y - y) * real },
          isSmooth,
        );
        this.#wake();
      },
      turn: (bearingDeg, pitchDeg, isSmooth) => {
        this.#options.onTakeOver();
        this.turnBy(bearingDeg, pitchDeg, isSmooth);
      },
      tap: (px, py) => {
        if (this.#options.onTap?.(this.placeAt(px, py), px, py)) return;
        const isPictureNew = this.#namesCamera === motion.camera;
        const place = lensNow().onGround(px, py, ground);
        const path = (isPictureNew && labels.pathAt(px, py)) || this.#pathNear(place);
        if (path) return this.#options.onPath(path);
        // Names that were drawn for another view stand somewhere else by now.
        const name = isPictureNew ? labels.nameAt(px, py) : null;
        if (name) {
          const { lng, lat } = this.whereIs(name);
          const named = this.describe(lng, lat);
          return this.#options.onTouch(named && { ...named, near: { name, distanceM: 0 } });
        }
        const isOnMap = place && Math.max(Math.abs(place[0]), Math.abs(place[1])) < DETAIL_M / 2;
        if (!isOnMap) return this.#options.onTouch(null);
        this.#options.onTouch(this.describe(...this.#projection.toLngLat(place[0], place[1])));
      },
      step: (right, up) => {
        takeOver();
        const { goal } = motion;
        const turn = (goal.bearingDeg * Math.PI) / 180;
        const stepM = goal.distanceM * 0.16;
        motion.wish(
          {
            ...goal,
            x: goal.x + (right * Math.cos(turn) + up * Math.sin(turn)) * stepM,
            y: goal.y + (up * Math.cos(turn) - right * Math.sin(turn)) * stepM,
          },
          true,
        );
        this.#wake();
      },
    });
  }

  /** The path under a finger, the chosen one last: touching it changes nothing. */
  #pathNear(place: Vector | null): string | null {
    if (!this.#stage || !place) return null;
    const { labels } = this.#stage;
    const lens = this.#lensNow();
    const depthM = lens.project(place)?.depthM ?? 0;
    const reachM = (13 * depthM) / lens.focalPx;
    const near = labels.paths
      .map(({ id, line, isQuiet }) => ({
        id,
        isQuiet,
        awayM: awayFromLine(line, [place[0], place[1]]),
      }))
      .filter(({ awayM }) => awayM < reachM)
      .sort((a, b) => Number(b.isQuiet) - Number(a.isQuiet) || a.awayM - b.awayM);
    return near[0]?.id ?? null;
  }

  #lightAt({ dayOfYear, hour }: MapOptions['time']): Light {
    const { lng, lat } = this.#options.center;
    return lightFor(sunDirection(dayOfYear, hour, lng, lat));
  }

  // --- Drawing ---

  #refresh(): void {
    this.#areNamesStale = true;
    this.#wake();
  }

  #wake(): void {
    if (this.#frame || !this.#stage || document.hidden || !this.#isInSight) return;
    this.#frame = requestAnimationFrame((now) => this.#draw(now));
  }

  #draw(now: number): void {
    this.#frame = 0;
    const { clientWidth: width, clientHeight: height } = this.#area;
    if (!this.#stage || width === 0 || height === 0) return;
    const { scene, labels, motion } = this.#stage;
    const sinceLast = now - this.#lastFrameAt;
    const isLively = this.#isLively && !this.#isCalm;
    const wasResting = sinceLast > 200;
    const passedMs = wasResting ? 16 : Math.max(1, sinceLast);

    const isMoving = motion.step(now, passedMs);
    const isCameraNew = isMoving || this.#namesCamera !== motion.camera;
    const isFading = this.#photo !== this.#wantedPhoto || this.#quiet !== this.#wantedQuiet;
    const isBusy = isCameraNew || this.#areNamesStale || isFading || scene.isGrowing(now);
    if (!isBusy && isLively && sinceLast < RESTING_FRAME_MS) return this.#wake();
    this.#lastFrameAt = now;
    if (isMoving && !wasResting) this.#keepSmooth(passedMs);
    if (isLively) this.#seconds += passedMs / 1000;
    if (isFading) {
      const most = passedMs / 450;
      const towards = (from: number, to: number) =>
        from + Math.sign(to - from) * Math.min(Math.abs(to - from), most);
      this.#photo = towards(this.#photo, this.#wantedPhoto);
      this.#quiet = towards(this.#quiet, this.#wantedQuiet);
    }

    const lens = lensOf(motion.camera, scene.ground, width, height, motion.baseM);
    const gl = this.#gl;
    const [pixelsX, pixelsY] = [Math.round(width * this.#ratio), Math.round(height * this.#ratio)];
    if (this.#canvas.width !== pixelsX || this.#canvas.height !== pixelsY) {
      this.#canvas.width = pixelsX;
      this.#canvas.height = pixelsY;
    }
    gl.viewport(0, 0, pixelsX, pixelsY);
    scene.draw(lens, now, {
      light: this.#light,
      photo: this.#photo,
      seconds: this.#seconds,
      isCalm: !isLively,
      quiet: this.#quiet,
      ratio: this.#ratio,
      steepness: STEEPNESS,
    });
    if (isCameraNew || this.#areNamesStale) {
      const pixelRatio = Math.min(2, devicePixelRatio);
      this.#areNamesStale = labels.draw(lens, this.#light, pixelRatio, passedMs);
      this.#namesCamera = motion.camera;
      this.#options.onCamera(motion.camera, motion.camera.distanceM / lens.focalPx);
    }

    if (now - this.#requestedAt > REQUEST_EVERY_MS) {
      this.#requestedAt = now;
      const wanted = scene.wanted(
        lens,
        now,
        {
          hasPhotos: this.#photo + this.#wantedPhoto > 0,
          hasFineGround: this.#options.hasFineGround,
        },
        this.#options.urlOf,
      );
      this.#loader.want(wanted);
      if (!this.#isComplete && wanted.length === 0 && this.#loader.isResting) {
        this.#isComplete = true;
        this.#options.onComplete();
      }
    }
    const isLoading = !this.#isComplete || !this.#loader.isResting;
    if (isBusy || isLively) this.#wake();
    else if (isLoading) setTimeout(() => this.#wake(), REQUEST_EVERY_MS + 10);
  }

  /** Draws fewer pixels on devices that cannot keep up. */
  #keepSmooth(passedMs: number): void {
    this.#slowFrames = passedMs > 26 ? this.#slowFrames + 1 : Math.max(0, this.#slowFrames - 1);
    if (this.#slowFrames < 24 || this.#ratio <= 0.75) return;
    this.#ratio = Math.max(0.75, this.#ratio - 0.3);
    this.#slowFrames = 0;
  }
}
