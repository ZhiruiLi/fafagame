import { describe, expect, it } from "vitest";
import { loadDefaultContent } from "../src/content/index.js";
import {
  RejectReason,
  RodGiftState,
  SHIPPING_BOX_SLOTS,
  SimWorld,
  qualityPrice,
  type Cell,
} from "../src/sim/index.js";
import { MemorySaveStorage, createOpenedWorld, slotOf } from "./helpers.js";

function stand(world: SimWorld, cell: Cell): void {
  world.syncPose({ x: cell.x + 0.5, z: cell.y + 0.5, yaw: 0 });
}

describe("shipping box dual-pane commands and 6th slot rod reservation fix", () => {
  it("opens shipping box only outdoors and in reach, and rejects non-sellable items", () => {
    const world = createOpenedWorld();
    const bin = world.shippingCell();

    stand(world, { x: bin.x + 3, y: bin.y });
    expect(world.canOpenShippingBox(bin)).toBe(false);
    expect(world.depositToShippingBox(0, 1).reason).toBe(RejectReason.BadCell);

    stand(world, { x: bin.x, y: bin.y + 1 });
    expect(world.canOpenShippingBox(bin)).toBe(true);
    expect(world.canOpenShippingBox({ x: bin.x + 1, y: bin.y })).toBe(false);
    expect(world.shippingCapacity()).toBe(SHIPPING_BOX_SLOTS);
    expect(world.shippingCapacity()).toBe(12);

    const hoeSlot = slotOf(world, "hoe");
    expect(hoeSlot).toBeGreaterThanOrEqual(0);
    const rejected = world.depositToShippingBox(hoeSlot, 1);
    expect(rejected.ok).toBe(false);
    expect(rejected.reason).toBe(RejectReason.NotSellable);
    expect(world.count("hoe")).toBe(1);
    expect(world.shippingSlots().length).toBe(0);

    world.debug.setIndoors(true);
    expect(world.canOpenShippingBox(bin)).toBe(false);
  });

  it("supports deposit/withdraw of stack or single item, quality separation, and merchant-day settlement", () => {
    const world = createOpenedWorld();
    const bin = world.shippingCell();
    stand(world, { x: bin.x, y: bin.y + 1 });

    expect(world.debug.giveItem("taro", 5)).toBe(true);
    const taroSlot = slotOf(world, "taro");
    const putOne = world.depositToShippingBox(taroSlot, 1);
    expect(putOne).toEqual({ ok: true, reason: RejectReason.None, moved: 1, partial: false });
    expect(world.count("taro")).toBe(4);
    expect(world.shippingSlots()).toEqual([{ id: "taro", count: 1, quality: "normal" }]);

    const putRest = world.depositToShippingBox(taroSlot, 4);
    expect(putRest).toEqual({ ok: true, reason: RejectReason.None, moved: 4, partial: false });
    expect(world.count("taro")).toBe(0);
    expect(world.shippingSlots()).toEqual([{ id: "taro", count: 5, quality: "normal" }]);

    const expectedUnit = qualityPrice(world.sellPrice("taro"), "normal");
    expect(world.shippingEstimatedGold()).toBe(expectedUnit * 5);

    const takeTwo = world.withdrawFromShippingBox(0, 2);
    expect(takeTwo).toEqual({ ok: true, reason: RejectReason.None, moved: 2, partial: false });
    expect(world.count("taro")).toBe(2);
    expect(world.shippingSlots()).toEqual([{ id: "taro", count: 3, quality: "normal" }]);
    expect(world.shippingEstimatedGold()).toBe(expectedUnit * 3);

    // Day 2 -> Day 3 (Tuesday, non-merchant day): shipping stays untouched
    world.debug.setDay(2);
    world.debug.sleepNow();
    expect(world.day).toBe(3);
    expect(world.gold).toBe(0);
    expect(world.shippingSlots()).toEqual([{ id: "taro", count: 3, quality: "normal" }]);

    // Day 3 -> Day 4 (Wednesday, merchant day): settles exact estimated gold and clears box
    const estimateBefore = world.shippingEstimatedGold();
    world.debug.sleepNow();
    expect(world.day).toBe(4);
    expect(world.gold).toBe(estimateBefore);
    expect(world.shippingSlots()).toEqual([]);
  });

  it("depositAllShippable skips fruit and fish by default to prevent accidental food loss", () => {
    const world = createOpenedWorld();
    expect(world.debug.giveItem("satchel", 1)).toBe(true);
    expect(world.debug.equipPack("satchel")).toBe(true);
    expect(world.debug.giveItem("taro", 3)).toBe(true);
    expect(world.debug.giveItem("shell_scallop", 2)).toBe(true);
    expect(world.debug.giveItem("fruit", 4)).toBe(true);
    expect(world.debug.giveItem("fish", 2)).toBe(true);

    const bin = world.shippingCell();
    stand(world, { x: bin.x, y: bin.y + 1 });

    const res = world.depositAllShippable();
    expect(res).toEqual({ ok: true, reason: RejectReason.None, moved: 5, partial: false });
    expect(world.count("taro")).toBe(0);
    expect(world.count("shell_scallop")).toBe(0);
    expect(world.count("fruit")).toBe(4);
    expect(world.count("fish")).toBe(2);
    expect(world.count("hoe")).toBe(1);
    expect(world.count("taro_seed")).toBeGreaterThan(0);

    // Manual deposit of fruit still works
    const fruitSlot = slotOf(world, "fruit");
    const manual = world.depositToShippingBox(fruitSlot, 1);
    expect(manual.ok).toBe(true);
    expect(world.count("fruit")).toBe(3);

    // Explicit includeFood deposits remaining fruit and fish
    const withFood = world.depositAllShippable({ includeFood: true });
    expect(withFood).toEqual({ ok: true, reason: RejectReason.None, moved: 5, partial: false });
    expect(world.count("fruit")).toBe(0);
    expect(world.count("fish")).toBe(0);
  });

  it("enforces 12-slot cap and supports partial deposit and partial withdraw", () => {
    const storage = new MemorySaveStorage();
    const world = createOpenedWorld(storage);
    expect(world.debug.giveItem("satchel", 1)).toBe(true);
    expect(world.debug.equipPack("satchel")).toBe(true);
    expect(world.save().ok).toBe(true);

    const saved = JSON.parse(storage.read() ?? "{}") as Record<string, unknown>;
    const fullBox = Array.from({ length: 11 }, () => ({
      id: "shell_scallop",
      count: 99,
      quality: "normal",
    }));
    fullBox.push({ id: "taro", count: 95, quality: "normal" });
    saved["shipping"] = fullBox;
    storage.write(JSON.stringify(saved));

    const loaded = SimWorld.tryLoad(storage, loadDefaultContent()).world;
    loaded.debug.setRodGift(RodGiftState.Delivered);
    const bin = loaded.shippingCell();
    stand(loaded, { x: bin.x, y: bin.y + 1 });

    // Partial deposit into existing 95/99 stack when all 12 slots are occupied
    expect(loaded.debug.giveItem("taro", 10)).toBe(true);
    const taroSlot = slotOf(loaded, "taro");
    const partialPut = loaded.depositToShippingBox(taroSlot, 10);
    expect(partialPut).toEqual({
      ok: true,
      reason: RejectReason.ShippingFull,
      moved: 4,
      partial: true,
    });
    expect(loaded.count("taro")).toBe(6);
    expect(loaded.shippingSlots()[11]?.count).toBe(99);

    // Completely full box rejects new deposit
    const rejectedPut = loaded.depositToShippingBox(taroSlot, 6);
    expect(rejectedPut).toEqual({
      ok: false,
      reason: RejectReason.ShippingFull,
      moved: 0,
      partial: false,
    });

    // Fill all remaining bag slots so only partial merge room (9) exists for taro (90/99)
    expect(loaded.debug.giveItem("taro", 84)).toBe(true);
    expect(loaded.count("taro")).toBe(90);
    for (let i = 0; i < loaded.bag.capacity; i += 1) {
      if (loaded.bag.slot(i) === null) {
        expect(loaded.debug.giveItem("shell_pearl", 99)).toBe(true);
      }
    }
    const partialTake = loaded.withdrawFromShippingBox(11, 20);
    expect(partialTake).toEqual({
      ok: true,
      reason: RejectReason.InventoryFull,
      moved: 9,
      partial: true,
    });
    expect(loaded.count("taro")).toBe(99);
    expect(loaded.shippingSlots()[11]?.count).toBe(90);

    // Now bag has zero room for taro
    const rejectedTake = loaded.withdrawFromShippingBox(11, 1);
    expect(rejectedTake).toEqual({
      ok: false,
      reason: RejectReason.InventoryFull,
      moved: 0,
      partial: false,
    });
  });

  it("splits legacy shipping stacks exceeding maxStack losslessly on load without bumping save version", () => {
    const storage = new MemorySaveStorage();
    const world = createOpenedWorld(storage);
    expect(world.save().ok).toBe(true);

    const raw = JSON.parse(storage.read() ?? "{}") as Record<string, unknown>;
    expect(raw["version"]).toBe(12);
    raw["shipping"] = [
      { id: "taro", count: 250, quality: "gold" },
      { id: "shell_pearl", count: 10, quality: "normal" },
    ];
    storage.write(JSON.stringify(raw));

    const loaded = SimWorld.tryLoad(storage, loadDefaultContent());
    expect(loaded.loadFailed).toBe(false);
    const slots = loaded.world.shippingSlots();
    expect(slots).toEqual([
      { id: "taro", count: 99, quality: "gold" },
      { id: "taro", count: 99, quality: "gold" },
      { id: "taro", count: 52, quality: "gold" },
      { id: "shell_pearl", count: 10, quality: "normal" },
    ]);
    const expectedGold =
      qualityPrice(loaded.world.sellPrice("taro"), "gold") * 250 +
      qualityPrice(loaded.world.sellPrice("shell_pearl"), "normal") * 10;
    expect(loaded.world.shippingEstimatedGold()).toBe(expectedGold);
  });

  it("allows picking a shell into the 6th slot when fishing_rod is already owned even if rodGift is not Delivered", () => {
    const world = createOpenedWorld();
    expect(world.rodGift).toBe(RodGiftState.Inactive);
    expect(world.bag.capacity).toBe(6);

    // Ensure slots 0..4 are occupied (including fishing_rod) and slot 5 (the 6th slot) is empty
    if (world.count("fishing_rod") === 0) {
      expect(world.debug.giveItem("fishing_rod", 1)).toBe(true);
    }
    const fillers = ["fruit", "taro", "shell_spiral"];
    let fillerIdx = 0;
    while (world.bag.slot(4) === null && fillerIdx < fillers.length) {
      const id = fillers[fillerIdx];
      fillerIdx += 1;
      if (id !== undefined) {
        expect(world.debug.giveItem(id, 1)).toBe(true);
      }
    }
    expect(world.count("fishing_rod")).toBe(1);
    expect(world.bag.slot(4)).not.toBeNull();
    expect(world.bag.slot(5)).toBeNull();

    expect(world.debug.placeShell({ x: 8, y: 3 }, "shell_scallop")).toBe(true);
    stand(world, { x: 8, y: 3 });
    const picked = world.pickShell({ x: 8, y: 3 });
    expect(picked.ok).toBe(true);
    expect(world.count("shell_scallop")).toBe(1);
    expect(world.bag.slot(5)?.id).toBe("shell_scallop");
  });

  it("still reserves the last empty slot when fishing_rod is not owned and not yet delivered, and distinguishes quality", () => {
    const storage = new MemorySaveStorage();
    const world = createOpenedWorld(storage);
    expect(world.rodGift).toBe(RodGiftState.Inactive);
    expect(world.count("fishing_rod")).toBe(0);

    // Fill slots until exactly 1 empty slot remains, with normal taro in one slot
    expect(world.debug.giveItem("taro", 10)).toBe(true);
    const fillers = ["fruit", "fish", "shell_spiral"];
    for (const id of fillers) {
      let empties = 0;
      for (let i = 0; i < world.bag.capacity; i += 1) {
        if (world.bag.slot(i) === null) empties += 1;
      }
      if (empties <= 1) break;
      expect(world.debug.giveItem(id, 99)).toBe(true);
    }
    let emptyCount = 0;
    for (let i = 0; i < world.bag.capacity; i += 1) {
      if (world.bag.slot(i) === null) emptyCount += 1;
    }
    expect(emptyCount).toBe(1);

    // Save with a silver taro in shipping box to verify sameGoods quality separation on withdraw
    expect(world.save().ok).toBe(true);
    const raw = JSON.parse(storage.read() ?? "{}") as Record<string, unknown>;
    raw["shipping"] = [
      { id: "taro", count: 5, quality: "silver" },
      { id: "taro", count: 5, quality: "normal" },
    ];
    storage.write(JSON.stringify(raw));

    const loaded = SimWorld.tryLoad(storage, loadDefaultContent()).world;
    const bin = loaded.shippingCell();
    stand(loaded, { x: bin.x, y: bin.y + 1 });

    // Silver taro cannot merge into normal taro and cannot consume the reserved rod slot
    const silverTake = loaded.withdrawFromShippingBox(0, 1);
    expect(silverTake).toEqual({
      ok: false,
      reason: RejectReason.InventoryFull,
      moved: 0,
      partial: false,
    });

    // Normal taro CAN merge into the existing normal taro stack without touching the reserved slot
    const normalTake = loaded.withdrawFromShippingBox(1, 5);
    expect(normalTake).toEqual({
      ok: true,
      reason: RejectReason.None,
      moved: 5,
      partial: false,
    });
    expect(loaded.count("taro")).toBe(15);
  });
});
