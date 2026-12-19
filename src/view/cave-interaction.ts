import {
  activePaintedDoorsOnLayer,
  caveTileAt,
  findBehavior,
  sameCell,
  type Cell,
  type SimWorld,
} from "../sim/index.js";

export type CaveActionKind =
  "exit" | "unseal" | "enterLayer2" | "exitLayer2" | "paintedDoor" | "monster" | "ore" | "fragment";

export type CaveSemanticAction = "hit" | "shove" | "evade";

export interface CaveActionTarget {
  readonly kind: CaveActionKind;
  readonly cell: Cell;
  readonly label: string;
  readonly actionable: boolean;
  readonly monsterAction?: "hit" | "shove";
  readonly doorId?: string;
  readonly frontCell?: Cell;
}

function manhattan(a: Cell, b: Cell): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function chebyshev(a: Cell, b: Cell): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function caveFacingCell(playerCell: Cell, yaw: number): Cell {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  if (Math.abs(sin) >= Math.abs(cos)) {
    return { x: playerCell.x + (sin >= 0 ? 1 : -1), y: playerCell.y };
  }
  return { x: playerCell.x, y: playerCell.y + (cos >= 0 ? 1 : -1) };
}

export function describeCaveCellAction(
  world: SimWorld,
  playerCell: Cell,
  cell: Cell,
): CaveActionTarget | null {
  const cave = world.caveState;
  const layer = world.currentCaveLayer;
  if (cave === null || layer === null) {
    return null;
  }
  const p = world.text.prompts;

  if (sameCell(cell, layer.ladderCell)) {
    const ok = manhattan(playerCell, cell) === 1;
    const kind: CaveActionKind = layer.id === "cave_2" ? "exitLayer2" : "exit";
    return { kind, cell, label: ok ? p.exitCave : "", actionable: ok };
  }

  for (const door of activePaintedDoorsOnLayer(
    world.cavePaintedDoors,
    layer.id,
    world.caveLayer2Unlocked,
  )) {
    if (sameCell(cell, door.wallCell)) {
      const ok =
        sameCell(playerCell, door.frontCell) &&
        world.discoveredPaintedDoors.includes(door.id) &&
        world.availablePaintedDoorTargets(door.id).length > 0;
      return {
        kind: "paintedDoor",
        cell: door.wallCell,
        frontCell: door.frontCell,
        doorId: door.id,
        label: ok ? p.enterCave : "",
        actionable: ok,
      };
    }
  }

  const tileKind = caveTileAt(layer, cell, world.caveLayer2Unlocked);
  if (layer.id === "cave_1" && tileKind === "DeepSeal") {
    const held = world.bag.slot(world.selectedSlot);
    const def = held !== null ? world.catalog.find(held.id) : null;
    const hasSmash = def !== null && findBehavior(def, "tool")?.action === "smash";
    const ok = chebyshev(playerCell, cell) <= 1 && hasSmash;
    return { kind: "unseal", cell, label: ok ? p.unsealCave : "", actionable: ok };
  }
  if (layer.id === "cave_1" && tileKind === "LadderDown") {
    const ok = manhattan(playerCell, cell) === 1;
    return { kind: "enterLayer2", cell, label: ok ? p.enterCaveLayer2 : "", actionable: ok };
  }

  const monster = cave.monsters.find((m) => m.x === cell.x && m.y === cell.y);
  if (monster !== undefined) {
    const adjacent = manhattan(playerCell, cell) === 1;
    if (!adjacent) {
      return { kind: "monster", cell, label: "", actionable: false };
    }
    const held = world.bag.slot(world.selectedSlot);
    const def = held !== null ? world.catalog.find(held.id) : null;
    const hasWeapon = def !== null && findBehavior(def, "weapon") !== null;
    const canHit = hasWeapon && world.stamina >= world.costs.caveHit;
    return {
      kind: "monster",
      cell,
      label: canHit ? p.hitMonster : p.shoveMonster,
      actionable: true,
      monsterAction: canHit ? "hit" : "shove",
    };
  }

  const ore = cave.ores.find((o) => o.x === cell.x && o.y === cell.y);
  if (ore !== undefined) {
    const held = world.bag.slot(world.selectedSlot);
    const def = held !== null ? world.catalog.find(held.id) : null;
    const hasSmash = def !== null && findBehavior(def, "tool")?.action === "smash";
    const ok = chebyshev(playerCell, cell) <= 1 && hasSmash;
    return { kind: "ore", cell, label: ok ? p.mineOre : "", actionable: ok };
  }

  const frag = layer.fragments.find(
    (f) => f.x === cell.x && f.y === cell.y && !world.collectedFragments.includes(f.itemId),
  );
  if (frag !== undefined) {
    const ok = chebyshev(playerCell, cell) <= 1;
    return { kind: "fragment", cell, label: ok ? p.pickFragment : "", actionable: ok };
  }

  return null;
}

export function pickCaveKeyboardTarget(
  world: SimWorld,
  playerCell: Cell,
  yaw: number,
  mouseCell: Cell | null,
): CaveActionTarget | null {
  if (mouseCell !== null) {
    const mouseTarget = describeCaveCellAction(world, playerCell, mouseCell);
    if (mouseTarget?.actionable === true) {
      return mouseTarget;
    }
  }

  const faced = caveFacingCell(playerCell, yaw);
  const facedTarget = describeCaveCellAction(world, playerCell, faced);
  if (facedTarget?.actionable === true) {
    return facedTarget;
  }

  const selfTarget = describeCaveCellAction(world, playerCell, playerCell);
  if (selfTarget?.actionable === true) {
    return selfTarget;
  }

  const neighbors: readonly Cell[] = [
    { x: playerCell.x, y: playerCell.y - 1 },
    { x: playerCell.x, y: playerCell.y + 1 },
    { x: playerCell.x - 1, y: playerCell.y },
    { x: playerCell.x + 1, y: playerCell.y },
  ];
  for (const neighbor of neighbors) {
    const candidate = describeCaveCellAction(world, playerCell, neighbor);
    if (candidate?.actionable === true) {
      return candidate;
    }
  }
  return facedTarget;
}
