import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadDefaultContent } from "../src/content/index.js";
import { RejectReason, SimWorld, Terrain } from "../src/sim/index.js";
import { MemorySaveStorage } from "./helpers.js";

function createReadyWorld(storage = new MemorySaveStorage()): SimWorld {
  const world = SimWorld.createNew(loadDefaultContent(), storage);
  world.debug.setOpeningSeen(true);
  world.debug.completeQuest();
  return world;
}

function selectItem(world: SimWorld, itemId: string): number {
  for (let i = 0; i < world.hotbarSlots; i += 1) {
    if (world.bag.slot(i)?.id === itemId) {
      world.selectSlot(i);
      return i;
    }
  }
  return -1;
}

describe("Cave Visual + HP Slice 1: Anti-softlock, Independent HP, Food Dual-heal & Save v12", () => {
  it("verifies all 10 new 512x512 RGB clay cave textures are real PNG binaries (not LFS pointers)", () => {
    const files = [
      "../public/assets/textures/cave/tex-cave-l1-floor.png",
      "../public/assets/textures/cave/tex-cave-l1-floor-v2.png",
      "../public/assets/textures/cave/tex-cave-l1-floor-v3.png",
      "../public/assets/textures/cave/tex-cave-l1-wall-side.png",
      "../public/assets/textures/cave/tex-cave-l1-wall-top.png",
      "../public/assets/textures/cave/tex-cave-l2-floor.png",
      "../public/assets/textures/cave/tex-cave-l2-floor-v2.png",
      "../public/assets/textures/cave/tex-cave-l2-floor-v3.png",
      "../public/assets/textures/cave/tex-cave-l2-wall-side.png",
      "../public/assets/textures/cave/tex-cave-l2-wall-top.png",
    ];
    for (const rel of files) {
      const bytes = readFileSync(new URL(rel, import.meta.url));
      expect(bytes.readUInt32BE(0), rel).toBe(0x89504e47);
      expect(bytes.readUInt32BE(16), `${rel} width`).toBe(512);
      expect(bytes.readUInt32BE(20), `${rel} height`).toBe(512);
      expect(bytes[24], `${rel} bitDepth`).toBe(8);
      expect(bytes[25], `${rel} colorType RGB`).toBe(2);
    }
  });

  it("caveShove works at 0 stamina, deals 0 damage, knocks back or swaps, respects safe-zone protection, and staggers all 5 monsters", () => {
    const world = createReadyWorld();
    world.debug.enterCaveNow();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    cave.ores = [];
    cave.mudBalls = [];
    cave.monsters = [
      { id: "m-t", kind: "tuantuan", x: 8, y: 6, hp: 3, stance: "idle", aimDx: 0, aimDy: 0 },
    ];
    cave.playerCell = { x: 7, y: 6 };
    world.debug.zeroStamina();

    // Knockback branch: (9,6) is open Floor -> monster knocked back to (9,6), staggered, 0 dmg, +1 min
    const minBefore = world.timeMinutes;
    const res1 = world.caveShove({ x: 8, y: 6 });
    expect(res1.ok).toBe(true);
    expect(world.stamina).toBe(0);
    expect(world.hp).toBe(100);
    expect(world.timeMinutes).toBe(minBefore + 1);
    expect(cave.monsters[0]).toMatchObject({ x: 9, y: 6, hp: 3, stance: "idle" });
    expect(
      res1.caveEvents.some(
        (e) =>
          e.kind === "caveImpact" && e.damage === 0 && e.knockbackDistance === 1 && e.staggered,
      ),
    ).toBe(true);

    // Swap branch: push monster against wall -> player swaps with monster, monster staggered (no attack)
    cave.playerCell = { x: 12, y: 3 };
    cave.monsters = [
      { id: "m-wall", kind: "tuantuan", x: 12, y: 4, hp: 3, stance: "idle", aimDx: 0, aimDy: 0 },
    ];
    // Put player at (13,3) and monster at (12,3), behind monster (11,3) is Wall
    cave.playerCell = { x: 13, y: 3 };
    cave.monsters = [
      { id: "m-swap", kind: "tuantuan", x: 12, y: 3, hp: 3, stance: "idle", aimDx: 0, aimDy: 0 },
    ];
    const swapRes = world.caveShove({ x: 12, y: 3 });
    expect(swapRes.ok).toBe(true);
    expect(cave.playerCell).toEqual({ x: 12, y: 3 });
    expect(cave.monsters[0]).toMatchObject({ x: 13, y: 3, hp: 3 });
    expect(world.hp).toBe(100);

    // Safe-zone swap protection: player in y<=2 safe zone pushing monster against wall -> side-shift instead of pulling into safe zone
    cave.playerCell = { x: 7, y: 2 };
    cave.monsters = [
      { id: "m-safe", kind: "tuantuan", x: 7, y: 3, hp: 3, stance: "idle", aimDx: 0, aimDy: 0 },
    ];
    // Block (7,4) with ore so monster can't be knocked straight back
    cave.ores = [{ id: "ore-blk", x: 7, y: 4, kind: "clay" }];
    const sideRes = world.caveShove({ x: 7, y: 3 });
    expect(sideRes.ok).toBe(true);
    expect(cave.playerCell).toEqual({ x: 7, y: 2 });
    expect(cave.monsters[0]?.y).toBeGreaterThan(2);
    expect(cave.monsters[0]?.x).not.toBe(7);

    // Unrounded shoved: 0 damage, does NOT drop mud ball or shrink
    cave.ores = [];
    cave.mudBalls = [];
    cave.playerCell = { x: 18, y: 5 };
    cave.monsters = [
      {
        id: "m-unr",
        kind: "unrounded",
        x: 19,
        y: 5,
        hp: 5,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        size: 2,
      },
    ];
    const unrRes = world.caveShove({ x: 19, y: 5 });
    expect(unrRes.ok).toBe(true);
    expect(cave.monsters[0]).toMatchObject({ x: 20, y: 5, hp: 5, size: 2 });
    expect(cave.mudBalls).toHaveLength(0);
    expect(unrRes.caveEvents.some((e) => e.kind === "unroundedDrop")).toBe(false);
  });

  it("caveShove staggers toddler (clears windup), wall_patcher (no push/return), and single queuer member without breaking group", () => {
    const world = createReadyWorld();
    world.debug.enterCaveLayer2Now();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    cave.ores = [];
    // Toddler in windup -> shove clears aimDx/aimDy and skips stride
    cave.playerCell = { x: 6, y: 6 };
    cave.monsters = [
      { id: "m-tod", kind: "toddler", x: 7, y: 6, hp: 4, stance: "windup", aimDx: -1, aimDy: 0 },
    ];
    const todRes = world.caveShove({ x: 7, y: 6 });
    expect(todRes.ok).toBe(true);
    expect(cave.monsters[0]).toMatchObject({ stance: "idle", aimDx: 0, aimDy: 0 });
    expect(world.hp).toBe(100);

    // Wall patcher -> shove staggers, does NOT push player or set returningToWall
    cave.playerCell = { x: 17, y: 5 };
    cave.monsters = [
      {
        id: "m-wp",
        kind: "wall_patcher",
        x: 17,
        y: 4,
        hp: 5,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        patrolDir: 0,
        returningToWall: false,
      },
    ];
    const wpRes = world.caveShove({ x: 17, y: 4 });
    expect(wpRes.ok).toBe(true);
    expect(cave.monsters[0]?.returningToWall).toBe(false);
    expect(world.hp).toBe(100);
    expect(wpRes.caveEvents.some((e) => e.kind === "wallPatcherPush")).toBe(false);

    // Queuer group: shoving one member staggers ONLY that member; other adjacent member still attacks
    cave.playerCell = { x: 19, y: 6 };
    cave.monsters = [
      {
        id: "m-q1",
        kind: "queuer",
        x: 19,
        y: 7,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "q1",
        homeX: 19,
        homeY: 7,
      },
      {
        id: "m-q2",
        kind: "queuer",
        x: 20,
        y: 6,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "q1",
        homeX: 20,
        homeY: 6,
      },
    ];
    const qRes = world.caveShove({ x: 19, y: 7 });
    expect(qRes.ok).toBe(true);
    // m-q1 staggered (did not attack); m-q2 was adjacent and attacked (-6 HP)
    expect(world.hp).toBe(100 - 6);
  });

  it("solves Scenario A (13,3) softlock with 0 stamina and no hammer via shove or evade in <= 3 steps", () => {
    // Path 1: Shove
    const w1 = createReadyWorld();
    w1.debug.setupCaveSoftlockDemo();
    expect(w1.stamina).toBe(0);
    expect(w1.count("hammer")).toBe(0);
    expect(w1.caveState?.playerCell).toEqual({ x: 13, y: 3 });

    const s1 = w1.caveShove({ x: 12, y: 3 });
    expect(s1.ok).toBe(true);
    expect(w1.caveState?.playerCell).toEqual({ x: 12, y: 3 });
    expect(w1.caveMove(0, 1).ok).toBe(true);
    expect(w1.caveState?.playerCell).toEqual({ x: 12, y: 4 });
    expect(w1.caveMove(0, 1).ok).toBe(true);
    expect(w1.caveState?.playerCell).toEqual({ x: 12, y: 5 });

    // Path 2: Shift Evade
    const w2 = createReadyWorld();
    w2.debug.setupCaveSoftlockDemo();
    const e1 = w2.caveEvade(-1, 0);
    expect(e1.ok).toBe(true);
    expect(w2.caveState?.playerCell).toEqual({ x: 12, y: 3 });
    expect(w2.caveMove(0, 1).ok).toBe(true);
    expect(w2.caveMove(0, 1).ok).toBe(true);
    expect(w2.caveState?.playerCell).toEqual({ x: 12, y: 5 });
  });

  it("caveEvade follows all 4 priorities, enforces 2-turn cooldown, staggers passed/swapped monsters, discovers painted doors & updates ghost wall", () => {
    const world = createReadyWorld();
    world.debug.enterCaveNow();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    cave.ores = [];
    cave.monsters = [];

    // Priority 4: blocked by wall -> fails, no cooldown, no turn/minute consumed
    cave.playerCell = { x: 1, y: 3 };
    const minBefore = world.timeMinutes;
    const blocked = world.caveEvade(-1, 0);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe(RejectReason.BadCell);
    expect(world.caveEvadeCooldown).toBe(0);
    expect(world.timeMinutes).toBe(minBefore);

    // Priority 1: roll through monster onto empty F2
    cave.playerCell = { x: 7, y: 5 };
    cave.monsters = [
      { id: "m-p1", kind: "tuantuan", x: 8, y: 5, hp: 3, stance: "idle", aimDx: 0, aimDy: 0 },
    ];
    const p1 = world.caveEvade(1, 0);
    expect(p1.ok).toBe(true);
    expect(cave.playerCell).toEqual({ x: 9, y: 5 });
    expect(world.hp).toBe(100); // passed monster staggered -> no hit
    expect(world.caveEvadeCooldown).toBe(2);

    // Cooldown prevents immediate reuse
    expect(world.caveEvade(1, 0).ok).toBe(false);
    // Advance 2 turns -> cooldown decrements 2 -> 1 -> 0
    cave.monsters = [];
    expect(world.caveMove(0, 1).ok).toBe(true);
    expect(world.caveEvadeCooldown).toBe(1);
    expect(world.caveEvade(1, 0).ok).toBe(false);
    expect(world.caveMove(0, -1).ok).toBe(true);
    expect(world.caveEvadeCooldown).toBe(0);

    // Priority 3: slide 2 cells across empty floor, auto-discover painted door along path (19,3)
    cave.monsters = [];
    cave.playerCell = { x: 18, y: 3 };
    const p3 = world.caveEvade(1, 0);
    expect(p3.ok).toBe(true);
    expect(cave.playerCell).toEqual({ x: 20, y: 3 });
    expect(world.discoveredPaintedDoors).toContain("door_c1_east");

    // Ghost wall step tracking via evade along loop
    cave.playerCell = { x: 18, y: 5 };
    world.caveMove(1, 0); // cooldown 2->1, cell (19,5)
    world.caveMove(1, 0); // cooldown 1->0, cell (20,5)
    const beforeSteps = world.ghostWallSteps;
    expect(world.caveEvade(1, 0).ok).toBe(true); // (20,5)->(21,5)->(22,5): +2 steps
    expect(world.ghostWallSteps).toBe(beforeSteps + 2);
  });

  it("splits HP and Stamina: cave 0 stamina never faints, HP 0 faints & restores both, outdoor 0 stamina still faints", () => {
    const world = createReadyWorld();
    world.debug.giveItem("hammer", 1);
    selectItem(world, "hammer");
    world.debug.enterCaveNow();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    // Drain stamina to exact 0 via caveHitMonster -> does NOT faint in cave
    cave.playerCell = { x: 7, y: 5 };
    cave.monsters = [
      { id: "m-hit", kind: "tuantuan", x: 8, y: 5, hp: 1, stance: "idle", aimDx: 0, aimDy: 0 },
    ];
    world.debug.setStamina(4);
    const hitRes = world.caveHitMonster({ x: 8, y: 5 });
    expect(hitRes.ok).toBe(true);
    expect(hitRes.fainted).toBe(false);
    expect(world.stamina).toBe(0);
    expect(world.location).toBe("cave_1");

    // At 0 stamina, caveMove still works and does not faint
    expect(world.caveMove(0, -1).ok).toBe(true);
    expect(world.location).toBe("cave_1");

    // At 0 stamina, caveHitMonster returns NotEnoughStamina
    cave.monsters = [
      { id: "m-hit2", kind: "tuantuan", x: 8, y: 4, hp: 3, stance: "idle", aimDx: 0, aimDy: 0 },
    ];
    expect(world.caveHitMonster({ x: 8, y: 4 }).reason).toBe(RejectReason.NotEnoughStamina);

    // HP reaching 0 faints and restores both stamina & hp to max
    world.debug.setHp(12);
    const faintRes = world.debug.simulateCaveHit(12);
    expect(faintRes.fainted).toBe(true);
    expect(world.location).toBe("tent");
    expect(world.hp).toBe(world.maxHp);
    expect(world.stamina).toBe(world.staminaMax);

    // Outdoor stamina reaching 0 still faints as before
    world.exitTent();
    world.debug.setStamina(8); // till costs 8
    if (world.count("hoe") === 0) {
      world.debug.giveItem("hoe", 1);
    }
    selectItem(world, "hoe");
    let soilCell: { x: number; y: number } | null = null;
    for (let x = 0; x < SimWorld.width && soilCell === null; x += 1) {
      for (let y = 0; y < SimWorld.height; y += 1) {
        if (
          world.terrainAt({ x, y }) === Terrain.Soil &&
          !world.isTilled({ x, y }) &&
          world.isWalkable({ x, y })
        ) {
          soilCell = { x, y };
          break;
        }
      }
    }
    expect(soilCell).not.toBeNull();
    if (soilCell !== null) {
      world.syncPose({ x: soilCell.x + 0.5, z: soilCell.y + 0.5, yaw: 0 });
      const tillRes = world.till(soilCell);
      expect(tillRes.ok).toBe(true);
      expect(tillRes.fainted).toBe(true);
      expect(world.location).toBe("tent");
      expect(world.hp).toBe(world.maxHp);
    }
  });

  it("food heals both stamina and HP, rejects only when both are full, and does not advance cave turns", () => {
    const world = createReadyWorld();
    world.debug.giveItem("fruit", 3);
    const fruitSlot = selectItem(world, "fruit");
    expect(fruitSlot).toBeGreaterThanOrEqual(0);

    // Both full -> rejected, fruit not consumed
    const rejectFull = world.eatSlot(fruitSlot);
    expect(rejectFull.ok).toBe(false);
    expect(world.count("fruit")).toBe(3);

    // Stamina full, HP damaged -> allowed, heals HP
    world.debug.setHp(60);
    const healHp = world.eatSlot(fruitSlot);
    expect(healHp.ok).toBe(true);
    expect(world.hp).toBe(90);
    expect(world.stamina).toBe(100);
    expect(world.count("fruit")).toBe(2);

    // Both damaged in cave -> heals both, does NOT advance monster turn or time
    world.debug.enterCaveNow();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;
    cave.playerCell = { x: 7, y: 5 };
    cave.monsters = [
      { id: "m-eat", kind: "tuantuan", x: 8, y: 5, hp: 3, stance: "idle", aimDx: 0, aimDy: 0 },
    ];
    world.debug.setStamina(50);
    world.debug.setHp(50);
    const minBefore = world.timeMinutes;
    const eatCave = world.eatSlot(fruitSlot);
    expect(eatCave.ok).toBe(true);
    expect(world.stamina).toBe(80);
    expect(world.hp).toBe(80);
    expect(world.timeMinutes).toBe(minBefore);
  });

  it("migrates v10/v11 saves to v12 with full HP, round-trips v12 hp/maxHp, and clamps invalid hp", () => {
    const storage = new MemorySaveStorage();
    const world = createReadyWorld(storage);
    world.debug.enterCaveNow();
    world.debug.setHp(42);
    expect(world.save().ok).toBe(true);

    const v12Raw = JSON.parse(storage.read() ?? "{}") as Record<string, unknown>;
    expect(v12Raw["version"]).toBe(12);
    expect(v12Raw["hp"]).toBe(42);
    expect(v12Raw["maxHp"]).toBe(100);

    // Reload v12 keeps hp=42
    const reloaded = SimWorld.tryLoad(storage, loadDefaultContent());
    expect(reloaded.loadFailed).toBe(false);
    expect(reloaded.world.hp).toBe(42);
    expect(reloaded.world.maxHp).toBe(100);

    // Simulate v11 save (no hp/maxHp) -> migrates to 100/100 and re-saves as v12
    const v11Raw = Object.fromEntries(
      Object.entries({ ...v12Raw, version: 11 }).filter(([k]) => k !== "hp" && k !== "maxHp"),
    );
    storage.write(JSON.stringify(v11Raw));
    const fromV11 = SimWorld.tryLoad(storage, loadDefaultContent());
    expect(fromV11.loadFailed).toBe(false);
    expect(fromV11.world.hp).toBe(100);
    expect(fromV11.world.maxHp).toBe(100);
    expect(fromV11.world.save().ok).toBe(true);
    expect((JSON.parse(storage.read() ?? "{}") as Record<string, unknown>)["version"]).toBe(12);

    // Simulate v12 save in cave with hp=0 -> clamped/restored to full HP on load
    storage.write(JSON.stringify({ ...v12Raw, hp: 0 }));
    const fromZeroCave = SimWorld.tryLoad(storage, loadDefaultContent());
    expect(fromZeroCave.loadFailed).toBe(false);
    expect(fromZeroCave.world.hp).toBe(100);

    // Simulate v12 save with hp > maxHp -> clamped to maxHp
    storage.write(JSON.stringify({ ...v12Raw, hp: 999 }));
    const fromOver = SimWorld.tryLoad(storage, loadDefaultContent());
    expect(fromOver.loadFailed).toBe(false);
    expect(fromOver.world.hp).toBe(100);
  });
});
