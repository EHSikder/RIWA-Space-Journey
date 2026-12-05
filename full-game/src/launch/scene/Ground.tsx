import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { EARTH_FLATTENING, R_EARTH } from '../../sim/core/constants';
import { createBodySphere } from '../../render/geometry';
import { useBodyTextures } from '../../render/textures';
import { enu } from '../frame';
import { groundFragment, groundVertex, skyFragment, skyVertex } from '../shaders';
import { uni } from './env';
import { makeTerrainTexture } from './terrainTex';

const FAR_SIZE = 240_000;
const NEAR_SIZE = 4_000;
/** Terrain tile radius; the globe takes over beyond it. */
const TILE_R = FAR_SIZE * 0.47;

/** The sky dome: drawn first, always behind everything, centred on the camera. */
export function Sky() {
  const ref = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () => new THREE.ShaderMaterial({
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      uniforms: { ...uni },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
    }),
    [],
  );
  useFrame(({ camera }) => ref.current?.position.copy(camera.position));
  return (
    <mesh ref={ref} material={material} renderOrder={-1000} frustumCulled={false}>
      <sphereGeometry args={[5e7, 48, 24]} />
    </mesh>
  );
}

/** NASA Blue/Black Marble globe in Earth-fixed coordinates, with a hole where the local terrain is. */
function Globe() {
  const tex = useBodyTextures({
    day: ['earth_day_4k.jpg', 'srgb'],
    night: ['earth_night_4k.jpg', 'srgb'],
    clouds: ['earth_clouds_4k.jpg', 'data'],
    ocean: ['earth_ocean_4k.png', 'data'],
  });
  const geometry = useMemo(() => createBodySphere(R_EARTH, 1024, 512), []);
  const material = useMemo(
    () => new THREE.ShaderMaterial({
      vertexShader: groundVertex,
      fragmentShader: groundFragment,
      uniforms: {
        ...uni,
        uDay: { value: tex.day }, uNight: { value: tex.night }, uClouds: { value: tex.clouds }, uOcean: { value: tex.ocean },
        uNear: { value: null }, uFar: { value: null }, uLocal: { value: 0 }, uPadLL: { value: new THREE.Vector2() }, uHole: { value: TILE_R - 500 }, uNearSize: { value: NEAR_SIZE }, uFarSize: { value: FAR_SIZE },
      },
    }),
    [tex],
  );
  const ref = useRef<THREE.Mesh>(null);
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    m.matrixAutoUpdate = false;
    m.matrix.copy(enu.m).multiply(new THREE.Matrix4().makeScale(1, 1, 1 - EARTH_FLATTENING));
    m.updateMatrixWorld(true);
  });
  return <mesh ref={ref} geometry={geometry} material={material} frustumCulled={false} />;
}

/** Curved terrain tile around the pad: polar grid, fine near the centre, following the Earth's curvature. */
function terrainGeometry(radius: number, groundY: number): THREE.BufferGeometry {
  const R = uni.uRadius.value;
  const rings: number[] = [0];
  let r = 4;
  while (r < radius) {
    rings.push(r);
    r *= 1.045;
  }
  rings.push(radius);
  const seg = 192;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < rings.length; i++) {
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const x = Math.cos(a) * rings[i];
      const z = Math.sin(a) * rings[i];
      const d2 = x * x + z * z;
      const y = groundY - d2 / (2 * R);
      pos.push(x, y, z);
      const n = new THREE.Vector3(x / R, 1, z / R).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push(x, z);
    }
  }
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j;
      const b = a + seg + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** Ground level around the pad (the pad deck itself stands on a 14 m mound). */
export const GROUND_Y = -13;

function Terrain() {
  const gl = useThree((s) => s.gl);
  const globe = useBodyTextures({ day: ['earth_day_4k.jpg', 'srgb'], ocean: ['earth_ocean_4k.png', 'data'] });
  const { near, far } = useMemo(() => ({ near: makeTerrainTexture(NEAR_SIZE, 2048, true), far: makeTerrainTexture(FAR_SIZE, 2048, false) }), []);
  useEffect(() => {
    const a = gl.capabilities.getMaxAnisotropy();
    near.anisotropy = far.anisotropy = a;
  }, [gl, near, far]);
  const geometry = useMemo(() => terrainGeometry(TILE_R, GROUND_Y), []);
  const material = useMemo(
    () => new THREE.ShaderMaterial({
      vertexShader: groundVertex,
      fragmentShader: groundFragment,
      uniforms: {
        ...uni,
        uDay: { value: globe.day }, uNight: { value: null }, uClouds: { value: null }, uOcean: { value: globe.ocean },
        uNear: { value: near }, uFar: { value: far }, uLocal: { value: 1 }, uHole: { value: 0 }, uNearSize: { value: NEAR_SIZE }, uFarSize: { value: FAR_SIZE },
        uPadLL: { value: new THREE.Vector2(enu.latDeg, enu.lonDeg) },
      },
    }),
    [near, far, globe],
  );
  return <mesh geometry={geometry} material={material} receiveShadow frustumCulled={false} />;
}

export function Ground() {
  return (
    <>
      <Globe />
      <Terrain />
    </>
  );
}
