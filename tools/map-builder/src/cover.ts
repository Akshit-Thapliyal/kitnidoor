/**
 * What grows or stands on the ground, from ESA WorldCover 2021: every 10 m of the Earth sorted into
 * eleven classes. Free and open (CC BY 4.0), no key. Run with `npm run map:cover`.
 *
 * The map needs soft shapes, not pixels. So each class becomes a smooth density, and the graphics
 * card draws a sharp line where the density crosses one half. That line stays sharp at every size.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { boxOf, DETAIL_HALF_M, projection, WORLD_HALF_M } from './area.ts';
import { blur } from './blur.ts';
import { openTiff, type Level } from './tiff.ts';
import { openPacker } from './webp.ts';

const RAW = path.resolve(import.meta.dirname, '../../../data/map-raw');
const OUT = path.resolve(import.meta.dirname, '../../../apps/web/public/map/cover');
const PIXELS_PER_DEGREE = 12_000;
const SQUARE_DEG = 3;
const TREES = [10, 95];
const BUILT = [50];
/** Gravel of dry river beds, bare rock and snow. */
const BARE = [60, 70, 80];

/** The class of any place in a square around the middle. */
async function openClasses(halfM: number, level: number) {
  const box = boxOf(halfM + 500);
  const perDegree = PIXELS_PER_DEGREE / 2 ** level;
  const across = perDegree * SQUARE_DEG;
  const squares = new Map<string, Level>();
  const start = (value: number) => Math.floor(value / SQUARE_DEG) * SQUARE_DEG;
  for (let south = start(box.south); south <= box.north; south += SQUARE_DEG) {
    for (let west = start(box.west); west <= box.east; west += SQUARE_DEG) {
      const name = `N${String(south).padStart(2, '0')}E${String(west).padStart(3, '0')}`;
      const levels = await openTiff(
        'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/' +
          `ESA_WorldCover_10m_2021_v200_${name}_Map.tif`,
      );
      const picture = levels[level];
      if (!picture) throw new Error(`${name} has no size ${level}`);
      await picture.load(
        (box.west - west) * perDegree,
        (south + SQUARE_DEG - box.north) * perDegree,
        (box.east - west) * perDegree,
        (south + SQUARE_DEG - box.south) * perDegree,
      );
      squares.set(`${west},${south}`, picture);
    }
  }
  return (lng: number, lat: number): number => {
    const [west, south] = [start(lng), start(lat)];
    const column = Math.min(across - 1, Math.floor((lng - west) * perDegree));
    const row = Math.min(across - 1, Math.floor((south + SQUARE_DEG - lat) * perDegree));
    return squares.get(`${west},${south}`)?.at(column, row, 0) ?? 0;
  };
}

/** North row first. Red is trees, green is buildings, blue is bare ground. */
async function picture(halfM: number, size: number, level: number, samples: number, soft: number) {
  const classAt = await openClasses(halfM, level);
  const kinds = [TREES, BUILT, BARE].map((classes) => ({
    classes: new Set(classes),
    share: new Float32Array(size * size),
  }));
  const stepM = (2 * halfM) / size;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      for (let sample = 0; sample < samples ** 2; sample++) {
        const [u, v] = [sample % samples, Math.floor(sample / samples)];
        const found = classAt(
          ...projection.toLngLat(
            (column + (u + 0.5) / samples) * stepM - halfM,
            halfM - (row + (v + 0.5) / samples) * stepM,
          ),
        );
        for (const { classes, share } of kinds) {
          const at = row * size + column;
          if (classes.has(found)) share[at] = (share[at] ?? 0) + 1 / samples ** 2;
        }
      }
    }
  }
  const out = new Uint8Array(size * size * 3);
  for (const [channel, { share }] of kinds.entries()) {
    const smooth = blur(share, size, soft);
    for (let at = 0; at < smooth.length; at++) {
      out[at * 3 + channel] = Math.round(Math.min(1, smooth[at] ?? 0) * 255);
    }
  }
  return { out, classAt };
}

mkdirSync(OUT, { recursive: true });
const packer = await openPacker();
const near = await picture(DETAIL_HALF_M, 3072, 0, 3, 1);
const far = await picture(WORLD_HALF_M, 2048, 2, 2, 1);
for (const [name, { out }, size, quality] of [
  ['near', near, 3072, 0.82],
  ['far', far, 2048, 0.8],
] as const) {
  const file = await packer.pack(out, size, quality);
  writeFileSync(path.join(OUT, `${name}.webp`), file);
  console.log(`cover/${name}.webp: ${(file.length / 1e3).toFixed(0)} KB`);
}
await packer.close();

/** The classes themselves, for the trees and the names of the builder. South row first. */
const CELL_M = 10;
const cells = (2 * DETAIL_HALF_M) / CELL_M;
const classes = new Uint8Array(cells * cells);
for (let at = 0; at < classes.length; at++) {
  const x = ((at % cells) + 0.5) * CELL_M - DETAIL_HALF_M;
  const y = (Math.floor(at / cells) + 0.5) * CELL_M - DETAIL_HALF_M;
  classes[at] = near.classAt(...projection.toLngLat(x, y));
}
writeFileSync(path.join(RAW, 'cover.bin'), classes);
