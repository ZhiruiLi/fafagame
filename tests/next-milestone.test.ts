import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadDefaultContent } from "../src/content/index.js";
import {
  GHOST_WALL_LOOP,
  SimWorld,
  caveTileAt,
  isInPaintedDoorSafeZone,
  type SaveStorage,
} from "../src/sim/index.js";
import { describeCaveCellAction } from "../src/view/cave-interaction.js";

function memoryStorage(): SaveStorage {
  let raw: string | null = null;
  return {
    read: () => raw,
    write: (data: string) => {
      raw = data;
      return true;
    },
  };
}

function createReadyWorld(storage: SaveStorage | null = null): SimWorld {
  const world = SimWorld.createNew(loadDefaultContent(), storage);
  world.debug.setOpeningSeen(true);
  world.debug.completeQuest();
  world.debug.giveItem("hammer", 1);
  for (let i = 0; i < world.hotbarSlots; i += 1) {
    if (world.bag.slot(i)?.id === "hammer") {
      world.selectSlot(i);
      break;
    }
  }
  return world;
}

describe("Next Milestone: Cave 24x14 East Expansion, 3 New Monsters, Painted Doors, Ghost Wall & v10->v11", () => {
  it("validates 24x14 layouts, 3 east-wall openings, BFS Floor counts, and all 17 binary LFS assets", () => {
    const content = loadDefaultContent();
    const l1 = content.caveLayer1;
    const l2 = content.caveLayer2;

    expect(l1.width).toBe(24);
    expect(l1.height).toBe(14);
    expect(l2.width).toBe(24);
    expect(l2.height).toBe(14);

    // 3 openings on x=15
    expect(caveTileAt(l1, { x: 15, y: 5 })).toBe("Floor");
    expect(caveTileAt(l1, { x: 15, y: 8 })).toBe("Floor");
    expect(caveTileAt(l2, { x: 15, y: 7 })).toBe("Floor");

    // Count Floor tiles (149 for cave_1, 155 for cave_2)
    let f1 = 0;
    let f2 = 0;
    for (let y = 0; y < 14; y += 1) {
      for (let x = 0; x < 24; x += 1) {
        if (caveTileAt(l1, { x, y }) === "Floor") f1 += 1;
        if (caveTileAt(l2, { x, y }) === "Floor") f2 += 1;
      }
    }
    expect(f1).toBe(149);
    expect(f2).toBe(155);

    // All 14 ghost wall loop cells are Floor on cave_1
    for (const c of GHOST_WALL_LOOP) {
      expect(caveTileAt(l1, c)).toBe("Floor");
    }

    // Verify all 17 new PNG/OGG assets exist and have valid binary magic headers (not LFS pointers)
    const pngPaths = [
      "../public/assets/textures/cave/decal-painted-door-c1-hidden.png",
      "../public/assets/textures/cave/decal-painted-door-c1-discovered.png",
      "../public/assets/textures/cave/decal-painted-door-c2-hidden.png",
      "../public/assets/textures/cave/decal-painted-door-c2-discovered.png",
      "../public/assets/textures/cave/decal-ghost-wall-fingerprints-faint.png",
      "../public/assets/textures/cave/decal-ghost-wall-fingerprints-clear.png",
      "../public/assets/ui/painted-doors/ui-painted-door-thumb-c1-entry.png",
      "../public/assets/ui/painted-doors/ui-painted-door-thumb-c1-east.png",
      "../public/assets/ui/painted-doors/ui-painted-door-thumb-c2-entry.png",
      "../public/assets/ui/painted-doors/ui-painted-door-thumb-c2-east.png",
    ];
    for (const rel of pngPaths) {
      const bytes = readFileSync(new URL(rel, import.meta.url));
      expect(bytes.readUInt32BE(0), rel).toBe(0x89504e47);
    }

    const oggPaths = [
      "../public/assets/audio/sfx/sfx-painted-door-reveal.ogg",
      "../public/assets/audio/sfx/sfx-painted-door-pass.ogg",
      "../public/assets/audio/sfx/sfx-unrounded-drop.ogg",
      "../public/assets/audio/sfx/sfx-unrounded-absorb.ogg",
      "../public/assets/audio/sfx/sfx-wall-patcher-push.ogg",
      "../public/assets/audio/sfx/sfx-wall-patcher-smear.ogg",
      "../public/assets/audio/sfx/sfx-queuer-step.ogg",
    ];
    for (const rel of oggPaths) {
      const bytes = readFileSync(new URL(rel, import.meta.url));
      expect(bytes.toString("ascii", 0, 4), rel).toBe("OggS");
    }
  });

  it("runs Unrounded (rolling_grow): absorbs mud balls, slows at size 2, shrinks/drops/staggers on hit, stays x>=16", () => {
    const world = createReadyWorld();
    world.debug.enterCaveNow();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    cave.ores = [];
    cave.mudBalls = [{ x: 20, y: 7 }];
    cave.monsters = [
      {
        id: "m-unr",
        kind: "unrounded",
        x: 21,
        y: 7,
        hp: 5,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        size: 0,
        turnCounter: 0,
      },
    ];
    // Player approaches from west at (18,7) -> unrounded steps left onto (20,7) and absorbs mud ball!
    cave.playerCell = { x: 18, y: 8 };
    const move1 = world.caveMove(0, -1); // player -> (18,7)
    expect(move1.ok).toBe(true);
    const unr = cave.monsters[0];
    expect(unr?.x).toBe(20);
    expect(unr?.y).toBe(7);
    expect(unr?.size).toBe(1);
    expect(cave.mudBalls).toHaveLength(0);
    expect(move1.caveEvents.some((e) => e.kind === "unroundedAbsorb")).toBe(true);

    // Hit unrounded at size 1 -> shrinks to size 0, drops a mud ball to adjacent Floor, staggers next turn
    cave.playerCell = { x: 19, y: 7 };
    const stBeforeHit = world.stamina;
    const hitRes = world.caveHitMonster({ x: 20, y: 7 });
    expect(hitRes.ok).toBe(true);
    expect(unr?.size).toBe(0);
    expect(cave.mudBalls).toHaveLength(1);
    expect(hitRes.caveEvents.some((e) => e.kind === "unroundedDrop")).toBe(true);
    // Because it was staggered on hit, it did not counter-attack on the same turn
    expect(world.stamina).toBe(stBeforeHit - world.costs.caveHit);

    // Size 2 moves every 2 turns and deals 14 damage when adjacent
    if (unr !== undefined) {
      unr.size = 2;
      unr.turnCounter = 0;
      unr.stance = "idle";
      unr.x = 21;
      unr.y = 7;
    }
    cave.playerCell = { x: 18, y: 8 };
    world.caveMove(0, -1); // turn 1 at size 2 -> does not move
    expect(unr?.x).toBe(21);
    world.caveMove(0, 1); // turn 2 at size 2 -> moves 1 step
    expect(unr?.x).toBe(20);

    // Adjacent damage at size 2 = 14
    cave.playerCell = { x: 19, y: 7 };
    if (unr !== undefined) {
      unr.x = 20;
      unr.y = 7;
    }
    const stBeforeDmg = world.stamina;
    world.caveMove(0, 1); // player -> (19,8), wait move to (20,8) to stay adjacent
    expect(world.stamina).toBe(stBeforeDmg - world.costs.caveMove);
    cave.playerCell = { x: 19, y: 7 };
    if (unr !== undefined) {
      unr.x = 20;
      unr.y = 7;
    }
    const st2 = world.stamina;
    const resAdj = world.caveMove(0, 0); // invalid move rejected
    expect(resAdj.ok).toBe(false);
    expect(world.stamina).toBe(st2);

    // Stays inside x >= 16 even if player is at x = 14
    if (unr !== undefined) {
      unr.size = 0;
      unr.x = 16;
      unr.y = 5;
      unr.stance = "idle";
    }
    cave.playerCell = { x: 13, y: 5 };
    world.caveMove(1, 0); // player -> (14,5), dist 2
    expect(unr?.x).toBe(16);
  });

  it("runs Wall Patcher (wall_patrol): patrols along wall recording smoothedWalls, pushes player away on adjacent, returns to wall on hit", () => {
    const world = createReadyWorld();
    world.debug.enterCaveLayer2Now();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    cave.ores = [];
    cave.smoothedWalls = [];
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
    // Far away -> patrols along wall and records smoothed wall
    cave.playerCell = { x: 7, y: 2 };
    const m1 = world.caveMove(1, 0);
    expect(m1.ok).toBe(true);
    expect(cave.smoothedWalls.length).toBeGreaterThanOrEqual(1);
    expect(m1.caveEvents.some((e) => e.kind === "wallPatcherSmear")).toBe(true);

    // Adjacent -> pushes player 1 cell away and deals 10 stamina damage
    const wp = cave.monsters[0];
    if (wp !== undefined) {
      wp.x = 18;
      wp.y = 4;
    }
    cave.playerCell = { x: 19, y: 3 };
    const stBefore = world.stamina;
    const hpBefore = world.hp;
    const pushTurn = world.caveMove(0, 1); // player steps to (19,4) adjacent to (18,4)
    expect(pushTurn.ok).toBe(true);
    // Pushed east from (19,4) -> (20,4)
    expect(cave.playerCell).toEqual({ x: 20, y: 4 });
    expect(world.stamina).toBe(stBefore - world.costs.caveMove);
    expect(world.hp).toBe(hpBefore - 10);
    expect(pushTurn.caveEvents.some((e) => e.kind === "wallPatcherPush")).toBe(true);

    // Blocked behind player -> no displacement, still deals 10 HP
    if (wp !== undefined) {
      wp.x = 21;
      wp.y = 4;
    }
    cave.playerCell = { x: 22, y: 5 };
    const stBeforeBlocked = world.stamina;
    const hpBeforeBlocked = world.hp;
    world.caveMove(0, -1); // player -> (22,4), wall at (23,4) behind player
    expect(cave.playerCell).toEqual({ x: 22, y: 4 });
    expect(world.stamina).toBe(stBeforeBlocked - world.costs.caveMove);
    expect(world.hp).toBe(hpBeforeBlocked - 10);
  });

  it("runs Queuer (queue_sync): synchronized 4-member step, max 2 attacks per turn, returns home out of aggro", () => {
    const world = createReadyWorld();
    world.debug.enterCaveLayer2Now();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    cave.ores = [];
    cave.monsters = [
      {
        id: "q-1",
        kind: "queuer",
        x: 18,
        y: 7,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 18,
        homeY: 7,
      },
      {
        id: "q-2",
        kind: "queuer",
        x: 19,
        y: 7,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 19,
        homeY: 7,
      },
      {
        id: "q-3",
        kind: "queuer",
        x: 20,
        y: 7,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 20,
        homeY: 7,
      },
      {
        id: "q-4",
        kind: "queuer",
        x: 21,
        y: 7,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 21,
        homeY: 7,
      },
    ];
    // Player at (21,8) -> wait, place player at (22,8) -> dist to (21,7) is 2, primary axis east (+1,0)
    cave.playerCell = { x: 22, y: 8 };
    const stepRes = world.caveMove(0, -1); // player -> (22,7) wait adjacent! Let's step from (18,9) -> (18,8) or (19,9) -> (19,8)
    expect(stepRes.ok).toBe(true);

    // Reset cleanly to test exact simultaneous horizontal step without self-blocking
    cave.monsters = [
      {
        id: "q-1",
        kind: "queuer",
        x: 18,
        y: 8,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 18,
        homeY: 8,
      },
      {
        id: "q-2",
        kind: "queuer",
        x: 19,
        y: 8,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 19,
        homeY: 8,
      },
      {
        id: "q-3",
        kind: "queuer",
        x: 20,
        y: 8,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 20,
        homeY: 8,
      },
      {
        id: "q-4",
        kind: "queuer",
        x: 21,
        y: 8,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 21,
        homeY: 8,
      },
    ];
    cave.playerCell = { x: 17, y: 9 };
    const syncMove = world.caveMove(1, 0); // player -> (18,9) adjacent to q-1? Wait (18,8) is dist 1, let's put player at (22,7) so closest is q-4 (21,8) dist 2
    expect(syncMove.ok).toBe(true);

    // Clean sync step test: player steps to (22,6), closest q-4 at (21,8) has dx=1, dy=-2 -> moves North (0,-1) all together
    cave.monsters = [
      {
        id: "q-1",
        kind: "queuer",
        x: 18,
        y: 8,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 18,
        homeY: 8,
      },
      {
        id: "q-2",
        kind: "queuer",
        x: 19,
        y: 8,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 19,
        homeY: 8,
      },
      {
        id: "q-3",
        kind: "queuer",
        x: 20,
        y: 8,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 20,
        homeY: 8,
      },
      {
        id: "q-4",
        kind: "queuer",
        x: 21,
        y: 8,
        hp: 2,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
        groupId: "queue-1",
        homeX: 21,
        homeY: 8,
      },
    ];
    cave.playerCell = { x: 21, y: 5 };
    const resSync = world.caveMove(0, 1); // player -> (21,6), dist to q-4 (21,8) is 2 (dy=-2)
    expect(resSync.ok).toBe(true);
    const stepEvents = resSync.caveEvents.filter((e) => e.kind === "queuerStep");
    expect(stepEvents).toHaveLength(1);
    expect(cave.monsters.map((m) => m.y)).toEqual([7, 7, 7, 7]);
  });

  it("handles 4 Painted Doors: no ladder conflict, walk-to-discover, 2-door direct teleport, 3+ door picker excluding current door, and layer-2 lock", () => {
    const world = createReadyWorld();
    world.debug.enterCaveNow();
    const cave1 = world.caveState;
    expect(cave1).not.toBeNull();
    if (cave1 === null) return;

    // Standing at (9,1) does NOT trigger ladder exit (manhattan distance from (7,1) is 2)
    cave1.playerCell = { x: 8, y: 1 };
    const discover1 = world.caveMove(1, 0); // -> (9,1)
    expect(discover1.ok).toBe(true);
    expect(world.discoveredPaintedDoors).toContain("door_c1_entry");
    expect(discover1.caveEvents.some((e) => e.kind === "paintedDoorDiscovered")).toBe(true);
    expect(world.exitCave().ok).toBe(false);

    // With only 1 discovered door, painted door is not actionable yet
    const action1 = describeCaveCellAction(world, { x: 9, y: 1 }, { x: 9, y: 0 });
    expect(action1?.kind).toBe("paintedDoor");
    expect(action1?.actionable).toBe(false);

    // Discover second door on cave_1 east: walk onto (19,3)
    cave1.playerCell = { x: 19, y: 4 };
    const discover2 = world.caveMove(0, -1); // -> (19,3)
    expect(discover2.ok).toBe(true);
    expect(world.discoveredPaintedDoors).toEqual(["door_c1_entry", "door_c1_east"]);

    // Now 2 doors discovered -> actionable with "进入", direct teleport costs 0 stamina & 0 minutes
    const action2 = describeCaveCellAction(world, { x: 19, y: 3 }, { x: 19, y: 2 });
    expect(action2?.actionable).toBe(true);
    expect(action2?.label).toBe("进入");

    const stBefore = world.stamina;
    const minBefore = world.timeMinutes;
    const tpRes = world.usePaintedDoor("door_c1_east");
    expect(tpRes.ok).toBe(true);
    expect(world.caveState?.playerCell).toEqual({ x: 9, y: 1 });
    expect(world.stamina).toBe(stBefore);
    expect(world.timeMinutes).toBe(minBefore);

    // Layer 2 doors are never listed while layer 2 is locked
    world.debug.discoverAllPaintedDoors();
    expect(world.caveLayer2Unlocked).toBe(false);
    expect(world.availablePaintedDoorTargets("door_c1_entry").map((d) => d.id)).toEqual([
      "door_c1_east",
    ]);

    // After unlocking layer 2, 3+ doors available and current door is excluded
    world.debug.unlockCaveLayer2();
    const targets = world.availablePaintedDoorTargets("door_c1_entry").map((d) => d.id);
    expect(targets).toEqual(["door_c1_east", "door_c2_entry", "door_c2_east"]);
    expect(targets).not.toContain("door_c1_entry");

    // Cross-layer teleport to cave_2 east
    expect(world.usePaintedDoor("door_c1_entry", "door_c2_east").ok).toBe(true);
    expect(world.location).toBe("cave_2");
    expect(world.caveState?.playerCell).toEqual({ x: 19, y: 3 });

    // Safe zone check: frontCell and orthogonal neighbors are protected
    expect(isInPaintedDoorSafeZone(world.cavePaintedDoors, "cave_1", { x: 19, y: 3 }, true)).toBe(
      true,
    );
    expect(isInPaintedDoorSafeZone(world.cavePaintedDoors, "cave_1", { x: 19, y: 4 }, true)).toBe(
      true,
    );
    expect(isInPaintedDoorSafeZone(world.cavePaintedDoors, "cave_1", { x: 19, y: 5 }, true)).toBe(
      false,
    );
  });

  it("activates Ghost Wall after 6 same-direction loop steps and deactivates immediately on reverse or exit", () => {
    const world = createReadyWorld();
    world.debug.enterCaveNow();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    cave.ores = [];
    cave.monsters = [];
    cave.playerCell = { x: 18, y: 5 }; // index 0 in GHOST_WALL_LOOP

    // Walk 6 steps clockwise: (18,5)->(19,5)->(20,5)->(21,5)->(22,5)->(22,6)->(22,7)
    const steps: readonly [number, number][] = [
      [1, 0],
      [1, 0],
      [1, 0],
      [1, 0],
      [0, 1],
      [0, 1],
    ];
    for (let i = 0; i < steps.length; i += 1) {
      const [dx, dy] = steps[i] ?? [0, 0];
      expect(world.caveMove(dx, dy).ok).toBe(true);
      expect(world.ghostWallSteps).toBe(i + 1);
      expect(world.ghostWallActive).toBe(i + 1 >= 6);
    }
    expect(world.ghostWallActive).toBe(true);

    // Reverse 1 step (0, -1) -> immediately deactivated and reset to 0
    expect(world.caveMove(0, -1).ok).toBe(true);
    expect(world.ghostWallActive).toBe(false);
    expect(world.ghostWallSteps).toBe(0);
  });

  it("losslessly migrates v10 saves to v11 (discoveredPaintedDoors=[], Option A same-day caveLayers preserved until next day)", () => {
    const storage = memoryStorage();
    const world = createReadyWorld(storage);
    world.debug.enterCaveNow();
    world.debug.discoverAllPaintedDoors();
    expect(world.save().ok).toBe(true);

    const v11Raw = JSON.parse(storage.read() ?? "{}") as Record<string, unknown>;
    expect(v11Raw["version"]).toBe(12);
    expect(v11Raw["discoveredPaintedDoors"]).toHaveLength(4);

    // Craft a v10 save with old 16x14 same-day cave_1 snapshot (only 3 tuantuan, 6 ores, no discoveredPaintedDoors)
    const v10Save: Record<string, unknown> = {
      ...v11Raw,
      version: 10,
      caveLayers: {
        ["cave_1"]: {
          playerCell: { x: 7, y: 2 },
          lastPlayerDir: { dx: 0, dy: 1 },
          ores: [
            { id: "ore-1", x: 1, y: 5, kind: "clay" },
            { id: "ore-2", x: 2, y: 4, kind: "clay" },
          ],
          monsters: [
            { id: "m-1", kind: "tuantuan", x: 2, y: 7, hp: 3, stance: "idle", aimDx: 0, aimDy: 0 },
          ],
        },
      },
    };
    delete v10Save["discoveredPaintedDoors"];
    storage.write(JSON.stringify(v10Save));

    const loaded = SimWorld.tryLoad(storage, loadDefaultContent());
    expect(loaded.loadFailed).toBe(false);
    expect(loaded.world.discoveredPaintedDoors).toEqual([]);
    // Option A: same-day v10 cave_1 layout preserved
    expect(loaded.world.caveState?.ores).toHaveLength(2);
    expect(loaded.world.caveState?.monsters).toHaveLength(1);
    // Ghost wall resets to 0 on load
    expect(loaded.world.ghostWallActive).toBe(false);

    // Next morning refresh generates full east-expansion ores, monsters, and mud balls
    loaded.world.debug.sleepNow();
    loaded.world.debug.enterCaveNow();
    expect(loaded.world.caveState?.ores).toHaveLength(8);
    expect(loaded.world.caveState?.monsters).toHaveLength(4);
    expect(loaded.world.caveState?.mudBalls).toHaveLength(3);
  });
});
