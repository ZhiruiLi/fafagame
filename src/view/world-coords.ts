import { Ray, Vector2, Vector3, type Box3, type Camera } from "three";
import { SimWorld, type Cell, type InteriorGrid } from "../sim/index.js";

export const PLAYER_RADIUS = 0.28;
export const MOVE_SPEED = 3.4;
export const CAMERA_ORTHO_SIZE = 9.0;
export const CAMERA_PITCH_RAD = (-40 * Math.PI) / 180;

export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngRange(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}

export function chebyshev(a: Cell, b: Cell): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function inReach(a: Cell, b: Cell): boolean {
  return chebyshev(a, b) <= 1;
}

export function inMap(cell: Cell): boolean {
  return cell.x >= 0 && cell.x < SimWorld.width && cell.y >= 0 && cell.y < SimWorld.height;
}

export function simToWorld(sx: number, sz: number): Vector3 {
  return new Vector3(sx, 0, SimWorld.height - sz);
}

export function worldToSim(wx: number, wz: number): { readonly x: number; readonly z: number } {
  return { x: wx, z: SimWorld.height - wz };
}

export function cellCenter(cell: Cell): Vector3 {
  return new Vector3(cell.x + 0.5, 0, SimWorld.height - cell.y - 0.5);
}

export function worldToCell(wx: number, wz: number): Cell {
  return { x: Math.floor(wx), y: Math.floor(SimWorld.height - wz) };
}

export function facingCell(from: Cell, yaw: number): Cell {
  const dx = Math.round(Math.sin(yaw));
  let dz = Math.round(Math.cos(yaw));
  if (dx === 0 && dz === 0) {
    dz = 1;
  }
  return { x: from.x + dx, y: from.y - dz };
}

export function yawTowardCell(fromX: number, fromZ: number, cell: Cell): number | null {
  const target = cellCenter(cell);
  const dx = target.x - fromX;
  const dz = target.z - fromZ;
  if (dx * dx + dz * dz < 0.001) {
    return null;
  }
  return Math.atan2(dx, dz);
}

export function fishBobberHome(): Vector3 {
  const base = cellCenter(SimWorld.fishingCell);
  return new Vector3(base.x, 0.035, base.z + 0.86);
}

export function interiorGridPoint(bounds: Box3, grid: InteriorGrid, x: number, y: number): Vector3 {
  const width = Math.max(0.01, bounds.max.x - bounds.min.x);
  const depth = Math.max(0.01, bounds.max.z - bounds.min.z);
  return new Vector3(
    bounds.min.x + ((x + 0.5) / grid.width) * width,
    0,
    bounds.max.z - ((y + 0.5) / grid.depth) * depth,
  );
}

export function raycastPointerCell(
  pointerVpX: number,
  pointerVpY: number,
  vpWidth: number,
  vpHeight: number,
  camera: Camera,
): Cell | null {
  if (pointerVpX < 0 || pointerVpY < 0 || pointerVpX > vpWidth || pointerVpY > vpHeight) {
    return null;
  }

  const ndc = new Vector2((pointerVpX / vpWidth) * 2 - 1, -(pointerVpY / vpHeight) * 2 + 1);
  const ray = new Ray();
  ray.origin.set(ndc.x, ndc.y, -1).unproject(camera);
  const far = new Vector3(ndc.x, ndc.y, 1).unproject(camera);
  ray.direction.copy(far).sub(ray.origin).normalize();

  if (Math.abs(ray.direction.y) < 0.0001) {
    return null;
  }
  const t = -ray.origin.y / ray.direction.y;
  if (t <= 0) {
    return null;
  }
  const hitX = ray.origin.x + ray.direction.x * t;
  const hitZ = ray.origin.z + ray.direction.z * t;
  const cell = worldToCell(hitX, hitZ);
  return inMap(cell) ? cell : null;
}

export function raycastPointerCaveCell(
  pointerVpX: number,
  pointerVpY: number,
  vpWidth: number,
  vpHeight: number,
  camera: Camera,
  caveOrigin: Vector3,
  width: number,
  height: number,
): Cell | null {
  if (pointerVpX < 0 || pointerVpY < 0 || pointerVpX > vpWidth || pointerVpY > vpHeight) {
    return null;
  }
  const ndc = new Vector2((pointerVpX / vpWidth) * 2 - 1, -(pointerVpY / vpHeight) * 2 + 1);
  const ray = new Ray();
  ray.origin.set(ndc.x, ndc.y, -1).unproject(camera);
  const far = new Vector3(ndc.x, ndc.y, 1).unproject(camera);
  ray.direction.copy(far).sub(ray.origin).normalize();
  if (Math.abs(ray.direction.y) < 0.0001) {
    return null;
  }
  const t = -ray.origin.y / ray.direction.y;
  if (t < 0) {
    return null;
  }
  const x = Math.floor(ray.origin.x + ray.direction.x * t - caveOrigin.x);
  const y = Math.floor(ray.origin.z + ray.direction.z * t - caveOrigin.z);
  if (x < 0 || y < 0 || x >= width || y >= height) {
    return null;
  }
  return { x, y };
}
