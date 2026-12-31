import { PICTURE_PIXELS, hasPicture, keyOf, parentOf, type Tile } from '../tiles.ts';
import { PICTURE_SIZES } from './worker.ts';

export interface Placed {
  layer: number;
  tile: Tile;
}

/**
 * Satellite pictures on the graphics card, in a stack with a fixed number of layers. When the stack
 * is full, the picture that nobody looked at for the longest time makes room.
 */
export class Pictures {
  readonly #gl: WebGL2RenderingContext;
  readonly #unit: number;
  readonly #layers: number;
  readonly #placed = new Map<string, { layer: number; usedAt: number }>();

  constructor(gl: WebGL2RenderingContext, unit: number, layers: number) {
    this.#gl = gl;
    this.#unit = unit;
    this.#layers = layers;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
    const { length } = PICTURE_SIZES;
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, length, gl.RGBA8, PICTURE_PIXELS, PICTURE_PIXELS, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // Keeps ground sharp that is seen from the side.
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharp) gl.texParameterf(gl.TEXTURE_2D_ARRAY, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }

  /** The best picture on the card for a piece of ground. It may be of a larger tile. */
  find(tile: Tile, now: number): Placed | null {
    for (let wanted = tile; wanted.level >= 0; wanted = parentOf(wanted)) {
      const found = this.#placed.get(keyOf(wanted));
      if (!found) continue;
      found.usedAt = now;
      return { layer: found.layer, tile: wanted };
    }
    return null;
  }

  /**
   * Which of these pictures are missing, the most important first. Only as many as the stack can
   * hold are asked for, or they would push each other out for ever.
   */
  missing(wanted: readonly string[], now: number): string[] {
    const held = wanted.slice(0, this.#layers);
    for (const key of held) {
      const found = this.#placed.get(key);
      if (found) found.usedAt = now;
    }
    return held.filter((key) => !this.#placed.has(key));
  }

  add(key: string, sizes: readonly ImageBitmap[], now: number): void {
    const gl = this.#gl;
    let layer = this.#placed.size;
    if (layer >= this.#layers) {
      const [oldest] = [...this.#placed].sort(([, a], [, b]) => a.usedAt - b.usedAt);
      if (!oldest) return;
      layer = oldest[1].layer;
      this.#placed.delete(oldest[0]);
    }
    gl.activeTexture(gl.TEXTURE0 + this.#unit);
    for (const [level, picture] of sizes.entries()) {
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        level,
        0,
        0,
        layer,
        picture.width,
        picture.height,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        picture,
      );
      picture.close();
    }
    this.#placed.set(key, { layer, usedAt: now });
  }
}

/** The finest picture that exists for a piece of ground. */
export function pictureTileOf(tile: Tile): Tile {
  let wanted = tile;
  while (!hasPicture(wanted)) wanted = parentOf(wanted);
  return wanted;
}
