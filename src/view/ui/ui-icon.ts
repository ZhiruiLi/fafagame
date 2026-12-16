import type { UiImageKey } from "../asset-cache.js";

export enum IconKind {
  Hoe = "Hoe",
  Can = "Can",
  Rod = "Rod",
  Hand = "Hand",
  Seed = "Seed",
  Fruit = "Fruit",
  Fish = "Fish",
  Taro = "Taro",
  Bag = "Bag",
  Sword = "Sword",
  Lock = "Lock",
  Coin = "Coin",
  Stamina = "Stamina",
  Sun = "Sun",
  Moon = "Moon",
  Merchant = "Merchant",
  Tent = "Tent",
  Alert = "Alert",
}

const ITEM_ICON_MAP = new Map<string, IconKind>([
  ["hoe", IconKind.Hoe],
  ["can", IconKind.Can],
  ["rod", IconKind.Rod],
  ["hand", IconKind.Hand],
  ["seed", IconKind.Seed],
  ["fruit", IconKind.Fruit],
  ["fish", IconKind.Fish],
  ["taro", IconKind.Taro],
  ["bag", IconKind.Bag],
  ["sword", IconKind.Sword],
  ["lock", IconKind.Lock],
  ["coin", IconKind.Coin],
]);

export function resolveItemIcon(icon: string | null | undefined): IconKind {
  if (icon === null || icon === undefined) {
    return IconKind.Alert;
  }
  return ITEM_ICON_MAP.get(icon.toLowerCase()) ?? IconKind.Alert;
}

export function iconToImageKey(kind: IconKind): UiImageKey {
  switch (kind) {
    case IconKind.Hoe:
      return "iconHoe";
    case IconKind.Can:
      return "iconCan";
    case IconKind.Rod:
      return "iconRod";
    case IconKind.Seed:
      return "iconSeed";
    case IconKind.Fruit:
      return "iconFruit";
    case IconKind.Fish:
      return "iconFish";
    case IconKind.Taro:
      return "iconTaro";
    case IconKind.Bag:
      return "iconBag";
    case IconKind.Hand:
      return "iconHand";
    case IconKind.Lock:
      return "iconLock";
    case IconKind.Coin:
      return "iconCoin";
    case IconKind.Stamina:
      return "iconStamina";
    case IconKind.Sun:
      return "iconSun";
    case IconKind.Moon:
      return "iconMoon";
    case IconKind.Merchant:
      return "iconMerchant";
    case IconKind.Tent:
      return "iconTent";
    case IconKind.Sword:
    case IconKind.Alert:
      return "iconAlert";
  }
}
