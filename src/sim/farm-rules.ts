import type { Cell, ItemQuality } from "./types.js";

export const SEASON_LENGTH = 28;

export const SEASONS = ["spring", "summer", "fall", "winter"] as const;

export type SeasonId = (typeof SEASONS)[number];

export type ToolReach = "single" | "line3" | "line5" | "box3" | "box6";

export type SprinklerTier = "basic" | "quality" | "iridium";

export type AnimalHome = "coop" | "barn";

export interface CropRules {
  readonly seasons: readonly SeasonId[];
  readonly growthDays: number;
  readonly regrowDays: number;
  readonly minYield: number;
  readonly extraChance: number;
  readonly greenhouseOnly: boolean;
}

export interface AnimalKind {
  readonly id: string;
  readonly home: AnimalHome;
  readonly matureDays: number;
  readonly produceInterval: number;
  readonly produceItem: string;
  readonly deluxeItem: string;
  readonly deluxeDivisor: number;
}

export interface BarnAnimal {
  id: string;
  kind: string;
  home: string;
  friendship: number;
  mood: number;
  ageDays: number;
  daysSinceProduce: number;
  pettedToday: boolean;
  productId: string | null;
  productQuality: ItemQuality;
}

export interface HayStock {
  coop: number;
  barn: number;
}

export const BUILDING_CAPACITY = 4;
export const HAY_CAPACITY = 24;

export const ANIMAL_KINDS: readonly AnimalKind[] = [
  {
    id: "chicken",
    home: "coop",
    matureDays: 3,
    produceInterval: 1,
    produceItem: "egg",
    deluxeItem: "large_egg",
    deluxeDivisor: 1200,
  },
  {
    id: "duck",
    home: "coop",
    matureDays: 5,
    produceInterval: 2,
    produceItem: "duck_egg",
    deluxeItem: "duck_feather",
    deluxeDivisor: 4750,
  },
  {
    id: "cow",
    home: "barn",
    matureDays: 5,
    produceInterval: 1,
    produceItem: "milk",
    deluxeItem: "large_milk",
    deluxeDivisor: 1200,
  },
  {
    id: "goat",
    home: "barn",
    matureDays: 5,
    produceInterval: 2,
    produceItem: "goat_milk",
    deluxeItem: "large_goat_milk",
    deluxeDivisor: 1200,
  },
];

const ALL_SEASONS: readonly SeasonId[] = SEASONS;

export function seasonIndex(day: number): number {
  const safe = Math.max(1, Math.trunc(day));
  return Math.floor((safe - 1) / SEASON_LENGTH) % SEASONS.length;
}

export function seasonOf(day: number): SeasonId {
  return SEASONS[seasonIndex(day)] ?? "spring";
}

export function dayOfSeason(day: number): number {
  const safe = Math.max(1, Math.trunc(day));
  return ((safe - 1) % SEASON_LENGTH) + 1;
}

export function weekdayIndex(day: number): number {
  const safe = Math.max(1, Math.trunc(day));
  return (safe - 1) % 7;
}

export function isMerchantDay(day: number): boolean {
  const weekday = weekdayIndex(day);
  return weekday === 1 || weekday === 3 || weekday === 5;
}

export function daysUntilNextMerchant(day: number): number {
  const weekday = weekdayIndex(day);
  if (weekday < 1) {
    return 1;
  }
  if (weekday < 3) {
    return 3 - weekday;
  }
  if (weekday < 5) {
    return 5 - weekday;
  }
  return 8 - weekday;
}

export function parseSeason(value: string): SeasonId | null {
  for (const season of SEASONS) {
    if (season === value) {
      return season;
    }
  }
  return null;
}

export function parseReach(value: string): ToolReach {
  switch (value) {
    case "line3":
    case "line5":
    case "box3":
    case "box6":
      return value;
    case "single":
    default:
      return "single";
  }
}

export function parseSprinklerTier(value: string): SprinklerTier | null {
  switch (value) {
    case "basic":
    case "quality":
    case "iridium":
      return value;
    default:
      return null;
  }
}

export function parseQuality(value: string | null | undefined): ItemQuality {
  if (value === "silver" || value === "gold" || value === "iridium") {
    return value;
  }
  return "normal";
}

export function qualityMultiplier(quality: ItemQuality): number {
  switch (quality) {
    case "silver":
      return 1.25;
    case "gold":
      return 1.5;
    case "iridium":
      return 2;
    case "normal":
      return 1;
  }
}

export function qualityPrice(base: number, quality: ItemQuality): number {
  return Math.trunc(base * qualityMultiplier(quality));
}

export function canPlantCrop(crop: CropRules, day: number, greenhouse: boolean): boolean {
  if (crop.greenhouseOnly) {
    return greenhouse;
  }
  if (greenhouse) {
    return true;
  }
  return crop.seasons.includes(seasonOf(day));
}

export function cropSurvives(crop: CropRules, day: number, greenhouse: boolean): boolean {
  if (greenhouse) {
    return true;
  }
  if (crop.greenhouseOnly) {
    return false;
  }
  return crop.seasons.includes(seasonOf(day));
}

export function stepDir(from: Cell, to: Cell): Cell {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) {
    return { x: 0, y: 1 };
  }
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { x: Math.sign(dx), y: 0 };
  }
  return { x: 0, y: Math.sign(dy) };
}

function perpendicular(dir: Cell): Cell {
  return { x: -dir.y, y: dir.x };
}

function add(origin: Cell, dir: Cell, scale: number, side: Cell, sideScale: number): Cell {
  return {
    x: origin.x + dir.x * scale + side.x * sideScale,
    y: origin.y + dir.y * scale + side.y * sideScale,
  };
}

export function toolFootprint(anchor: Cell, dir: Cell, reach: ToolReach): readonly Cell[] {
  if (reach === "single") {
    return [anchor];
  }
  const side = perpendicular(dir);
  if (reach === "line3" || reach === "line5") {
    const length = reach === "line3" ? 3 : 5;
    const cells: Cell[] = [];
    for (let i = 0; i < length; i += 1) {
      cells.push(add(anchor, dir, i, side, 0));
    }
    return cells;
  }
  const width = reach === "box3" ? 3 : 6;
  const half = Math.floor((width - 1) / 2);
  const cells: Cell[] = [];
  for (let depth = 0; depth < 3; depth += 1) {
    for (let across = -half; across < width - half; across += 1) {
      cells.push(add(anchor, dir, depth, side, across));
    }
  }
  return cells;
}

export function sprinklerOffsets(tier: SprinklerTier): readonly Cell[] {
  if (tier === "basic") {
    return [
      { x: 1, y: 0 },
      { x: -1, y: 0 },
      { x: 0, y: 1 },
      { x: 0, y: -1 },
    ];
  }
  const radius = tier === "quality" ? 1 : 2;
  const cells: Cell[] = [];
  for (let x = -radius; x <= radius; x += 1) {
    for (let y = -radius; y <= radius; y += 1) {
      if (x === 0 && y === 0) {
        continue;
      }
      cells.push({ x, y });
    }
  }
  return cells;
}

export function findAnimalKind(id: string): AnimalKind | null {
  for (const kind of ANIMAL_KINDS) {
    if (kind.id === id) {
      return kind;
    }
  }
  return null;
}

export function seasonsOrAll(values: readonly string[]): readonly SeasonId[] {
  const parsed: SeasonId[] = [];
  for (const value of values) {
    const season = parseSeason(value);
    if (season !== null) {
      parsed.push(season);
    }
  }
  return parsed.length > 0 ? parsed : ALL_SEASONS;
}

function moodModifier(mood: number): number {
  if (mood > 200) {
    return 1.5;
  }
  if (mood <= 100) {
    return mood - 100;
  }
  return 0;
}

function rollQuality(friendship: number, mood: number, rng: () => number): ItemQuality {
  const score = friendship / 1000 - (1 - mood / 225);
  const first = rng();
  if (score > 0.95 && score / 2 > first) {
    return "iridium";
  }
  if (score / 2 > rng()) {
    return "gold";
  }
  if (score > rng()) {
    return "silver";
  }
  return "normal";
}

export function advanceAnimals(
  animals: readonly BarnAnimal[],
  hay: Readonly<Record<string, number>>,
  rng: () => number,
): { readonly animals: BarnAnimal[]; readonly hay: Record<string, number> } {
  const nextHay: Record<string, number> = { ...hay };
  const next: BarnAnimal[] = [];
  for (const animal of animals) {
    const kind = findAnimalKind(animal.kind);
    const copy: BarnAnimal = { ...animal };
    if (kind === null) {
      next.push(copy);
      continue;
    }

    const stock = nextHay[copy.home] ?? 0;
    const fed = stock > 0;
    if (fed) {
      nextHay[copy.home] = stock - 1;
      copy.mood = clamp(copy.mood + 8, 0, 255);
    } else {
      copy.friendship = clamp(copy.friendship - 20, 0, 1000);
      copy.mood = clamp(copy.mood - 100, 0, 255);
    }
    if (!copy.pettedToday) {
      const loss = 10 - Math.floor(copy.friendship / 200);
      copy.friendship = clamp(copy.friendship - loss, 0, 1000);
    }

    copy.ageDays += 1;
    const mature = copy.ageDays >= kind.matureDays;
    if (fed && mature && copy.productId === null) {
      if (copy.daysSinceProduce + 1 < kind.produceInterval) {
        copy.daysSinceProduce += 1;
      } else {
        const produced = copy.mood >= 70 || rng() < copy.mood / 70;
        const able = produced && (copy.mood >= 150 || rng() < copy.mood / 150);
        if (produced && able) {
          const modifier = moodModifier(copy.mood);
          const deluxeScore = (copy.friendship + copy.mood * modifier) / kind.deluxeDivisor;
          const deluxe = copy.friendship >= 200 && rng() < deluxeScore;
          copy.productId = deluxe ? kind.deluxeItem : kind.produceItem;
          copy.productQuality = rollQuality(copy.friendship, copy.mood, rng);
          copy.daysSinceProduce = 0;
        } else if (!produced) {
          copy.daysSinceProduce += 1;
        }
      }
    }

    copy.pettedToday = false;
    next.push(copy);
  }
  return { animals: next, hay: nextHay };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
