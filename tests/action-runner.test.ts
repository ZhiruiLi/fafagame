import { describe, expect, it } from "vitest";
import { loadDefaultContent } from "../src/content/index.js";
import { RejectReason, SimWorld, areaKindOf, doorCell } from "../src/sim/index.js";
import {
  BOAT_CELL,
  BUSHES,
  FISHING_CELL,
  MAP_HEIGHT,
  MAP_WIDTH,
  SHIPPING_CELL,
  TENT_CELL,
  TENT_DOOR_FRONT,
} from "../src/sim/island-map.js";
import { MemorySaveStorage, createOpenedWorld, slotOf } from "./helpers.js";

function advanceToMinutesBeforeMidnight(world: SimWorld, minutesLeft: number): void {
  const { dayMinutes, minutesPerRealSecond } = loadDefaultContent().balance;
  const target = dayMinutes - minutesLeft;
  const delta = target - world.timeMinutes;
  world.advanceClock(delta / minutesPerRealSecond);
  expect(world.timeMinutes).toBe(target);
}

describe("action runner and area seam", () => {
  it("maps outdoor and indoor locations consistently via areaKindOf and SimWorld.areaKind", () => {
    expect(areaKindOf("outdoors")).toBe("outdoor");
    expect(areaKindOf("tent")).toBe("indoor");
    expect(areaKindOf("b-1")).toBe("indoor");

    const world = createOpenedWorld();
    expect(world.indoors).toBe(false);
    expect(world.areaKind).toBe("outdoor");

    world.syncPose({ x: 4.5, z: 6.5, yaw: 0 });
    expect(world.enterTent().ok).toBe(true);
    expect(world.indoors).toBe(true);
    expect(world.areaKind).toBe("indoor");

    expect(world.exitTent().ok).toBe(true);
    expect(world.indoors).toBe(false);
    expect(world.areaKind).toBe("outdoor");
  });

  it("shares a single island-map source of truth with SimWorld static constants", () => {
    expect(SimWorld.width).toBe(MAP_WIDTH);
    expect(SimWorld.height).toBe(MAP_HEIGHT);
    expect(SimWorld.fishingCell).toBe(FISHING_CELL);
    expect(SimWorld.boatCell).toBe(BOAT_CELL);
    expect(SimWorld.tentCell).toBe(TENT_CELL);
    expect(SimWorld.tentDoorFront).toBe(TENT_DOOR_FRONT);
    expect(SimWorld.shippingCell).toBe(SHIPPING_CELL);
    expect(SimWorld.bushes).toBe(BUSHES);
  });

  it("preserves DayEnded ok=true for work (till) and pickShell at 24:00", () => {
    const world = createOpenedWorld();
    advanceToMinutesBeforeMidnight(world, 5);

    world.selectSlot(slotOf(world, "hoe"));
    world.syncPose({ x: 7.5, z: 8.5, yaw: 0 });
    const tillResult = world.till({ x: 8, y: 8 });
    expect(tillResult.ok).toBe(true);
    expect(world.lastReject).toBe(RejectReason.DayEnded);
    expect(world.day).toBe(2);

    world.exitTent();
    world.debug.clearShells();
    const shellCell = { x: 2, y: 3 };
    expect(world.debug.placeShell(shellCell, "shell_scallop")).toBe(true);
    advanceToMinutesBeforeMidnight(world, 5);
    world.syncPose({ x: 2.5, z: 4.5, yaw: 0 });
    const pickResult = world.pickShell(shellCell);
    expect(pickResult.ok).toBe(true);
    expect(world.lastReject).toBe(RejectReason.DayEnded);
    expect(world.day).toBe(3);
  });

  it("preserves DayEnded ok=false for beginFishing and greenhouse workPlot at 24:00", () => {
    const world = createOpenedWorld();
    expect(world.debug.giveItem("fishing_rod", 1)).toBe(true);
    world.selectSlot(slotOf(world, "fishing_rod"));
    world.syncPose({ x: 10.5, z: 3.5, yaw: 0 });
    advanceToMinutesBeforeMidnight(world, 15);

    const fishResult = world.beginFishing(SimWorld.fishingCell);
    expect(fishResult.ok).toBe(false);
    expect(fishResult.reason).toBe(RejectReason.DayEnded);
    expect(world.isFishing).toBe(false);
    expect(world.day).toBe(2);

    world.exitTent();
    const anchor = { x: 15, y: 8 };
    expect(world.debug.placeBuilding("greenhouse", anchor).ok).toBe(true);
    const gh = world.buildings.find((site) => site.kind === "greenhouse");
    expect(gh).toBeDefined();
    if (gh === undefined) {
      return;
    }
    const ghDef = loadDefaultContent().buildings.find((entry) => entry.id === "greenhouse");
    expect(ghDef).toBeDefined();
    if (ghDef === undefined) {
      return;
    }
    const door = doorCell(ghDef, anchor);
    world.syncPose({ x: door.x + 0.5, z: door.y + 0.5, yaw: 0 });
    expect(world.enterBuilding(gh.id).ok).toBe(true);
    world.selectSlot(slotOf(world, "hoe"));
    advanceToMinutesBeforeMidnight(world, 5);
    const plotResult = world.useInteriorCell({ x: 0, y: 0 });
    expect(plotResult.ok).toBe(false);
    expect(plotResult.reason).toBe(RejectReason.DayEnded);
    expect(world.day).toBe(3);
  });

  it("cleans up fishing state on faint and rolls back morning commit on save failure", () => {
    const storage = new MemorySaveStorage();
    const world = createOpenedWorld(storage);
    expect(world.debug.giveItem("fishing_rod", 1)).toBe(true);
    world.selectSlot(slotOf(world, "fishing_rod"));
    world.syncPose({ x: 10.5, z: 3.5, yaw: 0 });

    world.debug.setStamina(world.costs.fish);
    storage.failWrites = true;
    const failedFaint = world.beginFishing(SimWorld.fishingCell);
    expect(failedFaint.ok).toBe(false);
    expect(failedFaint.reason).toBe(RejectReason.SaveFailed);
    expect(world.isFishing).toBe(false);
    expect(world.faintHintSeen).toBe(false);
    expect(world.day).toBe(1);

    storage.failWrites = false;
    world.debug.setStamina(world.costs.fish);
    const okFaint = world.beginFishing(SimWorld.fishingCell);
    expect(okFaint.ok).toBe(true);
    expect(okFaint.fainted).toBe(true);
    expect(okFaint.firstFaint).toBe(true);
    expect(world.isFishing).toBe(false);
    expect(world.faintHintSeen).toBe(true);
    expect(world.day).toBe(2);
  });
});
