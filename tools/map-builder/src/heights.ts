/**
 * Reads ground heights from the Copernicus GLO-30 satellite model: one TIFF for each square degree,
 * in an open bucket without a key. Only the tiles that touch our area are loaded.
 */
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';

const FOLDER = path.resolve(import.meta.dirname, '../../../data/map-raw');
const TAGS = {
  width: 256,
  height: 257,
  tileWidth: 322,
  tileHeight: 323,
  offsets: 324,
  lengths: 325,
};
const PIXEL_SCALE = 33550;
const ORIGIN = 33922;

const nameOf = (lng: number, lat: number) =>
  `Copernicus_DSM_COG_10_N${String(lat).padStart(2, '0')}_00_E${String(lng).padStart(3, '0')}_00_DEM`;

async function loadRange(name: string, from: number, length: number): Promise<Buffer> {
  const file = path.join(FOLDER, `${name}-${from}.bin`);
  if (existsSync(file)) return readFileSync(file);
  const response = await fetch(`https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`, {
    headers: { range: `bytes=${from}-${from + length - 1}` },
    signal: AbortSignal.timeout(60_000),
  });
  if (response.status !== 206) throw new Error(`The height data answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  mkdirSync(FOLDER, { recursive: true });
  writeFileSync(file, bytes);
  return bytes;
}

/**
 * Undoes "predictor 3": each row holds first all highest bytes of its numbers, then all second
 * bytes and so on, and every byte is the difference from the one before it.
 */
export function undoFloatPredictor(row: Buffer, width: number): Float32Array {
  for (let at = 1; at < row.length; at++) row[at] = ((row[at] ?? 0) + (row[at - 1] ?? 0)) & 255;
  const bytes = Buffer.alloc(4);
  return Float32Array.from({ length: width }, (_, column) => {
    for (let part = 0; part < 4; part++) bytes[part] = row[part * width + column] ?? 0;
    return bytes.readFloatBE(0);
  });
}

interface Square {
  /** Height at a pixel of this square degree. */
  at(column: number, row: number): number;
  west: number;
  north: number;
  stepLng: number;
  stepLat: number;
}

async function openSquare(
  lng: number,
  lat: number,
  area: { west: number; south: number; east: number; north: number },
): Promise<Square> {
  const name = nameOf(lng, lat);
  const head = await loadRange(name, 0, 16_384);
  if (head.toString('latin1', 0, 2) !== 'II') throw new Error('The byte order is not supported');
  const directory = head.readUInt32LE(4);
  const tag = (id: number): number[] => {
    for (let entry = 0; entry < head.readUInt16LE(directory); entry++) {
      const at = directory + 2 + entry * 12;
      if (head.readUInt16LE(at) !== id) continue;
      const type = head.readUInt16LE(at + 2);
      const count = head.readUInt32LE(at + 4);
      const bytes = type === 3 ? 2 : type === 12 ? 8 : 4;
      const from = count * bytes <= 4 ? at + 8 : head.readUInt32LE(at + 8);
      return Array.from({ length: count }, (_, index) => {
        const place = from + index * bytes;
        if (type === 3) return head.readUInt16LE(place);
        return type === 12 ? head.readDoubleLE(place) : head.readUInt32LE(place);
      });
    }
    throw new Error(`The height file has no tag ${id}`);
  };
  const one = (id: number) => tag(id)[0] ?? 0;
  const [width, tileWidth, tileHeight] = [
    one(TAGS.width),
    one(TAGS.tileWidth),
    one(TAGS.tileHeight),
  ];
  const [stepLng = 0, stepLat = 0] = tag(PIXEL_SCALE);
  const [, , , west = 0, north = 0] = tag(ORIGIN);
  const across = Math.ceil(width / tileWidth);
  const offsets = tag(TAGS.offsets);
  const lengths = tag(TAGS.lengths);

  const tiles = new Map<number, Float32Array[]>();
  const columnOf = (value: number) => Math.floor((value - west) / stepLng / tileWidth);
  const rowOf = (value: number) => Math.floor((north - value) / stepLat / tileHeight);
  const lastRow = offsets.length / across - 1;
  for (
    let row = Math.max(0, rowOf(area.north));
    row <= Math.min(lastRow, rowOf(area.south));
    row++
  ) {
    for (
      let column = Math.max(0, columnOf(area.west));
      column <= Math.min(across - 1, columnOf(area.east));
      column++
    ) {
      const index = row * across + column;
      const packed = await loadRange(name, offsets[index] ?? 0, lengths[index] ?? 0);
      const raw = inflateSync(packed);
      const rowBytes = tileWidth * 4;
      tiles.set(
        index,
        Array.from({ length: tileHeight }, (_, line) =>
          undoFloatPredictor(raw.subarray(line * rowBytes, (line + 1) * rowBytes), tileWidth),
        ),
      );
    }
  }
  return {
    west,
    north,
    stepLng,
    stepLat,
    at(column, row) {
      const tile = tiles.get(
        Math.floor(row / tileHeight) * across + Math.floor(column / tileWidth),
      );
      const height = tile?.[row % tileHeight]?.[column % tileWidth];
      if (height === undefined) throw new Error('A height outside the loaded tiles was asked for');
      return height;
    },
  };
}

/** Heights for any place in the area, blended between the four nearest measurements. */
export async function openHeights(area: {
  west: number;
  south: number;
  east: number;
  north: number;
}): Promise<(lng: number, lat: number) => number> {
  const margin = 0.002;
  const wide = {
    west: area.west - margin,
    south: area.south - margin,
    east: area.east + margin,
    north: area.north + margin,
  };
  const squares = new Map<string, Square>();
  for (let lat = Math.floor(wide.south); lat <= Math.floor(wide.north); lat++) {
    for (let lng = Math.floor(wide.west); lng <= Math.floor(wide.east); lng++) {
      squares.set(`${lng},${lat}`, await openSquare(lng, lat, wide));
    }
  }
  const [any] = squares.values();
  if (!any) throw new Error('The area is empty');
  const { stepLng, stepLat } = any;
  /** The pixel of the whole grid, counted from 0 degrees, so that squares join without a gap. */
  const pixel = (column: number, row: number): number => {
    const lng = column * stepLng;
    const lat = row * stepLat;
    const square = squares.get(`${Math.floor(lng + 1e-7)},${Math.ceil(lat - 1e-7) - 1}`);
    if (!square) throw new Error(`No heights at ${lng}, ${lat}`);
    return square.at(
      Math.round((lng - square.west) / stepLng - 0.01),
      Math.round((square.north - lat) / stepLat - 0.01),
    );
  };
  return (lng, lat) => {
    const [x, y] = [lng / stepLng, lat / stepLat];
    const [column, row] = [Math.floor(x), Math.floor(y)];
    const [right, up] = [x - column, y - row];
    const low = pixel(column, row) * (1 - right) + pixel(column + 1, row) * right;
    const high = pixel(column, row + 1) * (1 - right) + pixel(column + 1, row + 1) * right;
    return low * (1 - up) + high * up;
  };
}
