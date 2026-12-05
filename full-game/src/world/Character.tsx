import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * People in the facility: the Quaternius Universal Animation Library mannequin (CC0), painted per outfit by
 * body region (shirt, trousers, hair, face, hands, shoes; or coverall, hood, mask, gloves, boot covers).
 */
const URL = `${import.meta.env.BASE_URL}assets/models/character.glb`;
/** Source rig is 1.83 m tall and faces +Z; people in the game face −Z at yaw 0. */
const SCALE = 0.96;

export type Look = 'office' | 'cleanroom' | 'qa' | 'tech' | 'stores' | 'scape' | 'ocss' | 'crew';
export type Anim = 'idle' | 'walk' | 'jog' | 'sprint' | 'interact' | 'kneel' | 'pickup' | 'talk' | 'push' | 'crouch' | 'sit';

const CLIP: Record<Anim, string> = {
  idle: 'Idle_Loop', walk: 'Walk_Loop', jog: 'Jog_Fwd_Loop', sprint: 'Sprint_Loop', interact: 'Interact', kneel: 'Fixing_Kneeling',
  pickup: 'PickUp_Table', talk: 'Idle_Talking_Loop', push: 'Push_Loop', crouch: 'Crouch_Idle_Loop', sit: 'Sitting_Idle_Loop',
};

/** Region colours: torso/arms, legs, head, upper face, hands, feet, lower face. */
const LOOKS: Record<Look, string[]> = {
  office: ['#3f6a99', '#2b2f38', '#3a2a22', '#c89b7b', '#c89b7b', '#141518', '#c89b7b'],
  cleanroom: ['#eef1f5', '#eef1f5', '#e6eaf0', '#c89b7b', '#6f86c9', '#dfe6ee', '#cfe0f5'],
  qa: ['#eef1f5', '#eef1f5', '#7fa7e8', '#b98f72', '#6f86c9', '#dfe6ee', '#cfe0f5'],
  tech: ['#eef1f5', '#eef1f5', '#e6eaf0', '#a8785c', '#6f86c9', '#dfe6ee', '#cfe0f5'],
  stores: ['#eef1f5', '#eef1f5', '#f0b45c', '#d2a184', '#6f86c9', '#dfe6ee', '#cfe0f5'],
  // SCAPE: sealed suit, hood and visor, chemical gloves and boots
  scape: ['#e6e0c6', '#e6e0c6', '#e6e0c6', '#2f3d4c', '#262626', '#262626', '#e6e0c6'],
  // Orion Crew Survival System launch and entry suit: orange, white helmet, dark visor, gloves and boots
  ocss: ['#f27a1a', '#f27a1a', '#e9ecef', '#2f3d4c', '#2a2a2a', '#1d1d1d', '#e9ecef'],
  // crew in their blue flight suits before suit-up
  crew: ['#2f4f8f', '#2f4f8f', '#3a2a22', '#c89b7b', '#c89b7b', '#141518', '#c89b7b'],
};

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function outfitMaterial(look: Look, joints: boolean): THREE.MeshStandardMaterial {
  const key = `${look}${joints}`;
  let m = matCache.get(key);
  if (m) return m;
  const cols = LOOKS[look].map((c) => new THREE.Color(c).multiplyScalar(joints ? 0.82 : 1));
  m = new THREE.MeshStandardMaterial({ roughness: look === 'office' ? 0.75 : 0.85, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRegionColors = { value: cols };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float _region;\nvarying float vRegion;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRegion = _region * 6.0;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRegionColors[7];\nvarying float vRegion;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'int ri = int(floor(vRegion + 0.5));\nvec3 rc = uRegionColors[0];\nfor (int i = 1; i < 7; i++) if (i == ri) rc = uRegionColors[i];\nvec4 diffuseColor = vec4( rc, opacity );');
  };
  m.customProgramCacheKey = () => `riwa-outfit-${key}`;
  matCache.set(key, m);
  return m;
}

/** Live state the owner writes every frame; the rig reads it. */
export interface Body {
  x: number;
  y: number;
  z: number;
  yaw: number;
  anim: Anim;
  /** Playback rate (walk speed matching). */
  rate: number;
  carry: boolean;
  visible: boolean;
}

export const newBody = (x = 0, y = 0, z = 0, yaw = 0, anim: Anim = 'idle'): Body => ({ x, y, z, yaw, anim, rate: 1, carry: false, visible: true });

export function Character({ body, look }: { body: Body; look: Look }) {
  const gltf = useGLTF(URL);
  const { object, mixer, actions, arms } = useMemo(() => {
    const object = cloneSkinned(gltf.scene) as THREE.Object3D;
    object.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isMesh) {
        const joints = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).name === 'M_Joints';
        mesh.material = outfitMaterial(look, joints);
        mesh.castShadow = true;
        mesh.frustumCulled = false;
      }
    });
    const mixer = new THREE.AnimationMixer(object);
    const actions = Object.fromEntries(
      (Object.keys(CLIP) as Anim[]).map((a) => {
        const clip = gltf.animations.find((c) => c.name === CLIP[a]);
        return [a, clip ? mixer.clipAction(clip) : null];
      }),
    ) as Record<Anim, THREE.AnimationAction | null>;
    const bone = (n: string) => object.getObjectByName(n) as THREE.Bone | undefined;
    const arms = {
      ul: bone('DEF-upper_arm.L'), ur: bone('DEF-upper_arm.R'), fl: bone('DEF-forearm.L'), fr: bone('DEF-forearm.R'),
    };
    return { object, mixer, actions, arms };
  }, [gltf, look]);

  const root = useRef<THREE.Group>(null);
  const current = useRef<Anim | null>(null);
  const carryW = useRef(0);
  const q = useMemo(() => ({ ul: new THREE.Quaternion(), ur: new THREE.Quaternion(), fl: new THREE.Quaternion(), fr: new THREE.Quaternion() }), []);

  // a new outfit is a new rig: start its animation afresh
  useEffect(() => {
    current.current = null;
    return () => {
      mixer.stopAllAction();
    };
  }, [mixer]);

  useFrame((_, dt) => {
    const g = root.current;
    if (!g) return;
    g.visible = body.visible;
    g.position.set(body.x, body.y, body.z);
    g.rotation.y = body.yaw + Math.PI;
    if (current.current !== body.anim) {
      const next = actions[body.anim] ?? actions.idle;
      const prev = current.current ? actions[current.current] : null;
      if (next) {
        next.reset().setEffectiveWeight(1).fadeIn(0.25).play();
        if (body.anim === 'pickup') next.setLoop(THREE.LoopOnce, 1).clampWhenFinished = true;
      }
      prev?.fadeOut(0.25);
      current.current = body.anim;
    }
    const a = actions[body.anim];
    if (a) a.timeScale = body.rate;
    mixer.update(Math.min(dt, 0.05));
    // carrying: forearms forward around the load, upper arms down — layered over walk/idle
    carryW.current += ((body.carry ? 1 : 0) - carryW.current) * Math.min(1, dt * 8);
    const w = carryW.current;
    if (w > 0.01 && arms.ul && arms.ur && arms.fl && arms.fr) {
      q.ul.setFromEuler(new THREE.Euler(0.15, 0, 0.25));
      q.ur.setFromEuler(new THREE.Euler(0.15, 0, -0.25));
      q.fl.setFromEuler(new THREE.Euler(1.35, 0, 0));
      q.fr.setFromEuler(new THREE.Euler(1.35, 0, 0));
      arms.ul.quaternion.slerp(q.ul, w);
      arms.ur.quaternion.slerp(q.ur, w);
      arms.fl.quaternion.slerp(q.fl, w);
      arms.fr.quaternion.slerp(q.fr, w);
    }
  });

  return (
    <group ref={root}>
      <primitive object={object} scale={SCALE} />
    </group>
  );
}

useGLTF.preload(URL);
