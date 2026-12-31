/**
 * Cuts the satellite picture into tiles of 512 x 512 pixels in several sizes. Run with
 * `npm run map:pictures`. It also keeps the whole picture in data/, where `build.ts` finds the trees.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { PICTURE_PIXELS } from '@kitnidoor/map';
import { DETAIL_HALF_M, WORLD_HALF_M } from './area.ts';
import { mosaic } from './imagery.ts';

const RAW = path.resolve(import.meta.dirname, '../../../data/map-raw');
const OUT = path.resolve(import.meta.dirname, '../../../apps/web/public/map/pictures');
const QUALITY = 0.72;
/** Far corners that no picture covers. Haze hides them on the map. */
const EMPTY = [58, 66, 52];

interface Picture {
  size: number;
  pixels: Uint8Array;
}
function halve({ size, pixels }: Picture): Picture {
  const half = size / 2;
  const out = new Uint8Array(half * half * 3);
  for (let row = 0; row < half; row++) {
    for (let column = 0; column < half; column++) {
      for (let sample = 0; sample < 3; sample++) {
        const from = (row * 2 * size + column * 2) * 3 + sample;
        const below = from + size * 3;
        const sum =
          (pixels[from] ?? 0) +
          (pixels[from + 3] ?? 0) +
          (pixels[below] ?? 0) +
          (pixels[below + 3] ?? 0);
        out[(row * half + column) * 3 + sample] = sum / 4;
      }
    }
  }
  return { size: half, pixels: out };
}

const [near, far] = await Promise.all([
  mosaic(DETAIL_HALF_M, PICTURE_PIXELS * 16, 0),
  mosaic(WORLD_HALF_M, PICTURE_PIXELS * 4, 3),
]);
for (const pixels of [near, far]) {
  for (let at = 0; at < pixels.length; at += 3) {
    // Continues the picture sideways into the gap.
    if (!pixels[at]) pixels.set(at > 2 ? pixels.subarray(at - 3, at) : EMPTY, at);
  }
}
mkdirSync(RAW, { recursive: true });
writeFileSync(path.join(RAW, 'ground.rgb'), near);

/** Chrome is here already for the browser tests, and writes small WebP pictures. */
const browser = await chromium.launch(process.env.CI ? {} : { channel: 'chrome' });
const page = await browser.newPage();
rmSync(OUT, { recursive: true, force: true });
let bytes = 0;
let count = 0;

/** `level` counts halvings of the whole world, so that names of tiles fit those of the ground. */
async function cut(picture: Picture, level: number, firstTile: number): Promise<void> {
  const across = picture.size / PICTURE_PIXELS;
  mkdirSync(path.join(OUT, String(level)), { recursive: true });
  for (let y = 0; y < across; y++) {
    for (let x = 0; x < across; x++) {
      const tile = Buffer.alloc(PICTURE_PIXELS ** 2 * 3);
      for (let row = 0; row < PICTURE_PIXELS; row++) {
        const from = ((y * PICTURE_PIXELS + row) * picture.size + x * PICTURE_PIXELS) * 3;
        tile.set(
          picture.pixels.subarray(from, from + PICTURE_PIXELS * 3),
          row * PICTURE_PIXELS * 3,
        );
      }
      const webp = await page.evaluate(
        async ({ data, size, quality }) => {
          const raw = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
          const image = new ImageData(size, size);
          for (let pixel = 0; pixel < size * size; pixel++) {
            image.data.set(raw.subarray(pixel * 3, pixel * 3 + 3), pixel * 4);
            image.data[pixel * 4 + 3] = 255;
          }
          const canvas = new OffscreenCanvas(size, size);
          canvas.getContext('2d')?.putImageData(image, 0, 0);
          const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
          const out = new Uint8Array(await blob.arrayBuffer());
          let text = '';
          for (const byte of out) text += String.fromCharCode(byte);
          return btoa(text);
        },
        { data: tile.toString('base64'), size: PICTURE_PIXELS, quality: QUALITY },
      );
      const file = Buffer.from(webp, 'base64');
      // Rows of the picture run from north to south, tile numbers from south to north.
      const name = `${firstTile + x}-${firstTile + across - 1 - y}.webp`;
      writeFileSync(path.join(OUT, String(level), name), file);
      bytes += file.length;
      count++;
    }
  }
}
let picture: Picture = { size: PICTURE_PIXELS * 16, pixels: near };
for (const [level, firstTile] of [
  [6, 24],
  [5, 12],
  [4, 6],
  [3, 3],
] as const) {
  await cut(picture, level, firstTile);
  picture = halve(picture);
}
picture = { size: PICTURE_PIXELS * 4, pixels: far };
for (const level of [2, 1, 0]) {
  await cut(picture, level, 0);
  if (level > 0) picture = halve(picture);
}
await browser.close();
console.log(`${count} pictures, ${(bytes / 1e6).toFixed(1)} MB`);
