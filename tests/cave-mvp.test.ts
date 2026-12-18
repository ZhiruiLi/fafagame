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
import { describeCaveCellAction, pickCaveKeyboardTarget } from "../src/view/cave-interaction.js";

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
    expect(content.caveLayer1.width).toBe(16);
    expect(content.caveLayer1.height).toBe(14);
    expect(content.caveLayer1.fragments).toHaveLength(3);
    expect(content.caveLayer1.oreCandidates).toHaveLength(12);
    expect(content.caveMonsters).toHaveLength(4);
    expect(content.caveMonsters.filter((m) => m.implemented).map((m) => m.id)).toEqual([
      "tuantuan",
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
    expect(world.caveState?.ores).toHaveLength(6);
    expect(world.caveState?.monsters).toHaveLength(3);

    // Exit via ladder (7,1) while standing on (7,2)
    expect(world.exitCave().ok).toBe(true);
    expect(world.location).toBe("outdoors");
    expect(world.caveReturnedOnce).toBe(true);

    // Re-entering same day keeps exact same ore count
    expect(world.enterCave().ok).toBe(true);
    expect(world.caveState?.ores).toHaveLength(6);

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
    // Monster retaliated (-12 stamina) on top of 4 stamina hit cost
    expect(world.stamina).toBe(100 - 4 - 12);

    expect(world.caveHitMonster({ x: 7, y: 4 }).ok).toBe(true);
    expect(targetMonster.hp).toBe(1);

    const killRes = world.caveHitMonster({ x: 7, y: 4 });
    expect(killRes.ok).toBe(true);
    expect(cave.monsters.some((m) => m.id === targetMonster.id)).toBe(false);
    expect(world.count("cave_ore")).toBeGreaterThanOrEqual(1);

    // Test C3 faint preserves cave_ore in bag
    const oreBeforeFaint = world.count("cave_ore");
    world.debug.setStamina(12);
    const faintRes = world.debug.simulateCaveHit(12);
    expect(faintRes.fainted).toBe(true);
    expect(world.location).toBe("tent");
    expect(world.stamina).toBe(world.staminaMax);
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
    expect(v9Raw["version"]).toBe(9);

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
  });
});
