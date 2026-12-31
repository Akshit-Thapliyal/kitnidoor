/** Loads and prepares parts of the map away from the page, so that moving it never waits. */
import {
  decodePart,
  type Bits,
  type Grey,
  type Heights,
  type MapLine,
  type MapName,
} from '../format.ts';
import {
  boxMesh,
  buildingMesh,
  lineMesh,
  reliefPicture,
  treeMesh,
  type BuildingMesh,
  type LineMesh,
} from '../mesh.ts';
import type { Point } from '../projection.ts';
import { BLOCKS_M } from '../tiles.ts';

export type Wanted =
  | { kind: 'base' | 'fine'; steepness: number }
  | { kind: 'picture' }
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
  /** The main roads again, for the cars. */
  roads: MapLine[];
  names: MapName[];
}
export interface FinePart {
  kind: 'fine';
  near: Heights;
  nearRelief: Uint8Array;
}
export interface PicturePart {
  kind: 'picture';
  /** The picture and smaller copies of it, for the parts that lie far away. */
  sizes: ImageBitmap[];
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
}
export type Part = BasePart | FinePart | PicturePart | StreetsPart | BlockPart;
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
  const part = await loadPart(url);
  if (kind === 'streets') {
    const lines = lineMesh(part.lines);
    return [{ kind, lines }, [lines.segments.buffer]];
  }
  if (kind === 'block') {
    const boxes = boxMesh(part.boxes, part.origin, BLOCKS_M);
    const buildings = buildingMesh(part.buildings, part.origin);
    const trees = part.trees ? treeMesh(part.trees, BLOCKS_M) : new Uint8Array(0);
    return [
      { kind, origin: part.origin, boxes, buildings, trees },
      [boxes.buffer, buildings.corners.buffer, buildings.triangles.buffer, trees.buffer],
    ];
  }
  const near = part.heights.at(-1);
  if (!near) throw new Error('The map file has no ground');
  const nearRelief = reliefPicture(near, request.steepness);
  if (kind === 'fine') {
    return [{ kind, near, nearRelief }, [near.metres.buffer, nearRelief.buffer]];
  }
  const [far] = part.heights;
  const { glow, blocks, names } = part;
  if (!far || !glow || !blocks) throw new Error('The map file is not complete');
  const farRelief = reliefPicture(far, request.steepness);
  const lines = lineMesh(part.lines);
  const roads = part.lines.filter((line) => !['river', 'rail'].includes(line.kind));
  return [
    { kind, far, near, farRelief, nearRelief, glow, blocks, lines, roads, names },
    [
      far.metres.buffer,
      near.metres.buffer,
      farRelief.buffer,
      nearRelief.buffer,
      lines.segments.buffer,
    ],
  ];
}

addEventListener('message', ({ data }: MessageEvent<Request>) => {
  const { key } = data;
  prepare(data).then(
    ([part, transfer]) => postMessage({ key, part } satisfies Answer, { transfer }),
    (error: unknown) => postMessage({ key, problem: String(error) } satisfies Answer),
  );
});
