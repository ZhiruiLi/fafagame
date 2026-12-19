import { Mesh, MeshBasicMaterial, ShaderMaterial } from "three";
import { describe, expect, it } from "vitest";
import { loadDefaultContent } from "../src/content/index.js";
import {
  RejectReason,
  RodGiftState,
  SimWorld,
  Terrain,
  areaKindOf,
  findBehavior,
  type SaveStorage,
} from "../src/sim/index.js";
import { CAVE_ORIGIN, CAVE_SKIRT_SIZE, CaveAreaAdapter } from "../src/view/cave-area-adapter.js";
import { describeCaveCellAction, pickCaveKeyboardTarget } from "../src/view/cave-interaction.js";
import { CAMERA_ORTHO_SIZE, CAMERA_PITCH_RAD } from "../src/view/world-coords.js";

function memoryStorage(): SaveStorage {
  let saved: string | null = null;
  return {
    read: () => saved,
    write: (data: string) => {
      saved = data;
      return true;
    },
    remove: () => {
      saved = null;
      return true;
    },
  };
}

function createReadyWorld(storage: SaveStorage = memoryStorage()): SimWorld {
  const world = SimWorld.createNew(loadDefaultContent(), storage);
  world.debug.setOpeningSeen(true);
  world.debug.completeQuest();
  world.debug.setRodGift(RodGiftState.Delivered);
  world.debug.setRestTold(true);
  world.debug.giveItem("hammer", 1);
  // Select hammer slot
  for (let i = 0; i < world.bag.capacity; i += 1) {
    if (world.bag.slot(i)?.id === "hammer") {
      world.selectSlot(i);
      break;
    }
  }
  return world;
}

describe("Cave MVP layer 1", () => {
  it("validates cave layer 1 config, monsters schema, and open-grass entrance cell", () => {
    const content = loadDefaultContent();
    expect(content.caveEntranceCell).toEqual({ x: 15, y: 18 });
    expect(content.rocks.some((c) => c.x === 15 && c.y === 18)).toBe(true);
    // Ensure zero tree cells within Chebyshev distance <= 2 of caveEntranceCell
    const world = createReadyWorld();
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dy = -2; dy <= 2; dy += 1) {
        expect(world.terrainAt({ x: 15 + dx, y: 18 + dy })).not.toBe(Terrain.Tree);
      }
    }
    expect(content.caveLayer1.width).toBe(24);
    expect(content.caveLayer1.height).toBe(14);
    expect(content.caveLayer1.fragments).toHaveLength(3);
    expect(content.caveLayer1.oreCandidates).toHaveLength(16);
    expect(content.caveMonsters).toHaveLength(7);
    expect(content.caveMonsters.filter((m) => m.implemented).map((m) => m.id)).toEqual([
      "tuantuan",
      "toddler",
      "unrounded",
      "wall_patcher",
      "queuer",
    ]);
    const hammer = content.catalog.require("hammer");
    expect(findBehavior(hammer, "weapon")).toEqual({ type: "weapon", damage: 1 });
  });

  it("reveals Terrain.CaveEntrance only on (15,18) and blocks tilling/building", () => {
    const world = createReadyWorld();
    // Normal rock becomes Soil
    world.syncPose({ x: 21.5, z: 10.5, yaw: 0 });
    expect(world.smashRock({ x: 22, y: 10 }).ok).toBe(true);
    expect(world.terrainAt({ x: 22, y: 10 })).toBe(Terrain.Soil);
    expect(world.caveRevealed).toBe(false);

    // Entrance rock becomes CaveEntrance
    world.syncPose({ x: 14.5, z: 18.5, yaw: 0 });
    expect(world.smashRock({ x: 15, y: 18 }).ok).toBe(true);
    expect(world.terrainAt({ x: 15, y: 18 })).toBe(Terrain.CaveEntrance);
    expect(world.caveRevealed).toBe(true);
    expect(world.isWalkable({ x: 15, y: 18 })).toBe(false);
    expect(world.till({ x: 15, y: 18 }).ok).toBe(false);
    expect(world.canSite("coop", { x: 14, y: 17 })).toBe(false);
  });

  it("enters and exits cave_1, preserves daily ores/monsters, and refreshes next morning", () => {
    const world = createReadyWorld();
    world.debug.revealCaveEntrance();
    world.syncPose({ x: 14.5, z: 18.5, yaw: 0 });

    expect(world.enterCave().ok).toBe(true);
    expect(world.location).toBe("cave_1");
    expect(areaKindOf(world.location)).toBe("cave");
    expect(world.caveState?.playerCell).toEqual({ x: 7, y: 2 });
    expect(world.caveState?.ores).toHaveLength(8);
    expect(world.caveState?.monsters).toHaveLength(4);

    // Exit via ladder (7,1) while standing on (7,2)
    expect(world.exitCave().ok).toBe(true);
    expect(world.location).toBe("outdoors");
    expect(world.caveReturnedOnce).toBe(true);

    // Re-entering same day keeps exact same ore count
    expect(world.enterCave().ok).toBe(true);
    expect(world.caveState?.ores).toHaveLength(8);

    // Next morning resets cave snapshot
    world.debug.sleepNow();
    expect(world.location).toBe("tent");
    expect(world.caveState).toBeNull();
  });

  it("runs turn-based movement, Tuantuan chase AI (never enters y<=2), combat, and C3 faint keeping bag", () => {
    const world = createReadyWorld();
    world.debug.enterCaveNow();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    // Move south into corridor
    const moveRes = world.caveMove(0, 1);
    expect(moveRes.ok).toBe(true);
    expect(cave.playerCell).toEqual({ x: 7, y: 3 });

    // Place a Tuantuan adjacent to player and test 3-hit kill
    const targetMonster = cave.monsters[0];
    expect(targetMonster).toBeDefined();
    if (targetMonster === undefined) return;
    targetMonster.x = 7;
    targetMonster.y = 4;
    targetMonster.hp = 3;

    expect(world.caveHitMonster({ x: 7, y: 4 }).ok).toBe(true);
    expect(targetMonster.hp).toBe(2);
    // Monster retaliated (-12 HP); hammer hit cost 4 stamina
    expect(world.stamina).toBe(100 - 4);
    expect(world.hp).toBe(100 - 12);

    expect(world.caveHitMonster({ x: 7, y: 4 }).ok).toBe(true);
    expect(targetMonster.hp).toBe(1);

    const killRes = world.caveHitMonster({ x: 7, y: 4 });
    expect(killRes.ok).toBe(true);
    expect(cave.monsters.some((m) => m.id === targetMonster.id)).toBe(false);
    expect(world.count("cave_ore")).toBeGreaterThanOrEqual(1);

    // Test C3 faint preserves cave_ore in bag
    const oreBeforeFaint = world.count("cave_ore");
    world.debug.setHp(12);
    const faintRes = world.debug.simulateCaveHit(12);
    expect(faintRes.fainted).toBe(true);
    expect(world.location).toBe("tent");
    expect(world.stamina).toBe(world.staminaMax);
    expect(world.hp).toBe(world.maxHp);
    expect(world.count("cave_ore")).toBe(oreBeforeFaint);
  });

  it("supports E2 trades (satchel once, sprinkler_basic repeatable) and E1 non-sellable unique relics", () => {
    const world = createReadyWorld();
    world.debug.revealCaveEntrance();
    world.debug.setDay(1); // Monday -> merchant present
    world.debug.addGold(200);
    world.debug.giveItem("cave_ore", 14);
    world.debug.giveItem("cave_crystal", 3);

    expect(world.caveTradeOffers()).toHaveLength(2);
    expect(world.tradeOffer("trade_satchel").ok).toBe(true);
    expect(world.count("satchel")).toBe(1);
    expect(world.gold).toBe(50);
    // Second satchel trade rejected
    expect(world.tradeOffer("trade_satchel").reason).toBe(RejectReason.NotUnlocked);

    // Basic sprinkler trade succeeds
    expect(world.tradeOffer("trade_sprinkler_basic").ok).toBe(true);
    expect(world.count("sprinkler_basic")).toBe(1);

    // E1 relic cannot be sold or shipped
    world.debug.giveItem("relic_clay_ball", 1);
    expect(world.sellPrice("relic_clay_ball")).toBe(0);
    expect(world.sell("relic_clay_ball", 1).ok).toBe(false);
  });

  it("plays merchant_cave_1..3 once per merchant visit after returning from cave", () => {
    const world = createReadyWorld();
    world.debug.setDay(1); // Monday
    world.syncPose({ x: 12.5, z: 4.5, yaw: 0 });
    // Before ever visiting cave -> normal shop dialogue
    expect(world.talk({ x: 12, y: 3 }).talkId).toBe("shop");

    world.debug.enterCaveNow();
    world.debug.exitCaveNow();
    expect(world.caveReturnedOnce).toBe(true);

    // 1st merchant day -> merchant_cave_1
    const t1 = world.talk({ x: 12, y: 3 });
    expect(t1.talkId).toBe("merchant_cave_1");
    expect(t1.openShop).toBe(true);
    expect(world.completeMerchantTalk("merchant_cave_1")).toBe(true);
    expect(world.merchantCaveLineSeen).toBe(1);
    // Same day second talk -> back to shop
    expect(world.talk({ x: 12, y: 3 }).talkId).toBe("shop");

    // Next merchant day (Wednesday, day 3) -> merchant_cave_2
    world.debug.setDay(3);
    expect(world.talk({ x: 12, y: 3 }).talkId).toBe("merchant_cave_2");
    expect(world.completeMerchantTalk("merchant_cave_2")).toBe(true);

    // Friday (day 5) -> merchant_cave_3
    world.debug.setDay(5);
    expect(world.talk({ x: 12, y: 3 }).talkId).toBe("merchant_cave_3");
    expect(world.completeMerchantTalk("merchant_cave_3")).toBe(true);
    expect(world.merchantCaveLineSeen).toBe(3);
  });

  it("migrates v8 saves safely (Case A/B/C) and round-trips v9 cave state", () => {
    const storage = memoryStorage();
    const world = createReadyWorld(storage);
    world.save();
    const v9Raw = JSON.parse(storage.read() ?? "{}") as Record<string, unknown>;
    expect(v9Raw["version"]).toBe(12);

    // Simulate v8 save where (15,18) was smashed and has a crop (Case C)
    const v8CaseC: Record<string, unknown> = {
      ...v9Raw,
      version: 8,
      rocks: (v9Raw["rocks"] as { x: number; y: number }[]).filter(
        (c) => !(c.x === 15 && c.y === 18),
      ),
      cells: [
        ...(v9Raw["cells"] as Record<string, unknown>[]),
        {
          x: 15,
          y: 18,
          tilled: true,
          watered: false,
          hasCrop: true,
          growth: 1,
          cropId: "taro",
          fruit: false,
          fruitReadyDay: 1,
          regrowLeft: 0,
          sprinkler: null,
        },
      ],
    };
    storage.write(JSON.stringify(v8CaseC));
    const loadedC = SimWorld.tryLoad(storage, loadDefaultContent()).world;
    expect(loadedC.hasCrop({ x: 15, y: 18 })).toBe(true);
    expect(loadedC.caveRevealed).toBe(false);
    expect(loadedC.caveEntrancePending).toBe(true);

    // Simulate v8 save where (15,18) was smashed and is empty (Case B)
    const v8CaseB: Record<string, unknown> = {
      ...v9Raw,
      version: 8,
      rocks: (v9Raw["rocks"] as { x: number; y: number }[]).filter(
        (c) => !(c.x === 15 && c.y === 18),
      ),
    };
    storage.write(JSON.stringify(v8CaseB));
    const loadedB = SimWorld.tryLoad(storage, loadDefaultContent()).world;
    expect(loadedB.terrainAt({ x: 15, y: 18 })).toBe(Terrain.CaveEntrance);
    expect(loadedB.caveRevealed).toBe(true);
  });

  it("routes cave interaction targets (ladder, ore, monster, fragment) accurately", () => {
    const world = createReadyWorld();
    world.debug.enterCaveNow();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    // Standing at (7,2) facing north toward ladder (7,1)
    const ladderTarget = pickCaveKeyboardTarget(world, { x: 7, y: 2 }, Math.PI, null);
    expect(ladderTarget).toEqual({
      kind: "exit",
      cell: { x: 7, y: 1 },
      label: world.text.prompts.exitCave,
      actionable: true,
    });

    // Adjacent ore with hammer held
    const ore = cave.ores[0];
    expect(ore).toBeDefined();
    if (ore !== undefined) {
      const oreTarget = describeCaveCellAction(
        world,
        { x: ore.x - 1, y: ore.y },
        { x: ore.x, y: ore.y },
      );
      expect(oreTarget?.kind).toBe("ore");
      expect(oreTarget?.actionable).toBe(true);
      expect(oreTarget?.label).toBe(world.text.prompts.mineOre);

      // Out of reach ore is not actionable and has empty label
      const farOre = describeCaveCellAction(world, { x: 7, y: 2 }, { x: ore.x, y: ore.y });
      expect(farOre?.actionable).toBe(false);
      expect(farOre?.label).toBe("");
    }

    // Adjacent monster with hammer (weapon) held
    const monster = cave.monsters[0];
    expect(monster).toBeDefined();
    if (monster !== undefined) {
      const hitTarget = describeCaveCellAction(
        world,
        { x: monster.x, y: monster.y - 1 },
        { x: monster.x, y: monster.y },
      );
      expect(hitTarget?.kind).toBe("monster");
      expect(hitTarget?.actionable).toBe(true);
      expect(hitTarget?.label).toBe(world.text.prompts.hitMonster);
    }

    // Same-cell or adjacent fragment is actionable
    const frag = world.caveLayer1.fragments[0];
    expect(frag).toBeDefined();
    if (frag !== undefined) {
      const fragTarget = describeCaveCellAction(
        world,
        { x: frag.x, y: frag.y },
        { x: frag.x, y: frag.y },
      );
      expect(fragTarget?.kind).toBe("fragment");
      expect(fragTarget?.actionable).toBe(true);
      expect(fragTarget?.label).toBe(world.text.prompts.pickFragment);
    }

    // Zero permanent labels: empty floor or unequipped tool yields no actionable label
    const emptyFloor = describeCaveCellAction(world, { x: 7, y: 2 }, { x: 7, y: 3 });
    expect(emptyFloor).toBeNull();
    // Switch to empty hand -> ore is not actionable and label stays empty
    for (let i = 0; i < world.hotbarSlots; i += 1) {
      if (world.bag.slot(i) === null) {
        world.selectSlot(i);
        break;
      }
    }
    if (ore !== undefined) {
      const noHammer = describeCaveCellAction(
        world,
        { x: ore.x - 1, y: ore.y },
        { x: ore.x, y: ore.y },
      );
      expect(noHammer?.actionable).toBe(false);
      expect(noHammer?.label).toBe("");
    }
  });

  it("builds seamless outer rock shroud and clamps cave camera across 16:9, 16:10, and ultrawide", () => {
    const content = loadDefaultContent();
    const adapter = new CaveAreaAdapter(content.caveLayer1);

    const shroud = adapter.root.getObjectByName("CaveOuterRockShroud");
    expect(shroud).toBeInstanceOf(Mesh);
    if (shroud instanceof Mesh) {
      expect(shroud.material).toBeInstanceOf(ShaderMaterial);
      const mat = shroud.material as ShaderMaterial;
      expect(mat.transparent).toBe(true);
      expect(mat.depthWrite).toBe(false);
      expect(mat.toneMapped).toBe(false);
      expect(mat.fragmentShader).toContain("smoothstep");
    }

    const voidPlate = adapter.root.getObjectByName("CaveVoidPlate");
    expect(voidPlate).toBeInstanceOf(Mesh);
    if (voidPlate instanceof Mesh) {
      expect(voidPlate.material).toBeInstanceOf(MeshBasicMaterial);
      expect((voidPlate.material as MeshBasicMaterial).toneMapped).toBe(false);
    }

    // Verify camera clamping keeps full viewport inside outer skirt at west room (x=1) and all edges
    const halfH = CAMERA_ORTHO_SIZE * 0.5;
    const sinPitch = Math.sin(Math.abs(CAMERA_PITCH_RAD));
    const halfZ = halfH / sinPitch;
    const minSkirtX = CAVE_ORIGIN.x - CAVE_SKIRT_SIZE;
    const maxSkirtX = CAVE_ORIGIN.x + content.caveLayer1.width + CAVE_SKIRT_SIZE;
    const minSkirtZ = CAVE_ORIGIN.z - CAVE_SKIRT_SIZE;
    const maxSkirtZ = CAVE_ORIGIN.z + content.caveLayer1.height + CAVE_SKIRT_SIZE;

    for (const aspect of [16 / 10, 16 / 9, 21 / 9, 32 / 9]) {
      const halfW = halfH * aspect;
      const boundaryCells = [
        { x: 1, y: 3 },
        { x: 1, y: 8 },
        { x: 14, y: 4 },
        { x: 7, y: 1 },
        { x: 7, y: 12 },
      ];
      for (const cell of boundaryCells) {
        const focus = adapter.cellToWorld(cell);
        focus.y = 0.55;
        adapter.clampCameraFocus(focus, halfW, halfH, CAMERA_PITCH_RAD);
        expect(focus.x - halfW).toBeGreaterThanOrEqual(minSkirtX);
        expect(focus.x + halfW).toBeLessThanOrEqual(maxSkirtX);
        expect(focus.z - halfZ).toBeGreaterThanOrEqual(minSkirtZ);
        expect(focus.z + halfZ).toBeLessThanOrEqual(maxSkirtZ);
      }
    }
  });

  it("completes full-material cave trade closure with bag expansion and full-bag/reserved-slot protection", () => {
    // 1. Full-material satchel trade -> deducts exact materials & gold -> equips to 12 slots -> blocks repeat
    const world = createReadyWorld();
    world.debug.revealCaveEntrance();
    world.debug.setDay(1); // Monday -> merchant present
    world.debug.addGold(150);
    world.debug.giveItem("cave_ore", 8);
    world.debug.giveItem("cave_crystal", 2);
    const goldBefore = world.gold;
    const revBefore = world.revision;

    expect(world.ownsCaveTradeResult("satchel")).toBe(false);
    expect(world.bag.capacity).toBe(6);

    const res = world.tradeOffer("trade_satchel");
    expect(res.ok).toBe(true);
    expect(world.revision).toBeGreaterThan(revBefore);
    expect(world.count("cave_ore")).toBe(0);
    expect(world.count("cave_crystal")).toBe(0);
    expect(world.gold).toBe(goldBefore - 150);
    expect(world.count("satchel")).toBe(1);
    expect(world.ownsCaveTradeResult("satchel")).toBe(true);

    // Equip satchel -> capacity expands immediately from 6 to 12, and oncePerSave remains owned
    let satchelSlot = -1;
    for (let i = 0; i < world.bag.capacity; i += 1) {
      if (world.bag.slot(i)?.id === "satchel") {
        satchelSlot = i;
        break;
      }
    }
    expect(satchelSlot).toBeGreaterThanOrEqual(0);
    expect(world.equipPackSlot(satchelSlot).ok).toBe(true);
    expect(world.bag.capacity).toBe(12);
    expect(world.equippedPackId).toBe("satchel");
    expect(world.ownsCaveTradeResult("satchel")).toBe(true);

    // Repeat trade stays blocked even after equipping satchel (0 in bag slots, 1 equipped)
    world.debug.addGold(200);
    world.debug.giveItem("cave_ore", 8);
    world.debug.giveItem("cave_crystal", 2);
    expect(world.tradeOffer("trade_satchel").reason).toBe(RejectReason.NotUnlocked);
    expect(world.count("cave_ore")).toBe(8);
    expect(world.count("cave_crystal")).toBe(2);

    // 2. Full bag with surplus materials: non-pack trade rejects cleanly without losing materials; satchel auto-equips when pack slot is empty (PR #53 P2 fix)
    const fullBagWorld = createReadyWorld();
    fullBagWorld.debug.revealCaveEntrance();
    fullBagWorld.debug.setDay(1);
    fullBagWorld.debug.addGold(200);
    fullBagWorld.debug.giveItem("cave_ore", 10);
    fullBagWorld.debug.giveItem("cave_crystal", 5);
    for (const filler of ["fruit", "fish", "taro", "shell_clam", "shell_conch", "shell_pearl"]) {
      if (fullBagWorld.bag.slots.every((s) => s !== null)) {
        break;
      }
      fullBagWorld.debug.giveItem(filler, 1);
    }
    expect(fullBagWorld.bag.slots.every((s) => s !== null)).toBe(true);
    const fullGoldBefore = fullBagWorld.gold;
    const sprinklerFullRes = fullBagWorld.tradeOffer("trade_sprinkler_basic");
    expect(sprinklerFullRes.ok).toBe(false);
    expect(sprinklerFullRes.reason).toBe(RejectReason.InventoryFull);
    expect(fullBagWorld.count("cave_ore")).toBe(10);
    expect(fullBagWorld.count("cave_crystal")).toBe(5);
    expect(fullBagWorld.gold).toBe(fullGoldBefore);

    // Satchel auto-equips to empty pack slot even on a full bag
    const satchelFullRes = fullBagWorld.tradeOffer("trade_satchel");
    expect(satchelFullRes.ok).toBe(true);
    expect(fullBagWorld.equippedPackId).toBe("satchel");
    expect(fullBagWorld.bag.capacity).toBe(12);
    expect(fullBagWorld.count("cave_ore")).toBe(2);
    expect(fullBagWorld.count("cave_crystal")).toBe(3);
    expect(fullBagWorld.gold).toBe(fullGoldBefore - 150);

    // 3. Full bag (with exact-count materials freeing 1 slot) succeeds without losing items
    const exactFullWorld = createReadyWorld();
    exactFullWorld.debug.revealCaveEntrance();
    exactFullWorld.debug.setDay(1);
    exactFullWorld.debug.addGold(200);
    exactFullWorld.debug.giveItem("cave_ore", 8);
    exactFullWorld.debug.giveItem("cave_crystal", 5);
    for (const filler of ["fruit", "fish", "taro", "shell_clam", "shell_conch", "shell_pearl"]) {
      if (exactFullWorld.bag.slots.every((s) => s !== null)) {
        break;
      }
      exactFullWorld.debug.giveItem(filler, 1);
    }
    expect(exactFullWorld.bag.slots.every((s) => s !== null)).toBe(true);
    expect(exactFullWorld.tradeOffer("trade_satchel").ok).toBe(true);
    expect(exactFullWorld.count("satchel")).toBe(1);
    expect(exactFullWorld.count("cave_ore")).toBe(0);
    expect(exactFullWorld.count("cave_crystal")).toBe(3);

    // 4. Reserved fishing-rod slot: 5/6 occupied (1 empty reserved) + surplus materials rejects non-pack trade cleanly without losing items
    const rodReservedWorld = SimWorld.createNew(loadDefaultContent(), memoryStorage());
    rodReservedWorld.debug.setOpeningSeen(true);
    rodReservedWorld.debug.completeQuest();
    rodReservedWorld.debug.setRestTold(true);
    rodReservedWorld.debug.revealCaveEntrance();
    rodReservedWorld.debug.setDay(1);
    rodReservedWorld.debug.addGold(200);
    rodReservedWorld.debug.giveItem("cave_ore", 10);
    rodReservedWorld.debug.giveItem("cave_crystal", 5);
    for (const filler of ["fruit", "fish", "taro", "shell_clam", "shell_conch"]) {
      if (rodReservedWorld.bag.slots.filter((s) => s === null).length <= 1) {
        break;
      }
      rodReservedWorld.debug.giveItem(filler, 1);
    }
    expect(rodReservedWorld.bag.slots.filter((s) => s === null).length).toBe(1);
    const rodGoldBefore = rodReservedWorld.gold;
    const rodRes = rodReservedWorld.tradeOffer("trade_sprinkler_basic");
    expect(rodRes.ok).toBe(false);
    expect(rodRes.reason).toBe(RejectReason.InventoryFull);
    expect(rodReservedWorld.count("sprinkler_basic")).toBe(0);
    expect(rodReservedWorld.count("cave_ore")).toBe(10);
    expect(rodReservedWorld.count("cave_crystal")).toBe(5);
    expect(rodReservedWorld.gold).toBe(rodGoldBefore);

    // 5. Repeatable trade_sprinkler_basic succeeds multiple times and stops cleanly when short of materials
    const repeatWorld = createReadyWorld();
    repeatWorld.debug.revealCaveEntrance();
    repeatWorld.debug.setDay(1);
    repeatWorld.debug.giveItem("cave_ore", 12);
    repeatWorld.debug.giveItem("cave_crystal", 2);
    expect(repeatWorld.tradeOffer("trade_sprinkler_basic").ok).toBe(true);
    expect(repeatWorld.tradeOffer("trade_sprinkler_basic").ok).toBe(true);
    expect(repeatWorld.count("sprinkler_basic")).toBe(2);
    expect(repeatWorld.count("cave_ore")).toBe(0);
    expect(repeatWorld.count("cave_crystal")).toBe(0);
    expect(repeatWorld.tradeOffer("trade_sprinkler_basic").reason).toBe(RejectReason.MissingItem);
  });
});
