/**
 * The programs that run on the graphics card. A vertex program places corners, a fragment program
 * colours pixels. Distances are metres.
 */
import { BLEND_FROM_M, BLEND_TO_M } from '../ground.ts';
import { DETAIL_M, WORLD_M } from '../tiles.ts';

const glsl = (value: number) => value.toFixed(1);

const SCENE = `
precision highp sampler2D;
precision highp sampler2DArray;
uniform mat4 uMatrix;
uniform vec3 uEye, uTowards, uSun, uAmbient, uSkyLow, uSkyTop;
uniform float uHazeM, uDarkness, uSeconds, uSteepness, uPhoto, uFocal, uPixel;
uniform sampler2D uFarHeights, uNearHeights, uFarRelief, uNearRelief, uGlow;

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
// Shadows of clouds that drift over the valley by day.
uniform float uCalmSky;
float cloudShade(vec2 place) {
  vec2 at = place / 5200.0 + vec2(uSeconds * 0.004, uSeconds * 0.0015);
  float cloud = noise(at) * 0.6 + noise(at * 2.3 + 7.0) * 0.4;
  return 1.0 - smoothstep(0.52, 0.72, cloud) * 0.3 * (1.0 - uDarkness) * uCalmSky;
}
vec3 lit(vec3 colour, vec3 direction, float shade) {
  // Level ground is always equally bright, so that colours do not depend on the hour.
  float sun = min(1.5, max(0.0, dot(direction, uTowards)) / uTowards.z);
  return colour * (uAmbient * 0.7 + uSun * 0.56 * sun * shade);
}
vec3 inAir(vec3 colour, vec3 place) {
  float share = distance(place, uEye) / uHazeM;
  // The world ends in haze, never in an edge.
  float edge = smoothstep(${glsl(WORLD_M * 0.4)}, ${glsl(WORLD_M * 0.497)}, max(abs(place.x), abs(place.y)));
  return mix(colour, uSkyLow, max(1.0 - exp(-share * share), edge));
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
uniform vec3 uValley, uForest, uTown;
// 1 from straight above: a calm street map. It turns into the living picture as the view tilts.
uniform float uPlain;
out vec4 colour;
void main() {
  float edge = max(abs(vPlace.x), abs(vPlace.y));
  vec2 share = vPlace.xy / ${glsl(WORLD_M)} + 0.5;
  vec3 relief = texture(uFarRelief, (share * 512.0 + 0.5) / 513.0).xyz;
  vec2 inside = vPlace.xy / ${glsl(DETAIL_M)} + 0.5;
  float glow = 0.0;
  if (edge < ${glsl(BLEND_TO_M)}) {
    float quads = float(textureSize(uNearRelief, 0).x - 1);
    vec3 near = texture(uNearRelief, (inside * quads + 0.5) / (quads + 1.0)).xyz;
    relief = mix(near, relief, smoothstep(${glsl(BLEND_FROM_M)}, ${glsl(BLEND_TO_M)}, edge));
    glow = texture(uGlow, inside).r;
  }
  relief = relief * 2.0 - 1.0;
  // Satellite heights include roofs. In town the ground is shown flatter, or it looks like rubble.
  vec2 tilt = relief.xy * mix(1.0, 0.3, smoothstep(0.1, 0.6, glow));
  vec3 direction = vec3(tilt, sqrt(max(0.05, 1.0 - dot(tilt, tilt))));
  float distanceM = distance(vPlace, uEye);

  vec3 raw = texture(uPictures, vPicture).rgb;
  // Close by, the picture has no more detail to give. A little grain keeps the ground from looking
  // like fog.
  float close = fall(500.0, 2600.0, distanceM);
  float grain = (noise(vPlace.xy * 0.45) - 0.5) * 0.7 + (noise(vPlace.xy * 0.11) - 0.5) * 0.6;
  raw *= 1.0 + grain * 0.35 * close;
  vec3 photo = pow(max(raw, 0.0), vec3(0.62)) * 1.13;
  float bright = dot(photo, vec3(0.3, 0.5, 0.2));
  float leaves = smoothstep(-0.004, 0.035, raw.g - raw.r) * fall(0.22, 0.5, raw.g);
  // The drawn map: calm colours, but every field, river bed and roof of the picture stays visible.
  vec3 drawn = mix(uValley * (0.62 + bright * 0.62), uForest * (0.72 + bright * 0.8), leaves);
  drawn = mix(drawn, vec3(1.0), smoothstep(0.72, 1.0, bright) * 0.8);
  float plain = uPlain * (1.0 - uPhoto) * (1.0 - uDarkness * 0.75);
  float soft = 1.0 - plain * 0.72;
  vec3 land = mix(uValley, vec3(0.955, 0.95, 0.925), 0.75 * (1.0 - uDarkness));
  vec3 park = mix(uForest, vec3(0.74, 0.875, 0.72), 0.85 * (1.0 - uDarkness));
  land = mix(land, land * vec3(0.955, 0.955, 0.965), smoothstep(0.15, 0.5, glow));
  drawn = mix(drawn, mix(land, park, leaves * 0.9) * (0.93 + bright * 0.14), plain);
  vec3 base = mix(mix(drawn, photo, 0.3 * (1.0 - plain)), photo, uPhoto);
  base *= 1.0 + relief.z * 0.3 * soft;
  direction = normalize(mix(direction, vec3(0.0, 0.0, 1.0), plain * 0.45));
  float shade = cloudShade(vPlace.xy);
  vec3 result = lit(base, normalize(mix(direction, vec3(0.0, 0.0, 1.0), uPhoto * 0.35)), shade);
  result *= mix(1.0, 0.4, uDarkness);
  // From afar the streets melt into a glow. Close by, windows and lamps take over.
  float lamps = pow(glow, 1.6) * (0.1 + 1.5 * bright * bright);
  result += uTown * uDarkness * lamps * mix(0.12, 1.15, smoothstep(3000.0, 16000.0, distanceM));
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
  vec3 sky = mix(uSkyLow, uSkyTop, pow(clamp(ray.z * 3.0, 0.0, 1.0), 0.75));
  float near = max(0.0, dot(ray, uSunPlace));
  sky += uSun * (pow(near, 1400.0) + pow(near, 14.0) * 0.16) * (1.0 - uDarkness);
  if (ray.z > 0.015) {
    vec2 at = ray.xy / (ray.z + 0.12) * 1.6 + vec2(uSeconds * 0.006, uSeconds * 0.002);
    float cloud = noise(at) * 0.5 + noise(at * 2.1 + 3.0) * 0.28 + noise(at * 4.3 + 9.0) * 0.14
      + noise(at * 9.0) * 0.08;
    float amount = smoothstep(0.5, 0.78, cloud) * smoothstep(0.015, 0.12, ray.z);
    sky = mix(sky, mix(vec3(1.0), uSkyLow * 1.12, 0.45), amount * mix(0.75, 0.1, uDarkness));
    vec2 cell = vec2(atan(ray.x, ray.y) * 160.0, ray.z * 200.0);
    float star = step(0.99, random(floor(cell))) * fall(0.0, 0.45, length(fract(cell) - 0.5));
    float twinkle = 0.7 + 0.3 * sin(uSeconds * 2.0 + random(floor(cell) + 5.0) * 40.0);
    sky += star * twinkle * uDarkness * (1.0 - amount) * smoothstep(0.02, 0.2, ray.z);
  }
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

/** Roads and rivers: flat ribbons on the ground, at least a little wider than a pixel. */
export const LINES = {
  vertex: `${SCENE}
layout(location = 0) in vec2 aFrom;
layout(location = 1) in vec2 aTo;
layout(location = 2) in vec2 aInfo;
uniform float uCasing;
uniform vec4 uStyles[10];
uniform vec2 uWidths[10];
out vec3 vPlace;
out vec2 vRibbon;
out float vLength, vHalf, vStart;
flat out int vKind;
out vec4 vColour;
void main() {
  int kind = int(aInfo.x);
  bool isEnd = gl_VertexID > 1;
  float side = gl_VertexID % 2 == 0 ? -1.0 : 1.0;
  vec2 here = isEnd ? aTo : aFrom;
  float z = groundAt(here);
  float metresPerPixel = max(0.01, distance(vec3(here, z), uEye) / uFocal);
  float real = uWidths[kind].x;
  float least = uWidths[kind].y * uPixel * metresPerPixel;
  vColour = uStyles[kind];
  // Narrow streets fade out with the distance instead of turning into noise.
  if (uWidths[kind].y < 1.5) vColour.a *= pow(clamp(real / least, 0.0, 1.0), 1.3);
  vHalf = max(real, least) * 0.5 + uCasing * clamp(real * 0.09, metresPerPixel * uPixel * 0.7, 1.6);
  float reach = vHalf + metresPerPixel * 1.5;
  vLength = distance(aFrom, aTo);
  vec2 along = (aTo - aFrom) / max(vLength, 0.01);
  vRibbon = vec2(isEnd ? vLength + reach : -reach, side * reach);
  vStart = aInfo.y;
  vKind = kind;
  vPlace = vec3(here + along * (isEnd ? reach : -reach) + vec2(-along.y, along.x) * side * reach, z);
  gl_Position = vColour.a < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : lifted(vPlace);
}`,
  fragment: `${SCENE}
in vec3 vPlace;
in vec2 vRibbon;
in float vLength, vHalf, vStart;
flat in int vKind;
in vec4 vColour;
uniform float uCasing;
out vec4 colour;
void main() {
  float outside = max(0.0, max(-vRibbon.x, vRibbon.x - vLength));
  float away = length(vec2(outside, vRibbon.y));
  float pixelM = max(fwidth(vRibbon.y), 0.001);
  float alpha = clamp((vHalf - away) / pixelM + 0.5, 0.0, 1.0) * vColour.a;
  if (alpha < 0.004) discard;
  vec3 base = vColour.rgb;
  float alongM = vStart + vRibbon.x;
  if (vKind == 7 || vKind == 8) {
    // Water runs down the river.
    float wave = noise(vec2(alongM * 0.05 - uSeconds * 0.9, vRibbon.y * 0.3))
      + noise(vec2(alongM * 0.16 - uSeconds * 1.6, vRibbon.y * 0.6)) * 0.5;
    base *= 0.82 + wave * 0.3;
    alpha *= mix(1.0, fall(0.55, 1.0, away / vHalf), 0.6);
  } else if (uCasing == 0.0 && vKind < 4 && pixelM < 0.8) {
    float sharp = fall(0.25, 0.8, pixelM);
    float middle = 1.0 - smoothstep(0.1, 0.1 + pixelM, abs(vRibbon.y) - 0.08);
    float dash = step(fract(alongM / 9.0), 0.5);
    base = mix(base, mix(vec3(1.0), vec3(0.35, 0.25, 0.1), 0.2), middle * dash * sharp * 0.85);
  }
  base *= mix(1.0, cloudShade(vPlace.xy), 0.7);
  colour = vec4(inAir(base, vPlace), alpha);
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
  base = mix(base, vec3(1.0), uFlow * 0.55 * smoothstep(0.72, 0.98, pulse) * fall(0.98, 1.0, pulse)
    * fall(0.35, 0.8, abs(vRibbon.y) / vHalf));
  colour = vec4(inAir(base, vPlace), alpha * uColour.a);
}`,
};

const HOUSE_COLOURS = `
uniform vec3 uTown;
vec3 wallColour(float chance) {
  // Painted houses, as in most Indian towns.
  vec3 paint = chance < 0.34 ? vec3(0.96, 0.93, 0.86) : chance < 0.5 ? vec3(0.95, 0.86, 0.74)
    : chance < 0.62 ? vec3(0.93, 0.78, 0.72) : chance < 0.73 ? vec3(0.8, 0.87, 0.9)
    : chance < 0.84 ? vec3(0.84, 0.9, 0.78) : chance < 0.93 ? vec3(0.96, 0.89, 0.62) : vec3(0.76, 0.75, 0.73);
  return paint;
}
vec3 roofColour(float chance) {
  float other = fract(chance * 7.31);
  return other < 0.62 ? vec3(0.82, 0.81, 0.78) : other < 0.82 ? vec3(0.93, 0.92, 0.89)
    : other < 0.93 ? vec3(0.76, 0.44, 0.36) : vec3(0.5, 0.63, 0.72);
}
`;
const HOUSE_FRAGMENT = `${SCENE}${HOUSE_COLOURS}
in vec3 vRelative, vPlace;
in float vUpM, vHeightM;
in vec2 vRoof;
flat in vec2 vRoofSize;
flat in float vChance;
out vec4 colour;
void main() {
  vec3 facing = normalize(cross(dFdx(vRelative), dFdy(vRelative)));
  bool isRoof = facing.z > 0.7;
  vec3 base = isRoof ? roofColour(vChance) : wallColour(vChance);
  float shade = cloudShade(vPlace.xy);
  vec3 result;
  if (isRoof) {
    // A low wall runs around most flat roofs.
    float rim = min(vRoofSize.x - abs(vRoof.x), vRoofSize.y - abs(vRoof.y));
    float pixelM = max(fwidth(rim), 0.01);
    base *= 1.0 - 0.22 * fall(0.35, 0.35 + pixelM, rim) * fall(0.3, 1.2, pixelM);
    result = lit(base, vec3(0.0, 0.0, 1.0), shade);
    result *= mix(1.0, 0.3, uDarkness);
  } else {
    base *= mix(0.72, 1.0, smoothstep(0.0, 5.0, vUpM));
    result = lit(base, facing, shade);
    result *= mix(1.0, 0.42, uDarkness);
    vec2 cell = vec2(dot(vRelative.xy + uEye.xy, vec2(-facing.y, facing.x)) / 2.8, vUpM / 3.2);
    vec2 inside = fract(cell);
    vec2 soft = max(fwidth(cell), 0.001);
    float pane = smoothstep(0.26, 0.26 + soft.x, inside.x) * fall(0.74 - soft.x, 0.74, inside.x)
      * smoothstep(0.3, 0.3 + soft.y, inside.y) * fall(0.76 - soft.y, 0.76, inside.y);
    float clear = fall(0.3, 0.9, max(soft.x, soft.y));
    float isLit = step(0.45, random(floor(cell) + floor(vChance * 197.0)));
    result = mix(result, result * vec3(0.5, 0.58, 0.66), pane * clear * (1.0 - uDarkness) * 0.8);
    vec3 lamp = mix(vec3(1.0, 0.72, 0.36), vec3(1.0, 0.9, 0.72), random(floor(cell) + 3.0));
    // Too far for single windows: some houses are bright as a whole, others dark.
    float whole = step(0.35, fract(vChance * 31.0)) * (0.25 + 0.6 * fract(vChance * 53.0));
    result = mix(result, lamp, mix(whole, 0.05 + 0.95 * pane * isLit, clear) * uDarkness);
  }
  colour = vec4(inAir(result, vPlace), 1.0);
}`;
const HOUSE_OUT = `
uniform float uReachM, uGrown;
uniform vec2 uOrigin, uShadow;
uniform bool uIsShadow;
out vec3 vRelative, vPlace;
out float vUpM, vHeightM;
// Place on the roof from its middle, and half of its size, to find the rim.
out vec2 vRoof;
flat out vec2 vRoofSize;
flat out float vChance;
void place(vec2 at, vec2 middle, float upM, float heightM) {
  float away = distance(vec3(middle, uEye.z), uEye);
  // Houses rise out of the ground as the reader comes closer.
  float grown = uGrown * fall(uReachM * 0.78, uReachM, away);
  vHeightM = heightM;
  if (grown < 0.02) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  if (uIsShadow) {
    at += uShadow * upM * grown;
    vPlace = vec3(at, groundAt(at));
    gl_Position = lifted(vPlace);
  } else {
    vUpM = upM;
    // One metre deep in the ground, so that no wall floats on a slope.
    vPlace = vec3(at, groundAt(middle) + (upM > 0.0 ? upM * uSteepness * grown : -2.0));
    vRelative = vPlace - uEye;
    gl_Position = toScreen(vPlace);
  }
}`;

export const BOXES = {
  vertex: `${SCENE}${HOUSE_OUT}
layout(location = 0) in vec2 aMiddle;
layout(location = 1) in vec2 aSize;
layout(location = 2) in vec4 aMore;
uniform float uTileM;
void main() {
  vec2 middle = uOrigin + aMiddle * uTileM;
  float angle = aMore.x * 3.14159265;
  vec2 along = vec2(cos(angle), sin(angle));
  vec2 corner = vec2((gl_VertexID & 1) == 0 ? -0.5 : 0.5, (gl_VertexID & 2) == 0 ? -0.5 : 0.5);
  vec2 sizeM = aSize / 10.0;
  float heightM = aMore.y * 127.5;
  vChance = aMore.z;
  vec2 at = middle + along * corner.x * sizeM.x + vec2(-along.y, along.x) * corner.y * sizeM.y;
  place(at, middle, (gl_VertexID & 4) == 0 ? 0.0 : heightM, heightM);
  vRoof = corner * sizeM;
  vRoofSize = sizeM * 0.5;
}`,
  fragment: HOUSE_FRAGMENT,
};
/** Walls to the south, east, north and west, and the roof. Corners run against the clock. */
export const BOX_TRIANGLES = [
  ...[0, 1, 5, 0, 5, 4, 1, 3, 7, 1, 7, 5, 3, 2, 6, 3, 6, 7],
  ...[2, 0, 4, 2, 4, 6, 4, 5, 7, 4, 7, 6],
];

export const BUILDINGS = {
  vertex: `${SCENE}${HOUSE_OUT}
layout(location = 0) in vec3 aPlace;
layout(location = 1) in vec3 aMiddle;
void main() {
  vChance = aMiddle.z;
  vRoof = vec2(0.0);
  vRoofSize = vec2(9.0);
  place(uOrigin + aPlace.xy, uOrigin + aMiddle.xy, aPlace.z, aPlace.z);
}`,
  fragment: HOUSE_FRAGMENT,
};

/** Shadows on the ground. Every pixel is darkened only once, which the stencil takes care of. */
export const SHADOW_FRAGMENT = `${SCENE}
in vec3 vPlace;
out vec4 colour;
void main() {
  colour = vec4(0.02, 0.07, 0.12, 0.34 * (1.0 - uDarkness) * fall(1500.0, 3200.0, distance(vPlace, uEye)));
}`;

export const TREES = {
  vertex: `${SCENE}
layout(location = 0) in vec2 aPlace;
layout(location = 1) in vec2 aMore;
uniform vec2 uOrigin, uShadow;
uniform float uTileM, uReachM;
uniform bool uIsShadow;
out vec3 vPlace, vFacing;
out float vUp;
flat out float vChance;
const vec3 CORNERS[6] = vec3[6](vec3(0, 0, 1), vec3(0, 0, -1), vec3(1, 0, 0), vec3(0, 1, 0),
  vec3(-1, 0, 0), vec3(0, -1, 0));
void main() {
  vec2 middle = uOrigin + aPlace * uTileM;
  float ground = groundAt(middle);
  float away = distance(vec3(middle, ground), uEye);
  float grown = fall(uReachM * 0.7, uReachM, away);
  if (grown < 0.03) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // High in the hills the woods are cedar and pine: tall and narrow.
  float isPine = smoothstep(1500.0, 1900.0, ground / uSteepness);
  float tallM = mix(5.0, 11.0, aMore.x) * mix(1.0, 1.7, isPine) * grown;
  float wideM = mix(3.0, 6.0, aMore.y) * mix(1.0, 0.62, isPine) * grown;
  vec3 corner = CORNERS[gl_VertexID];
  float turn = aMore.y * 40.0;
  corner.xy = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * corner.xy;
  float sway = sin(uSeconds * 1.3 + middle.x * 0.05 + middle.y * 0.03) * 0.25 * max(0.0, corner.z);
  float upM = max(0.0, tallM * (corner.z > 0.5 ? 1.0 : corner.z < -0.5 ? 0.0 : mix(0.42, 0.22, isPine)));
  vec2 at = middle + corner.xy * wideM + vec2(sway, sway * 0.4);
  vChance = aMore.x;
  vUp = upM / tallM;
  vFacing = normalize(vec3(corner.xy, corner.z * 0.8 + 0.35));
  if (uIsShadow) {
    at += uShadow * upM;
    vPlace = vec3(at, groundAt(at));
    gl_Position = lifted(vPlace);
  } else {
    vPlace = vec3(at, ground + upM * uSteepness * 0.85);
    gl_Position = toScreen(vPlace);
  }
}`,
  fragment: `${SCENE}
in vec3 vPlace, vFacing;
in float vUp;
flat in float vChance;
uniform vec3 uForest;
uniform float uPlain;
out vec4 colour;
void main() {
  vec3 leaf = mix(vec3(0.2, 0.36, 0.17), vec3(0.4, 0.52, 0.24), vChance);
  leaf = mix(mix(leaf, uForest, 0.45), leaf * 0.86, uPhoto) * mix(0.62, 1.12, vUp);
  float plain = uPlain * (1.0 - uPhoto) * (1.0 - uDarkness);
  leaf = mix(leaf, vec3(0.6, 0.79, 0.6) + vChance * 0.05, plain * 0.85);
  vec3 result = lit(leaf, normalize(vFacing), cloudShade(vPlace.xy)) * mix(1.0, 0.36, uDarkness);
  colour = vec4(inAir(result, vPlace), 1.0);
}`,
};
/** Eight sides around six corners. */
export const TREE_TRIANGLES = [
  ...[0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 2],
  ...[1, 3, 2, 1, 4, 3, 1, 5, 4, 1, 2, 5],
];

export const CARS = {
  vertex: `${SCENE}
layout(location = 0) in vec4 aCar;
layout(location = 1) in float aChance;
out vec3 vRelative, vPlace;
out vec3 vBody;
flat out float vChance, vTowards;
void main() {
  float ground = groundAt(aCar.xy);
  float metresPerPixel = distance(vec3(aCar.xy, ground), uEye) / uFocal;
  // From far away a car would be smaller than a pixel. There it is drawn larger, as a moving dot.
  float grown = max(1.0, metresPerPixel * uPixel * mix(2.3, 3.0, uDarkness) / 3.4);
  bool isBus = aChance > 0.9;
  vec3 sizeM = isBus ? vec3(10.5, 2.6, 3.2) : vec3(4.1, 1.8, 1.55);
  vec3 corner = vec3((gl_VertexID & 1) == 0 ? -0.5 : 0.5, (gl_VertexID & 2) == 0 ? -0.5 : 0.5,
    (gl_VertexID & 4) == 0 ? 0.0 : 1.0);
  vBody = corner;
  if (corner.z > 0.5 && !isBus) corner.x *= 0.62;
  vec2 right = vec2(-aCar.w, aCar.z);
  vec3 size = grown > 1.0 ? vec3(vec2(mix(sizeM.x, 3.4, 0.7), mix(sizeM.y, 3.0, 0.7)) * grown, sizeM.z) : sizeM;
  vPlace = vec3(aCar.xy + aCar.zw * corner.x * size.x + right * corner.y * size.y,
    ground + 0.3 + corner.z * size.z * uSteepness);
  vRelative = vPlace - uEye;
  vChance = aChance;
  vTowards = dot(normalize(uEye.xy - aCar.xy), aCar.zw);
  gl_Position = lifted(vPlace);
}`,
  fragment: `${SCENE}
in vec3 vRelative, vPlace;
in vec3 vBody;
flat in float vChance, vTowards;
out vec4 colour;
void main() {
  vec3 facing = normalize(cross(dFdx(vRelative), dFdy(vRelative)));
  float pick = fract(vChance * 17.0);
  vec3 paint = vChance > 0.9 ? vec3(0.1, 0.5, 0.5) : pick < 0.42 ? vec3(0.95) : pick < 0.6 ? vec3(0.32, 0.35, 0.4)
    : pick < 0.74 ? vec3(0.75, 0.15, 0.12) : pick < 0.86 ? vec3(0.16, 0.32, 0.6) : vec3(0.98, 0.75, 0.15);
  if (facing.z < 0.6 && vBody.z > 0.5) paint = mix(paint, vec3(0.12, 0.16, 0.2), 0.75);
  vec3 result = lit(paint, facing, 1.0) * mix(1.0, 0.4, uDarkness);
  vec3 lamp = mix(vec3(1.0, 0.13, 0.06), vec3(1.0, 0.93, 0.74), smoothstep(-0.25, 0.25, vTowards));
  float metresPerPixel = length(vRelative) / uFocal;
  float ends = smoothstep(0.3, 0.5, abs(vBody.x));
  result = mix(result, lamp, uDarkness * mix(ends * 0.95, 0.95, smoothstep(0.3, 1.2, metresPerPixel)));
  colour = vec4(inAir(result, vPlace), 1.0);
}`,
};
