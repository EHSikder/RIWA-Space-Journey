import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { cmGeom } from '../game/ait/geometry';
import { fillDraft } from '../game/draft';
import { setAmbience, sfx } from '../game/sfx';
import { planOf, useGame } from '../game/store';
import { crane } from './build/CraneRig';
import { heldScale, ItemMesh } from './build/ItemMesh';
import { itemFrame, worldPoint } from './build/poses';
import { CM_STAND, SM_STAND } from './build/stands';
import { ToolModel } from './build/Tools3D';
import { updateInteraction } from './interaction';
import { DOORS, ROOMS, zoneAt } from './layout';
import { pushOutSolids, stepTo } from './levels';
import { Character, newBody, type Anim } from './Character';
import { attachInput, input, player, resolveCollisions, RUN_SPEED, updateDoors, view, wallClearFraction, WALK_SPEED } from './playerState';
import { updateWork, work } from './work';

const SENS = 0.0022;
const tmp = new THREE.Vector3();
let lastTick = 0;
let lastBlockedToast = 0;
let stride = 0;

/** True while the player stands inside the crew cabin (camera goes first-person). */
export function inCabin(): boolean {
  const g = useGame.getState();
  const c = cmGeom(fillDraft(g.draft));
  return Math.hypot(player.x - CM_STAND.x, player.z - CM_STAND.z) < c.Rb && player.y > 1 && player.y < CM_STAND.top + c.floorY + 0.2;
}

/** Player controller: walking on floors and platforms, doors, cameras, what the player holds. */
export function Player() {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const outfit = useGame((s) => s.outfit);
  const carried = useGame((s) => s.carried);
  const draft = useGame((s) => s.draft);
  const belt = useGame((s) => s.ait.belt);
  const active = useGame((s) => s.ait.active);
  const design = useMemo(() => fillDraft(draft), [draft]);
  const plan = planOf(draft);
  const held = useRef<THREE.Group>(null);
  const toolTpp = useRef<THREE.Group>(null);
  const toolFpp = useRef<THREE.Group>(null);
  const fpp = useRef(false);
  const body = useMemo(() => newBody(), []);
  const tool = belt[active] ?? null;

  useEffect(() => attachInput(gl.domElement), [gl]);

  useFrame((_, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const g = useGame.getState();
    const busy = g.overlay !== null;
    const fitting = !!work.fit;

    // look (frozen while fitting a part: the mouse moves the part instead)
    if (input.locked && !busy && !fitting) {
      player.yaw -= input.dx * SENS;
      player.pitch = THREE.MathUtils.clamp(player.pitch - input.dy * SENS, -1.35, 1.2);
      input.dx = input.dy = 0;
    } else if (!fitting) input.dx = input.dy = 0;
    if (input.wheel && !input.keys.has('KeyR')) {
      player.tppDistance = THREE.MathUtils.clamp(player.tppDistance + input.wheel * 0.4, 1.4, 7);
      input.wheel = 0;
    }

    // move (arrow keys drive the crane while you hold its pendant)
    let mx = 0;
    let mz = 0;
    if (!busy && !fitting) {
      const k = input.keys;
      const arrows = !crane.manual;
      if (k.has('KeyW') || (arrows && k.has('ArrowUp'))) mz -= 1;
      if (k.has('KeyS') || (arrows && k.has('ArrowDown'))) mz += 1;
      if (k.has('KeyA') || (arrows && k.has('ArrowLeft'))) mx -= 1;
      if (k.has('KeyD') || (arrows && k.has('ArrowRight'))) mx += 1;
    }
    const len = Math.hypot(mx, mz);
    const running = input.keys.has('ShiftLeft') || input.keys.has('ShiftRight');
    const heavy = g.carried ? Math.min(1, 25 / Math.max(1, plan.byId[g.carried]?.massKg ?? 1)) : 1;
    const targetSpeed = len > 0 ? (running && !g.carried ? RUN_SPEED : WALK_SPEED) * (g.carried ? 0.55 + 0.25 * heavy : 1) : 0;
    player.speed += (targetSpeed - player.speed) * Math.min(1, dt * 8);
    const before = { x: player.x, z: player.z };
    if (len > 0) {
      const sy = Math.sin(player.yaw);
      const cy = Math.cos(player.yaw);
      const wx = (mx * cy + mz * sy) / len;
      const wz = (-mx * sy + mz * cy) / len;
      const [sx, sz, syy] = stepTo(player.x, player.z, player.y, player.x + wx * player.speed * dt, player.z + wz * player.speed * dt);
      const [cx, cz] = resolveCollisions(sx, sz, undefined, syy);
      const [px, pz] = pushOutSolids(cx, cz, syy);
      player.x = px;
      player.z = pz;
      player.y = syy;
      const want = Math.atan2(-wx, -wz);
      let d = want - player.bodyYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      player.bodyYaw += d * Math.min(1, dt * 10);
    } else {
      const [cx, cz] = resolveCollisions(player.x, player.z, undefined, player.y);
      const [px, pz] = pushOutSolids(cx, cz, player.y);
      player.x = px;
      player.z = pz;
    }
    stride += Math.hypot(player.x - before.x, player.z - before.z);
    if (stride > (running ? 1.3 : 0.75)) {
      stride = 0;
      sfx('step');
    }
    const firstPerson = g.camera === 'fpp' || inCabin();
    if (firstPerson) player.bodyYaw = player.yaw;

    // doors, rooms, clean-room protocol
    const { blocked } = updateDoors(dt, g.outfit);
    if (blocked && performance.now() - lastBlockedToast > 6000) {
      lastBlockedToast = performance.now();
      g.toast(DOORS[blocked]?.requires === 'scape'
        ? 'Hazardous servicing bay: nobody goes in without a SCAPE suit. Dress out in the SCAPE room first.'
        : 'Air shower locked: put on clean-room garments in the gowning room first.');
    }
    const zone = zoneAt(player.x, player.z);
    if (zone !== g.zone) {
      if (zone === 'airshower') sfx('shower');
      g.setZone(zone);
      setAmbience(zone === 'highbay' ? 'highbay' : zone ? 'office' : 'off');
      if (zone === 'office' && g.outfit === 'cleanroom') {
        g.toggleOutfit();
        g.toast('You left the clean room and took off your garments.');
      }
    }
    // the wrist-strap cord only reaches so far
    if (g.ait.esd) {
      const st = g.ait.esd === 'sm' ? SM_STAND : CM_STAND;
      if (Math.hypot(player.x - st.x, player.z - st.z) > 8) {
        g.plugEsd(null);
        g.toast('Wrist strap unplugged: you walked away from the stand.');
      }
    }

    // camera
    const room = ROOMS.find((r) => r.id === zone);
    const ceiling = (room?.height ?? 24) - 0.25;
    const fwd = tmp.set(-Math.sin(player.yaw) * Math.cos(player.pitch), Math.sin(player.pitch), -Math.cos(player.yaw) * Math.cos(player.pitch));
    if (firstPerson) {
      camera.position.set(player.x - Math.sin(player.yaw) * 0.12, player.y + 1.62, player.z - Math.cos(player.yaw) * 0.12);
      camera.lookAt(camera.position.x + fwd.x, camera.position.y + fwd.y, camera.position.z + fwd.z);
    } else {
      const px = player.x, py = player.y + 1.55, pz = player.z;
      const rx = Math.cos(player.yaw) * 0.38;
      const rz = -Math.sin(player.yaw) * 0.38;
      const wantX = px - fwd.x * player.tppDistance + rx;
      const wantZ = pz - fwd.z * player.tppDistance + rz;
      const frac = wallClearFraction(px, pz, wantX, wantZ);
      const dist = Math.max(0.5, player.tppDistance * frac - 0.25);
      const s = dist / player.tppDistance;
      camera.position.set(px + (wantX - px) * s, THREE.MathUtils.clamp(py - fwd.y * dist, player.y + 0.35, ceiling), pz + (wantZ - pz) * s);
      camera.lookAt(px + fwd.x * 2, py + fwd.y * 2, pz + fwd.z * 2);
    }
    fpp.current = firstPerson;
    view.fpp = firstPerson;

    // the body: walk/jog matched to speed, reach or kneel while working, arms round a carried part
    let anim: Anim = 'idle';
    let rate = 1;
    if (work.action) {
      const a = work.aim?.pos;
      anim = a && a[1] < player.y + 0.7 ? 'kneel' : 'interact';
    } else if (player.speed > 4.6) {
      anim = 'sprint';
      rate = player.speed / 6.2;
    } else if (player.speed > 2.9) {
      anim = 'jog';
      rate = player.speed / 3.6;
    } else if (player.speed > 0.15) {
      anim = 'walk';
      rate = Math.max(0.5, Math.min(1.7, player.speed / 1.5));
    }
    Object.assign(body, { x: player.x, y: player.y, z: player.z, yaw: player.bodyYaw, anim, rate, carry: !!g.carried && !work.fit, visible: !firstPerson });

    // what you hold: the part in front of your chest (or on its pins while fitting)
    if (held.current) {
      if (work.fit && g.carried) {
        const d = plan.byId[g.carried];
        const f = itemFrame(plan, g.ait, design, d, work.fit.mount);
        if (f) {
          const off = worldPoint(f.origin, f.mount, [0.004, 0.015, work.fit.dx]);
          held.current.position.set(off[0], off[1], off[2]);
          held.current.rotation.set(0, f.mount.rotY + work.fit.rot, 0);
          held.current.scale.setScalar(1);
        }
      } else {
        // in first person the part is carried low so it does not fill the view
        const sc = g.carried ? (firstPerson ? Math.min(0.35, heldScale(plan.byId[g.carried])) : heldScale(plan.byId[g.carried])) : 1;
        const reach = firstPerson ? 0.65 : 0.5;
        held.current.position.set(player.x - Math.sin(player.bodyYaw) * reach, player.y + (firstPerson ? 0.75 : 0.9), player.z - Math.cos(player.bodyYaw) * reach);
        held.current.rotation.set(0, player.bodyYaw + Math.PI / 2, 0);
        held.current.scale.setScalar(sc);
      }
    }
    // the active tool: in your right hand (third person) or in view (first person)
    if (toolTpp.current) {
      toolTpp.current.visible = !firstPerson && !g.carried;
      toolTpp.current.position.set(player.x - Math.cos(player.bodyYaw) * 0.24 - Math.sin(player.bodyYaw) * 0.12, player.y + 0.82, player.z + Math.sin(player.bodyYaw) * 0.24 - Math.cos(player.bodyYaw) * 0.12);
      toolTpp.current.rotation.set(0, player.bodyYaw + Math.PI / 2, -0.3);
    }
    if (toolFpp.current) {
      toolFpp.current.visible = firstPerson && !g.carried;
      const pull = work.action ? Math.min(0.08, work.action.t * 0.08) : 0;
      toolFpp.current.position.copy(camera.position);
      toolFpp.current.quaternion.copy(camera.quaternion);
      toolFpp.current.translateX(0.22);
      toolFpp.current.translateY(-0.2 - pull);
      toolFpp.current.translateZ(-0.42 + pull);
      toolFpp.current.rotateY(Math.PI / 2 + 0.35);
      toolFpp.current.rotateZ(0.25);
    }

    updateWork(camera, dt, busy);
    updateInteraction();
    const now = performance.now();
    if (now - lastTick > 250) {
      lastTick = now;
      g.tick(Date.now());
    }
  });

  const carriedDef = carried ? plan.byId[carried] : null;
  return (
    <>
      <Character body={body} look={outfit === 'cleanroom' ? 'cleanroom' : outfit === 'scape' ? 'scape' : outfit === 'ocss' ? 'ocss' : 'office'} />
      {carriedDef && (
        <group ref={held}>
          <ItemMesh def={carriedDef} design={design} />
        </group>
      )}
      {tool && (
        <>
          <group ref={toolTpp}>
            <ToolModel id={tool} />
          </group>
          <group ref={toolFpp}>
            <ToolModel id={tool} />
            <mesh position={[-0.12, -0.02, 0]}>
              <sphereGeometry args={[0.045, 12, 10]} />
              <meshStandardMaterial color={outfit === 'cleanroom' ? '#7f8fc9' : outfit === 'scape' ? '#262626' : '#c89b7b'} roughness={0.6} />
            </mesh>
          </group>
        </>
      )}
    </>
  );
}
