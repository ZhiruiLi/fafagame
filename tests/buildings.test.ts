import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  advanceOvernight,
  canPlace,
  doorCell,
  footprintCells,
  isUnlocked,
  parseBuildings,
  pathsStayOpen,
  type BuildingDef,
  type BuildingKind,
} from "../src/sim/buildings.js";
import { loadDefaultContent } from "../src/content/index.js";
import { RejectReason, SimWorld } from "../src/sim/index.js";
import { createOpenedWorld, MemorySaveStorage, slotOf } from "./helpers.js";

const catalogue = parseBuildings(
  JSON.parse(readFileSync(new URL("../src/content/buildings.json", import.meta.url), "utf8")),
);

function def(id: BuildingKind): BuildingDef {
  const found = catalogue.find((entry) => entry.id === id);
  if (found === undefined) {
    throw new Error(id);
  }
  return found;
}

describe("building catalogue", () => {
  it("uses the approved prices, sizes, and durations", () => {
    expect(def("coop")).toMatchObject({ price: 400, buildDays: 2, width: 3, depth: 2 });
    expect(def("barn")).toMatchObject({ price: 800, buildDays: 3, width: 4, depth: 2 });
    expect(def("greenhouse")).toMatchObject({ price: 1500, buildDays: 4, width: 4, depth: 3 });
  });

  it("hides a building until its unlock is met", () => {
    expect(isUnlocked(def("coop"), 2, [])).toBe(false);
    expect(isUnlocked(def("coop"), 3, [])).toBe(true);
    expect(isUnlocked(def("barn"), 20, [])).toBe(false);
    expect(isUnlocked(def("barn"), 20, ["coop"])).toBe(true);
    expect(isUnlocked(def("greenhouse"), 14, [])).toBe(false);
    expect(isUnlocked(def("greenhouse"), 15, [])).toBe(true);
  });

  it("puts the door on the south edge", () => {
    expect(doorCell(def("coop"), { x: 10, y: 8 })).toEqual({ x: 11, y: 9 });
    expect(doorCell(def("barn"), { x: 10, y: 8 })).toEqual({ x: 11, y: 9 });
    expect(doorCell(def("greenhouse"), { x: 10, y: 8 })).toEqual({ x: 11, y: 10 });
    expect(footprintCells(def("coop"), { x: 10, y: 8 })).toHaveLength(6);
  });

  it("rejects occupied ground and a blocked door front", () => {
    const coop = def("coop");
    const open = (): boolean => true;
    const frontOpen = (): boolean => true;
    expect(canPlace(coop, { x: 10, y: 8 }, [{ x: 10, y: 8 }], open, frontOpen)).toBe(false);
    expect(canPlace(coop, { x: 10, y: 8 }, [], () => false, frontOpen)).toBe(false);
    expect(canPlace(coop, { x: 10, y: 8 }, [], open, () => false)).toBe(false);
    expect(canPlace(coop, { x: 10, y: 8 }, [], open, frontOpen)).toBe(true);
  });

  it("starts the site the next morning and finishes after the configured days", () => {
    const days = def("coop").buildDays;
    const site = advanceOvernight({ stage: "ordered", daysRemaining: 0 }, days);
    expect(site).toEqual({ stage: "construction", daysRemaining: 2 });
    const second = advanceOvernight(site, days);
    expect(second).toEqual({ stage: "construction", daysRemaining: 1 });
    const done = advanceOvernight(second, days);
    expect(done).toEqual({ stage: "built", daysRemaining: 0 });
    expect(advanceOvernight(done, days)).toEqual(done);
  });

  it("keeps the tent, boat, and fishing approaches connected", () => {
    const open = (cell: { x: number; y: number }): boolean =>
      cell.x >= 0 && cell.y >= 0 && cell.x <= 3 && cell.y <= 2 && cell.x !== 1;
    expect(pathsStayOpen({ x: 0, y: 0 }, [[{ x: 2, y: 0 }]], open)).toBe(false);
    expect(pathsStayOpen({ x: 0, y: 0 }, [[{ x: 0, y: 2 }]], open)).toBe(true);
  });
});

function standAtBoat(world: SimWorld): void {
  world.syncPose({ x: 12.5, z: 4.5, yaw: 0 });
}

describe("merchant construction", () => {
  it("refuses an order when the merchant is away, the building is locked, or gold is short", () => {
    const world = createOpenedWorld();
    world.debug.setRestTold(true);
    world.debug.setOpeningStay(false);
    world.debug.setDay(3);
    standAtBoat(world);
    expect(world.orderBuilding("coop", { x: 16, y: 8 }).reason).toBe(RejectReason.MerchantAbsent);

    world.debug.setDay(4);
    expect(world.merchantPresent).toBe(true);
    expect(world.orderBuilding("barn", { x: 16, y: 8 }).reason).toBe(RejectReason.NotUnlocked);
    expect(world.orderBuilding("coop", { x: 16, y: 8 }).reason).toBe(RejectReason.NotEnoughGold);
    expect(world.buildings).toHaveLength(0);
    expect(world.orderBuilding("coop", { x: 8, y: 8 }).reason).toBe(RejectReason.IllegalSite);
  });

  it("takes several orders, refunds a cancel, and restarts a move", () => {
    const world = createOpenedWorld();
    world.debug.addGold(3000);
    world.debug.setDay(15);
    standAtBoat(world);
    expect(world.orderBuilding("coop", { x: 16, y: 8 }).ok).toBe(true);
    expect(world.orderBuilding("greenhouse", { x: 18, y: 14 }).ok).toBe(true);
    expect(world.buildings).toHaveLength(2);
    expect(world.buildings[0]?.stage).toBe("ordered");
    const paid = world.gold;

    world.debug.sleepNow();
    expect(world.buildings[0]?.stage).toBe("construction");
    expect(world.buildings[0]?.daysRemaining).toBe(2);
    world.debug.setIndoors(false);
    standAtBoat(world);
    const coop = world.buildings[0];
    if (coop === undefined) {
      throw new Error("missing coop");
    }
    expect(world.cancelBuilding(coop.id).ok).toBe(true);
    expect(world.gold).toBe(paid + coop.price);
    expect(world.buildings.some((site) => site.id === coop.id)).toBe(false);

    const greenhouse = world.buildings[0];
    if (greenhouse === undefined) {
      throw new Error("missing greenhouse");
    }
    expect(world.relocateBuilding(greenhouse.id, { x: 18, y: 16 }).ok).toBe(true);
    expect(world.buildings[0]).toMatchObject({
      stage: "ordered",
      daysRemaining: 0,
      anchor: { x: 18, y: 16 },
    });
    world.debug.placeBuilding("barn", { x: 16, y: 8 });
    const barn = world.buildings.find((site) => site.kind === "barn");
    if (barn === undefined) {
      throw new Error("missing barn");
    }
    expect(world.cancelBuilding(barn.id).reason).toBe(RejectReason.BadCell);
  });

  it("hides livestock and cactus seeds until the matching building is finished", () => {
    const world = createOpenedWorld();
    world.debug.setDay(15);
    standAtBoat(world);
    const ids = (): string[] => world.shopListings().map((offer) => offer.itemId);
    expect(ids()).not.toContain("cactus_seed");
    expect(ids()).not.toContain("chicken");
    expect(ids()).not.toContain("hay");
    expect(world.buy("chicken", 1).reason).toBe(RejectReason.NotUnlocked);

    expect(world.debug.placeBuilding("coop", { x: 16, y: 8 }).ok).toBe(true);
    expect(ids()).toContain("chicken");
    expect(ids()).toContain("hay");
    expect(ids()).not.toContain("cow");
    expect(ids()).not.toContain("cactus_seed");
    expect(world.debug.placeBuilding("greenhouse", { x: 18, y: 14 }).ok).toBe(true);
    expect(ids()).toContain("cactus_seed");
  });

  it("keeps two coops on separate hay and lets a greenhouse crop survive the season", () => {
    const world = createOpenedWorld();
    expect(world.debug.placeBuilding("coop", { x: 16, y: 8 }).ok).toBe(true);
    expect(world.debug.placeBuilding("coop", { x: 16, y: 12 }).ok).toBe(true);
    const [first, second] = world.buildings;
    if (first === undefined || second === undefined) {
      throw new Error("missing coops");
    }
    world.debug.addHay(first.id, 1);
    world.debug.giveItem("chicken", 1);
    world.syncPose({ x: first.anchor.x + 1.5, z: first.anchor.y + 1.5, yaw: 0 });
    expect(world.enterBuilding(first.id).ok).toBe(true);
    expect(world.selectSlot(slotOf(world, "chicken")).ok).toBe(true);
    expect(world.useInteriorCell({ x: 1, y: 1 }).ok).toBe(true);
    world.debug.sleepNow();
    expect(world.hayIn(first.id)).toBe(0);
    expect(world.hayIn(second.id)).toBe(0);
    expect(world.animalsAt(second.id)).toHaveLength(0);
    expect(world.animalsAt(first.id)).toHaveLength(1);

    world.debug.setIndoors(false);
    expect(world.debug.placeBuilding("greenhouse", { x: 18, y: 16 }).ok).toBe(true);
    const greenhouse = world.buildings.find((site) => site.kind === "greenhouse");
    if (greenhouse === undefined) {
      throw new Error("missing greenhouse");
    }
    world.syncPose({ x: greenhouse.anchor.x + 1.5, z: greenhouse.anchor.y + 2.5, yaw: 0 });
    expect(world.enterBuilding(greenhouse.id).ok).toBe(true);
    world.debug.giveItem("cactus_seed", 1);
    expect(world.selectSlot(slotOf(world, "hoe")).ok).toBe(true);
    expect(world.useInteriorCell({ x: 0, y: 0 }).ok).toBe(true);
    expect(world.selectSlot(slotOf(world, "cactus_seed")).ok).toBe(true);
    expect(world.useInteriorCell({ x: 0, y: 0 }).ok).toBe(true);
    world.debug.setDay(28);
    world.debug.sleepNow();
    expect(world.seasonId).toBe("summer");
    const saved = world.buildings.find((site) => site.id === greenhouse.id);
    expect(saved?.plots[0]?.hasCrop).toBe(true);
  });

  it("saves an order and drops old animals when reading a version 5 file", () => {
    const storage = new MemorySaveStorage();
    const world = createOpenedWorld(storage);
    world.debug.addGold(500);
    standAtBoat(world);
    world.debug.setDay(4);
    expect(world.orderBuilding("coop", { x: 16, y: 8 }).ok).toBe(true);
    expect(world.save(storage).ok).toBe(true);
    const loaded = SimWorld.tryLoad(storage, loadDefaultContent());
    expect(loaded.loadFailed).toBe(false);
    expect(loaded.world.buildings[0]).toMatchObject({
      kind: "coop",
      stage: "ordered",
      anchor: { x: 16, y: 8 },
    });

    const legacy = new MemorySaveStorage(
      JSON.stringify({
        version: 5,
        day: 6,
        timeMinutes: 20,
        stamina: 40,
        gold: 80,
        openingSeen: true,
        questTill: true,
        questPlant: true,
        questWater: true,
        questDone: true,
        rodGift: "delivered",
        restTold: true,
        openingStay: false,
        faintHintSeen: true,
        indoors: true,
        selectedSlot: 0,
        slots: [{ id: "hoe", count: 1 }],
        cells: [
          {
            x: 8,
            y: 8,
            tilled: true,
            watered: true,
            hasCrop: true,
            growth: 2,
            cropId: "taro",
            fruit: false,
            fruitReadyDay: 1,
          },
          {
            x: 12,
            y: 10,
            tilled: true,
            watered: true,
            hasCrop: true,
            growth: 4,
            cropId: "cactus",
            fruit: false,
            fruitReadyDay: 1,
          },
        ],
        hayCoop: 10,
        animals: [
          {
            id: "animal-1",
            kind: "chicken",
            home: "coop",
            friendship: 10,
            mood: 100,
            ageDays: 4,
            daysSinceProduce: 0,
            pettedToday: false,
            productId: "egg",
            productQuality: "normal",
          },
        ],
        shipping: [{ id: "taro", count: 1, quality: "normal" }],
      }),
    );
    const old = SimWorld.tryLoad(legacy, loadDefaultContent());
    expect(old.world.gold).toBe(80);
    expect(old.world.count("hoe")).toBe(1);
    expect(old.world.buildings).toHaveLength(0);
    expect(old.world.animalsAt("coop")).toHaveLength(0);
    expect(old.world.hasCrop({ x: 8, y: 8 })).toBe(true);
    expect(old.world.hasCrop({ x: 12, y: 10 })).toBe(false);
    expect(old.world.location).toBe("tent");
    expect(old.world.shipmentCount()).toBe(1);
  });
});
