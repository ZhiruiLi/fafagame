import { describe, expect, it } from "vitest";
import { loadDefaultContent } from "../src/content/index.js";
import { RejectReason, RodGiftState, SimWorld, Terrain, type Cell } from "../src/sim/index.js";
import { assertRockConstraints } from "../src/sim/rocks.js";
import { chebyshev } from "../src/sim/shells.js";
import { IconKind, iconToImageKey, resolveItemIcon } from "../src/view/ui/ui-icon.js";
import { MemorySaveStorage, createOpenedWorld, slotOf } from "./helpers.js";

function stand(world: SimWorld, cell: Cell): void {
  world.syncPose({ x: cell.x + 0.5, z: cell.y + 0.5, yaw: 0 });
}

function reach(world: SimWorld, start: Cell, goals: readonly Cell[]): boolean {
  const seen = new Set<string>([`${start.x},${start.y}`]);
  const queue: Cell[] = [start];
  let index = 0;
  while (index < queue.length) {
    const cell = queue[index];
    index += 1;
    if (cell === undefined) {
      break;
    }
    const next = [
      { x: cell.x + 1, y: cell.y },
      { x: cell.x - 1, y: cell.y },
      { x: cell.x, y: cell.y + 1 },
      { x: cell.x, y: cell.y - 1 },
    ];
    for (const step of next) {
      const id = `${step.x},${step.y}`;
      if (seen.has(id) || !world.isWalkable(step)) {
        continue;
      }
      seen.add(id);
      queue.push(step);
    }
  }
  return goals.some((goal) => seen.has(`${goal.x},${goal.y}`));
}

function beside(cell: Cell): Cell[] {
  return [
    { x: cell.x + 1, y: cell.y },
    { x: cell.x - 1, y: cell.y },
    { x: cell.x, y: cell.y + 1 },
    { x: cell.x, y: cell.y - 1 },
  ];
}

describe("rocks, hammer, and shells", () => {
  it("accepts the configured rocks and rejects a layout that blocks the door", () => {
    const content = loadDefaultContent();
    expect(content.rocks).toHaveLength(8);
    assertRockConstraints(content.rocks, content.buildings);
    const blocked = content.rocks.map((cell, index) => (index === 0 ? { x: 4, y: 7 } : cell));
    expect(() => {
      assertRockConstraints(blocked, content.buildings);
    }).toThrow();
    expect(() => {
      assertRockConstraints(content.rocks.slice(0, 7), content.buildings);
    }).toThrow();
  });

  it("places the same eight rocks on open ground without sealing the island", () => {
    const first = createOpenedWorld();
    const second = createOpenedWorld();
    expect(first.rockCells()).toEqual(second.rockCells());
    expect(first.rockCells()).toHaveLength(8);
    expect(first.beachShells).toHaveLength(0);
    for (const rock of first.rockCells()) {
      expect(first.terrainAt(rock)).toBe(Terrain.Rock);
      expect(first.isWalkable(rock)).toBe(false);
      expect(rock.x).toBeGreaterThanOrEqual(4);
      expect(rock.x).toBeLessThanOrEqual(22);
      expect(rock.y).toBeGreaterThanOrEqual(5);
      expect(rock.y).toBeLessThanOrEqual(20);
    }
    const soil: Cell[] = [];
    for (let x = 8; x <= 11; x += 1) {
      for (let y = 8; y <= 11; y += 1) {
        soil.push({ x, y });
      }
    }
    for (const start of [
      { x: 4, y: 7 },
      { x: 10, y: 5 },
    ]) {
      expect(reach(first, start, beside({ x: 12, y: 3 }))).toBe(true);
      expect(reach(first, start, beside({ x: 10, y: 2 }))).toBe(true);
      for (const plot of soil) {
        expect(reach(first, start, beside(plot))).toBe(true);
      }
    }
    first.debug.addGold(5000);
    first.debug.setDay(16);
    stand(first, { x: 12, y: 4 });
    expect(first.orderBuilding("coop", first.rockCells()[0] ?? { x: 0, y: 0 }).reason).toBe(
      RejectReason.IllegalSite,
    );
    expect(first.orderBuilding("coop", { x: 16, y: 8 }).ok).toBe(true);
    expect(reach(first, { x: 4, y: 7 }, beside({ x: 12, y: 3 }))).toBe(true);
  });

  it("sells the hammer from day 9 without a gold gate and leaves the axe alone", () => {
    const content = loadDefaultContent();
    const hammer = content.catalog.require("hammer");
    expect(hammer.name).toBe("锤子");
    expect(hammer.maxStack).toBe(1);
    expect(
      content.catalog.require("hammer").behaviors.some((behavior) => behavior.type === "sellable"),
    ).toBe(false);
    for (const [id, price] of [
      ["shell_scallop", 12],
      ["shell_spiral", 45],
      ["shell_pearl", 150],
    ] as const) {
      const shell = content.catalog.require(id);
      expect(shell.maxStack).toBe(99);
      expect(shell.behaviors.some((behavior) => behavior.type === "food")).toBe(false);
      expect(shell.behaviors).toContainEqual({ type: "sellable", price });
    }

    const world = createOpenedWorld();
    world.debug.setOpeningStay(false);
    world.debug.setRestTold(true);
    world.debug.setDay(4);
    world.debug.addGold(500);
    stand(world, { x: 12, y: 4 });
    expect(world.hammerOffered).toBe(false);
    expect(world.shopListings().some((offer) => offer.itemId === "hammer")).toBe(false);

    world.debug.setDay(8);
    expect(world.merchantPresent).toBe(false);
    expect(world.hammerOffered).toBe(false);

    world.debug.setDay(9);
    world.debug.addGold(0);
    expect(world.gold).toBe(500);
    world.debug.addGold(-401);
    expect(world.gold).toBe(99);
    expect(world.hammerOffered).toBe(true);
    expect(world.axeOffered).toBe(false);
    expect(world.shopListings()).toContainEqual({ itemId: "hammer", price: 150 });
    expect(world.buy("hammer", 1).reason).toBe(RejectReason.NotEnoughGold);
    expect(world.count("hammer")).toBe(0);

    world.debug.addGold(51);
    expect(world.canBuyMore("hammer")).toBe(true);
    expect(world.buy("hammer", 2).ok).toBe(false);
    expect(world.buy("hammer", 1).ok).toBe(true);
    expect(world.gold).toBe(0);
    expect(world.count("hammer")).toBe(1);
    expect(world.canBuyMore("hammer")).toBe(false);
    expect(world.shopListings()).toContainEqual({ itemId: "hammer", price: 150 });
    world.debug.addGold(150);
    expect(world.buy("hammer", 1).ok).toBe(false);
    expect(world.gold).toBe(150);
    expect(world.count("hammer")).toBe(1);
    expect(world.sell("hammer", 1).ok).toBe(false);

    world.debug.addGold(100);
    expect(world.shopListings().some((offer) => offer.itemId === "axe" && offer.price === 80)).toBe(
      true,
    );
  });

  it("smashes a rock into untilled soil only with the hammer", () => {
    const world = createOpenedWorld();
    const rock = world.rockCells()[0];
    if (rock === undefined) {
      throw new Error("missing rock");
    }
    stand(world, { x: rock.x, y: rock.y + 1 });
    const before = world.stamina;
    expect(world.smashRock(rock).ok).toBe(false);
    expect(world.stamina).toBe(before);
    expect(world.timeMinutes).toBe(0);
    world.debug.giveItem("axe", 1);
    world.selectSlot(slotOf(world, "axe"));
    expect(world.smashRock(rock).ok).toBe(false);
    expect(world.terrainAt(rock)).toBe(Terrain.Rock);

    world.debug.giveItem("hammer", 1);
    world.selectSlot(slotOf(world, "hammer"));
    stand(world, { x: 8, y: 5 });
    expect(world.smashRock({ x: 8, y: 5 }).ok).toBe(false);
    expect(world.stamina).toBe(before);

    world.debug.setStamina(7);
    stand(world, { x: rock.x, y: rock.y + 1 });
    expect(world.smashRock(rock).reason).toBe(RejectReason.NotEnoughStamina);
    expect(world.stamina).toBe(7);
    expect(world.terrainAt(rock)).toBe(Terrain.Rock);

    world.debug.setStamina(100);
    const itemsBefore = world.bag.capacity;
    expect(world.smashRock(rock).ok).toBe(true);
    expect(world.stamina).toBe(92);
    expect(world.timeMinutes).toBe(10);
    expect(world.terrainAt(rock)).toBe(Terrain.Soil);
    expect(world.isTilled(rock)).toBe(false);
    expect(world.bag.capacity).toBe(itemsBefore);
    world.selectSlot(slotOf(world, "hoe"));
    expect(world.till(rock).ok).toBe(true);
    expect(world.isTilled(rock)).toBe(true);
  });

  it("picks a shell from the same cell or a neighbor and keeps the rod slot", () => {
    const world = createOpenedWorld();
    world.debugSetRandom(() => 0.99);
    expect(world.beachShells).toHaveLength(0);
    expect(world.debug.placeShell({ x: 2, y: 3 }, "shell_scallop")).toBe(true);
    expect(world.isWalkable({ x: 2, y: 3 })).toBe(true);

    stand(world, { x: 2, y: 3 });
    expect(world.pickShell({ x: 2, y: 3 }).ok).toBe(true);
    expect(world.count("shell_scallop")).toBe(1);
    expect(world.stamina).toBe(98);
    expect(world.timeMinutes).toBe(5);
    expect(world.shellAt({ x: 2, y: 3 })).toBeNull();

    expect(world.debug.placeShell({ x: 6, y: 3 }, "shell_spiral")).toBe(true);
    stand(world, { x: 6, y: 4 });
    expect(chebyshev({ x: 6, y: 4 }, { x: 6, y: 3 })).toBe(1);
    expect(world.pickShell({ x: 6, y: 3 }).ok).toBe(true);
    expect(world.count("shell_spiral")).toBe(1);

    expect(world.debug.placeShell({ x: 10, y: 4 }, "shell_pearl")).toBe(true);
    stand(world, { x: 10, y: 6 });
    const stamina = world.stamina;
    expect(world.pickShell({ x: 10, y: 4 }).ok).toBe(false);
    expect(world.shellAt({ x: 10, y: 4 })).toBe("shell_pearl");
    expect(world.stamina).toBe(stamina);

    const reserved = createOpenedWorld();
    expect(reserved.debug.placeShell({ x: 16, y: 3 }, "shell_pearl")).toBe(true);
    expect(reserved.debug.giveItem("fruit", 99)).toBe(true);
    expect(reserved.debug.giveItem("fruit", 99)).toBe(true);
    reserved.debug.setRodGift(RodGiftState.WaitSlot);
    expect(reserved.rodGift).toBe(RodGiftState.WaitSlot);
    stand(reserved, { x: 16, y: 3 });
    const reservedStamina = reserved.stamina;
    const reservedTime = reserved.timeMinutes;
    expect(reserved.pickShell({ x: 16, y: 3 }).reason).toBe(RejectReason.InventoryFull);
    expect(reserved.shellAt({ x: 16, y: 3 })).toBe("shell_pearl");
    expect(reserved.count("fishing_rod")).toBe(0);
    expect(reserved.stamina).toBe(reservedStamina);
    expect(reserved.timeMinutes).toBe(reservedTime);

    const stacked = createOpenedWorld();
    expect(stacked.debug.giveItem("shell_scallop", 50)).toBe(true);
    expect(stacked.debug.giveItem("fruit", 99)).toBe(true);
    expect(stacked.debug.placeShell({ x: 18, y: 4 }, "shell_scallop")).toBe(true);
    stacked.debug.setRodGift(RodGiftState.WaitSlot);
    stand(stacked, { x: 18, y: 4 });
    expect(stacked.pickShell({ x: 18, y: 4 }).ok).toBe(true);
    expect(stacked.count("shell_scallop")).toBe(51);
  });

  it("refreshes shells in the morning and sells them from the bin", () => {
    const world = createOpenedWorld();
    world.debugSetRandom(() => 0);
    world.debug.sleepNow();
    const shells = world.beachShells;
    expect(shells.length).toBe(5);
    expect(shells.every((shell) => shell.itemId === "shell_scallop")).toBe(true);
    for (const shell of shells) {
      expect(shell.x).toBeGreaterThanOrEqual(1);
      expect(shell.x).toBeLessThanOrEqual(26);
      expect(shell.y === 3 || shell.y === 4).toBe(true);
      expect(shell.x === 12 && shell.y === 3).toBe(false);
    }
    for (let i = 0; i < shells.length; i += 1) {
      for (let j = i + 1; j < shells.length; j += 1) {
        const left = shells[i];
        const right = shells[j];
        if (left === undefined || right === undefined) {
          continue;
        }
        expect(chebyshev(left, right)).toBeGreaterThanOrEqual(3);
      }
    }

    world.debug.clearShells();
    let rolls = 0;
    world.debugSetRandom(() => {
      rolls += 1;
      return rolls === 1 ? 0 : 0.5;
    });
    expect(world.debug.placeShell({ x: 3, y: 3 }, "shell_pearl")).toBe(true);
    world.debug.refreshShells();
    expect(world.beachShells.some((shell) => shell.x === 3 && shell.y === 3)).toBe(false);

    const seller = createOpenedWorld();
    seller.debugSetRandom(() => 0.99);
    seller.debug.giveItem("shell_pearl", 1);
    seller.selectSlot(slotOf(seller, "shell_pearl"));
    stand(seller, { x: 5, y: 7 });
    expect(seller.shipHeld({ x: 5, y: 6 }).ok).toBe(true);
    seller.debug.sleepNow();
    expect(seller.gold).toBe(150);
  });

  it("keeps smashed ground and shells in a new save and skips occupied rocks in an old one", () => {
    const storage = new MemorySaveStorage();
    const world = createOpenedWorld(storage);
    const rock = world.rockCells()[0];
    if (rock === undefined) {
      throw new Error("missing rock");
    }
    expect(world.debug.smashRock(rock)).toBe(true);
    expect(world.debug.placeShell({ x: 4, y: 4 }, "shell_spiral")).toBe(true);
    expect(world.save().ok).toBe(true);
    const loaded = SimWorld.tryLoad(storage, loadDefaultContent());
    expect(loaded.loadFailed).toBe(false);
    expect(loaded.world.terrainAt(rock)).toBe(Terrain.Soil);
    expect(loaded.world.shellAt({ x: 4, y: 4 })).toBe("shell_spiral");
    expect(loaded.world.rockCells()).toHaveLength(7);

    const legacy = JSON.parse(world.serializeSave()) as {
      version: number;
      gold: number;
      slots: unknown;
      rocks?: unknown;
      shells?: unknown;
      cells: Record<string, unknown>[];
      buildings: Record<string, unknown>[];
    };
    legacy.version = 7;
    delete legacy.rocks;
    delete legacy.shells;
    legacy.buildings.push({
      id: "coop-old",
      kind: "coop",
      anchorX: 22,
      anchorY: 10,
      stage: "built",
      daysRemaining: 0,
      price: 400,
      buildDays: 2,
      hay: 3,
      plots: [],
      job: "none",
      jobAnchorX: null,
      jobAnchorY: null,
      jobPrice: 0,
    });
    legacy.cells.push({
      x: 22,
      y: 13,
      tilled: true,
      watered: false,
      hasCrop: true,
      growth: 1,
      cropId: "taro",
      fruit: false,
      fruitReadyDay: 1,
      regrowLeft: 0,
      sprinkler: "sprinkler_basic",
    });
    const oldStorage = new MemorySaveStorage(JSON.stringify(legacy));
    const migrated = SimWorld.tryLoad(oldStorage, loadDefaultContent());
    expect(migrated.loadFailed).toBe(false);
    expect(migrated.world.gold).toBe(world.gold);
    expect(migrated.world.count("hoe")).toBe(world.count("hoe"));
    expect(migrated.world.beachShells).toHaveLength(0);
    expect(migrated.world.terrainAt({ x: 22, y: 10 })).not.toBe(Terrain.Rock);
    expect(migrated.world.buildings.some((site) => site.id === "coop-old")).toBe(true);
    expect(migrated.world.hayCount("coop-old")).toBe(3);
    expect(migrated.world.hasCrop({ x: 22, y: 13 })).toBe(true);
    expect(migrated.world.sprinklerAt({ x: 22, y: 13 })).toBe("sprinkler_basic");
    expect(migrated.world.terrainAt({ x: 22, y: 13 })).not.toBe(Terrain.Rock);
    expect(migrated.world.terrainAt({ x: 22, y: 16 })).toBe(Terrain.Rock);
  });

  it("maps axe, hammer, and shell icons away from the alert fallback", () => {
    const content = loadDefaultContent();
    const expected: readonly [string, IconKind, string][] = [
      ["axe", IconKind.Axe, "iconAxe"],
      ["hammer", IconKind.Hammer, "iconHammer"],
      ["shell_scallop", IconKind.ShellScallop, "iconShellScallop"],
      ["shell_spiral", IconKind.ShellSpiral, "iconShellSpiral"],
      ["shell_pearl", IconKind.ShellPearl, "iconShellPearl"],
    ];
    for (const [id, kind, imageKey] of expected) {
      const def = content.catalog.require(id);
      const resolved = resolveItemIcon(def.icon);
      expect(resolved).toBe(kind);
      expect(resolved).not.toBe(IconKind.Alert);
      expect(iconToImageKey(resolved)).toBe(imageKey);
    }
  });
});
