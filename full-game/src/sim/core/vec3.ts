/** Minimal immutable 3-vector math in float64. */

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const ZERO: Vec3 = vec3();

export const add = (a: Vec3, b: Vec3): Vec3 => vec3(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => vec3(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, s: number): Vec3 => vec3(a.x * s, a.y * s, a.z * s);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const norm = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const normalize = (a: Vec3): Vec3 => {
  const n = norm(a);
  return n > 0 ? scale(a, 1 / n) : ZERO;
};
export const angleBetween = (a: Vec3, b: Vec3): number =>
  Math.atan2(norm(cross(a, b)), dot(a, b));

/** Rotation about the x axis by angle (right-handed, active). */
export const rotX = (a: Vec3, angle: number): Vec3 => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return vec3(a.x, c * a.y - s * a.z, s * a.y + c * a.z);
};

/** Rotation about the z axis by angle (right-handed, active). */
export const rotZ = (a: Vec3, angle: number): Vec3 => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return vec3(c * a.x - s * a.y, s * a.x + c * a.y, a.z);
};

export const fromArray = (arr: ArrayLike<number>, offset = 0): Vec3 =>
  vec3(arr[offset], arr[offset + 1], arr[offset + 2]);
