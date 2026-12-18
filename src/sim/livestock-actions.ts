import type { PlacedBuilding } from "./buildings.js";
import { BUILDING_CAPACITY, HAY_CAPACITY, findAnimalKind, type BarnAnimal } from "./farm-rules.js";
import { findBehavior, type ItemDef } from "./items.js";
import { RejectReason, type Cell, type CommandResult } from "./types.js";
import type { WorldContext } from "./world-state.js";

function heldDef(ctx: WorldContext): ItemDef | null {
  const stack = ctx.state.inventory.slot(ctx.state.selectedSlot);
  return stack === null ? null : ctx.content.catalog.find(stack.id);
}

export function animalsAt(ctx: WorldContext, buildingId: string): readonly BarnAnimal[] {
  return ctx.state.animals
    .filter((animal) => animal.home === buildingId)
    .map((animal) => ({ ...animal }));
}

export function animalCount(ctx: WorldContext, home: string): number {
  return ctx.state.animals.filter((animal) => animal.home === home).length;
}

export function hayIn(ctx: WorldContext, buildingId: string): number {
  return ctx.state.sites.find((site) => site.id === buildingId)?.hay ?? 0;
}

export function placeAnimal(
  ctx: WorldContext,
  site: PlacedBuilding,
  requiredHome: string,
): CommandResult {
  const held = heldDef(ctx);
  if (held === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  const kind = findAnimalKind(held.id);
  if (kind?.home !== site.kind || requiredHome !== site.kind) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (animalCount(ctx, site.id) >= BUILDING_CAPACITY) {
    return ctx.reject(RejectReason.BuildingFull);
  }
  if (!ctx.state.inventory.tryRemoveFromSlot(ctx.state.selectedSlot, 1)) {
    return ctx.reject(RejectReason.MissingItem);
  }
  ctx.state.animals.push({
    id: `animal-${ctx.state.animalSeq}`,
    kind: kind.id,
    home: site.id,
    friendship: 0,
    mood: 128,
    ageDays: 0,
    daysSinceProduce: 0,
    pettedToday: false,
    productId: null,
    productQuality: "normal",
  });
  ctx.state.animalSeq += 1;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function depositHay(ctx: WorldContext, site: PlacedBuilding): CommandResult {
  const slot = ctx.state.inventory.slot(ctx.state.selectedSlot);
  if (slot === null) {
    return ctx.reject(RejectReason.MissingItem);
  }
  const room = HAY_CAPACITY - site.hay;
  if (room <= 0) {
    return ctx.reject(RejectReason.BuildingFull);
  }
  const moved = Math.min(room, slot.count);
  ctx.state.inventory.tryRemoveFromSlot(ctx.state.selectedSlot, moved);
  site.hay += moved;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function useLivestockCell(
  ctx: WorldContext,
  site: PlacedBuilding,
  cell: Cell,
): CommandResult {
  const held = heldDef(ctx);
  const place = held === null ? null : findBehavior(held, "placeable");
  if (place?.kind === "animal") {
    return placeAnimal(ctx, site, place.home);
  }
  if (held !== null && findBehavior(held, "feed") !== null && cell.x === 0 && cell.y === 0) {
    return depositHay(ctx, site);
  }
  const residents = ctx.state.animals.filter((animal) => animal.home === site.id);
  const animal = cell.y === 1 ? residents[cell.x] : undefined;
  if (animal === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (animal.productId !== null) {
    if (!ctx.give(animal.productId, 1, animal.productQuality)) {
      return ctx.reject(RejectReason.InventoryFull);
    }
    animal.productId = null;
    animal.productQuality = "normal";
    ctx.touch();
    return ctx.done(RejectReason.None, true);
  }
  if (animal.pettedToday) {
    return ctx.reject(RejectReason.BadCell);
  }
  animal.friendship = Math.min(1000, animal.friendship + 15);
  animal.mood = Math.min(255, animal.mood + 32);
  animal.pettedToday = true;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}
