import { describe, expect, it } from "vitest";
import { RejectReason } from "../src/sim/index.js";
import { createOpenedWorld, slotOf } from "./helpers.js";

describe("furniture grid", () => {
  it("places a chair on an open floor cell and refuses the door and bed", () => {
    const world = createOpenedWorld();
    world.debug.setIndoors(true);
    expect(world.debug.giveItem("wood_chair", 1)).toBe(true);
    world.selectSlot(slotOf(world, "wood_chair"));
    expect(world.placeFurniture("floor", 1, 0).reason).toBe(RejectReason.BadCell);
    expect(world.placeFurniture("floor", 1, 2).reason).toBe(RejectReason.BadCell);
    const chairSlot = slotOf(world, "wood_chair");
    expect(world.placeFurniture("floor", 0, 0).ok).toBe(true);
    expect(world.furnitureIn("tent")).toEqual([
      { buildingId: "tent", plane: "floor", x: 0, y: 0, itemId: "wood_chair" },
    ]);
    expect(world.count("wood_chair")).toBe(0);
    world.selectSlot(chairSlot);
    expect(world.takeFurniture("floor", 0, 0).ok).toBe(true);
    expect(world.count("wood_chair")).toBe(1);
    expect(world.furnitureIn("tent")).toHaveLength(0);
  });

  it("keeps wall hangings on walls and moves a lost wall piece onto the floor", () => {
    const world = createOpenedWorld();
    world.debug.setIndoors(true);
    expect(world.debug.giveItem("wall_lamp", 2)).toBe(true);
    world.selectSlot(slotOf(world, "wall_lamp"));
    expect(world.placeFurniture("wall", 1, 1).reason).toBe(RejectReason.BadCell);
    expect(world.placeFurniture("wall", 0, 0).ok).toBe(true);
    expect(world.placeFurniture("wall", 3, 1).ok).toBe(true);
    world.debug.addGold(1000);
    world.debug.setIndoors(false);
    expect(world.orderHouseUpgrade({ x: 4, y: 12 }).ok).toBe(true);
    world.debug.sleepNow();
    const pieces = world.furnitureIn("tent");
    expect(pieces).toContainEqual({
      buildingId: "tent",
      plane: "wall",
      x: 0,
      y: 0,
      itemId: "wall_lamp",
    });
    expect(pieces).toContainEqual({
      buildingId: "tent",
      plane: "floor",
      x: 3,
      y: 1,
      itemId: "wall_lamp",
    });
  });

  it("deletes furniture when the building is demolished and keeps it when moved", () => {
    const world = createOpenedWorld();
    expect(world.debug.placeBuilding("coop", { x: 16, y: 8 }).ok).toBe(true);
    const coop = world.buildings[0];
    if (coop === undefined) {
      throw new Error("missing coop");
    }
    world.syncPose({ x: 17.2, z: 9.2, yaw: 0 });
    expect(world.enterBuilding(coop.id).ok).toBe(true);
    expect(world.debug.giveItem("wood_table", 1)).toBe(true);
    world.selectSlot(slotOf(world, "wood_table"));
    expect(world.placeFurniture("floor", 1, 1).ok).toBe(true);
    world.exitBuilding();
    expect(world.beginRelocate(coop.id, { x: 16, y: 12 }).ok).toBe(true);
    world.debug.finishBuildingJob(coop.id);
    expect(world.furnitureIn(coop.id)).toEqual([
      { buildingId: coop.id, plane: "floor", x: 1, y: 1, itemId: "wood_table" },
    ]);
    expect(world.beginDemolish(coop.id).ok).toBe(true);
    world.debug.finishBuildingJob(coop.id);
    expect(world.furnitureIn(coop.id)).toHaveLength(0);
  });
});
