import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { currentObjective, type Objective } from '../game/quests';
import { useGame } from '../game/store';
import type { NavNode } from './build/stands';
import { stationById } from './layout';
import { findPath3, workSpot } from './levels';
import { player } from './playerState';
import { work } from './work';

const MAX_CHEVRONS = 180;
const SPACING = 0.9;

/** Where an objective's target is, how high its marker floats, and where to stand. */
function targetOf(o: Objective): { marker: THREE.Vector3; stand: NavNode } | null {
  if (o.point) {
    const [x, y, z] = o.point;
    const spot = workSpot(x, y, z);
    return { marker: new THREE.Vector3(x, y + 0.45, z), stand: spot ?? { x, y: 0, z } };
  }
  if (!o.target) return null;
  const st = stationById(o.target);
  return st ? { marker: new THREE.Vector3(st.x, 2.5, st.z), stand: { x: st.x, z: st.z, y: 0 } } : null;
}

/**
 * Guided mode only: a floating arrow over the current target (visible through walls), a chevron path on
 * the floors, stairs and platforms, and glowing markers on the points of the active work order.
 */
export function Guide() {
  const mode = useGame((s) => s.mode);
  const [objective, setObjective] = useState<Objective | null>(null);
  const arrow = useRef<THREE.Group>(null);
  const chevrons = useRef<THREE.InstancedMesh>(null);
  const marks = useRef<THREE.InstancedMesh>(null);
  const path = useRef<NavNode[]>([]);
  const target = useRef<ReturnType<typeof targetOf>>(null);
  const lastPath = useRef(0);
  const lastObjective = useRef(0);
  const [label, setLabel] = useState('');
  const [tagVisible, setTagVisible] = useState(false);

  const chevronGeo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.22);
    s.lineTo(0.22, -0.05);
    s.lineTo(0.12, -0.05);
    s.lineTo(0, 0.1);
    s.lineTo(-0.12, -0.05);
    s.lineTo(-0.22, -0.05);
    s.closePath();
    const g = new THREE.ShapeGeometry(s);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const glow = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.6, 0.35), transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }), []);
  const arrowMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.8, 0.3), depthTest: false, transparent: true, toneMapped: false }), []);
  const ringGeo = useMemo(() => new THREE.TorusGeometry(0.045, 0.008, 6, 20), []);
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2.2, 2.6), depthTest: false, transparent: true, toneMapped: false }), []);

  useLayoutEffect(() => {
    if (chevrons.current) chevrons.current.count = 0;
    if (marks.current) marks.current.count = 0;
  }, []);

  useFrame(({ clock, camera }) => {
    const guided = mode === 'guided';
    const now = performance.now();
    if (guided && now - lastObjective.current > 300) {
      lastObjective.current = now;
      const o = currentObjective(useGame.getState());
      if (o?.id !== objective?.id || o?.title !== objective?.title) setObjective(o);
      target.current = o ? targetOf(o) : null;
    }
    const tp = guided ? target.current : null;
    const overlay = !!useGame.getState().overlay;
    const showArrow = !!tp && !overlay;
    if (showArrow !== tagVisible) setTagVisible(showArrow);
    if (arrow.current) {
      arrow.current.visible = showArrow;
      if (tp) {
        const near = tp.marker.y < 6 && Math.hypot(tp.marker.x - player.x, tp.marker.z - player.z) < 3;
        arrow.current.position.set(tp.marker.x, tp.marker.y + Math.sin(clock.elapsedTime * 3) * 0.06, tp.marker.z);
        arrow.current.scale.setScalar(near ? 0.35 : 1);
        arrow.current.rotation.y = clock.elapsedTime * 1.5;
      }
    }
    // the next points of the active order glow (the next one brightest)
    if (marks.current) {
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      let n = 0;
      for (const mk of work.markers.slice(0, 40)) {
        // experts only notice work points when they are close to them
        if (!guided && Math.hypot(mk.pos[0] - player.x, mk.pos[1] - player.y - 1.4, mk.pos[2] - player.z) > 3.2) continue;
        const s = guided ? (mk.next ? 1.4 + Math.sin(clock.elapsedTime * 6) * 0.25 : 0.8) : 0.6;
        q.copy(camera.quaternion);
        m.compose(new THREE.Vector3(...mk.pos), q, new THREE.Vector3(s, s, s));
        marks.current.setMatrixAt(n++, m);
      }
      marks.current.count = overlay ? 0 : n;
      marks.current.instanceMatrix.needsUpdate = true;
    }
    if (!tp || !chevrons.current) {
      if (chevrons.current) chevrons.current.count = 0;
      return;
    }
    const dist = Math.hypot(tp.stand.x - player.x, tp.stand.z - player.z, tp.stand.y - player.y);
    const text = `${Math.round(dist)} m`;
    if (text !== label) setLabel(text);
    if (now - lastPath.current > 400) {
      lastPath.current = now;
      path.current = findPath3({ x: player.x, z: player.z, y: player.y }, tp.stand);
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const scale = new THREE.Vector3(1, 1, 1);
    const pos = new THREE.Vector3();
    let n = 0;
    const offset = (clock.elapsedTime * 1.4) % SPACING;
    let carry = offset + 1.0;
    const pts = path.current;
    for (let i = 0; i < pts.length - 1 && n < MAX_CHEVRONS; i++) {
      const a = pts[i], b = pts[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z, b.y - a.y);
      const heading = Math.atan2(b.x - a.x, b.z - a.z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
      let s = carry;
      for (; s < segLen && n < MAX_CHEVRONS; s += SPACING) {
        const t = s / segLen;
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t;
        if (Math.hypot(tp.stand.x - x, tp.stand.z - z) < 0.8 && Math.abs(tp.stand.y - y) < 0.3) break;
        pos.set(x, y + 0.03, z);
        m.compose(pos, q, scale);
        chevrons.current.setMatrixAt(n++, m);
      }
      carry = s - segLen;
    }
    chevrons.current.count = n;
    chevrons.current.instanceMatrix.needsUpdate = true;
  });

  if (mode !== 'guided') return <instancedMesh ref={marks} args={[ringGeo, ringMat, 40]} frustumCulled={false} renderOrder={998} />;
  return (
    <>
      <instancedMesh ref={chevrons} args={[chevronGeo, glow, MAX_CHEVRONS]} frustumCulled={false} />
      <instancedMesh ref={marks} args={[ringGeo, ringMat, 40]} frustumCulled={false} renderOrder={998} />
      <group ref={arrow} renderOrder={999}>
        <mesh material={arrowMat} position={[0, 0.3, 0]} rotation={[Math.PI, 0, 0]} renderOrder={999}>
          <coneGeometry args={[0.32, 0.6, 4]} />
        </mesh>
        <mesh material={arrowMat} position={[0, 0.85, 0]} renderOrder={999}>
          <cylinderGeometry args={[0.1, 0.1, 0.55, 8]} />
        </mesh>
        {objective && tagVisible && (
          <Html center position={[0, 1.55, 0]} style={{ pointerEvents: 'none' }}>
            <div className="guide-tag">
              {objective.title}
              <span>{label}</span>
            </div>
          </Html>
        )}
      </group>
    </>
  );
}
