/**
 * Putting the spacecraft on its rocket: the VAB's 325-ton bridge crane lifts it about 90 m from the
 * transfer aisle onto SLS; the VIF crane lifts it onto Vulcan; in the Falcon Heavy hangar it rolls on its
 * integration cart, lying on its side, onto the payload adapter. Guided runs the sequence; in Expert you
 * drive it (arrows: bridge and trolley, or the cart and its cradle; R/F: hoist, or the cradle height) and
 * the guide pins only let it seat when it is right over them.
 */
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { cmGeom, smGeom } from '../../game/ait/geometry';
import type { Vec3 } from '../../game/ait/types';
import { fillDraft } from '../../game/draft';
import { LV_SITE, type StackLoc } from '../../game/site/sitePlan';
import { useGame } from '../../game/store';
import { input } from '../playerState';
import { stackLocOrigin, VAB, VIF } from '../siteLayout';
import { live } from './poses';

type Lv = 'vab' | 'vif' | 'hif';

/** Live read-outs for the pendant HUD. */
export const siteCrane = { active: false, manual: false, kind: 'crane' as 'crane' | 'cart', err: 0, above: 0, blocked: false };

const RAIL_Y: Record<'vab' | 'vif', number> = { vab: 150, vif: 86 };
/** Automatic sequence duration (real seconds). */
const AUTO_S: Record<Lv, number> = { vab: 36, vif: 26, hif: 16 };
/** Guide-pin capture: horizontal error to seat (m), and how close above the pins a misaligned load stops. */
const PIN = 0.05;
const CART_TOL = 0.02;

/** The way the load goes: straight up out of the aisle, across from the side away from the tower, down. */
function liftPath(lv: Lv): Vec3[] {
  const a = stackLocOrigin(lv);
  const b = stackLocOrigin(`${lv}Lv` as StackLoc);
  if (lv === 'hif') return [a, b];
  const h = b[1] + 4;
  const side = lv === 'vab' ? 20 : 10;
  return [a, [a[0], h, a[2]], [b[0], h, b[2] + side], [b[0], h, b[2]], b];
}

function along(path: Vec3[], f: number): Vec3 {
  const seg = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1], p[2] - path[i][2]));
  const total = seg.reduce((a, b) => a + b, 0);
  let d = f * total;
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i] || i === seg.length - 1) {
      const u = seg[i] ? Math.min(1, d / seg[i]) : 1;
      const p = path[i], q = path[i + 1];
      return [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u];
    }
    d -= seg[i];
  }
  return path[path.length - 1];
}

const ease = (f: number) => f * f * (3 - 2 * f);

export function SiteCrane() {
  const draft = useGame((s) => s.draft);
  const design = useMemo(() => fillDraft(draft), [draft]);
  const lv = LV_SITE[design.launchVehicle] as Lv;
  const g = smGeom(design);
  const c = cmGeom(design);
  /** Hook height above the service-module origin when slung (spacecraft, lifting fixture, slings). */
  const hookUp = g.L + g.adapterH + c.H + 3;
  const pos = useRef<Vec3 | null>(null);
  const trim = useRef<[number, number]>([0, 0]);
  const bridge = useRef<THREE.Group>(null);
  const trolley = useRef<THREE.Group>(null);
  const hook = useRef<THREE.Group>(null);
  const cable = useRef<THREE.Mesh>(null);
  const slings = useRef<THREE.Group>(null);
  const cart = useRef<THREE.Group>(null);
  const mats = useMemo(() => ({
    yellow: new THREE.MeshStandardMaterial({ color: '#e8b923', roughness: 0.45, metalness: 0.4 }),
    steel: new THREE.MeshStandardMaterial({ color: '#59606b', roughness: 0.4, metalness: 0.85 }),
    cable: new THREE.MeshStandardMaterial({ color: '#2a2d33', roughness: 0.5, metalness: 0.9 }),
    paint: new THREE.MeshStandardMaterial({ color: '#d9dde2', roughness: 0.55, metalness: 0.2 }),
  }), []);
  const path = useMemo(() => liftPath(lv), [lv]);

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const s = useGame.getState();
    const job = s.site.lvJob;
    const target = path[path.length - 1];
    siteCrane.active = !!job;
    siteCrane.manual = !!job?.manual;
    siteCrane.kind = lv === 'hif' ? 'cart' : 'crane';
    if (job) {
      if (!pos.current) {
        pos.current = [...path[0]] as Vec3;
        // a cart never lines up perfectly by itself: the expert trims the cradle onto the pins
        trim.current = job.manual && lv === 'hif' ? [0.06, -0.04] : [0, 0];
      }
      const p = pos.current;
      if (!job.manual) {
        const f = Math.min(1, (Date.now() - job.t0) / (AUTO_S[lv] * 1000));
        const q = along(path, ease(f));
        p[0] = q[0]; p[1] = q[1]; p[2] = q[2];
        if (f >= 1) {
          pos.current = null;
          s.finishLvJob();
          return;
        }
      } else if (lv === 'hif') {
        const k = (a: string, b: string) => (input.keys.has(a) ? 1 : 0) - (input.keys.has(b) ? 1 : 0);
        const fast = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
        const [dz, dy] = trim.current;
        trim.current = [dz + k('ArrowRight', 'ArrowLeft') * 0.05 * dt, dy + k('KeyR', 'KeyF') * 0.05 * dt];
        const aligned = Math.abs(trim.current[0]) < CART_TOL && Math.abs(trim.current[1]) < CART_TOL;
        let x = p[0] - k('ArrowUp', 'ArrowDown') * (fast ? 1.5 : 0.25) * dt;
        siteCrane.blocked = false;
        if (!aligned && x < target[0] + 0.15) { x = target[0] + 0.15; siteCrane.blocked = true; }
        x = Math.max(target[0], Math.min(path[0][0] + 2, x));
        p[0] = x;
        p[1] = target[1] + trim.current[1];
        p[2] = target[2] + trim.current[0];
        siteCrane.err = Math.hypot(trim.current[0], trim.current[1]);
        siteCrane.above = x - target[0];
        if (aligned && x - target[0] < 0.01) {
          pos.current = null;
          s.finishLvJob();
          return;
        }
      } else {
        const k = (a: string, b: string) => (input.keys.has(a) ? 1 : 0) - (input.keys.has(b) ? 1 : 0);
        const fast = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
        const err = Math.hypot(p[0] - target[0], p[2] - target[2]);
        const near = err < 4 && p[1] - target[1] < 6;
        const hv = fast ? 6 : near ? 0.3 : 1.5;
        const vv = fast ? 8 : near ? 0.25 : 2;
        p[0] += k('ArrowRight', 'ArrowLeft') * hv * dt;
        p[2] += k('ArrowDown', 'ArrowUp') * hv * dt;
        let y = p[1] + k('KeyR', 'KeyF') * vv * dt;
        const e = Math.hypot(p[0] - target[0], p[2] - target[2]);
        siteCrane.err = e;
        siteCrane.blocked = false;
        // the guide pins: a misaligned load stops just above the adapter
        if (e >= PIN && e < 3.5 && y < target[1] + 0.1) { y = target[1] + 0.1; siteCrane.blocked = true; }
        p[1] = Math.max(target[1], Math.min(RAIL_Y[lv] - hookUp - 1, y));
        siteCrane.above = p[1] - target[1];
        if (e < PIN && p[1] <= target[1] + 0.001) {
          pos.current = null;
          s.finishLvJob();
          return;
        }
      }
      live.siteLift = true;
      live.sm = [p[0], p[1], p[2]];
    } else {
      pos.current = null;
      siteCrane.blocked = false;
    }

    // the hardware
    const atLv = s.campaign.stackAt === `${lv}Lv`;
    const load = pos.current ?? (atLv ? target : path[0]);
    if (lv === 'hif') {
      if (cart.current) {
        // the cart stays under the spacecraft until it is on the adapter, then backs away
        cart.current.visible = !!pos.current || s.campaign.stackAt === 'hif';
        cart.current.position.set(load[0], 0, load[2]);
      }
      return;
    }
    const hx = load[0], hz = load[2];
    // parked high over the load when there is no job
    const hy = pos.current ? load[1] + hookUp : Math.min(RAIL_Y[lv] - 6, load[1] + hookUp + 12);
    bridge.current?.position.set(hx, RAIL_Y[lv], 0);
    trolley.current?.position.set(0, -1.2, hz);
    hook.current?.position.set(hx, hy, hz);
    if (cable.current) {
      const top = RAIL_Y[lv] - 2;
      cable.current.position.set(hx, (top + hy) / 2, hz);
      cable.current.scale.set(1, Math.max(0.1, top - hy), 1);
    }
    if (slings.current) {
      slings.current.visible = !!pos.current;
      slings.current.position.set(hx, load[1] + g.L + g.adapterH + c.H, hz);
    }
  });

  if (lv === 'hif') {
    // integration cart: a cradle under the horizontal service module on wheels that ride the rails
    const top = stackLocOrigin('hif')[1] - g.R - 0.15;
    return (
      <group ref={cart}>
        <mesh material={mats.paint} position={[g.L / 2, top / 2 + 0.25, 0]} castShadow>
          <boxGeometry args={[g.L * 0.8, top - 0.5, 2.2]} />
        </mesh>
        <mesh material={mats.yellow} position={[g.L / 2, top - 0.1, 0]}>
          <boxGeometry args={[g.L * 0.85, 0.2, g.R * 1.4]} />
        </mesh>
        {[0.15, 0.85].flatMap((f) => [-1.5, 1.5].map((z) => (
          <mesh key={`${f}${z}`} material={mats.steel} position={[g.L * f, 0.3, z]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.3, 0.3, 0.2, 14]} />
          </mesh>
        )))}
      </group>
    );
  }
  const span = lv === 'vab' ? 2 * (VAB.bay.z1 + 0.5) : 2 * (VIF.z1 + 0.5);
  return (
    <>
      <group ref={bridge}>
        {[-1.2, 1.2].map((dx) => (
          <mesh key={dx} material={mats.yellow} position={[dx, 0, 0]} castShadow>
            <boxGeometry args={[0.9, 2.2, span]} />
          </mesh>
        ))}
        <group ref={trolley}>
          <mesh material={mats.yellow}>
            <boxGeometry args={[4, 1.6, 3.2]} />
          </mesh>
        </group>
      </group>
      <mesh ref={cable} material={mats.cable}>
        <cylinderGeometry args={[0.06, 0.06, 1, 6]} />
      </mesh>
      <group ref={hook}>
        <mesh material={mats.yellow}>
          <boxGeometry args={[1.4, 1.8, 0.7]} />
        </mesh>
      </group>
      {/* lifting fixture and slings down to the spacecraft's hoist points */}
      <group ref={slings}>
        <mesh material={mats.steel} position={[0, 1.2, 0]}>
          <torusGeometry args={[g.R * 0.7, 0.08, 8, 32]} />
        </mesh>
        {[0, 1, 2, 3].map((k) => {
          const a = (k * Math.PI) / 2 + Math.PI / 4;
          const r = g.R * 0.7;
          const v = new THREE.Vector3(-Math.cos(a) * r, hookUp - (g.L + g.adapterH + c.H) - 1.2, -Math.sin(a) * r);
          const len = v.length();
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize());
          return (
            <mesh key={k} material={mats.cable} position={[Math.cos(a) * r + v.x / 2, 1.2 + v.y / 2, Math.sin(a) * r + v.z / 2]} quaternion={q}>
              <cylinderGeometry args={[0.025, 0.025, len, 4]} />
            </mesh>
          );
        })}
      </group>
    </>
  );
}
