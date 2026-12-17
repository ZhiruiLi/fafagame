import { isItemImageKey, type ItemImageKey, type UiImageKey } from "../asset-cache.js";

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
  Coop = "Coop",
  Barn = "Barn",
  Greenhouse = "Greenhouse",
  Build = "Build",
  Tent = "Tent",
  Axe = "Axe",
  Hammer = "Hammer",
  ShellScallop = "ShellScallop",
  ShellSpiral = "ShellSpiral",
  ShellPearl = "ShellPearl",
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
  ["axe", IconKind.Axe],
  ["hammer", IconKind.Hammer],
  ["shell-scallop", IconKind.ShellScallop],
  ["shell-spiral", IconKind.ShellSpiral],
  ["shell-pearl", IconKind.ShellPearl],
]);

export type IconRef = IconKind | ItemImageKey;

export function resolveItemIcon(icon: string | null | undefined): IconRef {
  if (icon === null || icon === undefined) {
    return IconKind.Alert;
  }
  return isItemImageKey(icon) ? icon : (ITEM_ICON_MAP.get(icon.toLowerCase()) ?? IconKind.Alert);
}

export function iconToImageKey(kind: IconRef): UiImageKey {
  if (isItemImageKey(kind)) return kind;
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
    case IconKind.Coop:
      return "iconCoop";
    case IconKind.Barn:
      return "iconBarn";
    case IconKind.Greenhouse:
      return "iconGreenhouse";
    case IconKind.Build:
      return "iconBuild";
    case IconKind.Tent:
      return "iconTent";
    case IconKind.Axe:
      return "iconAxe";
    case IconKind.Hammer:
      return "iconHammer";
    case IconKind.ShellScallop:
      return "iconShellScallop";
    case IconKind.ShellSpiral:
      return "iconShellSpiral";
    case IconKind.ShellPearl:
      return "iconShellPearl";
    case IconKind.Sword:
    case IconKind.Alert:
      return "iconAlert";
  }
}
