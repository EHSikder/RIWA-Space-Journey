/**
 * Converts the Quaternius Universal Animation Library (CC0) mannequin into the game's character:
 * keeps the animations the game uses, removes the rest, compresses with meshopt.
 *
 *   node scripts/build_character.mjs
 *
 * Source: assets-incoming/quaternius/extracted/Animation Library[Standard]/Godot/AnimationLibrary_Godot_Standard.glb
 * (download universal_animation_librarystandard.zip from opengameart.org/node/174563 and unzip it there).
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, resample } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'assets-incoming/quaternius/extracted/Animation Library[Standard]/Godot/AnimationLibrary_Godot_Standard.glb');
const out = resolve(root, 'public/assets/models/character.glb');

const KEEP = [
  'Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Interact', 'Fixing_Kneeling', 'PickUp_Table',
  'Idle_Talking_Loop', 'Push_Loop', 'Crouch_Idle_Loop', 'Sitting_Idle_Loop',
];

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
for (const a of doc.getRoot().listAnimations()) if (!KEEP.includes(a.getName())) a.dispose();

// Body regions from the T-pose bind positions (1.83 m tall, facing +Z, arms along ±X), stored as
// _REGION = region / 6 so one material can paint clothing: 0 torso and arms, 1 legs, 2 head, 3 upper face,
// 4 hands, 5 feet, 6 lower face (where a clean-room mask goes).
for (const prim of doc.getRoot().listMeshes()[0].listPrimitives()) {
  const pos = prim.getAttribute('POSITION');
  const out = new Float32Array(pos.getCount());
  const v = [0, 0, 0];
  for (let i = 0; i < pos.getCount(); i++) {
    pos.getElement(i, v);
    const [x, y, z] = v;
    let r = 0;
    if (Math.abs(x) > 0.76) r = 4;
    else if (y < 0.09) r = 5;
    else if (y < 0.88) r = 1;
    else if (y > 1.52) r = z > 0.035 && y < 1.74 ? (y < 1.63 ? 6 : 3) : 2;
    out[i] = r / 6;
  }
  prim.setAttribute('_REGION', doc.createAccessor().setType('SCALAR').setArray(out).setBuffer(pos.getBuffer()));
}
await doc.transform(resample(), dedup(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));

const pos = doc.getRoot().listMeshes()[0].listPrimitives()[0].getAttribute('POSITION');
const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
const v = [0, 0, 0];
for (let i = 0; i < pos.getCount(); i++) {
  pos.getElement(i, v);
  for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); }
}
mkdirSync(dirname(out), { recursive: true });
await io.write(out, doc);
console.log('kept', doc.getRoot().listAnimations().map((a) => `${a.getName()} ${a.listChannels().length}ch`).join(', '));
console.log('bind-pose bounds', min.map((x) => x.toFixed(3)), max.map((x) => x.toFixed(3)));
console.log('wrote', out);
