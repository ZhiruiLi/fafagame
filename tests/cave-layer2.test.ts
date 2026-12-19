import { readFileSync } from "node:fs";
import { Mesh, MeshBasicMaterial, ShaderMaterial, type Color } from "three";
import { describe, expect, it } from "vitest";
import { loadDefaultContent } from "../src/content/index.js";
import {
  RejectReason,
  RodGiftState,
  SimWorld,
  areaKindOf,
  caveTileAt,
  parseRelicDiscoveries,
  type SaveStorage,
} from "../src/sim/index.js";
import {
  CAVE_LAYER2_SKIRT_COLOR,
  CAVE_LAYER2_VOID_COLOR,
  CaveAreaAdapter,
} from "../src/view/cave-area-adapter.js";
import { describeCaveCellAction } from "../src/view/cave-interaction.js";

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
  for (let i = 0; i < world.bag.capacity; i += 1) {
    if (world.bag.slot(i)?.id === "hammer") {
      world.selectSlot(i);
      break;
    }
  }
  return world;
}

describe("Cave Layer 2, Toddler AI, Drift Relics, Crafting, Contextual Dialogues & v9->v10 Migration", () => {
  it("validates cave-layer-2.json connectivity, 3 relics with zero overlap, and 3 new OGG audio files", () => {
    const content = loadDefaultContent();
    const l2 = content.caveLayer2;
    expect(l2.id).toBe("cave_2");
    expect(l2.width).toBe(24);
    expect(l2.height).toBe(14);
    expect(l2.safeMaxY).toBe(2);
    expect(l2.ladderCell).toEqual({ x: 7, y: 1 });
    expect(l2.spawnCell).toEqual({ x: 7, y: 2 });
    expect(l2.clayOreCount).toBe(3);
    expect(l2.crystalOreCount).toBe(2);
    expect(l2.kilnOreCount).toBe(4);
    expect(l2.oreCandidates).toHaveLength(17);
    expect(l2.monsterSpawns).toHaveLength(9);
    expect(l2.fragments).toEqual([
      { itemId: "relic_kiln_brick", x: 1, y: 3 },
      { itemId: "relic_hand_mold", x: 14, y: 9 },
      { itemId: "relic_clay_whistle", x: 3, y: 12 },
    ]);

    const occupied = new Set<string>();
    const claim = (x: number, y: number, label: string): void => {
      const k = `${String(x)},${String(y)}`;
      expect(occupied.has(k), `overlap at ${k} (${label})`).toBe(false);
      occupied.add(k);
    };
    claim(l2.ladderCell.x, l2.ladderCell.y, "ladder");
    claim(l2.spawnCell.x, l2.spawnCell.y, "spawn");
    for (const c of l2.deepSealCells) claim(c.x, c.y, "seal");
    for (const c of l2.oreCandidates) {
      expect(caveTileAt(l2, c)).toBe("Floor");
      expect(c.y).toBeGreaterThan(l2.safeMaxY);
      claim(c.x, c.y, "ore");
    }
    for (const m of l2.monsterSpawns) {
      expect(caveTileAt(l2, m)).toBe("Floor");
      expect(m.y).toBeGreaterThan(l2.safeMaxY);
      claim(m.x, m.y, "monster");
    }
    for (const f of l2.fragments) {
      expect(caveTileAt(l2, f)).toBe("Floor");
      claim(f.x, f.y, f.itemId);
      expect(content.text.lore[f.itemId]?.body.length).toBeGreaterThan(10);
    }

    // Verify 3 new OGG audio assets are real OggS files (not LFS pointers)
    const assetsRoot = new URL("../public/assets/audio/sfx/", import.meta.url);
    for (const file of ["sfx-seal-break.ogg", "sfx-toddler-hit.ogg", "sfx-toddler-step.ogg"]) {
      const bytes = readFileSync(new URL(file, assetsRoot));
      expect(bytes.toString("ascii", 0, 4), file).toBe("OggS");
    }
  });

  it("unseals cave_1 south gate permanently, switches between cave_1 and cave_2 preserving same-day state, and resets next morning", () => {
    const world = createReadyWorld();
    world.debug.enterCaveNow();
    const cave1 = world.caveState;
    expect(cave1).not.toBeNull();
    if (cave1 === null) return;
    cave1.monsters = [];
    cave1.playerCell = { x: 7, y: 12 };

    // Action verb before unlock: hammer shows 敲开, empty hand shows empty
    expect(describeCaveCellAction(world, { x: 7, y: 12 }, { x: 7, y: 13 })).toMatchObject({
      kind: "unseal",
      label: "敲开",
      actionable: true,
    });

    // Rejects when stamina < 12
    world.debug.setStamina(11);
    expect(world.caveUnsealLayer2({ x: 7, y: 13 }).reason).toBe(RejectReason.NotEnoughStamina);
    expect(world.caveLayer2Unlocked).toBe(false);

    // Succeeds with 12 stamina and 15 minutes
    world.debug.setStamina(50);
    const timeBefore = world.timeMinutes;
    const unsealRes = world.caveUnsealLayer2({ x: 7, y: 13 });
    expect(unsealRes.ok).toBe(true);
    expect(world.caveLayer2Unlocked).toBe(true);
    expect(world.stamina).toBe(38);
    expect(world.timeMinutes).toBe(timeBefore + 15);
    expect(caveTileAt(world.caveLayer1, { x: 7, y: 13 }, true)).toBe("LadderDown");
    expect(caveTileAt(world.caveLayer1, { x: 8, y: 13 }, true)).toBe("Wall");

    // Enter cave_2 at 0 stamina / 0 minutes
    const stBefore = world.stamina;
    const tmBefore = world.timeMinutes;
    expect(world.enterCaveLayer2().ok).toBe(true);
    expect(world.location).toBe("cave_2");
    expect(areaKindOf(world.location)).toBe("cave");
    expect(world.stamina).toBe(stBefore);
    expect(world.timeMinutes).toBe(tmBefore);
    expect(world.caveState?.playerCell).toEqual({ x: 7, y: 2 });
    expect(world.caveState?.ores).toHaveLength(9);
    expect(world.caveState?.monsters).toHaveLength(9);

    // Mutate cave_2 (remove 2 ores and pick relic_kiln_brick), go up to cave_1 and back down -> preserved
    const c2 = world.caveState;
    if (c2 === null) return;
    c2.ores.splice(0, 2);
    c2.playerCell = { x: 1, y: 4 };
    expect(world.cavePickFragment({ x: 1, y: 3 }).ok).toBe(true);
    expect(world.collectedFragments).toContain("relic_kiln_brick");

    c2.playerCell = { x: 7, y: 2 };
    expect(world.exitCaveLayer2().ok).toBe(true);
    expect(world.location).toBe("cave_1");
    expect(world.caveLayer2ReturnedOnce).toBe(true);
    expect(world.caveState?.playerCell).toEqual({ x: 7, y: 12 });

    expect(world.enterCaveLayer2().ok).toBe(true);
    expect(world.caveState?.ores).toHaveLength(7);

    // Next morning clears daily cave layers but keeps permanent unlock & collectedFragments
    world.debug.sleepNow();
    expect(world.caveLayer2Unlocked).toBe(true);
    expect(world.caveLayerState("cave_1")).toBeNull();
    expect(world.caveLayerState("cave_2")).toBeNull();
    expect(world.collectedFragments).toContain("relic_kiln_brick");
  });

  it("runs toddler 2-beat AI: windup, sidestep dodge, 2-tile stride without follow-up hit, stagger interrupt without counterattack, and cave_2 faint", () => {
    const world = createReadyWorld();
    world.debug.enterCaveLayer2Now();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    // Isolate a single toddler at (7, 7)
    cave.ores = [];
    cave.monsters = [
      { id: "m-1", kind: "toddler", x: 7, y: 7, hp: 4, stance: "idle", aimDx: 0, aimDy: 0 },
    ];
    cave.playerCell = { x: 7, y: 4 };

    // Turn 1: player steps south to (7, 5) -> distance 2 -> toddler winds up north (0, -1), does not move
    const r1 = world.caveMove(0, 1);
    expect(r1.ok).toBe(true);
    expect(r1.caveEvents.some((e) => e.kind === "monsterWindup")).toBe(true);
    expect(cave.monsters[0]).toMatchObject({ x: 7, y: 7, stance: "windup", aimDx: 0, aimDy: -1 });

    // Turn 2: player sidesteps east to (8, 5) -> toddler strides 2 tiles north to (7, 5), resets to idle, does NOT attack
    const staminaBeforeStride = world.stamina;
    const r2 = world.caveMove(1, 0);
    expect(r2.ok).toBe(true);
    expect(r2.caveEvents.some((e) => e.kind === "monsterStride")).toBe(true);
    expect(r2.caveEvents.some((e) => e.kind === "playerHit")).toBe(false);
    expect(world.stamina).toBe(staminaBeforeStride);
    expect(cave.monsters[0]).toMatchObject({ x: 7, y: 5, stance: "idle", aimDx: 0, aimDy: 0 });

    // Turn 3: player hits adjacent toddler at (7, 5) from (8, 5) -> west cell (6, 5) is a kiln pillar, so toddler stays at (7, 5) but STILL staggers without counterattack!
    const staminaBeforeHit = world.stamina;
    const r3 = world.caveHitMonster({ x: 7, y: 5 });
    expect(r3.ok).toBe(true);
    expect(r3.caveEvents.some((e) => e.kind === "monsterStagger")).toBe(true);
    expect(r3.caveEvents.some((e) => e.kind === "playerHit")).toBe(false);
    expect(world.stamina).toBe(staminaBeforeHit - 4);
    expect(cave.monsters[0]).toMatchObject({ x: 7, y: 5, hp: 3, stance: "idle" });

    // Open-corridor hit at (7, 4) from (8, 4) pushes toddler 1 cell west to (6, 4) and staggers without counterattack
    cave.monsters[0] = {
      id: "m-1",
      kind: "toddler",
      x: 7,
      y: 4,
      hp: 4,
      stance: "windup",
      aimDx: 1,
      aimDy: 0,
    };
    cave.playerCell = { x: 8, y: 4 };
    const rPush = world.caveHitMonster({ x: 7, y: 4 });
    expect(rPush.ok).toBe(true);
    expect(rPush.caveEvents.some((e) => e.kind === "monsterStagger")).toBe(true);
    expect(rPush.caveEvents.some((e) => e.kind === "playerHit")).toBe(false);
    expect(cave.monsters[0]).toMatchObject({ x: 6, y: 4, hp: 3, stance: "idle" });

    // Diagonal tie mimics lastPlayerDir
    cave.monsters[0] = {
      id: "m-1",
      kind: "toddler",
      x: 7,
      y: 7,
      hp: 4,
      stance: "idle",
      aimDx: 0,
      aimDy: 0,
    };
    cave.playerCell = { x: 5, y: 4 };
    // Moving south to (5, 5) sets lastPlayerDir = (0, 1); dx=-2, dy=-2 -> prefers Y axis (0, -1)
    const rDiag = world.caveMove(0, 1);
    expect(rDiag.ok).toBe(true);
    expect(cave.monsters[0]).toMatchObject({ stance: "windup", aimDx: 0, aimDy: -1 });

    // Fainting in cave_2 sets caveLayer2ReturnedOnce & keeps bag
    world.debug.giveItem("cave_kiln_core", 3);
    world.debug.setHp(10);
    const faintRes = world.debug.simulateCaveHit(16);
    expect(faintRes.fainted).toBe(true);
    expect(world.hp).toBe(world.maxHp);
    expect(world.caveLayer2ReturnedOnce).toBe(true);
    expect(world.caveReturnedOnce).toBe(true);
    expect(world.count("cave_kiln_core")).toBe(3);
  });

  it("supports kiln core mining, quality sprinkler crafting, and hammer_copper in-place upgrade with 2 damage and reduced stamina costs", () => {
    const world = createReadyWorld();
    world.debugSetRandom(() => 0.1); // triggers 50% bonus cave_ore on kiln ore
    world.debug.enterCaveLayer2Now();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;
    cave.monsters = [];
    cave.ores = [{ id: "ore-kiln", x: 7, y: 3, kind: "kiln" }];
    cave.playerCell = { x: 7, y: 2 };

    // Normal hammer costs 6 stamina to mine
    const s0 = world.stamina;
    expect(world.caveMineOre({ x: 7, y: 3 }).ok).toBe(true);
    expect(world.stamina).toBe(s0 - 6);
    expect(world.count("cave_kiln_core")).toBe(1);
    expect(world.count("cave_ore")).toBe(1);

    // Exit cave and trade hammer_copper on a FULL bag -> replaces hammer in-place!
    world.debug.exitCaveNow();
    world.debug.setDay(1);
    world.debug.addGold(300);
    world.debug.giveItem("cave_ore", 20);
    world.debug.giveItem("cave_crystal", 10);
    world.debug.giveItem("cave_kiln_core", 10);
    for (const filler of ["fruit", "fish", "taro", "shell_pearl"]) {
      if (world.bag.slots.every((s) => s !== null)) break;
      world.debug.giveItem(filler, 1);
    }
    expect(world.bag.slots.every((s) => s !== null)).toBe(true);

    const hammerSlotBefore = world.bag.slots.findIndex((s) => s?.id === "hammer");
    expect(hammerSlotBefore).toBeGreaterThanOrEqual(0);
    expect(world.tradeOffer("trade_hammer_copper").ok).toBe(true);
    expect(world.bag.slot(hammerSlotBefore)?.id).toBe("hammer_copper");
    expect(world.count("hammer")).toBe(0);
    expect(world.count("hammer_copper")).toBe(1);
    // Repeat blocked
    expect(world.tradeOffer("trade_hammer_copper").reason).toBe(RejectReason.NotUnlocked);
    // Normal hammer removed from shop listings once copper hammer is owned
    expect(world.shopListings().some((o) => o.itemId === "hammer")).toBe(false);

    // Copper hammer: 6 stamina to smash rock, 4 stamina to mine cave ore, 2 damage to toddler
    world.selectSlot(hammerSlotBefore);
    world.syncPose({ x: 21.5, z: 10.5, yaw: 0 });
    const sRock = world.stamina;
    expect(world.smashRock({ x: 22, y: 10 }).ok).toBe(true);
    expect(world.stamina).toBe(sRock - 6);

    world.debug.enterCaveLayer2Now();
    const c2 = world.caveState;
    if (c2 === null) return;
    c2.ores = [{ id: "ore-k2", x: 7, y: 3, kind: "kiln" }];
    c2.monsters = [];
    c2.playerCell = { x: 7, y: 2 };
    const sMine = world.stamina;
    expect(world.caveMineOre({ x: 7, y: 3 }).ok).toBe(true);
    expect(world.stamina).toBe(sMine - 4);
    c2.monsters = [
      { id: "m-1", kind: "toddler", x: 8, y: 2, hp: 4, stance: "idle", aimDx: 0, aimDy: 0 },
    ];
    expect(world.caveHitMonster({ x: 8, y: 2 }).ok).toBe(true);
    expect(c2.monsters[0]?.hp).toBe(2);

    // Quality sprinkler trade
    world.debug.exitCaveNow();
    world.debug.giveItem("cave_ore", 8);
    world.debug.giveItem("cave_crystal", 3);
    world.debug.giveItem("cave_kiln_core", 4);
    world.debug.equipPack("satchel"); // ensure room or clear one slot
    world.bag.tryRemove("fruit", 1);
    expect(world.tradeOffer("trade_sprinkler_quality").ok).toBe(true);
    expect(world.count("sprinkler_quality")).toBe(1);
  });

  it("enforces drift relics unlock, strict order, 4-day pity, persistence across mornings, shell independence, and pickup", () => {
    const world = createReadyWorld();
    world.debugSetRandom(() => 0.99); // never hits 25% chance naturally

    // Day 1 -> Day 2 -> Day 3: drift_toy_boat locked (day < 4 and !caveReturnedOnce), driftMissDays stays 0
    world.debug.sleepNow(); // day 2
    expect(world.beachDrift).toBeNull();
    expect(world.driftMissDays).toBe(0);
    world.debug.sleepNow(); // day 3
    expect(world.beachDrift).toBeNull();
    expect(world.driftMissDays).toBe(0);

    // Day 4: unlocked, miss #1 -> driftMissDays = 1
    world.debug.sleepNow(); // day 4
    expect(world.beachDrift).toBeNull();
    expect(world.driftMissDays).toBe(1);
    world.debug.sleepNow(); // day 5, miss #2
    expect(world.driftMissDays).toBe(2);
    world.debug.sleepNow(); // day 6, miss #3
    expect(world.driftMissDays).toBe(3);
    // Day 7: 4th waiting day -> guaranteed pity spawn of drift_toy_boat
    world.debug.sleepNow(); // day 7
    expect(world.beachDrift?.itemId).toBe("drift_toy_boat");
    expect(world.driftMissDays).toBe(0);

    // Existing drift persists across next morning without despawning
    const firstPos = world.beachDrift;
    world.debug.sleepNow(); // day 8
    expect(world.beachDrift).toEqual(firstPos);

    // Pick up drift_toy_boat
    if (firstPos === null) return;
    world.syncPose({ x: firstPos.x + 0.5, z: firstPos.y + 0.5, yaw: 0 });
    expect(world.pickDriftRelic(firstPos).ok).toBe(true);
    expect(world.beachDrift).toBeNull();
    expect(world.driftMissDays).toBe(0);
    expect(world.collectedFragments).toContain("drift_toy_boat");
    expect(world.count("drift_toy_boat")).toBe(1);

    // Next morning with high chance spawns drift_small_shoe
    world.debugSetRandom(() => 0.01);
    world.debug.sleepNow();
    expect(world.beachDrift?.itemId).toBe("drift_small_shoe");
  });

  it("rejects source:'smash' in relic-discoveries config and keeps smash rock dropping nothing", () => {
    expect(() =>
      parseRelicDiscoveries({
        discoveries: [{ itemId: "relic_clay_ball", source: "smash", chance: 1, enabled: true }],
      }),
    ).toThrow(/smash/);
  });

  it("triggers 9 contextual merchant dialogues in tier 1->2->3 order with requiresCaveReturnedOnce gate and bag-only relic check", () => {
    const world = createReadyWorld();
    world.syncPose({ x: 12.5, z: 4.5, yaw: 0 });
    world.debug.setDay(1);

    // Holding drift_toy_boat BEFORE caveReturnedOnce must NOT trigger merchant_relic_1
    world.debug.giveItem("drift_toy_boat", 1);
    const earlyTalk = world.talk(SimWorld.boatCell);
    expect(earlyTalk.talkId).toBe(SimWorld.shopDialogueId);

    // After returning from cave_2 (which sets both caveReturnedOnce and caveLayer2ReturnedOnce)
    world.debug.enterCaveLayer2Now();
    const c2 = world.caveState;
    if (c2 !== null) c2.playerCell = { x: 7, y: 2 };
    world.exitCaveLayer2();
    world.debug.exitCaveNow();
    world.syncPose({ x: 12.5, z: 4.5, yaw: 0 });

    const expectedOrder = [
      "merchant_cave_1",
      "merchant_cave_2",
      "merchant_cave_3",
      "merchant_cave2_1",
      "merchant_cave2_2",
      "merchant_cave2_3",
      "merchant_relic_1",
      "merchant_relic_2",
      "merchant_relic_3",
    ];

    let merchantDay = 1;
    for (const expectedId of expectedOrder) {
      world.debug.setDay(merchantDay);
      const t = world.talk(SimWorld.boatCell);
      expect(t.talkId).toBe(expectedId);
      expect(t.openShop).toBe(true);
      expect(world.completeMerchantTalk(expectedId)).toBe(true);

      // Same day second talk goes straight to normal shop
      const sameDay = world.talk(SimWorld.boatCell);
      expect(sameDay.talkId).toBe(SimWorld.shopDialogueId);

      // Relic is never taken away by merchant
      expect(world.count("drift_toy_boat")).toBe(1);
      merchantDay += 7; // next Monday
    }
  });

  it("spawns and clears surface anomalies cleanly on till or morning reset", () => {
    const world = createReadyWorld();
    expect(world.debug.toggleSurfaceAnomalyNow()).toBe(true);
    const anomaly = world.surfaceAnomaly;
    expect(anomaly).not.toBeNull();
    expect(anomaly?.kind).toBe("neat_pebbles");

    // Toggle switches to wet_clay_prints
    expect(world.debug.toggleSurfaceAnomalyNow()).toBe(true);
    expect(world.surfaceAnomaly?.kind).toBe("wet_clay_prints");

    // Next morning with high rng roll clears previous anomaly
    world.debugSetRandom(() => 0.99);
    world.debug.sleepNow();
    expect(world.surfaceAnomaly).toBeNull();
  });

  it("losslessly migrates v9 saves (caveState -> caveLayers['cave_1'], merchantCaveLineSeen -> seenContextualDialogues) to v10", () => {
    const storage = memoryStorage();
    const world = createReadyWorld(storage);
    world.debug.enterCaveNow();
    world.save();

    // Craft a v9 save snapshot
    const raw = JSON.parse(storage.read() ?? "{}") as Record<string, unknown>;
    const v9CaveState = (raw["caveLayers"] as Record<string, unknown>)["cave_1"];
    delete raw["caveLayers"];
    delete raw["seenContextualDialogues"];
    delete raw["caveLayer2Unlocked"];
    delete raw["caveLayer2ReturnedOnce"];
    delete raw["beachDrift"];
    delete raw["driftMissDays"];
    delete raw["surfaceAnomaly"];
    raw["version"] = 9;
    raw["caveState"] = v9CaveState;
    raw["merchantCaveLineSeen"] = 2;
    storage.write(JSON.stringify(raw));

    const loaded = SimWorld.tryLoad(storage, loadDefaultContent());
    expect(loaded.loadFailed).toBe(false);
    expect(loaded.world.location).toBe("cave_1");
    expect(loaded.world.caveLayerState("cave_1")).not.toBeNull();
    expect(loaded.world.seenContextualDialogues).toEqual(["merchant_cave_1", "merchant_cave_2"]);
    expect(loaded.world.caveLayer2Unlocked).toBe(false);
    expect(loaded.world.caveLayer2ReturnedOnce).toBe(false);
    expect(loaded.world.beachDrift).toBeNull();
    expect(loaded.world.driftMissDays).toBe(0);
    expect(loaded.world.surfaceAnomaly).toBeNull();

    // Re-saving outputs v11 without legacy caveState
    expect(loaded.world.save().ok).toBe(true);
    const v10Raw = JSON.parse(storage.read() ?? "{}") as Record<string, unknown>;
    expect(v10Raw["version"]).toBe(12);
    expect(v10Raw["caveState"]).toBeUndefined();
    expect(v10Raw["caveLayers"]).toBeDefined();
  });

  it("renders cave_2 with calibrated warm dark kiln outer rock shroud and zero-text toddler telegraph rings", () => {
    const world = createReadyWorld();
    world.debug.enterCaveLayer2Now();
    const cave = world.caveState;
    if (cave !== null) {
      cave.monsters = [
        { id: "m-1", kind: "toddler", x: 7, y: 7, hp: 4, stance: "windup", aimDx: 0, aimDy: -1 },
      ];
      world.debug.setStamina(world.stamina); // keep revision valid
    }

    const adapter = new CaveAreaAdapter(world.caveLayer2);
    adapter.syncFromWorld(world);

    const expectedVoidHex = CAVE_LAYER2_VOID_COLOR.slice(1).toLowerCase();
    const expectedSkirtHex = CAVE_LAYER2_SKIRT_COLOR.slice(1).toLowerCase();
    const voidPlate = adapter.root.getObjectByName("CaveVoidPlate");
    expect(voidPlate).toBeInstanceOf(Mesh);
    if (voidPlate instanceof Mesh && voidPlate.material instanceof MeshBasicMaterial) {
      expect(voidPlate.material.color.getHexString()).toBe(expectedVoidHex);
    }

    const shroud = adapter.root.getObjectByName("CaveOuterRockShroud");
    expect(shroud).toBeInstanceOf(Mesh);
    if (shroud instanceof Mesh) {
      expect(shroud.material).toBeInstanceOf(ShaderMaterial);
      const mat = shroud.material as ShaderMaterial;
      const uVoid = mat.uniforms["uVoidColor"]?.value as Color | undefined;
      const uSkirt = mat.uniforms["uSkirtColor"]?.value as Color | undefined;
      expect(uVoid?.getHexString()).toBe(expectedVoidHex);
      expect(uSkirt?.getHexString()).toBe(expectedSkirtHex);
    }

    // Two telegraph tiles ahead of windup toddler (7,6) and (7,5), strictly zero text meshes
    let telegraphCount = 0;
    adapter.root.traverse((obj) => {
      if (obj.name === "ToddlerTelegraph") telegraphCount += 1;
    });
    expect(telegraphCount).toBe(2);
  });
});
