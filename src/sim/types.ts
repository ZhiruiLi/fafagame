export enum RejectReason {
  None = "None",
  NotEnoughStamina = "NotEnoughStamina",
  BadCell = "BadCell",
  MissingSeed = "MissingSeed",
  NoCrop = "NoCrop",
  NotMature = "NotMature",
  MerchantAbsent = "MerchantAbsent",
  NotEnoughGold = "NotEnoughGold",
  MissingItem = "MissingItem",
  InventoryFull = "InventoryFull",
  AlreadyFishing = "AlreadyFishing",
  DayEnded = "DayEnded",
  SaveFailed = "SaveFailed",
  EmptyCan = "EmptyCan",
  OutOfSeason = "OutOfSeason",
  BuildingFull = "BuildingFull",
  NotUnlocked = "NotUnlocked",
  IllegalSite = "IllegalSite",
  UnderConstruction = "UnderConstruction",
  ShippingFull = "ShippingFull",
  NotSellable = "NotSellable",
}

export enum Terrain {
  Water = "Water",
  Sand = "Sand",
  Clearing = "Clearing",
  Tree = "Tree",
  Bush = "Bush",
  Soil = "Soil",
  Tent = "Tent",
  Fishing = "Fishing",
  Greenhouse = "Greenhouse",
  Pond = "Pond",
  Coop = "Coop",
  Barn = "Barn",
  Shipping = "Shipping",
  Rock = "Rock",
}

export type ItemQuality = "normal" | "silver" | "gold" | "iridium";

export type AreaKind = "outdoor" | "indoor" | "cave";

export function areaKindOf(location: string): AreaKind {
  return location === "outdoors" ? "outdoor" : "indoor";
}

export enum RodGiftState {
  Inactive = "Inactive",
  Ready = "Ready",
  WaitMerchant = "WaitMerchant",
  WaitSlot = "WaitSlot",
  Delivered = "Delivered",
}

export interface Cell {
  readonly x: number;
  readonly y: number;
}

export interface Pose {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export interface Tile {
  terrain: Terrain;
  tilled: boolean;
  watered: boolean;
  hasCrop: boolean;
  growth: number;
  cropId: string;
  fruit: boolean;
  fruitReadyDay: number;
  regrowLeft: number;
  sprinkler: string | null;
}

export interface SaveSlotDto {
  readonly id: string;
  readonly count: number;
  readonly quality?: ItemQuality;
}

export interface SaveTileDto {
  readonly x: number;
  readonly y: number;
  readonly tilled: boolean;
  readonly watered: boolean;
  readonly hasCrop: boolean;
  readonly growth: number;
  readonly cropId: string | null;
  readonly fruit: boolean;
  readonly fruitReadyDay: number;
  readonly regrowLeft?: number;
  readonly sprinkler?: string | null;
}

export interface SaveAnimalDto {
  readonly id: string;
  readonly kind: string;
  readonly home: string;
  readonly friendship: number;
  readonly mood: number;
  readonly ageDays: number;
  readonly daysSinceProduce: number;
  readonly pettedToday: boolean;
  readonly productId: string | null;
  readonly productQuality: ItemQuality;
}

export interface SaveGoodsDto {
  readonly id: string;
  readonly count: number;
  readonly quality: ItemQuality;
}

export interface ShippingTransferResult {
  readonly ok: boolean;
  readonly reason: RejectReason;
  readonly moved: number;
  readonly partial: boolean;
}

export interface SaveDto {
  readonly version: number;
  day: number;
  timeMinutes: number;
  stamina: number;
  gold: number;
  introSeen: boolean;
  openingSeen: boolean;
  questTill: boolean;
  questPlant: boolean;
  questWater: boolean;
  questDone: boolean;
  rodGift: string;
  restTold: boolean;
  openingStay: boolean;
  faintHintSeen: boolean;
  indoors: boolean;
  location?: string;
  selectedSlot: number;
  equippedPack: string | null;
  poseX: number;
  poseZ: number;
  poseYaw: number;
  inventory: ReadonlyMap<string, number>;
  slots: readonly (SaveSlotDto | null)[];
  cells: readonly SaveTileDto[];
  wateringCharges?: number;
  hayCoop?: number;
  hayBarn?: number;
  animals?: readonly SaveAnimalDto[];
  shipping?: readonly SaveGoodsDto[];
  buildings?: readonly SaveBuildingDto[];
  home?: SaveBuildingDto;
  furniture?: readonly SaveFurnitureDto[];
  rocks?: readonly Cell[];
  shells?: readonly SaveShellDto[];
}

export interface SaveShellDto {
  readonly x: number;
  readonly y: number;
  readonly itemId: string;
}

export interface SaveFurnitureDto {
  readonly buildingId: string;
  readonly plane: string;
  readonly x: number;
  readonly y: number;
  readonly itemId: string;
}

export interface SavePlotDto {
  readonly x: number;
  readonly y: number;
  readonly tilled: boolean;
  readonly watered: boolean;
  readonly hasCrop: boolean;
  readonly growth: number;
  readonly cropId: string | null;
  readonly regrowLeft?: number;
  readonly sprinkler?: string | null;
}

export interface SaveBuildingDto {
  readonly id: string;
  readonly kind: string;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly stage: string;
  readonly daysRemaining: number;
  readonly price: number;
  readonly buildDays: number;
  readonly hay: number;
  readonly plots: readonly SavePlotDto[];
  readonly job: string;
  readonly jobAnchorX: number | null;
  readonly jobAnchorY: number | null;
  readonly jobPrice: number;
}

export interface SaveStorage {
  read(): string | null;
  write(data: string): boolean;
  remove?(): boolean;
}

export class CommandResult {
  public readonly ok: boolean;
  public readonly reason: RejectReason;
  public readonly lines: readonly string[];
  public openShop = false;
  public talkId: string | null = null;
  public fainted = false;
  public firstFaint = false;

  private constructor(ok: boolean, reason: RejectReason, lines: readonly string[]) {
    this.ok = ok;
    this.reason = reason;
    this.lines = lines;
  }

  public static success(lines: readonly string[] = []): CommandResult {
    return new CommandResult(true, RejectReason.None, lines);
  }

  public static fail(reason: RejectReason): CommandResult {
    return new CommandResult(false, reason, []);
  }

  public withTalk(id: string, openShop: boolean): this {
    this.talkId = id;
    this.openShop = openShop;
    return this;
  }

  public withFaint(first: boolean): this {
    this.fainted = true;
    this.firstFaint = first;
    return this;
  }
}

export function sameCell(a: Cell, b: Cell): boolean {
  return a.x === b.x && a.y === b.y;
}
