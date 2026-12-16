import {
  BoxGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  Mesh,
  SphereGeometry,
  type Object3D,
} from "three";
import { createClayMaterial } from "./shaders.js";

export interface Vector3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export function addClayBall(
  parent: Object3D,
  radius: number,
  colorHex: string,
  at: Vector3Like,
  scale?: Vector3Like,
): Mesh {
  const mesh = new Mesh(new SphereGeometry(radius, 24, 16), createClayMaterial(colorHex));
  mesh.position.set(at.x, at.y, at.z);
  if (scale !== undefined) {
    mesh.scale.set(scale.x, scale.y, scale.z);
  }
  parent.add(mesh);
  return mesh;
}

export function addClayCylinder(
  parent: Object3D,
  radius: number,
  height: number,
  colorHex: string,
  at: Vector3Like,
  scale?: Vector3Like,
): Mesh {
  const mesh = new Mesh(
    new CylinderGeometry(radius, radius, height, 18),
    createClayMaterial(colorHex),
  );
  mesh.position.set(at.x, at.y, at.z);
  if (scale !== undefined) {
    mesh.scale.set(scale.x, scale.y, scale.z);
  }
  parent.add(mesh);
  return mesh;
}

export function addClayCone(
  parent: Object3D,
  radius: number,
  height: number,
  colorHex: string,
  at: Vector3Like,
): Mesh {
  const mesh = new Mesh(
    new CylinderGeometry(0.02, radius, height, 18),
    createClayMaterial(colorHex),
  );
  mesh.position.set(at.x, at.y, at.z);
  parent.add(mesh);
  return mesh;
}

export function addClayCapsule(
  parent: Object3D,
  radius: number,
  height: number,
  colorHex: string,
  at: Vector3Like,
): Mesh {
  const cylinderLength = Math.max(0.01, height - radius * 2);
  const mesh = new Mesh(
    new CapsuleGeometry(radius, cylinderLength, 6, 16),
    createClayMaterial(colorHex),
  );
  mesh.position.set(at.x, at.y, at.z);
  parent.add(mesh);
  return mesh;
}

export function addClayBox(
  parent: Object3D,
  size: Vector3Like,
  colorHex: string,
  at: Vector3Like,
): Mesh {
  const mesh = new Mesh(
    new BoxGeometry(size.x, size.y, size.z),
    createClayMaterial(colorHex, 0.35),
  );
  mesh.position.set(at.x, at.y, at.z);
  parent.add(mesh);
  return mesh;
}
