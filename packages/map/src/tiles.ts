/**
 * The world is one square, cut into four again and again. A tile is named by how often it was cut
 * and its place from the south-west corner. Pictures and ground use the same tiles.
 */
export const WORLD_M = 245_760;
/** Pictures of the ground have this many pixels along each side. */
export const PICTURE_PIXELS = 512;
/** The square with streets, houses and fine pictures. */
export const DETAIL_M = 122_880;
/** Files with streets, and files with houses and trees, cover squares of this size. */
export const STREETS_M = 7680;
export const BLOCKS_M = 1920;

export interface Tile {
  level: number;
  x: number;
  y: number;
}
export const tileSizeM = (level: number) => WORLD_M / 2 ** level;
/** The south-west corner in metres. */
export const cornerOf = ({ level, x, y }: Tile): [x: number, y: number] => [
  x * tileSizeM(level) - WORLD_M / 2,
  y * tileSizeM(level) - WORLD_M / 2,
];
export const parentOf = ({ level, x, y }: Tile): Tile => ({
  level: level - 1,
  x: x >> 1,
  y: y >> 1,
});
export const keyOf = ({ level, x, y }: Tile) => `${level}/${x}-${y}`;

const FINEST_PICTURE = 6;
const FINEST_FAR_PICTURE = 3;

/** Is there a picture for this tile? Fine ones exist only in the part with streets. */
export function hasPicture(tile: Tile): boolean {
  if (tile.level <= FINEST_FAR_PICTURE) return true;
  return tile.level <= FINEST_PICTURE && isInDetail(tile);
}
export function isInDetail(tile: Tile): boolean {
  const size = tileSizeM(tile.level);
  const [x, y] = cornerOf(tile);
  const half = DETAIL_M / 2;
  return x >= -half && y >= -half && x + size <= half && y + size <= half;
}

/** A tile is cut when the eye is closer than this many times its size. */
const CUT_WITHIN = 1.9;
const FINEST_GROUND = 8;
export const cutDistanceM = (level: number) => tileSizeM(level) * CUT_WITHIN;

/**
 * Chooses tiles for the ground: small ones near the eye and large ones far away. `eyeUpM` is the
 * height of the eye above the ground below it. The graphics card measures distance in the same way,
 * which is what lets neighbours of different sizes meet without a gap.
 */
export function groundTiles(
  eye: readonly [x: number, y: number],
  eyeUpM: number,
  isSeen: (tile: Tile) => boolean,
): Tile[] {
  const chosen: Tile[] = [];
  const visit = (tile: Tile) => {
    if (!isSeen(tile)) return;
    const size = tileSizeM(tile.level);
    const [x, y] = cornerOf(tile);
    const away = (value: number, low: number) => Math.max(0, low - value, value - low - size);
    const distanceM = Math.hypot(away(eye[0], x), away(eye[1], y), eyeUpM);
    if (tile.level >= FINEST_GROUND || distanceM > cutDistanceM(tile.level)) {
      chosen.push(tile);
      return;
    }
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const) {
      visit({ level: tile.level + 1, x: tile.x * 2 + dx, y: tile.y * 2 + dy });
    }
  };
  visit({ level: 0, x: 0, y: 0 });
  return chosen;
}
