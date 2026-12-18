import {
  Box3,
  Vector3,
  type Group,
  type Object3D,
  type OrthographicCamera,
  type Scene,
} from "three";
import {
  SimWorld,
  doorFrontCell,
  type BuildingKind,
  type Cell,
  type ContentBundle,
  type RejectReason,
} from "../sim/index.js";
import { BuildCameraController } from "./build-camera.js";
import {
  RoomInterior,
  clayInterior,
  crossedIntoDoor,
  doorOutsidePoint,
  doorWorld,
  interiorKey,
} from "./building-scene.js";
import { findSafeUnstuckPosition, resolveCircleMove, type BoxCollider2D } from "./collision.js";
import type { PropFactory } from "./props.js";
import { TentInterior } from "./tent-interior.js";
import { CAMERA_PITCH_RAD, MOVE_SPEED, PLAYER_RADIUS, cellCenter } from "./world-coords.js";

export interface AreaSceneAdapter {
  readonly id: string;
  readonly root: Object3D;
  readonly spawnPoint: Vector3;
  readonly exitPoint: Vector3 | null;
  setVisible(visible: boolean): void;
  getColliders(): readonly BoxCollider2D[];
  clampCameraFocus?(focus: Vector3, halfW: number, halfH: number, pitchRad: number): void;
  hasCrossedExit?(playerPos: Vector3): boolean;
}

export interface InteriorRoomHost {
  getTentRoot(): Group;
  ensureHouseRoom(): RoomInterior;
  ensureRoom(id: string, kind: BuildingKind): RoomInterior;
  getRoom(id: string): RoomInterior | undefined;
  pruneRooms(liveIds: ReadonlySet<string>): void;
}

export interface HomeAreaView {
  readonly root: Group;
  readonly bed: Vector3;
  readonly exit: Vector3;
  readonly spawn: Vector3;
  readonly colliders: readonly BoxCollider2D[];
}

export interface DoorCandidate {
  readonly id: string;
  readonly point: Vector3;
  readonly entersNorthward: boolean;
}

export interface DoorTickHooks {
  readonly shadeIdle: boolean;
  readonly blockingWorld: boolean;
  readonly shadeThen: (atBlack: () => void) => void;
  readonly showFailure: (reason: RejectReason) => void;
  readonly syncPoseToSim: () => void;
  readonly onEnterInside: () => void;
  readonly onDoorTransition?: () => void;
}

export class AreaDirector implements InteriorRoomHost {
  private readonly props: PropFactory;
  private readonly content: ContentBundle;
  private readonly scene: Scene;
  private readonly interior: TentInterior;
  private readonly rooms = new Map<string, RoomInterior>();
  private readonly registeredAreas = new Map<string, AreaSceneAdapter>();
  private readonly buildCamera = new BuildCameraController();

  private houseRoom: RoomInterior | null = null;
  private doorArmed = true;
  private seenIndoorsState = false;
  private seenLocationState = "outdoors";

  constructor(props: PropFactory, content: ContentBundle, scene: Scene) {
    this.props = props;
    this.content = content;
    this.scene = scene;
    this.interior = new TentInterior(this.props.model("tentInterior"));
  }

  public get seenIndoors(): boolean {
    return this.seenIndoorsState;
  }

  public get seenLocation(): string {
    return this.seenLocationState;
  }

  public mountTentInterior(): void {
    this.scene.add(this.interior.root);
  }

  public registerArea(adapter: AreaSceneAdapter): void {
    this.registeredAreas.set(adapter.id, adapter);
  }

  public unregisterArea(id: string): void {
    this.registeredAreas.delete(id);
  }

  public getTentRoot(): Group {
    return this.interior.root;
  }

  public getRoom(id: string): RoomInterior | undefined {
    return this.rooms.get(id);
  }

  public ensureRoom(id: string, kind: BuildingKind): RoomInterior {
    const existing = this.rooms.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const room = new RoomInterior(
      this.props.model(interiorKey(kind)),
      new Vector3(80 + (this.rooms.size + 1) * 24, 0, 40),
    );
    room.root.visible = false;
    this.scene.add(room.root);
    this.rooms.set(id, room);
    return room;
  }

  public ensureHouseRoom(): RoomInterior {
    if (this.houseRoom !== null) {
      return this.houseRoom;
    }
    const room = new RoomInterior(clayInterior(6, 4), new Vector3(80, 0, 48));
    room.root.visible = false;
    this.scene.add(room.root);
    this.houseRoom = room;
    return room;
  }

  public pruneRooms(liveIds: ReadonlySet<string>): void {
    for (const id of [...this.rooms.keys()]) {
      if (liveIds.has(id)) {
        continue;
      }
      this.rooms.get(id)?.root.removeFromParent();
      this.rooms.delete(id);
    }
  }

  public homeView(world: SimWorld | null): HomeAreaView {
    if (world?.home.kind === "house") {
      const room = this.ensureHouseRoom();
      return {
        root: room.root,
        bed: room.bed ?? room.spawn,
        exit: room.exitPoint,
        spawn: room.spawn,
        colliders: room.colliders,
      };
    }
    return {
      root: this.interior.root,
      bed: this.interior.bedStand,
      exit: this.interior.exitPoint,
      spawn: this.interior.spawn,
      colliders: this.interior.colliders,
    };
  }

  public resolveAdapter(world: SimWorld | null, location: string): AreaSceneAdapter | null {
    const registered = this.registeredAreas.get(location);
    if (registered !== undefined) {
      return registered;
    }
    if (location === "tent") {
      const home = this.homeView(world);
      return {
        id: "tent",
        root: home.root,
        spawnPoint: home.spawn,
        exitPoint: home.exit,
        setVisible: (visible: boolean): void => {
          home.root.visible = visible;
        },
        getColliders: (): readonly BoxCollider2D[] => home.colliders,
        hasCrossedExit: (playerPos: Vector3): boolean =>
          playerPos.z > home.exit.z + 0.22 && Math.abs(playerPos.x - home.exit.x) < 0.55,
      };
    }
    const room = this.rooms.get(location);
    if (room !== undefined) {
      return {
        id: location,
        root: room.root,
        spawnPoint: room.spawn,
        exitPoint: room.exitPoint,
        setVisible: (visible: boolean): void => {
          room.root.visible = visible;
        },
        getColliders: (): readonly BoxCollider2D[] => room.colliders,
        hasCrossedExit: (playerPos: Vector3): boolean => room.crossedOut(playerPos),
      };
    }
    return null;
  }

  public initLocationState(world: SimWorld, playerNode: Object3D, onEnterInside: () => void): void {
    this.seenLocationState = world.location;
    this.seenIndoorsState = world.indoors;
    if (world.indoors && world.location === "tent") {
      playerNode.position.copy(this.homeView(world).bed);
      this.applyVisibility(world, onEnterInside);
    } else if (world.indoors) {
      this.applyVisibility(world, onEnterInside);
    }
  }

  public applyVisibility(world: SimWorld | null, onEnterInside: () => void): void {
    const location = world?.location ?? "outdoors";
    const inside = location !== "outdoors";
    this.seenLocationState = location;
    this.seenIndoorsState = inside;

    for (const adapter of this.registeredAreas.values()) {
      adapter.setVisible(adapter.id === location);
    }

    const house = world?.home.kind === "house";
    this.interior.root.visible = location === "tent" && !house;
    if (this.houseRoom !== null) {
      this.houseRoom.root.visible = location === "tent" && house;
    }
    for (const [id, room] of this.rooms) {
      room.root.visible = id === location;
    }
    if (inside) {
      onEnterInside();
    }
  }

  public activeColliders(world: SimWorld | null): readonly BoxCollider2D[] {
    const location = world?.location ?? "outdoors";
    return this.resolveAdapter(world, location)?.getColliders() ?? [];
  }

  public movePlayer(
    world: SimWorld,
    playerNode: Object3D,
    pressedKeys: ReadonlySet<string>,
    deltaSec: number,
    onMoveInput?: () => void,
  ): boolean {
    let ix = 0;
    let iz = 0;
    if (pressedKeys.has("KeyW") || pressedKeys.has("ArrowUp")) iz -= 1;
    if (pressedKeys.has("KeyS") || pressedKeys.has("ArrowDown")) iz += 1;
    if (pressedKeys.has("KeyD") || pressedKeys.has("ArrowRight")) ix += 1;
    if (pressedKeys.has("KeyA") || pressedKeys.has("ArrowLeft")) ix -= 1;

    if (ix === 0 && iz === 0) {
      return false;
    }

    const len = Math.hypot(ix, iz);
    const nx = ix / len;
    const nz = iz / len;

    const colliders = this.activeColliders(world);
    const resolved = resolveCircleMove(
      playerNode.position.x,
      playerNode.position.z,
      nx * MOVE_SPEED * deltaSec,
      nz * MOVE_SPEED * deltaSec,
      PLAYER_RADIUS,
      colliders,
    );

    const moved =
      Math.hypot(resolved.x - playerNode.position.x, resolved.z - playerNode.position.z) > 0.0005;

    playerNode.position.x = resolved.x;
    playerNode.position.z = resolved.z;
    playerNode.rotation.set(0, Math.atan2(nx, nz), 0);
    onMoveInput?.();
    return moved;
  }

  public followCamera(
    world: SimWorld | null,
    playerNode: Object3D,
    camera: OrthographicCamera,
  ): void {
    const focus = playerNode.position.clone().add(new Vector3(0, 0.55, 0));
    const location = world?.location ?? "outdoors";
    const adapter = this.resolveAdapter(world, location);
    this.buildCamera.snapTo(focus, (target) => {
      adapter?.clampCameraFocus?.(target, camera.right, camera.top, CAMERA_PITCH_RAD);
    });
    this.applyCameraFocus(this.buildCamera.currentFocus, camera);
  }

  public updateCamera(
    world: SimWorld | null,
    playerNode: Object3D,
    camera: OrthographicCamera,
    layoutActive: boolean,
    pressedKeys: ReadonlySet<string>,
    deltaSec: number,
  ): void {
    const playerFocus = playerNode.position.clone().add(new Vector3(0, 0.55, 0));
    const location = world?.location ?? "outdoors";
    const indoors = location !== "outdoors";
    const adapter = this.resolveAdapter(world, location);
    let indoorCenter: Vector3 | undefined;
    if (indoors && layoutActive && adapter !== null) {
      adapter.root.updateWorldMatrix(true, true);
      const bounds = new Box3().setFromObject(adapter.root);
      if (!bounds.isEmpty()) {
        const center = bounds.getCenter(new Vector3());
        indoorCenter = new Vector3(center.x, 0.55, center.z);
      }
    }
    const focus = this.buildCamera.step({
      layoutActive,
      indoors,
      playerFocus,
      pressedKeys,
      deltaSec,
      clampFocus: (target) => {
        adapter?.clampCameraFocus?.(target, camera.right, camera.top, CAMERA_PITCH_RAD);
      },
      indoorCenter,
    });
    this.applyCameraFocus(focus, camera);
  }

  public ensurePlayerSafe(
    world: SimWorld,
    playerNode: Object3D,
    syncPoseToSim: () => void,
    preferredBuilding?: { readonly kind: BuildingKind; readonly anchor: Cell },
  ): boolean {
    if (world.location !== "outdoors") {
      return false;
    }
    const colliders = this.activeColliders(world);
    const preferredPoints: { readonly x: number; readonly z: number }[] = [];
    if (preferredBuilding !== undefined) {
      const def = this.content.buildings.find((entry) => entry.id === preferredBuilding.kind);
      if (def !== undefined) {
        const outside = doorOutsidePoint(def, preferredBuilding.anchor);
        preferredPoints.push({ x: outside.x, z: outside.z });
        const front = cellCenter(doorFrontCell(def, preferredBuilding.anchor));
        preferredPoints.push({ x: front.x, z: front.z });
      }
    }
    const safe = findSafeUnstuckPosition({
      x: playerNode.position.x,
      z: playerNode.position.z,
      radius: PLAYER_RADIUS,
      colliders,
      mapWidth: SimWorld.width,
      mapHeight: SimWorld.height,
      preferredPoints,
      isWalkableCell: (cx, cy) => world.isWalkable({ x: cx, y: cy }),
    });
    if (safe === null) {
      return false;
    }
    playerNode.position.x = safe.x;
    playerNode.position.z = safe.z;
    syncPoseToSim();
    return true;
  }

  private applyCameraFocus(focus: Vector3, camera: OrthographicCamera): void {
    const localZ = new Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
    camera.position.copy(focus).addScaledVector(localZ, 18);
    camera.updateMatrixWorld();
  }

  public doorUnder(world: SimWorld, pos: Vector3): DoorCandidate | null {
    const homeDef = this.content.buildings.find((entry) => entry.id === world.home.kind);
    if (homeDef !== undefined) {
      const tent = doorWorld(homeDef, world.home.anchor);
      if (Math.abs(pos.x - tent.x) < 0.34 && pos.z > tent.z - 0.45 && pos.z < tent.z + 0.48) {
        return { id: "tent", point: tent, entersNorthward: homeDef.depth === 1 };
      }
    }
    for (const site of world.buildings) {
      if (site.stage !== "built") {
        continue;
      }
      const def = this.content.buildings.find((entry) => entry.id === site.kind);
      if (def === undefined) {
        continue;
      }
      const point = doorWorld(def, site.anchor);
      if (Math.abs(pos.x - point.x) < 0.34 && pos.z > point.z - 0.45 && pos.z < point.z + 0.48) {
        return { id: site.id, point, entersNorthward: false };
      }
    }
    return null;
  }

  public tickDoor(world: SimWorld, playerNode: Object3D, hooks: DoorTickHooks): void {
    if (!hooks.shadeIdle || hooks.blockingWorld) {
      return;
    }
    const pos = playerNode.position;
    if (world.location === "outdoors") {
      const door = this.doorUnder(world, pos);
      if (door === null || !crossedIntoDoor(pos.x, pos.z, door.point, door.entersNorthward)) {
        if (door === null) {
          this.doorArmed = true;
        }
        return;
      }
      if (!this.doorArmed) {
        return;
      }
      this.doorArmed = false;
      hooks.onDoorTransition?.();
      hooks.shadeThen(() => {
        const entered = world.enterBuilding(door.id);
        if (!entered.ok) {
          hooks.showFailure(entered.reason);
          return;
        }
        this.placeJustInside(world, door.id, playerNode, hooks.syncPoseToSim, hooks.onEnterInside);
      });
      return;
    }

    const leaving = world.location;
    const adapter = this.resolveAdapter(world, leaving);
    const outward = adapter?.hasCrossedExit?.(pos) ?? false;
    if (!outward) {
      this.doorArmed = true;
      return;
    }
    if (!this.doorArmed) {
      return;
    }
    this.doorArmed = false;
    hooks.onDoorTransition?.();
    hooks.shadeThen(() => {
      if (!world.exitBuilding().ok) {
        return;
      }
      this.placeOutside(world, leaving, playerNode, hooks.syncPoseToSim, hooks.onEnterInside);
    });
  }

  public placeJustInside(
    world: SimWorld,
    id: string,
    playerNode: Object3D,
    syncPoseToSim: () => void,
    onEnterInside: () => void,
  ): void {
    if (id === "tent") {
      playerNode.position.copy(this.homeView(world).spawn);
    } else {
      const registered = this.registeredAreas.get(id);
      if (registered !== undefined) {
        playerNode.position.copy(registered.spawnPoint);
      } else {
        const site = world.buildings.find((entry) => entry.id === id);
        if (site !== undefined) {
          playerNode.position.copy(this.ensureRoom(site.id, site.kind).spawn);
        }
      }
    }
    playerNode.rotation.set(0, Math.PI, 0);
    syncPoseToSim();
    this.buildCamera.invalidate();
    this.applyVisibility(world, onEnterInside);
  }

  public placeOutside(
    world: SimWorld,
    location: string,
    playerNode: Object3D,
    syncPoseToSim: () => void,
    onEnterInside: () => void,
  ): void {
    if (location === "tent") {
      const homeDef = this.content.buildings.find((entry) => entry.id === world.home.kind);
      if (homeDef !== undefined) {
        playerNode.position.copy(doorOutsidePoint(homeDef, world.home.anchor));
      }
    } else {
      const site = world.buildings.find((entry) => entry.id === location);
      const def = this.content.buildings.find((entry) => entry.id === site?.kind);
      if (site !== undefined && def !== undefined) {
        playerNode.position.copy(doorOutsidePoint(def, site.anchor));
      }
    }
    playerNode.rotation.set(0, 0, 0);
    syncPoseToSim();
    this.buildCamera.invalidate();
    this.applyVisibility(world, onEnterInside);
  }

  public placeForLocation(
    world: SimWorld,
    location: string,
    playerNode: Object3D,
    syncPoseToSim: () => void,
    onEnterInside: () => void,
  ): void {
    if (location === "tent") {
      playerNode.position.copy(this.homeView(world).bed);
    } else if (location === "outdoors") {
      const homeDef = this.content.buildings.find((entry) => entry.id === world.home.kind);
      if (homeDef !== undefined) {
        playerNode.position.copy(doorOutsidePoint(homeDef, world.home.anchor));
      } else {
        playerNode.position.copy(cellCenter(SimWorld.tentDoorFront));
      }
    } else {
      const registered = this.registeredAreas.get(location);
      if (registered !== undefined) {
        playerNode.position.copy(registered.spawnPoint);
      } else {
        const site = world.buildings.find((entry) => entry.id === location);
        if (site !== undefined) {
          playerNode.position.copy(this.ensureRoom(site.id, site.kind).spawn);
        }
      }
    }
    playerNode.rotation.set(0, 0, 0);
    syncPoseToSim();
    this.applyVisibility(world, onEnterInside);
  }
}
