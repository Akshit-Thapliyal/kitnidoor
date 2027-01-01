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
    this.#gl.useProgram(this.#program);
    this.set(values);
  }

  /** Changes values of the current program. */
  set(values: Record<string, Uniform>): void {
    const gl = this.#gl;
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

/** Starts a square picture in one of the places that programs read from. */
function startTexture(gl: WebGL2RenderingContext, unit: number): WebGLTexture {
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

/** One or four bytes for each pixel, smooth from near and far. */
export function pictureOf(
  gl: WebGL2RenderingContext,
  unit: number,
  size: number,
  pixels: Uint8Array,
): WebGLTexture {
  const texture = startTexture(gl, unit);
  const isGrey = pixels.length === size * size;
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    isGrey ? gl.R8 : gl.RGBA8,
    size,
    size,
    0,
    isGrey ? gl.RED : gl.RGBA,
    gl.UNSIGNED_BYTE,
    pixels,
  );
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  return texture;
}

/** Heights as exact numbers. The programs blend them themselves, as not every card can. */
export function heightsOf(
  gl: WebGL2RenderingContext,
  unit: number,
  size: number,
  metres: Float32Array,
): WebGLTexture {
  const texture = startTexture(gl, unit);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, size, size, 0, gl.RED, gl.FLOAT, metres);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return texture;
}

/** Puts a picture of any size in one of the places that programs read from. Smooth, without copies. */
export function imageOf(
  gl: WebGL2RenderingContext,
  unit: number,
  image: ImageBitmap | null,
): WebGLTexture {
  const texture = startTexture(gl, unit);
  if (image) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
  } else {
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(4),
    );
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return texture;
}

/** A hidden picture of how far everything is from the sun. Programs ask it what lies in the shade. */
export class Shade {
  readonly size: number;
  readonly #gl: WebGL2RenderingContext;
  readonly #frame: WebGLFramebuffer;

  constructor(gl: WebGL2RenderingContext, unit: number, size: number) {
    this.#gl = gl;
    this.size = size;
    const texture = startTexture(gl, unit);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    this.#frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  draw(things: () => void): void {
    const gl = this.#gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#frame);
    gl.viewport(0, 0, this.size, this.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    things();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // Asking the card for the old size would wait for it, and after a reset it knows nothing.
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  }
}
