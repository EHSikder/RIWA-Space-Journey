import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { cmGeom } from '../../game/ait/geometry';
import { mountOf, toModule } from '../../game/ait/engine';
import { itemHeight } from '../../game/ait/plan';
import type { ItemDef, Vec3 } from '../../game/ait/types';
import { fillDraft } from '../../game/draft';
import { planOf, useGame, type CraneJob } from '../../game/store';
import { sfx } from '../../game/sfx';
import type { Design } from '../../sim/design/design';
import { PALLETS } from '../layout';
import { input } from '../playerState';
import { restLift } from './Assembly';
import { ItemMesh } from './ItemMesh';
import { cmOriginAt, itemFrame, live, PALLET_TOP } from './poses';

export const CRANE_Y = 21.2;
export const HOOK_HIGH = 20.3;
const RIG = 0.45;
const G = 9.81;

type Phase = 'idle' | 'toPick' | 'lowerPick' | 'attach' | 'raise' | 'toTarget' | 'lowerPlace' | 'release' | 'raiseEmpty' | 'manual';

/** Live crane state, shared with the HUD (pendant read-outs) and the interaction prompts. */
export const crane = {
  x: 20, z: 0, y: HOOK_HIGH,
  phase: 'idle' as Phase,
  manual: false,
  attached: false,
  /** Load swing (m) and its rate. */
  sx: 0, sz: 0, vx: 0, vz: 0,
  t: 0,
  /** Where the hook must be to pick up and to set down (null when no job). */
  pick: null as Vec3 | null,
  place: null as Vec3 | null,
  /** Horizontal error to the set-down point (m), for the pendant HUD. */
  err: 0,
  blocked: false,
  vxCmd: 0, vzCmd: 0, vyCmd: 0,
};

/** Hook positions for a job: above the load where it waits, and above where it goes. */
function jobPoints(job: CraneJob, design: Design): { pick: Vec3; place: Vec3; def: ItemDef | null; top: number; rotPlace: number } | null {
  const g = useGame.getState();
  const plan = planOf(g.draft);
  if (job.kind === 'op') {
    const c = cmGeom(design);
    const top = c.H + RIG;
    const from = job.op === 'lowerCm' ? cmOriginAt('raised', design) : cmOriginAt('stand', design);
    const to = job.op === 'raiseCm' ? cmOriginAt('raised', design) : job.op === 'lowerCm' ? cmOriginAt('stand', design) : cmOriginAt('stack', design);
    return { pick: [from[0], from[1] + top, from[2]], place: [to[0], to[1] + top, to[2]], def: null, top, rotPlace: 0 };
  }
  const def = plan.byId[job.item];
  if (!def) return null;
  const pal = PALLETS.find((p) => p.id === g.ait.pallets[job.item]);
  const top = itemHeight(def) + RIG;
  const fakeState = { ...g.ait, items: { ...g.ait.items, [job.item]: { ...g.ait.items[job.item], mount: job.mount } } };
  const frame = itemFrame(plan, fakeState, design, def, def.mounts.find((m) => m.id === job.mount) ?? mountOf(def, g.ait.items[job.item]));
  if (!frame) return null;
  const centre = toModule(frame.mount, [0, 0, 0]);
  const place: Vec3 = [frame.origin[0] + centre[0], frame.origin[1] + centre[1] + top, frame.origin[2] + centre[2]];
  const pick: Vec3 = pal ? [pal.x, PALLET_TOP + restLift(def) + top, pal.z] : place;
  return { pick, place, def, top, rotPlace: frame.mount.rotY };
}

export function CraneRig() {
  const yellow = useMemo(() => new THREE.MeshStandardMaterial({ color: '#e8b923', roughness: 0.45, metalness: 0.4 }), []);
  const steel = useMemo(() => new THREE.MeshStandardMaterial({ color: '#59606b', roughness: 0.4, metalness: 0.85 }), []);
  const cableMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a2d33', roughness: 0.5, metalness: 0.9 }), []);
  const bridge = useRef<THREE.Group>(null);
  const trolley = useRef<THREE.Group>(null);
  const hook = useRef<THREE.Group>(null);
  const cable = useRef<THREE.Mesh>(null);
  const load = useRef<THREE.Group>(null);
  const slings = useRef<THREE.Group>(null);
  const rot = useRef(0);
  const craneJob = useGame((s) => s.craneJob);
  const draft = useGame((s) => s.draft);
  const design = useMemo(() => fillDraft(draft), [draft]);
  const plan = planOf(draft);
  const pts = useMemo(() => (craneJob ? jobPoints(craneJob, design) : null), [craneJob, design]);
  const loadDef = craneJob?.kind === 'place' ? plan.byId[craneJob.item] : null;

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const s = crane;
    const g = useGame.getState();
    const job = g.craneJob;
    const prevX = s.x, prevZ = s.z;
    if (job && pts) {
      s.pick = pts.pick;
      s.place = pts.place;
      if (s.phase === 'idle' || s.phase === 'raiseEmpty') {
        s.phase = s.manual ? 'manual' : 'toPick';
        s.attached = false;
      }
      const H = 3.2, V = 2.0;
      const moveTo = (tx: number, tz: number) => {
        const dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz);
        if (d < 0.01) { s.x = tx; s.z = tz; return true; }
        const k = Math.min(1, (Math.min(H, d * 1.5 + 0.2) * dt) / d);
        s.x += dx * k;
        s.z += dz * k;
        return false;
      };
      const hoistTo = (ty: number, v = V) => {
        const d = ty - s.y;
        if (Math.abs(d) < 0.01) { s.y = ty; return true; }
        s.y += Math.sign(d) * Math.min(Math.abs(d), Math.min(v, Math.abs(d) * 2 + 0.1) * dt);
        return false;
      };
      const [px, py, pz] = pts.pick, [tx, ty, tz] = pts.place;
      switch (s.phase) {
        case 'toPick': if (hoistTo(HOOK_HIGH) && moveTo(px, pz)) s.phase = 'lowerPick'; break;
        case 'lowerPick': if (hoistTo(py)) { s.phase = 'attach'; s.t = 0; } break;
        case 'attach': s.t += dt; if (s.t > 0.9) { s.attached = true; s.phase = 'raise'; } break;
        case 'raise': if (hoistTo(Math.max(HOOK_HIGH - 0.5, Math.min(HOOK_HIGH, ty + 2.5)))) s.phase = 'toTarget'; break;
        case 'toTarget': if (moveTo(tx, tz)) s.phase = 'lowerPlace'; break;
        case 'lowerPlace': if (hoistTo(ty, 1.2)) { s.phase = 'release'; s.t = 0; } break;
        case 'release':
          s.t += dt;
          if (s.t > 0.9) { s.attached = false; s.phase = 'raiseEmpty'; live.cm = null; g.finishCrane(); }
          break;
        case 'manual': {
          const fast = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
          const hv = fast ? 1.8 : 0.6, vv = fast ? 1.0 : 0.25;
          s.vxCmd = (input.keys.has('ArrowRight') ? 1 : 0) - (input.keys.has('ArrowLeft') ? 1 : 0);
          s.vzCmd = (input.keys.has('ArrowDown') ? 1 : 0) - (input.keys.has('ArrowUp') ? 1 : 0);
          s.vyCmd = (input.keys.has('KeyR') ? 1 : 0) - (input.keys.has('KeyF') ? 1 : 0);
          s.x = THREE.MathUtils.clamp(s.x + s.vxCmd * hv * dt, 12.5, 53.5);
          s.z = THREE.MathUtils.clamp(s.z + s.vzCmd * hv * dt, -20.5, 20.5);
          let ny = s.y + s.vyCmd * vv * dt;
          const hx = s.x + s.sx, hz = s.z + s.sz;
          s.err = Math.hypot(hx - tx, hz - tz);
          s.blocked = false;
          if (s.attached) {
            // guide pins: the load only goes down onto its mount when it is right above it
            if (s.err < 0.05 && ny <= ty) {
              s.y = ty;
              s.phase = 'release';
              s.t = 0;
              sfx('seat');
              break;
            }
            if (s.err >= 0.05 && Math.hypot(hx - tx, hz - tz) < 1.2 && ny < ty + 0.08) { ny = ty + 0.08; s.blocked = true; }
          } else if (ny < py - 0.02 && Math.hypot(s.x - px, s.z - pz) < 1.5) ny = py - 0.02;
          s.y = THREE.MathUtils.clamp(ny, 0.6, HOOK_HIGH);
          break;
        }
        default: break;
      }
    } else {
      s.pick = s.place = null;
      if (s.phase !== 'idle') {
        const d = HOOK_HIGH - s.y;
        s.y += Math.sign(d) * Math.min(Math.abs(d), 2 * dt);
        if (Math.abs(d) < 0.02) s.phase = 'idle';
      }
      s.manual = false;
      s.attached = false;
    }
    // swing: a pendulum driven by the trolley's acceleration, lightly damped
    const len = Math.max(1, CRANE_Y + 0.6 - s.y);
    const ax = (s.x - prevX) / Math.max(dt, 1e-3), az = (s.z - prevZ) / Math.max(dt, 1e-3);
    const w2 = G / len;
    for (const k of ['x', 'z'] as const) {
      const vKey = k === 'x' ? 'vx' : 'vz', sKey = k === 'x' ? 'sx' : 'sz';
      // pivot acceleration × dt is the change in trolley velocity; the automatic drive ramps gently
      const dv = (k === 'x' ? ax : az) - (k === 'x' ? lastA.x : lastA.z);
      s[vKey] += (-w2 * s[sKey] - 0.6 * s[vKey]) * dt - dv * (s.manual ? 0.5 : 0.08);
      s[sKey] = THREE.MathUtils.clamp(s[sKey] + s[vKey] * dt, -0.8, 0.8);
    }
    lastA.x = ax;
    lastA.z = az;
    if (!s.attached) { s.sx *= 0.9; s.sz *= 0.9; }

    const hx = s.x + s.sx, hz = s.z + s.sz;
    bridge.current?.position.set(s.x, CRANE_Y, 0);
    trolley.current?.position.set(0, 0.95, s.z);
    hook.current?.position.set(hx, s.y, hz);
    if (cable.current) {
      const top = new THREE.Vector3(s.x, CRANE_Y + 0.6, s.z);
      const bot = new THREE.Vector3(hx, s.y + 0.25, hz);
      const dir = bot.clone().sub(top);
      cable.current.scale.set(1, dir.length(), 1);
      cable.current.position.copy(top.clone().add(bot).multiplyScalar(0.5));
      cable.current.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    }
    // the load turns from its pallet orientation to its mount orientation on the way
    if (pts && job) {
      const target = s.phase === 'toPick' || s.phase === 'lowerPick' || s.phase === 'attach' ? 0 : pts.rotPlace;
      rot.current += (target - rot.current) * Math.min(1, dt * 0.8);
      const loadY = s.attached ? s.y - pts.top : null;
      if (job.kind === 'op') {
        live.cm = loadY !== null ? [hx, loadY, hz] : null;
      } else if (load.current) {
        load.current.visible = true;
        if (loadY !== null) {
          load.current.position.set(hx, loadY, hz);
          load.current.rotation.y = rot.current;
        } else {
          const [qx, qy, qz] = pts.pick;
          load.current.position.set(qx, qy - pts.top, qz);
          load.current.rotation.y = 0;
        }
      }
      if (slings.current) {
        slings.current.visible = s.attached;
        slings.current.position.set(hx, s.y, hz);
      }
    } else {
      if (load.current) load.current.visible = false;
      if (slings.current) slings.current.visible = false;
      rot.current = 0;
    }
  });

  return (
    <group>
      {[-21.3, 21.3].map((z) => (
        <mesh key={z} material={steel} position={[33, CRANE_Y - 0.4, z]} castShadow>
          <boxGeometry args={[44, 0.6, 0.5]} />
        </mesh>
      ))}
      <group ref={bridge}>
        <mesh material={yellow} castShadow>
          <boxGeometry args={[1.1, 1.4, 43]} />
        </mesh>
        <mesh material={yellow} position={[1.6, 0, 0]} castShadow>
          <boxGeometry args={[0.5, 1.2, 43]} />
        </mesh>
        <group ref={trolley}>
          <mesh material={yellow} castShadow>
            <boxGeometry args={[2.6, 0.7, 2.4]} />
          </mesh>
          <mesh material={steel} position={[0.6, 0.55, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.35, 0.35, 1.6, 20]} />
          </mesh>
        </group>
      </group>
      <mesh ref={cable} material={cableMat}>
        <cylinderGeometry args={[0.025, 0.025, 1, 6]} />
      </mesh>
      <group ref={hook}>
        <mesh material={yellow} position={[0, 0.25, 0]} castShadow>
          <boxGeometry args={[0.5, 0.45, 0.3]} />
        </mesh>
        <mesh material={steel} position={[0, -0.05, 0]}>
          <torusGeometry args={[0.13, 0.04, 8, 20, Math.PI * 1.4]} />
        </mesh>
      </group>
      <group ref={slings} visible={false}>
        {[0, 1, 2, 3].map((i) => {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          const r = 0.35, drop = RIG - 0.05;
          const len = Math.hypot(r, drop);
          return (
            <mesh key={i} material={cableMat} position={[Math.cos(a) * r * 0.5, -drop / 2 - 0.05, Math.sin(a) * r * 0.5]} rotation={[Math.sin(a) * Math.atan2(r, drop), 0, -Math.cos(a) * Math.atan2(r, drop)]}>
              <cylinderGeometry args={[0.012, 0.012, len, 5]} />
            </mesh>
          );
        })}
      </group>
      {loadDef && (
        <group ref={load}>
          <ItemMesh def={loadDef} design={design} />
        </group>
      )}
    </group>
  );
}

const lastA = { x: 0, z: 0 };

/** The pendant can latch the hook onto the waiting load when it is right above it. */
export function canAttach(): boolean {
  if (!crane.manual || crane.attached || !crane.pick) return false;
  return Math.hypot(crane.x + crane.sx - crane.pick[0], crane.z + crane.sz - crane.pick[2]) < 0.25 && Math.abs(crane.y - crane.pick[1]) < 0.3;
}

export function attachRigging() {
  if (!canAttach()) return;
  crane.attached = true;
  sfx('pick');
}
