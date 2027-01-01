import type { Lens, Vector } from '../camera.ts';
import { bitAt, LINE_KINDS, type LineKind } from '../format.ts';
import { Ground } from '../ground.ts';
import {
  BYTES_PER_BOX,
  BYTES_PER_TREE,
  CHUNK_M,
  NUMBERS_PER_AREA_CORNER,
  NUMBERS_PER_CORNER,
  NUMBERS_PER_SEGMENT,
  ROUGH,
  ROUGH_PIXEL_M,
  type AreaMesh,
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
import { bufferOf, heightsOf, imageOf, pictureOf, Program, Shade, type Uniform } from './gl.ts';
import type { Light } from './light.ts';
import { Pictures, pictureTileOf } from './pictures.ts';
import {
  ALL_CORNERS,
  AREAS,
  BOX_SHADES,
  BOXES,
  BUILDING_SHADES,
  BUILDINGS,
  FOOTS,
  GROUND,
  LINES,
  PATHS,
  ROOF_CORNERS,
  SKY,
  TREE_SHADES,
  TREES,
  VEIL,
} from './shaders.ts';
import type { BasePart, BlockPart, FinePart, Part, Request } from './worker.ts';

/** Which place of the graphics card holds which picture. */
const UNITS = {
  farHeights: 0,
  nearHeights: 1,
  farRelief: 2,
  nearRelief: 3,
  glow: 4,
  pictures: 5,
  nearCover: 6,
  farCover: 7,
  shade: 8,
};
const QUADS = 32;
const NUMBERS_PER_TILE = 8;
const MOST_TILES = 600;

/** Width in metres, and the least width in pixels. */
const LINE_WIDTHS: Record<LineKind, [widthM: number, leastPx: number]> = {
  trunk: [17, 2.7],
  primary: [14, 2.3],
  secondary: [12, 1.9],
  tertiary: [9, 1.7],
  street: [6.4, 1.6],
  service: [4, 1.5],
  path: [1.6, 1.2],
  river: [16, 1.5],
  stream: [3.5, 1],
  rail: [5, 4.4],
};
/** From above, outlines of houses fade out between these heights. Higher, they would be dust. */
const OUTLINES_M = [2000, 2900] as const;
/** Closer than this, roofs show the small rooms over their stairs. */
const STAIRS_M = 1100;

const COVERS = ['cover/near', 'cover/far'];

/** How much a device can draw. */
export interface Power {
  pictureLayers: number;
  housesM: number;
  treesM: number;
  streetsM: number;
  /** Pixels along each side of the picture of shadows. */
  shade: number;
}
export const STRONG: Power = {
  pictureLayers: 110,
  housesM: 6500,
  treesM: 2600,
  streetsM: 15_000,
  shade: 2048,
};
export const LIGHT: Power = {
  pictureLayers: 56,
  housesM: 4200,
  treesM: 1300,
  streetsM: 10_000,
  shade: 1024,
};
/** Without a graphics card, the processor draws every pixel by itself. */
export const WEAK: Power = {
  pictureLayers: 40,
  housesM: 1500,
  treesM: 450,
  streetsM: 5000,
  shade: 512,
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
interface Land {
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
/** Houses rise out of the ground in this time. */
const GROWS_MS = 600;
interface SunView {
  matrix: Float32Array;
  from: Vector;
  /** Half of the side of the square with shadows. 0 if there are none. */
  reachM: number;
}
interface DrawnFlow {
  colour: [number, number, number];
  widthPx: number;
  buffer: WebGLBuffer;
  shape: WebGLVertexArrayObject;
  count: number;
}
/** From further away shadows are smaller than a pixel. */
const MOST_SHADE_M = 7000;
const NUMBERS_PER_PATH_PIECE = 5;
/** A route draws itself from start to end in this time. */
const PATH_GROWS_MS = 900;
/** Longer pieces are cut, so that the path follows the hills. */
const LONGEST_PATH_PIECE_M = 60;

type Seen = readonly { block: Block; awayM: number }[];
interface Block {
  origin: Point;
  boxes: { shape: WebGLVertexArrayObject; count: number };
  buildings: { shape: WebGLVertexArrayObject; count: number };
  trees: { shape: WebGLVertexArrayObject; count: number };
  foots: { shape: WebGLVertexArrayObject; count: number };
  /** How many of the corners of the buildings belong to roofs. They come first. */
  roofCorners: number;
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
  readonly #roughLines: Lines;
  readonly #streets = new Map<string, Lines>();
  readonly #blocks = new Map<string, Block>();
  readonly #areas: Land;
  readonly #roughAreas: Land;
  readonly #shade: Shade;
  /** For what the shadows were drawn. They are drawn again when it changes. */
  #shadeKey = '';
  readonly #tileShape: WebGLVertexArrayObject;
  readonly #tileBuffer: WebGLBuffer;
  readonly #tileNumbers = new Float32Array(MOST_TILES * NUMBERS_PER_TILE);
  /** Lowest and highest ground in a tile. */
  readonly #heights = new Map<string, [low: number, high: number]>();
  #paths: DrawnPath[] = [];
  #flows: DrawnFlow[] = [];
  #tiles: Tile[] = [];
  #groundTextures: WebGLTexture[] = [];
  #isFine = false;
  readonly #covers = new Set<string>();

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
      areas: new Program(gl, AREAS.vertex, AREAS.fragment),
      boxes: new Program(gl, BOXES.vertex, BOXES.fragment),
      buildings: new Program(gl, BUILDINGS.vertex, BUILDINGS.fragment),
      foots: new Program(gl, FOOTS.vertex, FOOTS.fragment),
      trees: new Program(gl, TREES.vertex, TREES.fragment),
      boxShades: new Program(gl, BOX_SHADES.vertex, BOX_SHADES.fragment),
      buildingShades: new Program(gl, BUILDING_SHADES.vertex, BUILDING_SHADES.fragment),
      treeShades: new Program(gl, TREE_SHADES.vertex, TREE_SHADES.fragment),
    };
    pictureOf(gl, UNITS.glow, base.glow.size, base.glow.pixels);
    this.#showGround(base);
    imageOf(gl, UNITS.nearCover, null);
    imageOf(gl, UNITS.farCover, null);
    this.#shade = new Shade(gl, UNITS.shade, power.shade);
    this.#pictures = new Pictures(gl, UNITS.pictures, power.pictureLayers);

    this.#tileShape = gl.createVertexArray();
    gl.bindVertexArray(this.#tileShape);
    this.#tileBuffer = bufferOf(gl, gl.ARRAY_BUFFER, this.#tileNumbers);
    this.#attribute(0, 4, gl.FLOAT, false, 32, 0, 1);
    this.#attribute(1, 4, gl.FLOAT, false, 32, 16, 1);
    bufferOf(gl, gl.ELEMENT_ARRAY_BUFFER, gridTriangles(QUADS));
    this.#areas = this.#landOf(base.areas);
    this.#roughAreas = this.#landOf(base.roughAreas);
    this.#mainLines = this.#linesOf(base.lines);
    this.#roughLines = this.#linesOf(base.roughLines);
  }

  // --- Parts that arrive ---

  add(key: string, part: Part, now: number): void {
    if (part.kind === 'picture') this.#pictures.add(key, part.sizes, now);
    else if (part.kind === 'streets') this.#streets.set(key, this.#linesOf(part.lines));
    else if (part.kind === 'block') {
      this.#blocks.set(key, this.#blockOf(part, now));
      this.#shadeKey = '';
    } else if (part.kind === 'cover') {
      const unit = key === COVERS[0] ? UNITS.nearCover : UNITS.farCover;
      imageOf(this.#gl, unit, part.picture);
      part.picture.close();
      this.#covers.add(key);
    } else if (part.kind === 'fine') {
      this.#isFine = true;
      this.#showGround(part);
      this.#heights.clear();
    }
  }

  #showGround({ far, farRelief, near, nearRelief }: FinePart | BasePart): void {
    const gl = this.#gl;
    for (const texture of this.#groundTextures) gl.deleteTexture(texture);
    this.ground.far = far;
    this.ground.near = near;
    this.#groundTextures = [
      heightsOf(gl, UNITS.farHeights, far.size, far.metres),
      pictureOf(gl, UNITS.farRelief, far.size, farRelief),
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

  #landOf({ corners, chunks }: AreaMesh): Land {
    const gl = this.#gl;
    const shape = gl.createVertexArray();
    gl.bindVertexArray(shape);
    bufferOf(gl, gl.ARRAY_BUFFER, corners);
    this.#attribute(0, 3, gl.FLOAT, false, NUMBERS_PER_AREA_CORNER * 4, 0, 0);
    gl.bindVertexArray(null);
    return { shape, chunks };
  }

  #linesOf({ segments, chunks }: LineMesh): Lines {
    const gl = this.#gl;
    const shape = gl.createVertexArray();
    gl.bindVertexArray(shape);
    const buffer = bufferOf(gl, gl.ARRAY_BUFFER, segments);
    gl.bindVertexArray(null);
    return { shape, buffer, chunks };
  }

  #blockOf(part: BlockPart, now: number): Block {
    const gl = this.#gl;
    const buffers: WebGLBuffer[] = [];
    const shapeOf = (data: Uint8Array | Float32Array) => {
      const shape = gl.createVertexArray();
      gl.bindVertexArray(shape);
      buffers.push(bufferOf(gl, gl.ARRAY_BUFFER, data));
      return shape;
    };
    const boxesOf = (data: Uint8Array) => {
      const shape = shapeOf(data);
      this.#attribute(0, 2, gl.UNSIGNED_SHORT, true, BYTES_PER_BOX, 0, 1);
      this.#attribute(1, 2, gl.UNSIGNED_SHORT, false, BYTES_PER_BOX, 4, 1);
      this.#attribute(2, 4, gl.UNSIGNED_BYTE, true, BYTES_PER_BOX, 8, 1);
      return { shape, count: data.length / BYTES_PER_BOX };
    };
    const boxes = boxesOf(part.boxes);
    const foots = boxesOf(part.foots);
    const trees = { shape: shapeOf(part.trees), count: part.trees.length / BYTES_PER_TREE };
    this.#attribute(0, 2, gl.UNSIGNED_SHORT, true, BYTES_PER_TREE, 0, 1);
    this.#attribute(1, 2, gl.UNSIGNED_BYTE, true, BYTES_PER_TREE, 4, 1);
    const { corners, roofCorners } = part.buildings;
    const buildings = { shape: shapeOf(corners), count: corners.length / NUMBERS_PER_CORNER };
    for (const at of [0, 1, 2]) {
      this.#attribute(at, 3, gl.FLOAT, false, NUMBERS_PER_CORNER * 4, at * 12, 0);
    }
    gl.bindVertexArray(null);
    const { origin } = part;
    return { origin, boxes, buildings, trees, foots, roofCorners, buffers, arrivedAt: now };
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
  wanted(
    lens: Lens,
    now: number,
    { hasPhotos, hasFineGround }: { hasPhotos: boolean; hasFineGround: boolean },
    urlOf: (name: string) => string,
  ): Request[] {
    const requests: (Request & { order: number })[] = [];
    for (const [order, key] of COVERS.entries()) {
      if (this.#covers.has(key)) continue;
      requests.push({ kind: 'cover', key, url: urlOf(`${key}.webp`), order });
    }
    // Large tiles first: something blurred is better than nothing.
    const pictures = new Map<string, number>();
    for (const tile of hasPhotos ? this.#tiles : []) {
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
    if (hasFineGround && !this.#isFine) {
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
        for (const { shape } of [part.boxes, part.buildings, part.trees, part.foots]) {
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

  /** Is a square so far away that its rough version is enough? */
  #isRough(lens: Lens, { x, y }: Pick<Chunk, 'x' | 'y'>): boolean {
    const half = CHUNK_M / 2;
    const [, high] = this.#heightsOf(`lines/${x}-${y}`, x, y, half);
    const awayM = Math.hypot(
      Math.max(0, Math.abs(x - lens.eye[0]) - half),
      Math.max(0, Math.abs(y - lens.eye[1]) - half),
      Math.max(0, lens.eye[2] - high),
    );
    return awayM / lens.focalPx > ROUGH_PIXEL_M;
  }

  /** Pieces of lines and land belong to the square where they start, and may leave it a little. */
  #seesChunk(lens: Lens, { x, y }: Pick<Chunk, 'x' | 'y'>): boolean {
    const half = CHUNK_M / 2;
    const [low, high] = this.#heightsOf(`lines/${x}-${y}`, x, y, half);
    const reach = half + Math.max(ROUGH.pieceM, ROUGH.sideM);
    return lens.sees([x, y, (low + high) / 2], [reach, reach, (high - low) / 2]);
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
    // Straight from above this is a flat map. Houses rise while the view tilts from 4 to 28 degrees.
    const pitchDeg = (Math.acos(Math.min(1, -lens.forward[2])) * 180) / Math.PI;
    const lean = Math.min(1, Math.max(0, (pitchDeg - 4) / 24));
    const rise = lean * lean * (3 - 2 * lean);
    const eyeUpM = Math.max(1, eye[2] - this.ground.heightAt(eye[0], eye[1]));
    const sun = this.#sunView(lens, light, rise);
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
      uOpen: light.open,
      uTown: light.town,
      uWood: light.wood,
      uBare: light.bare,
      uSnow: light.snow,
      uContour: light.contour,
      uHouse: light.house,
      uHouseEdge: light.houseEdge,
      uWall: light.wall,
      uRoof: light.roof,
      uLeaf: light.leaf,
      uLamp: light.lamp,
      uInkSoft: light.inkSoft,
      uAreas: light.areas.flat(),
      uRoads: light.roads.flat(),
      uSides: light.sides.flat(),
      uSeconds: look.seconds,
      uSteepness: look.steepness,
      uRise: rise,
      uShadeMatrix: sun.matrix,
      uShadeFrom: sun.from,
      uShadeM: sun.reachM,
      uShade: UNITS.shade,
      uNearCover: UNITS.nearCover,
      uFarCover: UNITS.farCover,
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
      uTileM: BLOCKS_M,
    };
    const blocks: Seen = [...this.#blocks]
      .flatMap(([key, block]) => {
        const [x = 0, y = 0] = key.slice(7).split('-').map(Number);
        if (!this.#seesSquare(lens, x, y, BLOCKS_M)) return [];
        return [{ block, awayM: this.#squareAwayM(lens, x, y, BLOCKS_M) }];
      })
      .sort((a, b) => a.awayM - b.awayM);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (sun.reachM > 0) this.#drawShade(shared, sun, now);
    gl.enable(gl.CULL_FACE);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    this.#drawGround(shared, lens, eyeUpM, now);
    gl.disable(gl.CULL_FACE);
    this.#drawAreas(shared, lens);
    // On the flat map streets lie over the outlines of houses, as on paper.
    if (rise === 0) this.#drawHouses(shared, blocks, now, eyeUpM);
    this.#drawLines(shared, lens);
    if (rise > 0) this.#drawFoots(shared, blocks, now);
    if (look.quiet > 0) this.#drawVeil(light, look.quiet);
    this.#drawPaths(shared, light, now, look.isCalm, false);
    if (rise > 0) {
      this.#drawHouses(shared, blocks, now, null);
      this.#drawTrees(shared, blocks);
      this.#drawPaths(shared, light, now, look.isCalm, true);
    }
    this.#programs.sky.use(shared);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * The world as the sun sees it: a box around the place that the reader looks at. Its steps are as
   * large as one pixel of the shadow picture, or the edges of shadows would crawl.
   */
  #sunView(lens: Lens, light: Light, rise: number): SunView {
    const middle = lens.onGround(lens.width / 2, lens.height * 0.55, this.ground);
    const reachM = middle
      ? Math.hypot(...middle.map((value, axis) => value - (lens.eye[axis] ?? 0))) * 1.25
      : 0;
    if (!middle || rise === 0 || reachM > MOST_SHADE_M || light.darkness > 0.85) {
      return { matrix: new Float32Array(16), from: [0, 0, 0], reachM: 0 };
    }
    // Only a few sizes, so that a slow zoom does not draw the shadows anew all the time.
    const sizeM = 2 ** (Math.ceil(Math.log2(reachM) * 4) / 4);
    const [tx, ty, tz] = light.towards;
    const flat = Math.hypot(tx, ty);
    const side: Vector = [-ty / flat, tx / flat, 0];
    const up: Vector = [-tz * (tx / flat), -tz * (ty / flat), flat];
    const stepM = (sizeM * 2) / this.#shade.size;
    const snap = (axis: Vector) => {
      const along = middle[0] * axis[0] + middle[1] * axis[1] + middle[2] * axis[2];
      const loose = stepM * 64;
      return Math.round(along / loose) * loose - along;
    };
    const axes = [side, up, light.towards];
    const from = middle.map((value, axis) =>
      axes.reduce((sum, one) => sum + (one[axis] ?? 0) * snap(one), value),
    ) as Vector;
    const deepM = sizeM * 2.5;
    const matrix = new Float32Array(16);
    for (const axis of [0, 1, 2] as const) {
      matrix[axis * 4] = side[axis] / sizeM;
      matrix[axis * 4 + 1] = up[axis] / sizeM;
      matrix[axis * 4 + 2] = -light.towards[axis] / deepM;
    }
    matrix[15] = 1;
    return { matrix, from, reachM: sizeM };
  }

  #drawShade(shared: Record<string, Uniform>, sun: SunView, now: number): void {
    const isGrowing = this.isGrowing(now);
    const key = [...sun.from.map(Math.round), sun.reachM, shared['uRise'], ...sun.matrix.slice(8)];
    if (!isGrowing && key.join() === this.#shadeKey) return;
    this.#shadeKey = isGrowing ? '' : key.join();
    const reachM = sun.reachM * 1.45 + BLOCKS_M;
    const blocks = [...this.#blocks.values()]
      .filter(
        ({ origin: [x, y] }) =>
          Math.hypot(x + BLOCKS_M / 2 - sun.from[0], y + BLOCKS_M / 2 - sun.from[1]) < reachM,
      )
      .map((block) => ({ block, awayM: 0 }));
    const { boxShades, buildingShades, treeShades } = this.#programs;
    this.#shade.draw(() => {
      // A program must not read the picture that it draws.
      const values = { ...shared, uShadeM: 0, uReachM: 1e9, uIsStairs: 0 };
      boxShades.use(values);
      this.#eachHouse(blocks, now, boxShades, buildingShades, values, true);
      if (sun.reachM > 2200) return;
      treeShades.use({ ...values, uReachM: this.#power.treesM });
      this.#eachTree(blocks, treeShades);
    });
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

  #drawAreas(shared: Record<string, Uniform>, lens: Lens): void {
    const gl = this.#gl;
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    this.#programs.areas.use(shared);
    for (const land of [this.#areas, this.#roughAreas]) {
      gl.bindVertexArray(land.shape);
      for (const chunk of land.chunks) {
        if (this.#isRough(lens, chunk) !== (land === this.#roughAreas)) continue;
        if (!this.#seesChunk(lens, chunk)) continue;
        gl.drawArrays(gl.TRIANGLES, chunk.first, chunk.count);
      }
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  #drawLines(shared: Record<string, Uniform>, lens: Lens): void {
    const gl = this.#gl;
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    const half = CHUNK_M / 2;
    const seen = [...this.#streets.values(), this.#roughLines, this.#mainLines].map((lines) => {
      const isRough = lines === this.#roughLines;
      const isMain = isRough || lines === this.#mainLines;
      const chunks = lines.chunks.filter(({ x, y }) => {
        const awayM = Math.hypot(x - lens.eye[0], y - lens.eye[1], lens.eye[2] - 900);
        if (!isMain && awayM > this.#power.streetsM + half) return false;
        if (isMain && this.#isRough(lens, { x, y }) !== isRough) return false;
        return this.#seesChunk(lens, { x, y });
      });
      return { lines, chunks };
    });
    // All edges first, then all roads. So streets open into each other where they meet.
    for (const isSide of [1, 0]) {
      this.#programs.lines.use({
        ...shared,
        uIsSide: isSide,
        uWidths: LINE_KINDS.flatMap((kind) => LINE_WIDTHS[kind]),
      });
      for (const { lines, chunks } of seen) {
        gl.bindVertexArray(lines.shape);
        gl.bindBuffer(gl.ARRAY_BUFFER, lines.buffer);
        for (const { first, count } of chunks) {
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
    const colour = isDark ? [0.03, 0.08, 0.1] : [0.97, 0.97, 0.95];
    this.#programs.veil.use({ uColour: [...colour, quiet * (isDark ? 0.45 : 0.4)] });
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

  /** Hands each square of houses to the two programs: one for rectangles, one for other shapes. */
  #eachHouse(
    blocks: Seen,
    now: number,
    boxes: Program,
    buildings: Program,
    values: Record<string, Uniform>,
    hasWalls: boolean,
  ): void {
    const gl = this.#gl;
    for (const program of [boxes, buildings]) {
      program.use(values);
      for (const { block } of blocks) {
        const { shape, count } = program === boxes ? block.boxes : block.buildings;
        if (count === 0) continue;
        program.set({ uOrigin: block.origin, uGrown: grownShare(block, now) });
        gl.bindVertexArray(shape);
        if (program === boxes) {
          gl.drawArraysInstanced(gl.TRIANGLES, 0, hasWalls ? ALL_CORNERS : ROOF_CORNERS, count);
        } else gl.drawArrays(gl.TRIANGLES, 0, hasWalls ? count : block.roofCorners);
      }
    }
  }

  #drawHouses(
    shared: Record<string, Uniform>,
    blocks: Seen,
    now: number,
    /** How high the reader is above the flat map. Null if the view is tilted. */
    flatFromM: number | null,
  ): void {
    const gl = this.#gl;
    const isTall = flatFromM === null;
    const share = isTall ? 1 : (OUTLINES_M[1] - flatFromM) / (OUTLINES_M[1] - OUTLINES_M[0]);
    if (share <= 0) return;
    const { boxes, buildings } = this.#programs;
    const reachM = this.#power.housesM;
    const values = { ...shared, uReachM: reachM, uIsStairs: 0, uShare: Math.min(1, share) };
    const near = blocks.filter(({ awayM }) => awayM < reachM);
    gl.enable(gl.BLEND);
    if (!isTall) gl.depthMask(false);
    this.#eachHouse(near, now, boxes, buildings, values, isTall);
    const close = blocks.filter(({ awayM }) => awayM < STAIRS_M);
    if (isTall && close.length > 0) {
      boxes.use({ ...values, uReachM: STAIRS_M, uIsStairs: 1 });
      for (const { block } of close) {
        boxes.set({ uOrigin: block.origin, uGrown: grownShare(block, now) });
        gl.bindVertexArray(block.boxes.shape);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, ALL_CORNERS, block.boxes.count);
      }
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  #drawFoots(shared: Record<string, Uniform>, blocks: Seen, now: number): void {
    const gl = this.#gl;
    const { foots } = this.#programs;
    const reachM = this.#power.housesM;
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    foots.use({ ...shared, uReachM: reachM });
    for (const { block, awayM } of blocks) {
      if (awayM > reachM * 0.55) continue;
      foots.set({ uOrigin: block.origin, uGrown: grownShare(block, now) });
      gl.bindVertexArray(block.foots.shape);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, ROOF_CORNERS, block.foots.count);
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  #eachTree(blocks: Seen, program: Program): void {
    const gl = this.#gl;
    for (const { block, awayM } of blocks) {
      if (awayM > this.#power.treesM || block.trees.count === 0) continue;
      program.set({ uOrigin: block.origin });
      gl.bindVertexArray(block.trees.shape);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, block.trees.count);
    }
  }

  #drawTrees(shared: Record<string, Uniform>, blocks: Seen): void {
    const gl = this.#gl;
    // Soft edges without sorting: the card turns the see-through share into fewer samples.
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    this.#programs.trees.use({ ...shared, uReachM: this.#power.treesM });
    this.#eachTree(blocks, this.#programs.trees);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  }

  /** Are parts still growing out of the ground? */
  isGrowing(now: number): boolean {
    return (
      [...this.#blocks.values()].some(({ arrivedAt }) => now - arrivedAt < GROWS_MS) ||
      this.#paths.some(({ startedAt }) => now - startedAt < PATH_GROWS_MS + 50)
    );
  }
}

function grownShare({ arrivedAt }: Block, now: number): number {
  return 1 - (1 - Math.min(1, (now - arrivedAt) / GROWS_MS)) ** 3;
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
