/** Loads and prepares parts of the map away from the page, so that moving it never waits. */
import {
  decodePart,
  type Bits,
  type Grey,
  type Heights,
  type MapName,
  type NamedWay,
} from '../format.ts';
import {
  areaMesh,
  boxMesh,
  buildingMesh,
  lineMesh,
  reliefPicture,
  ROUGH,
  trianglesOf,
  treeMesh,
  type AreaMesh,
  type BuildingMesh,
  type LineMesh,
} from '../mesh.ts';
import { boxAround } from '../polygon.ts';
import type { Point } from '../projection.ts';
import { BLOCKS_M } from '../tiles.ts';

export type Wanted =
  | { kind: 'base' | 'fine'; steepness: number }
  | { kind: 'picture' | 'cover' }
  | { kind: 'streets' }
  | { kind: 'block' };
export type Request = Wanted & { key: string; url: string };

export interface BasePart {
  kind: 'base';
  far: Heights;
  near: Heights;
  farRelief: Uint8Array;
  nearRelief: Uint8Array;
  glow: Grey;
  blocks: Bits;
  lines: LineMesh;
  areas: AreaMesh;
  /** The same for far away, with a fraction of the corners. */
  roughLines: LineMesh;
  roughAreas: AreaMesh;
  /** Lines to write names along. */
  ways: NamedWay[];
  names: MapName[];
}
export interface FinePart {
  kind: 'fine';
  far: Heights;
  farRelief: Uint8Array;
  near: Heights;
  nearRelief: Uint8Array;
}
export interface PicturePart {
  kind: 'picture';
  /** The picture and smaller copies of it, for the parts that lie far away. */
  sizes: ImageBitmap[];
}
/** How much wood, town and bare ground there is, as red, green and blue. */
export interface CoverPart {
  kind: 'cover';
  picture: ImageBitmap;
}
export interface StreetsPart {
  kind: 'streets';
  lines: LineMesh;
}
export interface BlockPart {
  kind: 'block';
  origin: Point;
  boxes: Uint8Array;
  buildings: BuildingMesh;
  trees: Uint8Array;
  /** A rectangle around every house, for the shade at its foot. */
  foots: Uint8Array;
}
export type Part = BasePart | CoverPart | FinePart | PicturePart | StreetsPart | BlockPart;
export type Answer = { key: string } & ({ part: Part } | { problem: string });

export const PICTURE_SIZES = [512, 256, 128, 64];

async function load(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response;
}
async function loadPart(url: string) {
  const { body } = await load(url);
  if (!body) throw new Error(`${url} is empty`);
  const unpacked = body.pipeThrough(new DecompressionStream('gzip'));
  return decodePart(new Uint8Array(await new Response(unpacked).arrayBuffer()));
}

const steepnessOf = (request: Request) => ('steepness' in request ? request.steepness : 1);

async function prepare(request: Request): Promise<[Part, Transferable[]]> {
  const { kind, url } = request;
  if (kind === 'picture') {
    const blob = await (await load(url)).blob();
    // The card counts rows from the south, pictures from the north.
    const sizes = await Promise.all(
      PICTURE_SIZES.map((size) =>
        createImageBitmap(blob, {
          imageOrientation: 'flipY',
          resizeWidth: size,
          resizeHeight: size,
          resizeQuality: 'medium',
          colorSpaceConversion: 'none',
        }),
      ),
    );
    return [{ kind, sizes }, sizes];
  }
  if (kind === 'cover') {
    const blob = await (await load(url)).blob();
    const picture = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
    return [{ kind, picture }, [picture]];
  }
  const part = await loadPart(url);
  if (kind === 'streets') {
    const lines = lineMesh(part.lines);
    return [{ kind, lines }, [lines.segments.buffer]];
  }
  if (kind === 'block') {
    const boxes = boxMesh(part.boxes, part.origin, BLOCKS_M);
    const buildings = buildingMesh(part.buildings, part.origin);
    const trees = part.trees ? treeMesh(part.trees, BLOCKS_M) : new Uint8Array(0);
    const around = part.buildings.map(({ heightM, ring }) => ({ ...boxAround(ring), heightM }));
    const foots = boxMesh([...part.boxes, ...around], part.origin, BLOCKS_M);
    return [
      { kind, origin: part.origin, boxes, buildings, trees, foots },
      [boxes.buffer, buildings.corners.buffer, trees.buffer, foots.buffer],
    ];
  }
  const [far, near] = part.heights;
  if (!far || !near) throw new Error('The map file has no ground');
  const farRelief = reliefPicture(far, steepnessOf(request));
  const nearRelief = reliefPicture(near, steepnessOf(request));
  const grounds = [far.metres.buffer, near.metres.buffer, farRelief.buffer, nearRelief.buffer];
  if (kind === 'fine') return [{ kind, far, farRelief, near, nearRelief }, grounds];
  const { glow, blocks, names, ways } = part;
  if (!glow || !blocks) throw new Error('The map file is not complete');
  const lines = lineMesh(part.lines);
  const land = trianglesOf(part.areas);
  const areas = areaMesh(land);
  const roughLines = lineMesh(part.lines, ROUGH);
  const roughAreas = areaMesh(land, ROUGH);
  const meshes = { lines, areas, roughLines, roughAreas };
  const buffers = [lines, roughLines].map(({ segments }) => segments.buffer);
  buffers.push(...[areas, roughAreas].map(({ corners }) => corners.buffer));
  return [
    { kind, far, near, farRelief, nearRelief, glow, blocks, ...meshes, ways, names },
    [...grounds, ...buffers],
  ];
}

addEventListener('message', ({ data }: MessageEvent<Request>) => {
  const { key } = data;
  prepare(data).then(
    ([part, transfer]) => postMessage({ key, part } satisfies Answer, { transfer }),
    (error: unknown) => postMessage({ key, problem: String(error) } satisfies Answer),
  );
});
