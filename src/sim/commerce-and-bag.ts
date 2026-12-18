import { hasBuilt, isShippingCell } from "./building-manager.js";
import type { ShopOffer } from "./dialogue-flow.js";
import { canPlantCrop, qualityPrice, seasonsOrAll, type CropRules } from "./farm-rules.js";
import { BOAT_CELL } from "./island-map.js";
import { findBehavior, stackQuality, type CropDef, type ItemDef } from "./items.js";
import {
  RejectReason,
  RodGiftState,
  type Cell,
  type CommandResult,
  type ItemQuality,
} from "./types.js";
import type { WorldContext } from "./world-state.js";

function toCropRules(crop: CropDef): CropRules {
  return {
    seasons: seasonsOrAll(crop.seasons),
    growthDays: crop.growthDays,
    regrowDays: crop.regrowDays,
    minYield: crop.minYield,
    extraChance: crop.extraChance,
    greenhouseOnly: crop.greenhouseOnly,
  };
}

function itemSortOrder(ctx: WorldContext, id: string): number {
  const def = ctx.content.catalog.find(id);
  if (def === null) return 99;
  if (findBehavior(def, "tool") !== null) return 0;
  if (findBehavior(def, "weapon") !== null) return 1;
  if (findBehavior(def, "seed") !== null) return 2;
  if (findBehavior(def, "food") !== null) return 3;
  if (findBehavior(def, "backpack") !== null) return 4;
  if (findBehavior(def, "sellable") !== null) return 5;
  return 6;
}

export function holdingTool(ctx: WorldContext, action: string): boolean {
  const stack = ctx.state.inventory.slot(ctx.state.selectedSlot);
  if (stack === null) return false;
  const def = ctx.content.catalog.find(stack.id);
  const tool = def !== null ? findBehavior(def, "tool") : null;
  return tool?.action === action;
}

export function selectedSeedCrop(ctx: WorldContext): string | null {
  const stack = ctx.state.inventory.slot(ctx.state.selectedSlot);
  if (stack === null) return null;
  const def = ctx.content.catalog.find(stack.id);
  const seed = def !== null ? findBehavior(def, "seed") : null;
  return seed !== null ? seed.crop : null;
}

export function wateringCapacity(ctx: WorldContext): number {
  const stack = ctx.state.inventory.slot(ctx.state.selectedSlot);
  const held = stack === null ? null : ctx.content.catalog.find(stack.id);
  const tool = held === null ? null : findBehavior(held, "tool");
  if (tool?.action !== "water" || tool.capacity <= 0) {
    return 40;
  }
  return tool.capacity;
}

export function sellPrice(ctx: WorldContext, item: string): number {
  const def = ctx.content.catalog.find(item);
  const sell = def !== null ? findBehavior(def, "sellable") : null;
  return sell !== null ? sell.price : 0;
}

export function buyPrice(ctx: WorldContext, item: string): number {
  const def = ctx.content.catalog.find(item);
  const buy = def !== null ? findBehavior(def, "buyable") : null;
  return buy !== null ? buy.price : 0;
}

export function axeOffered(ctx: WorldContext): boolean {
  return ctx.merchantPresent() && ctx.state.day >= 8 && ctx.state.gold >= 100;
}

export function offerAllows(ctx: WorldContext, itemId: string): boolean {
  if (itemId === "axe") {
    return axeOffered(ctx);
  }
  const rule = ctx.content.shopOffers.find((entry) => entry.itemId === itemId);
  if (rule === undefined) {
    return true;
  }
  if (rule.requiresMerchant && !ctx.merchantPresent()) {
    return false;
  }
  if (ctx.state.day < rule.minDay) {
    return false;
  }
  return rule.minGold === null || ctx.state.gold >= rule.minGold;
}

export function hammerOffered(ctx: WorldContext): boolean {
  return offerAllows(ctx, "hammer");
}

export function canBuyMore(ctx: WorldContext, itemId: string): boolean {
  return itemId !== "hammer" || ctx.state.inventory.count("hammer") < 1;
}

export function shopKeeps(ctx: WorldContext, def: ItemDef): boolean {
  const seed = findBehavior(def, "seed");
  if (seed !== null) {
    const crop = ctx.content.catalog.findCrop(seed.crop);
    if (crop !== null && crop.greenhouseOnly && !hasBuilt(ctx, "greenhouse")) {
      return false;
    }
    if (
      crop !== null &&
      !canPlantCrop(
        toCropRules(crop),
        ctx.state.day,
        crop.greenhouseOnly && hasBuilt(ctx, "greenhouse"),
      )
    ) {
      return false;
    }
  }
  const place = findBehavior(def, "placeable");
  if (place?.kind === "animal") {
    const home = place.home === "barn" ? "barn" : "coop";
    if (!hasBuilt(ctx, home)) {
      return false;
    }
  }
  if (findBehavior(def, "feed") !== null && !hasBuilt(ctx, "coop") && !hasBuilt(ctx, "barn")) {
    return false;
  }
  return true;
}

export function shopListings(ctx: WorldContext): readonly ShopOffer[] {
  const offers: ShopOffer[] = [];
  for (const def of ctx.content.catalog.items) {
    const buy = findBehavior(def, "buyable");
    if (buy === null) {
      continue;
    }
    if (!offerAllows(ctx, def.id)) {
      continue;
    }
    const tool = findBehavior(def, "tool");
    if (tool !== null && tool.replaces.length > 0 && ctx.state.inventory.count(tool.replaces) < 1) {
      continue;
    }
    if (!shopKeeps(ctx, def)) {
      continue;
    }
    offers.push({ itemId: def.id, price: buy.price });
  }
  return offers;
}

export function wouldUseReservedRodSlot(
  ctx: WorldContext,
  itemId: string,
  count: number,
  maxStack: number,
): boolean {
  if (ctx.state.rodGift === RodGiftState.Delivered || itemId === "fishing_rod") {
    return false;
  }
  const { inventory } = ctx.state;
  let room = 0;
  for (let i = 0; i < inventory.capacity; i += 1) {
    const slot = inventory.slot(i);
    if (slot?.id === itemId) {
      room += Math.max(0, maxStack - slot.count);
    }
  }
  const remaining = count - room;
  if (remaining <= 0) {
    return false;
  }
  const slotsNeeded = Math.trunc((remaining + maxStack - 1) / maxStack);
  let empty = 0;
  for (let i = 0; i < inventory.capacity; i += 1) {
    if (inventory.slot(i) === null) {
      empty += 1;
    }
  }
  return empty - slotsNeeded < 1;
}

export function canGive(
  ctx: WorldContext,
  itemId: string,
  count: number,
  quality: ItemQuality = "normal",
): boolean {
  const def = ctx.content.catalog.find(itemId);
  if (def === null || !ctx.state.inventory.canAdd(itemId, count, def.maxStack, quality)) {
    return false;
  }
  return !wouldUseReservedRodSlot(ctx, itemId, count, def.maxStack);
}

export function give(
  ctx: WorldContext,
  itemId: string,
  count: number,
  quality: ItemQuality = "normal",
): boolean {
  const def = ctx.content.catalog.require(itemId);
  if (!canGive(ctx, itemId, count, quality)) {
    return false;
  }
  return ctx.state.inventory.tryAdd(itemId, count, def.maxStack, quality);
}

export function selectSlot(ctx: WorldContext, index: number): CommandResult {
  if (index < 0 || index >= ctx.state.inventory.hotbarSlots) {
    return ctx.reject(RejectReason.BadCell);
  }
  ctx.state.selectedSlot = index;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function activateBagSlot(ctx: WorldContext, index: number): CommandResult {
  if (index < 0 || index >= ctx.state.inventory.capacity) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (index < ctx.state.inventory.hotbarSlots) {
    return selectSlot(ctx, index);
  }
  ctx.state.inventory.swap(ctx.state.selectedSlot, index);
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function moveSlot(ctx: WorldContext, from: number, to: number): CommandResult {
  const { inventory } = ctx.state;
  if (from < 0 || to < 0 || from >= inventory.capacity || to >= inventory.capacity) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (inventory.moveOrMerge(from, to, (id) => ctx.content.catalog.require(id).maxStack)) {
    ctx.touch();
  }
  return ctx.done(RejectReason.None, true);
}

export function moveOneFromSlot(ctx: WorldContext, from: number, to: number): CommandResult {
  const { inventory } = ctx.state;
  if (from < 0 || to < 0 || from >= inventory.capacity || to >= inventory.capacity) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (inventory.moveOne(from, to, (id) => ctx.content.catalog.require(id).maxStack)) {
    ctx.touch();
  }
  return ctx.done(RejectReason.None, true);
}

export function quickMoveSlot(ctx: WorldContext, slot: number): CommandResult {
  const { inventory } = ctx.state;
  if (slot < 0 || slot >= inventory.capacity) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (inventory.quickMove(slot, (id) => ctx.content.catalog.require(id).maxStack)) {
    ctx.touch();
  }
  return ctx.done(RejectReason.None, true);
}

export function sortBag(ctx: WorldContext): CommandResult {
  ctx.state.inventory.sort(
    (id) => itemSortOrder(ctx, id),
    (id) => ctx.content.catalog.require(id).maxStack,
  );
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function eatSlot(ctx: WorldContext, slot: number): CommandResult {
  if (ctx.state.isFishing) {
    return ctx.reject(RejectReason.AlreadyFishing);
  }
  const stack = ctx.state.inventory.slot(slot);
  if (stack === null) {
    return ctx.reject(RejectReason.MissingItem);
  }
  const def = ctx.content.catalog.find(stack.id);
  const food = def !== null ? findBehavior(def, "food") : null;
  if (food === null || food.heal <= 0) {
    return ctx.reject(RejectReason.MissingItem);
  }
  ctx.state.inventory.tryRemoveFromSlot(slot, 1);
  ctx.state.stamina = Math.min(ctx.content.balance.staminaMax, ctx.state.stamina + food.heal);
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function buy(ctx: WorldContext, itemId: string, count: number): CommandResult {
  if (ctx.state.isFishing) {
    return ctx.reject(RejectReason.AlreadyFishing);
  }
  if (!ctx.merchantPresent() || !ctx.inReach(BOAT_CELL)) {
    return ctx.reject(ctx.merchantPresent() ? RejectReason.BadCell : RejectReason.MerchantAbsent);
  }
  const def = ctx.content.catalog.find(itemId);
  const buyDef = def !== null ? findBehavior(def, "buyable") : null;
  if (def === null || buyDef === null || count < 1) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!offerAllows(ctx, itemId)) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!shopKeeps(ctx, def)) {
    return ctx.reject(RejectReason.NotUnlocked);
  }
  if (!canBuyMore(ctx, itemId) || (itemId === "hammer" && count > 1)) {
    return ctx.reject(RejectReason.BadCell);
  }
  const tool = findBehavior(def, "tool");
  const cost = buyDef.price * count;
  if (ctx.state.gold < cost) {
    return ctx.reject(RejectReason.NotEnoughGold);
  }
  if (tool !== null && tool.replaces.length > 0) {
    if (count !== 1 || !ctx.state.inventory.tryRemove(tool.replaces, 1)) {
      return ctx.reject(RejectReason.MissingItem);
    }
    ctx.state.gold -= cost;
    give(ctx, itemId, 1);
    if (tool.action === "water" && tool.capacity > 0) {
      ctx.state.wateringCharges = tool.capacity;
    }
    ctx.touch();
    return ctx.done(RejectReason.None, true);
  }
  if (!canGive(ctx, itemId, count)) {
    return ctx.reject(RejectReason.InventoryFull);
  }
  ctx.state.gold -= cost;
  give(ctx, itemId, count);
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function sell(ctx: WorldContext, itemId: string, count: number): CommandResult {
  if (ctx.state.isFishing) {
    return ctx.reject(RejectReason.AlreadyFishing);
  }
  if (!ctx.merchantPresent() || !ctx.inReach(BOAT_CELL)) {
    return ctx.reject(ctx.merchantPresent() ? RejectReason.BadCell : RejectReason.MerchantAbsent);
  }
  const price = sellPrice(ctx, itemId);
  if (price === 0 || count < 1 || ctx.state.inventory.count(itemId) < count) {
    return ctx.reject(RejectReason.MissingItem);
  }
  let remaining = count;
  let payout = 0;
  for (let i = ctx.state.inventory.capacity - 1; i >= 0 && remaining > 0; i -= 1) {
    const slot = ctx.state.inventory.slot(i);
    if (slot?.id !== itemId) {
      continue;
    }
    const moved = Math.min(slot.count, remaining);
    payout += qualityPrice(price, stackQuality(slot)) * moved;
    ctx.state.inventory.tryRemoveFromSlot(i, moved);
    remaining -= moved;
  }
  ctx.state.gold += payout;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function shipHeld(ctx: WorldContext, cell: Cell): CommandResult {
  if (!isShippingCell(ctx, cell) || !ctx.inReach(cell)) {
    return ctx.reject(RejectReason.BadCell);
  }
  const slot = ctx.state.inventory.slot(ctx.state.selectedSlot);
  if (slot === null || sellPrice(ctx, slot.id) <= 0) {
    return ctx.reject(RejectReason.MissingItem);
  }
  const quality = stackQuality(slot);
  const existing = ctx.state.shipping.find(
    (stack) => stack.id === slot.id && stack.quality === quality,
  );
  if (existing !== undefined) {
    existing.count += slot.count;
  } else {
    ctx.state.shipping.push({ id: slot.id, count: slot.count, quality });
  }
  ctx.state.inventory.tryRemoveFromSlot(ctx.state.selectedSlot, slot.count);
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function shipmentCount(ctx: WorldContext): number {
  return ctx.state.shipping.reduce((sum, stack) => sum + stack.count, 0);
}

export function equipPackSlot(ctx: WorldContext, slot: number): CommandResult {
  const { inventory } = ctx.state;
  const stack = inventory.slot(slot);
  if (stack === null) {
    return ctx.reject(RejectReason.MissingItem);
  }
  const def = ctx.content.catalog.find(stack.id);
  const pack = def !== null ? findBehavior(def, "backpack") : null;
  if (def === null || pack === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  const nextCapacity = Math.max(inventory.baseSlots, pack.slots);
  if (nextCapacity < inventory.capacity && !inventory.canShrinkTo(nextCapacity)) {
    return ctx.reject(RejectReason.InventoryFull);
  }

  const previous = inventory.equippedPack;
  inventory.tryRemoveFromSlot(slot, 1);
  inventory.resize(nextCapacity, def.id);
  if (previous !== null && previous.length > 0) {
    if (inventory.slot(slot) === null && slot < inventory.capacity) {
      inventory.tryAdd(previous, 1, ctx.content.catalog.require(previous).maxStack);
    } else {
      give(ctx, previous, 1);
    }
  }
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function equipPack(ctx: WorldContext, itemId: string): boolean {
  for (let i = 0; i < ctx.state.inventory.capacity; i += 1) {
    if (ctx.state.inventory.slot(i)?.id === itemId) {
      return equipPackSlot(ctx, i).ok;
    }
  }
  return false;
}

export function unequipPack(ctx: WorldContext): CommandResult {
  const { inventory } = ctx.state;
  const previous = inventory.equippedPack;
  if (previous === null || previous.length === 0) {
    return ctx.reject(RejectReason.MissingItem);
  }
  if (!inventory.canShrinkTo(inventory.baseSlots)) {
    return ctx.reject(RejectReason.InventoryFull);
  }
  if (!inventory.hasEmptyInRange(0, inventory.baseSlots)) {
    return ctx.reject(RejectReason.InventoryFull);
  }

  inventory.resize(inventory.baseSlots, null);
  give(ctx, previous, 1);
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}
