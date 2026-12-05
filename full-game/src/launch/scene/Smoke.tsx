/**
 * Exhaust smoke, steam and fire as soft camera-facing particles (CPU-simulated, depth-sorted, instanced):
 *  - the pad: sound-suppression steam and exhaust billowing out of the flame trench;
 *  - solid-motor smoke trails (aluminium-oxide smoke hangs in the sky and drifts with the winds aloft);
 *  - a fireball and smoke if the vehicle breaks up.
 */
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { AscentSim } from '../../sim/ascent/flight';
import { windAt } from '../../sim/ascent/winds';
import { toScene } from '../frame';
import { smokeFragment, smokeVertex } from '../shaders';
import { env, uni } from './env';
import { nozzleExitScene } from './Rocket';

function puffTexture(): THREE.Texture {
  const N = 128;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const img = g.createImageData(N, N);
  const rnd = (x: number, y: number) => {
    const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const noise = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const a = rnd(xi, yi), b = rnd(xi + 1, yi), cc = rnd(xi, yi + 1), d = rnd(xi + 1, yi + 1);
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    return a + (b - a) * ux + (cc - a) * uy + (a - b - cc + d) * ux * uy;
  };
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = (i / N) * 2 - 1;
      const y = (j / N) * 2 - 1;
      const r = Math.hypot(x, y);
      const n = noise(i / 10, j / 10) * 0.5 + noise(i / 5, j / 5) * 0.3 + noise(i / 2.5, j / 2.5) * 0.2;
      const a = Math.max(0, 1 - r * (0.85 + 0.45 * n)) ** 1.6;
      const o = (j * N + i) * 4;
      // a sphere-ish normal so puffs shade toward the Sun
      const nz = Math.sqrt(Math.max(0, 1 - Math.min(1, r * r)));
      img.data[o] = (0.5 + 0.5 * x * (1 - nz * 0.3)) * 255;
      img.data[o + 1] = (0.5 - 0.5 * y * (1 - nz * 0.3)) * 255;
      img.data[o + 2] = n * 255;
      img.data[o + 3] = a * 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  return t;
}

class Particles {
  readonly max: number;
  n = 0;
  p: Float32Array;
  v: Float32Array;
  age: Float32Array;
  life: Float32Array;
  s0: Float32Array;
  s1: Float32Array;
  grow: Float32Array;
  col: Float32Array;
  op: Float32Array;
  spin: Float32Array;
  buoy: Float32Array;
  drag: Float32Array;
  geo: THREE.InstancedBufferGeometry;
  aPos: THREE.InstancedBufferAttribute;
  aCol: THREE.InstancedBufferAttribute;
  aSpin: THREE.InstancedBufferAttribute;
  private order: Uint32Array;
  private dist: Float32Array;

  constructor(max: number) {
    this.max = max;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.col = new Float32Array(max * 3);
    this.op = new Float32Array(max);
    this.spin = new Float32Array(max);
    this.buoy = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.order = new Uint32Array(max);
    this.dist = new Float32Array(max);
    const base = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.getAttribute('position'));
    this.geo.setAttribute('uv', base.getAttribute('uv'));
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aSpin = new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aPosSize', this.aPos);
    this.geo.setAttribute('aColor', this.aCol);
    this.geo.setAttribute('aSpin', this.aSpin);
    this.geo.instanceCount = 0;
  }

  /** Add a particle; when full, the oldest is recycled. */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, grow: number, c: number, cg: number, cb: number, op: number, buoy = 0, drag = 2) {
    let i = this.n;
    if (i >= this.max) {
      let oldest = 0;
      let best = -1;
      for (let k = 0; k < this.max; k += 7) if (this.age[k] / this.life[k] > best) { best = this.age[k] / this.life[k]; oldest = k; }
      i = oldest;
    } else this.n++;
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.age[i] = 0;
    this.life[i] = life;
    this.s0[i] = s0;
    this.s1[i] = s1;
    this.grow[i] = grow;
    this.col.set([c, cg, cb], i * 3);
    this.op[i] = op;
    this.spin[i] = Math.random() * Math.PI * 2;
    this.buoy[i] = buoy;
    this.drag[i] = drag;
  }

  update(dt: number, wind: (y: number) => [number, number], cam: THREE.Vector3) {
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      const age = this.age[i] + dt;
      if (age >= this.life[i]) continue;
      // compact
      if (w !== i) {
        this.p.copyWithin(w * 3, i * 3, i * 3 + 3);
        this.v.copyWithin(w * 3, i * 3, i * 3 + 3);
        this.col.copyWithin(w * 3, i * 3, i * 3 + 3);
        this.life[w] = this.life[i]; this.s0[w] = this.s0[i]; this.s1[w] = this.s1[i]; this.grow[w] = this.grow[i];
        this.op[w] = this.op[i]; this.spin[w] = this.spin[i]; this.buoy[w] = this.buoy[i]; this.drag[w] = this.drag[i];
      }
      this.age[w] = age;
      const k = Math.exp(-dt / this.drag[w]);
      const o = w * 3;
      const [we, wn] = wind(this.p[o + 1]);
      // velocity relaxes toward the wind
      this.v[o] = we + (this.v[o] - we) * k;
      this.v[o + 1] = this.buoy[w] + (this.v[o + 1] - this.buoy[w]) * k;
      this.v[o + 2] = -wn + (this.v[o + 2] + wn) * k;
      this.p[o] += this.v[o] * dt;
      this.p[o + 1] += this.v[o + 1] * dt;
      this.p[o + 2] += this.v[o + 2] * dt;
      this.spin[w] += dt * 0.05;
      w++;
    }
    this.n = w;
    // sort back to front
    for (let i = 0; i < this.n; i++) {
      this.order[i] = i;
      const dx = this.p[i * 3] - cam.x, dy = this.p[i * 3 + 1] - cam.y, dz = this.p[i * 3 + 2] - cam.z;
      this.dist[i] = dx * dx + dy * dy + dz * dz;
    }
    const ord = this.order.subarray(0, this.n);
    ord.sort((a, b) => this.dist[b] - this.dist[a]);
    const P = this.aPos.array as Float32Array;
    const C = this.aCol.array as Float32Array;
    const S = this.aSpin.array as Float32Array;
    for (let j = 0; j < this.n; j++) {
      const i = ord[j];
      const f = this.age[i] / this.life[i];
      const size = this.s0[i] + (this.s1[i] - this.s0[i]) * (1 - Math.exp(-this.age[i] / this.grow[i]));
      const fade = Math.min(1, this.age[i] / 0.6) * (1 - Math.max(0, (f - 0.55) / 0.45));
      P[j * 4] = this.p[i * 3]; P[j * 4 + 1] = this.p[i * 3 + 1]; P[j * 4 + 2] = this.p[i * 3 + 2]; P[j * 4 + 3] = size;
      C[j * 4] = this.col[i * 3]; C[j * 4 + 1] = this.col[i * 3 + 1]; C[j * 4 + 2] = this.col[i * 3 + 2]; C[j * 4 + 3] = this.op[i] * fade;
      S[j] = this.spin[i];
    }
    this.geo.instanceCount = this.n;
    this.aPos.needsUpdate = true;
    this.aCol.needsUpdate = true;
    this.aSpin.needsUpdate = true;
  }
}

const rand = (a: number) => (Math.random() * 2 - 1) * a;

export function Smoke({ sim }: { sim: AscentSim }) {
  const smoke = useMemo(() => new Particles(7000), []);
  const fire = useMemo(() => new Particles(600), []);
  const puff = useMemo(puffTexture, []);
  const material = useMemo(
    () => new THREE.ShaderMaterial({
      vertexShader: smokeVertex,
      fragmentShader: smokeFragment,
      uniforms: {
        uPuff: { value: puff }, uSunDir: uni.uSunDir, uSunColor: { value: new THREE.Vector3(1, 1, 1) }, uAmbient: { value: new THREE.Vector3(0.3, 0.33, 0.4) },
        uGlowPos: { value: new THREE.Vector3() }, uGlowColor: { value: new THREE.Vector3() }, uExposure: uni.uExposure,
      },
      transparent: true,
      depthWrite: false,
    }),
    [puff],
  );
  const fireMat = useMemo(() => {
    const m = material.clone();
    m.uniforms = { ...material.uniforms, uSunColor: { value: new THREE.Vector3(0, 0, 0) }, uAmbient: { value: new THREE.Vector3(1, 1, 1) }, uGlowColor: { value: new THREE.Vector3() } };
    m.blending = THREE.AdditiveBlending;
    return m;
  }, [material]);
  const last = useRef(new Map<number, THREE.Vector3>());
  const lastT = useRef(sim.t);
  const exploded = useRef(false);
  const tmp = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera }) => {
    const dt = Math.max(0, Math.min(0.5, sim.t - lastT.current));
    lastT.current = sim.t;
    const winds = sim.cfg.winds;
    const wind = (y: number): [number, number] => (y > 25_000 ? [0, 0] : windAt(winds, Math.max(0, y)));
    // lighting
    const sc = env.sunColor;
    material.uniforms.uSunColor.value.set(sc.r * 1.6, sc.g * 1.6, sc.b * 1.6);
    material.uniforms.uAmbient.value.set(env.ambient.r, env.ambient.g, env.ambient.b);
    material.uniforms.uGlowPos.value.copy(env.glowPos);
    const glow = Math.min(1, env.thrust / 40e6) * (1.2 + 3 * env.night);
    material.uniforms.uGlowColor.value.set(glow * 1.6, glow * 0.85, glow * 0.35);

    if (dt > 0) {
      // the pad: steam and exhaust out of the flame trench
      const t = sim.t;
      const onPad = sim.altitude < 600;
      if (onPad && env.thrust > 0) {
        const strength = Math.min(1, env.thrust / 30e6) * Math.max(0.15, 1 - sim.altitude / 600);
        const rate = 70 * strength;
        const count = Math.floor(rate * dt + Math.random());
        for (let i = 0; i < count; i++) {
          // north out of the trench
          smoke.emit(rand(8), -2 + Math.random() * 4, -150 + rand(10), rand(14), 6 + Math.random() * 16, -45 - Math.random() * 35, 70 + Math.random() * 40, 14, 70 + Math.random() * 40, 9, 0.93, 0.93, 0.92, 0.7, 2.5, 5);
          // deluge steam rolling off the deck all round
          const a = Math.random() * Math.PI * 2;
          const sp = 18 + Math.random() * 22;
          smoke.emit(Math.cos(a) * 24, 4 + Math.random() * 6, Math.sin(a) * 24, Math.cos(a) * sp, 4 + Math.random() * 8, Math.sin(a) * sp, 50 + Math.random() * 30, 10, 45, 7, 0.96, 0.96, 0.96, 0.45, 2, 4);
        }
      }
      if (t > -6.4 && t < 0 && Math.random() < dt * 25) {
        // hydrogen burn-off sparkles and steam at main engine start
        smoke.emit(rand(6), 6 + Math.random() * 4, rand(6), rand(4), 2, rand(4), 15, 4, 18, 4, 0.97, 0.97, 0.97, 0.35, 1.5, 3);
      }
      // trails
      const pr = env.pressure;
      for (let k = 0; k < sim.engines.length; k++) {
        const e = sim.engines[k];
        const solid = sim.stages[e.stage].def.kind === 'solid';
        if (e.level <= 0.01 || sim.altitude > (solid ? 48_000 : 3_000) || sim.altitude < 30) {
          last.current.delete(k);
          continue;
        }
        const exit = nozzleExitScene(sim, e, tmp);
        const prev = last.current.get(k);
        if (!prev) {
          last.current.set(k, exit.clone());
          continue;
        }
        const seg = exit.distanceTo(prev);
        const spacing = solid ? Math.min(45, Math.max(4, seg / dt * 0.028)) : Math.max(8, seg / dt * 0.05);
        const steps = Math.min(40, Math.floor(seg / spacing));
        if (steps > 0) {
          for (let i = 1; i <= steps; i++) {
            const f = i / steps;
            const x = prev.x + (exit.x - prev.x) * f;
            const y = prev.y + (exit.y - prev.y) * f;
            const z = prev.z + (exit.z - prev.z) * f;
            const thin = 1 + (1 - pr) * 3;
            if (solid) smoke.emit(x + rand(1.5), y + rand(1.5), z + rand(1.5), rand(4), rand(4), rand(4), 160, 7 * thin, 34 * thin, 14, 0.86, 0.86, 0.85, 0.62 * Math.max(0.25, pr + 0.2), 0, 3);
            else smoke.emit(x, y, z, rand(2), rand(2), rand(2), 20, 3, 10, 6, 0.98, 0.98, 0.98, 0.18, 0, 2);
          }
          prev.copy(exit);
        }
      }
      // a break-up: fireball and smoke
      if (!exploded.current && sim.lostAt !== null && /broke|breach/i.test(sim.lostReason)) {
        exploded.current = true;
        const pose = sim.pose();
        const p = new THREE.Vector3();
        toScene(pose.origin, p);
        for (let i = 0; i < 220; i++) {
          const d = new THREE.Vector3(rand(1), rand(1), rand(1)).normalize().multiplyScalar(30 + Math.random() * 90);
          fire.emit(p.x + rand(20), p.y + 40 + rand(40), p.z + rand(20), d.x, d.y, d.z, 3 + Math.random() * 3, 20, 70, 1.2, 3.5, 1.6, 0.4, 0.9, 0, 1.2);
          smoke.emit(p.x + rand(30), p.y + 40 + rand(40), p.z + rand(30), d.x * 0.5, d.y * 0.5, d.z * 0.5, 120, 20, 90, 8, 0.25, 0.23, 0.22, 0.8, 1, 3);
        }
      }
    }
    smoke.update(dt, wind, camera.position);
    fire.update(dt, wind, camera.position);
  });

  return (
    <>
      <mesh geometry={smoke.geo} material={material} frustumCulled={false} renderOrder={20} />
      <mesh geometry={fire.geo} material={fireMat} frustumCulled={false} renderOrder={21} />
    </>
  );
}
