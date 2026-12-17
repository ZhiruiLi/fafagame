import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { doorFrontCell, parseBuildings, shippingCellFor } from "../src/sim/buildings.js";
import { loadDefaultContent } from "../src/content/index.js";
import { RejectReason, SimWorld } from "../src/sim/index.js";
import { createOpenedWorld, MemorySaveStorage } from "./helpers.js";

const catalogue = parseBuildings(
  JSON.parse(readFileSync(new URL("../src/content/buildings.json", import.meta.url), "utf8")),
);

describe("home upgrade", () => {
  it("puts the tent bin east of the door and the house bin outside the footprint", () => {
    const tent = catalogue.find((entry) => entry.id === "tent");
    const house = catalogue.find((entry) => entry.id === "house");
    if (tent === undefined || house === undefined) {
      throw new Error("missing home defs");
    }
    expect(shippingCellFor(tent, { x: 4, y: 6 })).toEqual({ x: 5, y: 6 });
    expect(shippingCellFor(house, { x: 4, y: 12 })).toEqual({ x: 8, y: 14 });
    expect(doorFrontCell(house, { x: 4, y: 12 })).toEqual({ x: 5, y: 15 });
  });

  it("charges 1000 gold for a legal site and refuses soil", () => {
    const world = createOpenedWorld();
    world.debug.addGold(1000);
    expect(world.orderHouseUpgrade({ x: 8, y: 8 }).reason).toBe(RejectReason.IllegalSite);
    expect(world.gold).toBe(1000);
    expect(world.orderHouseUpgrade({ x: 4, y: 12 }).ok).toBe(true);
    expect(world.gold).toBe(0);
    expect(world.home).toMatchObject({
      kind: "tent",
      job: "upgrade",
      anchor: { x: 4, y: 6 },
      jobAnchor: { x: 4, y: 12 },
    });
    expect(world.isWalkable({ x: 4, y: 6 })).toBe(true);
    expect(world.isWalkable({ x: 6, y: 13 })).toBe(false);
  });

  it("lets the player sleep in the tent, cancel for a refund, or wake in the house", () => {
    const cancelled = createOpenedWorld();
    cancelled.debug.addGold(1000);
    expect(cancelled.orderHouseUpgrade({ x: 4, y: 12 }).ok).toBe(true);
    cancelled.debug.setOpeningStay(false);
    cancelled.debug.setRestTold(true);
    cancelled.debug.setDay(3);
    expect(cancelled.merchantPresent).toBe(false);
    expect(cancelled.cancelJob("tent").ok).toBe(true);
    expect(cancelled.gold).toBe(1000);
    expect(cancelled.home.job).toBe("none");
    cancelled.debug.setIndoors(true);
    expect(cancelled.sleep().ok).toBe(true);
    expect(cancelled.home.kind).toBe("tent");
    expect(cancelled.shippingCell()).toEqual({ x: 5, y: 6 });

    const world = createOpenedWorld();
    world.debug.addGold(1000);
    expect(world.orderHouseUpgrade({ x: 4, y: 12 }).ok).toBe(true);
    world.debug.setIndoors(true);
    expect(world.sleep().ok).toBe(true);
    expect(world.home).toMatchObject({ kind: "house", job: "none", anchor: { x: 4, y: 12 } });
    expect(world.location).toBe("tent");
    expect(world.shippingCell()).toEqual({ x: 8, y: 14 });
    expect(world.isShippingCell({ x: 5, y: 6 })).toBe(false);
  });

  it("reads a version 6 save as a tent with no furniture", () => {
    const legacy = new MemorySaveStorage(
      JSON.stringify({
        version: 6,
        day: 4,
        timeMinutes: 0,
        stamina: 100,
        gold: 20,
        openingSeen: true,
        questTill: true,
        questPlant: true,
        questWater: true,
        questDone: true,
        rodGift: "delivered",
        restTold: true,
        openingStay: false,
        faintHintSeen: true,
        indoors: false,
        location: "outdoors",
        selectedSlot: 0,
        slots: [],
        cells: [],
        buildings: [],
      }),
    );
    const loaded = SimWorld.tryLoad(legacy, loadDefaultContent());
    expect(loaded.loadFailed).toBe(false);
    expect(loaded.world.home).toMatchObject({
      kind: "tent",
      anchor: { x: 4, y: 6 },
      job: "none",
    });
    expect(loaded.world.furnitureIn("tent")).toHaveLength(0);
    expect(loaded.world.shippingCell()).toEqual({ x: 5, y: 6 });
  });
});
