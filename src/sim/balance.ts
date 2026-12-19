import {
  isRecord,
  readArray,
  readInt,
  readNumber,
  readObject,
  readString,
  readStringArray,
  readStringMap,
  requireInt,
  requireNumber,
  requireString,
} from "./json-guard.js";
import type { ShellRules } from "./shells.js";

export interface CostTable {
  readonly till: number;
  readonly plant: number;
  readonly water: number;
  readonly harvest: number;
  readonly forage: number;
  readonly fish: number;
  readonly smash: number;
  readonly pickShell: number;
  readonly caveMove: number;
  readonly caveHit: number;
  readonly caveShove: number;
  readonly caveEvade: number;
  readonly caveMine: number;
  readonly cavePickFragment: number;
  readonly caveUnseal: number;
}

export interface Balance {
  readonly staminaMax: number;
  readonly minutesPerRealSecond: number;
  readonly dayMinutes: number;
  readonly taroGrowthDays: number;
  readonly fruitRegrowDays: number;
  readonly staminaCost: CostTable;
  readonly minuteCost: CostTable;
  readonly shells: ShellRules;
}

export interface NamedText {
  readonly hoe: string;
  readonly can: string;
  readonly rod: string;
  readonly hand: string;
  readonly fruit: string;
  readonly fish: string;
  readonly taroSeed: string;
  readonly taro: string;
}

export interface FeedbackText {
  readonly tilled: string;
  readonly planted: string;
  readonly watered: string;
  readonly harvested: string;
  readonly foraged: string;
  readonly castRod: string;
  readonly fishCaught: string;
  readonly fishMissed: string;
  readonly slept: string;
  readonly ate: string;
  readonly boughtSeed: string;
  readonly sold: string;
  readonly outOfRange: string;
  readonly enterTentToSleep: string;
  readonly tillFirst: string;
  readonly alreadyWatered: string;
  readonly cropNeedsWater: string;
  readonly cropWatered: string;
  readonly bushEmpty: string;
  readonly useRodToFish: string;
  readonly fishAtPier: string;
  readonly caveRevealed: string;
  readonly caveDropPartial: string;
}

export interface LoreTextEntry {
  readonly title: string;
  readonly hint: string;
  readonly body: string;
}

export interface PromptText {
  readonly merchantName: string;
  readonly staminaBar: string;
  readonly bagButton: string;
  readonly bagTitle: string;
  readonly bagHotbarRow: string;
  readonly bagExtraRow: string;
  readonly bagLockedHint: string;
  readonly bagEquipHeader: string;
  readonly bagPackSlotEmpty: string;
  readonly bagPackSlotTitle: string;
  readonly bagCapacityPill: string;
  readonly bagSort: string;
  readonly bagControlsHint: string;
  readonly heldPrefix: string;
  readonly emptyHands: string;
  readonly heldEmptyHint: string;
  readonly packSlotTooltip: string;
  readonly hintEat: string;
  readonly hintEquip: string;
  readonly hintUnequip: string;
  readonly hintPlant: string;
  readonly hintTool: string;
  readonly packUnequipBlocked: string;
  readonly staminaFull: string;
  readonly needHoeHint: string;
  readonly needSeedHint: string;
  readonly eatInHand: string;
  readonly equipInHand: string;
  readonly shopTitle: string;
  readonly shopBuyHeader: string;
  readonly shopSellHeader: string;
  readonly ownedCount: string;
  readonly owned: string;
  readonly unitPrice: string;
  readonly fruitDesc: string;
  readonly fishDesc: string;
  readonly seedDesc: string;
  readonly taroDesc: string;
  readonly behaviorFood: string;
  readonly behaviorSell: string;
  readonly behaviorSeed: string;
  readonly behaviorTool: string;
  readonly behaviorWeapon: string;
  readonly behaviorPack: string;
  readonly badgeMerchantNew: string;
  readonly badgeMerchantOpen: string;
  readonly badgeTentRest: string;
  readonly keyUse: string;
  readonly keyClose: string;
  readonly sleep: string;
  readonly enterTent: string;
  readonly leaveTent: string;
  readonly talkMerchant: string;
  readonly forage: string;
  readonly bushRegrow: string;
  readonly harvest: string;
  readonly till: string;
  readonly plant: string;
  readonly water: string;
  readonly cropGrowing: string;
  readonly fish: string;
  readonly reelIn: string;
  readonly walkCloser: string;
  readonly refill: string;
  readonly tend: string;
  readonly ship: string;
  readonly place: string;
  readonly smash: string;
  readonly pickShell: string;
  readonly enterCave: string;
  readonly exitCave: string;
  readonly unsealCave: string;
  readonly enterCaveLayer2: string;
  readonly mineOre: string;
  readonly hitMonster: string;
  readonly shoveMonster: string;
  readonly pickFragment: string;
  readonly inspectLore: string;
  readonly takeToBag: string;
  readonly shopTradeHeader: string;
  readonly tradeAction: string;
}

export interface WelcomeText {
  readonly title: string;
  readonly subtitle: string;
  readonly continue: string;
  readonly newGame: string;
  readonly noSave: string;
  readonly confirmNew: string;
  readonly confirm: string;
  readonly back: string;
}

export interface GameText {
  readonly intro: readonly string[];
  readonly merchantReturn: string;
  readonly faintHint: string;
  readonly date: string;
  readonly seasons: readonly string[];
  readonly weekdays: readonly string[];
  readonly day: string;
  readonly time: string;
  readonly stamina: string;
  readonly gold: string;
  readonly eat: string;
  readonly sellOne: string;
  readonly sellAll: string;
  readonly buySeed: string;
  readonly continue: string;
  readonly close: string;
  readonly bite: string;
  readonly fishing: string;
  readonly saveFailed: string;
  readonly loadFailed: string;
  readonly welcome: WelcomeText;
  readonly tools: NamedText;
  readonly items: NamedText;
  readonly feedback: FeedbackText;
  readonly prompts: PromptText;
  readonly lore: Readonly<Record<string, LoreTextEntry>>;
  readonly reasons: ReadonlyMap<string, string>;
}

function parseCostTable(obj: Record<string, unknown>, isMinute: boolean): CostTable {
  return {
    till: readInt(obj, "till"),
    plant: readInt(obj, "plant"),
    water: readInt(obj, "water"),
    harvest: readInt(obj, "harvest"),
    forage: readInt(obj, "forage"),
    fish: readInt(obj, "fish"),
    smash: requireInt(obj, "smash", "balance cost"),
    pickShell: requireInt(obj, "pickShell", "balance cost"),
    caveMove: readInt(obj, "caveMove", isMinute ? 1 : 0),
    caveHit: readInt(obj, "caveHit", isMinute ? 2 : 4),
    caveShove: readInt(obj, "caveShove", isMinute ? 1 : 0),
    caveEvade: readInt(obj, "caveEvade", isMinute ? 1 : 0),
    caveMine: readInt(obj, "caveMine", isMinute ? 5 : 6),
    cavePickFragment: readInt(obj, "cavePickFragment", isMinute ? 2 : 0),
    caveUnseal: readInt(obj, "caveUnseal", isMinute ? 15 : 12),
  };
}

function parseShellRules(raw: Record<string, unknown>): ShellRules {
  const table = readObject(raw, "shells", "balance.json");
  const weights = readArray(table, "weights", "balance.json shells").map((entry) => {
    if (!isRecord(entry)) {
      throw new Error("Shell weight must be an object.");
    }
    const weight = requireInt(entry, "weight", "shell weight");
    if (weight <= 0) {
      throw new Error("Shell weight must be positive.");
    }
    return { itemId: requireString(entry, "itemId", "shell weight"), weight };
  });
  if (weights.length === 0) {
    throw new Error("Shell weights are missing.");
  }
  return {
    cap: requireInt(table, "cap", "balance.json shells"),
    spacing: requireInt(table, "spacing", "balance.json shells"),
    despawnChance: requireNumber(table, "despawnChance", "balance.json shells"),
    spawnChance: requireNumber(table, "spawnChance", "balance.json shells"),
    weights,
  };
}

export function parseBalance(raw: unknown): Balance {
  if (!isRecord(raw)) {
    throw new Error("Invalid balance.json root.");
  }
  return {
    staminaMax: readInt(raw, "staminaMax"),
    minutesPerRealSecond: readNumber(raw, "minutesPerRealSecond"),
    dayMinutes: readInt(raw, "dayMinutes"),
    taroGrowthDays: readInt(raw, "taroGrowthDays"),
    fruitRegrowDays: readInt(raw, "fruitRegrowDays"),
    staminaCost: parseCostTable(readObject(raw, "staminaCost", "balance.json"), false),
    minuteCost: parseCostTable(readObject(raw, "minuteCost", "balance.json"), true),
    shells: parseShellRules(raw),
  };
}

function parseNamedText(raw: Record<string, unknown> | null): NamedText {
  if (raw === null) {
    return {
      hoe: "",
      can: "",
      rod: "",
      hand: "",
      fruit: "",
      fish: "",
      taroSeed: "",
      taro: "",
    };
  }
  return {
    hoe: readString(raw, "hoe"),
    can: readString(raw, "can"),
    rod: readString(raw, "rod"),
    hand: readString(raw, "hand"),
    fruit: readString(raw, "fruit"),
    fish: readString(raw, "fish"),
    taroSeed: readString(raw, "taroSeed"),
    taro: readString(raw, "taro"),
  };
}

function optionalObject(
  root: Record<string, unknown>,
  key: string,
): Record<string, unknown> | null {
  const value = root[key];
  return isRecord(value) ? value : null;
}

export function parseGameText(raw: unknown): GameText {
  if (!isRecord(raw)) {
    throw new Error("Invalid strings.zh.json root.");
  }
  const welcomeRaw = optionalObject(raw, "welcome") ?? {};
  const feedbackRaw = optionalObject(raw, "feedback") ?? {};
  const promptsRaw = optionalObject(raw, "prompts") ?? {};

  return {
    intro: readStringArray(raw, "intro"),
    merchantReturn: readString(raw, "merchantReturn"),
    faintHint: readString(raw, "faintHint"),
    date: readString(raw, "date"),
    seasons: readStringArray(raw, "seasons"),
    weekdays: readStringArray(raw, "weekdays"),
    day: readString(raw, "day"),
    time: readString(raw, "time"),
    stamina: readString(raw, "stamina"),
    gold: readString(raw, "gold"),
    eat: readString(raw, "eat"),
    sellOne: readString(raw, "sellOne"),
    sellAll: readString(raw, "sellAll"),
    buySeed: readString(raw, "buySeed"),
    continue: readString(raw, "continue"),
    close: readString(raw, "close"),
    bite: readString(raw, "bite"),
    fishing: readString(raw, "fishing"),
    saveFailed: readString(raw, "saveFailed"),
    loadFailed: readString(raw, "loadFailed"),
    welcome: {
      title: readString(welcomeRaw, "title"),
      subtitle: readString(welcomeRaw, "subtitle"),
      continue: readString(welcomeRaw, "continue"),
      newGame: readString(welcomeRaw, "newGame"),
      noSave: readString(welcomeRaw, "noSave"),
      confirmNew: readString(welcomeRaw, "confirmNew"),
      confirm: readString(welcomeRaw, "confirm"),
      back: readString(welcomeRaw, "back"),
    },
    tools: parseNamedText(optionalObject(raw, "tools")),
    items: parseNamedText(optionalObject(raw, "items")),
    feedback: {
      tilled: readString(feedbackRaw, "tilled"),
      planted: readString(feedbackRaw, "planted"),
      watered: readString(feedbackRaw, "watered"),
      harvested: readString(feedbackRaw, "harvested"),
      foraged: readString(feedbackRaw, "foraged"),
      castRod: readString(feedbackRaw, "castRod"),
      fishCaught: readString(feedbackRaw, "fishCaught"),
      fishMissed: readString(feedbackRaw, "fishMissed"),
      slept: readString(feedbackRaw, "slept"),
      ate: readString(feedbackRaw, "ate"),
      boughtSeed: readString(feedbackRaw, "boughtSeed"),
      sold: readString(feedbackRaw, "sold"),
      outOfRange: readString(feedbackRaw, "outOfRange"),
      enterTentToSleep: readString(feedbackRaw, "enterTentToSleep"),
      tillFirst: readString(feedbackRaw, "tillFirst"),
      alreadyWatered: readString(feedbackRaw, "alreadyWatered"),
      cropNeedsWater: readString(feedbackRaw, "cropNeedsWater"),
      cropWatered: readString(feedbackRaw, "cropWatered"),
      bushEmpty: readString(feedbackRaw, "bushEmpty"),
      useRodToFish: readString(feedbackRaw, "useRodToFish"),
      fishAtPier: readString(feedbackRaw, "fishAtPier"),
      caveRevealed: readString(feedbackRaw, "caveRevealed", "石块下露出了一处洞口"),
      caveDropPartial: readString(feedbackRaw, "caveDropPartial", "背包满了，部分掉落未拾取。"),
    },
    prompts: {
      merchantName: readString(promptsRaw, "merchantName"),
      staminaBar: readString(promptsRaw, "staminaBar"),
      bagButton: readString(promptsRaw, "bagButton"),
      bagTitle: readString(promptsRaw, "bagTitle"),
      bagHotbarRow: readString(promptsRaw, "bagHotbarRow"),
      bagExtraRow: readString(promptsRaw, "bagExtraRow"),
      bagLockedHint: readString(promptsRaw, "bagLockedHint"),
      bagEquipHeader: readString(promptsRaw, "bagEquipHeader"),
      bagPackSlotEmpty: readString(promptsRaw, "bagPackSlotEmpty"),
      bagPackSlotTitle: readString(promptsRaw, "bagPackSlotTitle"),
      bagCapacityPill: readString(promptsRaw, "bagCapacityPill"),
      bagSort: readString(promptsRaw, "bagSort"),
      bagControlsHint: readString(promptsRaw, "bagControlsHint"),
      heldPrefix: readString(promptsRaw, "heldPrefix"),
      emptyHands: readString(promptsRaw, "emptyHands"),
      heldEmptyHint: readString(promptsRaw, "heldEmptyHint"),
      packSlotTooltip: readString(promptsRaw, "packSlotTooltip"),
      hintEat: readString(promptsRaw, "hintEat"),
      hintEquip: readString(promptsRaw, "hintEquip"),
      hintUnequip: readString(promptsRaw, "hintUnequip"),
      hintPlant: readString(promptsRaw, "hintPlant"),
      hintTool: readString(promptsRaw, "hintTool"),
      packUnequipBlocked: readString(promptsRaw, "packUnequipBlocked"),
      staminaFull: readString(promptsRaw, "staminaFull"),
      needHoeHint: readString(promptsRaw, "needHoeHint"),
      needSeedHint: readString(promptsRaw, "needSeedHint"),
      eatInHand: readString(promptsRaw, "eatInHand"),
      equipInHand: readString(promptsRaw, "equipInHand"),
      shopTitle: readString(promptsRaw, "shopTitle"),
      shopBuyHeader: readString(promptsRaw, "shopBuyHeader"),
      shopSellHeader: readString(promptsRaw, "shopSellHeader"),
      ownedCount: readString(promptsRaw, "ownedCount"),
      owned: readString(promptsRaw, "owned", "已拥有"),
      unitPrice: readString(promptsRaw, "unitPrice"),
      fruitDesc: readString(promptsRaw, "fruitDesc"),
      fishDesc: readString(promptsRaw, "fishDesc"),
      seedDesc: readString(promptsRaw, "seedDesc"),
      taroDesc: readString(promptsRaw, "taroDesc"),
      behaviorFood: readString(promptsRaw, "behaviorFood"),
      behaviorSell: readString(promptsRaw, "behaviorSell"),
      behaviorSeed: readString(promptsRaw, "behaviorSeed"),
      behaviorTool: readString(promptsRaw, "behaviorTool"),
      behaviorWeapon: readString(promptsRaw, "behaviorWeapon"),
      behaviorPack: readString(promptsRaw, "behaviorPack"),
      badgeMerchantNew: readString(promptsRaw, "badgeMerchantNew"),
      badgeMerchantOpen: readString(promptsRaw, "badgeMerchantOpen"),
      badgeTentRest: readString(promptsRaw, "badgeTentRest"),
      keyUse: readString(promptsRaw, "keyUse"),
      keyClose: readString(promptsRaw, "keyClose"),
      sleep: readString(promptsRaw, "sleep"),
      enterTent: readString(promptsRaw, "enterTent"),
      leaveTent: readString(promptsRaw, "leaveTent"),
      talkMerchant: readString(promptsRaw, "talkMerchant"),
      forage: readString(promptsRaw, "forage"),
      bushRegrow: readString(promptsRaw, "bushRegrow"),
      harvest: readString(promptsRaw, "harvest"),
      till: readString(promptsRaw, "till"),
      plant: readString(promptsRaw, "plant"),
      water: readString(promptsRaw, "water"),
      cropGrowing: readString(promptsRaw, "cropGrowing"),
      fish: readString(promptsRaw, "fish"),
      reelIn: readString(promptsRaw, "reelIn"),
      walkCloser: readString(promptsRaw, "walkCloser"),
      refill: readString(promptsRaw, "refill"),
      tend: readString(promptsRaw, "tend"),
      ship: readString(promptsRaw, "ship"),
      place: readString(promptsRaw, "place"),
      smash: readString(promptsRaw, "smash"),
      pickShell: readString(promptsRaw, "pickShell"),
      enterCave: readString(promptsRaw, "enterCave", "进入"),
      exitCave: readString(promptsRaw, "exitCave", "上去"),
      unsealCave: readString(promptsRaw, "unsealCave", "敲开"),
      enterCaveLayer2: readString(promptsRaw, "enterCaveLayer2", "下去"),
      mineOre: readString(promptsRaw, "mineOre", "开采"),
      hitMonster: readString(promptsRaw, "hitMonster", "敲击"),
      shoveMonster: readString(promptsRaw, "shoveMonster", "推开"),
      pickFragment: readString(promptsRaw, "pickFragment", "拾取"),
      inspectLore: readString(promptsRaw, "inspectLore", "查看"),
      takeToBag: readString(promptsRaw, "takeToBag", "收回背包"),
      shopTradeHeader: readString(promptsRaw, "shopTradeHeader", "矿石打造"),
      tradeAction: readString(promptsRaw, "tradeAction", "兑换"),
    },
    lore: parseLoreTable(optionalObject(raw, "lore")),
    reasons: readStringMap(raw, "reasons"),
  };
}

function parseLoreTable(
  raw: Record<string, unknown> | null,
): Readonly<Record<string, LoreTextEntry>> {
  const result: Record<string, LoreTextEntry> = {};
  if (raw === null) {
    return result;
  }
  for (const [key, value] of Object.entries(raw)) {
    if (!isRecord(value)) {
      continue;
    }
    result[key] = {
      title: readString(value, "title"),
      hint: readString(value, "hint"),
      body: readString(value, "body"),
    };
  }
  return result;
}

export function formatText(template: string, ...args: readonly (string | number)[]): string {
  return template.replace(/\{(\d+)(?::([^}]+))?\}/g, (_match, idxText: string, spec?: string) => {
    const idx = Number(idxText);
    const value = args[idx];
    if (value === undefined) {
      return "";
    }
    if (spec !== undefined && /^0+$/.test(spec) && typeof value === "number") {
      return Math.trunc(value).toString().padStart(spec.length, "0");
    }
    return String(value);
  });
}
