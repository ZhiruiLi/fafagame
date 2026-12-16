import { describe, expect, it } from "vitest";
import { loadDefaultContent } from "../src/content/index.js";
import {
  RejectReason,
  RodGiftState,
  SimWorld,
  findBehavior,
  formatText,
  parseItemDef,
} from "../src/sim/index.js";
import { MemorySaveStorage, createOpenedWorld, slotOf } from "./helpers.js";

describe("SimWorld core farming slice", () => {
  it("unwatered taro does not grow and watered taro matures on day five", () => {
    const dry = createOpenedWorld();
    expect(dry.till({ x: 8, y: 8 }).ok).toBe(true);
    expect(dry.selectSlot(slotOf(dry, "taro_seed")).ok).toBe(true);
    expect(dry.plant({ x: 8, y: 8 }).ok).toBe(true);
    dry.debug.sleepNow();
    expect(dry.growthAt({ x: 8, y: 8 })).toBe(0);

    const wet = createOpenedWorld();
    expect(wet.till({ x: 8, y: 8 }).ok).toBe(true);
    expect(wet.selectSlot(slotOf(wet, "taro_seed")).ok).toBe(true);
    expect(wet.plant({ x: 8, y: 8 }).ok).toBe(true);
    expect(wet.selectSlot(slotOf(wet, "watering_can")).ok).toBe(true);
    for (let day = 0; day < 4; day += 1) {
      expect(wet.water({ x: 8, y: 8 }).ok).toBe(true);
      wet.debug.sleepNow();
    }

    expect(wet.day).toBe(5);
    expect(wet.growthAt({ x: 8, y: 8 })).toBe(4);
    expect(wet.harvest({ x: 8, y: 8 }).ok).toBe(true);
    expect(wet.count("taro")).toBe(1);
    expect(wet.growthAt({ x: 8, y: 8 })).toBe(0);
  });

  it("till without stamina changes nothing", () => {
    const world = createOpenedWorld();
    world.debug.setStamina(7);
    const minutes = world.timeMinutes;
    const result = world.till({ x: 8, y: 8 });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe(RejectReason.NotEnoughStamina);
    expect(world.stamina).toBe(7);
    expect(world.timeMinutes).toBe(minutes);
    expect(world.isTilled({ x: 8, y: 8 })).toBe(false);
  });

  it("eating restores stamina and caps at 100", () => {
    const world = createOpenedWorld();
    expect(world.debug.giveItem("fruit", 1)).toBe(true);
    expect(world.debug.giveItem("fish", 1)).toBe(true);
    world.debug.setStamina(10);
    expect(world.eatSlot(slotOf(world, "fruit")).ok).toBe(true);
    expect(world.stamina).toBe(40);
    expect(world.count("fruit")).toBe(0);
    world.debug.setStamina(80);
    expect(world.eatSlot(slotOf(world, "fish")).ok).toBe(true);
    expect(world.stamina).toBe(100);
    expect(world.count("fish")).toBe(0);
  });

  it("merchant schedule, prices, and intro", () => {
    const world = createOpenedWorld();
    world.syncPose({ x: 12.5, z: 4.5, yaw: 0 });
    expect(world.merchantPresent).toBe(true);
    expect(world.openingSeen).toBe(true);
    const talk = world.talk({ x: 12, y: 3 });
    expect(talk.lines).toEqual(["先把地锄开，再种下种子，然后浇上水。"]);
    expect(talk.openShop).toBe(false);
    expect(world.talk({ x: 12, y: 3 }).lines).toHaveLength(1);

    expect(world.debug.giveItem("taro", 1)).toBe(true);
    expect(world.sell("taro", 1).ok).toBe(true);
    expect(world.gold).toBe(60);
    const tooCostly = world.buy("taro_seed", 4);
    expect(tooCostly.ok).toBe(false);
    expect(tooCostly.reason).toBe(RejectReason.NotEnoughGold);

    world.debug.jumpToNextMerchantDay();
    expect(world.day).toBe(2);
    expect(world.merchantPresent).toBe(true);
    world.debug.setRestTold(true);
    world.debug.sleepNow();
    expect(world.day).toBe(3);
    expect(world.merchantPresent).toBe(false);

    const second = createOpenedWorld();
    second.debug.sleepNow();
    expect(second.day).toBe(2);
    expect(second.merchantPresent).toBe(true);
    second.debug.setRestTold(true);
    second.debug.sleepNow();
    expect(second.day).toBe(3);
    expect(second.merchantPresent).toBe(false);
  });

  it("fruit returns on the morning two days later", () => {
    const world = createOpenedWorld();
    world.syncPose({ x: 9.5, z: 12.5, yaw: 0 });
    expect(world.fruitReady({ x: 9, y: 13 })).toBe(true);
    expect(world.forage({ x: 9, y: 13 }).ok).toBe(true);
    expect(world.fruitReady({ x: 9, y: 13 })).toBe(false);
    world.debug.sleepNow();
    expect(world.day).toBe(2);
    expect(world.fruitReady({ x: 9, y: 13 })).toBe(false);
    world.debug.sleepNow();
    expect(world.day).toBe(3);
    expect(world.fruitReady({ x: 9, y: 13 })).toBe(true);
  });

  it("save roundtrip keeps day, inventory, growth, and intro", () => {
    const world = createOpenedWorld();
    world.syncPose({ x: 12.5, z: 4.5, yaw: 0 });
    world.talk({ x: 12, y: 3 });
    expect(world.debug.giveItem("taro", 2)).toBe(true);
    world.syncPose({ x: 8.5, z: 8.5, yaw: 0.4 });
    world.till({ x: 8, y: 8 });
    world.selectSlot(slotOf(world, "taro_seed"));
    world.plant({ x: 8, y: 8 });
    world.selectSlot(slotOf(world, "watering_can"));
    world.water({ x: 8, y: 8 });
    world.debug.sleepNow();

    const storage = new MemorySaveStorage();
    expect(world.save(storage).ok).toBe(true);
    const { world: loaded, loadFailed } = SimWorld.tryLoad(storage, loadDefaultContent());
    expect(loadFailed).toBe(false);
    expect(loaded.day).toBe(world.day);
    expect(loaded.count("taro")).toBe(2);
    expect(loaded.growthAt({ x: 8, y: 8 })).toBe(1);
    expect(loaded.introSeen).toBe(true);
  });

  it("debug jump, water, and grow", () => {
    const world = createOpenedWorld();
    world.syncPose({ x: 8.5, z: 8.5, yaw: 0 });
    world.till({ x: 8, y: 8 });
    world.selectSlot(slotOf(world, "taro_seed"));
    world.plant({ x: 8, y: 8 });
    world.debug.jumpToNextMerchantDay();
    expect(world.day).toBe(2);
    expect(world.timeMinutes).toBe(0);
    world.debug.waterAll();
    expect(world.isWatered({ x: 8, y: 8 })).toBe(true);
    world.debug.growAllCrops();
    expect(world.growthAt({ x: 8, y: 8 })).toBe(1);
    world.debug.growAllCrops();
    world.debug.growAllCrops();
    world.debug.growAllCrops();
    expect(world.growthAt({ x: 8, y: 8 })).toBe(4);
    expect(world.harvest({ x: 8, y: 8 }).ok).toBe(true);
  });

  it("localization loads feedback, prompt strings, and pads time cleanly", () => {
    const world = createOpenedWorld();
    expect(world.staminaMax).toBe(100);
    expect(world.taroGrowthDays).toBe(4);
    expect(world.text.feedback.tilled.length).toBeGreaterThan(0);
    expect(world.text.feedback.planted.length).toBeGreaterThan(0);
    expect(world.text.feedback.fishCaught.length).toBeGreaterThan(0);
    expect(world.text.prompts.staminaBar.length).toBeGreaterThan(0);
    expect(world.text.prompts.talkMerchant.length).toBeGreaterThan(0);
    expect(world.text.merchantReturn).toBe("要买卖什么，直接说。");
    expect(world.text.weekdays).toHaveLength(7);
    expect(world.text.weekdays[0]).toBe("星期日");
    expect(world.text.welcome.continue).toBe("继续游戏");
    expect(world.text.welcome.newGame).toBe("新游戏");
    expect(world.nextMerchantDay).toBe(2);
    expect(formatText(world.text.time, 6, 5)).toBe("06:05");
  });

  it("items are registered stacks in a six-slot pack with expansion and roundtrip", () => {
    let world = createOpenedWorld();
    expect(world.bag.capacity).toBe(6);
    expect(world.hotbarSlots).toBe(6);
    expect(world.bag.slot(0)?.id).toBe("hoe");
    expect(world.count("taro_seed")).toBe(5);

    const fruit = world.catalog.require("fruit");
    const food = findBehavior(fruit, "food");
    const sell = findBehavior(fruit, "sellable");
    expect(food?.heal).toBe(30);
    expect(sell?.price).toBe(10);
    const hoeTool = findBehavior(world.catalog.require("hoe"), "tool");
    expect(hoeTool?.action).toBe("till");

    const skewer = parseItemDef({
      id: "skewer",
      name: "烤串",
      icon: "fish",
      maxStack: 1,
      behaviors: [
        { type: "food", heal: 5 },
        { type: "weapon", damage: 3 },
        { type: "sellable", price: 8 },
      ],
    });
    expect(findBehavior(skewer, "weapon")?.damage).toBe(3);
    expect(findBehavior(skewer, "food")?.heal).toBe(5);

    world.debug.setRodGift(RodGiftState.Delivered);
    expect(world.debug.giveItem("fruit", 1)).toBe(true);
    expect(world.debug.giveItem("fish", 1)).toBe(true);
    expect(world.debug.giveItem("taro", 1)).toBe(true);
    expect(world.debug.giveItem("satchel", 1)).toBe(false);
    expect(world.lastReject).toBe(RejectReason.InventoryFull);
    expect(world.count("satchel")).toBe(0);

    world = createOpenedWorld();
    expect(world.debug.giveItem("satchel", 1)).toBe(true);
    expect(world.debug.equipPack("satchel")).toBe(true);
    expect(world.bag.capacity).toBe(12);
    expect(world.hotbarSlots).toBe(6);
    expect(world.count("satchel")).toBe(0);
    expect(world.bag.equippedPack).toBe("satchel");

    expect(world.heldDef?.id).toBe("hoe");
    expect(world.selectSlot(3).ok).toBe(true);
    expect(world.heldStack).toBeNull();
    expect(world.heldDef).toBeNull();

    expect(world.quickMoveSlot(2).ok).toBe(true);
    expect(world.bag.slot(2)).toBeNull();
    expect(world.bag.slot(6)?.id).toBe("taro_seed");
    expect(world.bag.slot(6)?.count).toBe(5);

    const blockedUnequip = world.unequipPack();
    expect(blockedUnequip.ok).toBe(false);
    expect(blockedUnequip.reason).toBe(RejectReason.InventoryFull);
    expect(world.bag.capacity).toBe(12);

    expect(world.moveOneFromSlot(6, 7).ok).toBe(true);
    expect(world.bag.slot(6)?.count).toBe(4);
    expect(world.bag.slot(7)?.count).toBe(1);
    expect(world.moveSlot(7, 6).ok).toBe(true);
    expect(world.bag.slot(6)?.count).toBe(5);
    expect(world.bag.slot(7)).toBeNull();
    expect(world.quickMoveSlot(6).ok).toBe(true);
    expect(world.bag.slot(2)?.count).toBe(5);

    expect(world.unequipPack().ok).toBe(true);
    expect(world.bag.capacity).toBe(6);
    expect(world.bag.equippedPack).toBeNull();
    expect(world.count("satchel")).toBe(1);

    expect(world.debug.equipPack("satchel")).toBe(true);
    expect(world.quickMoveSlot(2).ok).toBe(true);
    const packStorage = new MemorySaveStorage();
    expect(world.save(packStorage).ok).toBe(true);
    const { world: loadedPack, loadFailed: packFailed } = SimWorld.tryLoad(
      packStorage,
      loadDefaultContent(),
    );
    expect(packFailed).toBe(false);
    expect(loadedPack.bag.capacity).toBe(12);
    expect(loadedPack.bag.equippedPack).toBe("satchel");
    expect(loadedPack.bag.slot(6)?.id).toBe("taro_seed");
    expect(loadedPack.bag.slot(6)?.count).toBe(5);
  });

  it("save failure during faint rolls back faintHintSeen and reports SaveFailed", () => {
    const storage = new MemorySaveStorage();
    const world = createOpenedWorld(storage);
    world.syncPose({ x: 8.5, z: 8.5, yaw: 0 });
    world.debug.setStamina(8);
    storage.failWrites = true;
    const res = world.till({ x: 8, y: 8 });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe(RejectReason.SaveFailed);
    expect(world.faintHintSeen).toBe(false);
    expect(world.day).toBe(1);
  });

  it("fishing flow catches or misses fish cleanly", () => {
    const world = createOpenedWorld();
    world.debug.setRodGift(RodGiftState.Delivered);
    expect(world.debug.giveItem("fishing_rod", 1)).toBe(true);
    world.selectSlot(slotOf(world, "fishing_rod"));
    world.syncPose({ x: 10.5, z: 3.5, yaw: 0 });
    expect(world.beginFishing(SimWorld.fishingCell).ok).toBe(true);
    expect(world.isFishing).toBe(true);
    expect(world.resolveFishing(true).ok).toBe(true);
    expect(world.isFishing).toBe(false);
    expect(world.count("fish")).toBe(1);
  });
});
