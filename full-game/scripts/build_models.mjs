// Convert downloaded CC0 glTF props (assets-incoming/polyhaven/models) into compact GLBs in
// public/assets/models: textures resized to ≤1024 px and WebP-encoded, geometry meshopt-compressed.
// Also writes public/assets/models/bounds.json (metres) so the facility can place props at real scale.
//
// Usage: node scripts/build_models.mjs
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, getBounds, meshopt, prune, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'assets-incoming', 'polyhaven', 'models');
const out = path.join(root, 'public', 'assets', 'models');
fs.mkdirSync(out, { recursive: true });

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const bounds = {};
for (const dir of fs.readdirSync(src)) {
  const gltf = fs.readdirSync(path.join(src, dir)).find((f) => f.endsWith('.gltf'));
  if (!gltf) continue;
  const doc = await io.read(path.join(src, dir, gltf));
  await doc.transform(
    dedup(),
    prune(),
    weld(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 85 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const b = getBounds(scene);
  bounds[dir] = { min: b.min.map((v) => +v.toFixed(3)), max: b.max.map((v) => +v.toFixed(3)) };
  const file = path.join(out, `${dir}.glb`);
  await io.write(file, doc);
  const size = b.max.map((v, i) => (v - b.min[i]).toFixed(2)).join(' × ');
  console.log(`${dir.padEnd(32)} ${(fs.statSync(file).size / 1024).toFixed(0).padStart(6)} KB   ${size} m`);
}
fs.writeFileSync(path.join(out, 'bounds.json'), JSON.stringify(bounds, null, 2));
