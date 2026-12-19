import { hasBuilt, isShippingCell, shippingCell } from "./building-manager.js";
import type { CaveTradeOfferDef } from "./cave-rules.js";
import type { ShopOffer } from "./dialogue-flow.js";
import { canPlantCrop, qualityPrice, seasonsOrAll, type CropRules } from "./farm-rules.js";
import { BOAT_CELL } from "./island-map.js";
import { findBehavior, sameGoods, stackQuality, type CropDef, type ItemDef } from "./items.js";
import {
  RejectReason,
  RodGiftState,
  type Cell,
  type CommandResult,
  type ItemQuality,
  type SaveGoodsDto,
  type ShippingTransferResult,
} from "./types.js";
import { SHIPPING_BOX_SLOTS, type WorldContext } from "./world-state.js";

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
  if (itemId === "hammer") {
    return (
      ctx.state.inventory.count("hammer") < 1 && ctx.state.inventory.count("hammer_copper") < 1
    );
  }
  return true;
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
    if (def.id === "hammer" && ctx.state.inventory.count("hammer_copper") > 0) {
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
  quality: ItemQuality = "normal",
): boolean {
  if (
    ctx.state.rodGift === RodGiftState.Delivered ||
    itemId === "fishing_rod" ||
    ctx.state.inventory.count("fishing_rod") > 0
  ) {
    return false;
  }
  const { inventory } = ctx.state;
  let room = 0;
  for (let i = 0; i < inventory.capacity; i += 1) {
    const slot = inventory.slot(i);
    if (slot !== null && sameGoods(slot, itemId, quality)) {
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

function maxReceivableCount(
  ctx: WorldContext,
  itemId: string,
  maxStack: number,
  quality: ItemQuality,
): number {
  const { inventory } = ctx.state;
  let room = 0;
  let empty = 0;
  for (let i = 0; i < inventory.capacity; i += 1) {
    const slot = inventory.slot(i);
    if (slot === null) {
      empty += 1;
    } else if (sameGoods(slot, itemId, quality)) {
      room += Math.max(0, maxStack - slot.count);
    }
  }
  const reserve =
    ctx.state.rodGift !== RodGiftState.Delivered &&
    itemId !== "fishing_rod" &&
    inventory.count("fishing_rod") === 0
      ? 1
      : 0;
  const usableEmpty = Math.max(0, empty - reserve);
  return room + usableEmpty * maxStack;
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
  return !wouldUseReservedRodSlot(ctx, itemId, count, def.maxStack, quality);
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
  if (ctx.state.stamina >= ctx.content.balance.staminaMax && ctx.state.hp >= ctx.state.maxHp) {
    return ctx.reject(RejectReason.BadCell);
  }
  ctx.state.inventory.tryRemoveFromSlot(slot, 1);
  ctx.state.stamina = Math.min(ctx.content.balance.staminaMax, ctx.state.stamina + food.heal);
  ctx.state.hp = Math.min(ctx.state.maxHp, ctx.state.hp + food.heal);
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

function shippingTransferFail(ctx: WorldContext, reason: RejectReason): ShippingTransferResult {
  ctx.state.lastReject = reason;
  return { ok: false, reason, moved: 0, partial: false };
}

function canUseShippingBoxNow(ctx: WorldContext): boolean {
  return ctx.state.placeId === "outdoors" && !ctx.state.isFishing && ctx.inReach(shippingCell(ctx));
}

function addToShippingBox(
  ctx: WorldContext,
  itemId: string,
  count: number,
  quality: ItemQuality,
): number {
  const maxStack = Math.max(1, ctx.content.catalog.find(itemId)?.maxStack ?? 99);
  let remaining = count;
  for (const entry of ctx.state.shipping) {
    if (remaining <= 0) {
      break;
    }
    if (entry.id !== itemId || entry.quality !== quality || entry.count >= maxStack) {
      continue;
    }
    const moved = Math.min(maxStack - entry.count, remaining);
    entry.count += moved;
    remaining -= moved;
  }
  while (remaining > 0 && ctx.state.shipping.length < SHIPPING_BOX_SLOTS) {
    const chunk = Math.min(maxStack, remaining);
    ctx.state.shipping.push({ id: itemId, count: chunk, quality });
    remaining -= chunk;
  }
  return count - remaining;
}

export function shippingSlots(ctx: WorldContext): readonly SaveGoodsDto[] {
  return ctx.state.shipping.map((stack) => ({ ...stack }));
}

export function shippingCapacity(): number {
  return SHIPPING_BOX_SLOTS;
}

export function shippingEstimatedGold(ctx: WorldContext): number {
  let total = 0;
  for (const stack of ctx.state.shipping) {
    total += qualityPrice(sellPrice(ctx, stack.id), stack.quality) * stack.count;
  }
  return total;
}

export function canOpenShippingBox(ctx: WorldContext, cell: Cell): boolean {
  return (
    ctx.state.placeId === "outdoors" &&
    !ctx.state.isFishing &&
    isShippingCell(ctx, cell) &&
    ctx.inReach(cell)
  );
}

export function depositToShippingBox(
  ctx: WorldContext,
  bagSlot: number,
  count: number,
): ShippingTransferResult {
  if (!canUseShippingBoxNow(ctx)) {
    return shippingTransferFail(ctx, RejectReason.BadCell);
  }
  const slot = ctx.state.inventory.slot(bagSlot);
  if (slot === null) {
    return shippingTransferFail(ctx, RejectReason.MissingItem);
  }
  const requested = Math.trunc(count);
  if (requested < 1) {
    return shippingTransferFail(ctx, RejectReason.BadCell);
  }
  if (sellPrice(ctx, slot.id) <= 0) {
    return shippingTransferFail(ctx, RejectReason.NotSellable);
  }
  const want = Math.min(slot.count, requested);
  const moved = addToShippingBox(ctx, slot.id, want, stackQuality(slot));
  if (moved <= 0) {
    return shippingTransferFail(ctx, RejectReason.ShippingFull);
  }
  ctx.state.inventory.tryRemoveFromSlot(bagSlot, moved);
  const partial = moved < want;
  const reason = partial ? RejectReason.ShippingFull : RejectReason.None;
  ctx.state.lastReject = reason;
  ctx.touch();
  return { ok: true, reason, moved, partial };
}

export function withdrawFromShippingBox(
  ctx: WorldContext,
  shippingIndex: number,
  count: number,
): ShippingTransferResult {
  if (!canUseShippingBoxNow(ctx)) {
    return shippingTransferFail(ctx, RejectReason.BadCell);
  }
  if (shippingIndex < 0 || shippingIndex >= ctx.state.shipping.length) {
    return shippingTransferFail(ctx, RejectReason.MissingItem);
  }
  const requested = Math.trunc(count);
  if (requested < 1) {
    return shippingTransferFail(ctx, RejectReason.BadCell);
  }
  const entry = ctx.state.shipping[shippingIndex];
  if (entry === undefined) {
    return shippingTransferFail(ctx, RejectReason.MissingItem);
  }
  const maxStack = Math.max(1, ctx.content.catalog.find(entry.id)?.maxStack ?? 99);
  const want = Math.min(entry.count, requested);
  const room = maxReceivableCount(ctx, entry.id, maxStack, entry.quality);
  const moved = Math.min(want, room);
  if (moved <= 0) {
    return shippingTransferFail(ctx, RejectReason.InventoryFull);
  }
  ctx.state.inventory.tryAdd(entry.id, moved, maxStack, entry.quality);
  entry.count -= moved;
  if (entry.count <= 0) {
    ctx.state.shipping.splice(shippingIndex, 1);
  }
  const partial = moved < want;
  const reason = partial ? RejectReason.InventoryFull : RejectReason.None;
  ctx.state.lastReject = reason;
  ctx.touch();
  return { ok: true, reason, moved, partial };
}

export function depositAllShippable(
  ctx: WorldContext,
  options?: { readonly includeFood?: boolean },
): ShippingTransferResult {
  if (!canUseShippingBoxNow(ctx)) {
    return shippingTransferFail(ctx, RejectReason.BadCell);
  }
  const includeFood = options?.includeFood === true;
  const { inventory } = ctx.state;
  let eligible = 0;
  let totalMoved = 0;
  let anyLeftover = false;

  for (let i = 0; i < inventory.capacity; i += 1) {
    const slot = inventory.slot(i);
    if (slot === null || sellPrice(ctx, slot.id) <= 0) {
      continue;
    }
    if (!includeFood) {
      const def = ctx.content.catalog.find(slot.id);
      if (def !== null && findBehavior(def, "food") !== null) {
        continue;
      }
    }
    const want = slot.count;
    eligible += want;
    const moved = addToShippingBox(ctx, slot.id, want, stackQuality(slot));
    if (moved > 0) {
      inventory.tryRemoveFromSlot(i, moved);
      totalMoved += moved;
    }
    if (moved < want) {
      anyLeftover = true;
    }
  }

  if (eligible === 0) {
    return shippingTransferFail(ctx, RejectReason.MissingItem);
  }
  if (totalMoved === 0) {
    return shippingTransferFail(ctx, RejectReason.ShippingFull);
  }
  const reason = anyLeftover ? RejectReason.ShippingFull : RejectReason.None;
  ctx.state.lastReject = reason;
  ctx.touch();
  return { ok: true, reason, moved: totalMoved, partial: anyLeftover };
}

export function shipHeld(ctx: WorldContext, cell: Cell): CommandResult {
  if (!isShippingCell(ctx, cell) || !ctx.inReach(cell)) {
    return ctx.reject(RejectReason.BadCell);
  }
  const slot = ctx.state.inventory.slot(ctx.state.selectedSlot);
  if (slot === null || sellPrice(ctx, slot.id) <= 0) {
    return ctx.reject(RejectReason.MissingItem);
  }
  const moved = addToShippingBox(ctx, slot.id, slot.count, stackQuality(slot));
  if (moved <= 0) {
    return ctx.reject(RejectReason.ShippingFull);
  }
  ctx.state.inventory.tryRemoveFromSlot(ctx.state.selectedSlot, moved);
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

export function ownsCaveTradeResult(ctx: WorldContext, itemId: string): boolean {
  return ctx.state.inventory.count(itemId) > 0 || ctx.state.inventory.equippedPack === itemId;
}

export function caveTradeOffers(ctx: WorldContext): readonly CaveTradeOfferDef[] {
  const inv = ctx.state.inventory;
  const hasKiln = inv.count("cave_kiln_core") > 0;
  if (
    !ctx.state.caveRevealed &&
    inv.count("cave_ore") === 0 &&
    inv.count("cave_crystal") === 0 &&
    !hasKiln
  ) {
    return [];
  }
  const showLayer2 = ctx.state.caveLayer2Unlocked || hasKiln;
  if (showLayer2) {
    return ctx.content.caveTrades;
  }
  return ctx.content.caveTrades.filter(
    (offer) => !offer.materials.some((mat) => mat.itemId === "cave_kiln_core"),
  );
}

function freedSlotsAfterMaterials(
  ctx: WorldContext,
  materials: readonly { readonly itemId: string; readonly count: number }[],
): number {
  const { inventory } = ctx.state;
  const remaining = new Map<string, number>();
  for (const mat of materials) {
    remaining.set(mat.itemId, (remaining.get(mat.itemId) ?? 0) + mat.count);
  }
  let freed = 0;
  for (let i = 0; i < inventory.capacity; i += 1) {
    const slot = inventory.slot(i);
    if (slot === null) {
      continue;
    }
    const need = remaining.get(slot.id) ?? 0;
    if (need <= 0) {
      continue;
    }
    if (slot.count <= need) {
      freed += 1;
      remaining.set(slot.id, need - slot.count);
    } else {
      remaining.set(slot.id, 0);
    }
  }
  return freed;
}

export function tradeOffer(ctx: WorldContext, offerId: string): CommandResult {
  if (!ctx.merchantPresent()) {
    return ctx.reject(RejectReason.MerchantAbsent);
  }
  const offer = ctx.content.caveTrades.find((entry) => entry.id === offerId);
  if (offer === undefined) {
    return ctx.reject(RejectReason.MissingItem);
  }
  if (offer.oncePerSave && ownsCaveTradeResult(ctx, offer.resultItemId)) {
    return ctx.reject(RejectReason.NotUnlocked);
  }
  if (ctx.state.gold < offer.goldCost) {
    return ctx.reject(RejectReason.NotEnoughGold);
  }
  for (const mat of offer.materials) {
    if (ctx.state.inventory.count(mat.itemId) < mat.count) {
      return ctx.reject(RejectReason.MissingItem);
    }
  }
  // Check exact post-deduction capacity (including reserved rod slot) before mutating.
  const resultDef = ctx.content.catalog.find(offer.resultItemId);
  if (resultDef === null) {
    return ctx.reject(RejectReason.MissingItem);
  }
  const inv = ctx.state.inventory;
  const resultTool = findBehavior(resultDef, "tool");
  if (resultTool !== null && resultTool.replaces.length > 0) {
    if (inv.count(resultTool.replaces) < 1) {
      return ctx.reject(RejectReason.MissingItem);
    }
    for (const mat of offer.materials) {
      inv.tryRemove(mat.itemId, mat.count);
    }
    ctx.state.gold -= offer.goldCost;
    inv.replaceFirst(resultTool.replaces, offer.resultItemId);
    ctx.touch();
    return ctx.done(RejectReason.None, true);
  }

  const freedSlots = freedSlotsAfterMaterials(ctx, offer.materials);
  const reserve =
    ctx.state.rodGift !== RodGiftState.Delivered &&
    offer.resultItemId !== "fishing_rod" &&
    inv.count("fishing_rod") === 0
      ? 1
      : 0;
  let existingRoom = 0;
  let currentEmpty = 0;
  for (let i = 0; i < inv.capacity; i += 1) {
    const slot = inv.slot(i);
    if (slot === null) {
      currentEmpty += 1;
    } else if (sameGoods(slot, offer.resultItemId, "normal")) {
      existingRoom += Math.max(0, resultDef.maxStack - slot.count);
    }
  }
  const usableEmpty = Math.max(0, currentEmpty + freedSlots - reserve);
  const fitsInBag = existingRoom + usableEmpty * resultDef.maxStack >= offer.resultCount;
  const resultPack = findBehavior(resultDef, "backpack");
  const canAutoEquipPack =
    resultPack !== null && offer.resultCount === 1 && inv.equippedPack === null;

  if (!fitsInBag && !canAutoEquipPack) {
    return ctx.reject(RejectReason.InventoryFull);
  }
  for (const mat of offer.materials) {
    inv.tryRemove(mat.itemId, mat.count);
  }
  ctx.state.gold -= offer.goldCost;
  if (!fitsInBag && canAutoEquipPack) {
    const nextCapacity = Math.max(inv.baseSlots, resultPack.slots);
    inv.resize(nextCapacity, resultDef.id);
  } else {
    give(ctx, offer.resultItemId, offer.resultCount);
  }
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}
