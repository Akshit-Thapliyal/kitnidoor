/**
 * The programs that run on the graphics card. A vertex program places corners, a fragment program
 * colours pixels. Distances are metres.
 */
import { AREA_KINDS, LINE_KINDS } from '../format.ts';
import { BLEND_FROM_M, BLEND_TO_M } from '../ground.ts';
import { DETAIL_M, WORLD_M } from '../tiles.ts';

const glsl = (value: number) => value.toFixed(1);
const kind = (name: (typeof LINE_KINDS)[number]) => LINE_KINDS.indexOf(name);

const SCENE = `
precision highp sampler2D;
precision highp sampler2DArray;
precision highp sampler2DShadow;
uniform mat4 uMatrix, uShadeMatrix;
uniform vec3 uEye, uTowards, uSun, uAmbient, uSkyLow, uSkyTop, uShadeFrom;
// uRise is 0 for the flat map and 1 when the view is tilted and houses stand up.
uniform float uHazeM, uDarkness, uSeconds, uSteepness, uPhoto, uFocal, uPixel, uRise, uShadeM;
uniform sampler2D uFarHeights, uNearHeights, uFarRelief, uNearRelief, uGlow, uNearCover, uFarCover;
uniform sampler2DShadow uShade;

float heightIn(sampler2D grid, vec2 place, float halfM) {
  ivec2 most = textureSize(grid, 0) - 1;
  vec2 cell = clamp(place / halfM * 0.5 + 0.5, 0.0, 1.0) * vec2(most);
  ivec2 low = min(ivec2(cell), most - 1);
  vec2 share = cell - vec2(low);
  float south = mix(texelFetch(grid, low, 0).r, texelFetch(grid, low + ivec2(1, 0), 0).r, share.x);
  float north = mix(texelFetch(grid, low + ivec2(0, 1), 0).r, texelFetch(grid, low + 1, 0).r, share.x);
  return mix(south, north, share.y);
}
// The same sum as Ground.heightAt, which places names and answers touches.
float groundAt(vec2 place) {
  float edge = max(abs(place.x), abs(place.y));
  if (edge >= ${glsl(BLEND_TO_M)}) return heightIn(uFarHeights, place, ${glsl(WORLD_M / 2)}) * uSteepness;
  float near = heightIn(uNearHeights, place, ${glsl(DETAIL_M / 2)});
  if (edge > ${glsl(BLEND_FROM_M)}) {
    float share = smoothstep(${glsl(BLEND_FROM_M)}, ${glsl(BLEND_TO_M)}, edge);
    near = mix(near, heightIn(uFarHeights, place, ${glsl(WORLD_M / 2)}), share);
  }
  return near * uSteepness;
}
vec4 toScreen(vec3 place) {
  return uMatrix * vec4(place - uEye, 1.0);
}
// Moves a place towards the eye. It stays on the same pixel, but wins against the ground below it.
vec4 lifted(vec3 place) {
  vec3 way = uEye - place;
  float distanceM = length(way);
  return uMatrix * vec4(way / distanceM * min(distanceM * 0.4, 0.6 + distanceM * 0.014) - way, 1.0);
}
// 1 below "from", 0 above "to". Calling smoothstep backwards is undefined on some cards.
float fall(float from, float to, float value) {
  return 1.0 - smoothstep(from, to, value);
}
float random(vec2 cell) {
  vec3 p = fract(vec3(cell.xyx) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise(vec2 place) {
  vec2 cell = floor(place);
  vec2 share = place - cell;
  share *= share * (3.0 - 2.0 * share);
  return mix(
    mix(random(cell), random(cell + vec2(1, 0)), share.x),
    mix(random(cell + vec2(0, 1)), random(cell + vec2(1, 1)), share.x), share.y);
}
// How much of the sun reaches a place: 0 in the shadow of a house, 1 outside.
float sunOn(vec3 place, vec3 direction) {
  if (uShadeM <= 0.0) return 1.0;
  vec3 at = (uShadeMatrix * vec4(place + direction * uShadeM * 0.0012 - uShadeFrom, 1.0)).xyz;
  float edge = max(abs(at.x), abs(at.y));
  if (edge > 0.98 || at.z > 1.0) return 1.0;
  at = at * 0.5 + 0.5;
  at.z -= 0.0003;
  float texel = 1.1 / float(textureSize(uShade, 0).x);
  float sum = texture(uShade, at) * 2.0;
  sum += texture(uShade, at + vec3(texel, texel * 0.4, 0)) + texture(uShade, at + vec3(-texel * 0.4, texel, 0));
  sum += texture(uShade, at + vec3(-texel, -texel * 0.4, 0)) + texture(uShade, at + vec3(texel * 0.4, -texel, 0));
  return mix(sum / 6.0, 1.0, smoothstep(0.75, 0.98, edge));
}
vec3 lit(vec3 colour, vec3 direction, float shade) {
  // Level ground in the sun keeps its own colour, so that colours mean the same at every hour.
  float sun = min(1.3, max(0.0, dot(direction, uTowards)) / uTowards.z);
  return colour * mix(vec3(1.0), uAmbient + uSun * sun * shade, max(uRise, uPhoto * 0.5));
}
vec3 inAir(vec3 colour, vec3 place) {
  float share = distance(place, uEye) / uHazeM;
  // The world ends in haze, never in an edge.
  float edge = smoothstep(${glsl(WORLD_M * 0.4)}, ${glsl(WORLD_M * 0.497)}, max(abs(place.x), abs(place.y)));
  return mix(colour, uSkyLow, max(uRise * (1.0 - exp(-share * share)), edge));
}
`;

export const GROUND = {
  vertex: `${SCENE}
layout(location = 0) in vec4 aTile;
layout(location = 1) in vec4 aPicture;
uniform float uQuads, uEyeUp;
out vec3 vPlace;
out vec3 vPicture;
void main() {
  int across = int(uQuads) + 1;
  vec2 grid = vec2(gl_VertexID % across, gl_VertexID / across);
  vec2 place = aTile.xy + grid / uQuads * aTile.z;
  // Near the distance where four small tiles become a large one, every second corner slides onto
  // its neighbour. So the change cannot be seen, and tiles of two sizes meet without a gap.
  float distanceM = length(vec3(place - uEye.xy, uEyeUp));
  float share = clamp((distanceM / aTile.w - 0.7) / 0.24, 0.0, 1.0);
  grid -= mod(grid, 2.0) * share;
  place = aTile.xy + grid / uQuads * aTile.z;
  vPlace = vec3(place, groundAt(place));
  vPicture = vec3(aPicture.xy + grid / uQuads * aPicture.z, aPicture.w);
  gl_Position = toScreen(vPlace);
}`,
  fragment: `${SCENE}
in vec3 vPlace;
in vec3 vPicture;
uniform sampler2DArray uPictures;
uniform vec3 uOpen, uTown, uWood, uBare, uSnow, uContour, uLamp;
out vec4 colour;
// Blends sixteen pixels with four looks, so that shapes have round corners and no steps.
vec3 smoothIn(sampler2D picture, vec2 at) {
  float size = float(textureSize(picture, 0).x);
  vec2 place = at * size - 0.5;
  vec2 cell = floor(place), f = place - cell;
  vec2 a = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, d = f * f * f / 6.0;
  vec2 b = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  vec2 low = a + b, high = 1.0 - low;
  vec2 from = (cell - 0.5 + b / low) / size, to = (cell + 1.5 + d / high) / size;
  return (texture(picture, from).rgb * low.x + texture(picture, vec2(to.x, from.y)).rgb * high.x) * low.y
    + (texture(picture, vec2(from.x, to.y)).rgb * low.x + texture(picture, to).rgb * high.x) * high.y;
}
// A line drawn where a density crosses a limit. It is one pixel soft at every size.
float shape(float density, float limit, float soft) {
  float width = max(fwidth(density) * 0.75, soft);
  return smoothstep(limit - width, limit + width, density);
}
// One lamp somewhere in each square. The more streets there are, the more squares have one.
float lamps(vec2 place, float squareM, float pixelM, float density) {
  vec2 cell = floor(place / squareM);
  vec2 lamp = (cell + 0.08 + 0.84 * vec2(random(cell), random(cell + 17.0))) * squareM;
  float awayPx = distance(place, lamp) / pixelM;
  float isLit = smoothstep(0.0, 0.25, density * 1.3 - random(cell + 41.0));
  return exp(-awayPx * awayPx * 0.7) * isLit * (0.45 + 0.55 * random(cell + 73.0));
}
void main() {
  float edge = max(abs(vPlace.x), abs(vPlace.y));
  vec2 share = vPlace.xy / ${glsl(WORLD_M)} + 0.5;
  float farQuads = float(textureSize(uFarRelief, 0).x - 1);
  vec3 relief = texture(uFarRelief, (share * farQuads + 0.5) / (farQuads + 1.0)).xyz;
  vec3 cover = smoothIn(uFarCover, vec2(share.x, 1.0 - share.y));
  vec2 inside = vPlace.xy / ${glsl(DETAIL_M)} + 0.5;
  float distanceM = distance(vPlace, uEye);
  float glow = 0.0;
  if (edge < ${glsl(BLEND_TO_M)}) {
    float quads = float(textureSize(uNearRelief, 0).x - 1);
    // The satellite measures roofs and trees too. Close by, a softer copy shows the land itself.
    float soft = mix(2.6, 0.0, smoothstep(3000.0, 14000.0, distanceM));
    vec3 near = texture(uNearRelief, (inside * quads + 0.5) / (quads + 1.0), soft).xyz;
    float far = smoothstep(${glsl(BLEND_FROM_M)}, ${glsl(BLEND_TO_M)}, edge);
    relief = mix(near, relief, far);
    vec3 closer = mix(smoothIn(uNearCover, vec2(inside.x, 1.0 - inside.y)), cover, far);
    cover = closer;
    glow = texture(uGlow, inside).r * (1.0 - far);
  }
  relief = relief * 2.0 - 1.0;
  float heightM = vPlace.z / uSteepness;

  float town = smoothstep(0.1, 0.62, cover.g);
  float wood = shape(cover.r, 0.5, 0.006);
  float bare = shape(cover.b, 0.42, 0.006);
  vec3 land = mix(uOpen, uTown, town);
  land = mix(land, mix(uBare, uSnow, smoothstep(2700.0, 3600.0, heightM)), bare);
  // High woods are darker, as the pines there are.
  land = mix(land, uWood * mix(1.0, 0.95, smoothstep(900.0, 2200.0, heightM)), wood * (1.0 - town * 0.45));

  vec2 tilt = relief.xy * mix(1.0, 0.12, town);
  vec3 direction = vec3(tilt, sqrt(max(0.05, 1.0 - dot(tilt, tilt))));
  // Shaded hills: soft on the flat map, full when the view is tilted.
  vec3 from = normalize(mix(vec3(-0.62, 0.62, 0.75), uTowards, uRise));
  float slope = clamp(dot(direction, from) / from.z, 0.0, 1.6) - 1.0;
  // From close above, the flat map shows a town, and its hills are only hinted at.
  float strength = mix(0.34 * smoothstep(1500.0, 11000.0, distanceM), 0.5, uRise);
  // Shade is cool and light is warm, as on a painted relief.
  vec3 drawn = slope < 0.0
    ? land * (1.0 + slope * strength * vec3(1.06, 0.94, 0.8))
    : mix(land, mix(vec3(1.0, 0.99, 0.93), vec3(0.33, 0.5, 0.6), uDarkness), slope * strength * mix(0.55, 0.95, uDarkness));
  drawn *= 1.0 + relief.z * 0.1;

  // Lines of equal height, every 100 m, with a stronger one every 500 m.
  float lines = heightM / 100.0;
  float width = fwidth(lines);
  float near = abs(fract(lines - 0.5) - 0.5) / max(width, 0.0001);
  float isMain = 1.0 - step(0.5, mod(floor(lines + 0.5), 5.0));
  float contour = fall(0.35, 1.25, near) * fall(0.06, 0.28, width) * (1.0 - town);
  drawn = mix(drawn, uContour, contour * mix(0.22, 0.45, isMain));

  vec3 raw = texture(uPictures, vPicture).rgb;
  vec3 photo = pow(max(raw, 0.0), vec3(0.62)) * 1.13 * mix(1.0, 0.36, uDarkness);
  vec3 base = mix(drawn, photo, uPhoto);
  float shade = sunOn(vPlace, vec3(0, 0, 1));
  vec3 result = lit(base, vec3(0, 0, 1), shade);
  // Light of the streets at night, as from a plane: a glow over the town, and single lamps in it.
  // Lamps keep their distance on the screen. Between two distances, both are shown in part.
  float night = uDarkness * uRise * (1.0 - uPhoto * 0.4);
  if (night > 0.01 && glow > 0.0) {
    float pixelM = max(0.5, distanceM / uFocal * uPixel);
    float level = log2(pixelM * 5.0);
    float squareM = exp2(floor(level));
    float points = mix(lamps(vPlace.xy, squareM, pixelM, glow),
      lamps(vPlace.xy, squareM * 2.0, pixelM, glow), fract(level));
    result += uLamp * night * (pow(glow, 1.5) * 0.3 + points * 1.9 * mix(0.2, 1.0, smoothstep(1.5, 9.0, pixelM)));
  }
  colour = vec4(inAir(result, vPlace), 1.0);
}`,
};

export const SKY = {
  vertex: `
out vec2 vPixel;
void main() {
  vPixel = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(vPixel, 1.0, 1.0);
}`,
  fragment: `${SCENE}
in vec2 vPixel;
uniform vec3 uForward, uRight, uUp, uSunPlace;
uniform vec2 uSpread;
out vec4 colour;
void main() {
  vec3 ray = normalize(uForward + uRight * vPixel.x * uSpread.x + uUp * vPixel.y * uSpread.y);
  vec3 sky = mix(uSkyLow, uSkyTop, pow(clamp(ray.z * 2.6, 0.0, 1.0), 0.8));
  float near = max(0.0, dot(ray, uSunPlace));
  sky += uSun * (pow(near, 900.0) + pow(near, 10.0) * 0.3) * (1.0 - uDarkness);
  // A little noise hides the bands that a soft gradient has on most screens.
  colour = vec4(sky + (random(gl_FragCoord.xy) - 0.5) / 160.0, 1.0);
}`,
};

/** Quietens the map under coloured lines that matter more than it. */
export const VEIL = {
  vertex: `
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`,
  fragment: `
uniform vec4 uColour;
out vec4 colour;
void main() {
  colour = uColour;
}`,
};

/** Parks, campuses and water. Their triangles are small enough to follow the ground. */
export const AREAS = {
  vertex: `${SCENE}
layout(location = 0) in vec3 aCorner;
uniform vec3 uAreas[${AREA_KINDS.length}];
out vec3 vPlace;
flat out vec3 vColour;
flat out float vIsWater;
void main() {
  int kind = int(aCorner.z);
  vColour = uAreas[kind];
  vIsWater = kind == ${AREA_KINDS.indexOf('water')} ? 1.0 : 0.0;
  vPlace = vec3(aCorner.xy, groundAt(aCorner.xy));
  gl_Position = lifted(vPlace);
}`,
  fragment: `${SCENE}
in vec3 vPlace;
flat in vec3 vColour;
flat in float vIsWater;
out vec4 colour;
void main() {
  vec3 base = vColour;
  if (vIsWater > 0.5) {
    float wave = noise(vPlace.xy * 0.05 + uSeconds * 0.1) + noise(vPlace.xy * 0.13 - uSeconds * 0.14) * 0.5;
    base *= 1.0 + (wave - 0.75) * 0.07 * uRise;
  }
  vec3 result = lit(base, vec3(0, 0, 1), sunOn(vPlace, vec3(0, 0, 1)));
  colour = vec4(inAir(result, vPlace), mix(1.0, vIsWater * 0.5, uPhoto));
}`,
};

/** Roads and rivers: flat ribbons on the ground, at least a little wider than a pixel. */
export const LINES = {
  vertex: `${SCENE}
layout(location = 0) in vec2 aFrom;
layout(location = 1) in vec2 aTo;
layout(location = 2) in vec2 aInfo;
uniform float uIsSide;
uniform vec3 uRoads[${LINE_KINDS.length}];
uniform vec3 uSides[${LINE_KINDS.length}];
uniform vec2 uWidths[${LINE_KINDS.length}];
out vec3 vPlace;
out vec2 vRibbon;
out float vLength, vHalf, vStart, vPixelM;
flat out int vKind;
flat out float vIsOneWay;
out vec4 vColour;
void main() {
  int info = int(aInfo.x);
  int kind = info % 16;
  vKind = kind;
  vIsOneWay = float((info / 16) % 2);
  bool isBridge = info >= 32;
  bool isEnd = gl_VertexID > 1;
  float side = gl_VertexID % 2 == 0 ? -1.0 : 1.0;
  vec2 here = isEnd ? aTo : aFrom;
  float z = groundAt(here);
  vPixelM = max(0.01, distance(vec3(here, z), uEye) / uFocal) * uPixel;
  float real = uWidths[kind].x;
  float least = uWidths[kind].y * vPixelM;
  float widthPx = max(real, least) / vPixelM;
  bool isMinor = kind >= ${kind('tertiary')} && kind <= ${kind('path')};
  float seen = isMinor ? smoothstep(0.16, 0.85, real / least) : 1.0;
  if (kind == ${kind('stream')}) seen = smoothstep(0.12, 0.6, real / least);
  float sidePx = clamp(widthPx * 0.16, 0.6, 1.15);
  vHalf = widthPx * vPixelM * 0.5;
  if (uIsSide > 0.5) {
    vHalf += sidePx * vPixelM;
    // White roads need their edges. Thin ones would be nothing but edge.
    float shown = kind <= ${kind('primary')} ? 1.0 : smoothstep(1.1, 2.1, widthPx);
    vColour = vec4(isBridge ? uSides[kind] * 0.78 : uSides[kind], seen * shown);
    if (kind >= ${kind('path')}) vColour.a = 0.0;
  } else {
    // From far away a white line on pale ground is lost, so it turns into the grey of its edge.
    vec3 thin = mix(uSides[kind], uRoads[kind], 0.25);
    vColour = vec4(kind > ${kind('primary')} && kind < ${kind('path')}
      ? mix(thin, uRoads[kind], smoothstep(1.1, 2.1, widthPx)) : uRoads[kind], seen);
  }
  vColour.a *= mix(1.0, kind >= ${kind('river')} ? 0.75 : 0.62, uPhoto);
  float reach = vHalf + vPixelM * 1.5;
  vLength = distance(aFrom, aTo);
  vec2 along = (aTo - aFrom) / max(vLength, 0.01);
  vRibbon = vec2(isEnd ? vLength + reach : -reach, side * reach);
  vStart = aInfo.y;
  vPlace = vec3(here + along * (isEnd ? reach : -reach) + vec2(-along.y, along.x) * side * reach, z);
  gl_Position = vColour.a < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : lifted(vPlace);
}`,
  fragment: `${SCENE}
in vec3 vPlace;
in vec2 vRibbon;
in float vLength, vHalf, vStart, vPixelM;
flat in int vKind;
flat in float vIsOneWay;
in vec4 vColour;
uniform float uIsSide;
uniform vec3 uInkSoft;
out vec4 colour;
void main() {
  float outside = max(0.0, max(-vRibbon.x, vRibbon.x - vLength));
  float away = length(vec2(outside, vRibbon.y));
  float pixelM = max(fwidth(vRibbon.y), 0.001);
  float alpha = clamp((vHalf - away) / pixelM + 0.5, 0.0, 1.0) * vColour.a;
  vec3 base = vColour.rgb;
  float alongM = vStart + vRibbon.x;
  if (uIsSide < 0.5) {
    // Marks keep their distance on the screen: it doubles whenever the reader moves away.
    float step_ = exp2(floor(log2(vPixelM * 8.0) + 0.5));
    if (vKind == ${kind('path')}) {
      alpha *= fall(0.5, 0.62, fract(alongM / step_));
    } else if (vKind == ${kind('rail')}) {
      float tie = step(fract(alongM / step_), 0.2) * fall(2.0, 5.0, vPixelM);
      float middle = fall(0.5, 1.0, abs(vRibbon.y) / vPixelM);
      alpha *= max(middle, tie);
    } else if (vIsOneWay > 0.5 && vHalf > 4.6 * vPixelM) {
      // A small arrow, in pixels from its middle.
      float every = step_ * 24.0;
      vec2 at = vec2((fract(alongM / every) - 0.5) * every, abs(vRibbon.y)) / vPixelM;
      float shaft = fall(0.5, 1.1, at.y) * fall(4.5, 5.0, abs(at.x));
      float head = fall(0.0, 0.8, at.y - (5.5 - at.x) * 0.75) * smoothstep(1.2, 2.0, at.x);
      base = mix(base, uInkSoft, max(shaft, head) * 0.55 * smoothstep(4.6, 6.0, vHalf / vPixelM));
    }
  }
  if (alpha < 0.004) discard;
  vec3 result = lit(base, vec3(0, 0, 1), sunOn(vPlace, vec3(0, 0, 1)));
  colour = vec4(inAir(result, vPlace), alpha);
}`,
};

/** Routes over the map: as wide as a finger can follow at every distance. */
export const PATHS = {
  vertex: `${SCENE}
layout(location = 0) in vec2 aFrom;
layout(location = 1) in vec2 aTo;
layout(location = 2) in float aStart;
uniform float uWidthPx, uCasingPx;
out vec3 vPlace;
out vec2 vRibbon;
out float vLength, vHalf, vStart, vPixelM;
void main() {
  bool isEnd = gl_VertexID > 1;
  float side = gl_VertexID % 2 == 0 ? -1.0 : 1.0;
  vec2 here = isEnd ? aTo : aFrom;
  float z = groundAt(here);
  vPixelM = max(0.01, distance(vec3(here, z), uEye) / uFocal) * uPixel;
  vHalf = (max(uWidthPx * vPixelM, min(7.0, 16.0 * vPixelM)) + 2.0 * uCasingPx * vPixelM) * 0.5;
  float reach = vHalf + vPixelM * 1.5;
  vLength = distance(aFrom, aTo);
  vec2 along = (aTo - aFrom) / max(vLength, 0.01);
  vRibbon = vec2(isEnd ? vLength + reach : -reach, side * reach);
  vStart = aStart;
  vPlace = vec3(here + along * (isEnd ? reach : -reach) + vec2(-along.y, along.x) * side * reach, z);
  gl_Position = lifted(vPlace);
}`,
  fragment: `${SCENE}
in vec3 vPlace;
in vec2 vRibbon;
in float vLength, vHalf, vStart, vPixelM;
uniform vec4 uColour;
uniform float uShownM, uDots, uFlow;
out vec4 colour;
void main() {
  float alongM = vStart + vRibbon.x;
  if (alongM > uShownM) discard;
  float outside = max(0.0, max(-vRibbon.x, vRibbon.x - vLength));
  float away = length(vec2(outside, vRibbon.y));
  float soft = max(fwidth(vRibbon.y), 0.001);
  // Dots and pulses keep their distance on the screen: it doubles whenever the reader moves away.
  float step_ = exp2(floor(log2(vPixelM * 13.0)));
  if (uDots > 0.0) {
    float at = (fract(alongM / step_) - 0.5) * step_;
    away = length(vec2(at, vRibbon.y)) + vHalf - min(vHalf, step_ * 0.36);
  }
  float alpha = clamp((vHalf - away) / soft + 0.5, 0.0, 1.0);
  if (alpha < 0.02) discard;
  vec3 base = uColour.rgb;
  float pulse = fract(alongM / (step_ * 16.0) - uSeconds * 0.45);
  base = mix(base, vec3(1.0), uFlow * 0.4 * smoothstep(0.72, 0.98, pulse) * fall(0.98, 1.0, pulse)
    * fall(0.35, 0.8, abs(vRibbon.y) / vHalf));
  colour = vec4(inAir(base, vPlace), alpha * uColour.a);
}`,
};

/**
 * Shared by all houses. `uRise` lifts them from a drawn outline to a model with walls. For the
 * shadows, the sun looks at them instead of the reader.
 */
const houseOut = (isForSun: boolean) => `
uniform float uReachM, uGrown;
uniform vec2 uOrigin;
out vec3 vPlace, vFacing;
out float vUpM, vSeen;
// Place on a rectangle and its size, or how close each side of a triangle is: 0 on the side itself.
out vec2 vRim;
flat out vec2 vRimEnd;
out vec3 vSides;
flat out float vChance;
void place(vec2 at, vec2 middle, float upM, float chance) {
  float ground = groundAt(middle);
  ${isForSun ? SEEN_BY_SUN : ''}
  float away = distance(vec3(middle, ground), uEye);
  vSeen = fall(uReachM * 0.72, uReachM, away) * uGrown;
  vChance = chance;
  vUpM = upM;
  // Two metres deep in the ground, so that no wall floats on a slope.
  float z = ground + (upM > 0.0 ? upM * uRise * vSeen : -2.0);
  vPlace = vec3(at, uRise > 0.0 ? z : groundAt(at));
  if (vSeen < 0.02) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  else if (uRise > 0.0) gl_Position = toScreen(vPlace);
  else gl_Position = lifted(vPlace);
}`;
const SEEN_BY_SUN = `
  vec3 stands = vec3(at, ground + (upM > 0.0 ? upM * uRise * uGrown : -2.0));
  gl_Position = uShadeMatrix * vec4(stands - uShadeFrom, 1.0);
  return;`;
const houseFragment = (isBox: boolean) => `${SCENE}
in vec3 vPlace, vFacing;
in float vUpM, vSeen;
in vec2 vRim;
flat in vec2 vRimEnd;
in vec3 vSides;
flat in float vChance;
uniform float uShare;
uniform vec3 uHouse, uHouseEdge, uWall, uRoof, uTown, uLamp;
out vec4 colour;
void main() {
  bool isRoof = vFacing.z > 0.5;
  float pixelM = max(fwidth(vPlace.x) + fwidth(vPlace.y), 0.001) * 0.7;
  float far = smoothstep(0.35, 1.5, pixelM);
  vec3 result;
  float tone = (fract(vChance * 7.31) - 0.5) * 0.06;
  if (isRoof) {
    ${isBox ? BOX_RIM : SHAPE_RIM}
    float line = fall(0.5, 1.5, rimPx);
    vec3 drawn = mix(uHouse * (1.0 + tone * 0.5), uHouseEdge, line * (1.0 - far * 0.55));
    // A low wall runs around most flat roofs: a pale line with its own shade inside.
    vec3 model = uRoof * (0.965 + tone);
    float wall = fall(0.3, 0.3 + pixelM, rimM);
    float inner = fall(0.3, 1.3, rimM) * (1.0 - wall);
    model *= 1.0 - inner * 0.1 * (1.0 - far);
    model = mix(model, uRoof * 1.03, wall * (1.0 - far));
    model = mix(model, uHouseEdge, fall(0.0, 1.0, rimPx) * 0.5 * (1.0 - far * 0.6));
    vec3 inLight = lit(model, vec3(0, 0, 1), sunOn(vPlace, vec3(0, 0, 1)));
    result = mix(drawn, inLight, smoothstep(0.0, 0.25, uRise));
  } else {
    vec3 facing = normalize(vFacing);
    vec3 model = uWall * (0.97 + tone);
    // Less light reaches the foot of a wall.
    model *= mix(0.8, 1.0, smoothstep(0.0, 6.0, vUpM));
    vec2 cell = vec2(dot(vPlace.xy, vec2(-facing.y, facing.x)) / 2.9, vUpM / 3.2);
    vec2 inside = fract(cell), soft = max(fwidth(cell), 0.001);
    float clear = fall(0.14, 0.42, max(soft.x, soft.y));
    float floorLine = fall(0.02, 0.05 + soft.y, inside.y) * step(1.0, cell.y);
    float pane = smoothstep(0.3, 0.3 + soft.x, inside.x) * fall(0.7 - soft.x, 0.7, inside.x)
      * smoothstep(0.34, 0.34 + soft.y, inside.y) * fall(0.78 - soft.y, 0.78, inside.y);
    float isThere = step(0.22, random(floor(cell) + floor(vChance * 91.0)));
    model *= 1.0 - clear * (floorLine * 0.05 + pane * isThere * 0.17 * (1.0 - uDarkness));
    result = lit(model, facing, sunOn(vPlace, facing));
    float isLit = step(0.62, random(floor(cell) + floor(vChance * 197.0)));
    float some = mix(0.05 + 0.16 * fract(vChance * 53.0), pane * isLit * 0.95, clear);
    result = mix(result, uLamp, some * uDarkness * uRise);
  }
  // Houses at the edge of sight melt into the ground of the town.
  colour = vec4(inAir(result, vPlace), uShare * smoothstep(0.0, 0.6, vSeen) * mix(1.0, 0.72 + 0.28 * uRise, uPhoto));
}`;

/** How far a pixel is from the rim of the roof. */
const BOX_RIM = `
    vec2 rest = min(vRim, vRimEnd - vRim);
    float rimM = min(rest.x, rest.y);
    float rimPx = rimM / pixelM;`;
const SHAPE_RIM = `
    vec3 sides = vSides / max(fwidth(vSides), 0.00001);
    float rimPx = min(sides.x, min(sides.y, sides.z));
    float rimM = rimPx * pixelM;`;

/**
 * Two triangles for the roof, then two for each of the two walls that the reader can see. Whoever
 * looks at a box sees at most two of its walls, and there are a hundred thousand boxes.
 */
const BOX_CORNERS = `
const vec2 SQUARE[6] = vec2[6](vec2(0, 0), vec2(1, 0), vec2(1, 1), vec2(0, 0), vec2(1, 1), vec2(0, 1));
layout(location = 0) in vec2 aMiddle;
layout(location = 1) in vec2 aSize;
layout(location = 2) in vec4 aMore;
uniform float uTileM;
`;
export const ROOF_CORNERS = 6;
export const ALL_CORNERS = 18;

const boxes = (isForSun: boolean) => `${SCENE}${houseOut(isForSun)}${BOX_CORNERS}
// 1 draws the small room over the stairs that stands on many flat roofs here.
uniform float uIsStairs;
void main() {
  vec2 middle = uOrigin + aMiddle * uTileM;
  float angle = aMore.x * 3.14159265;
  vec2 along = vec2(cos(angle), sin(angle)), across = vec2(-along.y, along.x);
  vec2 towards = ${isForSun ? 'uTowards.xy' : 'uEye.xy - middle'};
  vec2 sees = vec2(dot(towards, along) < 0.0 ? 0.0 : 1.0, dot(towards, across) < 0.0 ? 0.0 : 1.0);
  vec2 on = SQUARE[gl_VertexID % 6];
  vec3 at = vec3(on, 1.0);
  vFacing = vec3(0, 0, 1);
  if (gl_VertexID >= 12) {
    at = vec3(on.x, sees.y, on.y);
    vFacing = vec3(across * (sees.y * 2.0 - 1.0), 0);
  } else if (gl_VertexID >= ${ROOF_CORNERS}) {
    at = vec3(sees.x, on.x, on.y);
    vFacing = vec3(along * (sees.x * 2.0 - 1.0), 0);
  }
  vec2 sizeM = aSize / 10.0;
  float heightM = aMore.y * 127.5;
  vec2 corner = (at.xy - 0.5) * sizeM;
  float fromM = 0.0, toM = heightM;
  if (uIsStairs > 0.5) {
    float pick = fract(aMore.z * 13.7);
    vec2 room = vec2(3.4, 2.6);
    if (heightM < 5.0 || sizeM.y < 7.0 || pick < 0.35) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    vec2 spot = (sizeM - room) * 0.5 - 0.7;
    spot *= vec2(pick < 0.68 ? -1.0 : 1.0, fract(pick * 9.0) < 0.5 ? -1.0 : 1.0);
    corner = spot + (at.xy - 0.5) * room;
    sizeM = room;
    fromM = heightM;
    toM = heightM + 2.5;
  }
  vRim = at.xy * sizeM;
  vRimEnd = sizeM;
  vSides = vec3(0);
  place(middle + along * corner.x + across * corner.y, middle, at.z == 0.0 ? fromM : toM, aMore.z);
}`;
/** Houses with a drawn outline. Three corners for each triangle, so each can know its sides. */
const shapes = (isForSun: boolean) => `${SCENE}${houseOut(isForSun)}
layout(location = 0) in vec3 aPlace;
layout(location = 1) in vec3 aMiddle;
layout(location = 2) in vec3 aMore;
void main() {
  vRim = vec2(0);
  vRimEnd = vec2(0);
  // Which sides of this triangle are sides of the house. The others lie inside it.
  int mask = int(aMore.z);
  int corner = gl_VertexID % 3;
  vSides = vec3(corner == 0 || (mask & 1) == 0, corner == 1 || (mask & 2) == 0, corner == 2 || (mask & 4) == 0);
  vFacing = aMore.x == 0.0 && aMore.y == 0.0 ? vec3(0, 0, 1) : vec3(aMore.xy, 0);
  place(uOrigin + aPlace.xy, uOrigin + aMiddle.xy, aPlace.z, aMiddle.z);
}`;
/** The soft darkness around the foot of a house, where little of the sky can be seen. */
export const FOOTS = {
  vertex: `${SCENE}${BOX_CORNERS}
uniform vec2 uOrigin;
uniform float uReachM, uGrown;
out vec2 vAt;
flat out vec2 vHalfM;
out float vSeen;
void main() {
  vec2 middle = uOrigin + aMiddle * uTileM;
  float angle = aMore.x * 3.14159265;
  vec2 along = vec2(cos(angle), sin(angle)), across = vec2(-along.y, along.x);
  vHalfM = aSize / 20.0;
  vAt = (SQUARE[gl_VertexID] * 2.0 - 1.0) * (vHalfM + 4.5);
  vec2 at = middle + along * vAt.x + across * vAt.y;
  vec3 place = vec3(at, groundAt(at));
  vSeen = fall(uReachM * 0.3, uReachM * 0.55, distance(place, uEye)) * uGrown;
  gl_Position = vSeen < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : lifted(place);
}`,
  fragment: `${SCENE}
in vec2 vAt;
flat in vec2 vHalfM;
in float vSeen;
out vec4 colour;
void main() {
  float awayM = length(max(abs(vAt) - vHalfM, 0.0));
  float near = 1.0 - clamp(awayM / 4.5, 0.0, 1.0);
  colour = vec4(0.16, 0.17, 0.24, near * near * 0.2 * vSeen * uRise);
}`,
};

export const BOXES = { vertex: boxes(false), fragment: houseFragment(true) };
export const BUILDINGS = { vertex: shapes(false), fragment: houseFragment(false) };
/** The sun only asks how far away things are, not what colour they have. */
const NO_COLOUR = `
out vec4 colour;
void main() {
  colour = vec4(1.0);
}`;
export const BOX_SHADES = { vertex: boxes(true), fragment: NO_COLOUR };
export const BUILDING_SHADES = { vertex: shapes(true), fragment: NO_COLOUR };

/** Crowns of trees: a square that always faces the eye, shaded like a lumpy ball. */
const TREE_PLACE = `
layout(location = 0) in vec2 aPlace;
layout(location = 1) in vec2 aMore;
uniform vec2 uOrigin;
uniform float uTileM, uReachM;
uniform vec3 uRight, uUp;
out vec2 vAt;
flat out float vChance;
out vec3 vPlace;
void main() {
  vec2 middle = uOrigin + aPlace * uTileM;
  float ground = groundAt(middle);
  float away = distance(vec3(middle, ground), uEye);
  float grown = fall(uReachM * 0.6, uReachM, away) * uRise;
  if (grown < 0.04) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float radiusM = mix(2.6, 5.4, aMore.y * aMore.y) * grown;
  vChance = aMore.x;
  vAt = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.0 - 1.0;
  vec3 crown = vec3(middle, ground + radiusM * mix(1.0, 1.5, aMore.x));
`;
export const TREES = {
  vertex: `${SCENE}${TREE_PLACE}
  vPlace = crown + (uRight * vAt.x + uUp * vAt.y * 1.12) * radiusM * 1.12;
  gl_Position = toScreen(vPlace);
}`,
  fragment: `${SCENE}
in vec2 vAt;
flat in float vChance;
in vec3 vPlace;
uniform vec3 uLeaf, uWood, uRight, uUp, uForward;
out vec4 colour;
void main() {
  float turn = atan(vAt.y, vAt.x) * 2.5 + vChance * 40.0;
  float rim = 0.86 + 0.07 * sin(turn * 2.0) + 0.05 * sin(turn * 3.0 + 2.0);
  float away = length(vAt) / rim;
  float soft = fwidth(away);
  if (away > 1.0 + soft) discard;
  float lumps = noise(vAt * 2.6 + vChance * 50.0) - 0.5;
  float depth = sqrt(max(0.0, 1.0 - away * away));
  vec3 facing = normalize(uRight * vAt.x + uUp * vAt.y - uForward * (depth + 0.25) + vec3(0, 0, 0.25 + lumps * 0.7));
  vec3 leaf = mix(uLeaf, uWood, 0.1 + 0.35 * fract(vChance * 7.0)) * mix(1.0, 0.94 + lumps * 0.24, 0.9);
  float sun = clamp(dot(facing, uTowards) * 0.62 + 0.42, 0.0, 1.0);
  vec3 result = leaf * (uAmbient * mix(0.78, 1.0, facing.z * 0.5 + 0.5) + uSun * sun * 1.15);
  colour = vec4(inAir(result, vPlace), clamp((1.0 - away) / soft + 0.5, 0.0, 1.0));
}`,
};
/** Towards the sun a crown is a plain disc. */
export const TREE_SHADES = {
  vertex: `${SCENE}${TREE_PLACE}
  vec3 side = normalize(vec3(-uTowards.y, uTowards.x, 0.0));
  vPlace = crown + (side * vAt.x + cross(uTowards, side) * vAt.y) * radiusM;
  gl_Position = uShadeMatrix * vec4(vPlace - uShadeFrom, 1.0);
}`,
  fragment: `
in vec2 vAt;
out vec4 colour;
void main() {
  if (length(vAt) > 0.9) discard;
  colour = vec4(1.0);
}`,
};
