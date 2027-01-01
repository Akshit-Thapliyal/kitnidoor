/**
 * The colours of the ground, from pictures of the European satellite Sentinel-2. They are free, open
 * and need no key. All pictures near the city are from one cloudless morning.
 */
import { boxOf, projection } from './area.ts';
import { openTiff } from './tiff.ts';

const NEAR = ['43RGP', '44RKU', '43RGQ', '44RKV', '43RGN', '44RKT'];
/** In the order in which they are asked. The first that has a pixel wins. */
const SCENES: Record<string, string> = {
  '43RGP': '43/R/GP/2026/11/S2C_43RGP_20261129_0_L2A',
  '44RKU': '44/R/KU/2026/11/S2C_44RKU_20261129_0_L2A',
  '43RGN': '43/R/GN/2026/11/S2C_43RGN_20261129_0_L2A',
  '43RGQ': '43/R/GQ/2026/11/S2C_43RGQ_20261129_0_L2A',
  '43RFN': '43/R/FN/2026/11/S2C_43RFN_20261129_0_L2A',
  '43RFP': '43/R/FP/2026/11/S2C_43RFP_20261129_0_L2A',
  '43RFQ': '43/R/FQ/2026/11/S2C_43RFQ_20261129_0_L2A',
  '44RKT': '44/R/KT/2026/11/S2C_44RKT_20261129_0_L2A',
  '44RKV': '44/R/KV/2026/11/S2C_44RKV_20261129_0_L2A',
  '44RLT': '44/R/LT/2026/11/S2A_44RLT_20261118_0_L2A',
  '44RLU': '44/R/LU/2026/11/S2A_44RLU_20261118_0_L2A',
  '44RLV': '44/R/LV/2026/11/S2A_44RLV_20261118_0_L2A',
};
const PIXEL_M = 10;

/** Easting and northing in a zone of the UTM grid, in metres (Krüger's series, right to 1 mm). */
export function toUtm(lng: number, lat: number, zone: number): [east: number, north: number] {
  const [a, f] = [6_378_137, 1 / 298.257_223_563];
  const n = f / (2 - f);
  const radius = (a / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64);
  const phi = (lat * Math.PI) / 180;
  const lambda = ((lng - (zone * 6 - 183)) * Math.PI) / 180;
  const c = (2 * Math.sqrt(n)) / (1 + n);
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - c * Math.atanh(c * Math.sin(phi)));
  const xi = Math.atan2(t, Math.cos(lambda));
  const eta = Math.atanh(Math.sin(lambda) / Math.sqrt(1 + t * t));
  const series = [
    n / 2 - (2 / 3) * n ** 2 + (5 / 16) * n ** 3,
    (13 / 48) * n ** 2 - (3 / 5) * n ** 3,
    (61 / 240) * n ** 3,
  ];
  let [east, north] = [eta, xi];
  for (const [index, factor] of series.entries()) {
    const twice = 2 * (index + 1);
    east += factor * Math.cos(twice * xi) * Math.sinh(twice * eta);
    north += factor * Math.sin(twice * xi) * Math.cosh(twice * eta);
  }
  return [500_000 + 0.9996 * radius * east, 0.9996 * radius * north];
}

/** Corner of a 100 km square, from its letters. Only for the squares that this map uses. */
const CORNERS: Record<string, [left: number, top: number]> = {
  FN: [600_000, 3_300_000],
  FP: [600_000, 3_400_020],
  FQ: [600_000, 3_500_040],
  GN: [699_960, 3_300_000],
  GP: [699_960, 3_400_020],
  GQ: [699_960, 3_500_040],
  KT: [199_980, 3_300_000],
  KU: [199_980, 3_400_020],
  KV: [199_980, 3_500_040],
  LT: [300_000, 3_300_000],
  LU: [300_000, 3_400_020],
  LV: [300_000, 3_500_040],
};

/** Between these places the position in the source picture is blended. Nobody can see the difference. */
const LATTICE = 64;

/**
 * One picture of a square around the middle, north row first, three bytes for each pixel. `level` 0
 * of the sources has a pixel for every 10 m, and each further level has half as many.
 */
export async function mosaic(halfM: number, size: number, level: number): Promise<Uint8Array> {
  const box = boxOf(halfM + 500);
  const out = new Uint8Array(size * size * 3);
  const names = level === 0 ? NEAR : Object.keys(SCENES);
  for (const name of names) {
    const levels = await openTiff(
      `https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/${SCENES[name]}/TCI.tif`,
    );
    const picture = levels[level];
    const corner = CORNERS[name.slice(3)];
    if (!picture || !corner) throw new Error(`The picture ${name} is not known`);
    const zone = Number(name.slice(0, 2));
    const pixelM = ((levels[0]?.width ?? 0) * PIXEL_M) / picture.width;
    const place = (lng: number, lat: number) => {
      const [east, north] = toUtm(lng, lat, zone);
      return [(east - corner[0]) / pixelM - 0.5, (corner[1] - north) / pixelM - 0.5] as const;
    };
    const corners = [
      place(box.west, box.south),
      place(box.west, box.north),
      place(box.east, box.south),
      place(box.east, box.north),
    ];
    const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
    const left = Math.max(0, Math.floor(Math.min(...xs)));
    const top = Math.max(0, Math.floor(Math.min(...ys)));
    const width = Math.min(picture.width, Math.ceil(Math.max(...xs)) + 1) - left;
    const height = Math.min(picture.height, Math.ceil(Math.max(...ys)) + 1) - top;
    if (width < 2 || height < 2) continue;
    const source = await picture.read(left, top, width, height);
    paint(
      out,
      size,
      halfM,
      (lng, lat) => {
        const [x, y] = place(lng, lat);
        return [x - left, y - top];
      },
      { pixels: source, width, height },
    );
  }
  return out;
}

/**
 * Fills the pixels that are still empty. Pictures from other days or zones are a little brighter or
 * darker, so a new picture is first compared with what is there, and matched to it.
 */
function paint(
  out: Uint8Array,
  size: number,
  halfM: number,
  place: (lng: number, lat: number) => readonly [number, number],
  source: { pixels: Uint8Array; width: number; height: number },
): void {
  const { pixels, width, height } = source;
  const stepM = (2 * halfM) / size;
  const there = [0, 0, 0];
  const here = [0, 0, 0];
  let gains = [1, 1, 1];
  const at = (column: number, row: number) =>
    place(...projection.toLngLat((column + 0.5) * stepM - halfM, halfM - (row + 0.5) * stepM));
  for (const isComparing of [true, false]) {
    if (!isComparing) gains = there.map((sum, sample) => (sum > 0 ? sum / (here[sample] || 1) : 1));
    for (let cellY = 0; cellY < size; cellY += LATTICE) {
      for (let cellX = 0; cellX < size; cellX += LATTICE) {
        const [ax, ay] = at(cellX, cellY);
        const [bx, by] = at(cellX + LATTICE, cellY);
        const [cx, cy] = at(cellX, cellY + LATTICE);
        const [dx, dy] = at(cellX + LATTICE, cellY + LATTICE);
        if (Math.max(ax, bx, cx, dx) < 0 || Math.min(ax, bx, cx, dx) > width) continue;
        if (Math.max(ay, by, cy, dy) < 0 || Math.min(ay, by, cy, dy) > height) continue;
        for (let row = 0; row < LATTICE && cellY + row < size; row++) {
          const v = row / LATTICE;
          for (let column = 0; column < LATTICE && cellX + column < size; column++) {
            const to = ((cellY + row) * size + cellX + column) * 3;
            if (isComparing ? !out[to] || (row & 3) + (column & 3) > 0 : out[to]) continue;
            const u = column / LATTICE;
            const x = (ax * (1 - u) + bx * u) * (1 - v) + (cx * (1 - u) + dx * u) * v;
            const y = (ay * (1 - u) + by * u) * (1 - v) + (cy * (1 - u) + dy * u) * v;
            const [x0, y0] = [Math.floor(x), Math.floor(y)];
            if (x0 < 0 || y0 < 0 || x0 >= width - 1 || y0 >= height - 1) continue;
            const from = (y0 * width + x0) * 3;
            const below = from + width * 3;
            // Pixels without data are exactly 0.
            if (!pixels[from] || !pixels[from + 3] || !pixels[below] || !pixels[below + 3])
              continue;
            const [right, down] = [x - x0, y - y0];
            for (let sample = 0; sample < 3; sample++) {
              const high =
                (pixels[from + sample] ?? 0) * (1 - right) +
                (pixels[from + sample + 3] ?? 0) * right;
              const low =
                (pixels[below + sample] ?? 0) * (1 - right) +
                (pixels[below + sample + 3] ?? 0) * right;
              const value = high * (1 - down) + low * down;
              if (isComparing) {
                // Snow is white in every picture and would hide the difference.
                if ((out[to] ?? 0) > 200) continue;
                there[sample] = (there[sample] ?? 0) + (out[to + sample] ?? 0);
                here[sample] = (here[sample] ?? 0) + value;
              } else out[to + sample] = Math.min(255, Math.max(1, value * (gains[sample] ?? 1)));
            }
          }
        }
      }
    }
  }
}
