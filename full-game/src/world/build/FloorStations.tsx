import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { woState } from '../../game/ait/engine';
import { CRIB_TOOLS as TOOLS } from '../../game/ait/tools';
import { clockLabel, planOf, useGame } from '../../game/store';
import { Prop } from '../Facility';
import { ESD_JACKS, PALLETS, QA_DESK, STORES, TOOL_BENCH, TOOL_BOARD, TRACKERS, WO_BOARD, WO_DESK } from '../layout';
import { canvasTexture } from '../materials';
import { Character, newBody, type Look } from '../Character';
import { ToolModel, toolSlot, useShadowBoardTexture } from './Tools3D';

const steel = new THREE.MeshStandardMaterial({ color: '#7d8590', roughness: 0.45, metalness: 0.8 });
const deskTop = new THREE.MeshStandardMaterial({ color: '#d5d9de', roughness: 0.5, metalness: 0.2 });
const dark = new THREE.MeshStandardMaterial({ color: '#23272e', roughness: 0.5, metalness: 0.4 });
const yellow = new THREE.MeshStandardMaterial({ color: '#e8b923', roughness: 0.5 });
const green = new THREE.MeshStandardMaterial({ color: '#2f9a4f', roughness: 0.5 });

function Desk({ x, z, w = 2.2, rot = 0 }: { x: number; z: number; w?: number; rot?: number }) {
  return (
    <group position={[x, 0, z]} rotation-y={rot}>
      <mesh material={deskTop} position={[0, 0.76, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.8, 0.04, w]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={steel} position={[0, 0.38, (s * (w - 0.1)) / 2]}>
          <boxGeometry args={[0.7, 0.76, 0.04]} />
        </mesh>
      ))}
    </group>
  );
}

/** Self-serve tool crib: blue shadow board with every tool, workbench in front. */
function ToolCrib() {
  const belt = useGame((s) => s.ait.tools);
  const w = TOOL_BOARD.x1 - TOOL_BOARD.x0, h = TOOL_BOARD.y1 - TOOL_BOARD.y0;
  const tex = useShadowBoardTexture(w, h);
  return (
    <group>
      <mesh position={[(TOOL_BOARD.x0 + TOOL_BOARD.x1) / 2, (TOOL_BOARD.y0 + TOOL_BOARD.y1) / 2, TOOL_BOARD.z + 0.03]}>
        <planeGeometry args={[w, h]} />
        <meshStandardMaterial map={tex} roughness={0.7} />
      </mesh>
      {TOOLS.filter((t) => belt[t.id] !== 'belt').map((t) => {
        const [x, y] = toolSlot(t.id, TOOL_BOARD);
        return (
          <group key={t.id} position={[x, y, TOOL_BOARD.z + 0.07]} rotation={[Math.PI / 2, 0, 0]}>
            <ToolModel id={t.id} />
          </group>
        );
      })}
      <mesh material={deskTop} position={[TOOL_BENCH.x, 0.9, TOOL_BENCH.z]} castShadow receiveShadow>
        <boxGeometry args={[TOOL_BENCH.w, 0.05, TOOL_BENCH.d]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={steel} position={[TOOL_BENCH.x + (s * (TOOL_BENCH.w - 0.1)) / 2, 0.45, TOOL_BENCH.z]}>
          <boxGeometry args={[0.05, 0.9, TOOL_BENCH.d - 0.05]} />
        </mesh>
      ))}
      <Prop id="metal_toolbox" position={[TOOL_BENCH.x + 2.2, 0.925, TOOL_BENCH.z]} />
    </group>
  );
}

/** Bonded stores: a locked cage of shelving; parts are issued over the counter against a work order. */
function Stores() {
  return (
    <group>
      {[32.4, 35, 37.6].map((x) => (
        <Prop key={x} id="steel_frame_shelves_01" position={[x, 0, STORES.z0 + 0.6]} scale={0.1} />
      ))}
      {[-11, -8].map((z) => (
        <group key={z}>
          <Prop id="steel_frame_shelves_01" position={[STORES.x0 + 0.6, 0, z]} rotation={Math.PI / 2} scale={0.1} />
          <Prop id="steel_frame_shelves_01" position={[STORES.x1 - 0.6, 0, z]} rotation={-Math.PI / 2} scale={0.1} />
        </group>
      ))}
      {[[32.4, 0.6], [35, 1.25], [37.6, 0.6], [32.4, 1.85]].map(([x, y], i) => (
        <Prop key={i} id={i % 2 ? 'plastic_crate_01' : 'plastic_crate_02'} position={[x, y, STORES.z0 + 0.6]} />
      ))}
      {/* issue counter in the south fence */}
      <mesh material={deskTop} position={[STORES.counter.x, 1.0, STORES.counter.z]} castShadow>
        <boxGeometry args={[2.4, 0.06, 0.7]} />
      </mesh>
      <mesh material={steel} position={[STORES.counter.x, 0.5, STORES.counter.z - 0.15]}>
        <boxGeometry args={[2.4, 1.0, 0.3]} />
      </mesh>
      <Prop id="clipboard" position={[STORES.counter.x - 0.6, 1.03, STORES.counter.z + 0.1]} rotation={0.3} />
      <group position={[STORES.counter.x + 0.4, 0, STORES.counter.z - 1.2]}>
        <StaticPerson look="stores" yaw={0} anim="talk" />
      </group>
    </group>
  );
}

/** A colleague at their post. */
function StaticPerson({ look, yaw, anim = 'idle' }: { look: Look; yaw: number; anim?: 'idle' | 'talk' | 'interact' }) {
  const body = useMemo(() => newBody(0, 0, 0, yaw, anim), [yaw, anim]);
  return <Character body={body} look={look} />;
}

/** The wall board lists open work orders, refreshed every couple of seconds. */
function WorkOrderBoard() {
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const last = useRef(0);
  const tex = useMemo(() => canvasTexture(1024, 572, '#0b1622', []), []);
  useFrame(() => {
    const now = performance.now();
    if (now - last.current < 2000 || !mat.current) return;
    last.current = now;
    const g = useGame.getState();
    const plan = planOf(g.draft);
    const states = plan.items.filter((d) => g.ait.items[d.id]).map((d) => ({ d, s: woState(plan, g.ait, d.id) }));
    const count = (k: string) => states.filter((x) => x.s === k).length;
    const ready = states.filter((x) => x.s === 'ready' || x.s === 'inwork' || x.s === 'qa').slice(0, 11);
    const c = tex.image as HTMLCanvasElement;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0b1622';
    ctx.fillRect(0, 0, 1024, 572);
    ctx.fillStyle = '#5ad1ff';
    ctx.font = '700 34px "Segoe UI", Arial';
    ctx.fillText('WORK ORDERS', 28, 50);
    ctx.font = '500 22px Consolas, monospace';
    ctx.fillStyle = '#cfe2ff';
    ctx.fillText(clockLabel(g.ait.clock), 640, 48);
    ctx.font = '600 22px "Segoe UI", Arial';
    const chips: [string, number, string][] = [['done', count('done'), '#5be38a'], ['in work', count('inwork') + count('qa'), '#ffb547'], ['ready', count('ready'), '#5ad1ff'], ['waiting parts', count('fab'), '#9aa8ba'], ['blocked', count('blocked'), '#7a8696']];
    chips.forEach(([l, n, col], i) => {
      ctx.fillStyle = col;
      ctx.fillText(`${n} ${l}`, 28 + i * 196, 92);
    });
    ctx.font = '500 21px Consolas, monospace';
    ready.forEach(({ d, s }, i) => {
      ctx.fillStyle = d.id === g.ait.activeWo ? '#ffd166' : s === 'qa' ? '#ffb547' : '#e6edf6';
      ctx.fillText(`${d.pn.padEnd(12)} ${d.name.slice(0, 44)}`, 28, 140 + i * 36);
      ctx.fillStyle = '#8fa3ba';
      ctx.fillText(s === 'qa' ? 'QA' : s === 'inwork' ? 'IN WORK' : 'READY', 900, 140 + i * 36);
    });
    if (!states.length) {
      ctx.fillStyle = '#8fa3ba';
      ctx.fillText('No hardware released yet. Release designs from the engineering office.', 28, 150);
    }
    tex.needsUpdate = true;
  });
  return (
    <group>
      <mesh position={[WO_BOARD.x, 2.2, WO_BOARD.z]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[WO_BOARD.w, WO_BOARD.h]} />
        <meshStandardMaterial ref={mat} map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={0.9} roughness={0.4} />
      </mesh>
      <Desk x={WO_DESK.x} z={WO_DESK.z} />
      <mesh material={dark} position={[WO_DESK.x - 0.15, 1.05, WO_DESK.z]} rotation={[0, Math.PI / 2, 0]}>
        <boxGeometry args={[0.6, 0.38, 0.03]} />
      </mesh>
    </group>
  );
}

function QaDesk() {
  return (
    <group>
      <Desk x={QA_DESK.x} z={QA_DESK.z} w={1.8} />
      <mesh material={dark} position={[QA_DESK.x - 0.15, 1.05, QA_DESK.z]} rotation={[0, Math.PI / 2, 0]}>
        <boxGeometry args={[0.55, 0.35, 0.03]} />
      </mesh>
    </group>
  );
}

/** Laser tracker on its tripod, aimed at the stand. */
function Tracker({ x, z, aim }: { x: number; z: number; aim: number }) {
  return (
    <group position={[x, 0, z]} rotation-y={aim}>
      {[0, 1, 2].map((i) => {
        const a = (i / 3) * Math.PI * 2;
        return (
          <mesh key={i} material={steel} position={[Math.cos(a) * 0.22, 0.7, Math.sin(a) * 0.22]} rotation={[Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3]}>
            <cylinderGeometry args={[0.015, 0.015, 1.45, 6]} />
          </mesh>
        );
      })}
      <mesh material={dark} position={[0, 1.5, 0]}>
        <boxGeometry args={[0.22, 0.26, 0.2]} />
      </mesh>
      <mesh material={dark} position={[0, 1.72, 0]}>
        <sphereGeometry args={[0.1, 16, 12]} />
      </mesh>
      <mesh position={[0.1, 1.72, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.035, 0.035, 0.03, 16]} />
        <meshStandardMaterial color="#ff3b30" emissive="#ff3b30" emissiveIntensity={1.5} />
      </mesh>
    </group>
  );
}

function EsdPost({ x, z }: { x: number; z: number }) {
  return (
    <group position={[x, 0, z]}>
      <mesh material={yellow} position={[0, 0.6, 0]}>
        <cylinderGeometry args={[0.04, 0.04, 1.2, 10]} />
      </mesh>
      <mesh material={green} position={[0, 1.15, 0.05]}>
        <boxGeometry args={[0.14, 0.18, 0.06]} />
      </mesh>
    </group>
  );
}

function Pallets() {
  const deck = useMemo(() => new THREE.MeshStandardMaterial({ color: '#8c939c', roughness: 0.4, metalness: 0.8 }), []);
  return (
    <>
      {PALLETS.map((p) => (
        <group key={p.id} position={[p.x, 0, p.z]}>
          <mesh material={deck} position={[0, 0.11, 0]} castShadow receiveShadow>
            <boxGeometry args={[p.size, 0.22, p.size]} />
          </mesh>
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dz], i) => (
            <mesh key={i} material={yellow} position={[(dx * (p.size - 0.2)) / 2, 0.23, (dz * (p.size - 0.2)) / 2]}>
              <boxGeometry args={[0.2, 0.02, 0.2]} />
            </mesh>
          ))}
        </group>
      ))}
    </>
  );
}

export function FloorStations() {
  return (
    <>
      <ToolCrib />
      <Stores />
      <WorkOrderBoard />
      <QaDesk />
      <Tracker x={TRACKERS.sm.x} z={TRACKERS.sm.z} aim={Math.PI * 0.85} />
      <Tracker x={TRACKERS.cm.x} z={TRACKERS.cm.z} aim={Math.PI * 0.85} />
      <EsdPost x={ESD_JACKS.sm.x} z={ESD_JACKS.sm.z} />
      <EsdPost x={ESD_JACKS.cm.x} z={ESD_JACKS.cm.z} />
      <Pallets />
    </>
  );
}
