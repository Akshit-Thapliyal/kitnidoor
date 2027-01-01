/**
 * Reads parts of "cloud optimised" TIFF pictures over the network. Such a file holds the picture in
 * squares, several times in smaller and smaller sizes, and a table that says where each square is.
 * So a 330 MB file can answer a question about one town with a few MB.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';

const FOLDER = path.resolve(import.meta.dirname, '../../../data/map-raw/tiles');
const TAG = {
  width: 256,
  height: 257,
  compression: 259,
  samples: 277,
  predictor: 317,
  tileWidth: 322,
  tileHeight: 323,
  offsets: 324,
  lengths: 325,
};
const BYTES: Record<number, number> = { 3: 2, 4: 4, 12: 8 };
const HEAD_BYTES = 65_536;
const LOADS_AT_ONCE = 10;

let running = 0;
const waiting: (() => void)[] = [];
async function loadRange(url: string, from: number, length: number): Promise<Buffer> {
  const name = `${url.split('/').slice(-2).join('-')}-${from}.bin`;
  const file = path.join(FOLDER, name);
  if (existsSync(file)) return readFileSync(file);
  if (running >= LOADS_AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url, {
          headers: { range: `bytes=${from}-${from + length - 1}` },
          signal: AbortSignal.timeout(90_000),
        });
        if (response.status !== 206) throw new Error(`${url} answered ${response.status}`);
        const bytes = Buffer.from(await response.arrayBuffer());
        mkdirSync(FOLDER, { recursive: true });
        writeFileSync(file, bytes);
        return bytes;
      } catch (error) {
        if (attempt === 3) throw error;
      }
    }
  } finally {
    running--;
    waiting.shift()?.();
  }
}

/** One size of the picture. */
export interface Level {
  width: number;
  height: number;
  /** Loads the squares that touch a part of the picture, given in pixels. */
  load(left: number, top: number, right: number, bottom: number): Promise<void>;
  /** The value of a loaded pixel, or undefined outside. */
  at(column: number, row: number, sample: number): number | undefined;
  /** Loads a part and returns it as one list of bytes, row by row. */
  read(left: number, top: number, width: number, height: number): Promise<Uint8Array>;
}

export async function openTiff(url: string): Promise<Level[]> {
  const head = await loadRange(url, 0, HEAD_BYTES);
  if (head.toString('latin1', 0, 2) !== 'II' || head.readUInt16LE(2) !== 42) {
    throw new Error(`${url} is not a TIFF that this reader knows`);
  }
  const levels: Level[] = [];
  for (let at = head.readUInt32LE(4); at > 0;) {
    const count = head.readUInt16LE(at);
    const tags = new Map<number, number[]>();
    for (let entry = 0; entry < count; entry++) {
      const place = at + 2 + entry * 12;
      const [id, type] = [head.readUInt16LE(place), head.readUInt16LE(place + 2)];
      const bytes = BYTES[type];
      if (!bytes || !Object.values<number>(TAG).includes(id)) continue;
      const amount = head.readUInt32LE(place + 4);
      let from = place + 8;
      let source = head;
      if (amount * bytes > 4) {
        from = head.readUInt32LE(place + 8);
        if (from + amount * bytes > head.length) {
          source = await loadRange(url, from, amount * bytes);
          from = 0;
        }
      }
      tags.set(
        id,
        Array.from({ length: amount }, (_, index) => {
          const position = from + index * bytes;
          if (type === 3) return source.readUInt16LE(position);
          return type === 4 ? source.readUInt32LE(position) : source.readDoubleLE(position);
        }),
      );
    }
    levels.push(levelOf(url, tags));
    at = head.readUInt32LE(at + 2 + count * 12);
  }
  return levels;
}

function levelOf(url: string, tags: Map<number, number[]>): Level {
  const one = (id: number) => tags.get(id)?.[0] ?? 0;
  const [width, height] = [one(TAG.width), one(TAG.height)];
  const [tileWidth, tileHeight] = [one(TAG.tileWidth), one(TAG.tileHeight)];
  const samples = one(TAG.samples);
  const across = Math.ceil(width / tileWidth);
  const down = Math.ceil(height / tileHeight);
  const tiles = new Map<number, Uint8Array | Float32Array>();
  const level: Level = {
    width,
    height,
    async read(left, top, partWidth, partHeight) {
      await level.load(left, top, left + partWidth - 1, top + partHeight - 1);
      const out = new Uint8Array(partWidth * partHeight * samples);
      for (const [index, tile] of tiles) {
        const tileLeft = (index % across) * tileWidth;
        const tileTop = Math.floor(index / across) * tileHeight;
        const from = Math.max(left, tileLeft);
        const to = Math.min(left + partWidth, tileLeft + tileWidth);
        if (from >= to) continue;
        const firstRow = Math.max(top, tileTop);
        for (let row = firstRow; row < Math.min(top + partHeight, tileTop + tileHeight); row++) {
          const start = ((row - tileTop) * tileWidth + from - tileLeft) * samples;
          out.set(
            tile.subarray(start, start + (to - from) * samples),
            ((row - top) * partWidth + from - left) * samples,
          );
        }
      }
      return out;
    },
    async load(left, top, right, bottom) {
      const wanted: number[] = [];
      const limit = (value: number, most: number) => Math.min(most, Math.max(0, Math.floor(value)));
      for (
        let row = limit(top / tileHeight, down - 1);
        row <= limit(bottom / tileHeight, down - 1);
        row++
      ) {
        for (
          let column = limit(left / tileWidth, across - 1);
          column <= limit(right / tileWidth, across - 1);
          column++
        ) {
          if (!tiles.has(row * across + column)) wanted.push(row * across + column);
        }
      }
      await Promise.all(
        wanted.map(async (index) => {
          const length = tags.get(TAG.lengths)?.[index] ?? 0;
          // Squares without any data are left out of the file.
          if (length === 0) return;
          const raw = inflateSync(
            await loadRange(url, tags.get(TAG.offsets)?.[index] ?? 0, length),
          );
          const predictor = one(TAG.predictor);
          if (predictor === 3) tiles.set(index, undoFloatPredictor(raw, tileWidth, tileHeight));
          else if (predictor === 2) {
            tiles.set(index, undoPredictor(raw, tileWidth * samples, samples));
          } else tiles.set(index, raw);
        }),
      );
    },
    at(column, row, sample) {
      if (column < 0 || row < 0 || column >= width || row >= height) return undefined;
      const tile = tiles.get(
        Math.floor(row / tileHeight) * across + Math.floor(column / tileWidth),
      );
      return tile?.[((row % tileHeight) * tileWidth + (column % tileWidth)) * samples + sample];
    },
  };
  return level;
}

/** Undoes "predictor 2": each value is the difference from the pixel on its left. */
export function undoPredictor(raw: Uint8Array, rowLength: number, samples: number): Uint8Array {
  for (let at = 0; at < raw.length; at++) {
    if (at % rowLength >= samples) raw[at] = ((raw[at] ?? 0) + (raw[at - samples] ?? 0)) & 255;
  }
  return raw;
}

/**
 * Undoes "predictor 3": each row holds first all highest bytes of its numbers, then all second
 * bytes and so on, and every byte is the difference from the one before it.
 */
export function undoFloatPredictor(raw: Uint8Array, width: number, height: number): Float32Array {
  const rowBytes = width * 4;
  const out = new Float32Array(width * height);
  const bytes = new DataView(out.buffer);
  for (let row = 0; row < height; row++) {
    const from = row * rowBytes;
    for (let at = from + 1; at < from + rowBytes; at++) {
      raw[at] = ((raw[at] ?? 0) + (raw[at - 1] ?? 0)) & 255;
    }
    for (let column = 0; column < width; column++) {
      for (let part = 0; part < 4; part++) {
        bytes.setUint8(
          (row * width + column) * 4 + 3 - part,
          raw[from + part * width + column] ?? 0,
        );
      }
    }
  }
  return out;
}
