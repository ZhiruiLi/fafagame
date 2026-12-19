import {
  isRecord,
  readArray,
  readInt,
  readObject,
  readString,
  readStringArray,
  requireInt,
  requireString,
} from "./json-guard.js";
import { parseReach, type ToolReach } from "./farm-rules.js";
import type { ItemQuality, SaveSlotDto } from "./types.js";

export type ItemBehavior =
  | {
      readonly type: "tool";
      readonly action: string;
      readonly capacity: number;
      readonly reach: ToolReach;
      readonly replaces: string;
    }
  | { readonly type: "food"; readonly heal: number }
  | { readonly type: "sellable"; readonly price: number }
  | { readonly type: "buyable"; readonly price: number }
  | { readonly type: "seed"; readonly crop: string }
  | {
      readonly type: "weapon";
      readonly damage: number;
      readonly chargeMultiplier?: number;
      readonly knockbackDistance?: number;
    }
  | { readonly type: "backpack"; readonly slots: number }
  | { readonly type: "placeable"; readonly kind: string; readonly home: string }
  | { readonly type: "feed" }
  | { readonly type: "furniture"; readonly plane: "floor" | "wall" }
  | { readonly type: "lore"; readonly loreId: string };

export type BehaviorParser = (element: Record<string, unknown>) => ItemBehavior;

const customBehaviorParsers = new Map<string, BehaviorParser>();

export function registerItemBehavior(type: string, parse: BehaviorParser): void {
  customBehaviorParsers.set(type.toLowerCase(), parse);
}

export function parseItemBehavior(raw: unknown): ItemBehavior {
  if (!isRecord(raw)) {
    throw new Error("Item behavior must be an object.");
  }
  const type = requireString(raw, "type", "item behavior").toLowerCase();
  const custom = customBehaviorParsers.get(type);
  if (custom !== undefined) {
    return custom(raw);
  }

  switch (type) {
    case "tool":
      return {
        type: "tool",
        action: readString(raw, "action"),
        capacity: readInt(raw, "capacity"),
        reach: parseReach(readString(raw, "reach", "single")),
        replaces: readString(raw, "replaces"),
      };
    case "placeable":
      return {
        type: "placeable",
        kind: readString(raw, "kind"),
        home: readString(raw, "home"),
      };
    case "feed":
      return { type: "feed" };
    case "furniture": {
      const plane = readString(raw, "plane");
      if (plane !== "floor" && plane !== "wall") {
        throw new Error("Furniture plane must be floor or wall.");
      }
      return { type: "furniture", plane };
    }
    case "food":
      return { type: "food", heal: readInt(raw, "heal") };
    case "sellable":
      return { type: "sellable", price: readInt(raw, "price") };
    case "buyable":
      return { type: "buyable", price: readInt(raw, "price") };
    case "seed":
      return { type: "seed", crop: readString(raw, "crop") };
    case "weapon": {
      const chargeMultiplier =
        typeof raw["chargeMultiplier"] === "number" ? raw["chargeMultiplier"] : undefined;
      const knockbackDistance =
        typeof raw["knockbackDistance"] === "number" ? raw["knockbackDistance"] : undefined;
      return {
        type: "weapon",
        damage: readInt(raw, "damage"),
        ...(chargeMultiplier !== undefined ? { chargeMultiplier } : {}),
        ...(knockbackDistance !== undefined ? { knockbackDistance } : {}),
      };
    }
    case "backpack":
      return { type: "backpack", slots: readInt(raw, "slots") };
    case "lore":
      return { type: "lore", loreId: requireString(raw, "loreId", "lore behavior") };
    default:
      throw new Error(`Unknown item behavior '${type}'.`);
  }
}

export interface ItemDef {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly maxStack: number;
  readonly behaviors: readonly ItemBehavior[];
}

export function findBehavior<K extends ItemBehavior["type"]>(
  def: ItemDef,
  type: K,
): Extract<ItemBehavior, { readonly type: K }> | null {
  for (const candidate of def.behaviors) {
    if (candidate.type === type) {
      return candidate as Extract<ItemBehavior, { readonly type: K }>;
    }
  }
  return null;
}

export function parseItemDef(raw: unknown): ItemDef {
  if (!isRecord(raw)) {
    throw new Error("Item definition must be an object.");
  }
  const behaviors: ItemBehavior[] = [];
  if (raw["behaviors"] !== undefined) {
    const list = readArray(raw, "behaviors", "item definition");
    for (const entry of list) {
      behaviors.push(parseItemBehavior(entry));
    }
  }
  return {
    id: requireString(raw, "id", "item definition"),
    name: readString(raw, "name"),
    icon: readString(raw, "icon"),
    maxStack: Math.max(1, readInt(raw, "maxStack", 1)),
    behaviors,
  };
}

export interface CropDef {
  readonly id: string;
  readonly produce: string;
  readonly growthDays: number;
  readonly seasons: readonly string[];
  readonly regrowDays: number;
  readonly minYield: number;
  readonly extraChance: number;
  readonly greenhouseOnly: boolean;
}

export interface ItemStack {
  id: string;
  count: number;
  quality?: ItemQuality;
}

export function stackQuality(stack: Pick<ItemStack, "quality">): ItemQuality {
  return stack.quality ?? "normal";
}

export function sameGoods(stack: ItemStack, id: string, quality: ItemQuality): boolean {
  return stack.id === id && stackQuality(stack) === quality;
}

export class ItemCatalog {
  private readonly itemsById: ReadonlyMap<string, ItemDef>;
  private readonly cropsById: ReadonlyMap<string, CropDef>;

  public readonly baseSlots: number;
  public readonly hotbarSlots: number;
  public readonly bushProduce: string;
  public readonly fishProduce: string;
  public readonly starting: readonly (ItemStack | null)[];
  public readonly items: readonly ItemDef[];

  private constructor(
    baseSlots: number,
    hotbarSlots: number,
    bushProduce: string,
    fishProduce: string,
    items: readonly ItemDef[],
    crops: readonly CropDef[],
    starting: readonly (ItemStack | null)[],
  ) {
    this.baseSlots = baseSlots;
    this.hotbarSlots = hotbarSlots;
    this.bushProduce = bushProduce;
    this.fishProduce = fishProduce;
    this.items = items;
    this.starting = starting;

    const itemMap = new Map<string, ItemDef>();
    for (const item of items) {
      itemMap.set(item.id, item);
    }
    this.itemsById = itemMap;

    const cropMap = new Map<string, CropDef>();
    for (const crop of crops) {
      cropMap.set(crop.id, crop);
    }
    this.cropsById = cropMap;
  }

  public find(id: string): ItemDef | null {
    return this.itemsById.get(id) ?? null;
  }

  public require(id: string): ItemDef {
    const found = this.find(id);
    if (found === null) {
      throw new Error(`Unknown item '${id}'.`);
    }
    return found;
  }

  public findCrop(id: string): CropDef | null {
    return this.cropsById.get(id) ?? null;
  }

  public requireCrop(id: string): CropDef {
    const found = this.findCrop(id);
    if (found === null) {
      throw new Error(`Unknown crop '${id}'.`);
    }
    return found;
  }

  public static parse(raw: unknown): ItemCatalog {
    if (!isRecord(raw)) {
      throw new Error("Invalid items.json root.");
    }
    const pack = readObject(raw, "backpack", "items.json");
    const sources = readObject(raw, "sources", "items.json");
    const itemArray = readArray(raw, "items", "items.json");
    const items = itemArray.map(parseItemDef);

    const cropArray = readArray(raw, "crops", "items.json");
    const crops: CropDef[] = cropArray.map((entry) => {
      if (!isRecord(entry)) {
        throw new Error("Crop definition must be an object.");
      }
      const seasons = readStringArray(entry, "seasons");
      return {
        id: requireString(entry, "id", "crop"),
        produce: requireString(entry, "produce", "crop"),
        growthDays: requireInt(entry, "growthDays", "crop"),
        seasons,
        regrowDays: readInt(entry, "regrowDays"),
        minYield: Math.max(1, readInt(entry, "minYield", 1)),
        extraChance: Math.min(1, Math.max(0, readInt(entry, "extraChancePercent") / 100)),
        greenhouseOnly: entry["greenhouseOnly"] === true,
      };
    });

    const startingArray = readArray(raw, "starting", "items.json");
    const starting: (ItemStack | null)[] = startingArray.map((entry) => {
      if (entry === null) {
        return null;
      }
      if (!isRecord(entry)) {
        throw new Error("Starting slot must be null or an object.");
      }
      return {
        id: requireString(entry, "id", "starting slot"),
        count: requireInt(entry, "count", "starting slot"),
      };
    });

    return new ItemCatalog(
      requireInt(pack, "baseSlots", "items.json backpack"),
      requireInt(pack, "hotbarSlots", "items.json backpack"),
      requireString(sources, "bush", "items.json sources"),
      requireString(sources, "fishing", "items.json sources"),
      items,
      crops,
      starting,
    );
  }
}

export class Inventory {
  private slotList: (ItemStack | null)[];
  private equippedPackId: string | null = null;

  public readonly baseSlots: number;
  public readonly hotbarSlots: number;

  constructor(baseSlots: number, hotbarSlots: number) {
    this.baseSlots = Math.max(1, baseSlots);
    this.hotbarSlots = Math.min(this.baseSlots, Math.max(1, hotbarSlots));
    this.slotList = new Array<ItemStack | null>(this.baseSlots).fill(null);
  }

  public get capacity(): number {
    return this.slotList.length;
  }

  public get equippedPack(): string | null {
    return this.equippedPackId;
  }

  public get slots(): readonly (ItemStack | null)[] {
    return this.slotList;
  }

  public slot(index: number): ItemStack | null {
    if (index < 0 || index >= this.slotList.length) {
      return null;
    }
    return this.slotList[index] ?? null;
  }

  public count(id: string): number {
    let total = 0;
    for (const slot of this.slotList) {
      if (slot?.id === id) {
        total += slot.count;
      }
    }
    return total;
  }

  public replaceFirst(oldId: string, newId: string): boolean {
    for (let i = 0; i < this.slotList.length; i += 1) {
      if (this.slotList[i]?.id === oldId) {
        this.slotList[i] = { id: newId, count: 1 };
        return true;
      }
    }
    return false;
  }

  public canAdd(
    id: string,
    count: number,
    maxStack: number,
    quality: ItemQuality = "normal",
  ): boolean {
    if (count <= 0) {
      return false;
    }
    let remaining = count;
    for (const slot of this.slotList) {
      if (slot !== null && sameGoods(slot, id, quality)) {
        remaining -= Math.max(0, maxStack - slot.count);
      }
    }
    if (remaining <= 0) {
      return true;
    }
    let empty = 0;
    for (const slot of this.slotList) {
      if (slot === null) {
        empty += 1;
      }
    }
    return empty * maxStack >= remaining;
  }

  public tryAdd(
    id: string,
    count: number,
    maxStack: number,
    quality: ItemQuality = "normal",
  ): boolean {
    if (!this.canAdd(id, count, maxStack, quality)) {
      return false;
    }
    let remaining = count;
    for (let i = 0; i < this.slotList.length && remaining > 0; i += 1) {
      const slot = this.slotList[i] ?? null;
      if (slot === null || !sameGoods(slot, id, quality) || slot.count >= maxStack) {
        continue;
      }
      const moved = Math.min(maxStack - slot.count, remaining);
      slot.count += moved;
      remaining -= moved;
    }

    for (let i = 0; i < this.slotList.length && remaining > 0; i += 1) {
      if ((this.slotList[i] ?? null) !== null) {
        continue;
      }
      const moved = Math.min(maxStack, remaining);
      this.slotList[i] =
        quality === "normal" ? { id, count: moved } : { id, count: moved, quality };
      remaining -= moved;
    }

    return remaining === 0;
  }

  public tryRemove(id: string, count: number): boolean {
    if (count <= 0 || this.count(id) < count) {
      return false;
    }
    let remaining = count;
    for (let i = this.slotList.length - 1; i >= 0 && remaining > 0; i -= 1) {
      const slot = this.slotList[i] ?? null;
      if (slot?.id !== id) {
        continue;
      }
      const moved = Math.min(slot.count, remaining);
      slot.count -= moved;
      remaining -= moved;
      if (slot.count <= 0) {
        this.slotList[i] = null;
      }
    }
    return true;
  }

  public tryRemoveFromSlot(index: number, count: number): boolean {
    const slot = this.slot(index);
    if (slot === null || count <= 0 || slot.count < count) {
      return false;
    }
    slot.count -= count;
    if (slot.count <= 0) {
      this.slotList[index] = null;
    }
    return true;
  }

  public moveOrMerge(from: number, to: number, getMaxStack: (id: string) => number): boolean {
    if (
      from === to ||
      from < 0 ||
      to < 0 ||
      from >= this.slotList.length ||
      to >= this.slotList.length
    ) {
      return false;
    }
    const src = this.slotList[from] ?? null;
    if (src === null) {
      return false;
    }
    const dst = this.slotList[to] ?? null;
    if (dst !== null && sameGoods(dst, src.id, stackQuality(src))) {
      const max = Math.max(1, getMaxStack(dst.id));
      if (dst.count < max) {
        const moved = Math.min(max - dst.count, src.count);
        dst.count += moved;
        src.count -= moved;
        if (src.count <= 0) {
          this.slotList[from] = null;
        }
        return true;
      }
    }

    this.slotList[from] = dst;
    this.slotList[to] = src;
    return true;
  }

  public moveOne(from: number, to: number, getMaxStack: (id: string) => number): boolean {
    if (
      from === to ||
      from < 0 ||
      to < 0 ||
      from >= this.slotList.length ||
      to >= this.slotList.length
    ) {
      return false;
    }
    const src = this.slotList[from] ?? null;
    if (src === null || src.count <= 0) {
      return false;
    }
    const dst = this.slotList[to] ?? null;
    const max = Math.max(1, getMaxStack(src.id));
    if (dst === null) {
      this.slotList[to] =
        stackQuality(src) === "normal"
          ? { id: src.id, count: 1 }
          : { id: src.id, count: 1, quality: stackQuality(src) };
      src.count -= 1;
      if (src.count <= 0) {
        this.slotList[from] = null;
      }
      return true;
    }

    if (sameGoods(dst, src.id, stackQuality(src)) && dst.count < max) {
      dst.count += 1;
      src.count -= 1;
      if (src.count <= 0) {
        this.slotList[from] = null;
      }
      return true;
    }

    return false;
  }

  public quickMove(from: number, getMaxStack: (id: string) => number): boolean {
    if (from < 0 || from >= this.slotList.length || this.slotList.length <= this.hotbarSlots) {
      return false;
    }
    const src = this.slotList[from] ?? null;
    if (src === null) {
      return false;
    }
    const start = from < this.hotbarSlots ? this.hotbarSlots : 0;
    const end = from < this.hotbarSlots ? this.slotList.length : this.hotbarSlots;
    const max = Math.max(1, getMaxStack(src.id));
    let changed = false;

    for (let i = start; i < end && src.count > 0; i += 1) {
      const dst = this.slotList[i] ?? null;
      if (dst === null || !sameGoods(dst, src.id, stackQuality(src)) || dst.count >= max) {
        continue;
      }
      const moved = Math.min(max - dst.count, src.count);
      dst.count += moved;
      src.count -= moved;
      changed = true;
    }

    for (let i = start; i < end && src.count > 0; i += 1) {
      if ((this.slotList[i] ?? null) !== null) {
        continue;
      }
      const moved = Math.min(max, src.count);
      this.slotList[i] =
        stackQuality(src) === "normal"
          ? { id: src.id, count: moved }
          : { id: src.id, count: moved, quality: stackQuality(src) };
      src.count -= moved;
      changed = true;
    }

    if (src.count <= 0) {
      this.slotList[from] = null;
    }
    return changed;
  }

  public canShrinkTo(capacity: number): boolean {
    for (let i = Math.max(0, capacity); i < this.slotList.length; i += 1) {
      if ((this.slotList[i] ?? null) !== null) {
        return false;
      }
    }
    return true;
  }

  public hasEmptyInRange(start: number, endExclusive: number): boolean {
    const lo = Math.max(0, start);
    const hi = Math.min(this.slotList.length, endExclusive);
    for (let i = lo; i < hi; i += 1) {
      if ((this.slotList[i] ?? null) === null) {
        return true;
      }
    }
    return false;
  }

  public sort(getOrder: (id: string) => number, getMaxStack: (id: string) => number): void {
    const merged: ItemStack[] = [];
    for (const slot of this.slotList) {
      if (slot === null || slot.count <= 0) {
        continue;
      }
      let remaining = slot.count;
      const max = Math.max(1, getMaxStack(slot.id));
      for (const existing of merged) {
        if (!sameGoods(existing, slot.id, stackQuality(slot)) || existing.count >= max) {
          continue;
        }
        const moved = Math.min(max - existing.count, remaining);
        existing.count += moved;
        remaining -= moved;
        if (remaining === 0) {
          break;
        }
      }
      while (remaining > 0) {
        const chunk = Math.min(max, remaining);
        merged.push(
          stackQuality(slot) === "normal"
            ? { id: slot.id, count: chunk }
            : { id: slot.id, count: chunk, quality: stackQuality(slot) },
        );
        remaining -= chunk;
      }
    }

    merged.sort((a, b) => {
      const order = getOrder(a.id) - getOrder(b.id);
      if (order !== 0) {
        return order;
      }
      if (a.id !== b.id) {
        return a.id < b.id ? -1 : 1;
      }
      return b.count - a.count;
    });

    for (let i = 0; i < this.slotList.length; i += 1) {
      this.slotList[i] = merged[i] ?? null;
    }
  }

  public swap(a: number, b: number): void {
    if (a === b || a < 0 || b < 0 || a >= this.slotList.length || b >= this.slotList.length) {
      return;
    }
    const temp = this.slotList[a] ?? null;
    this.slotList[a] = this.slotList[b] ?? null;
    this.slotList[b] = temp;
  }

  public resize(capacity: number, packId: string | null): void {
    const target = Math.max(this.baseSlots, capacity);
    if (target < this.slotList.length) {
      for (let i = target; i < this.slotList.length; i += 1) {
        if ((this.slotList[i] ?? null) !== null) {
          throw new Error("Cannot shrink a backpack that still holds items.");
        }
      }
    }
    const next = new Array<ItemStack | null>(target).fill(null);
    const copyLen = Math.min(this.slotList.length, next.length);
    for (let i = 0; i < copyLen; i += 1) {
      next[i] = this.slotList[i] ?? null;
    }
    this.slotList = next;
    this.equippedPackId = packId;
  }

  public loadStarting(starting: readonly (ItemStack | null)[]): void {
    const limit = Math.min(this.slotList.length, starting.length);
    for (let i = 0; i < limit; i += 1) {
      const slot = starting[i] ?? null;
      this.slotList[i] =
        slot === null || slot.count <= 0 ? null : { id: slot.id, count: slot.count };
    }
  }

  public load(
    slots: readonly (SaveSlotDto | null)[],
    packId: string | null,
    capacity: number,
  ): void {
    this.resize(Math.max(capacity, slots.length), packId);
    for (let i = 0; i < this.slotList.length; i += 1) {
      this.slotList[i] = null;
    }
    const limit = Math.min(slots.length, this.slotList.length);
    for (let i = 0; i < limit; i += 1) {
      const slot = slots[i] ?? null;
      if (slot === null || slot.count <= 0 || slot.id.length === 0) {
        continue;
      }
      this.slotList[i] =
        stackQuality(slot) === "normal"
          ? { id: slot.id, count: slot.count }
          : { id: slot.id, count: slot.count, quality: stackQuality(slot) };
    }
  }

  public capture(): (SaveSlotDto | null)[] {
    return this.slotList.map((slot) => {
      if (slot === null) {
        return null;
      }
      return stackQuality(slot) === "normal"
        ? { id: slot.id, count: slot.count }
        : { id: slot.id, count: slot.count, quality: stackQuality(slot) };
    });
  }
}
