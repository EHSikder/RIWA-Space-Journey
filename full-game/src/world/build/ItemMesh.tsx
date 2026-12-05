import { createContext, useContext, useMemo } from 'react';
import * as THREE from 'three';
import { cmGeom } from '../../game/ait/geometry';
import type { ItemDef, Vec3 } from '../../game/ait/types';
import type { Design } from '../../sim/design/design';
import { canvasTexture } from '../materials';

/**
 * Procedural flight hardware, drawn at real size from the item's dimensions (which come from the design).
 * Item frame: +x is the side a technician works from, +y up the module axis, z lateral.
 */

const std = (color: string, metalness: number, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });

export const hw = {
  alodine: std('#c9b57e', 0.75, 0.38),
  alu: std('#b9bec6', 0.85, 0.32),
  aluDark: std('#8b929b', 0.8, 0.4),
  titanium: std('#a7a9ad', 0.9, 0.28),
  steel: std('#c5c8cc', 0.95, 0.22),
  carbon: std('#2b2d31', 0.35, 0.45),
  black: std('#1b1d21', 0.2, 0.6),
  white: std('#eceef1', 0.05, 0.55),
  paint: std('#f4f5f6', 0.02, 0.3),
  osr: std('#e4ebf2', 0.6, 0.12),
  mliGold: std('#d4ad54', 0.95, 0.33),
  mliSilver: std('#d7dbe0', 0.95, 0.3),
  kapton: std('#c88a2c', 0.4, 0.4, { transparent: true, opacity: 0.85 }),
  cells: std('#16234f', 0.6, 0.22, { emissive: '#050a1c' }),
  ablator: std('#4b3526', 0, 0.95),
  tps: std('#d9dce1', 0.05, 0.7),
  harness: std('#e6e0cc', 0.1, 0.65),
  orange: std('#e2731f', 0.2, 0.5),
  fuel: std('#3a6fd8', 0.2, 0.5),
  ox: std('#d8573a', 0.2, 0.5),
  fabric: std('#eef0ea', 0, 0.9),
  cushion: std('#2f4e86', 0, 0.85),
  screen: std('#0a1824', 0.2, 0.25, { emissive: '#1a5f86', emissiveIntensity: 0.7 }),
  copper: std('#9a6440', 0.95, 0.3, { side: THREE.DoubleSide }),
  nozzle: std('#3b3d42', 0.85, 0.35, { side: THREE.DoubleSide }),
  rubber: std('#24262a', 0, 0.8),
  blue: std('#2f6fbe', 0.2, 0.5),
  dish: std('#eef0f2', 0.2, 0.4, { side: THREE.DoubleSide }),
  shell: std('#b7bcc6', 0.55, 0.45, { side: THREE.DoubleSide }),
  cabin: std('#d6d9dd', 0.1, 0.7),
};
type Mats = typeof hw;

/** Translucent stand-in used for "where this goes" ghosts. */
const ghostMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 0.95, 1.6), transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
const ghostMats = Object.fromEntries(Object.keys(hw).map((k) => [k, ghostMat])) as unknown as Mats;
const MatCtx = createContext<Mats>(hw);
const useM = () => useContext(MatCtx);

const labelCache = new Map<string, THREE.Texture>();
function labelTex(text: string, color = '#f3f5f7') {
  const key = `${text}|${color}`;
  let t = labelCache.get(key);
  if (!t) {
    t = canvasTexture(256, 96, '#20252c', [{ text, size: 44, y: 50, align: 'center', color, weight: 700, font: 'mono' }], (ctx) => {
      ctx.fillStyle = '#e8b923';
      ctx.fillRect(0, 86, 256, 10);
    });
    labelCache.set(key, t);
  }
  return t;
}

/** Flat ring in the XZ plane, y from 0 to `t`. */
function annulus(r0: number, r1: number, t: number, seg = 64) {
  const s = new THREE.Shape();
  s.absarc(0, 0, r1, 0, Math.PI * 2, false);
  const h = new THREE.Path();
  h.absarc(0, 0, r0, 0, Math.PI * 2, true);
  s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: seg });
  g.rotateX(-Math.PI / 2);
  return g;
}

/** Arc of a cylinder centred on local +x, passing through the origin; axis at (−R, ·, 0). */
function arcGeo(R: number, h: number, spanDeg: number, rTop = R) {
  const span = (spanDeg * Math.PI) / 180;
  const g = new THREE.CylinderGeometry(rTop, R, h, 32, 1, true, Math.PI / 2 - span / 2, span);
  return g;
}

/** Cylinder between two local points. */
function Rod({ a, b, r, m }: { a: Vec3; b: Vec3; r: number; m: THREE.Material }) {
  const { pos, quat, len } = useMemo(() => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const d = vb.clone().sub(va);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    return { pos: va.add(vb).multiplyScalar(0.5), quat: q, len: d.length() };
  }, [a, b]);
  return (
    <mesh material={m} position={pos} quaternion={quat} castShadow>
      <cylinderGeometry args={[r, r, len, 10]} />
    </mesh>
  );
}

const num = (d: ItemDef, k: string) => Number((d.dims as Record<string, unknown>)[k] ?? 0);

// ------------------------------------------------------------------ kinds
function Bulkhead({ d }: { d: ItemDef }) {
  const m = useM();
  const R = num(d, 'R'), h = num(d, 'h'), holeR = num(d, 'holeR');
  const plate = useMemo(() => annulus(holeR, R - 0.03, 0.04), [R, holeR]);
  const flange = useMemo(() => annulus(R - 0.18, R, 0.03), [R]);
  return (
    <group>
      <mesh material={m.alodine} position={[0, h / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[R, R, h, 64, 1, true]} />
      </mesh>
      <mesh geometry={flange} material={m.alodine} position={[0, h - 0.03, 0]} />
      <mesh geometry={flange} material={m.alodine} />
      <mesh geometry={plate} material={m.alu} position={[0, h - 0.06, 0]} receiveShadow />
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        const rm = (holeR + R) / 2;
        return (
          <mesh key={i} material={m.alodine} position={[Math.cos(a) * rm, h - 0.01, Math.sin(a) * rm]} rotation={[0, -a, 0]}>
            <boxGeometry args={[R - holeR - 0.1, 0.05, 0.04]} />
          </mesh>
        );
      })}
      {/* thrust frame legs */}
      {[0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        return <Rod key={i} a={[Math.cos(a) * (holeR + 0.05), h - 0.05, Math.sin(a) * (holeR + 0.05)]} b={[Math.cos(a) * 1.15, 0.03, Math.sin(a) * 1.15]} r={0.035} m={m.aluDark} />;
      })}
    </group>
  );
}

function Engine({ d }: { d: ItemDef }) {
  const m = useM();
  const re = num(d, 'exitR'), L = num(d, 'len');
  const nozzle = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 20; i++) {
      const s = i / 20;
      pts.push(new THREE.Vector2(0.14 + (re - 0.14) * Math.pow(s, 0.7), -0.4 - s * (L - 0.4)));
    }
    return new THREE.LatheGeometry(pts, 48);
  }, [re, L]);
  const cryo = !!(d.dims as Record<string, unknown>).cryo;
  return (
    <group>
      <mesh material={m.steel} position={[0, 0.015, 0]}>
        <cylinderGeometry args={[0.46, 0.46, 0.03, 32]} />
      </mesh>
      <mesh material={m.steel} position={[0, -0.18, 0]} castShadow>
        <cylinderGeometry args={[0.17, 0.14, 0.36, 24]} />
      </mesh>
      <mesh geometry={nozzle} material={cryo ? m.copper : m.nozzle} castShadow />
      <mesh material={m.aluDark} position={[0.22, -0.12, 0]}>
        <boxGeometry args={[0.12, 0.16, 0.12]} />
      </mesh>
      <mesh material={m.aluDark} position={[-0.22, -0.12, 0]}>
        <boxGeometry args={[0.12, 0.16, 0.12]} />
      </mesh>
      <mesh material={m.steel} position={[0, -0.36, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.2, 0.02, 8, 24]} />
      </mesh>
    </group>
  );
}

function Box({ d, w, h, depth, color, label }: { d: ItemDef; w: number; h: number; depth: number; color: string; label: string }) {
  const m = useM();
  const body = useMemo(() => (m === ghostMats ? ghostMat : std(color, 0.55, 0.42)), [color, m]);
  return (
    <group>
      <mesh material={body} position={[depth / 2, h / 2, 0]} castShadow>
        <boxGeometry args={[depth, h, w]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={m.aluDark} position={[0.006, h / 2, s * (w / 2 + 0.035)]}>
          <boxGeometry args={[0.012, h, 0.07]} />
        </mesh>
      ))}
      {label && m !== ghostMats && (
        <mesh position={[depth + 0.002, h * 0.25, 0]} rotation={[0, Math.PI / 2, 0]}>
          <planeGeometry args={[Math.min(w * 0.7, 0.24), Math.min(w * 0.7, 0.24) * 0.375]} />
          <meshStandardMaterial map={labelTex(label)} roughness={0.6} />
        </mesh>
      )}
      {d.kind === 'battery' && (
        <mesh material={m.black} position={[depth + 0.01, h * 0.75, 0]}>
          <boxGeometry args={[0.02, 0.03, w * 0.6]} />
        </mesh>
      )}
      {d.kind === 'regPanel' &&
        [-0.15, -0.05, 0.05, 0.15].map((z) => (
          <mesh key={z} material={m.steel} position={[depth + 0.03, h * 0.62, z]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.025, 0.025, 0.06, 12]} />
          </mesh>
        ))}
      {d.kind === 'console' && (
        <mesh material={m.screen} position={[depth + 0.002, h / 2, 0]} rotation={[0, Math.PI / 2, 0]}>
          <planeGeometry args={[w * 0.82, h * 0.74]} />
        </mesh>
      )}
    </group>
  );
}

function Tank({ d }: { d: ItemDef }) {
  const m = useM();
  const r = num(d, 'r'), cyl = num(d, 'cyl');
  const fluid = String((d.dims as Record<string, unknown>).fluid);
  const fuel = fluid === 'MMH' || fluid === 'LH2';
  return (
    <group>
      <mesh material={m.titanium} position={[0, r + cyl / 2 + 0.02, 0]} castShadow receiveShadow>
        <capsuleGeometry args={[r, cyl, 12, 32]} />
      </mesh>
      <mesh material={fuel ? m.fuel : m.ox} position={[0, r + cyl / 2 + 0.02, 0]}>
        <cylinderGeometry args={[r * 1.005, r * 1.005, 0.07, 32, 1, true]} />
      </mesh>
      <mesh material={m.alodine} position={[0, 0.09, 0]}>
        <cylinderGeometry args={[r * 0.75, r + 0.04, 0.18, 32, 1, true]} />
      </mesh>
    </group>
  );
}

function Copv({ d }: { d: ItemDef }) {
  const m = useM();
  const r = num(d, 'r');
  return (
    <group position={[-0.15, 0, 0]}>
      <mesh material={m.carbon} position={[0, r + 0.06, 0]} castShadow>
        <sphereGeometry args={[r, 32, 20]} />
      </mesh>
      <mesh material={m.aluDark} position={[0, 0.04, 0]}>
        <boxGeometry args={[0.7, 0.08, 0.7]} />
      </mesh>
      <mesh material={m.steel} position={[0, 2 * r + 0.1, 0]}>
        <cylinderGeometry args={[0.04, 0.04, 0.1, 12]} />
      </mesh>
    </group>
  );
}

function Ring({ d }: { d: ItemDef }) {
  const m = useM();
  const R = num(d, 'R'), h = num(d, 'h');
  const flange = useMemo(() => annulus(R - 0.25, R, 0.035), [R]);
  return (
    <group>
      <mesh material={m.alodine} position={[0, h / 2, 0]} castShadow>
        <cylinderGeometry args={[R, R, h, 64, 1, true]} />
      </mesh>
      <mesh geometry={flange} material={m.alodine} position={[0, h - 0.035, 0]} />
      <mesh geometry={flange} material={m.alodine} />
    </group>
  );
}

function Panel({ d, R, h, span, m, offset = 0, y0 = 0 }: { d?: ItemDef; R: number; h: number; span: number; m: THREE.Material; offset?: number; y0?: number }) {
  const geo = useMemo(() => arcGeo(R + offset, h, span), [R, h, span, offset]);
  void d;
  return <mesh geometry={geo} material={m} position={[-R, y0 + h / 2, 0]} castShadow receiveShadow />;
}

function Line({ d }: { d: ItemDef }) {
  const m = useM();
  const path = (d.dims as { path: Vec3[] }).path;
  const geo = useMemo(() => {
    const pts = path.map((p) => new THREE.Vector3(...p));
    // drop the run to the bulkhead between ends so it does not cut through the tanks
    const via: THREE.Vector3[] = [];
    for (let i = 0; i < pts.length; i++) {
      via.push(pts[i]);
      if (i < pts.length - 1) {
        const mid = pts[i].clone().lerp(pts[i + 1], 0.5);
        mid.y = Math.min(pts[i].y, pts[i + 1].y) + (d.kind === 'pressLine' ? 0.25 : 0.05);
        via.push(mid);
      }
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(via, false, 'centripetal'), 96, d.kind === 'pressLine' ? 0.012 : 0.024, 8, false);
  }, [path, d.kind]);
  return <mesh geometry={geo} material={m.steel} />;
}

function Harness({ d }: { d: ItemDef }) {
  const m = useM();
  const r = num(d, 'r'), y = num(d, 'y'), top = num(d, 'riserTop');
  return (
    <group>
      <mesh material={m.harness} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[r, 0.03, 8, 96]} />
      </mesh>
      {/* a riser beside the rack in every bay */}
      {[0, 90, 180, 270].map((a) => {
        const t = ((a + 16) * Math.PI) / 180;
        return <Rod key={a} a={[1.45 * Math.cos(t), y, 1.45 * Math.sin(t)]} b={[1.45 * Math.cos(t), top, 1.45 * Math.sin(t)]} r={0.022} m={m.harness} />;
      })}
    </group>
  );
}

function ThrusterPod() {
  const m = useM();
  return (
    <group>
      <mesh material={m.white} position={[0.12, 0, 0]} castShadow>
        <boxGeometry args={[0.24, 0.36, 0.36]} />
      </mesh>
      {[[0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(([, y, z], i) => (
        <mesh key={i} material={m.nozzle} position={[0.18, y * 0.22, z * 0.22]} rotation={[z ? (z > 0 ? Math.PI / 2 : -Math.PI / 2) : y > 0 ? 0 : Math.PI, 0, 0]}>
          <coneGeometry args={[0.05, 0.1, 12, 1, true]} />
        </mesh>
      ))}
    </group>
  );
}

function AuxPair() {
  const m = useM();
  return (
    <group>
      <mesh material={m.aluDark} position={[0.05, 0.14, 0]}>
        <boxGeometry args={[0.1, 0.3, 0.42]} />
      </mesh>
      {[-0.1, 0.1].map((z) => (
        <mesh key={z} material={m.nozzle} position={[0.16, -0.02, z]} rotation={[0, 0, -2.6]}>
          <coneGeometry args={[0.06, 0.18, 12, 1, true]} />
        </mesh>
      ))}
    </group>
  );
}

function Wing({ d }: { d: ItemDef }) {
  const m = useM();
  const len = num(d, 'len'), width = num(d, 'width');
  const ph = len / 3;
  return (
    <group>
      <mesh material={m.aluDark} position={[0.05, 0.1, 0]}>
        <boxGeometry args={[0.12, 0.2, 0.5]} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <mesh key={i} material={i === 2 ? m.carbon : m.cells} position={[0.08 + i * 0.06, 0.3 + ph / 2, 0]} castShadow>
          <boxGeometry args={[0.04, ph, width]} />
        </mesh>
      ))}
    </group>
  );
}

function Hga({ d }: { d: ItemDef }) {
  const m = useM();
  const D = num(d, 'D');
  const dish = useMemo(() => {
    const R = D / 2, depth = R * 0.32;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i++) {
      const r = (R * i) / 16;
      pts.push(new THREE.Vector2(Math.max(0.001, r), depth * (r / R) ** 2));
    }
    const g = new THREE.LatheGeometry(pts, 40);
    g.rotateZ(-Math.PI / 2);
    return g;
  }, [D]);
  return (
    <group>
      <mesh material={m.aluDark} position={[0.04, 0, 0]}>
        <boxGeometry args={[0.08, 0.26, 0.26]} />
      </mesh>
      <Rod a={[0.05, 0, 0]} b={[0.6, 0, 0]} r={0.04} m={m.alu} />
      <mesh material={m.aluDark} position={[0.62, 0, 0]}>
        <sphereGeometry args={[0.07, 16, 12]} />
      </mesh>
      <mesh geometry={dish} material={m.dish} position={[0.66, 0, 0]} castShadow />
      <Rod a={[0.66 + D * 0.16, 0, 0]} b={[0.66 + D * 0.42, 0, 0]} r={0.012} m={m.alu} />
    </group>
  );
}

function Deployer({ d }: { d: ItemDef }) {
  const m = useM();
  const size = num(d, 'size');
  return (
    <group>
      <mesh material={m.alodine} position={[0.03, 0.4, 0]} castShadow>
        <boxGeometry args={[0.06, size, size]} />
      </mesh>
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([y, z], i) => (
        <Rod key={i} a={[0.06, 0.4 + y * size * 0.4, z * size * 0.4]} b={[0.4, 0.4 + y * 0.3, z * 0.3]} r={0.02} m={m.aluDark} />
      ))}
      <mesh material={m.steel} position={[0.42, 0.4, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.42, 0.025, 8, 48]} />
      </mesh>
    </group>
  );
}

function RelaySat({ d }: { d: ItemDef }) {
  const m = useM();
  const bus = num(d, 'bus'), dish = num(d, 'dish'), array = num(d, 'array');
  const panelH = Math.min(bus * 1.05, array / 2 / (bus * 0.9));
  return (
    <group position={[bus / 2 + 0.02, 0.4, 0]}>
      <mesh material={m.mliGold} castShadow>
        <boxGeometry args={[bus, bus * 1.1, bus]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={m.cells} position={[0, 0, s * (bus / 2 + 0.03)]}>
          <boxGeometry args={[bus * 0.9, panelH, 0.04]} />
        </mesh>
      ))}
      <mesh material={m.dish} position={[0, bus * 0.55 + dish * 0.28, 0]}>
        <cylinderGeometry args={[0.12 + dish * 0.05, 0.08, dish * 0.56, 16]} />
      </mesh>
      <mesh material={m.aluDark} position={[bus / 2 + 0.06, 0, 0]}>
        <boxGeometry args={[0.12, 0.25, 0.25]} />
      </mesh>
    </group>
  );
}

function Adapter({ d }: { d: ItemDef }) {
  const m = useM();
  const R = num(d, 'R'), topR = num(d, 'topR'), h = num(d, 'h');
  return (
    <group>
      <mesh material={m.white} position={[0, h / 2, 0]} castShadow>
        <cylinderGeometry args={[topR, R, h, 64, 1, true]} />
      </mesh>
      <mesh material={m.alu} position={[0, h - 0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[topR - 0.06, 0.035, 8, 64]} />
      </mesh>
    </group>
  );
}

function Tracker({ d }: { d: ItemDef }) {
  const m = useM();
  const baffle = num(d, 'baffle');
  return (
    <group>
      <mesh material={m.black} position={[0.07, 0, 0]}>
        <boxGeometry args={[0.14, 0.16, 0.16]} />
      </mesh>
      <group position={[0.14, 0.04, 0]} rotation={[0, 0, -1.0]}>
        <mesh material={m.black} position={[0, baffle / 2, 0]}>
          <cylinderGeometry args={[0.06, 0.045, baffle, 16, 1, true]} />
        </mesh>
      </group>
    </group>
  );
}

function Vessel({ design }: { design: Design }) {
  const m = useM();
  const c = useMemo(() => cmGeom(design), [design]);
  const geos = useMemo(() => {
    const band = (y0: number, y1: number, phiStart = 0, phiLen = Math.PI * 2) => {
      const pts: THREE.Vector2[] = [];
      const n = 12;
      for (let i = 0; i <= n; i++) {
        const y = y0 + ((y1 - y0) * i) / n;
        pts.push(new THREE.Vector2(c.outerR(y), y));
      }
      return new THREE.LatheGeometry(pts, 64, phiStart, phiLen);
    };
    const phiH = Math.PI / 2 - c.hatchAngle;
    const half = c.hatchHalfW / c.outerR((c.hatchY0 + c.hatchY1) / 2);
    const top = new THREE.CylinderGeometry(c.Rt * 0.72, c.Rt * 0.72, c.H * 0.14, 32, 1, true);
    return {
      low: band(0.001, c.hatchY0),
      mid: band(c.hatchY0, c.hatchY1, phiH + half, Math.PI * 2 - 2 * half),
      high: band(c.hatchY1, c.H * 0.82),
      top,
      floor: new THREE.CircleGeometry(c.outerR(c.floorY) - c.wall, 48),
      base: new THREE.CircleGeometry(c.Rb - 0.12, 48),
      cap: new THREE.CircleGeometry(c.Rt * 0.72, 32),
      half,
      phiH,
    };
  }, [c]);
  return (
    <group>
      <mesh geometry={geos.low} material={m.shell} castShadow receiveShadow />
      <mesh geometry={geos.mid} material={m.shell} castShadow receiveShadow />
      <mesh geometry={geos.high} material={m.shell} castShadow receiveShadow />
      <mesh geometry={geos.top} material={m.shell} position={[0, c.H * 0.93, 0]} />
      <mesh geometry={geos.cap} material={m.shell} position={[0, c.H, 0]} rotation={[-Math.PI / 2, 0, 0]} />
      <mesh geometry={geos.base} material={m.alu} position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} />
      <mesh geometry={geos.floor} material={m.cabin} position={[0, c.floorY, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow />
      {/* hatch frame */}
      <group rotation={[0, -c.hatchAngle, 0]}>
        {[c.hatchY0, c.hatchY1].map((y) => (
          <mesh key={y} material={m.aluDark} position={[c.outerR(y) + 0.02, y, 0]}>
            <boxGeometry args={[0.08, 0.06, c.hatchHalfW * 2 + 0.12]} />
          </mesh>
        ))}
      </group>
      {/* windows */}
      {[30, 150, 210, 330].map((a) => {
        const t = (a * Math.PI) / 180, y = c.H * 0.55;
        return (
          <mesh key={a} material={m.black} position={[Math.cos(t) * (c.outerR(y) + 0.01), y, Math.sin(t) * (c.outerR(y) + 0.01)]} rotation={[0, -t + Math.PI / 2, 0]}>
            <boxGeometry args={[0.32, 0.26, 0.02]} />
          </mesh>
        );
      })}
    </group>
  );
}

/** The closed side hatch (drawn once the cabin closeout closes it). */
export function Hatch({ design }: { design: Design }) {
  const c = useMemo(() => cmGeom(design), [design]);
  const y = (c.hatchY0 + c.hatchY1) / 2;
  const R = c.outerR(y);
  return (
    <group rotation={[0, -c.hatchAngle, 0]}>
      <mesh material={hw.shell} position={[R + 0.01, y, 0]} rotation={[0, 0, c.half]}>
        <boxGeometry args={[0.08, c.hatchY1 - c.hatchY0, c.hatchHalfW * 2]} />
      </mesh>
    </group>
  );
}

function Seat() {
  const m = useM();
  return (
    <group>
      <mesh material={m.alu} position={[0, 0.06, 0]}>
        <boxGeometry args={[0.9, 0.08, 0.55]} />
      </mesh>
      <mesh material={m.cushion} position={[0.15, 0.2, 0]} rotation={[0, 0, 0.25]}>
        <boxGeometry args={[0.6, 0.1, 0.5]} />
      </mesh>
      <mesh material={m.cushion} position={[-0.32, 0.32, 0]} rotation={[0, 0, -0.9]}>
        <boxGeometry args={[0.45, 0.1, 0.5]} />
      </mesh>
      <mesh material={m.cushion} position={[0.5, 0.36, 0]} rotation={[0, 0, 0.9]}>
        <boxGeometry args={[0.28, 0.1, 0.44]} />
      </mesh>
    </group>
  );
}

function TankSmall({ d }: { d: ItemDef }) {
  const r = num(d, 'r'), h = num(d, 'h');
  const color = String((d.dims as Record<string, unknown>).color ?? '#cccccc');
  const m = useM();
  const mat = useMemo(() => (m === ghostMats ? ghostMat : std(color, 0.4, 0.4)), [color, m]);
  return (
    <mesh material={mat} position={[r + 0.03, h / 2, 0]} castShadow>
      <capsuleGeometry args={[r, Math.max(0.01, h - 2 * r), 8, 20]} />
    </mesh>
  );
}

function Soft({ size, m }: { size: Vec3; m: THREE.Material }) {
  return (
    <mesh material={m} position={[size[0] / 2 + 0.02, size[1] / 2, 0]} castShadow>
      <boxGeometry args={size} />
    </mesh>
  );
}

function Backshell({ d, design }: { d: ItemDef; design: Design }) {
  const m = useM();
  const c = useMemo(() => cmGeom(design), [design]);
  const yb = num(d, 'yb'), yt = num(d, 'yt'), span = num(d, 'span');
  const ym = (yb + yt) / 2;
  const geo = useMemo(() => arcGeo(c.outerR(yb) + 0.035, yt - yb, span, c.outerR(yt) + 0.035), [c, yb, yt, span]);
  return <mesh geometry={geo} material={m.tps} position={[-c.outerR(ym), 0, 0]} castShadow />;
}

function HeatShield({ d }: { d: ItemDef }) {
  const m = useM();
  const R = num(d, 'Rb'), t = num(d, 't');
  const geo = useMemo(() => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 16; i++) {
      const r = (R * i) / 16;
      pts.push(new THREE.Vector2(Math.max(0.001, r), -t * (1 - (r / R) ** 2) * 0.6 - t * 0.4));
    }
    pts.push(new THREE.Vector2(R, 0), new THREE.Vector2(0.001, 0));
    return new THREE.LatheGeometry(pts, 64);
  }, [R, t]);
  return (
    <group>
      <mesh geometry={geo} material={m.ablator} castShadow />
      <mesh material={m.titanium} position={[0, -0.01, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[R - 0.05, 0.035, 8, 64]} />
      </mesh>
    </group>
  );
}

function Las({ d }: { d: ItemDef }) {
  const m = useM();
  const Rb = num(d, 'Rb'), Rt = num(d, 'Rt'), H = num(d, 'H');
  return (
    <group>
      <mesh material={m.white} position={[0, H * 0.525, 0]} castShadow>
        <cylinderGeometry args={[Rt * 0.9, Rb * 1.03, H * 1.05, 48, 1, true]} />
      </mesh>
      <mesh material={m.white} position={[0, H * 1.05 + 1.2, 0]}>
        <coneGeometry args={[Rt * 0.9, 2.4, 32, 1, true]} />
      </mesh>
      <mesh material={m.alu} position={[0, H * 1.05 + 4.4, 0]} castShadow>
        <cylinderGeometry args={[0.45, 0.55, 4.2, 24]} />
      </mesh>
      {[0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        return (
          <mesh key={i} material={m.nozzle} position={[Math.cos(a) * 0.5, H * 1.05 + 2.6, Math.sin(a) * 0.5]} rotation={[0, -a, -2.4]}>
            <coneGeometry args={[0.12, 0.3, 12, 1, true]} />
          </mesh>
        );
      })}
    </group>
  );
}

function Body({ d, design }: { d: ItemDef; design: Design }) {
  const m = useM();
  const x = d.dims as Record<string, number & string>;
  switch (d.kind) {
    case 'bulkhead': return <Bulkhead d={d} />;
    case 'engine': return <Engine d={d} />;
    case 'actuator':
      return (
        <group>
          <mesh material={m.aluDark} position={[0, 0.04, 0]}>
            <boxGeometry args={[0.16, 0.08, 0.2]} />
          </mesh>
          <Rod a={[-0.02, 0.08, 0]} b={[-0.38, -0.28, 0]} r={0.035} m={m.steel} />
          <mesh material={m.black} position={[-0.08, 0.12, 0]}>
            <cylinderGeometry args={[0.05, 0.05, 0.16, 16]} />
          </mesh>
        </group>
      );
    case 'longeron':
      return (
        <group>
          <mesh material={m.alodine} position={[0, num(d, 'len') / 2, 0]} castShadow>
            <boxGeometry args={[0.1, num(d, 'len'), 0.12]} />
          </mesh>
          <mesh material={m.aluDark} position={[0.02, 0.06, 0]}>
            <boxGeometry args={[0.14, 0.12, 0.16]} />
          </mesh>
        </group>
      );
    case 'tank': return <Tank d={d} />;
    case 'copv': return <Copv d={d} />;
    case 'ring': return <Ring d={d} />;
    case 'strut': {
      const len = num(d, 'len'), rise = num(d, 'rise');
      const run = Math.sqrt(Math.max(0, len * len - rise * rise));
      return <Rod a={[0, 0, 0]} b={[run, rise, 0]} r={0.03} m={m.titanium} />;
    }
    case 'regPanel': case 'box': case 'battery': case 'console': case 'controller':
      return <Box d={d} w={num(d, 'w')} h={num(d, 'h')} depth={num(d, 'depth')} color={x.color || '#555c66'} label={x.label || ''} />;
    case 'feedLine': case 'pressLine': return <Line d={d} />;
    case 'harness': return <Harness d={d} />;
    case 'thrusterPod': return <ThrusterPod />;
    case 'auxPair': return <AuxPair />;
    case 'shearPanel': return <Panel R={num(d, 'R')} h={num(d, 'h')} span={num(d, 'span')} m={m.alu} />;
    case 'radiator': return <Panel R={num(d, 'R')} h={num(d, 'h')} span={num(d, 'span')} m={x.coating === 'osr' ? m.osr : m.paint} offset={0.03} />;
    case 'mli': {
      const R = num(d, 'R'), h = num(d, 'h'), y0 = num(d, 'radY0'), rh = num(d, 'radH');
      return (
        <group>
          {y0 > 0.05 && <Panel R={R} h={y0} span={num(d, 'span')} m={m.mliSilver} offset={0.06} />}
          {h - y0 - rh > 0.05 && <Panel R={R} h={h - y0 - rh} span={num(d, 'span')} m={m.mliSilver} offset={0.06} y0={y0 + rh} />}
        </group>
      );
    }
    case 'sada':
      return (
        <group>
          <mesh material={m.aluDark} position={[0.1, 0.12, 0]}>
            <boxGeometry args={[0.2, 0.25, 0.25]} />
          </mesh>
          <mesh material={m.black} position={[0.24, 0.12, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.08, 0.08, 0.1, 20]} />
          </mesh>
        </group>
      );
    case 'wing': return <Wing d={d} />;
    case 'hga': return <Hga d={d} />;
    case 'lga':
      return (
        <group>
          <mesh material={m.aluDark} position={[0.01, 0, 0]}>
            <boxGeometry args={[0.02, 0.16, 0.16]} />
          </mesh>
          <mesh material={m.white} position={[0.08, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.05, 0.06, 0.12, 16]} />
          </mesh>
        </group>
      );
    case 'deployer': return <Deployer d={d} />;
    case 'relaySat': return <RelaySat d={d} />;
    case 'adapter': return <Adapter d={d} />;
    case 'tracker': return <Tracker d={d} />;
    case 'ballast':
      return (
        <mesh material={m.carbon} position={[0.03, 0.13, 0]}>
          <boxGeometry args={[0.06, 0.26, 0.42]} />
        </mesh>
      );
    case 'vessel': return <Vessel design={design} />;
    case 'cabinHarness':
      return (
        <mesh material={m.harness} position={[0, num(d, 'y'), 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[num(d, 'r'), 0.025, 8, 80, Math.PI * 1.75]} />
        </mesh>
      );
    case 'seat': return <Seat />;
    case 'tankSmall': return <TankSmall d={d} />;
    case 'toilet':
      return (
        <group>
          <Soft size={[0.5, 0.75, 0.5]} m={m.white} />
          <mesh material={m.black} position={[0.3, 0.55, 0]} rotation={[0, 0, Math.PI / 2]}>
            <torusGeometry args={[0.12, 0.03, 8, 20]} />
          </mesh>
        </group>
      );
    case 'bag': return <Soft size={[0.4, 0.25, 0.5]} m={m.fabric} />;
    case 'bladder': return <Soft size={[0.25, 0.3, 0.4]} m={m.blue} />;
    case 'cmThruster':
      return (
        <group>
          <mesh material={m.aluDark} position={[0.04, 0, 0]}>
            <boxGeometry args={[0.08, 0.22, 0.22]} />
          </mesh>
          {[-0.06, 0, 0.06].map((z) => (
            <mesh key={z} material={m.nozzle} position={[0.11, 0, z]} rotation={[0, 0, -Math.PI / 2]}>
              <coneGeometry args={[0.025, 0.07, 10, 1, true]} />
            </mesh>
          ))}
        </group>
      );
    case 'backshell': return <Backshell d={d} design={design} />;
    case 'chute':
      return (
        <mesh material={m.orange} position={[0, num(d, 'h') / 2, 0]} castShadow>
          <cylinderGeometry args={[num(d, 'r'), num(d, 'r'), num(d, 'h'), 24]} />
        </mesh>
      );
    case 'drogue':
      return (
        <group>
          {[-0.12, 0.12].map((z) => (
            <mesh key={z} material={m.aluDark} position={[0, 0.18, z]}>
              <cylinderGeometry args={[0.1, 0.1, 0.36, 16]} />
            </mesh>
          ))}
        </group>
      );
    case 'cover':
      return (
        <mesh material={m.tps} position={[0, num(d, 'h') / 2, 0]} castShadow>
          <cylinderGeometry args={[num(d, 'r') * 0.72, num(d, 'r'), num(d, 'h'), 40]} />
        </mesh>
      );
    case 'heatShield': return <HeatShield d={d} />;
    case 'las': return <Las d={d} />;
    default: return null;
  }
}

/** One flight item in its own frame. `ghost` draws the "it goes here" outline. */
export function ItemMesh({ def, design, ghost = false }: { def: ItemDef; design: Design; ghost?: boolean }) {
  return (
    <MatCtx.Provider value={ghost ? ghostMats : hw}>
      <Body d={def} design={design} />
    </MatCtx.Provider>
  );
}

/** A tool-sized stand-in when the real part is too big to hold in front of you. */
export function heldScale(def: ItemDef): number {
  const x = def.dims as Record<string, number>;
  switch (def.kind) {
    case 'shearPanel': case 'radiator': case 'mli': case 'backshell': return 0.35;
    case 'longeron': return Math.min(1, 1.2 / Math.max(0.5, x.len));
    case 'feedLine': case 'pressLine': case 'harness': case 'cabinHarness': return 0.25;
    default: return 1;
  }
}
