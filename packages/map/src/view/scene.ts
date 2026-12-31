import type { Lens, Vector } from '../camera.ts';
import { bitAt, LINE_KINDS, type LineKind } from '../format.ts';
import { Ground } from '../ground.ts';
import {
  BYTES_PER_BOX,
  BYTES_PER_TREE,
  CHUNKS_ACROSS,
  NUMBERS_PER_CORNER,
  NUMBERS_PER_SEGMENT,
  type Chunk,
  type LineMesh,
} from '../mesh.ts';
import type { MapFlow, MapPath } from '../path.ts';
import type { Point } from '../projection.ts';
import {
  BLOCKS_M,
  cornerOf,
  cutDistanceM,
  DETAIL_M,
  groundTiles,
  keyOf,
  parentOf,
  STREETS_M,
  tileSizeM,
  type Tile,
} from '../tiles.ts';
import { NUMBERS_PER_CAR, Traffic } from '../traffic.ts';
import { bufferOf, heightsOf, pictureOf, Program, type Uniform } from './gl.ts';
import type { Light } from './light.ts';
import { Pictures, pictureTileOf } from './pictures.ts';
import {
  BOX_TRIANGLES,
  BOXES,
  BUILDINGS,
  CARS,
  GROUND,
  LINES,
  PATHS,
  SHADOW_FRAGMENT,
  SKY,
  TREE_TRIANGLES,
  TREES,
  VEIL,
} from './shaders.ts';
import type { BasePart, BlockPart, FinePart, Part, Request } from './worker.ts';

/** Which place of the graphics card holds which picture. */
const UNITS = { farHeights: 0, nearHeights: 1, farRelief: 2, nearRelief: 3, glow: 4, pictures: 5 };
const QUADS = 32;
const NUMBERS_PER_TILE = 8;
const MOST_TILES = 600;
const CAR_TRIANGLES = BOX_TRIANGLES;

type ColourKey = 'trunk' | 'major' | 'street' | 'water' | 'casing';
/** Width in metres, the least width in pixels, and which colour. */
const LINE_STYLES: Record<LineKind, [widthM: number, leastPx: number, colour: ColourKey]> = {
  trunk: [18, 2.6, 'trunk'],
  primary: [14, 2.2, 'major'],
  secondary: [11.5, 1.8, 'major'],
  tertiary: [8.5, 1.5, 'street'],
  street: [5.6, 1.1, 'street'],
  service: [3.6, 1, 'street'],
  path: [1.8, 1, 'street'],
  river: [16, 1.6, 'water'],
  stream: [4, 1, 'water'],
  rail: [4, 1.5, 'casing'],
};

/** How much a device can draw. */
export interface Power {
  pictureLayers: number;
  housesM: number;
  treesM: number;
  streetsM: number;
  cars: number;
}
export const STRONG: Power = {
  pictureLayers: 110,
  housesM: 6500,
  treesM: 2600,
  streetsM: 15_000,
  cars: 700,
};
export const LIGHT: Power = {
  pictureLayers: 56,
  housesM: 4200,
  treesM: 1300,
  streetsM: 10_000,
  cars: 260,
};
/** Without a graphics card, the processor draws every pixel by itself. */
export const WEAK: Power = {
  pictureLayers: 40,
  housesM: 1500,
  treesM: 450,
  streetsM: 5000,
  cars: 0,
};
export function powerOf(gl: WebGL2RenderingContext): Power {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const card = String(gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
  if (/swiftshader|llvmpipe|software|basic render/i.test(card)) return WEAK;
  return matchMedia('(pointer: coarse)').matches ? LIGHT : STRONG;
}

export interface Look {
  light: Light;
  /** 0 is the drawn map, 1 the satellite picture. */
  photo: number;
  seconds: number;
  passedS: number;
  hasTraffic: boolean;
  isCalm: boolean;
  /** 0 to 1: how quiet the map is under the lines on it. */
  quiet: number;
  ratio: number;
  steepness: number;
}

interface Lines {
  buffer: WebGLBuffer;
  shape: WebGLVertexArrayObject;
  chunks: Chunk[];
}
interface DrawnPath {
  path: MapPath;
  colour: [number, number, number];
  buffer: WebGLBuffer;
  shape: WebGLVertexArrayObject;
  count: number;
  lengthM: number;
  startedAt: number;
}
interface DrawnFlow {
  colour: [number, number, number];
  widthPx: number;
  buffer: WebGLBuffer;
  shape: WebGLVertexArrayObject;
  count: number;
}
const NUMBERS_PER_PATH_PIECE = 5;
/** A route draws itself from start to end in this time. */
const PATH_GROWS_MS = 900;
/** Longer pieces are cut, so that the path follows the hills. */
const LONGEST_PATH_PIECE_M = 60;

interface Block {
  origin: Point;
  boxes: { shape: WebGLVertexArrayObject; count: number };
  buildings: { shape: WebGLVertexArrayObject; count: number };
  trees: { shape: WebGLVertexArrayObject; count: number };
  buffers: WebGLBuffer[];
  arrivedAt: number;
}

/** Everything that is drawn, and which parts of the map are needed for the picture. */
export class Scene {
  readonly ground: Ground;
  readonly #gl: WebGL2RenderingContext;
  readonly #programs;
  readonly #power: Power;
  readonly #pictures: Pictures;
  readonly #hasBlock: BasePart['blocks'];
  readonly #mainLines: Lines;
  readonly #streets = new Map<string, Lines>();
  readonly #blocks = new Map<string, Block>();
  readonly #traffic: Traffic;
  readonly #tileShape: WebGLVertexArrayObject;
  readonly #tileBuffer: WebGLBuffer;
  readonly #tileNumbers = new Float32Array(MOST_TILES * NUMBERS_PER_TILE);
  readonly #carShape: WebGLVertexArrayObject;
  readonly #carBuffer: WebGLBuffer;
  readonly #cornerBuffers: { box: WebGLBuffer; tree: WebGLBuffer };
  /** Lowest and highest ground in a tile. */
  readonly #heights = new Map<string, [low: number, high: number]>();
  #paths: DrawnPath[] = [];
  #flows: DrawnFlow[] = [];
  #tiles: Tile[] = [];
  #nearTextures: WebGLTexture[] = [];
  #isFine = false;

  constructor(gl: WebGL2RenderingContext, base: BasePart, steepness: number, power: Power) {
    this.#gl = gl;
    this.#power = power;
    this.#hasBlock = base.blocks;
    this.ground = new Ground(base.far, base.near, steepness);
    this.#programs = {
      ground: new Program(gl, GROUND.vertex, GROUND.fragment),
      sky: new Program(gl, SKY.vertex, SKY.fragment),
      veil: new Program(gl, VEIL.vertex, VEIL.fragment),
      lines: new Program(gl, LINES.vertex, LINES.fragment),
      paths: new Program(gl, PATHS.vertex, PATHS.fragment),
      boxes: new Program(gl, BOXES.vertex, BOXES.fragment),
      buildings: new Program(gl, BUILDINGS.vertex, BUILDINGS.fragment),
      trees: new Program(gl, TREES.vertex, TREES.fragment),
      cars: new Program(gl, CARS.vertex, CARS.fragment),
      boxShadows: new Program(gl, BOXES.vertex, SHADOW_FRAGMENT),
      buildingShadows: new Program(gl, BUILDINGS.vertex, SHADOW_FRAGMENT),
      treeShadows: new Program(gl, TREES.vertex, SHADOW_FRAGMENT),
    };
    heightsOf(gl, UNITS.farHeights, base.far.size, base.far.metres);
    pictureOf(gl, UNITS.farRelief, base.far.size, base.farRelief);
    pictureOf(gl, UNITS.glow, base.glow.size, base.glow.pixels);
    this.#showNear(base);
    this.#pictures = new Pictures(gl, UNITS.pictures, power.pictureLayers);

    this.#tileShape = gl.createVertexArray();
    gl.bindVertexArray(this.#tileShape);
    this.#tileBuffer = bufferOf(gl, gl.ARRAY_BUFFER, this.#tileNumbers);
    this.#attribute(0, 4, gl.FLOAT, false, 32, 0, 1);
    this.#attribute(1, 4, gl.FLOAT, false, 32, 16, 1);
    bufferOf(gl, gl.ELEMENT_ARRAY_BUFFER, gridTriangles(QUADS));
    this.#carShape = gl.createVertexArray();
    gl.bindVertexArray(this.#carShape);
    this.#carBuffer = bufferOf(gl, gl.ARRAY_BUFFER, new Float32Array(power.cars * NUMBERS_PER_CAR));
    this.#attribute(0, 4, gl.FLOAT, false, NUMBERS_PER_CAR * 4, 0, 1);
    this.#attribute(1, 1, gl.FLOAT, false, NUMBERS_PER_CAR * 4, 16, 1);
    bufferOf(gl, gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(CAR_TRIANGLES));
    gl.bindVertexArray(null);
    this.#cornerBuffers = {
      box: bufferOf(gl, gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(BOX_TRIANGLES)),
      tree: bufferOf(gl, gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(TREE_TRIANGLES)),
    };
    this.#mainLines = this.#linesOf(base.lines);
    this.#traffic = new Traffic(base.roads);
  }

  // --- Parts that arrive ---

  add(key: string, part: Part, now: number): void {
    if (part.kind === 'picture') this.#pictures.add(key, part.sizes, now);
    else if (part.kind === 'streets') this.#streets.set(key, this.#linesOf(part.lines));
    else if (part.kind === 'block') this.#blocks.set(key, this.#blockOf(part, now));
    else if (part.kind === 'fine') {
      this.#isFine = true;
      this.#showNear(part);
      this.#heights.clear();
    }
  }

  #showNear({ near, nearRelief }: FinePart | BasePart): void {
    const gl = this.#gl;
    for (const texture of this.#nearTextures) gl.deleteTexture(texture);
    this.ground.near = near;
    this.#nearTextures = [
      heightsOf(gl, UNITS.nearHeights, near.size, near.metres),
      pictureOf(gl, UNITS.nearRelief, near.size, nearRelief),
    ];
  }

  #attribute(
    at: number,
    size: number,
    type: number,
    isShare: boolean,
    bytes: number,
    offset: number,
    every: number,
  ): void {
    const gl = this.#gl;
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, size, type, isShare, bytes, offset);
    gl.vertexAttribDivisor(at, every);
  }

  #linesOf({ segments, chunks }: LineMesh): Lines {
    const gl = this.#gl;
    const shape = gl.createVertexArray();
    gl.bindVertexArray(shape);
    const buffer = bufferOf(gl, gl.ARRAY_BUFFER, segments);
    gl.bindVertexArray(null);
    return { shape, buffer, chunks };
  }

  #blockOf({ origin, boxes, buildings, trees }: BlockPart, now: number): Block {
    const gl = this.#gl;
    const shapeOf = (corners: WebGLBuffer | null, data: Uint8Array | Float32Array) => {
      const shape = gl.createVertexArray();
      gl.bindVertexArray(shape);
      const buffer = bufferOf(gl, gl.ARRAY_BUFFER, data);
      if (corners) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, corners);
      return { shape, buffer };
    };
    const box = shapeOf(this.#cornerBuffers.box, boxes);
    this.#attribute(0, 2, gl.UNSIGNED_SHORT, true, BYTES_PER_BOX, 0, 1);
    this.#attribute(1, 2, gl.UNSIGNED_SHORT, false, BYTES_PER_BOX, 4, 1);
    this.#attribute(2, 4, gl.UNSIGNED_BYTE, true, BYTES_PER_BOX, 8, 1);
    const tree = shapeOf(this.#cornerBuffers.tree, trees);
    this.#attribute(0, 2, gl.UNSIGNED_SHORT, true, BYTES_PER_TREE, 0, 1);
    this.#attribute(1, 2, gl.UNSIGNED_BYTE, true, BYTES_PER_TREE, 4, 1);
    const building = shapeOf(null, buildings.corners);
    this.#attribute(0, 3, gl.FLOAT, false, NUMBERS_PER_CORNER * 4, 0, 0);
    this.#attribute(1, 3, gl.FLOAT, false, NUMBERS_PER_CORNER * 4, 12, 0);
    const triangles = bufferOf(gl, gl.ELEMENT_ARRAY_BUFFER, buildings.triangles);
    gl.bindVertexArray(null);
    return {
      origin,
      boxes: { shape: box.shape, count: boxes.length / BYTES_PER_BOX },
      trees: { shape: tree.shape, count: trees.length / BYTES_PER_TREE },
      buildings: { shape: building.shape, count: buildings.triangles.length },
      buffers: [box.buffer, tree.buffer, building.buffer, triangles],
      arrivedAt: now,
    };
  }

  /** Shows these ways instead of the ones before. A way that was there already does not grow again. */
  setPaths(paths: readonly MapPath[], now: number): void {
    const gl = this.#gl;
    const before = new Map(this.#paths.map((drawn) => [drawn.path.line, drawn.startedAt]));
    for (const { buffer, shape } of this.#paths) {
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(shape);
    }
    // The chosen one comes last, on top of the others.
    const order = [...paths].sort((a, b) => Number(b.isQuiet) - Number(a.isQuiet));
    this.#paths = order.map((path) => {
      const { numbers, lengthM } = pathPieces(path.line);
      return {
        path,
        colour: colourOf(path.colour),
        ...this.#shapeOfPieces(numbers),
        lengthM,
        startedAt: path.isLive ? now - 60_000 : (before.get(path.line) ?? now),
      };
    });
  }

  setFlows(flows: readonly MapFlow[]): void {
    for (const { buffer, shape } of this.#flows) {
      this.#gl.deleteBuffer(buffer);
      this.#gl.deleteVertexArray(shape);
    }
    this.#flows = flows.map(({ colour, widthPx, lines }) => {
      const parts = lines.map((line) => pathPieces(line).numbers);
      const numbers = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0));
      let at = 0;
      for (const part of parts) {
        numbers.set(part, at);
        at += part.length;
      }
      return { colour: colourOf(colour), widthPx, ...this.#shapeOfPieces(numbers) };
    });
  }

  #shapeOfPieces(numbers: Float32Array): Pick<DrawnFlow, 'buffer' | 'shape' | 'count'> {
    const gl = this.#gl;
    const shape = gl.createVertexArray();
    gl.bindVertexArray(shape);
    const buffer = bufferOf(gl, gl.ARRAY_BUFFER, numbers);
    const bytes = NUMBERS_PER_PATH_PIECE * 4;
    this.#attribute(0, 2, gl.FLOAT, false, bytes, 0, 1);
    this.#attribute(1, 2, gl.FLOAT, false, bytes, 8, 1);
    this.#attribute(2, 1, gl.FLOAT, false, bytes, 16, 1);
    gl.bindVertexArray(null);
    return { buffer, shape, count: numbers.length / NUMBERS_PER_PATH_PIECE };
  }

  // --- What the picture needs ---

  /** Everything that is missing for this picture, the most important first. */
  wanted(lens: Lens, now: number, urlOf: (name: string) => string): Request[] {
    const requests: (Request & { order: number })[] = [];
    // Large tiles first: something blurred is better than nothing.
    const pictures = new Map<string, number>();
    for (const tile of this.#tiles) {
      for (let wanted = pictureTileOf(tile); wanted.level >= 0; wanted = parentOf(wanted)) {
        const key = keyOf(wanted);
        if (pictures.has(key)) break;
        pictures.set(key, wanted.level * 10 + this.#awayM(lens, wanted) / 4000);
      }
    }
    const inOrder = [...pictures].sort(([, one], [, other]) => one - other).map(([key]) => key);
    for (const key of this.#pictures.missing(inOrder, now)) {
      const order = pictures.get(key) ?? 0;
      requests.push({ kind: 'picture', key, url: urlOf(`pictures/${key}.webp`), order });
    }
    if (!this.#isFine) {
      requests.push({
        kind: 'fine',
        key: 'fine',
        url: urlOf('fine.kdm'),
        steepness: this.ground.steepness,
        order: 45,
      });
    }
    const { streetsM, housesM } = this.#power;
    for (const [kind, folder, sizeM, reachM] of [
      ['streets', 'streets', STREETS_M, streetsM],
      ['block', 'blocks', BLOCKS_M, housesM],
    ] as const) {
      const loaded = kind === 'block' ? this.#blocks : this.#streets;
      const across = DETAIL_M / sizeM;
      const first = (eye: number) => Math.floor((eye - reachM + DETAIL_M / 2) / sizeM);
      const last = (eye: number) => Math.floor((eye + reachM + DETAIL_M / 2) / sizeM);
      const near = new Set<string>();
      const [ex, ey] = lens.eye;
      for (let y = Math.max(0, first(ey)); y <= Math.min(across - 1, last(ey)); y++) {
        for (let x = Math.max(0, first(ex)); x <= Math.min(across - 1, last(ex)); x++) {
          if (kind === 'block' && !bitAt(this.#hasBlock, x, y)) continue;
          const awayM = this.#squareAwayM(lens, x, y, sizeM);
          if (awayM > reachM * 1.35) continue;
          const key = `${folder}/${x}-${y}`;
          near.add(key);
          if (awayM > reachM || loaded.has(key)) continue;
          const isInView = this.#seesSquare(lens, x, y, sizeM);
          const order = (kind === 'block' ? 52 : 48) + awayM / 1000 + (isInView ? 0 : 20);
          requests.push({ kind, key, url: urlOf(`${key}.kdm`), order });
        }
      }
      this.#forget(loaded, near);
    }
    return requests.sort((a, b) => a.order - b.order);
  }

  /** Frees the memory of parts that are far away now. */
  #forget(loaded: Map<string, Lines | Block>, near: ReadonlySet<string>): void {
    const gl = this.#gl;
    for (const [key, part] of loaded) {
      if (near.has(key)) continue;
      loaded.delete(key);
      if ('buffer' in part) {
        gl.deleteBuffer(part.buffer);
        gl.deleteVertexArray(part.shape);
      } else {
        for (const buffer of part.buffers) gl.deleteBuffer(buffer);
        for (const { shape } of [part.boxes, part.buildings, part.trees]) {
          gl.deleteVertexArray(shape);
        }
      }
    }
  }

  #awayM(lens: Lens, tile: Tile): number {
    const size = tileSizeM(tile.level);
    const [x, y] = cornerOf(tile);
    return Math.hypot(x + size / 2 - lens.eye[0], y + size / 2 - lens.eye[1]);
  }

  /** From the eye to the closest point of a square. */
  #squareAwayM(lens: Lens, x: number, y: number, sizeM: number): number {
    const away = (index: number, eye: number) => {
      const low = index * sizeM - DETAIL_M / 2;
      return Math.max(0, low - eye, eye - low - sizeM);
    };
    const up = lens.eye[2] - this.ground.heightAt(lens.eye[0], lens.eye[1]);
    return Math.hypot(away(x, lens.eye[0]), away(y, lens.eye[1]), Math.max(0, up));
  }

  #seesSquare(lens: Lens, x: number, y: number, sizeM: number): boolean {
    const middleX = (x + 0.5) * sizeM - DETAIL_M / 2;
    const middleY = (y + 0.5) * sizeM - DETAIL_M / 2;
    const [low, high] = this.#heightsOf(`${sizeM}/${x}-${y}`, middleX, middleY, sizeM / 2);
    const middle: Vector = [middleX, middleY, (low + high) / 2];
    return lens.sees(middle, [sizeM / 2, sizeM / 2, (high - low) / 2]);
  }

  #heightsOf(key: string, x: number, y: number, halfM: number): [low: number, high: number] {
    const known = this.#heights.get(key);
    if (known) return known;
    let [low, high] = [Infinity, -Infinity];
    for (let row = -4; row <= 4; row++) {
      for (let column = -4; column <= 4; column++) {
        const height = this.ground.heightAt(x + (column / 4) * halfM, y + (row / 4) * halfM);
        [low, high] = [Math.min(low, height), Math.max(high, height)];
      }
    }
    // A peak between the samples must not vanish, and houses and trees stand on top.
    const spare = 40 + (high - low) * 0.3;
    const found: [number, number] = [low - spare, high + spare];
    this.#heights.set(key, found);
    return found;
  }

  // --- Drawing ---

  draw(lens: Lens, now: number, look: Look): void {
    const gl = this.#gl;
    const { light, ratio } = look;
    const { eye } = lens;
    // How straight the view looks down: 1 up to 12 degrees of tilt, 0 from 45 on.
    const plain = Math.min(1, Math.max(0, (-lens.forward[2] - 0.707) / (0.978 - 0.707)));
    const eyeUpM = Math.max(1, eye[2] - this.ground.heightAt(eye[0], eye[1]));
    const [sunX, sunY, sunZ] = light.towards;
    const shared: Record<string, Uniform> = {
      uMatrix: lens.matrix,
      uEye: eye,
      uForward: lens.forward,
      uRight: lens.right,
      uUp: lens.up,
      uSpread: [lens.width / 2 / lens.focalPx, lens.height / 2 / lens.focalPx],
      uHazeM: 78_000 + eyeUpM * 1.4,
      uTowards: light.towards,
      uSunPlace: light.sunPlace,
      uDarkness: light.darkness,
      uSun: light.sun,
      uAmbient: light.ambient,
      uSkyLow: light.skyLow,
      uSkyTop: light.skyTop,
      uValley: light.valley,
      uForest: light.forest,
      uTown: light.town,
      uSeconds: look.seconds,
      uSteepness: look.steepness,
      uPlain: plain,
      uCalmSky: 1 - plain * (1 - look.photo) * 0.7,
      uPhoto: look.photo,
      uFocal: lens.focalPx * ratio,
      uPixel: ratio,
      uFarHeights: UNITS.farHeights,
      uNearHeights: UNITS.nearHeights,
      uFarRelief: UNITS.farRelief,
      uNearRelief: UNITS.nearRelief,
      uGlow: UNITS.glow,
      uPictures: UNITS.pictures,
      uQuads: QUADS,
      uEyeUp: eyeUpM,
      uShadow: [(-sunX / sunZ) * look.steepness, (-sunY / sunZ) * look.steepness],
      uTileM: BLOCKS_M,
    };
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    this.#drawGround(shared, lens, eyeUpM, now);
    gl.disable(gl.CULL_FACE);
    this.#drawLines(shared, lens, light, look.photo);

    const blocks = [...this.#blocks].flatMap(([key, block]) => {
      const [x = 0, y = 0] = key.slice(7).split('-').map(Number);
      if (!this.#seesSquare(lens, x, y, BLOCKS_M)) return [];
      return [{ block, awayM: this.#squareAwayM(lens, x, y, BLOCKS_M) }];
    });
    blocks.sort((a, b) => a.awayM - b.awayM);
    if (light.darkness < 0.9) this.#drawBlocks(shared, blocks, now, true);
    if (look.quiet > 0) this.#drawVeil(light, look.quiet);
    this.#drawPaths(shared, light, now, look.isCalm, false);
    gl.enable(gl.CULL_FACE);
    this.#drawBlocks(shared, blocks, now, false);
    if (look.hasTraffic) this.#drawCars(shared, lens, eyeUpM, look.passedS);

    gl.disable(gl.CULL_FACE);
    this.#drawPaths(shared, light, now, look.isCalm, true);
    this.#programs.sky.use(shared);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  #drawGround(shared: Record<string, Uniform>, lens: Lens, eyeUpM: number, now: number): void {
    const gl = this.#gl;
    this.#tiles = groundTiles([lens.eye[0], lens.eye[1]], eyeUpM, (tile) => {
      const half = tileSizeM(tile.level) / 2;
      const [x, y] = cornerOf(tile);
      const [low, high] = this.#heightsOf(keyOf(tile), x + half, y + half, half);
      return lens.sees([x + half, y + half, (low + high) / 2], [half, half, (high - low) / 2]);
    }).slice(0, MOST_TILES);
    let count = 0;
    for (const tile of this.#tiles) {
      const picture = this.#pictures.find(pictureTileOf(tile), now);
      const times = picture ? 2 ** (tile.level - picture.tile.level) : 1;
      const [x, y] = cornerOf(tile);
      this.#tileNumbers.set(
        [
          x,
          y,
          tileSizeM(tile.level),
          cutDistanceM(tile.level - 1),
          picture ? tile.x / times - picture.tile.x : 0,
          picture ? tile.y / times - picture.tile.y : 0,
          1 / times,
          picture?.layer ?? 0,
        ],
        count * NUMBERS_PER_TILE,
      );
      count++;
    }
    this.#programs.ground.use(shared);
    gl.bindVertexArray(this.#tileShape);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#tileBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.#tileNumbers, 0, count * NUMBERS_PER_TILE);
    gl.drawElementsInstanced(gl.TRIANGLES, QUADS * QUADS * 6, gl.UNSIGNED_SHORT, 0, count);
  }

  #drawLines(shared: Record<string, Uniform>, lens: Lens, light: Light, photo: number): void {
    const gl = this.#gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    const solid = 1 - photo * 0.35;
    for (const isCasing of [true, false]) {
      this.#programs.lines.use({
        ...shared,
        uCasing: isCasing ? 1 : 0,
        uStyles: LINE_KINDS.flatMap((kind) => {
          const [, , colour] = LINE_STYLES[kind];
          const isWater = colour === 'water';
          if (isCasing) return [...light.casing, isWater ? 0 : 0.6 * solid];
          return [...light[colour], isWater ? 0.8 * solid : solid];
        }),
        uWidths: LINE_KINDS.flatMap((kind) => LINE_STYLES[kind].slice(0, 2) as number[]),
      });
      for (const lines of [...this.#streets.values(), this.#mainLines]) {
        gl.bindVertexArray(lines.shape);
        gl.bindBuffer(gl.ARRAY_BUFFER, lines.buffer);
        const isMain = lines === this.#mainLines;
        const half = DETAIL_M / CHUNKS_ACROSS / 2;
        for (const { x, y, first, count } of lines.chunks) {
          const awayM = Math.hypot(x - lens.eye[0], y - lens.eye[1], lens.eye[2] - 900);
          if (!isMain && awayM > this.#power.streetsM + half) continue;
          const [low, high] = this.#heightsOf(`lines/${x}-${y}`, x, y, half);
          const middle: Vector = [x, y, (low + high) / 2];
          // A line belongs to the square where it starts, and may leave it.
          const reach = half * (isMain ? 1.8 : 1.3);
          if (!lens.sees(middle, [reach, reach, (high - low) / 2])) continue;
          const bytes = NUMBERS_PER_SEGMENT * 4;
          for (const at of [0, 1, 2]) {
            this.#attribute(at, 2, gl.FLOAT, false, bytes, first * bytes + at * 8, 1);
          }
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
        }
      }
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  /** Behind houses and hills a path stays visible as a pale trace, or it would seem to end there. */
  #drawVeil(light: Light, quiet: number): void {
    const gl = this.#gl;
    const isDark = light.darkness > 0.5;
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    const colour = isDark ? [0.02, 0.09, 0.12] : [0.95, 0.96, 0.94];
    this.#programs.veil.use({ uColour: [...colour, quiet * (isDark ? 0.68 : 0.42)] });
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
  }

  #drawPaths(
    shared: Record<string, Uniform>,
    light: Light,
    now: number,
    isCalm: boolean,
    isHidden: boolean,
  ): void {
    if (this.#paths.length + this.#flows.length === 0) return;
    const gl = this.#gl;
    const program = this.#programs.paths;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    if (isHidden) {
      gl.depthFunc(gl.GREATER);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 2);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INVERT);
      gl.stencilMask(2);
      gl.clear(gl.STENCIL_BUFFER_BIT);
    }
    program.use(shared);
    const casing = light.darkness > 0.5 ? [0.02, 0.1, 0.13] : [1, 1, 1];
    for (const { path, colour, shape, count, lengthM, startedAt } of this.#paths) {
      const grown = isCalm ? 1 : Math.min(1, (now - startedAt) / PATH_GROWS_MS);
      const isDots = path.style === 'dots';
      gl.bindVertexArray(shape);
      for (const isCasing of isHidden || isDots ? [false] : [true, false]) {
        program.set({
          uColour: [...(isCasing ? casing : colour), isHidden ? 0.4 : 1],
          uWidthPx: path.isQuiet ? 5 : isDots ? 7 : 7.5,
          uCasingPx: isCasing ? 2 : 0,
          uShownM: grown === 1 ? 1e9 : lengthM * (1 - (1 - grown) ** 2),
          uDots: isDots ? 1 : 0,
          uFlow: isCasing || path.isQuiet || isDots || isCalm || isHidden ? 0 : 1,
        });
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      }
    }
    for (const { colour, widthPx, shape, count } of isHidden ? [] : this.#flows) {
      gl.bindVertexArray(shape);
      program.set({
        uColour: [...colour, 1],
        uWidthPx: widthPx,
        uCasingPx: 0,
        uShownM: 1e9,
        uDots: 0,
        uFlow: 0,
      });
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    gl.stencilMask(255);
    gl.disable(gl.STENCIL_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  #drawBlocks(
    shared: Record<string, Uniform>,
    blocks: readonly { block: Block; awayM: number }[],
    now: number,
    isShadow: boolean,
  ): void {
    const gl = this.#gl;
    const { housesM, treesM } = this.#power;
    if (isShadow) {
      // The first shadow on a pixel marks it, and later ones leave it alone.
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 1);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    }
    const programs = this.#programs;
    for (const [kind, program, reachM] of [
      ['boxes', isShadow ? programs.boxShadows : programs.boxes, housesM],
      ['buildings', isShadow ? programs.buildingShadows : programs.buildings, housesM],
      ['trees', isShadow ? programs.treeShadows : programs.trees, treesM],
    ] as const) {
      // On the flat street map trees are only a hint of green.
      const isPlain = Number(shared['uPlain']) > 0.5 && Number(shared['uPhoto']) < 0.5;
      if (isShadow && kind === 'trees' && isPlain) continue;
      // Shadows are small, so far away nobody misses them.
      const mostM = isShadow ? Math.min(kind === 'trees' ? 900 : 3200, reachM) : reachM;
      program.use({ ...shared, uReachM: reachM, uIsShadow: isShadow ? 1 : 0 });
      for (const { block, awayM } of blocks) {
        const { shape, count } = block[kind];
        if (count === 0 || awayM > mostM) continue;
        const grown = Math.min(1, (now - block.arrivedAt) / 700);
        program.set({ uOrigin: block.origin, uGrown: 1 - (1 - grown) ** 3 });
        gl.bindVertexArray(shape);
        if (kind === 'boxes') {
          gl.drawElementsInstanced(gl.TRIANGLES, BOX_TRIANGLES.length, gl.UNSIGNED_BYTE, 0, count);
        } else if (kind === 'buildings') {
          gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
        } else {
          // They are in random order, so a part of them is a thinner wood.
          const share = Math.min(1, Math.max(0.3, 1.15 - awayM / reachM));
          gl.drawElementsInstanced(
            gl.TRIANGLES,
            TREE_TRIANGLES.length,
            gl.UNSIGNED_BYTE,
            0,
            Math.floor(count * share),
          );
        }
      }
    }
    if (isShadow) {
      gl.disable(gl.STENCIL_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }
  }

  #drawCars(shared: Record<string, Uniform>, lens: Lens, eyeUpM: number, passedS: number): void {
    if (eyeUpM > 9000) return;
    const gl = this.#gl;
    const middle = lens.onGround(lens.width / 2, lens.height * 0.55, this.ground);
    const [x, y] = middle ?? lens.eye;
    const awayM = Math.hypot(x - lens.eye[0], y - lens.eye[1], eyeUpM);
    const radiusM = Math.min(7000, Math.max(900, awayM * 0.9));
    const cars = this.#traffic.step(passedS, x, y, radiusM, this.#power.cars);
    this.#programs.cars.use(shared);
    gl.bindVertexArray(this.#carShape);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#carBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, cars);
    gl.drawElementsInstanced(
      gl.TRIANGLES,
      CAR_TRIANGLES.length,
      gl.UNSIGNED_BYTE,
      0,
      cars.length / NUMBERS_PER_CAR,
    );
  }

  /** Are parts still growing out of the ground? */
  isGrowing(now: number): boolean {
    return (
      [...this.#blocks.values()].some(({ arrivedAt }) => now - arrivedAt < 700) ||
      this.#paths.some(({ startedAt }) => now - startedAt < PATH_GROWS_MS + 50)
    );
  }
}

function colourOf(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function pathPieces(line: readonly Point[]): { numbers: Float32Array; lengthM: number } {
  const numbers: number[] = [];
  let lengthM = 0;
  for (const [index, to] of line.entries()) {
    const from = line[index - 1];
    if (!from) continue;
    const pieceM = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const pieces = Math.max(1, Math.ceil(pieceM / LONGEST_PATH_PIECE_M));
    const at = (share: number): Point => [
      from[0] + (to[0] - from[0]) * share,
      from[1] + (to[1] - from[1]) * share,
    ];
    for (let piece = 0; piece < pieces; piece++) {
      numbers.push(...at(piece / pieces), ...at((piece + 1) / pieces), lengthM);
      lengthM += pieceM / pieces;
    }
  }
  return { numbers: Float32Array.from(numbers), lengthM };
}

/** Two triangles for each square of a grid. */
function gridTriangles(quads: number): Uint16Array<ArrayBuffer> {
  const triangles = new Uint16Array(quads * quads * 6);
  for (let at = 0; at < quads * quads; at++) {
    const first = Math.floor(at / quads) * (quads + 1) + (at % quads);
    const above = first + quads + 1;
    triangles.set([first, first + 1, above + 1, first, above + 1, above], at * 6);
  }
  return triangles;
}
