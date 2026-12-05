import { useMemo } from 'react';
import * as THREE from 'three';
/** Names of the drawable parts of the whole-ship model (used by the flight scenes). */
export type PartId = 'sm' | 'engine' | 'aux' | 'radiators' | 'arrays' | 'battery' | 'hga' | 'transmitter' | 'relay' | 'cma' | 'cm' | 'avionics' | 'optnav' | 'eclss' | 'shelter' | 'provisions' | 'las';
import type { ShipLayout } from './layout';

export const shipMaterials = {
  backshell: new THREE.MeshStandardMaterial({ color: '#b7bcc6', metalness: 0.55, roughness: 0.45 }),
  ablator: new THREE.MeshStandardMaterial({ color: '#4a3424', metalness: 0, roughness: 0.95 }),
  white: new THREE.MeshStandardMaterial({ color: '#e9ebee', metalness: 0.1, roughness: 0.55 }),
  foil: new THREE.MeshStandardMaterial({ color: '#d5d9df', metalness: 0.75, roughness: 0.32 }),
  gold: new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 1, roughness: 0.32 }),
  nozzle: new THREE.MeshStandardMaterial({ color: '#3b3d42', metalness: 0.85, roughness: 0.35, side: THREE.DoubleSide }),
  copper: new THREE.MeshStandardMaterial({ color: '#8a5a3a', metalness: 0.9, roughness: 0.3, side: THREE.DoubleSide }),
  cells: new THREE.MeshStandardMaterial({ color: '#15234f', metalness: 0.6, roughness: 0.22, emissive: '#050a1c' }),
  frame: new THREE.MeshStandardMaterial({ color: '#9aa0a8', metalness: 0.7, roughness: 0.4 }),
  radiator: new THREE.MeshStandardMaterial({ color: '#f4f5f6', metalness: 0.05, roughness: 0.25 }),
  dish: new THREE.MeshStandardMaterial({ color: '#eef0f2', metalness: 0.2, roughness: 0.4, side: THREE.DoubleSide }),
  las: new THREE.MeshStandardMaterial({ color: '#f2f2f2', metalness: 0.1, roughness: 0.5 }),
  lasMotor: new THREE.MeshStandardMaterial({ color: '#d8dade', metalness: 0.4, roughness: 0.4 }),
};
const mat = shipMaterials;

const lathe = (pts: [number, number][], segments = 64) =>
  new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), segments);

function Wing({ angle, y, start, length, width, stowed }: { angle: number; y: number; start: number; length: number; width: number; stowed: boolean }) {
  const panels = 3;
  const gap = 0.08;
  const panelLen = (length - gap * (panels - 1)) / panels;
  if (stowed) {
    // Launch configuration: the three panels fold flat against the module side (accordion stack).
    return (
      <group rotation={[0, angle, 0]} position={[0, y, 0]}>
        {Array.from({ length: panels }, (_, i) => (
          <mesh key={i} material={mat.cells} position={[start + 0.08 + i * 0.06, panelLen / 2 + 0.3, 0]}>
            <boxGeometry args={[0.04, panelLen, width]} />
          </mesh>
        ))}
        <mesh material={mat.frame} position={[start + 0.12, 0.25, 0]}>
          <boxGeometry args={[0.25, 0.1, 0.3]} />
        </mesh>
      </group>
    );
  }
  return (
    <group rotation={[0, angle, 0]} position={[0, y, 0]}>
      <mesh material={mat.frame} position={[start / 2 + 0.2, 0, 0]}>
        <boxGeometry args={[start + 0.4, 0.08, 0.08]} />
      </mesh>
      {Array.from({ length: panels }, (_, i) => (
        <mesh key={i} material={mat.cells} position={[start + 0.4 + panelLen / 2 + i * (panelLen + gap), 0, 0]}>
          <boxGeometry args={[panelLen, 0.04, width]} />
        </mesh>
      ))}
    </group>
  );
}

export type ShowParts = Partial<Record<PartId, boolean>>;

/**
 * The stack drawn from its engineering layout. `show` selects which flight parts are drawn (the high bay
 * draws only installed hardware); `stowed` folds the arrays for launch.
 */
export function ShipModel({ l, show, stowed = false }: { l: ShipLayout; show?: ShowParts; stowed?: boolean }) {
  const on = (id: PartId) => (show ? !!show[id] : true);

  const capsuleGeo = useMemo(() => {
    const { baseRadius: R, topRadius: r, height: h } = l.capsule;
    const shoulder = 0.12;
    return lathe([[0.001, 0], [R - shoulder, 0], [R, shoulder], [r, h * 0.82], [r * 0.72, h * 0.86], [r * 0.72, h], [0.001, h]]);
  }, [l.capsule]);

  const shieldGeo = useMemo(() => {
    const R = l.capsule.baseRadius;
    const t = l.shieldThickness;
    const pts: [number, number][] = [];
    for (let i = 0; i <= 16; i++) {
      const r = (R * i) / 16;
      pts.push([Math.max(0.001, r), -t * (1 - (r / R) ** 2) * 0.6 - t * 0.4]);
    }
    pts.push([R, 0], [0.001, 0]);
    return lathe(pts);
  }, [l.capsule.baseRadius, l.shieldThickness]);

  const nozzleGeo = useMemo(() => {
    const { exitRadius: re, length: L } = l.engine;
    const pts: [number, number][] = [];
    for (let i = 0; i <= 20; i++) {
      const s = i / 20;
      pts.push([0.18 + (re - 0.18) * Math.pow(s, 0.7), -s * L]);
    }
    return lathe(pts, 48);
  }, [l.engine]);

  const hgaGeo = useMemo(() => {
    const R = l.hgaDiameter / 2;
    const depth = R * 0.35;
    const pts: [number, number][] = [];
    for (let i = 0; i <= 16; i++) {
      const r = (R * i) / 16;
      pts.push([Math.max(0.001, r), depth * (r / R) ** 2]);
    }
    return lathe(pts, 48);
  }, [l.hgaDiameter]);

  const { sm, y } = l;
  const arraysY = sm.length * 0.32;
  const radiatorArc = l.radiators.bodyArea / 4 / l.radiators.bodyHeight / sm.radius;
  const relaySide = -(sm.radius + l.relay.busSize / 2 + 0.25);

  return (
    <group>
      {on('sm') && (
        <>
          <mesh material={mat.foil} position={[0, sm.length / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[sm.radius, sm.radius, sm.length, 64]} />
          </mesh>
          <mesh material={mat.gold} position={[0, 0.15, 0]}>
            <cylinderGeometry args={[sm.radius * 1.003, sm.radius * 1.003, 0.3, 64]} />
          </mesh>
        </>
      )}
      {on('radiators') && radiatorArc > 0.01 &&
        [0, 1, 2, 3].map((i) => (
          <mesh key={i} material={mat.radiator} position={[0, sm.length * 0.55, 0]}>
            <cylinderGeometry
              args={[sm.radius + 0.02, sm.radius + 0.02, l.radiators.bodyHeight, 24, 1, true,
                i * (Math.PI / 2) + Math.PI / 4 - Math.min(radiatorArc, 1.3) / 2, Math.min(radiatorArc, 1.3)]}
            />
          </mesh>
        ))}
      {on('radiators') && l.radiators.wingArea > 0.5 &&
        [0, Math.PI].map((a) => (
          <group key={a} rotation={[0, a, 0]}>
            <mesh material={mat.radiator} position={[sm.radius + 0.1 + l.radiators.wingArea / 4 / 2, sm.length * 0.75, 0]}>
              <boxGeometry args={[l.radiators.wingArea / 4, 2, 0.05]} />
            </mesh>
          </group>
        ))}
      {on('engine') && <mesh geometry={nozzleGeo} material={l.engine.cryo ? mat.copper : mat.nozzle} castShadow />}
      {on('aux') &&
        Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2;
          return (
            <mesh key={i} material={mat.nozzle} position={[Math.cos(a) * sm.radius * 0.75, -0.15, Math.sin(a) * sm.radius * 0.75]}>
              <coneGeometry args={[0.07, 0.3, 12, 1, true]} />
            </mesh>
          );
        })}
      {on('arrays') &&
        [45, 135, 225, 315].map((deg) => (
          <Wing key={deg} angle={(deg * Math.PI) / 180} y={stowed ? 0.2 : arraysY} start={sm.radius} length={stowed ? Math.min(l.arrays.wingLength, sm.length * 2.2) : l.arrays.wingLength} width={l.arrays.wingWidth} stowed={stowed} />
        ))}
      {on('hga') && (
        <group position={[sm.radius + 0.5, sm.length * 0.7, 0]}>
          <mesh material={mat.frame} position={[-0.25, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.04, 0.04, 0.6, 8]} />
          </mesh>
          <mesh geometry={hgaGeo} material={mat.dish} rotation={[0, 0, -Math.PI / 2.6]} position={[0.1, 0, 0]} />
        </group>
      )}
      {on('relay') && (
        <group position={[relaySide, sm.length * 0.62, 0]}>
          <mesh material={mat.gold} castShadow>
            <boxGeometry args={[l.relay.busSize, l.relay.busSize * 1.1, l.relay.busSize]} />
          </mesh>
          <mesh material={mat.dish} position={[0, l.relay.busSize * 0.55 + l.relay.dishDiameter * 0.28, 0]}>
            <cylinderGeometry args={[0.12 + l.relay.dishDiameter * 0.05, 0.08, l.relay.dishDiameter * 0.56, 16]} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} material={mat.cells} position={[0, 0, s * (l.relay.busSize / 2 + 0.03)]}>
              <boxGeometry args={[l.relay.busSize * 0.9, Math.min(l.relay.busSize * 1.05, l.relay.arrayArea / 2 / (l.relay.busSize * 0.9)), 0.04]} />
            </mesh>
          ))}
          <mesh material={mat.frame} position={[l.relay.busSize / 2 + 0.12, 0, 0]}>
            <boxGeometry args={[0.25, 0.3, 0.3]} />
          </mesh>
        </group>
      )}
      {on('cma') && (
        <mesh material={mat.white} position={[0, y.smTop + l.adapterHeight / 2, 0]} castShadow>
          <cylinderGeometry args={[l.capsule.baseRadius * 0.98, sm.radius, l.adapterHeight, 64]} />
        </mesh>
      )}
      {on('cm') && (
        <>
          <mesh geometry={shieldGeo} material={mat.ablator} position={[0, y.capsuleBase, 0]} />
          <mesh geometry={capsuleGeo} material={mat.backshell} position={[0, y.capsuleBase, 0]} castShadow />
        </>
      )}
      {on('optnav') && (
        <mesh material={mat.frame} position={[l.capsule.topRadius + 0.25, y.capsuleBase + l.capsule.height * 0.7, 0.3]}>
          <boxGeometry args={[0.18, 0.14, 0.14]} />
        </mesh>
      )}
      {on('las') && (
        <group position={[0, y.capsuleBase, 0]}>
          <mesh material={mat.las} castShadow>
            <cylinderGeometry args={[l.capsule.topRadius * 0.9, l.capsule.baseRadius * 1.03, l.capsule.height * 1.05, 48, 1, true]} />
          </mesh>
          <mesh material={mat.las} position={[0, l.capsule.height * 1.05 + 1.2, 0]}>
            <coneGeometry args={[l.capsule.topRadius * 0.9, 2.4, 32, 1, true]} />
          </mesh>
          <mesh material={mat.lasMotor} position={[0, l.capsule.height * 1.05 + 4.4, 0]} castShadow>
            <cylinderGeometry args={[0.45, 0.55, 4.2, 24]} />
          </mesh>
        </group>
      )}
    </group>
  );
}

/**
 * Extent of a crane-lifted part in stack coordinates: vertical (bottom, top), lateral centre offset cx
 * (RELAY-1 hangs on the side), for rigging, pallets and the crane hook point.
 */
export function partExtent(l: ShipLayout, id: PartId): { bottom: number; top: number; radius: number; cx: number } {
  const { sm, y } = l;
  const relaySide = -(sm.radius + l.relay.busSize / 2 + 0.25);
  switch (id) {
    case 'sm': return { bottom: 0, top: sm.length, radius: sm.radius, cx: 0 };
    case 'engine': return { bottom: -l.engine.length, top: 0, radius: l.engine.exitRadius, cx: 0 };
    case 'radiators': return { bottom: sm.length * 0.15, top: sm.length * 0.95, radius: sm.radius + 0.1, cx: 0 };
    case 'arrays': return { bottom: 0.2, top: 0.5 + Math.min(l.arrays.wingLength, sm.length * 2.2) / 3, radius: sm.radius + 0.3, cx: 0 };
    case 'relay': return { bottom: sm.length * 0.62 - l.relay.busSize * 0.55, top: sm.length * 0.62 + l.relay.busSize * 0.55 + l.relay.dishDiameter * 0.56, radius: l.relay.busSize, cx: relaySide };
    case 'cma': return { bottom: y.smTop, top: y.smTop + l.adapterHeight, radius: l.capsule.baseRadius, cx: 0 };
    case 'cm': return { bottom: y.capsuleBase - l.shieldThickness, top: y.capsuleTop, radius: l.capsule.baseRadius, cx: 0 };
    case 'las': return { bottom: y.capsuleBase, top: y.capsuleBase + l.capsule.height * 1.05 + 6.5, radius: l.capsule.baseRadius, cx: 0 };
    default: return { bottom: 0, top: 1, radius: 1, cx: 0 };
  }
}
