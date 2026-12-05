import { useTexture } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Quality } from '../state/store';

const base = `${import.meta.env.BASE_URL}assets/textures/`;

type ColorKind = 'srgb' | 'data';

/** Loads textures with correct colour handling: colour maps are sRGB, masks/normals/heights are raw data. */
export function useBodyTextures<K extends string>(spec: Record<K, [file: string, kind: ColorKind]>) {
  const gl = useThree((s) => s.gl);
  const keys = Object.keys(spec) as K[];
  const urls = keys.map((k) => base + spec[k][0]);
  const textures = useTexture(urls, (loaded) => {
    const list = Array.isArray(loaded) ? loaded : [loaded];
    list.forEach((tex, i) => {
      const kind = spec[keys[i]][1];
      tex.colorSpace = kind === 'srgb' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = gl.capabilities.getMaxAnisotropy();
      tex.wrapS = THREE.RepeatWrapping;
    });
  });
  const out = {} as Record<K, THREE.Texture>;
  keys.forEach((k, i) => (out[k] = textures[i]));
  return out;
}

export const q = (quality: Quality, name: string, hasUltra = true) =>
  `${name}_${quality === '8k' && hasUltra ? '8k' : '4k'}.jpg`;
