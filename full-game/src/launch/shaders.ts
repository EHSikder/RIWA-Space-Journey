/**
 * GLSL for the launch scene (metres, pad-centred east-up-south frame, logarithmic depth).
 *
 * Sky and aerial perspective: single-scattering Rayleigh + Mie through a 100 km shell around the real
 * Earth (the same model as the space scene, in metres), so the sky darkens to black as the rocket climbs,
 * distant ground hazes blue, and a low Sun turns red.
 */

const LOGDEPTH_VS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
`;
const LOGDEPTH_FS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
`;

export const ATMOSPHERE = /* glsl */ `
uniform vec3 uCenter;
uniform float uRadius;
uniform vec3 uSunDir;
uniform float uSunIntensity;
uniform float uSunE;
uniform float uExposure;

const vec3 BETA_R = vec3(5.802e-6, 13.558e-6, 33.1e-6);
const float BETA_M = 3.996e-6;
const float BETA_M_EXT = 4.40e-6;
const float H_R = 8000.0;
const float H_M = 1200.0;
const float G_M = 0.76;
const float ATMO = 100000.0;

vec2 raySphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  vec3 closest = ro - b * rd;
  float d2 = dot(closest, closest);
  float r2 = r * r;
  if (d2 > r2) return vec2(-1.0);
  float s = sqrt(r2 - d2);
  return vec2(-b - s, -b + s);
}

// optical depth (Rayleigh, Mie) from point p (planet-centred) toward the Sun; x < 0 when the planet blocks it
vec2 sunDepth(vec3 p, vec3 L) {
  vec2 tp = raySphere(p, L, uRadius - 2000.0);
  if (tp.x > 0.0) return vec2(-1.0);
  vec2 tl = raySphere(p, L, uRadius + ATMO);
  float seg = max(tl.y, 0.0) / 6.0;
  vec2 od = vec2(0.0);
  for (int j = 0; j < 6; j++) {
    float h = length(p + L * (seg * (float(j) + 0.5))) - uRadius;
    od += vec2(exp(-h / H_R), exp(-h / H_M)) * seg;
  }
  return od;
}

vec3 sunTransmittance(vec3 p, vec3 L) {
  vec2 od = sunDepth(p, L);
  if (od.x < 0.0) return vec3(0.0);
  return exp(-(BETA_R * od.x + BETA_M_EXT * od.y));
}

// In-scattered light and transmittance along ro + rd·t, t in [0, tMax] (planet-centred coordinates).
vec3 scatter(vec3 ro, vec3 rd, float tMax, out vec3 transmittance, int steps) {
  vec2 tA = raySphere(ro, rd, uRadius + ATMO);
  transmittance = vec3(1.0);
  if (tA.y < 0.0) return vec3(0.0);
  float t0 = max(tA.x, 0.0);
  float t1 = min(tA.y, tMax);
  if (t1 <= t0) return vec3(0.0);
  float seg = (t1 - t0) / float(steps);
  vec3 L = normalize(uSunDir);
  vec3 sumR = vec3(0.0);
  vec3 sumM = vec3(0.0);
  float odR = 0.0;
  float odM = 0.0;
  for (int i = 0; i < 24; i++) {
    if (i >= steps) break;
    vec3 p = ro + rd * (t0 + seg * (float(i) + 0.5));
    float h = max(length(p) - uRadius, 0.0);
    float dR = exp(-h / H_R) * seg;
    float dM = exp(-h / H_M) * seg;
    odR += dR;
    odM += dM;
    vec2 ls = sunDepth(p, L);
    if (ls.x >= 0.0) {
      vec3 att = exp(-(BETA_R * (odR + ls.x) + BETA_M_EXT * (odM + ls.y)));
      sumR += dR * att;
      sumM += dM * att;
    }
  }
  transmittance = exp(-(BETA_R * odR + BETA_M_EXT * odM));
  float mu = dot(rd, L);
  float phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  float g2 = G_M * G_M;
  float phaseM = 3.0 / (8.0 * PI) * ((1.0 - g2) * (1.0 + mu * mu)) / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * G_M * mu, 1.5));
  return uSunIntensity * (sumR * BETA_R * phaseR + sumM * BETA_M * phaseM);
}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
`;

// ------------------------------------------------------------------ sky dome (drawn first, at "infinity")
export const skyVertex = /* glsl */ `
${LOGDEPTH_VS}
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;

export const skyFragment = /* glsl */ `
${LOGDEPTH_FS}
${ATMOSPHERE}
uniform float uStars;
varying vec3 vDir;
void main() {
  #include <logdepthbuf_fragment>
  vec3 rd = normalize(vDir);
  vec3 ro = cameraPosition - uCenter;
  vec2 tP = raySphere(ro, rd, uRadius);
  float tMax = tP.x > 0.0 ? tP.x : 1e9;
  vec3 T;
  vec3 col = scatter(ro, rd, tMax, T, 16);
  vec3 L = normalize(uSunDir);
  if (tP.x < 0.0) {
    // the Sun's disk (0.27° radius) and a soft corona for the bloom
    float mu = dot(rd, L);
    float disk = smoothstep(0.999985, 0.999990, mu);
    col += T * disk * 2000.0;
    col += T * pow(max(mu, 0.0), 3000.0) * 8.0;
    // stars, when the sky is dark enough to show them
    vec3 cell = floor(rd * 520.0);
    float h = hash13(cell);
    float star = step(0.9965, h) * pow(hash13(cell + 7.0), 6.0) * 2.5;
    float skyLum = dot(col, vec3(0.3, 0.5, 0.2));
    col += vec3(star) * T * uStars * smoothstep(0.25, 0.0, skyLum);
  }
  gl_FragColor = vec4(col * uExposure, 1.0);
}`;

// ------------------------------------------------------------------ ground: the globe and the local terrain
export const groundVertex = /* glsl */ `
${LOGDEPTH_VS}
varying vec2 vUv;
varying vec3 vPosW;
varying vec3 vNormalW;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;

/**
 * uLocal = 1 for the terrain tile around the pad (procedural maps in metres), 0 for the globe (NASA maps).
 * The globe discards its fragments inside the terrain tile.
 */
export const groundFragment = /* glsl */ `
${LOGDEPTH_FS}
${ATMOSPHERE}
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform sampler2D uClouds;
uniform sampler2D uOcean;
uniform sampler2D uNear;
uniform sampler2D uFar;
uniform float uLocal;
uniform vec2 uPadLL;
uniform float uHole;
uniform float uNearSize;
uniform float uFarSize;
uniform float uTime;
varying vec2 vUv;
varying vec3 vPosW;
varying vec3 vNormalW;

float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  float a = hash13(vec3(i, 1.0)), b = hash13(vec3(i + vec2(1.0, 0.0), 1.0));
  float c = hash13(vec3(i + vec2(0.0, 1.0), 1.0)), d = hash13(vec3(i + vec2(1.0, 1.0), 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vPosW);
  vec3 albedo;
  float water;
  float cloud = 0.0;
  vec3 night = vec3(0.0);
  if (uLocal > 0.5) {
    vec2 xz = vPosW.xz;
    float r = length(xz);
    vec4 far = texture2D(uFar, xz / uFarSize + 0.5);
    vec4 tex = far;
    if (abs(xz.x) < uNearSize * 0.5 && abs(xz.y) < uNearSize * 0.5) {
      vec4 near = texture2D(uNear, xz / uNearSize + 0.5);
      float edge = smoothstep(uNearSize * 0.5, uNearSize * 0.42, max(abs(xz.x), abs(xz.y)));
      tex = mix(far, near, edge);
    }
    albedo = tex.rgb;
    water = tex.a;
    // toward the edge of the tile, hand over to the NASA Blue Marble colours so the seam disappears
    float edge = smoothstep(uFarSize * 0.30, uFarSize * 0.45, r);
    if (edge > 0.0) {
      float lat = uPadLL.x - xz.y / 111320.0;
      float lon = uPadLL.y + xz.x / (111320.0 * cos(radians(uPadLL.x)));
      vec2 guv = vec2((lon + 180.0) / 360.0, (lat + 90.0) / 180.0);
      albedo = mix(albedo, texture2D(uDay, guv).rgb, edge);
      water = mix(water, texture2D(uOcean, guv).r, edge);
    }
    // fine detail so the ground holds up close
    float d = vnoise(xz * 0.9) * 0.5 + vnoise(xz * 0.13) * 0.5;
    albedo *= mix(1.0, 0.82 + 0.36 * d, 1.0 - water);
    // ocean waves: perturb the normal
    if (water > 0.5 && length(vPosW - cameraPosition) < 20000.0) {
      float w1 = sin(xz.x * 0.21 + uTime * 1.3 + vnoise(xz * 0.05) * 6.0);
      float w2 = sin(xz.y * 0.17 - uTime * 1.1 + vnoise(xz * 0.07) * 6.0);
      N = normalize(N + vec3(w1, 0.0, w2) * 0.035);
    }
    // fade into the globe at the tile's edge
    if (r > uFarSize * 0.47) discard;
  } else {
    vec3 rel = vPosW - uCenter;
    // hole where the local terrain tile is drawn
    if (uHole > 0.0 && length(vPosW.xz) < uHole && vPosW.y > -200000.0) discard;
    albedo = texture2D(uDay, vUv).rgb;
    night = texture2D(uNight, vUv).rgb;
    cloud = smoothstep(0.06, 0.95, texture2D(uClouds, vUv).r);
    water = texture2D(uOcean, vUv).r;
  }
  vec3 p = vPosW - uCenter;
  vec3 sunT = sunTransmittance(p + normalize(p) * 10.0, L);
  float lit = max(dot(N, L), 0.0);
  vec3 col = albedo * lit * sunT;
  // sky light on the ground (a fraction of the zenith sky)
  float skyUp = clamp(dot(normalize(p), L) * 3.0 + 0.3, 0.0, 1.0);
  col += albedo * vec3(0.18, 0.24, 0.36) * skyUp * 0.35;
  // sun glint on water
  vec3 H = normalize(L + V);
  float NdotH = max(dot(N, H), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
  // sharp glints close up, a broad sun-glitter patch far away (where waves are below a pixel)
  float far = smoothstep(4000.0, 30000.0, length(vPosW - cameraPosition));
  col += sunT * (pow(NdotH, 900.0) * 90.0 * (1.0 - far) + pow(NdotH, mix(80.0, 220.0, far)) * mix(0.7, 2.5, far)) * fresnel * water * lit * (1.0 - cloud);
  col = mix(col, vec3(0.9) * (lit * sunT + vec3(0.06)), cloud);
  col *= uSunE / PI;
  float darkness = smoothstep(0.03, -0.12, dot(normalize(p), L));
  col += night * night * darkness * (1.0 - 0.9 * cloud) * 1.4;
  // aerial perspective from the camera to this point
  vec3 ro = cameraPosition - uCenter;
  vec3 seg = vPosW - cameraPosition;
  float dist = length(seg);
  vec3 T;
  vec3 ins = scatter(ro, seg / dist, dist, T, 10);
  col = col * T + ins;
  gl_FragColor = vec4(col * uExposure, 1.0);
}`;

// ------------------------------------------------------------------ rocket exhaust
/**
 * The plume is a lathe shell along −y (downstream). The vertex shader shapes it from the nozzle exit
 * radius into a column (sea level) or a balloon (near vacuum); the fragment shader integrates brightness
 * through the shell (view-dependent thickness), adds shock diamonds and turbulence.
 */
export const plumeVertex = /* glsl */ `
${LOGDEPTH_VS}
uniform float uExpand;
uniform float uLength;
uniform float uRadius;
uniform float uTime;
varying float vS;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec2 vAround;
void main() {
  float s = clamp(-position.y, 0.0, 1.0); // 0 at the nozzle, 1 at the tail
  vS = s;
  float swell = 1.0 + uExpand * pow(s, 0.55) * 4.0;
  float taper = mix(1.0, 0.35, smoothstep(0.65, 1.0, s)) * (1.0 + (1.0 - uExpand) * 0.9 * s);
  float wobble = 1.0 + 0.04 * sin(uTime * 40.0 + s * 30.0 + position.x * 9.0);
  float rad = uRadius * swell * taper * wobble;
  vec3 pos = vec3(position.x * rad, -s * uLength, position.z * rad);
  vAround = vec2(atan(position.z, position.x), s);
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vPosW = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * vec3(position.x, 0.0, position.z));
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;

export const plumeFragment = /* glsl */ `
${LOGDEPTH_FS}
uniform vec3 uCore;
uniform vec3 uEdge;
uniform float uDiamonds;
uniform float uOpacity;
uniform float uLevel;
uniform float uTime;
uniform float uExposure;
uniform float uSoot;
varying float vS;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec2 vAround;
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y);
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 V = normalize(cameraPosition - vPosW);
  float facing = abs(dot(normalize(vNormalW), V));
  float thick = pow(facing, 1.6);
  float s = vS;
  float turb = n2(vec2(vAround.x * 3.0, s * 14.0 - uTime * 28.0)) * 0.6 + n2(vec2(vAround.x * 7.0, s * 33.0 - uTime * 55.0)) * 0.4;
  float diamonds = 1.0 + uDiamonds * 2.2 * pow(0.5 + 0.5 * cos(s * 6.2831 * 5.0), 8.0) * exp(-s * 2.5);
  float fade = (1.0 - smoothstep(0.35, 1.0, s)) * smoothstep(0.0, 0.02, s + 0.01);
  vec3 col = mix(uCore, uEdge, smoothstep(0.0, 0.7, s) * (1.0 - thick * 0.6));
  col *= diamonds * (0.55 + 0.75 * turb) * thick * fade * uLevel;
  // soot darkens the outer kerosene plume
  col *= mix(1.0, 0.55 + 0.45 * turb, uSoot * smoothstep(0.2, 0.8, s));
  gl_FragColor = vec4(col * uOpacity * uExposure, 1.0);
}`;

// ------------------------------------------------------------------ smoke and steam particles (instanced billboards)
export const smokeVertex = /* glsl */ `
${LOGDEPTH_VS}
attribute vec4 aPosSize;   // xyz world, w size
attribute vec4 aColor;     // rgb tint, a opacity
attribute float aSpin;
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vPosW;
void main() {
  vUv = uv;
  vColor = aColor;
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float c = cos(aSpin), s = sin(aSpin);
  vec2 q = vec2(c * position.x - s * position.y, s * position.x + c * position.y);
  vec3 wp = aPosSize.xyz + (camRight * q.x + camUp * q.y) * aPosSize.w;
  vPosW = wp;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  #include <logdepthbuf_vertex>
}`;

export const smokeFragment = /* glsl */ `
${LOGDEPTH_FS}
uniform sampler2D uPuff;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbient;
uniform vec3 uGlowPos;
uniform vec3 uGlowColor;
uniform float uExposure;
varying vec2 vUv;
varying vec4 vColor;
varying vec3 vPosW;
void main() {
  #include <logdepthbuf_fragment>
  vec4 t = texture2D(uPuff, vUv);
  float a = t.a * vColor.a;
  if (a < 0.004) discard;
  // fake volumetric lighting: the puff texture's rgb holds a normal-ish shading term
  vec3 n = normalize(vec3(t.r * 2.0 - 1.0, t.g * 2.0 - 1.0, 0.6));
  float sunLit = 0.55 + 0.45 * clamp(dot(n.xy, normalize(uSunDir.xy + 1e-4)) * 0.5 + 0.5, 0.0, 1.0);
  vec3 col = vColor.rgb * (uSunColor * sunLit + uAmbient);
  float d = length(vPosW - uGlowPos);
  col += vColor.rgb * uGlowColor / (1.0 + d * d * 0.00012);
  gl_FragColor = vec4(col * uExposure, a);
}`;
