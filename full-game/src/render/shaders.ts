/**
 * GLSL for the celestial bodies. All world-space values are in kilometres relative to the floating origin.
 * Every shader includes three.js' logarithmic-depth chunks because the scene spans 1 m to 1 AU.
 */

const LOGDEPTH_VS_PARS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
`;
const LOGDEPTH_FS_PARS = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
`;

// ---------------------------------------------------------------- Earth surface
export const earthVertex = /* glsl */ `
${LOGDEPTH_VS_PARS}
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;

export const earthFragment = /* glsl */ `
${LOGDEPTH_FS_PARS}
uniform sampler2D uDay;
uniform sampler2D uNight;
uniform sampler2D uClouds;
uniform sampler2D uOcean;
uniform vec3 uSunDir;
uniform float uSunIntensity;
uniform float uNightIntensity;
uniform float uExposure;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vPosW);
  float NdotL = dot(N, L);
  float lit = max(NdotL, 0.0);

  vec3 day = texture2D(uDay, vUv).rgb;
  vec3 night = texture2D(uNight, vUv).rgb;
  float cloud = smoothstep(0.06, 0.95, texture2D(uClouds, vUv).r);
  float ocean = texture2D(uOcean, vUv).r;

  vec3 col = day * lit;

  // Sun glint on open water: Fresnel-weighted narrow + broad specular lobes.
  vec3 H = normalize(L + V);
  float NdotH = max(dot(N, H), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
  float glint = pow(NdotH, 600.0) * 80.0 + pow(NdotH, 60.0) * 0.8;
  col += vec3(1.0, 0.95, 0.88) * glint * fresnel * ocean * lit * (1.0 - cloud);

  col = mix(col, vec3(0.92) * lit, cloud);
  col *= uSunIntensity;

  // City lights appear past the terminator (civil twilight â‰ˆ 6Â° below the horizon).
  float darkness = smoothstep(0.03, -0.12, NdotL);
  col += night * night * darkness * (1.0 - 0.9 * cloud) * uNightIntensity;
  gl_FragColor = vec4(col * uExposure, 1.0);
}`;

// ---------------------------------------------------------------- Earth atmosphere
// Single-scattering Rayleigh + Mie, ray-marched through a 100 km shell.
// Coefficients (per km): Rayleigh Î² = (5.802, 13.558, 33.1)e-3, H_R = 8 km; Mie Î² = 3.996e-3, H_M = 1.2 km, g = 0.76.
export const atmosphereVertex = /* glsl */ `
${LOGDEPTH_VS_PARS}
varying vec3 vPosW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;

export const atmosphereFragment = /* glsl */ `
${LOGDEPTH_FS_PARS}
uniform vec3 uCenter;
uniform vec3 uSunDir;
uniform float uPlanetRadius;
uniform float uAtmosphereRadius;
uniform float uSunIntensity;
uniform float uExposure;
varying vec3 vPosW;

const vec3 BETA_R = vec3(5.802e-3, 13.558e-3, 33.1e-3);
const float BETA_M = 3.996e-3;
const float BETA_M_EXT = 4.40e-3;
const float H_R = 8.0;
const float H_M = 1.2;
const float G_M = 0.76;
const int STEPS = 16;
const int LIGHT_STEPS = 6;

// Numerically stable ray/sphere intersection (sphere at origin). Returns (t0, t1) or (-1, -1).
vec2 raySphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  vec3 closest = ro - b * rd;
  float d2 = dot(closest, closest);
  float r2 = r * r;
  if (d2 > r2) return vec2(-1.0);
  float s = sqrt(r2 - d2);
  return vec2(-b - s, -b + s);
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 rd = normalize(vPosW - cameraPosition);
  vec3 ro = cameraPosition - uCenter;
  vec2 tA = raySphere(ro, rd, uAtmosphereRadius);
  if (tA.y < 0.0) discard;
  float tStart = max(tA.x, 0.0);
  float tEnd = tA.y;
  vec2 tP = raySphere(ro, rd, uPlanetRadius);
  if (tP.x > 0.0) tEnd = min(tEnd, tP.x);
  float seg = (tEnd - tStart) / float(STEPS);
  vec3 L = normalize(uSunDir);

  vec3 sumR = vec3(0.0);
  vec3 sumM = vec3(0.0);
  float odR = 0.0;
  float odM = 0.0;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * (tStart + seg * (float(i) + 0.5));
    float h = length(p) - uPlanetRadius;
    float dR = exp(-h / H_R) * seg;
    float dM = exp(-h / H_M) * seg;
    odR += dR;
    odM += dM;
    vec2 tl = raySphere(p, L, uAtmosphereRadius);
    float segL = tl.y / float(LIGHT_STEPS);
    float odLR = 0.0;
    float odLM = 0.0;
    bool shadowed = false;
    for (int j = 0; j < LIGHT_STEPS; j++) {
      vec3 pl = p + L * (segL * (float(j) + 0.5));
      float hl = length(pl) - uPlanetRadius;
      if (hl < 0.0) { shadowed = true; break; }
      odLR += exp(-hl / H_R) * segL;
      odLM += exp(-hl / H_M) * segL;
    }
    if (!shadowed) {
      vec3 tau = BETA_R * (odR + odLR) + BETA_M_EXT * (odM + odLM);
      vec3 att = exp(-tau);
      sumR += dR * att;
      sumM += dM * att;
    }
  }
  float mu = dot(rd, L);
  float phaseR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  float g2 = G_M * G_M;
  float phaseM = 3.0 / (8.0 * PI) * ((1.0 - g2) * (1.0 + mu * mu)) / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * G_M * mu, 1.5));
  vec3 color = uSunIntensity * (sumR * BETA_R * phaseR + sumM * BETA_M * phaseM);
  gl_FragColor = vec4(color * uExposure, 1.0);
}`;

// ---------------------------------------------------------------- Moon
// Lunar-Lambert photometry (McEwen 1991): reflectance = AÂ·[2L(g)Â·Î¼0/(Î¼0+Î¼) + (1âˆ’L(g))Â·Î¼0].
// This is why the full Moon looks evenly bright to its limb instead of shading like a matte ball.
export const moonVertex = /* glsl */ `
${LOGDEPTH_VS_PARS}
uniform sampler2D uHeight;
uniform float uRadius;
uniform float uHeightScale;
varying vec2 vUv;
varying vec3 vDir;
varying vec3 vObj;
void main() {
  vUv = uv;
  vec2 rg = texture2D(uHeight, uv).rg;
  float h = ((rg.r * 255.0 * 256.0 + rg.g * 255.0) / 65535.0) * 22.0 - 11.0; // km, LOLA relative to 1737.4
  vDir = normalize(position);
  vObj = vDir * (uRadius + h * uHeightScale);
  vec4 wp = modelMatrix * vec4(vObj, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;

export const moonFragment = /* glsl */ `
${LOGDEPTH_FS_PARS}
uniform sampler2D uColor;
uniform sampler2D uNormal;
uniform vec3 uSunDirBody;
uniform vec3 uEarthDirBody;
uniform vec3 uCameraBody;
uniform float uSunIntensity;
uniform float uEarthshine;
uniform float uExposure;
varying vec2 vUv;
varying vec3 vDir;
varying vec3 vObj;
void main() {
  #include <logdepthbuf_fragment>
  vec3 up = normalize(vDir);
  vec3 east = vec3(-up.y, up.x, 0.0);
  float le = length(east);
  east = le > 1e-5 ? east / le : vec3(1.0, 0.0, 0.0);
  vec3 north = cross(up, east);
  vec3 tn = texture2D(uNormal, vUv).xyz * 2.0 - 1.0;
  vec3 N = normalize(east * tn.x + north * tn.y + up * tn.z);

  vec3 L = normalize(uSunDirBody);
  vec3 V = normalize(uCameraBody - vObj);
  float mu0 = max(dot(N, L), 0.0);
  float mu = max(dot(N, V), 1e-3);
  float g = degrees(acos(clamp(dot(L, V), -1.0, 1.0)));
  float Lg = clamp(1.0 - 0.019 * g + 2.42e-4 * g * g - 1.46e-6 * g * g * g, 0.0, 1.0);
  float refl = 2.0 * Lg * mu0 / (mu0 + mu) + (1.0 - Lg) * mu0;
  refl *= smoothstep(-0.03, 0.02, dot(up, L)); // geometric terminator

  vec3 albedo = texture2D(uColor, vUv).rgb;
  vec3 col = albedo * refl * uSunIntensity;
  col += albedo * max(dot(N, normalize(uEarthDirBody)), 0.0) * uEarthshine;
  gl_FragColor = vec4(col * uExposure, 1.0);
}`;

// ---------------------------------------------------------------- Stars
// Deep Star Maps 2020: equirectangular in J2000 equatorial coordinates, RA 0h at the image centre,
// RA increasing to the left. Sampled per pixel from the view direction (no texture seam).
export const starsVertex = /* glsl */ `
${LOGDEPTH_VS_PARS}
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}`;

export const starsFragment = /* glsl */ `
${LOGDEPTH_FS_PARS}
uniform sampler2D uStars;
uniform float uIntensity;
uniform float uExposure;
varying vec3 vDir;
void main() {
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vDir);
  float ra = atan(d.y, d.x);
  float dec = asin(clamp(d.z, -1.0, 1.0));
  vec2 uv = vec2(fract(0.5 - ra / (2.0 * PI)), 0.5 + dec / PI);
  vec2 uvB = vec2(fract(uv.x + 0.5) - 0.5, uv.y);
  vec2 dxA = dFdx(uv), dyA = dFdy(uv), dxB = dFdx(uvB), dyB = dFdy(uvB);
  vec2 dx = abs(dxA.x) < abs(dxB.x) ? dxA : dxB;
  vec2 dy = abs(dyA.x) < abs(dyB.x) ? dyA : dyB;
  vec3 c = textureGrad(uStars, uv, dx, dy).rgb;
  gl_FragColor = vec4(c * uIntensity * uExposure, 1.0);
}`;

// ---------------------------------------------------------------- Sun glow
export const glowVertex = /* glsl */ `
${LOGDEPTH_VS_PARS}
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;

export const glowFragment = /* glsl */ `
${LOGDEPTH_FS_PARS}
uniform vec3 uColor;
uniform float uCoreFraction;
uniform float uExposure;
varying vec2 vUv;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vUv * 2.0 - 1.0);
  if (r > 1.0) discard;
  float x = r / uCoreFraction;
  float glow = 0.08 / (x * x + 0.08) * (1.0 - smoothstep(0.6, 1.0, r));
  gl_FragColor = vec4(uColor * glow * uExposure, 1.0);
}`;
