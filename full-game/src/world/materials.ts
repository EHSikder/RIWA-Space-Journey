import { useTexture } from '@react-three/drei';
import { useMemo } from 'react';
import * as THREE from 'three';

const base = `${import.meta.env.BASE_URL}assets/textures/pbr/`;

export type PbrId =
  | 'smooth_concrete_floor' | 'dirty_carpet' | 'rubber_tiles' | 'white_plaster_02'
  | 'ceiling_interior' | 'metal_plate' | 'box_profile_metal_sheet';

/**
 * Poly Haven CC0 PBR set as a MeshStandardMaterial. The "arm" map packs AO (R), roughness (G) and
 * metalness (B), which is exactly three.js' channel convention, so one texture feeds all three.
 */
export function usePbr(
  id: PbrId,
  repeat: [number, number],
  opts: { color?: string; metalness?: number; normalScale?: number; noColorMap?: boolean } = {},
) {
  const [diff, nor, arm] = useTexture([`${base}${id}/diff.jpg`, `${base}${id}/nor.jpg`, `${base}${id}/arm.jpg`]);
  return useMemo(() => {
    const clone = (t: THREE.Texture, srgb: boolean) => {
      const c = t.clone();
      c.wrapS = c.wrapT = THREE.RepeatWrapping;
      c.repeat.set(repeat[0], repeat[1]);
      c.anisotropy = 8;
      c.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      c.needsUpdate = true;
      return c;
    };
    const armT = clone(arm, false);
    // noColorMap keeps the surface detail (normals, roughness, AO) but paints it a flat colour: used for
    // white clean-room panels and light-grey epoxy, where the source textures are rust-red / beige.
    return new THREE.MeshStandardMaterial({
      map: opts.noColorMap ? null : clone(diff, true),
      normalMap: clone(nor, false),
      normalScale: new THREE.Vector2(opts.normalScale ?? 1, opts.normalScale ?? 1),
      aoMap: armT,
      roughnessMap: armT,
      metalnessMap: armT,
      metalness: opts.metalness ?? 1,
      color: opts.color ?? '#ffffff',
    });
  }, [diff, nor, arm, repeat[0], repeat[1], opts.color, opts.metalness, opts.normalScale, opts.noColorMap]);
}

// ------------------------------------------------------------------ canvas text (signs, screens)
export interface TextBlock {
  text: string;
  size: number;
  color?: string;
  weight?: number;
  y: number;
  x?: number;
  align?: CanvasTextAlign;
  font?: 'sans' | 'mono';
}

/** Draws text blocks on a canvas: used for signage and live workstation screens (no font downloads). */
export function canvasTexture(w: number, h: number, bg: string, blocks: TextBlock[], draw?: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  draw?.(ctx);
  for (const b of blocks) {
    ctx.fillStyle = b.color ?? '#ffffff';
    ctx.textAlign = b.align ?? 'left';
    ctx.textBaseline = 'middle';
    const family = b.font === 'mono' ? 'Consolas, "Cascadia Mono", monospace' : '"Segoe UI", Inter, Arial, sans-serif';
    ctx.font = `${b.weight ?? 600} ${b.size}px ${family}`;
    ctx.fillText(b.text, b.x ?? (b.align === 'center' ? w / 2 : 24), b.y);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
