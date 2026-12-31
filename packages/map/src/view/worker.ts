/** Loads and prepares the map away from the page, so that scrolling and buttons never wait. */
import { decodeCity, type City, type Heights, type MapName } from '../city.ts';
import { Ground } from '../ground.ts';
import {
  buildingMesh,
  lineMesh,
  reliefPicture,
  type BuildingMesh,
  type LineMesh,
} from '../mesh.ts';

export interface WorkerRequest {
  baseUrl: string;
  detailUrl: string;
  every: number;
  steepness: number;
}
export interface BasePart {
  part: 'base';
  center: City['center'];
  halfSizeM: number;
  heights: Heights;
  relief: Uint8Array;
  cover: { size: number; pixels: Uint8Array };
  lines: LineMesh;
  names: MapName[];
}
export interface DetailPart {
  part: 'detail';
  lines: LineMesh;
  buildings: BuildingMesh;
}
export type WorkerAnswer = BasePart | DetailPart | { part: 'problem'; message: string };

async function load(url: string): Promise<City> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`The map answered ${response.status}`);
  const unpacked = response.body.pipeThrough(new DecompressionStream('gzip'));
  return decodeCity(new Uint8Array(await new Response(unpacked).arrayBuffer()));
}

async function prepare({ baseUrl, detailUrl, every, steepness }: WorkerRequest): Promise<void> {
  const detailLoads = load(detailUrl);
  // Handled below. Without this, a failure during the first part counts as unhandled.
  detailLoads.catch(() => undefined);
  const { heights, cover, halfSizeM, center, lines, names } = await load(baseUrl);
  if (!heights || !cover) throw new Error('The map file has no ground');
  const ground = new Ground(heights, halfSizeM, every, steepness);
  const base: BasePart = {
    part: 'base',
    center,
    halfSizeM,
    relief: reliefPicture(heights, halfSizeM, steepness),
    heights: { size: ground.size, metres: ground.heightsM },
    cover,
    lines: lineMesh(lines, ground),
    names,
  };
  postMessage(base);
  const more = await detailLoads;
  const detail: DetailPart = {
    part: 'detail',
    lines: lineMesh(more.lines, ground),
    buildings: buildingMesh(more.buildings, ground),
  };
  postMessage(detail, {
    transfer: [
      detail.lines.segments.buffer,
      detail.buildings.corners,
      detail.buildings.triangles.buffer,
    ],
  });
}

addEventListener('message', ({ data }: MessageEvent<WorkerRequest>) => {
  prepare(data).catch((error: unknown) => {
    postMessage({ part: 'problem', message: String(error) } satisfies WorkerAnswer);
  });
});
