import { useMemo } from 'react';
import * as THREE from 'three';
import { draftComplete, GROUP_INFO, groupProgress, type GroupKey } from '../game/draft';
import { isComplete } from '../game/ait/engine';
import { planOf, useGame } from '../game/store';
import { computeBudgets } from '../sim/design/budgets';
import { MISSION } from '../sim/design/mission';
import { reviewDesign, summarize } from '../sim/design/review';
import { Prop } from './Facility';
import {
  BRIEF_SCREEN, CRANE_CONSOLE, MY_DESK, REVIEW_TABLE, SUIT_RACK, SYSTEMS_CONSOLE, SYSTEMS_SCREEN, WORKSTATIONS,
} from './layout';
import { canvasTexture, type TextBlock } from './materials';
import { toDesign } from '../game/draft';

const dark = new THREE.MeshStandardMaterial({ color: '#1d2129', roughness: 0.5, metalness: 0.5 });
const chairMat = new THREE.MeshStandardMaterial({ color: '#2b2f38', roughness: 0.8 });
const chrome = new THREE.MeshStandardMaterial({ color: '#b9bec6', roughness: 0.25, metalness: 1 });

function Screen({ tex, w, h, position, rotation = 0 }: { tex: THREE.Texture; w: number; h: number; position: [number, number, number]; rotation?: number }) {
  return (
    <mesh position={position} rotation={[0, rotation, 0]}>
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

function OfficeChair({ x, z, rot }: { x: number; z: number; rot: number }) {
  return (
    <group position={[x, 0, z]} rotation={[0, rot, 0]}>
      <mesh material={chairMat} position={[0, 0.48, 0]} castShadow>
        <boxGeometry args={[0.5, 0.08, 0.48]} />
      </mesh>
      <mesh material={chairMat} position={[0, 0.85, 0.22]} castShadow>
        <boxGeometry args={[0.46, 0.6, 0.06]} />
      </mesh>
      <mesh material={chrome} position={[0, 0.27, 0]}>
        <cylinderGeometry args={[0.03, 0.03, 0.4, 10]} />
      </mesh>
      {[0, 1, 2, 3, 4].map((i) => (
        <mesh key={i} material={chrome} position={[Math.cos((i / 5) * Math.PI * 2) * 0.17, 0.05, Math.sin((i / 5) * Math.PI * 2) * 0.17]} rotation={[0, -(i / 5) * Math.PI * 2, 0]}>
          <boxGeometry args={[0.34, 0.03, 0.04]} />
        </mesh>
      ))}
    </group>
  );
}

/** Live status shown on each workstation's monitors. */
function useStationStatus(g: GroupKey) {
  const draft = useGame((s) => s.draft);
  const released = useGame((s) => s.released[g]);
  const ait = useGame((s) => s.ait);
  const [done, total] = groupProgress(draft, g);
  const plan = planOf(draft);
  const own = plan.items.filter((d) => d.group === g && d.carry !== 'none');
  const installed = own.length > 0 && released && own.every((d) => isComplete(d, ait.items[d.id]));
  if (installed) return { text: 'HARDWARE BOUGHT OFF', color: '#4fd18b', done, total };
  if (released) return { text: 'RELEASED TO FABRICATION', color: '#5ad1ff', done, total };
  if (done > 0) return { text: `IN PROGRESS · ${done}/${total} DECISIONS`, color: '#ffb547', done, total };
  return { text: 'NOT STARTED', color: '#8592a8', done, total };
}

function Workstation({ g, x, z }: { g: GroupKey; x: number; z: number }) {
  const status = useStationStatus(g);
  const info = GROUP_INFO[g];
  const screen = useMemo(
    () =>
      canvasTexture(640, 400, '#08111f', [
        { text: `WORKSTATION ${g}`, size: 22, y: 34, color: '#5ad1ff', font: 'mono' },
        { text: info.station.toUpperCase(), size: 38, y: 92, weight: 700 },
        { text: info.blurb, size: 19, y: 138, color: '#9fb0c7', weight: 400 },
        { text: status.text, size: 26, y: 330, color: status.color, font: 'mono', weight: 700 },
      ], (ctx) => {
        ctx.strokeStyle = 'rgba(90,209,255,0.25)';
        for (let i = 0; i < 6; i++) {
          ctx.beginPath();
          ctx.arc(470, 240, 30 + i * 14, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(90,209,255,0.15)';
        ctx.fillRect(24, 290, 592, 8);
        ctx.fillStyle = status.color;
        ctx.fillRect(24, 290, (592 * status.done) / status.total, 8);
      }),
    [g, info, status.text, status.color, status.done, status.total],
  );
  const sign = useMemo(() => canvasTexture(512, 128, '#0f1724', [
    { text: g, size: 70, y: 66, x: 40, color: '#5ad1ff', weight: 800 },
    { text: info.station, size: 34, y: 66, x: 120, weight: 600 },
  ]), [g, info.station]);
  return (
    <group>
      <Prop id="metal_office_desk" position={[x, 0, z]} scale={0.85} />
      {[-0.36, 0.36].map((dx, i) => (
        <group key={i} position={[x + dx, 0.76, z - 0.22]} rotation={[0, dx > 0 ? -0.12 : 0.12, 0]}>
          <mesh material={dark} position={[0, 0.06, 0]}>
            <boxGeometry args={[0.18, 0.02, 0.14]} />
          </mesh>
          <mesh material={dark} position={[0, 0.17, 0]}>
            <boxGeometry args={[0.04, 0.22, 0.03]} />
          </mesh>
          <mesh material={dark} position={[0, 0.42, 0]}>
            <boxGeometry args={[0.62, 0.38, 0.035]} />
          </mesh>
          <Screen tex={screen} w={0.58} h={0.34} position={[0, 0.42, 0.019]} />
        </group>
      ))}
      <mesh material={dark} position={[x, 0.775, z + 0.18]}>
        <boxGeometry args={[0.46, 0.015, 0.15]} />
      </mesh>
      <OfficeChair x={x} z={z + 0.6} rot={0} />
      {/* hanging station sign */}
      <mesh position={[x, 2.75, z - 0.2]}>
        <planeGeometry args={[1.6, 0.4]} />
        <meshBasicMaterial map={sign} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function BriefDisplay() {
  const tex = useMemo(() => {
    const blocks: TextBlock[] = [
      { text: 'MISSION BRIEF · FAR-SIDE RELAY', size: 46, y: 60, color: '#5ad1ff', weight: 800 },
      { text: `Deliver RELAY-1 to lunar orbit and teleoperate the rover at ${MISSION.site.name} from orbit.`, size: 25, y: 120, color: '#dfe7f2', weight: 400 },
      ...MISSION.requirements.map((r, i) => ({ text: `${r.id}  ${r.title}`, size: 30, y: 190 + i * 52, color: '#ffffff', weight: 700 })),
      { text: 'Press E here for the full requirements', size: 22, y: 530, color: '#ffb547', weight: 500 },
    ];
    return canvasTexture(1280, 720, '#07101e', blocks, (ctx) => {
      ctx.fillStyle = 'rgba(90,209,255,0.08)';
      ctx.beginPath();
      ctx.arc(1080, 380, 200, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cfd6df';
      ctx.beginPath();
      ctx.arc(1080, 380, 120, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9aa3ad';
      [[1040, 350, 22], [1110, 420, 16], [1095, 340, 12]].forEach(([cx, cy, r]) => {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    });
  }, []);
  return (
    <group>
      <mesh material={dark} position={[BRIEF_SCREEN.x, 1.15 + BRIEF_SCREEN.h / 2, BRIEF_SCREEN.z + 0.03]}>
        <boxGeometry args={[BRIEF_SCREEN.w + 0.1, BRIEF_SCREEN.h + 0.1, 0.06]} />
      </mesh>
      <Screen tex={tex} w={BRIEF_SCREEN.w} h={BRIEF_SCREEN.h} position={[BRIEF_SCREEN.x, 1.15 + BRIEF_SCREEN.h / 2, BRIEF_SCREEN.z + 0.065]} />
    </group>
  );
}

function SystemsWall() {
  const draft = useGame((s) => s.draft);
  const released = useGame((s) => s.released);
  const design = toDesign(draft);
  const waiting = Object.values(released).filter((r) => !r).length;
  const summary = useMemo(() => {
    if (!design) return null;
    const r = computeBudgets(design);
    return { r, s: summarize(reviewDesign(design, r)) };
  }, [design]);
  const tex = useMemo(() => {
    const blocks: TextBlock[] = [{ text: 'SYSTEMS ENGINEERING · BUDGET CLOSURE', size: 40, y: 56, color: '#5ad1ff', weight: 800 }];
    if (!summary) {
      blocks.push({ text: draftComplete(draft) ? 'All decisions made' : `Waiting for ${waiting} subsystem${waiting === 1 ? '' : 's'} to be designed`, size: 44, y: 300, align: 'center', color: '#ffb547' });
      blocks.push({ text: 'Mass · ΔV · power · thermal · links · life support · radiation · cost · risk', size: 26, y: 370, align: 'center', color: '#8592a8', weight: 400 });
    } else {
      const { r, s } = summary;
      const verdict = s.fail ? 'NO-GO' : s.warn ? 'GO WITH WAIVERS' : 'GO';
      blocks.push({ text: verdict, size: 96, y: 210, align: 'center', color: s.fail ? '#ff5d5d' : s.warn ? '#ffb547' : '#4fd18b', weight: 800 });
      blocks.push({ text: `${s.fail} fail · ${s.warn} warn · ${s.pass} pass`, size: 30, y: 300, align: 'center', color: '#c8d2e2', font: 'mono' });
      const lines = [
        `Stack to TLI   ${(r.mass.stackAtTliKg / 1000).toFixed(2)} t / ${(r.mass.lvCapacityKg / 1000).toFixed(1)} t`,
        `ΔV home        ${Math.round(r.dv.availableBeforeDeparture)} / ${Math.round(r.dv.requiredForReturn * 1.1)} m/s`,
        `Power          ${(r.power.generationW / 1000).toFixed(1)} / ${(r.power.requiredGenerationW / 1000).toFixed(1)} kW`,
        `Cost           $${(r.cost.totalM / 1000).toFixed(2)}B / $${(r.cost.capM / 1000).toFixed(1)}B`,
        `Loss of crew   1 in ${Math.round(1 / r.risk.lossOfCrew)}`,
      ];
      lines.forEach((t, i) => blocks.push({ text: t, size: 28, y: 380 + i * 46, x: 300, font: 'mono', color: '#dfe7f2', weight: 500 }));
    }
    return canvasTexture(1280, 720, '#07101e', blocks);
  }, [summary, draft, waiting]);
  return (
    <group>
      <mesh material={dark} position={[SYSTEMS_SCREEN.x + 0.03, 1.1 + SYSTEMS_SCREEN.h / 2, SYSTEMS_SCREEN.z]}>
        <boxGeometry args={[0.06, SYSTEMS_SCREEN.h + 0.1, SYSTEMS_SCREEN.w + 0.1]} />
      </mesh>
      <Screen tex={tex} w={SYSTEMS_SCREEN.w} h={SYSTEMS_SCREEN.h} position={[SYSTEMS_SCREEN.x - 0.005, 1.1 + SYSTEMS_SCREEN.h / 2, SYSTEMS_SCREEN.z]} rotation={-Math.PI / 2} />
      {/* operator console */}
      <mesh material={dark} position={[SYSTEMS_CONSOLE.x, 0.45, SYSTEMS_CONSOLE.z]} castShadow>
        <boxGeometry args={[0.9, 0.9, 2.6]} />
      </mesh>
      <mesh position={[SYSTEMS_CONSOLE.x - 0.2, 0.95, SYSTEMS_CONSOLE.z]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[2.3, 0.3]} />
        <meshBasicMaterial color={[0.2, 0.5, 0.8]} toneMapped={false} />
      </mesh>
    </group>
  );
}

function ReviewRoom() {
  const reviewGo = useGame((s) => s.flags.reviewGo);
  const tex = useMemo(() => canvasTexture(1024, 576, '#07101e', [
    { text: 'FLIGHT READINESS REVIEW', size: 50, y: 110, align: 'center', color: '#5ad1ff', weight: 800 },
    { text: reviewGo ? 'GO FOR LAUNCH PROCESSING' : 'Board convenes when the spacecraft is integrated', size: 34, y: 300, align: 'center', color: reviewGo ? '#4fd18b' : '#c8d2e2', weight: 600 },
  ]), [reviewGo]);
  return (
    <group>
      <mesh position={[REVIEW_TABLE.x, 0.74, REVIEW_TABLE.z]} castShadow receiveShadow>
        <boxGeometry args={[REVIEW_TABLE.w, 0.05, REVIEW_TABLE.d]} />
        <meshStandardMaterial color="#5a4632" roughness={0.45} />
      </mesh>
      {[-1.8, 1.8].map((dx) => (
        <mesh key={dx} material={dark} position={[REVIEW_TABLE.x + dx, 0.37, REVIEW_TABLE.z]}>
          <boxGeometry args={[0.1, 0.72, REVIEW_TABLE.d * 0.8]} />
        </mesh>
      ))}
      <Screen tex={tex} w={3.2} h={1.8} position={[-2.14, 1.9, REVIEW_TABLE.z]} rotation={-Math.PI / 2} />
    </group>
  );
}

function GowningFittings() {
  const locker = useMemo(() => new THREE.MeshStandardMaterial({ color: '#7f8fa3', roughness: 0.45, metalness: 0.6 }), []);
  const suit = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f3f5f8', roughness: 0.85 }), []);
  return (
    <group>
      {Array.from({ length: 10 }, (_, i) => (
        <mesh key={i} material={locker} position={[-1.1 + i * 0.95 - 0.9 + 1.4, 1, -13.7]} castShadow>
          <boxGeometry args={[0.9, 2, 0.55]} />
        </mesh>
      ))}
      <mesh position={[3, 0.45, -9.3]} castShadow>
        <boxGeometry args={[4, 0.08, 0.5]} />
        <meshStandardMaterial color="#c9b58f" roughness={0.6} />
      </mesh>
      {/* suit rack: hanging coveralls */}
      <mesh material={chrome} position={[SUIT_RACK.x, 1.8, SUIT_RACK.z]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.02, 0.02, 3, 8]} />
      </mesh>
      {Array.from({ length: 7 }, (_, i) => (
        <mesh key={i} material={suit} position={[SUIT_RACK.x - 1.3 + i * 0.43, 1.25, SUIT_RACK.z]} castShadow>
          <boxGeometry args={[0.38, 1.1, 0.12]} />
        </mesh>
      ))}
      {/* air shower nozzles */}
      {[-10.1, -7.9].map((z) =>
        [8.7, 9.5, 10.3].map((x) => (
          <mesh key={`${x}${z}`} material={chrome} position={[x, 1.6, z]}>
            <cylinderGeometry args={[0.05, 0.05, 0.04, 12]} />
          </mesh>
        )),
      )}
    </group>
  );
}

function CraneConsole() {
  const tex = useMemo(() => canvasTexture(256, 192, '#0b0f15', [
    { text: 'CRANE', size: 38, y: 50, align: 'center', color: '#e8b923', weight: 800 },
    { text: 'BRIDGE · TROLLEY · HOIST', size: 18, y: 100, align: 'center', color: '#c8d2e2', weight: 500 },
    { text: '● READY', size: 24, y: 150, align: 'center', color: '#4fd18b', weight: 700 },
  ]), []);
  return (
    <group position={[CRANE_CONSOLE.x, 0, CRANE_CONSOLE.z]} rotation-y={Math.PI}>
      <mesh position={[0, 0.55, 0]} castShadow>
        <boxGeometry args={[0.6, 1.1, 0.6]} />
        <meshStandardMaterial color="#e8b923" roughness={0.5} metalness={0.3} />
      </mesh>
      <mesh position={[0, 1.2, 0.05]} rotation={[-0.6, 0, 0]}>
        <boxGeometry args={[0.62, 0.42, 0.08]} />
        <meshStandardMaterial color="#202631" />
      </mesh>
      <mesh position={[0, 1.22, 0.1]} rotation={[-0.6, 0, 0]}>
        <planeGeometry args={[0.55, 0.36]} />
        <meshBasicMaterial map={tex} toneMapped={false} />
      </mesh>
    </group>
  );
}

export function Stations() {
  return (
    <>
      {WORKSTATIONS.map((w) => (
        <Workstation key={w.group} g={w.group} x={w.x} z={w.z} />
      ))}
      <Prop id="metal_office_desk" position={[MY_DESK.x, 0, MY_DESK.z]} scale={0.85} />
      <OfficeChair x={MY_DESK.x} z={MY_DESK.z - 0.85} rot={Math.PI} />
      <BriefDisplay />
      <SystemsWall />
      <ReviewRoom />
      <GowningFittings />
      <CraneConsole />
    </>
  );
}
