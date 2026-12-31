/**
 * The programs that run on the graphics card. A vertex program places corners, a fragment program
 * colours pixels. Distances are metres.
 */
const SCENE = `
uniform mat4 uMatrix;
uniform vec3 uEye, uTowards, uSun, uAmbient, uSkyLow, uSkyTop;
uniform float uHazeM, uDarkness;
vec3 lit(vec3 colour, vec3 direction) {
  // Level ground is always equally bright, so that the colours of the map do not depend on the hour.
  float sun = min(1.38, max(0.0, dot(direction, uTowards)) / uTowards.z);
  return colour * (uAmbient * 0.75 + uSun * 0.54 * sun);
}
vec3 inAir(vec3 colour, float distanceM) {
  float share = distanceM / uHazeM;
  return mix(colour, uSkyLow, 1.0 - exp(-share * share));
}
// 1 below from, 0 above to. Calling smoothstep backwards is undefined on some cards.
float fall(float from, float to, float value) {
  return 1.0 - smoothstep(from, to, value);
}
float random(vec2 cell) {
  vec3 p = fract(vec3(cell.xyx) * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
`;

export const GROUND = {
  vertex: `${SCENE}
layout(location = 0) in float aHeight;
uniform float uSize, uHalfSize, uPicture;
out vec3 vPlace;
out vec2 vShare;
void main() {
  int size = int(uSize);
  vec2 cell = vec2(gl_VertexID % size, gl_VertexID / size) / (uSize - 1.0);
  vPlace = vec3((cell * 2.0 - 1.0) * uHalfSize, aHeight);
  vShare = cell;
  gl_Position = uMatrix * vec4(vPlace, 1.0);
}`,
  fragment: `${SCENE}
in vec3 vPlace;
in vec2 vShare;
uniform sampler2D uRelief, uCover;
uniform vec3 uValley, uHill, uRock, uForest, uGreen, uWater, uTown;
uniform float uPicture, uSteepness;
out vec4 colour;
void main() {
  vec3 relief = texture(uRelief, (vShare * (uPicture - 1.0) + 0.5) / uPicture).xyz * 2.0 - 1.0;
  vec4 cover = texture(uCover, vShare);
  float town = smoothstep(0.12, 0.85, cover.a);
  // Satellite heights include roofs. In town the ground is shown flatter, or it looks like rubble.
  vec2 tilt = relief.xy * mix(1.0, 0.25, town);
  vec3 direction = vec3(tilt, sqrt(max(0.05, 1.0 - dot(tilt, tilt))));
  float heightM = vPlace.z / uSteepness;
  vec3 base = mix(uValley, uHill, smoothstep(620.0, 1100.0, heightM));
  base = mix(base, uGreen, cover.g * 0.8);
  base = mix(base, uForest, cover.r * 0.85);
  base = mix(base, uRock, fall(0.6, 0.78, direction.z) * 0.55);
  base = mix(base, uRock, smoothstep(1700.0, 2500.0, heightM) * 0.3);
  base = mix(base, uTown, town * mix(0.7, 0.0, uDarkness));
  base = mix(base, uWater, cover.b);
  base *= 1.0 + relief.z * 0.45;
  vec3 result = lit(base, direction);
  // Contour lines every 100 m, stronger every 500 m, only where the hills are steep enough.
  float distanceM = distance(vPlace, uEye);
  float width = fwidth(heightM);
  float fine = abs(fract(heightM / 100.0 - 0.5) - 0.5) * 100.0 / max(width, 0.001);
  float bold = abs(fract(heightM / 500.0 - 0.5) - 0.5) * 500.0 / max(width, 0.001);
  float line = max((1.0 - smoothstep(0.4, 1.3, fine)) * 0.4, (1.0 - smoothstep(0.7, 1.8, bold)));
  line *= fall(7.0, 22.0, width) * smoothstep(850.0, 1000.0, heightM) * mix(0.13, 0.3, uDarkness);
  result = mix(result, mix(vec3(0.02, 0.2, 0.2), vec3(0.45, 0.85, 0.82), uDarkness), line);
  // The light of the streets on a dark evening.
  result += uTown * uDarkness * cover.a * cover.a * mix(0.05, 0.34, smoothstep(3000.0, 22000.0, distanceM));
  colour = vec4(inAir(result, distanceM), 1.0);
}`,
};

/** The cut faces around the map, which make it look like a model on a table. */
export const SIDE = {
  vertex: `${SCENE}
layout(location = 0) in vec4 aPlace;
out vec3 vPlace;
out float vDepth;
void main() {
  vPlace = aPlace.xyz;
  vDepth = aPlace.w;
  gl_Position = uMatrix * vec4(aPlace.xyz, 1.0);
}`,
  fragment: `${SCENE}
in vec3 vPlace;
in float vDepth;
uniform vec3 uSide;
out vec4 colour;
void main() {
  float layer = sin(vDepth * 0.021 + sin((vPlace.x + vPlace.y) * 0.0006) * 1.4) * 0.5 + 0.5;
  vec3 earth = uSide * (0.78 + 0.22 * smoothstep(0.3, 0.7, layer)) * mix(1.0, 0.62, smoothstep(0.0, 1500.0, vDepth));
  colour = vec4(inAir(earth, distance(vPlace, uEye)), 1.0);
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
  vec3 sky = mix(uSkyLow, uSkyTop, pow(clamp(ray.z * 3.2, 0.0, 1.0), 0.8));
  sky = mix(sky, uSkyLow * mix(0.86, 0.45, uDarkness), fall(-0.8, 0.0, ray.z));
  float near = max(0.0, dot(ray, uSunPlace));
  sky += uSun * (pow(near, 900.0) * 0.9 + pow(near, 12.0) * 0.16) * (1.0 - uDarkness);
  vec2 cell = vec2(atan(ray.x, ray.y) * 160.0, ray.z * 200.0);
  float star = step(0.992, random(floor(cell))) * fall(0.0, 0.45, length(fract(cell) - 0.5));
  sky += star * uDarkness * smoothstep(0.02, 0.3, ray.z) * 0.8;
  // A little noise hides the bands that a soft gradient has on most screens.
  colour = vec4(sky + (random(gl_FragCoord.xy) - 0.5) / 160.0, 1.0);
}`,
};

/** Roads and rivers. Each piece becomes a rectangle that always faces the reader. */
export const LINES = {
  vertex: `${SCENE}
layout(location = 0) in vec3 aFrom;
layout(location = 1) in vec3 aTo;
layout(location = 2) in float aKind;
uniform vec2 uScreen;
uniform float uFocal, uCasing, uPixel, uNear;
uniform vec4 uStyles[10];
uniform vec2 uWidths[10];
out vec2 vPixel;
out float vLength, vHalf, vDistance;
out vec4 vColour;
// Moves a place towards the eye. It stays on the same pixel, but wins against the ground below it.
vec4 lifted(vec3 place) {
  vec3 way = uEye - place;
  float distanceM = length(way);
  return uMatrix * vec4(place + way / distanceM * min(distanceM * 0.5, 5.0 + distanceM * 0.012), 1.0);
}
void main() {
  int kind = int(aKind);
  vec4 from = lifted(aFrom);
  vec4 to = lifted(aTo);
  vColour = uStyles[kind];
  if ((from.w < uNear && to.w < uNear) || vColour.a == 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // The part behind the camera is cut off. Dividing by its depth would turn it around.
  if (from.w < uNear) from = mix(from, to, (uNear - from.w) / (to.w - from.w));
  if (to.w < uNear) to = mix(to, from, (uNear - to.w) / (from.w - to.w));
  vec2 a = from.xy / from.w * uScreen * 0.5;
  vec2 b = to.xy / to.w * uScreen * 0.5;
  vLength = distance(a, b);
  vec2 along = vLength > 0.001 ? (b - a) / vLength : vec2(1.0, 0.0);
  bool isEnd = gl_VertexID > 1;
  float side = gl_VertexID % 2 == 0 ? -1.0 : 1.0;
  vec4 clip = isEnd ? to : from;
  float real = uWidths[kind].x * uFocal / clip.w;
  float least = uWidths[kind].y * uPixel;
  // Narrow streets fade out with the distance instead of turning into noise.
  vColour.a *= least > 1.4 * uPixel ? 1.0 : pow(clamp(real / least, 0.0, 1.0), 1.5);
  vHalf = max(real, least) * 0.5 + uCasing * uPixel * clamp(real / (3.0 * uPixel), 0.35, 1.0);
  float reach = vHalf + 1.0;
  vPixel = vec2(isEnd ? vLength + reach : -reach, side * reach);
  vec2 place = (isEnd ? b : a) + along * (isEnd ? reach : -reach) + vec2(-along.y, along.x) * side * reach;
  vDistance = distance(isEnd ? aTo : aFrom, uEye);
  gl_Position = vec4(place / (uScreen * 0.5), clip.z / clip.w, 1.0);
}`,
  fragment: `${SCENE}
in vec2 vPixel;
in float vLength, vHalf, vDistance;
in vec4 vColour;
out vec4 colour;
void main() {
  float outside = max(0.0, max(-vPixel.x, vPixel.x - vLength));
  float alpha = clamp(vHalf - length(vec2(outside, vPixel.y)) + 0.5, 0.0, 1.0) * vColour.a;
  if (alpha < 0.004) discard;
  colour = vec4(inAir(vColour.rgb, vDistance), alpha);
}`,
};

export const BUILDINGS = {
  vertex: `${SCENE}
layout(location = 0) in vec4 aPlace;
layout(location = 1) in vec4 aFacing;
layout(location = 2) in vec2 aWall;
uniform float uGrown;
out vec3 vFacing;
out vec2 vWall;
out float vDistance, vSeed, vUp;
void main() {
  float away = distance(aPlace.xyz, uEye);
  // Houses rise out of the ground as the reader comes closer.
  float grown = uGrown * fall(6500.0, 10500.0, away);
  vec3 place = vec3(aPlace.xy, aPlace.w + (aPlace.z - aPlace.w) * grown - (1.0 - grown) * 3.0);
  vFacing = aFacing.z > 0.5 ? vec3(0.0, 0.0, 1.0) : vec3(aFacing.xy, 0.0);
  vWall = aWall / 10.0;
  vSeed = aFacing.w;
  vUp = aPlace.z - aPlace.w;
  vDistance = away;
  gl_Position = grown < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : uMatrix * vec4(place, 1.0);
}`,
  fragment: `${SCENE}
in vec3 vFacing;
in vec2 vWall;
in float vDistance, vSeed, vUp;
uniform vec3 uWall, uRoof, uTown;
out vec4 colour;
void main() {
  bool isRoof = vFacing.z > 0.5;
  vec3 base = isRoof ? uRoof : uWall * mix(0.8, 1.0, smoothstep(0.0, 6.0, vWall.y));
  base *= 0.84 + vSeed * 0.16;
  vec3 result = lit(base, vFacing) + base * (isRoof ? 0.0 : 0.12);
  if (!isRoof) {
    vec2 cell = vWall / vec2(3.0, 3.2);
    vec2 inside = fract(cell);
    vec2 soft = max(fwidth(cell), 0.001);
    float pane = smoothstep(0.24, 0.24 + soft.x, inside.x) * fall(0.76 - soft.x, 0.76, inside.x)
      * smoothstep(0.3, 0.3 + soft.y, inside.y) * fall(0.78 - soft.y, 0.78, inside.y);
    float clear = fall(0.25, 0.75, max(soft.x, soft.y));
    float isLit = step(0.4, random(floor(cell) + floor(vSeed * 97.0)));
    result = mix(result, result * 0.72, pane * clear * (1.0 - uDarkness));
    result = mix(result, vec3(1.0, 0.76, 0.4), mix(0.42, 0.14 + 0.86 * pane * isLit, clear) * uDarkness);
  }
  colour = vec4(inAir(result, vDistance), 1.0);
}`,
};
