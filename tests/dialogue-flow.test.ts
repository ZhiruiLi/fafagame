import { describe, expect, it } from "vitest";
import { loadDefaultContent } from "../src/content/index.js";
import { RodGiftState, SimWorld, Terrain, type CommandResult } from "../src/sim/index.js";
import { MemorySaveStorage, createFreshWorld, finishOpening, slotOf } from "./helpers.js";

function talkAtBoat(world: SimWorld): CommandResult {
  world.syncPose({ x: 12.5, z: 4.5, yaw: 0 });
  const talk = world.talk(SimWorld.boatCell);
  expect(talk.ok).toBe(true);
  return talk;
}

function doFarm(world: SimWorld): void {
  world.syncPose({ x: 8.5, z: 8.5, yaw: 0 });
  expect(world.selectSlot(slotOf(world, "hoe")).ok).toBe(true);
  expect(world.till({ x: 8, y: 8 }).ok).toBe(true);
  expect(world.selectSlot(slotOf(world, "watering_can")).ok).toBe(true);
  expect(world.water({ x: 8, y: 8 }).ok).toBe(true);
  expect(world.selectSlot(slotOf(world, "taro_seed")).ok).toBe(true);
  expect(world.plant({ x: 8, y: 8 }).ok).toBe(true);
}

describe("DialogueFlow & Opening Pacing", () => {
  it("new game starts empty and opening grants tools once", () => {
    const world = createFreshWorld();
    expect(world.count("hoe")).toBe(0);
    expect(world.count("watering_can")).toBe(0);
    expect(world.count("taro_seed")).toBe(0);
    expect(world.count("fishing_rod")).toBe(0);
    expect(world.gold).toBe(0);

    const opening = world.takeAutoDialogue();
    expect(opening).not.toBeNull();
    expect(opening?.id).toBe(SimWorld.openingDialogueId);
    expect(opening?.lines).toEqual([
      "你刚到这座岛上，身上什么都没有。",
      "这把锄头、这只水壶，还有这些沙芋种子，拿去用。",
      "地锄开，种子埋下，再浇上水，沙芋才会长。",
      "收成可以卖给我。",
    ]);
    expect(world.count("hoe")).toBe(0);

    expect(opening !== null && world.completeAutoDialogue(opening.id)).toBe(true);
    expect(world.openingSeen).toBe(true);
    expect(world.count("hoe")).toBe(1);
    expect(world.count("watering_can")).toBe(1);
    expect(world.count("taro_seed")).toBe(5);
    expect(world.count("fishing_rod")).toBe(0);
    expect(world.takeAutoDialogue()).toBeNull();
    expect(opening !== null && world.completeAutoDialogue(opening.id)).toBe(false);
    expect(world.count("hoe")).toBe(1);
    expect(world.count("taro_seed")).toBe(5);
  });

  it("farm steps before opening do not count", () => {
    const world = createFreshWorld();
    world.syncPose({ x: 8.5, z: 8.5, yaw: 0 });
    expect(world.debug.giveItem("hoe", 1)).toBe(true);
    expect(world.debug.giveItem("watering_can", 1)).toBe(true);
    expect(world.debug.giveItem("taro_seed", 1)).toBe(true);
    expect(world.selectSlot(slotOf(world, "hoe")).ok).toBe(true);
    expect(world.till({ x: 8, y: 8 }).ok).toBe(true);
    expect(world.selectSlot(slotOf(world, "watering_can")).ok).toBe(true);
    expect(world.water({ x: 8, y: 8 }).ok).toBe(true);
    expect(world.selectSlot(slotOf(world, "taro_seed")).ok).toBe(true);
    expect(world.plant({ x: 8, y: 8 }).ok).toBe(true);
    expect(world.questTill).toBe(false);
    expect(world.questPlant).toBe(false);
    expect(world.questWater).toBe(false);

    finishOpening(world);
    expect(world.questTill).toBe(false);
    expect(world.selectSlot(slotOf(world, "hoe")).ok).toBe(true);
    expect(world.till({ x: 9, y: 8 }).ok).toBe(true);
    expect(world.questTill).toBe(true);
    expect(world.questDone).toBe(false);
  });

  it("watering bare soil counts and order does not matter", () => {
    const bare = createFreshWorld();
    finishOpening(bare);
    doFarm(bare);
    expect(bare.questTill).toBe(true);
    expect(bare.questPlant).toBe(true);
    expect(bare.questWater).toBe(true);
    expect(bare.questDone).toBe(true);

    const planted = createFreshWorld();
    finishOpening(planted);
    planted.syncPose({ x: 8.5, z: 8.5, yaw: 0 });
    expect(planted.selectSlot(slotOf(planted, "hoe")).ok).toBe(true);
    expect(planted.till({ x: 8, y: 8 }).ok).toBe(true);
    expect(planted.selectSlot(slotOf(planted, "taro_seed")).ok).toBe(true);
    expect(planted.plant({ x: 8, y: 8 }).ok).toBe(true);
    expect(planted.questDone).toBe(false);
    expect(planted.selectSlot(slotOf(planted, "watering_can")).ok).toBe(true);
    expect(planted.water({ x: 8, y: 8 }).ok).toBe(true);
    expect(planted.questDone).toBe(true);
  });

  it("merchant talk follows the missing step and then the rod", () => {
    const world = createFreshWorld();
    finishOpening(world);
    expect(world.weekday).toBe(0);
    expect(world.weekdayLabel).toBe("星期日");
    expect(world.dateVisible).toBe(false);
    expect(world.takeAutoDialogue()).toBeNull();

    const till = talkAtBoat(world);
    expect(till.talkId).toBe(SimWorld.hintTillDialogueId);
    expect(till.openShop).toBe(false);
    expect(till.lines).toEqual(["先把地锄开，再种下种子，然后浇上水。"]);
    expect(till.talkId !== null && world.completeMerchantTalk(till.talkId)).toBe(true);

    world.syncPose({ x: 8.5, z: 8.5, yaw: 0 });
    expect(world.selectSlot(slotOf(world, "hoe")).ok).toBe(true);
    expect(world.till({ x: 8, y: 8 }).ok).toBe(true);
    expect(world.selectSlot(slotOf(world, "watering_can")).ok).toBe(true);
    expect(world.water({ x: 8, y: 8 }).ok).toBe(true);
    const planted = talkAtBoat(world);
    expect(planted.talkId).toBe(SimWorld.hintPlantDialogueId);
    expect(planted.openShop).toBe(false);
    expect(planted.lines).toEqual(["地锄开了。把种子埋进去，再浇上水。"]);

    world.syncPose({ x: 8.5, z: 8.5, yaw: 0 });
    expect(world.selectSlot(slotOf(world, "taro_seed")).ok).toBe(true);
    expect(world.plant({ x: 8, y: 8 }).ok).toBe(true);
    const rod = talkAtBoat(world);
    expect(rod.talkId).toBe(SimWorld.rodDialogueId);
    expect(rod.openShop).toBe(false);
    expect(rod.lines).toEqual([
      "地你已经会弄了。这根钓竿也给你。",
      "栈桥上可以钓鱼。鱼能吃，也能卖给我。",
    ]);
    expect(world.count("fishing_rod")).toBe(0);
    expect(world.dateVisible).toBe(false);
    expect(rod.talkId !== null && world.completeMerchantTalk(rod.talkId)).toBe(true);
    expect(world.count("fishing_rod")).toBe(1);
    expect(world.dateVisible).toBe(true);
    expect(world.weekdayLabel).toBe("星期日");
    expect(world.takeAutoDialogue()).toBeNull();

    const rest = talkAtBoat(world);
    expect(rest.talkId).toBe(SimWorld.restDialogueId);
    expect(rest.openShop).toBe(false);
    expect(rest.lines[1]).toBe("我星期一、星期三、星期五来。");
    expect(rest.talkId !== null && world.completeMerchantTalk(rest.talkId)).toBe(true);

    const shop = talkAtBoat(world);
    expect(shop.talkId).toBe(SimWorld.shopDialogueId);
    expect(shop.openShop).toBe(true);
    expect(shop.lines).toEqual(["要买卖什么，直接说。"]);
  });

  it("planted crop without water asks for water", () => {
    const world = createFreshWorld();
    finishOpening(world);
    world.syncPose({ x: 8.5, z: 8.5, yaw: 0 });
    expect(world.selectSlot(slotOf(world, "hoe")).ok).toBe(true);
    expect(world.till({ x: 8, y: 8 }).ok).toBe(true);
    expect(world.selectSlot(slotOf(world, "taro_seed")).ok).toBe(true);
    expect(world.plant({ x: 8, y: 8 }).ok).toBe(true);
    const talk = talkAtBoat(world);
    expect(talk.talkId).toBe(SimWorld.hintWaterDialogueId);
    expect(talk.lines).toEqual(["种子埋下了。浇上水，它才会长。"]);
    expect(talk.openShop).toBe(false);
  });

  it("opening stay keeps the boat until the morning after the rest talk", () => {
    const world = createFreshWorld();
    finishOpening(world);
    expect(world.debug.sleepNow().ok).toBe(true);
    expect(world.day).toBe(2);
    expect(world.weekdayLabel).toBe("星期一");
    expect(world.dateVisible).toBe(false);
    expect(world.merchantPresent).toBe(true);
    expect(world.indoors).toBe(true);

    doFarm(world);
    const rod = talkAtBoat(world);
    expect(rod.talkId !== null && world.completeMerchantTalk(rod.talkId)).toBe(true);
    expect(world.dateVisible).toBe(true);
    expect(world.merchantPresent).toBe(true);
    const rest = talkAtBoat(world);
    expect(rest.talkId !== null && world.completeMerchantTalk(rest.talkId)).toBe(true);
    expect(world.debug.sleepNow().ok).toBe(true);
    expect(world.day).toBe(3);
    expect(world.weekdayLabel).toBe("星期二");
    expect(world.merchantPresent).toBe(false);

    world.debug.jumpToNextMerchantDay();
    expect(world.day).toBe(4);
    expect(world.weekdayLabel).toBe("星期三");
    expect(world.merchantPresent).toBe(true);
  });

  it("fainting wakes in bed and the hint shows once", () => {
    const world = createFreshWorld();
    finishOpening(world);
    const gold = world.gold;
    world.syncPose({ x: 8.5, z: 8.5, yaw: 0 });
    world.debug.setStamina(8);
    expect(world.selectSlot(slotOf(world, "hoe")).ok).toBe(true);
    const faint = world.till({ x: 8, y: 8 });
    expect(faint.ok).toBe(true);
    expect(faint.fainted).toBe(true);
    expect(faint.firstFaint).toBe(true);
    expect(world.isTilled({ x: 8, y: 8 })).toBe(true);
    expect(world.day).toBe(2);
    expect(world.stamina).toBe(100);
    expect(world.gold).toBe(gold);
    expect(world.indoors).toBe(true);
    expect(world.faintHintSeen).toBe(true);
    expect(world.dateVisible).toBe(false);

    world.debug.setStamina(7);
    const blocked = world.till({ x: 9, y: 8 });
    expect(blocked.ok).toBe(false);
    expect(blocked.fainted).toBe(false);
    expect(world.day).toBe(2);
    expect(world.isTilled({ x: 9, y: 8 })).toBe(false);

    world.debug.setStamina(8);
    const again = world.till({ x: 9, y: 8 });
    expect(again.ok).toBe(true);
    expect(again.fainted).toBe(true);
    expect(again.firstFaint).toBe(false);
  });

  it("reserved slot keeps room for the rod", () => {
    const world = createFreshWorld();
    finishOpening(world);
    doFarm(world);
    expect(world.debug.giveItem("fruit", 1)).toBe(true);
    expect(world.debug.giveItem("fish", 1)).toBe(true);
    expect(world.debug.giveItem("taro", 1)).toBe(false);
    expect(world.count("taro")).toBe(0);

    const rod = talkAtBoat(world);
    expect(rod.talkId !== null && world.completeMerchantTalk(rod.talkId)).toBe(true);
    expect(world.count("fishing_rod")).toBe(1);
    expect(world.debug.giveItem("taro", 1)).toBe(false);
    expect(world.eatSlot(slotOf(world, "fruit")).ok).toBe(true);
    expect(world.debug.giveItem("taro", 1)).toBe(true);
    expect(world.count("taro")).toBe(1);
  });

  it("owning a rod cancels the extra gift", () => {
    const world = createFreshWorld();
    finishOpening(world);
    expect(world.debug.giveItem("fishing_rod", 1)).toBe(true);
    doFarm(world);
    const rod = talkAtBoat(world);
    expect(rod.talkId).toBe(SimWorld.rodDialogueId);
    expect(rod.talkId !== null && world.completeMerchantTalk(rod.talkId)).toBe(true);
    expect(world.count("fishing_rod")).toBe(1);
    expect(world.rodGift).toBe(RodGiftState.Delivered);
    expect(world.dateVisible).toBe(true);
  });

  it("axe is sold from the first merchant day after day seven when gold is at least 100", () => {
    const world = createFreshWorld();
    finishOpening(world);
    world.debug.addGold(100);
    world.syncPose({ x: 12.5, z: 4.5, yaw: 0 });
    expect(world.shopListings().some((offer) => offer.itemId === "axe")).toBe(false);
    expect(world.buy("axe", 1).ok).toBe(false);

    while (world.day < 8) {
      world.debug.jumpToNextMerchantDay();
    }
    expect(world.day).toBe(9);
    expect(world.weekdayLabel).toBe("星期一");
    expect(world.merchantPresent).toBe(true);
    const listed = world.shopListings().filter((offer) => offer.itemId === "axe");
    expect(listed).toHaveLength(1);
    expect(listed[0]?.price).toBe(80);
    expect(world.catalog.require("axe").name).toBe("斧头");
    expect(world.sellPrice("axe")).toBe(0);

    world.debug.addGold(-1);
    expect(world.shopListings().some((offer) => offer.itemId === "axe")).toBe(false);
    world.debug.addGold(1);
    expect(world.buy("axe", 1).ok).toBe(true);
    expect(world.gold).toBe(20);
    expect(world.count("axe")).toBe(1);
    expect(world.sell("axe", 1).ok).toBe(false);
    expect(world.count("axe")).toBe(1);
    expect(world.shopListings().some((offer) => offer.itemId === "axe")).toBe(false);

    world.debug.addGold(80);
    world.debug.jumpToNextMerchantDay();
    expect(world.day).toBe(11);
    expect(world.shopListings().some((offer) => offer.itemId === "axe" && offer.price === 80)).toBe(
      true,
    );
  });

  it("axe use does not change the world", () => {
    const world = createFreshWorld();
    finishOpening(world);
    world.debug.presetAxeShop();
    world.syncPose({ x: 12.5, z: 4.5, yaw: 0 });
    expect(world.axeOffered).toBe(true);
    expect(world.buy("axe", 1).ok).toBe(true);
    world.syncPose({ x: 1.5, z: 1.5, yaw: 0 });
    const stamina = world.stamina;
    const minutes = world.timeMinutes;
    expect(world.terrainAt({ x: 0, y: 0 })).toBe(Terrain.Tree);
    expect(world.selectSlot(slotOf(world, "axe")).ok).toBe(true);
    expect(world.till({ x: 0, y: 0 }).ok).toBe(false);
    expect(world.water({ x: 0, y: 0 }).ok).toBe(false);
    expect(world.beginFishing({ x: 0, y: 0 }).ok).toBe(false);
    expect(world.terrainAt({ x: 0, y: 0 })).toBe(Terrain.Tree);
    expect(world.stamina).toBe(stamina);
    expect(world.timeMinutes).toBe(minutes);
  });

  it("pending rod survives save and old saves skip the opening", () => {
    const world = createFreshWorld();
    const opening = world.takeAutoDialogue();
    expect(opening).not.toBeNull();
    const storage = new MemorySaveStorage();
    expect(world.save(storage).ok).toBe(true);
    const { world: loaded, loadFailed } = SimWorld.tryLoad(storage, loadDefaultContent());
    expect(loadFailed).toBe(false);
    expect(loaded.openingSeen).toBe(false);
    expect(loaded.count("hoe")).toBe(0);
    expect(loaded.takeAutoDialogue()?.id).toBe(opening?.id);
    expect(opening !== null && loaded.completeAutoDialogue(opening.id)).toBe(true);
    expect(loaded.count("hoe")).toBe(1);
    expect(loaded.count("taro_seed")).toBe(5);
    expect(opening !== null && loaded.completeAutoDialogue(opening.id)).toBe(false);

    doFarm(loaded);
    loaded.debug.setIndoors(true);
    const rod = talkAtBoat(loaded);
    expect(rod.talkId !== null && loaded.completeMerchantTalk(rod.talkId)).toBe(true);
    expect(loaded.dateVisible).toBe(true);
    expect(loaded.restTold).toBe(false);
    const pendingStorage = new MemorySaveStorage();
    expect(loaded.save(pendingStorage).ok).toBe(true);
    const { world: pending, loadFailed: pendingFailed } = SimWorld.tryLoad(
      pendingStorage,
      loadDefaultContent(),
    );
    expect(pendingFailed).toBe(false);
    expect(pending.count("fishing_rod")).toBe(1);
    expect(pending.rodGift).toBe(RodGiftState.Delivered);
    expect(pending.dateVisible).toBe(true);
    expect(pending.restTold).toBe(false);
    expect(pending.openingStay).toBe(true);
    expect(pending.indoors).toBe(true);
    expect(talkAtBoat(pending).talkId).toBe(SimWorld.restDialogueId);

    const legacyStorage = new MemorySaveStorage(
      JSON.stringify({
        version: 2,
        day: 3,
        timeMinutes: 10,
        stamina: 40,
        gold: 15,
        introSeen: false,
        selectedSlot: 0,
        poseX: 8.5,
        poseZ: 8.5,
        poseYaw: 0,
        slots: [{ id: "hoe", count: 1 }, { id: "watering_can", count: 1 }, null, null, null, null],
        cells: [],
      }),
    );
    const { world: legacy, loadFailed: legacyFailed } = SimWorld.tryLoad(
      legacyStorage,
      loadDefaultContent(),
    );
    expect(legacyFailed).toBe(false);
    expect(legacy.day).toBe(3);
    expect(legacy.gold).toBe(15);
    expect(legacy.openingSeen).toBe(true);
    expect(legacy.questDone).toBe(true);
    expect(legacy.rodGift).toBe(RodGiftState.Delivered);
    expect(legacy.takeAutoDialogue()).toBeNull();
    expect(legacy.count("hoe")).toBe(1);
    expect(legacy.count("taro_seed")).toBe(0);
    expect(legacy.count("fishing_rod")).toBe(0);
    expect(legacy.dateVisible).toBe(true);
    expect(legacy.restTold).toBe(true);
    expect(legacy.openingStay).toBe(false);
    expect(legacy.faintHintSeen).toBe(false);
    expect(legacy.indoors).toBe(false);
  });

  it("debug replay and quest buttons do not duplicate gifts", () => {
    const world = createFreshWorld();
    finishOpening(world);
    expect(world.count("hoe")).toBe(1);
    world.debug.replayOpening();
    const replay = world.takeAutoDialogue();
    expect(replay?.id).toBe(SimWorld.openingDialogueId);
    expect(replay?.lines).toHaveLength(4);
    expect(replay !== null && world.completeAutoDialogue(replay.id)).toBe(true);
    expect(world.count("hoe")).toBe(1);
    expect(world.count("taro_seed")).toBe(5);
    expect(world.takeAutoDialogue()).toBeNull();

    world.debug.completeQuest();
    expect(world.questDone).toBe(true);
    expect(world.questTill && world.questPlant && world.questWater).toBe(true);
    expect(world.takeAutoDialogue()).toBeNull();
    expect(talkAtBoat(world).talkId).toBe(SimWorld.rodDialogueId);
    expect(world.completeMerchantTalk(SimWorld.rodDialogueId)).toBe(true);
    expect(world.count("fishing_rod")).toBe(1);
    world.debug.completeQuest();
    expect(world.count("fishing_rod")).toBe(1);

    world.debug.resetQuest();
    expect(world.questDone).toBe(false);
    expect(world.questTill).toBe(false);
    expect(world.rodGift).toBe(RodGiftState.Delivered);
    expect(world.count("fishing_rod")).toBe(1);
    expect(world.takeAutoDialogue()).toBeNull();
  });
});
