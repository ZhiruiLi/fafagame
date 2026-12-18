import { readFileSync } from "node:fs";
import {
  Box3,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { parseBuildings, type BuildingDef, type BuildingKind } from "../src/sim/buildings.js";
import { SimWorld } from "../src/sim/index.js";
import { BUILD_CAMERA_PAN_SPEED, BuildCameraController } from "../src/view/build-camera.js";
import {
  INTERIOR_SOUTH_WALL_HEIGHT,
  RoomInterior,
  clayInterior,
  doorOutsidePoint,
  footprintBlockers,
  replaceInteriorExitWithCutaway,
} from "../src/view/building-scene.js";
import {
  boxFromCenter,
  findSafeUnstuckPosition,
  overlapsAnyCollider,
  resolveCircleMove,
} from "../src/view/collision.js";
import { clampOutdoorCameraFocus } from "../src/view/forest-details.js";
import { TentInterior } from "../src/view/tent-interior.js";
import {
  CAMERA_ORTHO_SIZE,
  CAMERA_PITCH_RAD,
  PLAYER_RADIUS,
  cellCenter,
  raycastPointerCell,
} from "../src/view/world-coords.js";

const catalogue = parseBuildings(
  JSON.parse(readFileSync(new URL("../src/content/buildings.json", import.meta.url), "utf8")),
);

function building(kind: BuildingKind): BuildingDef {
  const found = catalogue.find((entry) => entry.id === kind);
  if (found === undefined) {
    throw new Error(kind);
  }
  return found;
}

describe("build mode camera controller", () => {
  const halfH = CAMERA_ORTHO_SIZE * 0.5;
  const halfW = halfH * (16 / 9);
  const clampOutdoor = (focus: Vector3): void => {
    const clamped = clampOutdoorCameraFocus(
      focus.x,
      focus.z,
      halfW,
      halfH,
      CAMERA_PITCH_RAD,
      focus.y,
    );
    focus.x = clamped.x;
    focus.z = clamped.z;
  };

  it("inherits current focus without jumping, pans with WASD/Arrows at 7.5 m/s, and clamps to outdoor bounds", () => {
    const ctrl = new BuildCameraController();
    const playerFocus = new Vector3(14, 0.55, 11.5);

    const beforeEnter = ctrl.step({
      layoutActive: false,
      indoors: false,
      playerFocus,
      pressedKeys: new Set(),
      deltaSec: 0.016,
      clampFocus: clampOutdoor,
    });
    expect(beforeEnter.x).toBeCloseTo(14, 5);
    expect(beforeEnter.z).toBeCloseTo(11.5, 5);

    // Entering layout mode with no keys keeps the exact current camera focus.
    const onEnter = ctrl.step({
      layoutActive: true,
      indoors: false,
      playerFocus,
      pressedKeys: new Set(),
      deltaSec: 0.016,
      clampFocus: clampOutdoor,
    });
    expect(onEnter.x).toBeCloseTo(beforeEnter.x, 5);
    expect(onEnter.z).toBeCloseTo(beforeEnter.z, 5);

    // Holding KeyD pans east at BUILD_CAMERA_PAN_SPEED without mutating playerFocus.
    const pannedEast = ctrl.step({
      layoutActive: true,
      indoors: false,
      playerFocus,
      pressedKeys: new Set(["KeyD"]),
      deltaSec: 0.2,
      clampFocus: clampOutdoor,
    });
    expect(pannedEast.x).toBeCloseTo(14 + BUILD_CAMERA_PAN_SPEED * 0.2, 4);
    expect(pannedEast.z).toBeCloseTo(11.5, 4);
    expect(playerFocus.x).toBe(14);
    expect(playerFocus.z).toBe(11.5);

    // Holding ArrowLeft + ArrowUp far past NW edge clamps strictly via clampOutdoorCameraFocus.
    let nwFocus = pannedEast;
    for (let i = 0; i < 60; i += 1) {
      nwFocus = ctrl.step({
        layoutActive: true,
        indoors: false,
        playerFocus,
        pressedKeys: new Set(["ArrowLeft", "ArrowUp"]),
        deltaSec: 0.1,
        clampFocus: clampOutdoor,
      });
    }
    const expectedNw = clampOutdoorCameraFocus(0, 0, halfW, halfH, CAMERA_PITCH_RAD, 0.55);
    expect(nwFocus.x).toBeCloseTo(expectedNw.x, 4);
    expect(nwFocus.z).toBeCloseTo(expectedNw.z, 4);

    // Holding KeyD + KeyS far past SE edge clamps strictly as well.
    let seFocus = nwFocus;
    for (let i = 0; i < 60; i += 1) {
      seFocus = ctrl.step({
        layoutActive: true,
        indoors: false,
        playerFocus,
        pressedKeys: new Set(["KeyD", "KeyS"]),
        deltaSec: 0.1,
        clampFocus: clampOutdoor,
      });
    }
    const expectedSe = clampOutdoorCameraFocus(
      SimWorld.width,
      SimWorld.height,
      halfW,
      halfH,
      CAMERA_PITCH_RAD,
      0.55,
    );
    expect(seFocus.x).toBeCloseTo(expectedSe.x, 4);
    expect(seFocus.z).toBeCloseTo(expectedSe.z, 4);
  });

  it("smoothly eases camera focus back to the player upon exiting layout mode", () => {
    const ctrl = new BuildCameraController();
    const playerFocus = new Vector3(14, 0.55, 11.5);
    ctrl.snapTo(playerFocus, clampOutdoor);

    // Pan east in layout mode.
    const farFocus = ctrl.step({
      layoutActive: true,
      indoors: false,
      playerFocus,
      pressedKeys: new Set(["KeyD"]),
      deltaSec: 0.6,
      clampFocus: clampOutdoor,
    });
    expect(farFocus.x).toBeGreaterThan(17);

    // Exiting layout mode should transition smoothly, not snap on frame 1.
    const firstReturnFrame = ctrl.step({
      layoutActive: false,
      indoors: false,
      playerFocus,
      pressedKeys: new Set(),
      deltaSec: 0.05,
      clampFocus: clampOutdoor,
    });
    expect(ctrl.isReturning).toBe(true);
    expect(firstReturnFrame.x).toBeLessThan(farFocus.x);
    expect(firstReturnFrame.x).toBeGreaterThan(playerFocus.x + 0.5);

    // After sufficient time it settles back to the player focus.
    let settled = firstReturnFrame;
    for (let i = 0; i < 60; i += 1) {
      settled = ctrl.step({
        layoutActive: false,
        indoors: false,
        playerFocus,
        pressedKeys: new Set(),
        deltaSec: 0.05,
        clampFocus: clampOutdoor,
      });
    }
    expect(ctrl.isReturning).toBe(false);
    expect(settled.x).toBeCloseTo(playerFocus.x, 3);
    expect(settled.z).toBeCloseTo(playerFocus.z, 3);
  });

  it("recalculates hovered world cell while panning even when pointer coordinates stay fixed", () => {
    const camera = new OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.5, 160);
    camera.rotation.order = "YXZ";
    camera.rotation.set(CAMERA_PITCH_RAD, 0, 0);
    camera.updateProjectionMatrix();

    const applyFocus = (focus: Vector3): void => {
      const localZ = new Vector3(0, 0, 1).applyQuaternion(camera.quaternion);
      camera.position.copy(focus).addScaledVector(localZ, 18);
      camera.updateMatrixWorld();
    };

    const ctrl = new BuildCameraController();
    const playerFocus = new Vector3(14, 0.55, 11.5);
    const startFocus = ctrl.step({
      layoutActive: true,
      indoors: false,
      playerFocus,
      pressedKeys: new Set(),
      deltaSec: 0.016,
      clampFocus: clampOutdoor,
    });
    applyFocus(startFocus);
    const cellBefore = raycastPointerCell(640, 360, 1280, 720, camera);
    expect(cellBefore).not.toBeNull();

    const movedFocus = ctrl.step({
      layoutActive: true,
      indoors: false,
      playerFocus,
      pressedKeys: new Set(["KeyD"]),
      deltaSec: 0.4,
      clampFocus: clampOutdoor,
    });
    applyFocus(movedFocus);
    const cellAfter = raycastPointerCell(640, 360, 1280, 720, camera);
    expect(cellAfter).not.toBeNull();
    expect((cellAfter?.x ?? 0) - (cellBefore?.x ?? 0)).toBeGreaterThanOrEqual(2);
  });

  it("keeps indoor layout camera gently centered without large panning", () => {
    const ctrl = new BuildCameraController();
    const roomCenter = new Vector3(80, 0.55, 8);
    const playerFocus = new Vector3(80.6, 0.55, 8.8);
    ctrl.snapTo(playerFocus);

    const next = ctrl.step({
      layoutActive: true,
      indoors: true,
      playerFocus,
      pressedKeys: new Set(["KeyD", "KeyS"]),
      deltaSec: 0.5,
      clampFocus: () => undefined,
      indoorCenter: roomCenter,
    });
    expect(Math.abs(next.x - roomCenter.x)).toBeLessThanOrEqual(1.2);
    expect(Math.abs(next.z - roomCenter.z)).toBeLessThanOrEqual(1.2);
  });
});

describe("building placement unstuck safety", () => {
  it("returns null when player is not overlapping any collider", () => {
    const coop = building("coop");
    const anchor = { x: 14, y: 8 };
    const colliders = footprintBlockers(coop, anchor, false);
    const outside = doorOutsidePoint(coop, anchor);

    const result = findSafeUnstuckPosition({
      x: outside.x,
      z: outside.z,
      radius: PLAYER_RADIUS,
      colliders,
      mapWidth: SimWorld.width,
      mapHeight: SimWorld.height,
    });
    expect(result).toBeNull();
  });

  it("moves overlapped player to the placed building door front when clear", () => {
    const coop = building("coop");
    const anchor = { x: 14, y: 8 };
    const colliders = footprintBlockers(coop, anchor, false);
    const trapped = cellCenter({ x: 15, y: 8 });
    const doorFront = doorOutsidePoint(coop, anchor);

    expect(overlapsAnyCollider(trapped.x, trapped.z, PLAYER_RADIUS, colliders)).toBe(true);

    const safe = findSafeUnstuckPosition({
      x: trapped.x,
      z: trapped.z,
      radius: PLAYER_RADIUS,
      colliders,
      mapWidth: SimWorld.width,
      mapHeight: SimWorld.height,
      preferredPoints: [{ x: doorFront.x, z: doorFront.z }],
    });
    expect(safe).not.toBeNull();
    expect(safe?.x).toBeCloseTo(doorFront.x, 4);
    expect(safe?.z).toBeCloseTo(doorFront.z, 4);
    expect(overlapsAnyCollider(safe?.x ?? 0, safe?.z ?? 0, PLAYER_RADIUS, colliders)).toBe(false);
  });

  it("falls back to nearest legal open cell when door front is also blocked", () => {
    const coop = building("coop");
    const anchor = { x: 14, y: 8 };
    const doorFront = doorOutsidePoint(coop, anchor);
    const colliders = [
      ...footprintBlockers(coop, anchor, false),
      boxFromCenter(doorFront.x, doorFront.z, 0.92, 0.92),
    ];
    const trapped = cellCenter({ x: 15, y: 8 });

    const safe = findSafeUnstuckPosition({
      x: trapped.x,
      z: trapped.z,
      radius: PLAYER_RADIUS,
      colliders,
      mapWidth: SimWorld.width,
      mapHeight: SimWorld.height,
      preferredPoints: [{ x: doorFront.x, z: doorFront.z }],
      isWalkableCell: (cx, cy) => cy >= 3 && cx >= 2 && cx < SimWorld.width - 2,
    });
    expect(safe).not.toBeNull();
    expect(overlapsAnyCollider(safe?.x ?? 0, safe?.z ?? 0, PLAYER_RADIUS, colliders)).toBe(false);
  });
});

describe("interior south cutaway exit", () => {
  it("builds clayInterior with low cutaway south walls, no tall doorframe, and working south exit", () => {
    const model = clayInterior(6, 4);
    const exitNode = model.getObjectByName("Exit");
    expect(exitNode).toBeDefined();

    model.updateWorldMatrix(true, true);
    const exitBounds = new Box3().setFromObject(exitNode ?? model);
    expect(exitBounds.max.y).toBeLessThanOrEqual(INTERIOR_SOUTH_WALL_HEIGHT + 0.01);

    const threshold = model.getObjectByName("ExitThreshold");
    expect(threshold).toBeDefined();
    const thresholdBounds = new Box3().setFromObject(threshold ?? model);
    expect(thresholdBounds.max.y).toBeLessThanOrEqual(0.14);

    const room = new RoomInterior(model, new Vector3(80, 0, 48));
    // Walking straight south from spawn through the cutaway gap crosses out cleanly.
    let x = room.spawn.x;
    let z = room.spawn.z;
    let exited = false;
    for (let i = 0; i < 60; i += 1) {
      const next = resolveCircleMove(x, z, 0, 0.05, PLAYER_RADIUS, room.colliders);
      x = next.x;
      z = next.z;
      if (room.crossedOut(new Vector3(x, 0, z))) {
        exited = true;
        break;
      }
    }
    expect(exited).toBe(true);

    // Walking south into the solid south-west wall is blocked by its collider.
    let wallX = room.spawn.x - 1.5;
    let wallZ = room.spawn.z;
    for (let i = 0; i < 60; i += 1) {
      const next = resolveCircleMove(wallX, wallZ, 0, 0.05, PLAYER_RADIUS, room.colliders);
      wallX = next.x;
      wallZ = next.z;
    }
    expect(room.crossedOut(new Vector3(wallX, 0, wallZ))).toBe(false);
    expect(wallZ).toBeLessThan(room.exitPoint.z + 0.5);
  });

  it("replaces tall GLB Exit doorframe meshes with flush cutaway trim and floor threshold", () => {
    const mockGlb = new Group();
    const body = new Mesh(
      new BoxGeometry(4.4, 0.74, 3.6),
      new MeshStandardMaterial({ color: "#D9C3A3" }),
    );
    body.name = "Body";
    body.position.set(0, 0.37, 0);
    mockGlb.add(body);

    const tallDarkDoor = new Mesh(
      new BoxGeometry(1.22, 1.53, 0.83),
      new MeshStandardMaterial({ color: "#1A1412" }),
    );
    tallDarkDoor.name = "Exit";
    tallDarkDoor.position.set(0, 0.765, 1.375);
    mockGlb.add(tallDarkDoor);

    replaceInteriorExitWithCutaway(mockGlb);

    const replaced = mockGlb.getObjectByName("Exit");
    expect(replaced).toBeDefined();
    expect(replaced).not.toBe(tallDarkDoor);

    mockGlb.updateWorldMatrix(true, true);
    const bounds = new Box3().setFromObject(replaced ?? mockGlb);
    expect(bounds.max.y).toBeLessThanOrEqual(INTERIOR_SOUTH_WALL_HEIGHT + 0.01);
    expect((bounds.min.x + bounds.max.x) * 0.5).toBeCloseTo(0, 3);

    // TentInterior also runs cutaway replacement safely without re-breaking exit/colliders.
    const tentModel = mockGlb.clone(true);
    const tent = new TentInterior(tentModel);
    expect(tent.root.getObjectByName("ExitThreshold")).toBeDefined();
    expect(tent.root.getObjectByName("ExitTrimWest")).toBeDefined();
    expect(tent.root.getObjectByName("ExitTrimEast")).toBeDefined();
  });

  it("enforces identical low south cutaway exits and colliders across all 5 interior classes", () => {
    const buildMockInterior = (width: number, depth: number): Group => {
      const root = new Group();
      const body = new Mesh(
        new BoxGeometry(width, 1.7, depth),
        new MeshStandardMaterial({ color: "#D9C3A3" }),
      );
      body.name = "Body";
      body.position.set(0, 0.85, 0);
      root.add(body);

      const tallDoor = new Mesh(
        new BoxGeometry(1.22, 1.53, 0.83),
        new MeshStandardMaterial({ color: "#1A1412" }),
      );
      tallDoor.name = "Exit";
      tallDoor.position.set(0, 0.765, depth * 0.5 - 0.42);
      root.add(tallDoor);
      return root;
    };

    const assertCutawayGeometry = (root: Group): void => {
      root.updateWorldMatrix(true, true);
      const exitNode = root.getObjectByName("Exit");
      expect(exitNode).toBeDefined();
      expect(exitNode?.userData["cutawayExit"]).toBe(true);

      const exitBounds = new Box3().setFromObject(exitNode ?? root);
      expect(exitBounds.max.y).toBeLessThanOrEqual(INTERIOR_SOUTH_WALL_HEIGHT + 0.01);

      const trimWest = root.getObjectByName("ExitTrimWest");
      const trimEast = root.getObjectByName("ExitTrimEast");
      expect(trimWest).toBeDefined();
      expect(trimEast).toBeDefined();
      expect(new Box3().setFromObject(trimWest ?? root).max.y).toBeCloseTo(
        INTERIOR_SOUTH_WALL_HEIGHT,
        2,
      );
      expect(new Box3().setFromObject(trimEast ?? root).max.y).toBeCloseTo(
        INTERIOR_SOUTH_WALL_HEIGHT,
        2,
      );

      const threshold = root.getObjectByName("ExitThreshold");
      const welcomeMat = root.getObjectByName("ExitMat");
      const matInlay = root.getObjectByName("ExitMatInlay");
      expect(threshold).toBeDefined();
      expect(welcomeMat).toBeDefined();
      expect(matInlay).toBeDefined();
      expect(new Box3().setFromObject(threshold ?? root).max.y).toBeLessThanOrEqual(0.14);
    };

    // 1. TentInterior (tent)
    const tent = new TentInterior(buildMockInterior(4.4, 3.6));
    assertCutawayGeometry(tent.root);
    const tentCrossedOut = (pos: Vector3): boolean =>
      pos.z > tent.exitPoint.z + 0.22 && Math.abs(pos.x - tent.exitPoint.x) < 0.55;
    {
      let x = tent.spawn.x;
      let z = tent.spawn.z;
      let exited = false;
      for (let i = 0; i < 60; i += 1) {
        const next = resolveCircleMove(x, z, 0, 0.05, PLAYER_RADIUS, tent.colliders);
        x = next.x;
        z = next.z;
        if (tentCrossedOut(new Vector3(x, 0, z))) {
          exited = true;
          break;
        }
      }
      expect(exited).toBe(true);

      for (const side of [-1.4, 1.4]) {
        let wx = tent.spawn.x + side;
        let wz = tent.spawn.z;
        for (let i = 0; i < 60; i += 1) {
          const next = resolveCircleMove(wx, wz, 0, 0.05, PLAYER_RADIUS, tent.colliders);
          wx = next.x;
          wz = next.z;
        }
        expect(tentCrossedOut(new Vector3(wx, 0, wz))).toBe(false);
      }
    }

    // 2..5. House (clayInterior), Coop, Barn, Greenhouse (all RoomInterior)
    const roomCases: readonly { readonly name: string; readonly room: RoomInterior }[] = [
      { name: "house", room: new RoomInterior(clayInterior(6, 4), new Vector3(80, 0, 48)) },
      {
        name: "coop",
        room: new RoomInterior(buildMockInterior(4.5, 4.2), new Vector3(104, 0, 40)),
      },
      {
        name: "barn",
        room: new RoomInterior(buildMockInterior(5.4, 4.7), new Vector3(128, 0, 40)),
      },
      {
        name: "greenhouse",
        room: new RoomInterior(buildMockInterior(5.4, 5.4), new Vector3(152, 0, 40)),
      },
    ];

    for (const { room } of roomCases) {
      assertCutawayGeometry(room.root);

      let x = room.spawn.x;
      let z = room.spawn.z;
      let exited = false;
      for (let i = 0; i < 60; i += 1) {
        const next = resolveCircleMove(x, z, 0, 0.05, PLAYER_RADIUS, room.colliders);
        x = next.x;
        z = next.z;
        if (room.crossedOut(new Vector3(x, 0, z))) {
          exited = true;
          break;
        }
      }
      expect(exited).toBe(true);

      for (const side of [-1.4, 1.4]) {
        let wx = room.spawn.x + side;
        let wz = room.spawn.z;
        for (let i = 0; i < 60; i += 1) {
          const next = resolveCircleMove(wx, wz, 0, 0.05, PLAYER_RADIUS, room.colliders);
          wx = next.x;
          wz = next.z;
        }
        expect(room.crossedOut(new Vector3(wx, 0, wz))).toBe(false);
        expect(wz).toBeLessThan(room.exitPoint.z + 0.5);
      }
    }
  });
});
