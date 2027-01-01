/**
 * The five sheets on the home page: one piece of the map, taken apart into its layers. Everything
 * comes from our own map files, so the sheets show what is really in them.
 */
import {
  BLOCKS_M,
  DETAIL_M,
  STREETS_M,
  decodePart,
  heightIn,
  projectionAt,
  type Heights,
  type LineKind,
  type MapPart,
  type Point,
} from '@kitnidoor/map';
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

const MAP = path.resolve(import.meta.dirname, '../../../apps/web/public/map');
const RAW = path.resolve(import.meta.dirname, '../../../data/map-raw');
const OUT = path.resolve(import.meta.dirname, '../../../apps/web/public/pictures/sheets');
/** Rajpur: where the town ends and the Himalaya begins. */
const [middleX, middleY] = projectionAt(78.04, 30.33).toMetres(78.0905, 30.3835);
const SIZE_M = 4200;
const PIXELS = 900;
const scale = PIXELS / SIZE_M;

const read = (name: string) => decodePart(gunzipSync(readFileSync(path.join(MAP, name))));
const place = ([x, y]: Point): Point => [
  Math.round((x - middleX + SIZE_M / 2) * scale * 10) / 10,
  Math.round((middleY + SIZE_M / 2 - y) * scale * 10) / 10,
];

/** Files that touch the sheet. */
function tiles(folder: string, sizeM: number): MapPart[] {
  const cell = (value: number) => Math.floor((value + DETAIL_M / 2) / sizeM);
  const found: MapPart[] = [];
  for (let y = cell(middleY - SIZE_M / 2); y <= cell(middleY + SIZE_M / 2); y++) {
    for (let x = cell(middleX - SIZE_M / 2); x <= cell(middleX + SIZE_M / 2); x++) {
      found.push(read(`${folder}/${x}-${y}.kdm`));
    }
  }
  return found;
}

/** Light from the upper left, as on printed maps, and a line for every 50 metres of height. */
function relief(heights: Heights): string {
  const pixels = new Uint8Array(PIXELS * PIXELS * 3);
  const stepM = 1 / scale;
  const heightAt = (column: number, row: number) =>
    heightIn(heights, middleX - SIZE_M / 2 + column * stepM, middleY + SIZE_M / 2 - row * stepM);
  for (let row = 0; row < PIXELS; row++) {
    for (let column = 0; column < PIXELS; column++) {
      const here = heightAt(column, row);
      const reach = 4;
      const east =
        (heightAt(column + reach, row) - heightAt(column - reach, row)) / (2 * reach * stepM);
      const north =
        (heightAt(column, row - reach) - heightAt(column, row + reach)) / (2 * reach * stepM);
      const steep = Math.hypot(east, north, 0.5);
      const light = (-east * -0.55 + -north * 0.55 + 0.5 * 0.62) / steep;
      const nextTo = [heightAt(column + 1, row), heightAt(column, row + 1)];
      const isLine = nextTo.some((other) => Math.floor(other / 50) !== Math.floor(here / 50));
      const bright = Math.min(1, Math.max(0, 0.42 + light * 0.62)) * (isLine ? 0.86 : 1);
      const at = (row * PIXELS + column) * 3;
      // Cool in the shade, warm in the light.
      pixels[at] = 96 + bright * 154;
      pixels[at + 1] = 118 + bright * 130;
      pixels[at + 2] = 128 + bright * 110;
    }
  }
  return Buffer.from(pixels).toString('base64');
}

/** Woods, from the land cover: one cell for every ten metres, south row first. */
function woods(): string {
  const cover = readFileSync(path.join(RAW, 'cover.bin'));
  const size = Math.sqrt(cover.length);
  const cells = Math.round(SIZE_M / 10);
  const first = (middle: number) => Math.round((middle - SIZE_M / 2 + DETAIL_M / 2) / 10);
  const [left, low] = [first(middleX), first(middleY)];
  const pixels = new Uint8Array(cells * cells);
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const isWood = cover[(low + cells - 1 - row) * size + left + column] === 10;
      pixels[row * cells + column] = isWood ? 1 : 0;
    }
  }
  return Buffer.from(pixels).toString('base64');
}

interface Stroke {
  line: Point[];
  colour: string;
  width: number;
}
interface Shape {
  rings: Point[][];
  colour: string;
  edge?: string;
}
interface Sheet {
  name: string;
  pixels?: string;
  woods?: string;
  shapes: Shape[];
  strokes: Stroke[];
}

const ROADS: Partial<Record<LineKind, [width: number, colour: string, edge: string]>> = {
  path: [1.2, '#a39a86', ''],
  service: [2.4, '#ffffff', '#a9a497'],
  street: [3.6, '#ffffff', '#a09b8d'],
  tertiary: [5.5, '#ffffff', '#8f8a7c'],
  secondary: [7, '#ffffff', '#8f8a7c'],
  primary: [8, '#ffd777', '#c08a1c'],
  trunk: [9, '#ffc04a', '#b87a10'],
};
const LAND: Partial<Record<string, string>> = {
  park: '#8fce95',
  pitch: '#79c183',
  campus: '#ead9b4',
  hospital: '#f2c9c6',
  works: '#d9d2e6',
  military: '#dcd6bd',
  sand: '#ecdcae',
  wetland: '#a9d9c6',
  water: '#63b7dc',
  square: '#e6e0d2',
};

const base = read('base.kdm');
const [near] = read('fine.kdm').heights;
if (!near) throw new Error('fine.kdm has no heights');
const streets = tiles('streets', STREETS_M);
const blocks = tiles('blocks', BLOCKS_M);
const lines = [base, ...streets].flatMap((part) => part.lines);

const land: Sheet = { name: 'land', woods: woods(), shapes: [], strokes: [] };
for (const { kind, rings } of [base, ...streets].flatMap((part) => part.areas)) {
  land.shapes.push({ rings: rings.map((ring) => ring.map(place)), colour: LAND[kind] ?? '#ddd' });
}
for (const { kind, points } of lines) {
  if (kind !== 'river' && kind !== 'stream') continue;
  land.strokes.push({
    line: points.map(place),
    colour: '#3d9fc9',
    width: kind === 'river' ? 6 : 2.5,
  });
}

const roads: Sheet = { name: 'roads', shapes: [], strokes: [] };
const order = Object.keys(ROADS) as LineKind[];
for (const isEdge of [true, false]) {
  for (const wanted of order) {
    const [width, colour, edge] = ROADS[wanted]!;
    for (const { kind, points } of lines) {
      if (kind !== wanted || (isEdge && !edge)) continue;
      const line = points.map(place);
      roads.strokes.push({ line, colour: isEdge ? edge : colour, width: width + (isEdge ? 2 : 0) });
    }
  }
}

const houses: Sheet = { name: 'houses', shapes: [], strokes: [] };
for (const { buildings, boxes } of blocks) {
  for (const { ring } of buildings) {
    houses.shapes.push({ rings: [ring.map(place)], colour: '#c9785a', edge: '#8d4a32' });
  }
  for (const { at, lengthM, widthM, angleDeg } of boxes) {
    const angle = (angleDeg * Math.PI) / 180;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const ring = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a = 0, b = 0]): Point => {
      const [along, across] = [(a * lengthM) / 2, (b * widthM) / 2];
      return place([at[0] + along * cos - across * sin, at[1] + along * sin + across * cos]);
    });
    houses.shapes.push({ rings: [ring], colour: '#c9785a', edge: '#8d4a32' });
  }
}

const sheets: Sheet[] = [
  { name: 'heights', pixels: relief(near), shapes: [], strokes: [] },
  land,
  roads,
  houses,
];
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch(process.env.CI ? {} : { channel: 'chrome' });
const page = await browser.newPage();
for (const sheet of sheets) {
  const webp = await page.evaluate(
    async ({ sheet: { pixels, woods, shapes, strokes }, size }) => {
      const canvas = new OffscreenCanvas(size, size);
      const paper = canvas.getContext('2d')!;
      if (pixels) {
        const raw = Uint8Array.from(atob(pixels), (letter) => letter.charCodeAt(0));
        const image = new ImageData(size, size);
        for (let pixel = 0; pixel < size ** 2; pixel++) {
          image.data.set(raw.subarray(pixel * 3, pixel * 3 + 3), pixel * 4);
          image.data[pixel * 4 + 3] = 255;
        }
        paper.putImageData(image, 0, 0);
      }
      if (woods) {
        const raw = Uint8Array.from(atob(woods), (letter) => letter.charCodeAt(0));
        const cells = Math.sqrt(raw.length);
        const small = new OffscreenCanvas(cells, cells);
        const image = new ImageData(cells, cells);
        for (const [cell, isWood] of raw.entries()) {
          image.data.set([143, 200, 150, isWood * 235], cell * 4);
        }
        small.getContext('2d')!.putImageData(image, 0, 0);
        paper.imageSmoothingQuality = 'high';
        paper.drawImage(small, 0, 0, size, size);
      }
      paper.lineJoin = 'round';
      paper.lineCap = 'round';
      for (const { rings, colour, edge } of shapes) {
        const path = new Path2D();
        for (const ring of rings) {
          for (const [at, [x, y]] of ring.entries()) {
            if (at === 0) path.moveTo(x, y);
            else path.lineTo(x, y);
          }
          path.closePath();
        }
        paper.fillStyle = colour;
        paper.fill(path, 'evenodd');
        if (!edge) continue;
        paper.strokeStyle = edge;
        paper.lineWidth = 0.6;
        paper.stroke(path);
      }
      for (const { line, colour, width } of strokes) {
        paper.beginPath();
        for (const [x, y] of line) paper.lineTo(x, y);
        paper.strokeStyle = colour;
        paper.lineWidth = width;
        paper.stroke();
      }
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.72 });
      let text = '';
      for (const byte of new Uint8Array(await blob.arrayBuffer())) {
        text += String.fromCharCode(byte);
      }
      return btoa(text);
    },
    { sheet, size: PIXELS },
  );
  const bytes = Buffer.from(webp, 'base64');
  writeFileSync(path.join(OUT, `${sheet.name}.webp`), bytes);
  console.log(sheet.name, `${Math.round(bytes.length / 1024)} KB`);
}
await browser.close();
