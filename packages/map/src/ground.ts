import type { Heights } from './city.ts';

/**
 * The surface as it is drawn: a grid of squares, each cut into two flat triangles. Roads and
 * touches use the very same triangles, so nothing floats above the ground or sinks into it.
 * `steepness` makes hills higher than they are, which the page tells its readers.
 */
export class Ground {
  readonly size: number;
  readonly halfSizeM: number;
  readonly stepM: number;
  readonly heightsM: Float32Array;

  /** Uses every `every`-th height, so that small devices draw fewer triangles. */
  constructor(heights: Heights, halfSizeM: number, every: number, steepness: number) {
    this.size = (heights.size - 1) / every + 1;
    this.halfSizeM = halfSizeM;
    this.stepM = (2 * halfSizeM) / (this.size - 1);
    this.heightsM = Float32Array.from({ length: this.size ** 2 }, (_, at) => {
      const row = Math.floor(at / this.size) * every;
      const column = (at % this.size) * every;
      return (heights.metres[row * heights.size + column] ?? 0) * steepness;
    });
  }

  heightAt(x: number, y: number): number {
    const limit = this.size - 1;
    const column = Math.min(limit, Math.max(0, (x + this.halfSizeM) / this.stepM));
    const row = Math.min(limit, Math.max(0, (y + this.halfSizeM) / this.stepM));
    const left = Math.min(limit - 1, Math.floor(column));
    const low = Math.min(limit - 1, Math.floor(row));
    const [right, up] = [column - left, row - low];
    const corner = (dx: number, dy: number) =>
      this.heightsM[(low + dy) * this.size + left + dx] ?? 0;
    const [east, north] = [corner(1, 0), corner(0, 1)];
    if (right + up <= 1) {
      const south = corner(0, 0);
      return south + right * (east - south) + up * (north - south);
    }
    const far = corner(1, 1);
    return far + (1 - right) * (north - far) + (1 - up) * (east - far);
  }
}
