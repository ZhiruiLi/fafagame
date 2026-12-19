import type { Balance, GameText } from "./balance.js";
import type { BuildingDef, BuildingKind, PlacedBuilding } from "./buildings.js";
import type {
  CaveLayerDef,
  CaveLayerState,
  CaveMonsterDef,
  CavePaintedDoorDef,
  CaveTradeOfferDef,
  GhostWallRuntimeState,
} from "./cave-rules.js";
import type { DialogueBook, MerchantContextDialogueDef } from "./dialogue-flow.js";
import type {
  BeachDriftState,
  DriftRelicsConfig,
  RelicDiscoveriesConfig,
  SurfaceAnomalyState,
} from "./drift-and-anomalies.js";
import type { BarnAnimal } from "./farm-rules.js";
import type { InteriorGrid, PlacedFurniture } from "./interiors.js";
import { INITIAL_POSE, TENT_CELL, buildIslandTiles } from "./island-map.js";
import { Inventory, type ItemCatalog } from "./items.js";
import type { BeachShell } from "./shells.js";
import type { ShopOfferRule } from "./shop-offers.js";
import {
  RejectReason,
  RodGiftState,
  type Cell,
  type CommandResult,
  type ItemQuality,
  type Pose,
  type SaveStorage,
  type Tile,
} from "./types.js";

export interface ContentBundle {
  readonly balance: Balance;
  readonly text: GameText;
  readonly catalog: ItemCatalog;
  readonly dialogues: DialogueBook;
  readonly buildings: readonly BuildingDef[];
  readonly interiors: readonly InteriorGrid[];
  readonly rocks: readonly Cell[];
  readonly caveEntranceCell: Cell;
  readonly shopOffers: readonly ShopOfferRule[];
  readonly caveLayer1: CaveLayerDef;
  readonly caveLayer2: CaveLayerDef;
  readonly caveMonsters: readonly CaveMonsterDef[];
  readonly cavePaintedDoors: readonly CavePaintedDoorDef[];
  readonly caveTrades: readonly CaveTradeOfferDef[];
  readonly driftRelics: DriftRelicsConfig;
  readonly relicDiscoveries: RelicDiscoveriesConfig;
  readonly merchantContextDialogues: readonly MerchantContextDialogueDef[];
}

export const SHIPPING_BOX_SLOTS = 12;
export const PLAYER_MAX_HP = 100;

export interface ShippingEntry {
  id: string;
  count: number;
  quality: ItemQuality;
}

export interface WorldState {
  readonly tiles: Tile[][];
  readonly inventory: Inventory;
  saveStorage: SaveStorage | null;
  minuteFraction: number;
  day: number;
  timeMinutes: number;
  stamina: number;
  hp: number;
  maxHp: number;
  gold: number;
  selectedSlot: number;
  openingSeen: boolean;
  isFishing: boolean;
  pose: Pose;
  revision: number;
  lastReject: RejectReason;
  wateringCharges: number;
  animals: BarnAnimal[];
  sites: PlacedBuilding[];
  homeSite: PlacedBuilding;
  furniture: PlacedFurniture[];
  siteSeq: number;
  placeId: string;
  shipping: ShippingEntry[];
  shells: BeachShell[];
  animalSeq: number;
  random01: () => number;
  replayOpening: boolean;
  questTill: boolean;
  questPlant: boolean;
  questWater: boolean;
  questDone: boolean;
  rodGift: RodGiftState;
  deliveringRod: boolean;
  restTold: boolean;
  openingStay: boolean;
  faintHintSeen: boolean;
  caveRevealed: boolean;
  caveEntrancePending: boolean;
  collectedFragments: string[];
  caveDay: number;
  caveLayers: Record<string, CaveLayerState>;
  caveLayer2Unlocked: boolean;
  caveLayer2ReturnedOnce: boolean;
  caveReturnedOnce: boolean;
  seenContextualDialogues: string[];
  merchantContextLineDay: number;
  beachDrift: BeachDriftState | null;
  driftMissDays: number;
  surfaceAnomaly: SurfaceAnomalyState | null;
  discoveredPaintedDoors: string[];
  ghostWall: GhostWallRuntimeState;
  caveEvadeCooldown: number;
}

export interface WorldContext {
  readonly state: WorldState;
  readonly content: ContentBundle;
  touch(): void;
  reject(reason: RejectReason): CommandResult;
  done(reason: RejectReason, ok: boolean): CommandResult;
  rawTile(x: number, y: number): Tile | null;
  playerCell(): Cell;
  inReach(cell: Cell): boolean;
  give(itemId: string, count: number, quality?: ItemQuality): boolean;
  canGive(itemId: string, count: number, quality?: ItemQuality): boolean;
  sellPrice(itemId: string): number;
  defOf(kind: BuildingKind): BuildingDef | null;
  interiorOf(kind: BuildingKind): InteriorGrid | null;
  reservedCells(ignoreId: string | null): Cell[];
  merchantPresent(): boolean;
  settleRodAfterDayChange(): void;
  tryDeliverPendingRod(): void;
  resolveJobs(): void;
}

export function createDefaultHome(buildings: readonly BuildingDef[]): PlacedBuilding {
  const def = buildings.find((entry) => entry.id === "tent") ?? null;
  return {
    id: "tent",
    kind: "tent",
    anchor: { ...TENT_CELL },
    stage: "built",
    daysRemaining: 0,
    price: 0,
    buildDays: def?.buildDays ?? 1,
    hay: 0,
    plots: [],
    job: "none",
    jobAnchor: null,
    jobPrice: 0,
  };
}

export function createInitialState(
  content: ContentBundle,
  saveStorage: SaveStorage | null = null,
): WorldState {
  const inventory = new Inventory(content.catalog.baseSlots, content.catalog.hotbarSlots);
  inventory.loadStarting(content.catalog.starting);
  return {
    tiles: buildIslandTiles(content.rocks),
    inventory,
    saveStorage,
    minuteFraction: 0,
    day: 1,
    timeMinutes: 0,
    stamina: content.balance.staminaMax,
    hp: PLAYER_MAX_HP,
    maxHp: PLAYER_MAX_HP,
    gold: 0,
    selectedSlot: 0,
    openingSeen: false,
    isFishing: false,
    pose: { ...INITIAL_POSE },
    revision: 0,
    lastReject: RejectReason.None,
    wateringCharges: 40,
    animals: [],
    sites: [],
    homeSite: createDefaultHome(content.buildings),
    furniture: [],
    siteSeq: 1,
    placeId: "outdoors",
    shipping: [],
    shells: [],
    animalSeq: 1,
    random01: Math.random,
    replayOpening: false,
    questTill: false,
    questPlant: false,
    questWater: false,
    questDone: false,
    rodGift: RodGiftState.Inactive,
    deliveringRod: false,
    restTold: false,
    openingStay: true,
    faintHintSeen: false,
    caveRevealed: false,
    caveEntrancePending: false,
    collectedFragments: [],
    caveDay: 0,
    caveLayers: {},
    caveLayer2Unlocked: false,
    caveLayer2ReturnedOnce: false,
    caveReturnedOnce: false,
    seenContextualDialogues: [],
    merchantContextLineDay: -1,
    beachDrift: null,
    driftMissDays: 0,
    surfaceAnomaly: null,
    discoveredPaintedDoors: [],
    ghostWall: { direction: 0, steps: 0, active: false },
    caveEvadeCooldown: 0,
  };
}
