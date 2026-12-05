/**
 * Launch day in the world: the O&C crew quarters (bunks, the briefing room with the weather on the wall,
 * the suit-up room with its recliners, orange pressure suits and technicians, the walkout door) and the
 * Launch Control Center's Firing Room 1 (console rows facing wall displays that show the live count and
 * the weather rules). Crewmates follow the day: at the table, in the recliners, by the door.
 */
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { clock, gateDone, lccNow, weatherNow, type CountState } from '../game/launchday/countdown';
import { fillDraft } from '../game/draft';
import { useGame } from '../game/store';
import { Character, newBody, type Body, type Look } from './Character';
import { Sign } from './Facility';
import { CREW, LCC } from './siteLayout';

function useMats() {
  return useMemo(() => ({
    wood: new THREE.MeshStandardMaterial({ color: '#7a5a3c', roughness: 0.7 }),
    linen: new THREE.MeshStandardMaterial({ color: '#e8eaee', roughness: 0.9 }),
    blanket: new THREE.MeshStandardMaterial({ color: '#2f4f8f', roughness: 0.9 }),
    steel: new THREE.MeshStandardMaterial({ color: '#7d8590', roughness: 0.45, metalness: 0.8 }),
    dark: new THREE.MeshStandardMaterial({ color: '#2c3036', roughness: 0.7, metalness: 0.4 }),
    leather: new THREE.MeshStandardMaterial({ color: '#3b3f46', roughness: 0.6 }),
    orange: new THREE.MeshStandardMaterial({ color: '#f27a1a', roughness: 0.75 }),
    white: new THREE.MeshStandardMaterial({ color: '#e9ecef', roughness: 0.4 }),
    visor: new THREE.MeshStandardMaterial({ color: '#2f3d4c', roughness: 0.1, metalness: 0.7 }),
    paint: new THREE.MeshStandardMaterial({ color: '#d9dde2', roughness: 0.55, metalness: 0.2 }),
    screen: new THREE.MeshStandardMaterial({ color: '#0c1a2a', emissive: new THREE.Color('#3aa0ff'), emissiveIntensity: 0.9, roughness: 0.3 }),
    door: new THREE.MeshStandardMaterial({ color: '#9aa3ad', roughness: 0.4, metalness: 0.6 }),
  }), []);
}
type Mats = ReturnType<typeof useMats>;

/** A wall display redrawn from the live count every second. */
function LiveScreen({ position, rotation, size, draw }: { position: [number, number, number]; rotation: number; size: [number, number]; draw: (g: CanvasRenderingContext2D, W: number, H: number, c: CountState | null) => void }) {
  const { canvas, tex } = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = Math.round((1024 * size[1]) / size[0]);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { canvas, tex };
  }, [size]);
  const last = useRef(0);
  useFrame(() => {
    const now = performance.now();
    if (now - last.current < 1000) return;
    last.current = now;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#05080d';
    g.fillRect(0, 0, canvas.width, canvas.height);
    draw(g, canvas.width, canvas.height, useGame.getState().count);
    tex.needsUpdate = true;
  });
  return (
    <mesh position={position} rotation={[0, rotation, 0]}>
      <planeGeometry args={size} />
      <meshStandardMaterial map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={0.8} roughness={0.5} />
    </mesh>
  );
}

const drawCount = (g: CanvasRenderingContext2D, _W: number, H: number, c: CountState | null) => {
  g.fillStyle = '#5ad1ff';
  g.font = 'bold 54px Consolas, monospace';
  g.fillText('COUNTDOWN', 40, 80);
  if (!c) {
    g.fillStyle = '#8592a8';
    g.font = '40px Consolas, monospace';
    g.fillText('No count in progress', 40, 180);
    return;
  }
  g.fillStyle = '#ffffff';
  g.font = 'bold 150px Consolas, monospace';
  g.fillText(`T-${clock(-c.t)}`, 40, 250);
  g.font = '42px Consolas, monospace';
  g.fillStyle = c.hold ? '#ffb547' : '#4fd18b';
  g.fillText(c.phase === 'scrubbed' ? 'SCRUBBED' : c.hold ? `HOLD: ${c.hold.reason}`.slice(0, 44) : 'COUNTING', 40, 330);
  g.fillStyle = '#8592a8';
  g.fillText(`WINDOW ${new Date(c.windowOpen).toISOString().slice(11, 16)}–${new Date(c.windowClose).toISOString().slice(11, 16)} UTC`, 40, 400);
  g.fillText(`NOW ${new Date(c.utc).toISOString().slice(11, 16)} UTC · ATTEMPT ${c.attempt}`, 40, H - 40);
};

const drawWeather = (g: CanvasRenderingContext2D, _W: number, H: number, c: CountState | null) => {
  g.fillStyle = '#5ad1ff';
  g.font = 'bold 54px Consolas, monospace';
  g.fillText('LAUNCH WEATHER', 40, 80);
  if (!c) return;
  const w = weatherNow(c);
  const v = lccNow(c);
  g.font = '40px Consolas, monospace';
  g.fillStyle = '#dfe7f2';
  const rows = [
    `SKY      ${w.sky}`,
    `WINDS    ${w.windKn.toFixed(0)} KN, PEAK ${w.peakKn.toFixed(0)}`,
    `TEMP     ${w.tempF.toFixed(0)} F`,
    `SEAS     ${w.seaFt.toFixed(1)} FT`,
    `FIELD    ${w.fieldKvm.toFixed(1)} KV/M`,
  ];
  rows.forEach((r, i) => g.fillText(r, 40, 160 + i * 56));
  g.font = 'bold 48px Consolas, monospace';
  g.fillStyle = v.length ? '#ff5a3a' : '#4fd18b';
  g.fillText(v.length ? `NO-GO: ${v[0].text}`.slice(0, 38) : 'ALL RULES GO', 40, H - 40);
};

// ------------------------------------------------------------------ crew quarters
function Quarters({ mats }: { mats: Mats }) {
  return (
    <group>
      {CREW.beds.map((z) => (
        <group key={z} position={[701.25, 0, z]}>
          <mesh material={mats.wood} position={[0, 0.25, 0]} castShadow><boxGeometry args={[2.2, 0.5, 1.0]} /></mesh>
          <mesh material={mats.linen} position={[0, 0.58, 0]}><boxGeometry args={[2.1, 0.16, 0.95]} /></mesh>
          <mesh material={mats.blanket} position={[0.3, 0.68, 0]}><boxGeometry args={[1.4, 0.06, 0.97]} /></mesh>
          <mesh material={mats.linen} position={[-0.85, 0.72, 0]}><boxGeometry args={[0.35, 0.12, 0.6]} /></mesh>
        </group>
      ))}
      {/* briefing table, chairs and the weather display */}
      <mesh material={mats.wood} position={[CREW.table.x, 0.74, CREW.table.z]} castShadow receiveShadow><boxGeometry args={[5, 0.06, 2]} /></mesh>
      {[[-2.2, -0.8], [2.2, -0.8], [-2.2, 0.8], [2.2, 0.8]].map(([dx, dz], i) => (
        <mesh key={i} material={mats.steel} position={[CREW.table.x + dx, 0.37, CREW.table.z + dz]}><boxGeometry args={[0.06, 0.74, 0.06]} /></mesh>
      ))}
      {[-1.6, 0, 1.6].flatMap((dx) => [-1.45, 1.45].map((dz) => (
        <mesh key={`${dx}${dz}`} material={mats.leather} position={[CREW.table.x + dx, 0.45, CREW.table.z + dz]}><boxGeometry args={[0.5, 0.9, 0.5]} /></mesh>
      )))}
      <LiveScreen position={[700.13, 1.8, CREW.table.z]} rotation={Math.PI / 2} size={[3.2, 1.8]} draw={drawWeather} />
      <Sign text="CREW QUARTERS" sub="Neil Armstrong Operations and Checkout Building" position={[716.13, 2.6, 16]} rotation={Math.PI / 2} width={3.4} height={0.6} />
      {/* suit-up room: recliners, suits on their stands, the walkout door */}
      {CREW.chairs.map((x) => (
        <group key={x} position={[x, 0, -15.2]}>
          <mesh material={mats.leather} position={[0, 0.5, 0.2]}><boxGeometry args={[0.9, 0.3, 1.2]} /></mesh>
          <mesh material={mats.leather} position={[0, 0.95, -0.55]} rotation={[-0.45, 0, 0]}><boxGeometry args={[0.9, 0.9, 0.2]} /></mesh>
          <mesh material={mats.steel} position={[0, 0.2, 0]}><boxGeometry args={[0.2, 0.4, 0.8]} /></mesh>
        </group>
      ))}
      {CREW.chairs.map((x) => (
        <group key={`s${x}`} position={[x, 0, -19.3]}>
          <mesh material={mats.orange} position={[0, 1.15, 0]}><capsuleGeometry args={[0.28, 0.9, 6, 14]} /></mesh>
          <mesh material={mats.white} position={[0, 1.85, 0]}><sphereGeometry args={[0.22, 16, 12]} /></mesh>
          <mesh material={mats.visor} position={[0, 1.85, 0.12]}><sphereGeometry args={[0.15, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
          <mesh material={mats.steel} position={[0, 0.3, 0]}><cylinderGeometry args={[0.04, 0.2, 0.6, 10]} /></mesh>
        </group>
      ))}
      <mesh material={mats.door} position={[739.9, 1.2, CREW.exit.z]}><boxGeometry args={[0.1, 2.4, 2.4]} /></mesh>
      <Sign text="TO THE ASTROVAN" sub="Crew walkout" position={[739.87, 2.75, CREW.exit.z]} rotation={-Math.PI / 2} width={2.4} height={0.5} accent="#f27a1a" />
      <group position={[716.75, 0, CREW.groundops.z]} rotation={[0, -Math.PI / 2, 0]}>
        <mesh material={mats.paint} position={[0, 0.45, 0]}><boxGeometry args={[2.2, 0.9, 1.2]} /></mesh>
        <mesh material={mats.screen} position={[0, 1.2, 0.2]}><planeGeometry args={[0.9, 0.5]} /></mesh>
      </group>
    </group>
  );
}

// ------------------------------------------------------------------ firing room
function FiringRoom({ mats }: { mats: Mats }) {
  const consoles = useMemo(() => LCC.rows.flatMap((x) => Array.from({ length: 12 }, (_, i) => ({ x, z: -13 + i * 2.4 + 0.2 }))), []);
  return (
    <group>
      {consoles.map((c, i) => (
        <group key={i} position={[c.x, 0, c.z]} rotation={[0, Math.PI / 2, 0]}>
          <mesh material={mats.paint} position={[0, 0.45, 0]} castShadow><boxGeometry args={[2.2, 0.9, 1.1]} /></mesh>
          {[-0.5, 0.5].map((dx) => (
            <mesh key={dx} material={mats.screen} position={[dx, 1.2, -0.25]}><planeGeometry args={[0.9, 0.52]} /></mesh>
          ))}
        </group>
      ))}
      <LiveScreen position={[760.13, 4.6, -8]} rotation={Math.PI / 2} size={[12, 6.75]} draw={drawCount} />
      <LiveScreen position={[760.13, 4.6, 8]} rotation={Math.PI / 2} size={[12, 6.75]} draw={drawWeather} />
      <Sign text="FIRING ROOM 1" sub="Launch Control Center" position={[799.87, 3.2, 0]} rotation={-Math.PI / 2} width={5} height={0.9} />
      <Sign text="FLIGHT DYNAMICS" position={[LCC.fd.x - 1.2, 1.9, LCC.fd.z]} rotation={Math.PI / 2} width={1.4} height={0.25} accent="#ffb547" />
      <Sign text="LAUNCH DIRECTOR" position={[LCC.ld.x - 1.2, 1.9, LCC.ld.z]} rotation={Math.PI / 2} width={1.4} height={0.25} accent="#ffb547" />
      <group position={[799.25, 0, LCC.groundops.z]} rotation={[0, Math.PI / 2, 0]}>
        <mesh material={mats.paint} position={[0, 0.45, 0]}><boxGeometry args={[2.2, 0.9, 1.2]} /></mesh>
      </group>
    </group>
  );
}

// ------------------------------------------------------------------ people
function Person({ body, look }: { body: Body; look: Look }) {
  return <Character body={body} look={look} />;
}

/** Crewmates and suit technicians, placed by where the day has got to. */
function CrewPeople() {
  const crewSize = useGame((s) => fillDraft(s.draft).crewSize);
  const count = useGame((s) => s.count);
  const n = Math.max(0, Math.min(3, crewSize - 1));
  const mates = useRef<Body[]>(Array.from({ length: 3 }, () => newBody(0, 0, 0, 0)));
  const techs = useRef<Body[]>([newBody(723, 0, -12.5, Math.PI), newBody(731, 0, -12.5, Math.PI)]);
  const suited = !!count && gateDone(count, 'suit');
  useFrame(() => {
    const c = useGame.getState().count;
    for (let i = 0; i < 3; i++) {
      const b = mates.current[i];
      b.visible = !!c && i < n && !gateDone(c, 'walkout') && c.phase === 'count';
      if (!c || !b.visible) continue;
      if (!gateDone(c, 'brief')) {
        // around the briefing table
        const seat = [[-1.6, -1.45], [0, 1.45], [1.6, -1.45]][i];
        Object.assign(b, { x: CREW.table.x + seat[0], y: 0, z: CREW.table.z + seat[1], yaw: seat[1] < 0 ? Math.PI : 0, anim: 'sit' });
      } else if (!gateDone(c, 'suit')) {
        Object.assign(b, { x: CREW.chairs[i + 1], y: 0.15, z: -15.1, yaw: Math.PI, anim: 'sit' });
      } else {
        Object.assign(b, { x: 733 - i * 1.4, y: 0, z: CREW.exit.z + 1.4, yaw: -Math.PI / 2, anim: 'idle' });
      }
    }
    for (const t of techs.current) t.visible = !!c && c.phase === 'count' && !gateDone(c, 'walkout');
  });
  return (
    <>
      {mates.current.slice(0, 3).map((b, i) => <Person key={`${i}${suited}`} body={b} look={suited ? 'ocss' : 'crew'} />)}
      {techs.current.map((b, i) => <Person key={`t${i}`} body={b} look="tech" />)}
    </>
  );
}

export function LaunchDayWorld() {
  const mats = useMats();
  return (
    <group>
      <Quarters mats={mats} />
      <FiringRoom mats={mats} />
      <CrewPeople />
    </group>
  );
}
