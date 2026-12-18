import {
  Box3,
  BoxGeometry,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Object3D,
} from "three";
import { doorCell, type BuildingDef, type BuildingKind } from "../sim/buildings.js";
import { SimWorld, type Cell } from "../sim/index.js";
import { boxFromCenter, type BoxCollider2D } from "./collision.js";
import type { ModelKey } from "./asset-cache.js";

const LEGAL = new Color("#3DAEF0");
const ILLEGAL = new Color("#E06A5A");

export const INTERIOR_SOUTH_WALL_HEIGHT = 0.74;
export const INTERIOR_EXIT_GAP_WIDTH = 1.08;

export function createCutawayExitGroup(
  centerX: number,
  southMaxZ: number,
  wallHeight = INTERIOR_SOUTH_WALL_HEIGHT,
  gapWidth = INTERIOR_EXIT_GAP_WIDTH,
  floorTopY = 0.05,
): Group {
  const exit = new Group();
  exit.name = "Exit";
  exit.userData["cutawayExit"] = true;

  const trimMat = new MeshStandardMaterial({ color: "#8E5B3A", roughness: 1 });
  const thresholdMat = new MeshStandardMaterial({ color: "#DFC394", roughness: 1 });
  const matOuterMat = new MeshStandardMaterial({ color: "#C97B52", roughness: 1 });
  const matInnerMat = new MeshStandardMaterial({ color: "#E8CDA1", roughness: 1 });

  const gapHalf = gapWidth * 0.5;
  const trimWidth = 0.09;
  const trimDepth = 0.18;
  const wallCenterZ = southMaxZ - 0.08;

  for (const side of [-1, 1] as const) {
    const cap = new Mesh(new BoxGeometry(trimWidth, wallHeight, trimDepth), trimMat);
    cap.name = side < 0 ? "ExitTrimWest" : "ExitTrimEast";
    cap.position.set(centerX + side * (gapHalf + 0.015), wallHeight * 0.5, wallCenterZ);
    cap.castShadow = true;
    cap.receiveShadow = true;
    exit.add(cap);
  }

  const thresholdHeight = 0.028;
  const threshold = new Mesh(new BoxGeometry(gapWidth + 0.04, thresholdHeight, 0.24), thresholdMat);
  threshold.name = "ExitThreshold";
  threshold.position.set(centerX, floorTopY + thresholdHeight * 0.5, wallCenterZ);
  threshold.receiveShadow = true;
  exit.add(threshold);

  const matHeight = 0.018;
  const matCenterZ = southMaxZ - 0.56;
  const welcomeMat = new Mesh(new BoxGeometry(0.94, matHeight, 0.54), matOuterMat);
  welcomeMat.name = "ExitMat";
  welcomeMat.position.set(centerX, floorTopY + matHeight * 0.5, matCenterZ);
  welcomeMat.receiveShadow = true;
  exit.add(welcomeMat);

  const matInlay = new Mesh(new BoxGeometry(0.76, matHeight + 0.004, 0.38), matInnerMat);
  matInlay.name = "ExitMatInlay";
  matInlay.position.set(centerX, floorTopY + (matHeight + 0.004) * 0.5, matCenterZ);
  matInlay.receiveShadow = true;
  exit.add(matInlay);

  return exit;
}

export function replaceInteriorExitWithCutaway(model: Object3D): void {
  const existing = model.getObjectByName("Exit");
  if (existing === undefined || existing.userData["cutawayExit"] === true) {
    return;
  }

  model.updateWorldMatrix(true, true);
  const exitBox = new Box3().setFromObject(existing);
  const modelBox = new Box3().setFromObject(model);
  const parent = existing.parent ?? model;

  const worldCenterX = exitBox.isEmpty() ? 0 : (exitBox.min.x + exitBox.max.x) * 0.5;
  const worldSouthMaxZ = exitBox.isEmpty()
    ? modelBox.max.z
    : Math.max(exitBox.max.z, modelBox.max.z);
  const localRef = parent.worldToLocal(new Vector3(worldCenterX, 0, worldSouthMaxZ));

  existing.removeFromParent();
  const cutaway = createCutawayExitGroup(
    localRef.x,
    localRef.z,
    INTERIOR_SOUTH_WALL_HEIGHT,
    INTERIOR_EXIT_GAP_WIDTH,
    0.05,
  );
  parent.add(cutaway);
}

export function shellKey(kind: BuildingKind): ModelKey {
  if (kind === "tent") return "propTent";
  if (kind === "house" || kind === "barn") return "propBarn";
  if (kind === "coop") return "propCoop";
  return "propGreenhouse";
}

export function interiorKey(kind: BuildingKind | "tent"): ModelKey {
  if (kind === "tent") return "tentInterior";
  if (kind === "house") return "tentInterior";
  if (kind === "coop") return "interiorCoop";
  if (kind === "barn") return "interiorBarn";
  return "interiorGreenhouse";
}

export function clayBuilding(width: number, depth: number, color: string): Group {
  const group = new Group();
  const body = new Mesh(
    new BoxGeometry(width * 0.92, 1.5, depth * 0.92),
    new MeshStandardMaterial({ color, roughness: 1 }),
  );
  body.position.set(0, 0.75, 0);
  group.add(body);
  const roof = new Mesh(
    new BoxGeometry(width, 0.28, depth),
    new MeshStandardMaterial({ color: "#8C4E32", roughness: 1 }),
  );
  roof.position.set(0, 1.55, 0);
  group.add(roof);
  return group;
}

export function clayFurniture(plane: "floor" | "wall"): Mesh {
  const floorPiece = plane === "floor";
  return new Mesh(
    new BoxGeometry(floorPiece ? 0.42 : 0.28, floorPiece ? 0.42 : 0.55, floorPiece ? 0.42 : 0.08),
    new MeshStandardMaterial({ color: floorPiece ? "#A56B3C" : "#E7C56A", roughness: 1 }),
  );
}

export function clayInterior(width: number, depth: number): Group {
  const group = new Group();
  const plaster = new MeshStandardMaterial({ color: "#E7D3B0", roughness: 1 });
  const floor = new Mesh(
    new BoxGeometry(width, 0.08, depth),
    new MeshStandardMaterial({ color: "#C4A574", roughness: 1 }),
  );
  floor.position.set(width / 2, 0.04, depth / 2);
  group.add(floor);
  const north = new Mesh(new BoxGeometry(width, 1.5, 0.12), plaster);
  north.position.set(width / 2, 0.75, 0.06);
  group.add(north);
  const west = new Mesh(new BoxGeometry(0.12, 1.5, depth), plaster);
  west.position.set(0.06, 0.75, depth / 2);
  group.add(west);
  const east = new Mesh(new BoxGeometry(0.12, 1.5, depth), plaster);
  east.position.set(width - 0.06, 0.75, depth / 2);
  group.add(east);

  const sideWallWidth = Math.max(0.2, (width - INTERIOR_EXIT_GAP_WIDTH) * 0.5);
  const southWest = new Mesh(
    new BoxGeometry(sideWallWidth, INTERIOR_SOUTH_WALL_HEIGHT, 0.14),
    plaster,
  );
  southWest.name = "SouthWallWest";
  southWest.position.set(sideWallWidth * 0.5, INTERIOR_SOUTH_WALL_HEIGHT * 0.5, depth - 0.07);
  group.add(southWest);

  const southEast = new Mesh(
    new BoxGeometry(sideWallWidth, INTERIOR_SOUTH_WALL_HEIGHT, 0.14),
    plaster,
  );
  southEast.name = "SouthWallEast";
  southEast.position.set(
    width - sideWallWidth * 0.5,
    INTERIOR_SOUTH_WALL_HEIGHT * 0.5,
    depth - 0.07,
  );
  group.add(southEast);

  const exit = createCutawayExitGroup(
    width / 2,
    depth,
    INTERIOR_SOUTH_WALL_HEIGHT,
    INTERIOR_EXIT_GAP_WIDTH,
    0.08,
  );
  group.add(exit);
  const bed = new Mesh(
    new BoxGeometry(1.6, 0.32, 0.9),
    new MeshStandardMaterial({ color: "#8C4A3A", roughness: 1 }),
  );
  bed.name = "Bed";
  bed.position.set(width / 2, 0.24, 0.7);
  group.add(bed);
  return group;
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

export function singleDepthBackWall(door: Vector3): BoxCollider2D {
  return boxFromCenter(door.x, door.z - 0.5, 0.55, 0.12);
}

export function doorOutsidePoint(def: BuildingDef, anchor: Cell): Vector3 {
  const door = doorWorld(def, anchor);
  return new Vector3(door.x, 0, def.depth === 1 ? door.z + 1 : door.z - 1);
}

export function crossedIntoDoor(
  playerX: number,
  playerZ: number,
  door: Vector3,
  entersNorthward = false,
): boolean {
  if (Math.abs(playerX - door.x) >= 0.28) {
    return false;
  }
  if (entersNorthward) {
    return playerZ < door.z - 0.08 && playerZ > door.z - 0.45;
  }
  return playerZ > door.z + 0.08 && playerZ < door.z + 0.48;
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
    replaceInteriorExitWithCutaway(model);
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
