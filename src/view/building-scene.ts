import { Box3, Color, Group, Mesh, MeshStandardMaterial, Vector3, type Object3D } from "three";
import { doorCell, type BuildingDef, type BuildingKind } from "../sim/buildings.js";
import { SimWorld, type Cell } from "../sim/index.js";
import { boxFromCenter, type BoxCollider2D } from "./collision.js";
import type { ModelKey } from "./asset-cache.js";

const LEGAL = new Color("#3DAEF0");
const ILLEGAL = new Color("#E06A5A");

export function shellKey(kind: BuildingKind): ModelKey {
  if (kind === "coop") return "propCoop";
  if (kind === "barn") return "propBarn";
  return "propGreenhouse";
}

export function interiorKey(kind: BuildingKind | "tent"): ModelKey {
  if (kind === "tent") return "tentInterior";
  if (kind === "coop") return "interiorCoop";
  if (kind === "barn") return "interiorBarn";
  return "interiorGreenhouse";
}

export function animalKey(kind: string): ModelKey {
  if (kind === "duck") return "animalDuck";
  if (kind === "cow") return "animalCow";
  if (kind === "goat") return "animalGoat";
  return "animalChicken";
}

export function placeShell(root: Object3D, anchor: Cell, width: number, depth: number): void {
  root.position.set(anchor.x + width / 2, 0, SimWorld.height - (anchor.y + depth / 2));
  root.rotation.set(0, Math.PI, 0);
  root.scale.set(1, 1, 1);
}

export function placeStretch(root: Object3D, def: BuildingDef, anchor: Cell): void {
  placeShell(root, anchor, def.width, def.depth);
  const scaleX = def.width / 4;
  const scaleZ = def.depth / 2;
  root.scale.set(scaleX, 1, scaleZ);
  const worldOffset = def.doorOffset + 0.5 - def.width / 2;
  const localX = -worldOffset / scaleX;
  const marker = root.getObjectByName("Sign") ?? root.getObjectByName("DoorMarker");
  if (marker !== undefined) {
    marker.position.x = localX;
    marker.scale.set(1 / scaleX, 1, 1 / scaleZ);
  }
}

export function tintGhost(root: Object3D, legal: boolean): void {
  const color = legal ? LEGAL : ILLEGAL;
  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || hasAncestor(obj, "DoorMarker")) {
      return;
    }
    const source = Array.isArray(obj.material) ? obj.material : [obj.material];
    const cloned: MeshStandardMaterial[] = [];
    for (const material of source) {
      if (material instanceof MeshStandardMaterial) {
        cloned.push(material.clone());
      }
    }
    const first = cloned[0];
    if (first === undefined) {
      return;
    }
    obj.material = cloned.length === 1 ? first : cloned;
    for (const material of cloned) {
      if (material.name === "Blueprint") {
        material.color.copy(color);
        material.transparent = true;
        material.opacity = legal ? 0.48 : 0.62;
      }
    }
  });
}

export function doorWorld(def: BuildingDef, anchor: Cell): Vector3 {
  const door = doorCell(def, anchor);
  return new Vector3(door.x + 0.5, 0, SimWorld.height - door.y - 0.5);
}

export function crossedIntoDoor(playerX: number, playerZ: number, door: Vector3): boolean {
  return Math.abs(playerX - door.x) < 0.28 && playerZ > door.z + 0.08 && playerZ < door.z + 0.48;
}

export function standingInDoor(playerX: number, playerZ: number, door: Vector3): boolean {
  return Math.abs(playerX - door.x) < 0.34 && playerZ > door.z - 0.4 && playerZ < door.z + 0.48;
}

export function footprintBlockers(def: BuildingDef, anchor: Cell, built: boolean): BoxCollider2D[] {
  const boxes: BoxCollider2D[] = [];
  const door = doorCell(def, anchor);
  for (let x = 0; x < def.width; x += 1) {
    for (let y = 0; y < def.depth; y += 1) {
      const cell = { x: anchor.x + x, y: anchor.y + y };
      if (built && cell.x === door.x && cell.y === door.y) {
        const centerZ = SimWorld.height - cell.y - 0.5;
        boxes.push(boxFromCenter(cell.x + 0.075, centerZ, 0.15, 0.92));
        boxes.push(boxFromCenter(cell.x + 0.925, centerZ, 0.15, 0.92));
        continue;
      }
      boxes.push(boxFromCenter(cell.x + 0.5, SimWorld.height - cell.y - 0.5, 0.92, 0.92));
    }
  }
  return boxes;
}

export class RoomInterior {
  public readonly root = new Group();
  public readonly spawn: Vector3;
  public readonly exitPoint: Vector3;
  public readonly bed: Vector3 | null;
  public readonly trough: Vector3 | null;
  public readonly plots: readonly { readonly cell: Cell; readonly point: Vector3 }[];
  public readonly colliders: readonly BoxCollider2D[];

  constructor(model: Object3D, origin: Vector3) {
    this.root.position.copy(origin);
    this.root.add(model);
    this.root.updateWorldMatrix(true, true);

    const exit = this.pointOf("Exit") ?? origin.clone().add(new Vector3(0, 0, 1.1));
    this.exitPoint = exit;
    this.spawn = exit.clone().add(new Vector3(0, 0, -0.7));
    this.bed = this.pointOf("Bed");
    this.trough = this.pointOf("Trough");
    this.plots = this.plotPoints();
    this.colliders = this.walls(exit);
  }

  public crossedOut(player: Vector3): boolean {
    return player.z > this.exitPoint.z + 0.22 && Math.abs(player.x - this.exitPoint.x) < 0.55;
  }

  private pointOf(name: string): Vector3 | null {
    const node = this.root.getObjectByName(name);
    if (node === undefined) {
      return null;
    }
    const box = new Box3().setFromObject(node);
    if (box.isEmpty()) {
      return null;
    }
    return box.getCenter(new Vector3());
  }

  private plotPoints(): { cell: Cell; point: Vector3 }[] {
    const node = this.root.getObjectByName("Beds");
    if (node === undefined) {
      return [];
    }
    const box = new Box3().setFromObject(node);
    if (box.isEmpty()) {
      return [];
    }
    const plots: { cell: Cell; point: Vector3 }[] = [];
    for (let y = 0; y < 3; y += 1) {
      for (let x = 0; x < 3; x += 1) {
        plots.push({
          cell: { x, y },
          point: new Vector3(
            box.min.x + ((x + 0.5) / 3) * (box.max.x - box.min.x),
            0,
            box.min.z + ((y + 0.5) / 3) * (box.max.z - box.min.z),
          ),
        });
      }
    }
    return plots;
  }

  private walls(exit: Vector3): BoxCollider2D[] {
    const box = new Box3().setFromObject(this.root);
    const center = box.getCenter(new Vector3());
    const size = box.getSize(new Vector3());
    const north = boxFromCenter(center.x, box.min.z + 0.08, size.x, 0.16);
    const west = boxFromCenter(box.min.x + 0.08, center.z, 0.16, size.z);
    const east = boxFromCenter(box.max.x - 0.08, center.z, 0.16, size.z);
    const southWest = boxFromCenter(
      (box.min.x + exit.x - 0.45) / 2,
      box.max.z - 0.08,
      Math.max(0.2, exit.x - 0.45 - box.min.x),
      0.16,
    );
    const southEast = boxFromCenter(
      (box.max.x + exit.x + 0.45) / 2,
      box.max.z - 0.08,
      Math.max(0.2, box.max.x - (exit.x + 0.45)),
      0.16,
    );
    return [north, west, east, southWest, southEast];
  }
}

function hasAncestor(obj: Object3D, name: string): boolean {
  let current: Object3D | null = obj;
  while (current !== null) {
    if (current.name === name) {
      return true;
    }
    current = current.parent;
  }
  return false;
}
