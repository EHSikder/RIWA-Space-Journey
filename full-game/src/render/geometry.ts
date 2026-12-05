import * as THREE from 'three';

/**
 * Latitude/longitude sphere in a body-fixed frame with z = north pole, x = 0° longitude, y = 90° E.
 * UVs match NASA equirectangular maps: u = (lon + 180°) / 360°, v = (lat + 90°) / 180°.
 * (three.js' SphereGeometry uses a y-up frame and a different longitude origin, so it is not used.)
 */
export function createBodySphere(radius: number, lonSegments: number, latSegments: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= latSegments; j++) {
    const v = j / latSegments;
    const lat = (v - 0.5) * Math.PI;
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    for (let i = 0; i <= lonSegments; i++) {
      const u = i / lonSegments;
      const lon = (u - 0.5) * 2 * Math.PI;
      const x = cl * Math.cos(lon);
      const y = cl * Math.sin(lon);
      const z = sl;
      positions.push(radius * x, radius * y, radius * z);
      normals.push(x, y, z);
      uvs.push(u, v);
    }
  }
  const row = lonSegments + 1;
  for (let j = 0; j < latSegments; j++) {
    for (let i = 0; i < lonSegments; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeBoundingSphere();
  return g;
}
