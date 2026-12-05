import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, SMAA, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { AscentSim } from '../sim/ascent/flight';
import { vlen } from '../sim/ascent/frames';
import { startLaunchAudio, stopLaunchAudio, updateLaunchAudio } from './audio';
import { enu, sunDirScene } from './frame';
import { calloutFor, launch, SIM_START, useLaunch } from './launchState';
import { stepRollout, type RolloutInput } from './rollout';
import { CameraRig, directorShot } from './scene/Cameras';
import { Cockpit } from './scene/Cockpit';
import { airDensityRatio, env, sunColorAt, uni } from './scene/env';
import { Ground, Sky } from './scene/Ground';
import { Pad } from './scene/Pad';
import { Rocket } from './scene/Rocket';
import { LaunchGse, vehiclePose } from './scene/Rollout';
import { Astrovan, CrewAccessArm, PadWalk } from './scene/CrewDay';
import { keys } from './keys';
import { driveCount } from './countDriver';
import { useGame } from '../game/store';
import { Smoke } from './scene/Smoke';

/** Expert hand controller and throttle (rate command through the flight computer). */
function handController(sim: AscentSim) {
  if (!sim.manual.active) return;
  const ax = (a: string, b: string) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0);
  // W/S pitch, A/D yaw, Q/E roll
  sim.setManual(true, [ax('KeyE', 'KeyQ'), ax('KeyS', 'KeyW'), ax('KeyD', 'KeyA')], sim.manual.throttle);
}

/** Expert rollout: W/S drive, A/D steer, Q/E level, R raise the erector. */
function rolloutInput(): RolloutInput {
  const ax = (a: string, b: string) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0);
  return { throttle: ax('KeyW', 'KeyS'), steer: ax('KeyD', 'KeyA'), level: ax('KeyE', 'KeyQ'), erect: keys.has('KeyR') };
}

/** The rollout starts at 9 a.m. local (14:00 UTC) two days before launch: the scene clock for the Sun. */
const rolloutStartMs = (launchUtcMs: number) => Math.floor(launchUtcMs / 86_400_000) * 86_400_000 - 2 * 86_400_000 + 14 * 3_600_000;

/** Steps the simulation and writes the per-frame environment. Runs before everything else. */
function Driver() {
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const lastTel = useRef(0);
  const fog = useMemo(() => new THREE.FogExp2('#9fb4cc', 0.00002), []);
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const glow = useRef<THREE.PointLight>(null);
  const endAt = useRef<number | null>(null);
  const rolledAt = useRef<number | null>(null);

  useEffect(() => {
    scene.fog = fog;
    startLaunchAudio();
    return () => {
      scene.fog = null;
      stopLaunchAudio();
    };
  }, [scene, fog]);

  useFrame((_, delta) => {
    const st = useLaunch.getState();
    const sim = launch.sim;
    const dt = Math.min(0.1, delta);
    if (!sim || !st.setup) return;
    // launch day: the career countdown runs on while you ride, walk and work the checklist
    const crewDay = st.stage === 'ride' || st.stage === 'pad' || st.stage === 'cabin';
    if (crewDay && !st.paused) {
      driveCount(dt * 1000, 'scene');
      const c = useGame.getState().count;
      if (c?.phase === 'handoff' && st.stage === 'cabin') {
        // the launch sequencer has it: the Sun and the flight start at the actual T-0
        useLaunch.setState({ setup: { ...st.setup, utcMs: c.utc - c.t * 1000 } });
        useLaunch.getState().startCount();
        useLaunch.setState({ camera: 'cockpit' });
      }
    }
    // clocks
    if (st.stage === 'rollout' && launch.roll && !st.paused) {
      // sub-stepped so time warp does not skip the steering and leveling dynamics
      const guided = st.setup.mode !== 'expert';
      const inp = rolloutInput();
      let r = launch.roll;
      let left = dt * st.warp;
      while (left > 1e-6 && r.phase !== 'done') {
        const h = Math.min(left, 2);
        r = stepRollout(r, h, guided, inp);
        left -= h;
      }
      launch.roll = r;
      if (r.phase === 'done' && rolledAt.current === null) rolledAt.current = performance.now() + 2500;
    } else if (st.stage === 'count' && !st.paused) {
      const count = st.count + dt * st.warp;
      if (count >= SIM_START) useLaunch.setState({ stage: 'flight', count: SIM_START, warp: 1 });
      else useLaunch.setState({ count });
    } else if (st.stage === 'flight' && !st.paused) {
      const powered = sim.phase === 'holddown' || sim.phase === 'ascent' || sim.phase === 'prm' || !!sim.abort;
      const warp = powered ? Math.min(st.warp, 4) : st.warp;
      handController(sim);
      sim.advance(dt * warp);
    }
    env.t = st.stage === 'count' ? st.count : sim.t;
    uni.uTime.value += dt;

    // vehicle state for effects
    vehiclePose(sim, env.rocketPos, env.rocketQuat);
    env.rocketAxis.set(0, 1, 0).applyQuaternion(env.rocketQuat);
    env.thrust = sim.engines.reduce((a, e) => a + e.thrust, 0);
    env.solidThrust = sim.engines.reduce((a, e) => a + (sim.stages[e.stage].def.kind === 'solid' ? e.thrust : 0), 0);
    const tl = sim.telemetry();
    env.pressure = Math.min(1, Math.exp(-Math.max(0, tl.altitude) / 7_200));
    env.q = tl.q;
    env.mach = tl.mach;
    // the light of the exhaust comes from the dense plume below the nozzles; in near-vacuum plumes are dim
    env.glowPos.copy(env.rocketPos).addScaledVector(env.rocketAxis, env.solidThrust > 0 ? -40 : -25);

    // the Sun and the sky
    uni.uCenter.value.copy(enu.center);
    uni.uRadius.value = vlen(enu.origin) - 14;
    const cc = useGame.getState().count;
    const sunMs = st.stage === 'rollout' && launch.roll ? rolloutStartMs(st.setup.utcMs) + launch.roll.t * 1000 : crewDay && cc ? cc.utc : st.setup.utcMs + env.t * 1000;
    sunDirScene(sunMs, uni.uSunDir.value);
    const camAlt = Math.max(0, env.cameraAlt);
    const el = Math.asin(THREE.MathUtils.clamp(uni.uSunDir.value.y, -1, 1));
    sunColorAt(camAlt, el, env.sunColor);
    const day = THREE.MathUtils.smoothstep(el, -0.12, 0.08);
    env.night = 1 - day;
    const space = THREE.MathUtils.smoothstep(camAlt, 30_000, 90_000);
    uni.uStars.value = Math.max(1 - THREE.MathUtils.smoothstep(el, -0.2, -0.05), space);
    env.ambient.setRGB(0.16, 0.2, 0.28).multiplyScalar(0.25 + 0.75 * day).multiplyScalar(1 - 0.85 * space).addScalar(0.015);
    // exposure: open up at night (the plume then dominates), close down for the bright limb from space
    const target = (1 + 2.2 * env.night * (1 - space)) * (1 - 0.15 * space);
    uni.uExposure.value += (target - uni.uExposure.value) * Math.min(1, dt * 1.5);
    const ex = uni.uExposure.value;
    if (sun.current) {
      sun.current.position.copy(env.rocketPos).addScaledVector(uni.uSunDir.value, 2000);
      sun.current.target.position.copy(env.rocketPos);
      sun.current.target.updateMatrixWorld();
      sun.current.color.copy(env.sunColor);
      sun.current.intensity = 3.2 * ex;
      sun.current.castShadow = sim.altitude < 2_000;
    }
    if (hemi.current) {
      hemi.current.color.copy(env.ambient).multiplyScalar(2.2);
      hemi.current.groundColor.setRGB(0.12, 0.11, 0.09).multiplyScalar(day + 0.05);
      hemi.current.intensity = ex;
    }
    if (glow.current) {
      glow.current.position.copy(env.glowPos);
      const lit = Math.min(1.5, env.thrust / 30e6) * Math.sqrt(env.pressure);
      // roughly sunlight-bright 200 m from the pad in daylight; it owns the night
      glow.current.intensity = lit * 6e4 * ex * (1 + (env.solidThrust > 0 ? 1.5 : 0));
    }
    // haze for meshes (ground and sky have their own scattering)
    const dens = airDensityRatio(camAlt);
    fog.density = (1 / 26_000) * dens * (0.6 + 0.4 * day);
    fog.color.setRGB(0.55, 0.66, 0.8).multiply(new THREE.Color(env.sunColor.r, env.sunColor.g, env.sunColor.b)).multiplyScalar((0.15 + 0.85 * day) * ex);

    // sound
    const dist = camera.position.distanceTo(env.rocketPos);
    const mode = st.camera === 'auto' ? directorShot(sim) : st.camera;
    updateLaunchAudio(sim.t, env.thrust, env.solidThrust, env.q, dist, mode === 'cockpit' || mode === 'onboard', st.paused);

    // HUD at 10 Hz
    const now = performance.now();
    if (st.stage === 'rollout') {
      if (now - lastTel.current > 100) {
        lastTel.current = now;
        useLaunch.setState({ roll: launch.roll });
      }
      // a short dwell on the pad, then the launch-day briefing
      if (rolledAt.current !== null && now > rolledAt.current) {
        rolledAt.current = null;
        if (launch.roll?.phase === 'done') useLaunch.getState().finishRollout();
      }
      return;
    }
    if (now - lastTel.current > 100) {
      lastTel.current = now;
      const fresh = sim.events.slice(launch.seen);
      launch.seen = sim.events.length;
      const calls = fresh.map(calloutFor).filter((c): c is NonNullable<typeof c> => !!c);
      useLaunch.setState((s) => ({ tel: tl, events: [...sim.events], callouts: calls.length ? [...s.callouts, ...calls].slice(-8) : s.callouts }));
      // the flight is over: orbit, the capsule down (or in a safe orbit), or the vehicle lost
      const over = sim.phase === 'orbit' || (sim.abort && (sim.abort.outcome || sim.abort.phase === 'orbit')) || (sim.phase === 'lost' && !sim.abort);
      if (over && endAt.current === null) endAt.current = now + (sim.phase === 'orbit' ? 6_000 : 4_000);
      if (endAt.current !== null && now > endAt.current && st.stage === 'flight') useLaunch.getState().finish();
    }
  });

  return (
    <>
      <directionalLight ref={sun} castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-160} shadow-camera-right={160} shadow-camera-top={160} shadow-camera-bottom={-160} shadow-camera-near={10} shadow-camera-far={4_000} shadow-bias={-0.0004} />
      <hemisphereLight ref={hemi} />
      <pointLight ref={glow} color="#ffb070" decay={2} distance={0} />
    </>
  );
}

/** Development aid: drive the launch from the console. */
function DevHandle() {
  const state = useThree();
  if (import.meta.env.DEV) Object.assign(window as unknown as Record<string, unknown>, { __r3f: state, __launch: launch, __useLaunch: useLaunch });
  return null;
}

function Keys() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      keys.add(e.code);
      const sim = launch.sim;
      const st = useLaunch.getState();
      if (!sim) return;
      if (e.code === 'KeyM' && st.setup?.mode === 'expert' && sim.phase === 'ascent') sim.setManual(!sim.manual.active, [0, 0, 0], sim.manual.throttle);
      if (e.code === 'KeyZ' && sim.manual.active) sim.setManual(true, sim.manual.rate, Math.min(1, (sim.manual.throttle ?? 1) + 0.05));
      if (e.code === 'KeyX' && sim.manual.active) sim.setManual(true, sim.manual.rate, Math.max(0, (sim.manual.throttle ?? 1) - 0.05));
    };
    const up = (e: KeyboardEvent) => keys.delete(e.code);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);
  return null;
}

export function LaunchCanvas() {
  const setup = useLaunch((s) => s.setup);
  const version = useLaunch((s) => s.simVersion);
  const stage = useLaunch((s) => s.stage);
  const sim = launch.sim;
  return (
    <Canvas
      shadows
      flat
      dpr={[1, 1.75]}
      gl={{ logarithmicDepthBuffer: true, antialias: false, powerPreference: 'high-performance' }}
      camera={{ fov: 50, near: 0.05, far: 2e8, position: [-260, 3, 330] }}
    >
      <Keys />
      <DevHandle />
      {sim && setup && <Driver key={`d${version}`} />}
      <Sky />
      <Suspense fallback={null}>
        <Ground />
        {sim && <Pad key={`p${version}`} stack={sim.stack} showMl={stage !== 'rollout'} />}
      </Suspense>
      {sim && (
        <group key={`g${version}`}>
          <Rocket sim={sim} />
          <LaunchGse sim={sim} />
          <Smoke sim={sim} />
          <Cockpit sim={sim} />
          <CameraRig sim={sim} />
          <CrewAccessArm sim={sim} />
          {setup?.countdown && <Astrovan sim={sim} />}
          {setup?.countdown && <PadWalk sim={sim} />}
        </group>
      )}
      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur intensity={0.85} luminanceThreshold={1.05} luminanceSmoothing={0.25} />
        <ToneMapping mode={ToneMappingMode.AGX} />
        <SMAA />
      </EffectComposer>
    </Canvas>
  );
}
