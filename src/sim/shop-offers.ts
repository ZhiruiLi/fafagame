import { isRecord, readArray, readBoolean, readInt, requireString } from "./json-guard.js";

export interface ShopOfferRule {
  readonly itemId: string;
  readonly requiresMerchant: boolean;
  readonly minDay: number;
  readonly minGold: number | null;
}

export function parseShopOffers(raw: unknown): readonly ShopOfferRule[] {
  if (!isRecord(raw)) {
    throw new Error("Invalid shop-offers.json root.");
  }
  const entries = readArray(raw, "offers", "shop-offers.json");
  return entries.map((entry) => {
    if (!isRecord(entry)) {
      throw new Error("Shop offer must be an object.");
    }
    const itemId = requireString(entry, "itemId", "shop offer");
    const minGold = entry["minGold"];
    if (minGold !== undefined && (typeof minGold !== "number" || !Number.isFinite(minGold))) {
      throw new Error(`Shop offer '${itemId}' minGold must be a number.`);
    }
    return {
      itemId,
      requiresMerchant: readBoolean(entry, "requiresMerchant"),
      minDay: readInt(entry, "minDay"),
      minGold: typeof minGold === "number" ? Math.trunc(minGold) : null,
    };
  });
}
