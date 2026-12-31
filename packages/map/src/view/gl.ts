/** Small helpers over WebGL 2. The graphics card is told everything through these few calls. */

export type Uniform = number | readonly number[] | Float32Array;

export class Program {
  readonly #gl: WebGL2RenderingContext;
  readonly #program: WebGLProgram;
  readonly #uniforms = new Map<string, { at: WebGLUniformLocation; type: number }>();

  constructor(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
    this.#gl = gl;
    this.#program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('The graphics card is not available');
      gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${source}`);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(`A shader does not compile: ${gl.getShaderInfoLog(shader)}`);
      }
      gl.attachShader(this.#program, shader);
    }
    gl.linkProgram(this.#program);
    if (!gl.getProgramParameter(this.#program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`The shaders do not fit together: ${gl.getProgramInfoLog(this.#program)}`);
    }
    const count = Number(gl.getProgramParameter(this.#program, gl.ACTIVE_UNIFORMS));
    for (let index = 0; index < count; index++) {
      const info = gl.getActiveUniform(this.#program, index);
      const at = info && gl.getUniformLocation(this.#program, info.name);
      if (info && at) this.#uniforms.set(info.name.replace('[0]', ''), { at, type: info.type });
    }
  }

  /** Makes this program the current one and hands over the values that it uses. */
  use(values: Record<string, Uniform>): void {
    const gl = this.#gl;
    gl.useProgram(this.#program);
    for (const [name, value] of Object.entries(values)) {
      const uniform = this.#uniforms.get(name);
      if (!uniform) continue;
      const { at, type } = uniform;
      const list = typeof value === 'number' ? [value] : value;
      if (type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(at, false, list);
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, list);
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, list);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, list);
      else if (type === gl.FLOAT) gl.uniform1fv(at, list);
      else gl.uniform1i(at, list[0] ?? 0);
    }
  }
}

export function bufferOf(
  gl: WebGL2RenderingContext,
  target: number,
  data: AllowSharedBufferSource,
): WebGLBuffer {
  const buffer = gl.createBuffer();
  gl.bindBuffer(target, buffer);
  gl.bufferData(target, data, gl.STATIC_DRAW);
  return buffer;
}

/** A square picture with four bytes per pixel, smooth from near and far. */
export function textureOf(
  gl: WebGL2RenderingContext,
  unit: number,
  size: number,
  pixels: Uint8Array,
): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}
