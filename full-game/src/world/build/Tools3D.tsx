import { useMemo } from 'react';
import * as THREE from 'three';
import { CRIB_TOOLS, TOOL_BY_ID, type ToolId } from '../../game/ait/tools';

/**
 * Procedural hand tools at real size. Frame: the tool lies along +x (handle toward −x), +y is the face
 * that points out of the shadow board / up in the hand.
 */
const m = {
  chrome: new THREE.MeshStandardMaterial({ color: '#cfd3d8', metalness: 1, roughness: 0.18 }),
  black: new THREE.MeshStandardMaterial({ color: '#1d1f23', roughness: 0.6 }),
  red: new THREE.MeshStandardMaterial({ color: '#c22a22', roughness: 0.5 }),
  yellow: new THREE.MeshStandardMaterial({ color: '#e8b923', roughness: 0.5 }),
  blue: new THREE.MeshStandardMaterial({ color: '#2459b8', roughness: 0.5 }),
  white: new THREE.MeshStandardMaterial({ color: '#eef0f2', roughness: 0.5 }),
  orange: new THREE.MeshStandardMaterial({ color: '#ff7a1a', roughness: 0.5 }),
  gold: new THREE.MeshStandardMaterial({ color: '#d4ad54', metalness: 0.9, roughness: 0.35 }),
  pink: new THREE.MeshStandardMaterial({ color: '#e58fb5', roughness: 0.7 }),
  green: new THREE.MeshStandardMaterial({ color: '#2f8a4a', roughness: 0.8 }),
  glass: new THREE.MeshStandardMaterial({ color: '#9fd4ff', roughness: 0.1, metalness: 0.2, emissive: '#3a6f9a', emissiveIntensity: 0.4 }),
};

function Wrench({ len, handle }: { len: number; handle: THREE.Material }) {
  return (
    <group>
      <mesh material={m.chrome} position={[len * 0.15, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.012, 0.012, len * 0.7, 10]} />
      </mesh>
      <mesh material={handle} position={[-len * 0.32, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.017, 0.017, len * 0.3, 12]} />
      </mesh>
      <mesh material={m.chrome} position={[len * 0.5, 0, 0]}>
        <cylinderGeometry args={[0.022, 0.022, 0.03, 16]} />
      </mesh>
      <mesh material={m.white} position={[-len * 0.1, 0.013, 0]}>
        <boxGeometry args={[0.06, 0.004, 0.018]} />
      </mesh>
    </group>
  );
}

export function ToolModel({ id }: { id: ToolId }) {
  const t = TOOL_BY_ID[id];
  switch (t.kind) {
    case 'wrench': {
      const len = t.range![1] <= 12 ? 0.28 : t.range![1] <= 60 ? 0.42 : t.range![1] <= 200 ? 0.6 : 0.95;
      return <Wrench len={len} handle={t.calError !== 1 ? m.red : m.black} />;
    }
    case 'crowfoot':
      return (
        <group>
          <Wrench len={0.45} handle={m.blue} />
          <mesh material={m.chrome} position={[0.25, 0, 0]}>
            <torusGeometry args={[0.03, 0.008, 6, 14, Math.PI * 1.4]} />
          </mesh>
        </group>
      );
    case 'sma':
      return <Wrench len={0.16} handle={m.yellow} />;
    case 'pen':
      return (
        <group rotation={[0, 0, Math.PI / 2]}>
          <mesh material={m.white}><cylinderGeometry args={[0.008, 0.008, 0.14, 10]} /></mesh>
          <mesh material={m.orange} position={[0, 0.075, 0]}><coneGeometry args={[0.008, 0.02, 10]} /></mesh>
        </group>
      );
    case 'lockwire':
      return (
        <group>
          {[-1, 1].map((s) => (
            <mesh key={s} material={m.red} position={[-0.06, 0, s * 0.012]} rotation={[0, s * 0.12, Math.PI / 2]}>
              <cylinderGeometry args={[0.008, 0.008, 0.12, 8]} />
            </mesh>
          ))}
          <mesh material={m.chrome} position={[0.04, 0, 0]}><boxGeometry args={[0.08, 0.012, 0.02]} /></mesh>
        </group>
      );
    case 'tape':
      return (
        <mesh material={m.gold} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.035, 0.015, 8, 20]} />
        </mesh>
      );
    case 'tim':
      return <mesh material={m.pink}><boxGeometry args={[0.14, 0.03, 0.1]} /></mesh>;
    case 'prep':
      return (
        <group>
          <mesh material={m.white}><boxGeometry args={[0.12, 0.05, 0.08]} /></mesh>
          <mesh material={m.green} position={[0.1, 0, 0]}><boxGeometry args={[0.07, 0.015, 0.05]} /></mesh>
        </group>
      );
    case 'meter':
      return (
        <group>
          <mesh material={m.yellow}><boxGeometry args={[0.1, 0.04, 0.18]} /></mesh>
          <mesh material={m.glass} position={[0, 0.021, -0.04]}><boxGeometry args={[0.07, 0.002, 0.05]} /></mesh>
          <mesh material={m.red} position={[0.1, 0, 0.05]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.005, 0.005, 0.12, 6]} /></mesh>
          <mesh material={m.black} position={[0.1, 0, -0.05]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.005, 0.005, 0.12, 6]} /></mesh>
        </group>
      );
    case 'sniffer':
      return (
        <group>
          <mesh material={m.white} position={[-0.05, 0, 0]}><boxGeometry args={[0.12, 0.05, 0.07]} /></mesh>
          <mesh material={m.chrome} position={[0.12, 0, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.005, 0.008, 0.24, 8]} /></mesh>
        </group>
      );
    case 'light':
      return (
        <group rotation={[0, 0, -Math.PI / 2]}>
          <mesh material={m.black}><cylinderGeometry args={[0.016, 0.016, 0.16, 12]} /></mesh>
          <mesh material={m.glass} position={[0, -0.085, 0]}><cylinderGeometry args={[0.022, 0.017, 0.02, 12]} /></mesh>
        </group>
      );
    case 'camera':
      return (
        <group>
          <mesh material={m.black}><boxGeometry args={[0.12, 0.08, 0.06]} /></mesh>
          <mesh material={m.black} position={[0, 0, 0.05]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.025, 0.025, 0.05, 16]} /></mesh>
        </group>
      );
    case 'vapor':
      return (
        <group>
          <mesh material={m.yellow} position={[-0.06, 0, 0]}><boxGeometry args={[0.16, 0.07, 0.09]} /></mesh>
          <mesh material={m.glass} position={[-0.06, 0.036, 0]}><boxGeometry args={[0.08, 0.002, 0.06]} /></mesh>
          <mesh material={m.black} position={[0.13, 0, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.007, 0.01, 0.24, 8]} /></mesh>
        </group>
      );
  }
}

/** Shadow-board slot centre for a tool (board plane facing +z at z = boardZ). */
export function toolSlot(id: ToolId, board: { x0: number; x1: number; y1: number }): [number, number] {
  const [col, row] = TOOL_BY_ID[id].slot;
  return [board.x0 + 0.55 + col * 1.0, board.y1 - 0.32 - row * 0.5];
}

/** The painted board: an outline and a label under every tool. */
export function useShadowBoardTexture(w: number, h: number) {
  return useMemo(() => {
    const W = 1536, H = Math.round((W * h) / w);
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#2e5aa8';
    ctx.fillRect(0, 0, W, H);
    const px = (x: number) => (x / w) * W, py = (y: number) => (y / h) * H;
    for (const t of CRIB_TOOLS) {
      const [col, row] = t.slot;
      const cx = px(0.55 + col * 1.0), cy = py(0.32 + row * 0.5);
      ctx.fillStyle = '#f2f4f7';
      const len = t.kind === 'wrench' ? (t.range![1] <= 12 ? 0.28 : t.range![1] <= 60 ? 0.42 : t.range![1] <= 200 ? 0.6 : 0.8) : t.kind === 'crowfoot' ? 0.45 : 0.18;
      ctx.beginPath();
      ctx.roundRect(cx - px(len / 2), cy - py(0.03), px(len), py(0.06), 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 20px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t.short, cx, cy + py(0.12));
      ctx.font = '500 15px Consolas, monospace';
      ctx.fillStyle = t.calDue !== '—' && t.calDue < '2027-01-11' ? '#ff6b5e' : '#cfe2ff';
      ctx.fillText(t.calDue === '—' ? t.sn : `${t.sn} · CAL ${t.calDue}`, cx, cy + py(0.17));
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 34px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('TOOL CRIB · SHADOW BOARD · Sign every tool out and back in', 20, H - 18);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }, [w, h]);
}
