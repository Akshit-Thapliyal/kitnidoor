/** Ground heights from the Copernicus GLO-30 satellite model: one file for each square degree. */
import { openTiff, type Level } from './tiff.ts';

const nameOf = (lng: number, lat: number) =>
  `Copernicus_DSM_COG_10_N${String(lat).padStart(2, '0')}_00_E${String(lng).padStart(3, '0')}_00_DEM`;

/**
 * Heights for any place in a box, blended between the four nearest measurements. `level` 0 is a
 * height for every 30 m, and each further level has half as many.
 */
export async function openHeights(
  box: { west: number; south: number; east: number; north: number },
  level: number,
): Promise<(lng: number, lat: number) => number> {
  const across = 3600 / 2 ** level;
  const shift = (1 - 2 ** -level) / 2;
  const squares = new Map<string, Level>();
  const loads: Promise<void>[] = [];
  const spare = 2 / across;
  for (let lat = Math.floor(box.south - spare); lat <= Math.floor(box.north + spare); lat++) {
    for (let lng = Math.floor(box.west - spare); lng <= Math.floor(box.east + spare); lng++) {
      const name = nameOf(lng, lat);
      const open = async () => {
        const levels = await openTiff(
          `https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`,
        );
        const picture = levels[level];
        if (!picture) throw new Error(`${name} has no size ${level}`);
        await picture.load(
          (box.west - spare - lng) * across,
          (lat + 1 - box.north - spare) * across,
          (box.east + spare - lng) * across,
          (lat + 1 - box.south + spare) * across,
        );
        squares.set(`${lng},${lat}`, picture);
      };
      loads.push(open());
    }
  }
  await Promise.all(loads);
  /** Counts pixels from 0 degrees, so that the squares join without a gap. */
  const pixel = (column: number, row: number): number => {
    const lng = Math.floor(column / across);
    const lat = Math.ceil(row / across) - 1;
    const height = squares
      .get(`${lng},${lat}`)
      ?.at(column - lng * across, (lat + 1) * across - row, 0);
    if (height === undefined) throw new Error(`No height at ${column / across}, ${row / across}`);
    return height;
  };
  return (lng, lat) => {
    const [x, y] = [lng * across - shift, lat * across + shift];
    const [column, row] = [Math.floor(x), Math.floor(y)];
    const [right, up] = [x - column, y - row];
    const low = pixel(column, row) * (1 - right) + pixel(column + 1, row) * right;
    const high = pixel(column, row + 1) * (1 - right) + pixel(column + 1, row + 1) * right;
    return low * (1 - up) + high * up;
  };
}
