import { describe, expect, it } from "vitest";
import { RejectReason } from "../src/sim/index.js";
import { createOpenedWorld } from "./helpers.js";

describe("demolish and relocate", () => {
  it("removes a coop the next morning without refunding gold", () => {
    const world = createOpenedWorld();
    world.debug.addGold(50);
    expect(world.debug.placeBuilding("coop", { x: 16, y: 8 }).ok).toBe(true);
    const coop = world.buildings[0];
    if (coop === undefined) {
      throw new Error("missing coop");
    }
    world.debug.addHay(coop.id, 8);
    expect(world.beginDemolish("tent").reason).toBe(RejectReason.BadCell);
    expect(world.beginDemolish(coop.id).ok).toBe(true);
    expect(world.beginRelocate(coop.id, { x: 16, y: 12 }).reason).toBe(RejectReason.BadCell);
    const gold = world.gold;
    world.debug.sleepNow();
    expect(world.gold).toBe(gold);
    expect(world.buildings.some((site) => site.id === coop.id)).toBe(false);
    expect(world.hayCount(coop.id)).toBe(0);
  });

  it("moves a coop with its hay and can cancel from the sign", () => {
    const world = createOpenedWorld();
    expect(world.debug.placeBuilding("coop", { x: 16, y: 8 }).ok).toBe(true);
    const coop = world.buildings[0];
    if (coop === undefined) {
      throw new Error("missing coop");
    }
    world.debug.addHay(coop.id, 6);
    expect(world.beginRelocate(coop.id, { x: 16, y: 12 }).ok).toBe(true);
    expect(world.cancelJob(coop.id).ok).toBe(true);
    expect(world.buildings[0]?.anchor).toEqual({ x: 16, y: 8 });
    expect(world.beginRelocate(coop.id, { x: 16, y: 12 }).ok).toBe(true);
    world.debug.sleepNow();
    expect(world.buildings[0]).toMatchObject({
      id: coop.id,
      kind: "coop",
      anchor: { x: 16, y: 12 },
      job: "none",
    });
    expect(world.hayCount(coop.id)).toBe(6);
  });

  it("relocates the house and keeps the bin outside the new door", () => {
    const world = createOpenedWorld();
    expect(world.debug.placeHouse({ x: 4, y: 12 }).ok).toBe(true);
    expect(world.beginRelocate("tent", { x: 14, y: 14 }).ok).toBe(true);
    world.debug.finishBuildingJob("tent");
    expect(world.home).toMatchObject({ kind: "house", anchor: { x: 14, y: 14 }, job: "none" });
    expect(world.shippingCell()).toEqual({ x: 18, y: 16 });
  });
});
