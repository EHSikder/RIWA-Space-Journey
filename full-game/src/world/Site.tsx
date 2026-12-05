/**
 * The launch-site buildings, walkable on the same map as the integration center:
 *  - Multi-Payload Processing Facility: the servicing stand, the two hypergol carts (only one in the bay
 *    at a time) with their hoses to the fill/drain valves, the scrubber, vapor sensors and alarm beacons,
 *    the SCAPE dress-out room, and the control room behind blast glass;
 *  - Vehicle Assembly Building: SLS stacked on Mobile Launcher 1 in High Bay 3, its work platform and
 *    elevator, the transporter in the transfer aisle;
 *  - Falcon Heavy hangar: the rocket horizontal on its transporter-erector cradles, the cart rails and scaffolds;
 *  - Vulcan's Vertical Integration Facility: the rocket on its mobile launch platform, platform and elevator.
 * The light fittings follow you: a fixed pool of lights moves into whichever building you are in.
 */
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { isComplete } from '../game/ait/engine';
import { smGeom } from '../game/ait/geometry';
import { fillDraft } from '../game/draft';
import { FDV_ANGLE, FDV_Y } from '../game/site/sitePlan';
import { planOf, useGame } from '../game/store';
import { LaunchPlatform, ML_PEDESTAL, MobileLauncher } from '../launch/scene/Gse';
import { LaunchVehicleModel } from '../launch/scene/Rocket';
import { BASE_HEIGHT } from '../sim/ascent/flight';
import { buildStack, spacecraftFromDesign } from '../sim/ascent/stack';
import { VEHICLES } from '../sim/ascent/vehicles';
import { Sign } from './Facility';
import { usePbr } from './materials';
import { player } from './playerState';
import { Flight, Rect, RingDeck, useStandMats } from './build/StandMeshes';
import { buildingAt, HIF, HIF_PAYLOAD_X, MPPF, SITE_ROOMS, SITE_SURFACES, VAB, VIF } from './siteLayout';

// ------------------------------------------------------------------ lights
type LightSpot = [number, number, number, number];
/** x, y, z, intensity (cd) of the four fittings in each building. */
const FITTINGS: Record<string, LightSpot[]> = {
  mppf: [[223, 18, -12, 80], [245, 18, -12, 80], [223, 18, 12, 80], [245, 18, 12, 80]],
  vab: [[320, 120, 0, 2600], [370, 145, -20, 4000], [370, 145, 20, 4000], [385, 60, 30, 1400]],
  hif: [[515, 25, 0, 140], [540, 25, 0, 140], [565, 25, 0, 140], [583, 10, 8, 50]],
  vif: [[628, 85, -10, 1700], [652, 85, 10, 1700], [640, 45, -16, 650], [640, 30, 16, 450]],
  crew: [[708, 3.1, -12, 6], [708, 3.1, 8, 8], [728, 3.1, -9, 8], [728, 3.1, 12, 6]],
  lcc: [[770, 8.5, -10, 45], [770, 8.5, 10, 45], [790, 8.5, -10, 45], [790, 8.5, 10, 45]],
};

function SiteLights() {
  const refs = useRef<(THREE.PointLight | null)[]>([]);
  useFrame(() => {
    const b = buildingAt(player.x);
    const set = b ? FITTINGS[b] : null;
    refs.current.forEach((l, i) => {
      if (!l) return;
      if (!set) {
        l.intensity = 0;
        return;
      }
      const [x, y, z, I] = set[i];
      l.position.set(x, y, z);
      l.intensity = I;
    });
  });
  return (
    <>
      {[0, 1, 2, 3].map((i) => (
        <pointLight key={i} ref={(l) => { refs.current[i] = l; }} intensity={0} distance={0} decay={2} color="#eef2ff" />
      ))}
    </>
  );
}

// ------------------------------------------------------------------ shells
function Shells() {
  const concrete = usePbr('smooth_concrete_floor', [24, 24], { color: '#8a9097', metalness: 0, noColorMap: true, normalScale: 0.4 });
  const rubber = usePbr('rubber_tiles', [6, 6], { metalness: 0 });
  const carpet = usePbr('dirty_carpet', [6, 6], { metalness: 0 });
  const ceiling = usePbr('ceiling_interior', [6, 6], { metalness: 0 });
  const roof = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4b5058', roughness: 0.9, metalness: 0.2, side: THREE.DoubleSide }), []);
  const floorFor = (f: string) => (f === 'carpet' ? carpet : f === 'rubber' ? rubber : concrete);
  return (
    <>
      {SITE_ROOMS.map((r) => {
        const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, w = r.x1 - r.x0, d = r.z1 - r.z0;
        return (
          <group key={r.id}>
            <mesh material={floorFor(r.floor)} position={[cx, 0, cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <planeGeometry args={[w, d]} />
            </mesh>
            <mesh material={r.height < 5 ? ceiling : roof} position={[cx, r.height, cz]} rotation={[Math.PI / 2, 0, 0]}>
              <planeGeometry args={[w, d]} />
            </mesh>
          </group>
        );
      })}
    </>
  );
}

/** The work platforms and their stairs. */
function Platforms() {
  const mats = useStandMats();
  return (
    <>
      {SITE_SURFACES.map((s) => {
        if (s.kind === 'ring') return <RingDeck key={s.id} cx={s.cx} cz={s.cz} y={s.y} r0={s.r0} r1={s.r1} mats={mats} />;
        if (s.kind === 'rect') return <Rect key={s.id} s={s} mats={mats} />;
        return <Flight key={s.id} s={s} mats={mats} />;
      })}
    </>
  );
}

// ------------------------------------------------------------------ common props
function useSiteMats() {
  return useMemo(() => ({
    steel: new THREE.MeshStandardMaterial({ color: '#7d8590', roughness: 0.45, metalness: 0.8 }),
    dark: new THREE.MeshStandardMaterial({ color: '#2c3036', roughness: 0.7, metalness: 0.4 }),
    paint: new THREE.MeshStandardMaterial({ color: '#d9dde2', roughness: 0.55, metalness: 0.2 }),
    yellow: new THREE.MeshStandardMaterial({ color: '#e8b923', roughness: 0.5, metalness: 0.3 }),
    rubber: new THREE.MeshStandardMaterial({ color: '#1b1c1e', roughness: 0.9 }),
    screen: new THREE.MeshStandardMaterial({ color: '#0c1a2a', emissive: new THREE.Color('#3aa0ff'), emissiveIntensity: 0.9, roughness: 0.3 }),
    suit: new THREE.MeshStandardMaterial({ color: '#e9e4d2', roughness: 0.75 }),
    visor: new THREE.MeshStandardMaterial({ color: '#3a4a5a', roughness: 0.15, metalness: 0.6 }),
    fuel: new THREE.MeshStandardMaterial({ color: '#c2412d', roughness: 0.45, metalness: 0.5 }),
    ox: new THREE.MeshStandardMaterial({ color: '#2f7fb8', roughness: 0.45, metalness: 0.5 }),
    hose: new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.6 }),
    beaconOff: new THREE.MeshStandardMaterial({ color: '#5a1a14', roughness: 0.4 }),
    beaconOn: new THREE.MeshStandardMaterial({ color: '#ff2a1a', emissive: new THREE.Color('#ff2a1a'), emissiveIntensity: 4 }),
    green: new THREE.MeshStandardMaterial({ color: '#1f5a2a', emissive: new THREE.Color('#2cff6a'), emissiveIntensity: 1.5 }),
  }), []);
}
type SiteMats = ReturnType<typeof useSiteMats>;

/** A console desk with two screens; `face` is the direction the operator looks (radians about y, 0 = −z). */
function Console({ x, z, face, w = 2.4, mats }: { x: number; z: number; face: number; w?: number; mats: SiteMats }) {
  return (
    <group position={[x, 0, z]} rotation={[0, face, 0]}>
      <mesh material={mats.paint} position={[0, 0.45, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, 0.9, 0.8]} />
      </mesh>
      {[-w / 4, w / 4].map((dx) => (
        <group key={dx} position={[dx, 1.25, -0.15]}>
          <mesh material={mats.dark}>
            <boxGeometry args={[w / 2 - 0.15, 0.6, 0.05]} />
          </mesh>
          <mesh material={mats.screen} position={[0, 0, 0.03]}>
            <planeGeometry args={[w / 2 - 0.22, 0.52]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/** Flatbed spacecraft transporter (the payload's ride between buildings and under the crane). */
function Transporter({ x, z, h, mats }: { x: number; z: number; h: number; mats: SiteMats }) {
  return (
    <group position={[x, 0, z]}>
      <mesh material={mats.paint} position={[0, h - 0.3, 0]} castShadow receiveShadow>
        <boxGeometry args={[7.6, 0.6, 7.6]} />
      </mesh>
      <mesh material={mats.steel} position={[0, (h - 0.6) / 2 + 0.4, 0]}>
        <boxGeometry args={[6, h - 1, 6]} />
      </mesh>
      {[[-3.2, -3.2], [3.2, -3.2], [-3.2, 3.2], [3.2, 3.2]].map(([dx, dz], i) => (
        <mesh key={i} material={mats.rubber} position={[dx, 0.4, dz]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.4, 0.4, 0.5, 16]} />
        </mesh>
      ))}
    </group>
  );
}

/** Elevator shaft and car from the floor to a platform. */
function Elevator({ x, z, top, mats }: { x: number; z: number; top: number; mats: SiteMats }) {
  return (
    <group position={[x, 0, z]}>
      {[[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]].map(([dx, dz], i) => (
        <mesh key={i} material={mats.yellow} position={[dx, (top + 3) / 2, dz]}>
          <boxGeometry args={[0.2, top + 3, 0.2]} />
        </mesh>
      ))}
      <mesh material={mats.paint} position={[0, 1.3, 0]}>
        <boxGeometry args={[2.4, 2.6, 2.4]} />
      </mesh>
      <mesh material={mats.paint} position={[0, top + 1.3, 0]}>
        <boxGeometry args={[2.4, 2.6, 2.4]} />
      </mesh>
    </group>
  );
}

// ------------------------------------------------------------------ MPPF
/** One hypergol servicing cart: tank on a scale, valve panel, flowmeter. */
function PropCart({ kind, mats }: { kind: 'fuel' | 'ox'; mats: SiteMats }) {
  const at = kind === 'fuel' ? MPPF.fuelCart : MPPF.oxCart;
  // the operator's panel faces the station (fuel cart: −x side; oxidizer cart: +x side)
  const side = kind === 'fuel' ? -1 : 1;
  const label = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = kind === 'fuel' ? '#c2412d' : '#2f7fb8';
    g.fillRect(0, 0, 512, 128);
    g.fillStyle = '#fff';
    g.font = 'bold 54px sans-serif';
    g.textAlign = 'center';
    g.fillText(kind === 'fuel' ? 'FUEL · HYPERGOL' : 'OXIDIZER · HYPERGOL', 256, 82);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [kind]);
  return (
    <group position={[at.x, 0, at.z]}>
      <mesh material={mats.steel} position={[0, 0.55, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.6, 0.3, 1.6]} />
      </mesh>
      {[[-1.1, -0.65], [1.1, -0.65], [-1.1, 0.65], [1.1, 0.65]].map(([dx, dz], i) => (
        <mesh key={i} material={mats.rubber} position={[dx, 0.25, dz]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.25, 0.25, 0.18, 14]} />
        </mesh>
      ))}
      {/* the propellant tank on its load cells */}
      <mesh material={kind === 'fuel' ? mats.fuel : mats.ox} position={[0, 1.25, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <capsuleGeometry args={[0.5, 1.4, 6, 20]} />
      </mesh>
      <mesh position={[0, 1.25, 0.52]}>
        <planeGeometry args={[1.6, 0.4]} />
        <meshStandardMaterial map={label} roughness={0.6} />
      </mesh>
      {/* valve panel and flowmeter on the operator's side */}
      <group position={[side * 1.35, 0, 0]} rotation={[0, side < 0 ? -Math.PI / 2 : Math.PI / 2, 0]}>
        <mesh material={mats.paint} position={[0, 1.2, 0]}>
          <boxGeometry args={[1.2, 1.3, 0.2]} />
        </mesh>
        <mesh material={mats.screen} position={[0, 1.55, 0.11]}>
          <planeGeometry args={[0.5, 0.3]} />
        </mesh>
        {[-0.35, 0, 0.35].map((dx) => (
          <mesh key={dx} material={mats.yellow} position={[dx, 1.05, 0.15]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.07, 0.07, 0.1, 12]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

/** Ground hose from a cart to its fill/drain valve, with a sag. */
function Hose({ from, to, mats }: { from: THREE.Vector3; to: THREE.Vector3; mats: SiteMats }) {
  const geo = useMemo(() => {
    const mid = from.clone().lerp(to, 0.5);
    mid.y = Math.min(from.y, to.y) - 0.6;
    const curve = new THREE.CatmullRomCurve3([from, from.clone().lerp(mid, 0.5).setY(mid.y + 0.2), mid, to.clone().lerp(mid, 0.5).setY(mid.y + 0.2), to]);
    return new THREE.TubeGeometry(curve, 40, 0.035, 8, false);
  }, [from, to]);
  return <mesh geometry={geo} material={mats.hose} castShadow />;
}

/** A fill/drain valve on the service module standing on the MPPF's servicing stand. */
function fdvPoint(a: number, R: number): THREE.Vector3 {
  const [sx, sy, sz] = MPPF.stand;
  return new THREE.Vector3(sx + Math.cos(a) * (R + 0.08), sy + FDV_Y, sz + Math.sin(a) * (R + 0.08));
}

/** A hose is on while the quick-disconnect is mated: after the QD step, until the disconnect step is done. */
function hoseOn(id: 'site.fuel' | 'site.ox'): boolean {
  const g = useGame.getState();
  const d = planOf(g.draft).byId[id];
  const st = g.ait.items[id];
  if (!d || !st || isComplete(d, st)) return false;
  const qd = d.steps.findIndex((s) => s.kind === 'qd');
  const dis = d.steps.findIndex((s) => s.kind === 'disconnect');
  return st.step > qd && st.step <= dis;
}

function Mppf({ mats }: { mats: SiteMats }) {
  const carts = useGame((s) => s.site.carts);
  const scrubber = useGame((s) => s.site.scrubber);
  const draft = useGame((s) => s.draft);
  useGame((s) => s.ait.items['site.fuel']?.step);
  useGame((s) => s.ait.items['site.ox']?.step);
  const design = useMemo(() => fillDraft(draft), [draft]);
  const R = smGeom(design).R;
  const [sx, sy, sz] = MPPF.stand;
  const fuelValve = useMemo(() => fdvPoint(FDV_ANGLE.fuel, R), [R]);
  const oxValve = useMemo(() => fdvPoint(FDV_ANGLE.ox, R), [R]);
  const fuelOut = useMemo(() => new THREE.Vector3(MPPF.fuelCart.x - 0.4, 1.0, MPPF.fuelCart.z - 0.8), []);
  const oxOut = useMemo(() => new THREE.Vector3(MPPF.oxCart.x + 0.4, 1.0, MPPF.oxCart.z + 0.8), []);
  const beacons = useRef<THREE.Mesh[]>([]);
  useFrame(() => {
    const h = useGame.getState().site.hazard;
    const on = !!h && Math.floor(performance.now() / 350) % 2 === 0;
    for (const b of beacons.current) if (b) b.material = on ? mats.beaconOn : mats.beaconOff;
  });
  return (
    <group>
      {/* servicing stand: a ring of legs under the service module's aft bulkhead */}
      <group position={[sx, 0, sz]}>
        <mesh material={mats.steel} position={[0, sy - 0.1, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[R * 0.95, R * 0.95, 0.2, 48, 1, true]} />
        </mesh>
        {Array.from({ length: 8 }, (_, k) => {
          const a = (k / 8) * Math.PI * 2;
          return (
            <mesh key={k} material={mats.steel} position={[Math.cos(a) * R * 0.9, sy / 2, Math.sin(a) * R * 0.9]}>
              <boxGeometry args={[0.2, sy, 0.2]} />
            </mesh>
          );
        })}
      </group>
      {carts.fuel && <PropCart kind="fuel" mats={mats} />}
      {carts.ox && <PropCart kind="ox" mats={mats} />}
      {carts.fuel && hoseOn('site.fuel') && <Hose from={fuelOut} to={fuelValve} mats={mats} />}
      {carts.ox && hoseOn('site.ox') && <Hose from={oxOut} to={oxValve} mats={mats} />}
      {/* vapor scrubber with its status lamp */}
      <group position={[250, 0, -19]}>
        <mesh material={mats.paint} position={[0, 1.2, 0]} castShadow>
          <boxGeometry args={[3, 2.4, 2]} />
        </mesh>
        <mesh material={mats.steel} position={[0, 3.5, 0]}>
          <cylinderGeometry args={[0.35, 0.35, 2.2, 12]} />
        </mesh>
        <mesh material={scrubber ? mats.green : mats.dark} position={[0, 2.0, 1.02]}>
          <sphereGeometry args={[0.12, 12, 8]} />
        </mesh>
      </group>
      {/* vapor sensors and alarm beacons on the bay walls */}
      {MPPF.sensors.map(([x, y, z], i) => (
        <group key={i} position={[x + (x > 240 ? -0.25 : 0.25), y, z + (z > 0 ? -0.25 : 0.25)]}>
          <mesh material={mats.paint}>
            <boxGeometry args={[0.4, 0.5, 0.2]} />
          </mesh>
          <mesh ref={(m) => { if (m) beacons.current[i] = m; }} material={mats.beaconOff} position={[0, 0.5, 0]}>
            <sphereGeometry args={[0.16, 14, 10]} />
          </mesh>
        </group>
      ))}
      {/* SCAPE suits on their rack and the vapor-detector cabinet */}
      <group position={[MPPF.suits.x, 0, MPPF.suits.z]}>
        <mesh material={mats.steel} position={[0, 2.1, -0.3]}>
          <boxGeometry args={[3.6, 0.08, 0.08]} />
        </mesh>
        {[-1.2, 0, 1.2].map((dx) => (
          <group key={dx} position={[dx, 0, 0]}>
            <mesh material={mats.suit} position={[0, 1.3, 0]} castShadow>
              <capsuleGeometry args={[0.32, 1.0, 6, 14]} />
            </mesh>
            <mesh material={mats.suit} position={[0, 2.0, 0]}>
              <sphereGeometry args={[0.24, 16, 12]} />
            </mesh>
            <mesh material={mats.visor} position={[0, 2.0, 0.17]}>
              <sphereGeometry args={[0.15, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
            </mesh>
          </group>
        ))}
      </group>
      <group position={[MPPF.kit.x, 0, MPPF.kit.z]}>
        <mesh material={mats.paint} position={[0, 0.9, -0.2]} castShadow>
          <boxGeometry args={[1.2, 1.8, 0.5]} />
        </mesh>
        {[0.6, 1.0, 1.4].map((y) => (
          <mesh key={y} material={mats.yellow} position={[0, y, 0.07]}>
            <boxGeometry args={[0.8, 0.18, 0.06]} />
          </mesh>
        ))}
      </group>
      {/* control room consoles behind the blast glass, and the ground-operations desk */}
      <Console x={MPPF.bayConsole.x} z={MPPF.bayConsole.z + 1.2} face={0} mats={mats} />
      <Console x={MPPF.svcConsole.x} z={MPPF.svcConsole.z + 1.2} face={0} mats={mats} />
      <Console x={200.7} z={0} face={Math.PI / 2} w={2} mats={mats} />
      <Sign text="HAZARDOUS SERVICING BAY" sub="SCAPE only · one propellant at a time · leave on any alarm" position={[211.85, 5.2, -15]} rotation={-Math.PI / 2} width={6} height={1.1} accent="#ff5a3a" />
      <Sign text="MULTI-PAYLOAD PROCESSING FACILITY" sub="Kennedy Space Center" position={[200.13, 2.7, 0]} rotation={Math.PI / 2} width={4.5} height={0.8} />
    </group>
  );
}

// ------------------------------------------------------------------ VAB, HIF, VIF
function Vab({ mats }: { mats: SiteMats }) {
  const draft = useGame((s) => s.draft);
  const stack = useMemo(() => buildStack('sls_b1', spacecraftFromDesign(fillDraft(draft))), [draft]);
  return (
    <group>
      {/* Mobile Launcher 1 on its mounts in High Bay 3, SLS stacked on it (boosters east–west as at the pad) */}
      <group position={[VAB.ml.x, ML_PEDESTAL, VAB.ml.z]}>
        <MobileLauncher stack={stack} />
      </group>
      {[[-22, -14], [22, -14], [-22, 0], [22, 0], [-22, 14], [22, 14]].map(([x, z], i) => (
        <mesh key={i} material={mats.dark} position={[VAB.ml.x + x, ML_PEDESTAL / 2, VAB.ml.z + z]}>
          <boxGeometry args={[3, ML_PEDESTAL, 3]} />
        </mesh>
      ))}
      <group position={[VAB.ml.x, BASE_HEIGHT, VAB.ml.z]} rotation={[0, Math.PI / 2, 0]}>
        <LaunchVehicleModel vehicle={VEHICLES.sls_b1} />
      </group>
      <Transporter x={VAB.aisleStack[0]} z={VAB.aisleStack[2]} h={VAB.aisleStack[1]} mats={mats} />
      <Elevator x={VAB.elevator.x} z={VAB.elevator.z} top={VAB_TOP} mats={mats} />
      <Console x={VAB.crane.x} z={VAB.crane.z + 0.6} face={0} mats={mats} />
      <Console x={301} z={VAB.groundops.z} face={Math.PI / 2} w={2} mats={mats} />
      <Sign text="VEHICLE ASSEMBLY BUILDING · HIGH BAY 3" sub="Space Launch System · Mobile Launcher 1" position={[300.13, 6, 0]} rotation={Math.PI / 2} width={9} height={1.6} />
    </group>
  );
}
const platformY = (id: string) => (SITE_SURFACES.find((s) => s.id === id) as { y: number }).y;
const VAB_TOP = platformY('vab-plat');
const VIF_TOP = platformY('vif-plat');

function Hif({ mats }: { mats: SiteMats }) {
  const fh = VEHICLES.falcon_heavy;
  return (
    <group>
      {/* Falcon Heavy lying on its transporter-erector: body axis along +x, side boosters side by side */}
      <group position={[HIF.base.x, HIF.base.y, HIF.base.z]} rotation={[0, 0, -Math.PI / 2]}>
        <LaunchVehicleModel vehicle={fh} />
      </group>
      {/* the erector's cradles under each core and its long beams */}
      {[0.12, 0.35, 0.58, 0.8].map((f) => {
        const x = HIF.base.x + f * fh.payloadBaseX;
        return (
          <group key={f} position={[x, 0, 0]}>
            {[-3.86, 0, 3.86].map((z) => (
              <mesh key={z} material={mats.paint} position={[0, (HIF.base.y - 1.7) / 2, z]} castShadow>
                <boxGeometry args={[0.9, HIF.base.y - 1.7, 1.6]} />
              </mesh>
            ))}
          </group>
        );
      })}
      {[-4.4, 4.4].map((z) => (
        <mesh key={z} material={mats.steel} position={[HIF.base.x + fh.payloadBaseX * 0.45, 0.4, z]}>
          <boxGeometry args={[fh.payloadBaseX * 0.9, 0.8, 0.5]} />
        </mesh>
      ))}
      {/* the integration cart's rails up to the payload adapter */}
      {[-1.5, 1.5].map((z) => (
        <mesh key={z} material={mats.steel} position={[(HIF_PAYLOAD_X - 1 + HIF.cartStack[0] + 6) / 2, 0.08, z]}>
          <boxGeometry args={[HIF.cartStack[0] + 6 - (HIF_PAYLOAD_X - 1), 0.16, 0.12]} />
        </mesh>
      ))}
      <Console x={HIF.cartConsole.x} z={HIF.cartConsole.z + 0.6} face={0} mats={mats} />
      <Console x={589.3} z={HIF.groundops.z} face={-Math.PI / 2} w={2} mats={mats} />
      <Sign text="FALCON HEAVY HANGAR · LC-39A" sub="Horizontal integration" position={[589.87, 6, 0]} rotation={-Math.PI / 2} width={7} height={1.3} />
    </group>
  );
}

function Vif({ mats }: { mats: SiteMats }) {
  return (
    <group>
      <group position={[VIF.mlp.x, 0, VIF.mlp.z]}>
        <LaunchPlatform />
      </group>
      <group position={[VIF.mlp.x, BASE_HEIGHT, VIF.mlp.z]} rotation={[0, Math.PI / 2, 0]}>
        <LaunchVehicleModel vehicle={VEHICLES.vulcan_vc6} />
      </group>
      <Transporter x={VIF.floorStack[0]} z={VIF.floorStack[2]} h={VIF.floorStack[1]} mats={mats} />
      <Elevator x={VIF.elevator.x} z={VIF.elevator.z} top={VIF_TOP} mats={mats} />
      <Console x={VIF.crane.x} z={VIF.crane.z - 0.6} face={Math.PI} mats={mats} />
      <Console x={621} z={VIF.groundops.z} face={Math.PI / 2} w={2} mats={mats} />
      <Sign text="VERTICAL INTEGRATION FACILITY · SLC-41" sub="Vulcan Centaur" position={[620.13, 6, -4]} rotation={Math.PI / 2} width={7} height={1.3} />
    </group>
  );
}

/** Shows which carts are in the bay, the hazard state and the rocket in each building. */
export function Site() {
  const mats = useSiteMats();
  // nothing at the launch site needs updating while you are at the integration center, but it must stay loaded
  return (
    <group>
      <SiteLights />
      <Shells />
      <Platforms />
      <Mppf mats={mats} />
      <Vab mats={mats} />
      <Hif mats={mats} />
      <Vif mats={mats} />
    </group>
  );
}
