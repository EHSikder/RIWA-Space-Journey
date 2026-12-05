import { useFrame } from '@react-three/fiber';
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { currentTask, freeMounts, isPlaced, mountOf, toModule, type Ait } from '../../game/ait/engine';
import type { ItemDef, ModuleId, Mount, Plan, Vec3 } from '../../game/ait/types';
import { fillDraft } from '../../game/draft';
import { planOf, useGame } from '../../game/store';
import type { Design } from '../../sim/design/design';
import { PALLETS } from '../layout';
import { Hatch, hw, ItemMesh } from './ItemMesh';
import { cmOriginAt, live, PALLET_TOP, siteOrigin, smOrigin, STACK_HORIZONTAL, stackHorizontal, stackPose } from './poses';

const IDENTITY = new THREE.Quaternion();
const tmp = new THREE.Vector3();

/** Height to lift an item so it rests on a pallet (things that hang below their mount point). */
export function restLift(d: ItemDef): number {
  const x = d.dims as Record<string, number>;
  if (d.kind === 'engine') return x.len;
  if (d.kind === 'heatShield') return x.t + 0.05;
  return 0;
}

const Placed = memo(function Placed({ def, mount, design }: { def: ItemDef; mount: Mount; design: Design }) {
  return (
    <group position={mount.pos} rotation-y={mount.rotY}>
      <ItemMesh def={def} design={design} />
    </group>
  );
});

// ------------------------------------------------------------------ fasteners (instanced)
const boltGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.01, 6);
const washerGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.003, 16);
const stripeGeo = new THREE.BoxGeometry(0.004, 0.013, 0.026);
const connGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.04, 14);
const plugGeo = new THREE.CylinderGeometry(0.028, 0.026, 0.06, 14);
const bandGeo = new THREE.CylinderGeometry(0.0285, 0.0285, 0.012, 14, 1, true);
const nutGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.022, 6);
const stripeMat = new THREE.MeshStandardMaterial({ color: '#ff7a1a', roughness: 0.5 });
const plugMat = new THREE.MeshStandardMaterial({ color: '#6c7686', metalness: 0.7, roughness: 0.35 });
const redMat = new THREE.MeshStandardMaterial({ color: '#e3261b', roughness: 0.4, emissive: '#5a0500' });

interface Inst {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

function Instances({ list, geo, mat, offset = 0 }: { list: Inst[]; geo: THREE.BufferGeometry; mat: THREE.Material; offset?: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const up = new THREE.Vector3();
    list.forEach((it, i) => {
      up.set(0, 1, 0).applyQuaternion(it.quat).multiplyScalar(offset);
      m.compose(it.pos.clone().add(up), it.quat, new THREE.Vector3(1, 1, 1));
      mesh.setMatrixAt(i, m);
    });
    mesh.count = list.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [list, offset]);
  if (!list.length) return null;
  return <instancedMesh key={list.length} ref={ref} args={[geo, mat, list.length]} frustumCulled={false} />;
}

/** Bolt heads, torque stripes, connectors (with their plugs and red bands) and B-nuts of placed items in a module. */
function Fasteners({ module, plan, ait }: { module: ModuleId; plan: Plan; ait: Ait }) {
  const sets = useMemo(() => {
    const bolts: Inst[] = [], stripes: Inst[] = [], conns: Inst[] = [], plugs: Inst[] = [], bands: Inst[] = [], nuts: Inst[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (const d of plan.items) {
      if (d.module !== module || d.carry === 'none' || d.kind === 'relaySat') continue;
      const s = ait.items[d.id];
      if (!isPlaced(d, s)) continue;
      const mount = mountOf(d, s);
      if (!mount) continue;
      const c = Math.cos(mount.rotY), sn = Math.sin(mount.rotY);
      d.steps.forEach((step, si) => {
        if (!step.points) return;
        const kind = step.kind;
        if (!['torque', 'mate', 'rf', 'fitting', 'stripe'].includes(kind)) return;
        for (const p of step.points) {
          const pos = new THREE.Vector3(...toModule(mount, p.p));
          const n = new THREE.Vector3(p.n[0] * c + p.n[2] * sn, p.n[1], -p.n[0] * sn + p.n[2] * c).normalize();
          const quat = new THREE.Quaternion().setFromUnitVectors(up, n);
          const v = s!.vals[`${si}:${p.id}`];
          if (kind === 'torque') bolts.push({ pos, quat });
          else if (kind === 'stripe') { if (v) stripes.push({ pos, quat }); }
          else if (kind === 'fitting') nuts.push({ pos, quat });
          else {
            conns.push({ pos, quat });
            if (v) {
              plugs.push({ pos, quat });
              if (v.v < 0.999) bands.push({ pos, quat });
            }
          }
        }
      });
    }
    return { bolts, stripes, conns, plugs, bands, nuts };
  }, [module, plan, ait]);
  return (
    <>
      <Instances list={sets.bolts} geo={washerGeo} mat={hw.titanium} offset={0.0015} />
      <Instances list={sets.bolts} geo={boltGeo} mat={hw.steel} offset={0.008} />
      <Instances list={sets.stripes} geo={stripeGeo} mat={stripeMat} offset={0.014} />
      <Instances list={sets.conns} geo={connGeo} mat={hw.aluDark} offset={0.02} />
      <Instances list={sets.plugs} geo={plugGeo} mat={plugMat} offset={0.06} />
      <Instances list={sets.bands} geo={bandGeo} mat={redMat} offset={0.034} />
      <Instances list={sets.nuts} geo={nutGeo} mat={hw.steel} offset={0.011} />
    </>
  );
}

// ------------------------------------------------------------------ modules
function ModuleItems({ module, plan, ait, design, exclude }: { module: ModuleId; plan: Plan; ait: Ait; design: Design; exclude: string | null }) {
  const placed = plan.items.filter((d) => d.module === module && d.carry !== 'none' && d.id !== exclude && d.kind !== 'heatShield' && isPlaced(d, ait.items[d.id]));
  const dep = plan.byId['sm.depl'];
  return (
    <>
      {placed.map((d) => {
        let mount = mountOf(d, ait.items[d.id]);
        if (d.kind === 'relaySat') {
          const dm = dep && mountOf(dep, ait.items[dep.id]);
          if (!dm) return null;
          mount = { ...dm, id: 'onDeployer', pos: toModule(dm, [0.45, 0, 0]) };
        }
        return mount ? <Placed key={d.id} def={d} mount={mount} design={design} /> : null;
      })}
      <Fasteners module={module} plan={plan} ait={ait} />
    </>
  );
}

/** The service-module stack follows its moves between the stand and the test chambers. */
function SmGroup({ children }: { children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    const s = useGame.getState();
    stackPose.site = s.stackMove ? s.stackMove.to : s.campaign.stackAt;
    const m = s.stackMove;
    if (m) {
      const t = Math.min(1, (Date.now() - m.t0) / (m.t1 - m.t0));
      const a = siteOrigin(m.from), b = siteOrigin(m.to);
      // lift, roll out through the passage at z = 0, set down
      const way: Vec3[] = [a, [a[0], a[1] + 2, a[2]], [Math.min(a[0], b[0]) + 0.5 * Math.abs(b[0] - a[0]), a[1] + 2, 0], [b[0], b[1] + 2, b[2]], b];
      const seg = Math.min(way.length - 2, Math.floor(t * (way.length - 1)));
      const u = t * (way.length - 1) - seg;
      const p = way[seg], q = way[seg + 1];
      live.sm = [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u];
    } else if (!live.siteLift) live.sm = null;
    const o = smOrigin();
    g.current?.position.set(o[0], o[1], o[2]);
    g.current?.quaternion.copy(stackHorizontal() ? STACK_HORIZONTAL : IDENTITY);
  });
  return <group ref={g} position={smOrigin()}>{children}</group>;
}

/** The crew module follows the crane hook while it is lifted. */
function CmGroup({ children, ait, design }: { children: React.ReactNode; ait: Ait; design: Design }) {
  const g = useRef<THREE.Group>(null);
  useFrame(() => {
    const o = live.cm ?? cmOriginAt(ait.cm, design);
    if (!g.current) return;
    if (ait.cm === 'stack' && !live.cm && stackHorizontal()) {
      // lying on its side with the service module (Falcon Heavy hangar)
      const p = smOrigin();
      tmp.set(o[0] - p[0], o[1] - p[1], o[2] - p[2]).applyQuaternion(STACK_HORIZONTAL);
      g.current.position.set(p[0] + tmp.x, p[1] + tmp.y, p[2] + tmp.z);
      g.current.quaternion.copy(STACK_HORIZONTAL);
    } else {
      g.current.position.set(o[0], o[1], o[2]);
      g.current.quaternion.copy(IDENTITY);
    }
  });
  const o = cmOriginAt(ait.cm, design);
  return <group ref={g} position={o}>{children}</group>;
}

/** Translucent copies of the active part at every mount it can go to. */
function Ghosts({ plan, ait, design, carried }: { plan: Plan; ait: Ait; design: Design; carried: string | null }) {
  const id = carried ?? ait.activeWo;
  if (!id) return null;
  const d = plan.byId[id];
  const s = ait.items[id];
  if (!d || !s || d.carry === 'none' || isPlaced(d, s) || s.status === 'crane') return null;
  const t = currentTask(d, s);
  if (!t || !['place', 'prep', 'tim'].includes(t.step.kind)) return null;
  const mounts = freeMounts(plan, ait, id);
  const origin = d.module === 'sm' ? smOrigin() : cmOriginAt(ait.cm, design);
  return (
    <group position={origin}>
      {mounts.map((m) => (
        <group key={m.id} position={m.pos} rotation-y={m.rotY}>
          <ItemMesh def={d} design={design} ghost />
        </group>
      ))}
    </group>
  );
}

/** Crane parts waiting on their pallets in Receiving. */
function PalletLoads({ plan, ait, design }: { plan: Plan; ait: Ait; design: Design }) {
  return (
    <>
      {Object.entries(ait.pallets).map(([id, pid]) => {
        const d = plan.byId[id];
        const p = PALLETS.find((x) => x.id === pid);
        if (!d || !p || ait.items[id]?.status !== 'stores') return null;
        return (
          <group key={id} position={[p.x, PALLET_TOP + restLift(d), p.z]}>
            <ItemMesh def={d} design={design} />
          </group>
        );
      })}
    </>
  );
}

const fodGeo = { washer: new THREE.TorusGeometry(0.01, 0.004, 6, 12), nut: new THREE.CylinderGeometry(0.009, 0.009, 0.008, 6), tie: new THREE.BoxGeometry(0.03, 0.003, 0.004), tape: new THREE.PlaneGeometry(0.04, 0.02) };
const fodMat = new THREE.MeshStandardMaterial({ color: '#d9dde2', metalness: 0.9, roughness: 0.25 });

function FodItems({ ait, design }: { ait: Ait; design: Design }) {
  return (
    <>
      {ait.fod.filter((f) => !f.trapped).map((f) => {
        const o = f.module === 'sm' ? smOrigin() : cmOriginAt(ait.cm, design);
        return (
          <mesh key={f.id} geometry={fodGeo[f.kind]} material={fodMat} position={[o[0] + f.pos[0], o[1] + f.pos[1], o[2] + f.pos[2]]} rotation={[Math.PI / 2, 0, 0]} />
        );
      })}
    </>
  );
}

export function Assembly() {
  const draft = useGame((s) => s.draft);
  const ait = useGame((s) => s.ait);
  const carried = useGame((s) => s.carried);
  const craneJob = useGame((s) => s.craneJob);
  const plan = planOf(draft);
  const design = useMemo(() => fillDraft(draft), [draft]);
  const onHook = craneJob?.kind === 'place' ? craneJob.item : null;
  const hs = plan.byId['cm.hs'];
  const hsPlaced = hs && isPlaced(hs, ait.items[hs.id]) && onHook !== 'cm.hs';
  const hatchClosed = useMemo(() => {
    const co = plan.byId['cm.co'];
    const st = ait.items['cm.co'];
    if (!co || !st) return false;
    return st.step > co.steps.findIndex((x) => x.kind === 'hatch');
  }, [plan, ait]);
  const vesselIn = plan.byId['cm.pv'] && isPlaced(plan.byId['cm.pv'], ait.items['cm.pv']);
  return (
    <>
      <SmGroup>
        <ModuleItems module="sm" plan={plan} ait={ait} design={design} exclude={onHook} />
      </SmGroup>
      <CmGroup ait={ait} design={design}>
        <ModuleItems module="cm" plan={plan} ait={ait} design={design} exclude={onHook} />
        {hsPlaced && ait.cm !== 'raised' && <ItemMesh def={hs} design={design} />}
        {hatchClosed && vesselIn && <Hatch design={design} />}
        {vesselIn && !hatchClosed && <pointLight position={[0, 2.2, 0]} intensity={0.9} distance={4} decay={2} color="#f4f1ea" />}
      </CmGroup>
      {hsPlaced && ait.cm === 'raised' && (
        <group position={cmOriginAt('stand', design)}>
          <ItemMesh def={hs} design={design} />
        </group>
      )}
      <PalletLoads plan={plan} ait={ait} design={design} />
      <Ghosts plan={plan} ait={ait} design={design} carried={carried} />
      <FodItems ait={ait} design={design} />
    </>
  );
}
