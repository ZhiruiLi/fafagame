import { SimWorld, Terrain, findBehavior, sameCell, type Cell } from "../sim/index.js";
import {
  caveFacingCell,
  describeCaveCellAction,
  type CaveActionTarget,
} from "./cave-interaction.js";
import type { AimSource } from "./input/semantic-input.js";
import { chebyshev, facingCell, inMap, inReach } from "./world-coords.js";

export type TargetArea = "surface" | "cave" | "interior";
export type TargetHighlight = "none" | "warm" | "neutral" | "outOfReach";

export interface ResolvedTarget {
  readonly cell: Cell;
  readonly source: AimSource;
  readonly inReach: boolean;
  readonly actionable: boolean;
  readonly highlight: TargetHighlight;
  readonly label: string;
  readonly caveTarget: CaveActionTarget | null;
}

function heldToolAction(world: SimWorld): string {
  const stack = world.bag.slot(world.selectedSlot);
  if (stack === null) return "";
  const def = world.catalog.find(stack.id);
  if (def === null) return "";
  return findBehavior(def, "tool")?.action ?? "";
}

function isHoldingSeed(world: SimWorld): boolean {
  const stack = world.bag.slot(world.selectedSlot);
  if (stack === null) return false;
  const def = world.catalog.find(stack.id);
  return def !== null && findBehavior(def, "seed") !== null;
}

export function describeSurfaceCellAction(
  world: SimWorld,
  playerCell: Cell,
  cell: Cell,
): { readonly label: string; readonly actionable: boolean } {
  const p = world.text.prompts;

  if (sameCell(cell, SimWorld.boatCell) && world.merchantPresent) {
    return { label: p.talkMerchant, actionable: true };
  }

  if (world.beachDrift !== null && sameCell(world.beachDrift, cell)) {
    return { label: p.pickFragment, actionable: true };
  }

  if (world.shellAt(cell) !== null) {
    return { label: p.pickShell, actionable: true };
  }

  const terrain = world.terrainAt(cell);
  if (terrain === Terrain.CaveEntrance) {
    return { label: p.enterCave, actionable: true };
  }
  if (terrain === Terrain.Rock) {
    if (heldToolAction(world) === "smash") {
      return { label: p.smash, actionable: true };
    }
    return { label: "", actionable: false };
  }

  if (terrain === Terrain.Bush) {
    if (world.fruitReady(cell)) {
      return { label: p.forage, actionable: true };
    }
    return { label: "", actionable: false };
  }

  if (world.isMature(cell)) {
    return { label: p.harvest, actionable: true };
  }

  if (terrain === Terrain.Pond && heldToolAction(world) === "water") {
    return { label: p.refill, actionable: true };
  }

  if (terrain === Terrain.Coop || terrain === Terrain.Barn) {
    return { label: p.tend, actionable: true };
  }

  if (world.signAt(cell) !== null) {
    return { label: "取消", actionable: true };
  }

  if (world.isShippingCell(cell)) {
    return { label: p.ship, actionable: true };
  }

  if (terrain === Terrain.Soil || terrain === Terrain.Greenhouse) {
    const action = heldToolAction(world);
    if (action === "till" && !world.isTilled(cell)) {
      return { label: "", actionable: true };
    }
    if (isHoldingSeed(world) && world.isTilled(cell) && !world.hasCrop(cell)) {
      return { label: "", actionable: true };
    }
    if (action === "water" && world.isTilled(cell) && !world.isWatered(cell)) {
      return { label: "", actionable: true };
    }
    return { label: "", actionable: false };
  }

  if (terrain === Terrain.Fishing || terrain === Terrain.Water) {
    if (
      heldToolAction(world) === "fish" &&
      (terrain === Terrain.Fishing || inReach(playerCell, SimWorld.fishingCell))
    ) {
      return { label: p.fish, actionable: true };
    }
    return { label: "", actionable: false };
  }

  return { label: "", actionable: false };
}

export function resolveTargetCell(
  world: SimWorld,
  area: TargetArea,
  playerCell: Cell,
  yaw: number,
  aimSource: AimSource,
  pointerCell: Cell | null,
): ResolvedTarget {
  const effectiveSource: AimSource =
    aimSource === "pointer" && pointerCell !== null ? "pointer" : "facing";

  if (area === "cave") {
    const cell =
      effectiveSource === "pointer" && pointerCell !== null
        ? pointerCell
        : caveFacingCell(playerCell, yaw);
    const caveTarget = describeCaveCellAction(world, playerCell, cell);
    const actionable = caveTarget?.actionable === true;
    const reach = actionable || chebyshev(playerCell, cell) <= 1;
    return {
      cell,
      source: effectiveSource,
      inReach: reach,
      actionable,
      highlight: actionable ? "warm" : "none",
      label: caveTarget?.actionable === true ? caveTarget.label : "",
      caveTarget,
    };
  }

  if (area === "interior") {
    const cell = facingCell(playerCell, yaw);
    return {
      cell,
      source: "facing",
      inReach: true,
      actionable: false,
      highlight: "none",
      label: "",
      caveTarget: null,
    };
  }

  let cell =
    effectiveSource === "pointer" && pointerCell !== null
      ? pointerCell
      : facingCell(playerCell, yaw);

  if (
    effectiveSource === "facing" &&
    world.shellAt(playerCell) !== null &&
    world.shellAt(cell) === null
  ) {
    cell = playerCell;
  }

  const dist = chebyshev(playerCell, cell);
  if (!inMap(cell) || dist > 6) {
    return {
      cell,
      source: effectiveSource,
      inReach: false,
      actionable: false,
      highlight: "none",
      label: "",
      caveTarget: null,
    };
  }

  const reach = inReach(playerCell, cell);
  if (!reach) {
    return {
      cell,
      source: effectiveSource,
      inReach: false,
      actionable: false,
      highlight: "outOfReach",
      label: "",
      caveTarget: null,
    };
  }

  const desc = describeSurfaceCellAction(world, playerCell, cell);
  return {
    cell,
    source: effectiveSource,
    inReach: true,
    actionable: desc.actionable,
    highlight: desc.actionable ? "warm" : "neutral",
    label: desc.actionable ? desc.label : "",
    caveTarget: null,
  };
}
