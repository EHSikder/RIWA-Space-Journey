/**
 * Procedural maps of Merritt Island and Cape Canaveral, drawn from real coordinates: the Atlantic
 * shoreline, the Banana and Indian Rivers, Mosquito Lagoon, the crawlerway from the VAB to the pads,
 * the main roads. Two tiles: a regional one (±120 km) and a detailed one around the pad (±2 km).
 * RGB = albedo (sRGB), A = water mask.
 */
import * as THREE from 'three';
import { enu } from '../frame';

type LL = [number, number]; // lat, lon

const COAST: LL[] = [
  [25, -80.1], [27, -80.2], [28.08, -80.6], [28.3, -80.6], [28.46, -80.53], [28.6, -80.59], [28.75, -80.69], [29, -80.9], [30, -81.3], [31, -81.4],
];
const LAGOONS: LL[][] = [
  // Indian River
  [[29.0, -80.95], [28.8, -80.84], [28.8, -80.76], [28.65, -80.76], [28.55, -80.71], [28.4, -80.7], [28.2, -80.66], [28.0, -80.6], [27.6, -80.38], [27.6, -80.42], [28.0, -80.65], [28.3, -80.76], [28.45, -80.78], [28.6, -80.81], [28.9, -80.92]],
  // Banana River
  [[28.53, -80.62], [28.53, -80.59], [28.45, -80.6], [28.35, -80.6], [28.2, -80.61], [28.15, -80.62], [28.2, -80.645], [28.35, -80.655], [28.45, -80.655], [28.5, -80.645]],
  // Mosquito Lagoon
  [[28.98, -80.88], [28.98, -80.82], [28.85, -80.74], [28.75, -80.69], [28.7, -80.71], [28.72, -80.75], [28.82, -80.8], [28.92, -80.86]],
  // Banana Creek
  [[28.625, -80.665], [28.632, -80.645], [28.62, -80.635], [28.605, -80.655], [28.6, -80.69], [28.61, -80.7]],
];
/** Pads, the VAB and the crawlerway (lat, lon). */
export const SITES = {
  lc39b: [28.6272, -80.6208] as LL,
  lc39a: [28.6084, -80.6043] as LL,
  slc41: [28.5835, -80.5831] as LL,
  vab: [28.5864, -80.6512] as LL,
};
/** A point `east` and `south` metres from a site. */
const off = (ll: LL, east: number, south: number): LL => [ll[0] - south / 111_320, ll[1] + east / (111_320 * Math.cos((ll[0] * Math.PI) / 180))];

/**
 * Rollout routes: the 39B crawlerway from the VAB's High Bay 3 door (straight north up the pad ramp at the
 * end), Falcon Heavy's transporter-erector from the hangar at the foot of the 39A ramp, Vulcan's rails
 * from the Vertical Integration Facility to SLC-41.
 */
export const ROLLOUT_ROUTES: Record<'crawler' | 'te' | 'rail', LL[]> = {
  crawler: [off(SITES.vab, 110, 0), [28.5864, -80.648], [28.6, -80.637], [28.615, -80.627], off(SITES.lc39b, 0, 340), SITES.lc39b],
  te: [off(SITES.lc39a, -300, 420), off(SITES.lc39a, 0, 250), SITES.lc39a],
  rail: [off(SITES.slc41, -520, 120), SITES.slc41],
};

const ROADS: { pts: LL[]; w: number; kind: 'road' | 'crawler' }[] = [
  { pts: ROLLOUT_ROUTES.crawler, w: 40, kind: 'crawler' },
  { pts: [[28.5864, -80.648], [28.595, -80.625], [28.6065, -80.6065]], w: 40, kind: 'crawler' },
  { pts: ROLLOUT_ROUTES.te, w: 16, kind: 'crawler' },
  { pts: ROLLOUT_ROUTES.rail, w: 12, kind: 'crawler' },
  { pts: [[28.42, -80.66], [28.52, -80.665], [28.58, -80.66], [28.7, -80.7], [28.8, -80.79]], w: 22, kind: 'road' }, // Kennedy Parkway
  { pts: [[28.52, -80.75], [28.52, -80.665]], w: 22, kind: 'road' }, // NASA Causeway
  { pts: [[28.58, -80.66], [28.6, -80.6], [28.63, -80.61], [28.66, -80.63]], w: 14, kind: 'road' },
];

/** Scene metres (x east, z south) for a lat/lon, small-area projection around the pad. */
export function llToXZ([lat, lon]: LL): [number, number] {
  const k = 111_320;
  return [(lon - enu.lonDeg) * k * Math.cos((enu.latDeg * Math.PI) / 180), -(lat - enu.latDeg) * k];
}

function coastLon(lat: number): number {
  for (let i = 1; i < COAST.length; i++) {
    if (lat <= COAST[i][0]) {
      const [a0, l0] = COAST[i - 1];
      const [a1, l1] = COAST[i];
      return l0 + ((lat - a0) / (a1 - a0)) * (l1 - l0);
    }
  }
  return COAST[COAST.length - 1][1];
}

// value noise
const PERM = new Float32Array(256 * 256);
{
  let s = 1234567;
  for (let i = 0; i < PERM.length; i++) {
    s = (s * 1_103_515_245 + 12_345) & 0x7fffffff;
    PERM[i] = s / 0x7fffffff;
  }
}
function vnoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const i0 = (xi & 255) + (yi & 255) * 256;
  const a = PERM[i0];
  const b = PERM[((xi + 1) & 255) + (yi & 255) * 256];
  const c = PERM[(xi & 255) + ((yi + 1) & 255) * 256];
  const d = PERM[((xi + 1) & 255) + ((yi + 1) & 255) * 256];
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function makeTerrainTexture(sizeM: number, px: number, detail: boolean): THREE.DataTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const toPx = (x: number, z: number): [number, number] => [((x / sizeM) + 0.5) * px, ((z / sizeM) + 0.5) * px];
  const llPx = (p: LL) => {
    const [x, z] = llToXZ(p);
    return toPx(x, z);
  };
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, px, px);
  const mpp = sizeM / px;
  // beach: a wide stroke along the shoreline (blue channel)
  ctx.strokeStyle = 'rgb(0,0,255)';
  ctx.lineWidth = Math.max(2.2, 70 / mpp);
  ctx.beginPath();
  for (let lat = 25; lat <= 31; lat += 0.005) {
    const [x, y] = llPx([lat, coastLon(lat)]);
    if (lat === 25) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  // ocean and lagoons (red channel)
  ctx.fillStyle = 'rgb(255,0,0)';
  ctx.beginPath();
  for (let lat = 25; lat <= 31; lat += 0.005) {
    const [x, y] = llPx([lat, coastLon(lat) + 0.0004]);
    if (lat === 25) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.lineTo(...llPx([31, -78]));
  ctx.lineTo(...llPx([25, -78]));
  ctx.closePath();
  ctx.fill();
  for (const poly of LAGOONS) {
    ctx.beginPath();
    poly.forEach((p, i) => (i ? ctx.lineTo(...llPx(p)) : ctx.moveTo(...llPx(p))));
    ctx.closePath();
    ctx.fill();
  }
  // roads, crawlerway, facility pads (green channel)
  ctx.lineCap = 'round';
  for (const r of ROADS) {
    ctx.strokeStyle = r.kind === 'crawler' ? 'rgb(0,200,0)' : 'rgb(0,120,0)';
    ctx.lineWidth = Math.max(2, r.w / mpp);
    ctx.beginPath();
    r.pts.forEach((p, i) => (i ? ctx.lineTo(...llPx(p)) : ctx.moveTo(...llPx(p))));
    ctx.stroke();
  }
  ctx.fillStyle = 'rgb(0,255,0)';
  for (const [k, ll] of Object.entries(SITES)) {
    const [x, y] = llPx(ll);
    const r = (k === 'vab' ? 260 : 330) / mpp;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  }
  const mask = ctx.getImageData(0, 0, px, px).data;
  const data = new Uint8Array(px * px * 4);
  for (let j = 0; j < px; j++) {
    for (let i = 0; i < px; i++) {
      const o = (j * px + i) * 4;
      const x = (i / px - 0.5) * sizeM;
      const z = (j / px - 0.5) * sizeM;
      const water = mask[o] / 255;
      const pave = mask[o + 1] / 255;
      const beach = mask[o + 2] / 255;
      const n1 = vnoise(x / 900, z / 900);
      const n2 = vnoise(x / 140, z / 140);
      const n3 = detail ? vnoise(x / 18, z / 18) : vnoise(x / 40, z / 40);
      // scrub and pine flatwoods vs. marsh
      const marsh = Math.max(0, Math.min(1, (n1 - 0.45) * 4));
      let r = 58 + 22 * n2 - 12 * marsh + 10 * n3;
      let g = 82 + 22 * n2 + 4 * marsh + 12 * n3;
      let b = 44 + 10 * n2 + 8 * marsh + 6 * n3;
      if (detail && Math.hypot(x, z) < 700) {
        // mowed grass inside the pad perimeter
        r = 74 + 12 * n3; g = 104 + 14 * n3; b = 52 + 6 * n3;
      }
      if (beach > 0.5) {
        r = 196 + 20 * n3; g = 184 + 18 * n3; b = 150 + 12 * n3;
      }
      if (pave > 0.3) {
        const crawler = pave > 0.7 && pave < 0.85;
        const v = crawler ? 168 + 18 * n3 : pave > 0.9 ? 150 + 20 * n3 : 92 + 10 * n3;
        r = v; g = v * 0.98; b = v * 0.93;
      }
      if (water > 0.5) {
        const lagoon = Math.abs(x) < sizeM && n1 > -1;
        r = 18 + 6 * n2; g = 46 + 10 * n2; b = 62 + 8 * n2;
        if (lagoon && beach < 0.5) { r += 6; g += 10; b += 2; }
      }
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = water > 0.5 ? 255 : 0;
    }
  }
  const tex = new THREE.DataTexture(data, px, px, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 8;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}
