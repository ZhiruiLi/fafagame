import { describe, expect, it } from "vitest";
import { RejectReason, SimWorld } from "../src/sim/index.js";
import { createOpenedWorld, slotOf } from "./helpers.js";

describe("stardew farm systems", () => {
  it("blocks an out-of-season seed outdoors and allows it in the greenhouse", () => {
    const world = createOpenedWorld();
    expect(world.debug.placeBuilding("greenhouse", { x: 18, y: 14 }).ok).toBe(true);
    const greenhouse = world.buildings[0];
    if (greenhouse === undefined) {
      throw new Error("missing greenhouse");
    }
    world.syncPose({ x: greenhouse.anchor.x + 1.5, z: greenhouse.anchor.y + 2.5, yaw: 0 });
    expect(world.enterBuilding(greenhouse.id).ok).toBe(true);
    world.debug.giveItem("melon_seed", 2);
    world.debug.giveItem("hoe", 1);
    expect(world.selectSlot(slotOf(world, "hoe")).ok).toBe(true);
    expect(world.useInteriorCell({ x: 1, y: 1 }).ok).toBe(true);
    expect(world.selectSlot(slotOf(world, "melon_seed")).ok).toBe(true);
    expect(world.useInteriorCell({ x: 1, y: 1 }).ok).toBe(true);
    expect(world.interiorPlot({ x: 1, y: 1 })?.hasCrop).toBe(true);

    world.syncPose({ x: 7.5, z: 8.5, yaw: 0 });
    expect(world.selectSlot(slotOf(world, "hoe")).ok).toBe(true);
    expect(world.till({ x: 8, y: 8 }).ok).toBe(true);
    expect(world.selectSlot(slotOf(world, "melon_seed")).ok).toBe(true);
    expect(world.plant({ x: 8, y: 8 }).reason).toBe(RejectReason.OutOfSeason);

    world.debug.setDay(29);
    expect(world.seasonId).toBe("summer");
    expect(world.plant({ x: 8, y: 8 }).ok).toBe(true);
  });

  it("waters a neighboring tilled tile from a sprinkler overnight", () => {
    const world = createOpenedWorld();
    world.debug.giveItem("sprinkler_basic", 1);
    expect(world.till({ x: 8, y: 8 }).ok).toBe(true);
    expect(world.till({ x: 8, y: 9 }).ok).toBe(true);
    expect(world.selectSlot(slotOf(world, "sprinkler_basic")).ok).toBe(true);
    expect(world.placeSprinkler({ x: 8, y: 8 }).ok).toBe(true);
    world.debug.sleepNow();
    expect(world.isWatered({ x: 8, y: 9 })).toBe(true);
    expect(world.isWatered({ x: 8, y: 8 })).toBe(false);
  });

  it("refuses to water with an empty can and refills at the pond", () => {
    const world = createOpenedWorld();
    world.debugSetWatering(0);
    expect(world.selectSlot(slotOf(world, "watering_can")).ok).toBe(true);
    expect(world.water({ x: 8, y: 8 }).reason).toBe(RejectReason.EmptyCan);
    expect(world.refillCan({ x: 7, y: 7 }).ok).toBe(true);
    expect(world.wateringLeft).toBe(40);
  });

  it("collects an egg after three fed nights", () => {
    const world = createOpenedWorld();
    world.debugSetRandom(() => 0);
    expect(world.debug.placeBuilding("coop", { x: 16, y: 8 }).ok).toBe(true);
    const coop = world.buildings[0];
    if (coop === undefined) {
      throw new Error("missing coop");
    }
    world.debug.giveItem("chicken", 1);
    world.debug.addHay(coop.id, 4);
    world.syncPose({ x: coop.anchor.x + 1.5, z: coop.anchor.y + 1.5, yaw: 0 });
    expect(world.enterBuilding(coop.id).ok).toBe(true);
    expect(world.selectSlot(slotOf(world, "chicken")).ok).toBe(true);
    expect(world.useInteriorCell({ x: 1, y: 1 }).ok).toBe(true);
    world.debug.sleepNow();
    world.debug.sleepNow();
    world.debug.sleepNow();
    world.debug.setIndoors(false);
    world.syncPose({ x: coop.anchor.x + 1.5, z: coop.anchor.y + 1.5, yaw: 0 });
    expect(world.enterBuilding(coop.id).ok).toBe(true);
    expect(world.useInteriorCell({ x: 0, y: 1 }).ok).toBe(true);
    expect(world.count("egg")).toBe(1);
  });

  it("pays the shipping bin on Monday, Wednesday, and Friday mornings", () => {
    const world = createOpenedWorld();
    world.debug.giveItem("taro", 1);
    world.syncPose({ x: 5.5, z: 5.5, yaw: 0 });
    expect(world.selectSlot(slotOf(world, "taro")).ok).toBe(true);
    expect(world.shipHeld(SimWorld.shippingCell).ok).toBe(true);
    world.debug.sleepNow();
    expect(world.day).toBe(2);
    expect(world.weekdayLabel).toBe("星期一");
    expect(world.gold).toBe(60);

    expect(world.debug.giveItem("taro", 1)).toBe(true);
    expect(world.selectSlot(slotOf(world, "taro")).ok).toBe(true);
    expect(world.shipHeld(SimWorld.shippingCell).ok).toBe(true);
    world.debug.sleepNow();
    expect(world.day).toBe(3);
    expect(world.gold).toBe(60);
    world.debug.sleepNow();
    expect(world.day).toBe(4);
    expect(world.weekdayLabel).toBe("星期三");
    expect(world.gold).toBe(120);
  });

  it("replaces the watering can when the copper upgrade is bought", () => {
    const world = createOpenedWorld();
    world.debug.addGold(2000);
    world.syncPose({ x: 12.5, z: 4.5, yaw: 0 });
    expect(world.buy("watering_can_copper", 1).ok).toBe(true);
    expect(world.count("watering_can")).toBe(0);
    expect(world.count("watering_can_copper")).toBe(1);
    expect(world.selectSlot(slotOf(world, "watering_can_copper")).ok).toBe(true);
    expect(world.wateringCapacity).toBe(55);
    expect(world.wateringLeft).toBe(55);
  });
});
