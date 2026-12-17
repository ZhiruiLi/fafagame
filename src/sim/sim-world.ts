import {
  parseBalance,
  parseGameText,
  type Balance,
  type CostTable,
  type GameText,
} from "./balance.js";
import {
  advanceOvernight,
  canPlace,
  cellKey,
  doorCell,
  doorFrontCell,
  emptyPlots,
  footprintCells,
  homeSiteLegal,
  isUnlocked,
  parseBuildings,
  pathsStayOpen,
  plotAt,
  shippingCellFor,
  type BuildingDef,
  type BuildingJob,
  type BuildingKind,
  type InteriorPlot,
  type PlacedBuilding,
} from "./buildings.js";
import { assertRockConstraints, parseRockLayout } from "./rocks.js";
import {
  eligibleSandCells,
  isEligibleSand,
  refreshBeachShells,
  type BeachShell,
} from "./shells.js";
import { parseShopOffers, type ShopOfferRule } from "./shop-offers.js";
import {
  floorExists,
  parseInteriors,
  retargetFurniture,
  wallSide,
  type FurniturePlane,
  type InteriorGrid,
  type PlacedFurniture,
} from "./interiors.js";
import {
  DialogueBook,
  HINT_PLANT_DIALOGUE_ID,
  HINT_TILL_DIALOGUE_ID,
  HINT_WATER_DIALOGUE_ID,
  OPENING_DIALOGUE_ID,
  REST_DIALOGUE_ID,
  ROD_DIALOGUE_ID,
  SHOP_DIALOGUE_ID,
  parseRodGiftState,
  writeRodGiftState,
  type AutoDialogue,
  type DialogueScript,
  type ShopOffer,
} from "./dialogue-flow.js";
import {
  BUILDING_CAPACITY,
  HAY_CAPACITY,
  advanceAnimals,
  canPlantCrop,
  cropSurvives,
  dayOfSeason,
  daysUntilNextMerchant,
  findAnimalKind,
  isMerchantDay,
  parseQuality,
  parseSprinklerTier,
  qualityPrice,
  seasonOf,
  seasonsOrAll,
  sprinklerOffsets,
  stepDir,
  toolFootprint,
  type BarnAnimal,
  type CropRules,
} from "./farm-rules.js";
import {
  Inventory,
  ItemCatalog,
  findBehavior,
  stackQuality,
  type CropDef,
  type ItemDef,
  type ItemStack,
} from "./items.js";
import {
  isRecord,
  readArray,
  readBoolean,
  readInt,
  readIntMap,
  readNumber,
  readOptionalString,
  readString,
  requireInt,
} from "./json-guard.js";
import {
  CommandResult,
  RejectReason,
  RodGiftState,
  Terrain,
  sameCell,
  type Cell,
  type Pose,
  type ItemQuality,
  type SaveBuildingDto,
  type SaveDto,
  type SaveFurnitureDto,
  type SavePlotDto,
  type SaveShellDto,
  type SaveSlotDto,
  type SaveStorage,
  type SaveTileDto,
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
  readonly shopOffers: readonly ShopOfferRule[];
}

export function createContentBundle(raw: {
  readonly balance: unknown;
  readonly strings: unknown;
  readonly items: unknown;
  readonly dialogues: unknown;
  readonly buildings: unknown;
  readonly interiors: unknown;
  readonly rocks: unknown;
  readonly shopOffers: unknown;
}): ContentBundle {
  const buildings = parseBuildings(raw.buildings);
  const rocks = parseRockLayout(raw.rocks);
  assertRockConstraints(rocks, buildings);
  return {
    balance: parseBalance(raw.balance),
    text: parseGameText(raw.strings),
    catalog: ItemCatalog.parse(raw.items),
    dialogues: DialogueBook.parse(raw.dialogues),
    buildings,
    interiors: parseInteriors(raw.interiors),
    rocks,
    shopOffers: parseShopOffers(raw.shopOffers),
  };
}

enum FarmStep {
  Till,
  Plant,
  Water,
}

export class SimWorld {
  public static readonly width = 28;
  public static readonly height = 23;
  public static readonly fishingCell: Cell = { x: 10, y: 2 };
  public static readonly boatCell: Cell = { x: 12, y: 3 };
  public static readonly tentCell: Cell = { x: 4, y: 6 };
  public static readonly bushes: readonly Cell[] = [
    { x: 9, y: 13 },
    { x: 14, y: 7 },
    { x: 10, y: 13 },
  ];

  public static readonly shippingCell: Cell = { x: 5, y: 6 };
  public static readonly tentDoorFront: Cell = { x: 4, y: 7 };

  public static readonly openingDialogueId = OPENING_DIALOGUE_ID;
  public static readonly rodDialogueId = ROD_DIALOGUE_ID;
  public static readonly hintTillDialogueId = HINT_TILL_DIALOGUE_ID;
  public static readonly hintPlantDialogueId = HINT_PLANT_DIALOGUE_ID;
  public static readonly hintWaterDialogueId = HINT_WATER_DIALOGUE_ID;
  public static readonly restDialogueId = REST_DIALOGUE_ID;
  public static readonly shopDialogueId = SHOP_DIALOGUE_ID;

  private readonly balance: Balance;
  private readonly textData: GameText;
  private readonly catalogData: ItemCatalog;
  private readonly inventory: Inventory;
  private readonly tiles: Tile[][];
  private readonly dialogues: DialogueBook;
  private saveStorage: SaveStorage | null = null;

  private minuteFraction = 0;
  private dayValue = 1;
  private timeMinutesValue = 0;
  private staminaValue = 0;
  private goldValue = 0;
  private selectedSlotValue = 0;
  private openingSeenValue = false;
  private isFishingValue = false;
  private poseValue: Pose = { x: 10.5, z: 5.5, yaw: 0 };
  private revisionValue = 0;
  private lastRejectValue: RejectReason = RejectReason.None;
  private wateringCharges = 40;
  private animals: BarnAnimal[] = [];
  private readonly buildingDefs: readonly BuildingDef[];
  private readonly interiorGrids: readonly InteriorGrid[];
  private sites: PlacedBuilding[] = [];
  private homeSite: PlacedBuilding = {
    id: "tent",
    kind: "tent",
    anchor: { x: 4, y: 6 },
    stage: "built",
    daysRemaining: 0,
    price: 0,
    buildDays: 1,
    hay: 0,
    plots: [],
    job: "none",
    jobAnchor: null,
    jobPrice: 0,
  };
  private furniture: PlacedFurniture[] = [];
  private siteSeq = 1;
  private placeId = "outdoors";
  private shipping: { id: string; count: number; quality: ItemQuality }[] = [];
  private shellsValue: BeachShell[] = [];
  private readonly rockLayout: readonly Cell[];
  private readonly shopOfferRules: readonly ShopOfferRule[];
  private animalSeq = 1;
  private random01: () => number = Math.random;

  private replayOpeningValue = false;
  private questTillValue = false;
  private questPlantValue = false;
  private questWaterValue = false;
  private questDoneValue = false;
  private rodValue: RodGiftState = RodGiftState.Inactive;
  private deliveringRod = false;
  private restToldValue = false;
  private openingStayValue = true;
  private faintHintSeenValue = false;

  public readonly debug: SimDebug;

  private constructor(content: ContentBundle) {
    this.balance = content.balance;
    this.textData = content.text;
    this.catalogData = content.catalog;
    this.dialogues = content.dialogues;
    this.buildingDefs = content.buildings;
    this.interiorGrids = content.interiors;
    this.rockLayout = content.rocks;
    this.shopOfferRules = content.shopOffers;
    this.inventory = new Inventory(content.catalog.baseSlots, content.catalog.hotbarSlots);
    this.staminaValue = content.balance.staminaMax;
    this.tiles = [];
    for (let x = 0; x < SimWorld.width; x += 1) {
      const col: Tile[] = [];
      for (let y = 0; y < SimWorld.height; y += 1) {
        col.push({
          terrain: Terrain.Tree,
          tilled: false,
          watered: false,
          hasCrop: false,
          growth: 0,
          cropId: "",
          fruit: false,
          fruitReadyDay: 1,
          regrowLeft: 0,
          sprinkler: null,
        });
      }
      this.tiles.push(col);
    }
    this.debug = new SimDebug(this);
  }

  public static createNew(
    content: ContentBundle,
    saveStorage: SaveStorage | null = null,
  ): SimWorld {
    const world = new SimWorld(content);
    world.saveStorage = saveStorage;
    world.buildMap();
    world.homeSite = world.defaultHome();
    world.poseValue = { x: 10.5, z: 5.5, yaw: 0 };
    world.inventory.loadStarting(world.catalogData.starting);
    return world;
  }

  public static tryLoad(
    storage: SaveStorage,
    content: ContentBundle,
  ): { readonly world: SimWorld; readonly loadFailed: boolean } {
    try {
      const text = storage.read();
      if (text === null) {
        return { world: SimWorld.createNew(content, storage), loadFailed: true };
      }
      const raw: unknown = JSON.parse(text);
      const dto = parseSaveDto(raw);
      if (
        dto.version !== 1 &&
        dto.version !== 2 &&
        dto.version !== 3 &&
        dto.version !== 4 &&
        dto.version !== 5 &&
        dto.version !== 6 &&
        dto.version !== 7 &&
        dto.version !== 8
      ) {
        throw new Error("Unsupported save version.");
      }

      const world = SimWorld.createNew(content, storage);
      world.dayValue = dto.day;
      world.timeMinutesValue = dto.timeMinutes;
      world.staminaValue = dto.stamina;
      world.goldValue = dto.gold;
      world.readQuest(dto);
      world.selectedSlotValue = clampInt(dto.selectedSlot, 0, Math.max(0, world.hotbarSlots - 1));
      world.poseValue = { x: dto.poseX, z: dto.poseZ, yaw: dto.poseYaw };
      world.restoreInventory(dto);
      world.tryDeliverPendingRod();
      for (const tile of dto.cells) {
        if (world.legacyGreenhouse(dto, tile.x, tile.y)) {
          continue;
        }
        const cell = world.rawTile(tile.x, tile.y);
        if (cell === null) {
          throw new Error("Save tile out of bounds.");
        }
        cell.tilled = tile.tilled;
        cell.watered = tile.watered;
        cell.hasCrop = tile.hasCrop;
        cell.growth = tile.growth;
        cell.cropId =
          (tile.cropId === null || tile.cropId.length === 0) && tile.hasCrop
            ? "taro"
            : (tile.cropId ?? "");
        cell.fruit = tile.fruit;
        cell.fruitReadyDay = tile.fruitReadyDay;
        cell.regrowLeft = tile.regrowLeft ?? 0;
        cell.sprinkler = tile.sprinkler ?? null;
      }
      if (dto.wateringCharges !== undefined) {
        world.wateringCharges = dto.wateringCharges;
      }
      world.restoreSites(dto);
      world.restoreHome(dto);
      world.shipping = (dto.shipping ?? []).map((stack) => ({ ...stack }));
      world.restoreRocksAndShells(dto);
      return { world, loadFailed: false };
    } catch {
      return { world: SimWorld.createNew(content, storage), loadFailed: true };
    }
  }

  public bindSaveStorage(storage: SaveStorage | null): void {
    this.saveStorage = storage;
  }

  public get day(): number {
    return this.dayValue;
  }

  public get timeMinutes(): number {
    return this.timeMinutesValue;
  }

  public get stamina(): number {
    return this.staminaValue;
  }

  public get gold(): number {
    return this.goldValue;
  }

  public get selectedSlot(): number {
    return this.selectedSlotValue;
  }

  public get openingSeen(): boolean {
    return this.openingSeenValue;
  }

  public get introSeen(): boolean {
    return this.openingSeenValue;
  }

  public get isFishing(): boolean {
    return this.isFishingValue;
  }

  public get pose(): Pose {
    return this.poseValue;
  }

  public get revision(): number {
    return this.revisionValue;
  }

  public get lastReject(): RejectReason {
    return this.lastRejectValue;
  }

  public get hour(): number {
    return 6 + Math.trunc(this.timeMinutesValue / 60);
  }

  public get minute(): number {
    return this.timeMinutesValue % 60;
  }

  public get merchantPresent(): boolean {
    return this.openingStayValue || isMerchantDay(this.dayValue);
  }

  public get catalog(): ItemCatalog {
    return this.catalogData;
  }

  public get bag(): Inventory {
    return this.inventory;
  }

  public get hotbarSlots(): number {
    return this.inventory.hotbarSlots;
  }

  public get heldStack(): ItemStack | null {
    return this.inventory.slot(this.selectedSlotValue);
  }

  public get heldDef(): ItemDef | null {
    const stack = this.heldStack;
    return stack === null ? null : this.catalogData.find(stack.id);
  }

  public get equippedPackId(): string | null {
    return this.inventory.equippedPack;
  }

  public get equippedPackDef(): ItemDef | null {
    const id = this.inventory.equippedPack;
    return id === null || id.length === 0 ? null : this.catalogData.find(id);
  }

  public get questTill(): boolean {
    return this.questTillValue;
  }

  public get questPlant(): boolean {
    return this.questPlantValue;
  }

  public get questWater(): boolean {
    return this.questWaterValue;
  }

  public get questDone(): boolean {
    return this.questDoneValue;
  }

  public get rodGift(): RodGiftState {
    return this.rodValue;
  }

  public get restTold(): boolean {
    return this.restToldValue;
  }

  public get openingStay(): boolean {
    return this.openingStayValue;
  }

  public get faintHintSeen(): boolean {
    return this.faintHintSeenValue;
  }

  public get indoors(): boolean {
    return this.placeId !== "outdoors";
  }

  public get location(): string {
    return this.placeId;
  }

  public get buildings(): readonly PlacedBuilding[] {
    return this.sites.map((site) => this.copySite(site));
  }

  public get home(): PlacedBuilding {
    return this.copySite(this.homeSite);
  }

  public shippingCell(): Cell {
    const def = this.defOf(this.homeSite.kind);
    return def === null ? { ...SimWorld.shippingCell } : shippingCellFor(def, this.homeSite.anchor);
  }

  public isShippingCell(cell: Cell): boolean {
    return sameCell(cell, this.shippingCell());
  }

  public interiorOf(kind: BuildingKind): InteriorGrid | null {
    return this.interiorGrids.find((grid) => grid.id === kind) ?? null;
  }

  public furnitureIn(buildingId: string): readonly PlacedFurniture[] {
    return this.furniture
      .filter((piece) => piece.buildingId === buildingId)
      .map((piece) => ({ ...piece }));
  }

  public heldFurniture(): { readonly plane: FurniturePlane; readonly itemId: string } | null {
    const held = this.heldDef;
    const furniture = held === null ? null : findBehavior(held, "furniture");
    if (held === null || furniture === null) {
      return null;
    }
    return { plane: furniture.plane, itemId: held.id };
  }

  public get dateVisible(): boolean {
    return this.rodValue === RodGiftState.Delivered;
  }

  public get weekday(): number {
    return (this.dayValue - 1) % 7;
  }

  public get weekdayLabel(): string {
    return this.textData.weekdays.length === 7 ? (this.textData.weekdays[this.weekday] ?? "") : "";
  }

  public get seasonId(): string {
    return seasonOf(this.dayValue);
  }

  public get seasonLabel(): string {
    const labels = this.textData.seasons;
    const index = ["spring", "summer", "fall", "winter"].indexOf(this.seasonId);
    return labels[index] ?? this.seasonId;
  }

  public get dayOfSeason(): number {
    return dayOfSeason(this.dayValue);
  }

  public get wateringLeft(): number {
    return this.wateringCharges;
  }

  public get wateringCapacity(): number {
    const held = this.heldDef;
    const tool = held === null ? null : findBehavior(held, "tool");
    if (tool === null) {
      return 40;
    }
    if (tool.action !== "water" || tool.capacity <= 0) {
      return 40;
    }
    return tool.capacity;
  }

  public get axeOffered(): boolean {
    return this.merchantPresent && this.dayValue >= 8 && this.goldValue >= 100;
  }

  public get hammerOffered(): boolean {
    return this.offerAllows("hammer");
  }

  public canBuyMore(itemId: string): boolean {
    return itemId !== "hammer" || this.count("hammer") < 1;
  }

  public rockCells(): readonly Cell[] {
    return this.rockLayout.filter((cell) => this.terrainAt(cell) === Terrain.Rock);
  }

  public smashedRockCells(): readonly Cell[] {
    return this.rockLayout.filter((cell) => this.terrainAt(cell) === Terrain.Soil);
  }

  public get beachShells(): readonly BeachShell[] {
    return this.shellsValue.map((shell) => ({ ...shell }));
  }

  public shellAt(cell: Cell): string | null {
    const found = this.shellsValue.find((shell) => shell.x === cell.x && shell.y === cell.y);
    return found === undefined ? null : found.itemId;
  }

  public eligibleSandCount(): number {
    return eligibleSandCells(this.shellsValue, this.balance.shells.spacing).length;
  }

  public get staminaMax(): number {
    return this.balance.staminaMax;
  }

  public get taroGrowthDays(): number {
    return this.catalogData.requireCrop("taro").growthDays;
  }

  public get costs(): CostTable {
    return this.balance.staminaCost;
  }

  public get nextMerchantDay(): number {
    return this.dayValue + daysUntilNextMerchant(this.dayValue);
  }

  public get text(): GameText {
    return this.textData;
  }

  public syncPose(pose: Pose): void {
    this.poseValue = pose;
  }

  public describe(reason: RejectReason): string {
    if (reason === RejectReason.None) {
      return "";
    }
    return this.textData.reasons.get(reasonKey(reason)) ?? reason;
  }

  public count(item: string): number {
    return this.inventory.count(item);
  }

  public growthAt(cell: Cell): number {
    return this.tileAt(cell).growth;
  }

  public isTilled(cell: Cell): boolean {
    return this.tileAt(cell).tilled;
  }

  public isWatered(cell: Cell): boolean {
    return this.tileAt(cell).watered;
  }

  public fruitReady(cell: Cell): boolean {
    return this.tileAt(cell).fruit;
  }

  public hasCrop(cell: Cell): boolean {
    return this.tileAt(cell).hasCrop;
  }

  public terrainAt(cell: Cell): Terrain {
    const tile = this.rawTile(cell.x, cell.y);
    return tile !== null ? tile.terrain : Terrain.Tree;
  }

  public isWalkable(cell: Cell): boolean {
    const tile = this.rawTile(cell.x, cell.y);
    if (tile === null) {
      return false;
    }
    if (this.merchantPresent && sameCell(cell, SimWorld.boatCell)) {
      return false;
    }
    if (this.isShippingCell(cell) || this.siteBlocks(cell)) {
      return false;
    }
    return (
      tile.terrain === Terrain.Sand ||
      tile.terrain === Terrain.Clearing ||
      tile.terrain === Terrain.Soil ||
      tile.terrain === Terrain.Greenhouse ||
      tile.terrain === Terrain.Tent
    );
  }

  public sellPrice(item: string): number {
    const def = this.catalogData.find(item);
    const sell = def !== null ? findBehavior(def, "sellable") : null;
    return sell !== null ? sell.price : 0;
  }

  public buyPrice(item: string): number {
    const def = this.catalogData.find(item);
    const buy = def !== null ? findBehavior(def, "buyable") : null;
    return buy !== null ? buy.price : 0;
  }

  public takeAutoDialogue(): AutoDialogue | null {
    if (this.replayOpeningValue || !this.openingSeenValue) {
      return this.script(OPENING_DIALOGUE_ID);
    }
    return null;
  }

  public completeAutoDialogue(id: string): boolean {
    const pending = this.takeAutoDialogue();
    if (pending?.id !== id) {
      return false;
    }
    if (id === OPENING_DIALOGUE_ID) {
      if (this.replayOpeningValue) {
        this.replayOpeningValue = false;
        this.touch();
        return true;
      }
      for (const action of this.dialogues.find(OPENING_DIALOGUE_ID).onComplete) {
        if (action.type === "give" && action.count > 0) {
          this.give(action.id, action.count);
        }
      }
      this.openingSeenValue = true;
      this.touch();
      return true;
    }
    return false;
  }

  public completeMerchantTalk(id: string): boolean {
    const pending = this.selectMerchantTalk();
    if (pending.id !== id) {
      return false;
    }
    if (id === ROD_DIALOGUE_ID) {
      if (this.count("fishing_rod") === 0 && !this.give("fishing_rod", 1)) {
        return false;
      }
      this.rodValue = RodGiftState.Delivered;
      this.touch();
      return true;
    }
    if (id === REST_DIALOGUE_ID) {
      this.restToldValue = true;
      this.touch();
      return true;
    }
    this.touch();
    return true;
  }

  public shopListings(): readonly ShopOffer[] {
    const offers: ShopOffer[] = [];
    for (const def of this.catalogData.items) {
      const buy = findBehavior(def, "buyable");
      if (buy === null) {
        continue;
      }
      if (!this.offerAllows(def.id)) {
        continue;
      }
      const tool = findBehavior(def, "tool");
      if (tool !== null && tool.replaces.length > 0 && this.count(tool.replaces) < 1) {
        continue;
      }
      if (!this.shopKeeps(def)) {
        continue;
      }
      offers.push({ itemId: def.id, price: buy.price });
    }
    return offers;
  }

  public selectSlot(index: number): CommandResult {
    if (index < 0 || index >= this.inventory.hotbarSlots) {
      return this.reject(RejectReason.BadCell);
    }
    this.selectedSlotValue = index;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public activateBagSlot(index: number): CommandResult {
    if (index < 0 || index >= this.inventory.capacity) {
      return this.reject(RejectReason.BadCell);
    }
    if (index < this.inventory.hotbarSlots) {
      return this.selectSlot(index);
    }
    this.inventory.swap(this.selectedSlotValue, index);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public moveSlot(from: number, to: number): CommandResult {
    if (from < 0 || to < 0 || from >= this.inventory.capacity || to >= this.inventory.capacity) {
      return this.reject(RejectReason.BadCell);
    }
    if (this.inventory.moveOrMerge(from, to, (id) => this.catalogData.require(id).maxStack)) {
      this.touch();
    }
    return this.done(RejectReason.None, true);
  }

  public moveOneFromSlot(from: number, to: number): CommandResult {
    if (from < 0 || to < 0 || from >= this.inventory.capacity || to >= this.inventory.capacity) {
      return this.reject(RejectReason.BadCell);
    }
    if (this.inventory.moveOne(from, to, (id) => this.catalogData.require(id).maxStack)) {
      this.touch();
    }
    return this.done(RejectReason.None, true);
  }

  public quickMoveSlot(slot: number): CommandResult {
    if (slot < 0 || slot >= this.inventory.capacity) {
      return this.reject(RejectReason.BadCell);
    }
    if (this.inventory.quickMove(slot, (id) => this.catalogData.require(id).maxStack)) {
      this.touch();
    }
    return this.done(RejectReason.None, true);
  }

  public sortBag(): CommandResult {
    this.inventory.sort(
      (id) => this.itemSortOrder(id),
      (id) => this.catalogData.require(id).maxStack,
    );
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public till(cell: Cell): CommandResult {
    if (!this.holdingTool("till")) {
      return this.reject(RejectReason.BadCell);
    }
    const tool = this.heldDef !== null ? findBehavior(this.heldDef, "tool") : null;
    const reach = tool?.reach ?? "single";
    const tiles =
      reach === "single" ? [cell] : toolFootprint(cell, stepDir(this.playerCell, cell), reach);
    return this.work(
      cell,
      Terrain.Soil,
      this.balance.staminaCost.till,
      this.balance.minuteCost.till,
      () => {
        let tilled = 0;
        for (const spot of tiles) {
          const tile = this.rawTile(spot.x, spot.y);
          if (tile === null || !this.isFarmSoil(tile) || tile.tilled || tile.sprinkler !== null) {
            continue;
          }
          tile.tilled = true;
          tilled += 1;
        }
        if (tilled === 0) {
          return false;
        }
        this.noteFarm(FarmStep.Till);
        return true;
      },
    );
  }

  public plant(cell: Cell): CommandResult {
    const crop = this.selectedSeedCrop();
    if (crop === null) {
      return this.reject(RejectReason.MissingSeed);
    }
    return this.work(
      cell,
      Terrain.Soil,
      this.balance.staminaCost.plant,
      this.balance.minuteCost.plant,
      (tile) => {
        if (!tile.tilled || tile.hasCrop || tile.sprinkler !== null) {
          return false;
        }
        const rules = this.catalogData.findCrop(crop);
        if (
          rules === null ||
          !canPlantCrop(this.cropRules(rules), this.dayValue, this.isGreenhouse(tile))
        ) {
          this.lastRejectValue = RejectReason.OutOfSeason;
          return false;
        }
        if (!this.inventory.tryRemoveFromSlot(this.selectedSlotValue, 1)) {
          this.lastRejectValue = RejectReason.MissingSeed;
          return false;
        }
        tile.hasCrop = true;
        tile.cropId = crop;
        tile.growth = 0;
        tile.regrowLeft = 0;
        this.noteFarm(FarmStep.Plant);
        return true;
      },
    );
  }

  public water(cell: Cell): CommandResult {
    if (!this.holdingTool("water")) {
      return this.reject(RejectReason.BadCell);
    }
    if (this.wateringCharges <= 0) {
      return this.reject(RejectReason.EmptyCan);
    }
    const tool = this.heldDef !== null ? findBehavior(this.heldDef, "tool") : null;
    const reach = tool?.reach ?? "single";
    const tiles =
      reach === "single" ? [cell] : toolFootprint(cell, stepDir(this.playerCell, cell), reach);
    return this.work(
      cell,
      Terrain.Soil,
      this.balance.staminaCost.water,
      this.balance.minuteCost.water,
      () => {
        let watered = 0;
        for (const spot of tiles) {
          if (this.wateringCharges <= 0) {
            break;
          }
          const tile = this.rawTile(spot.x, spot.y);
          if (tile === null || !this.isFarmSoil(tile) || !tile.tilled || tile.watered) {
            continue;
          }
          tile.watered = true;
          this.wateringCharges -= 1;
          watered += 1;
        }
        if (watered === 0) {
          return false;
        }
        this.noteFarm(FarmStep.Water);
        return true;
      },
    );
  }

  public harvest(cell: Cell): CommandResult {
    return this.work(
      cell,
      Terrain.Soil,
      this.balance.staminaCost.harvest,
      this.balance.minuteCost.harvest,
      (tile) => {
        if (!tile.hasCrop) {
          this.lastRejectValue = RejectReason.NoCrop;
          return false;
        }
        const crop = this.catalogData.findCrop(tile.cropId.length === 0 ? "taro" : tile.cropId);
        if (crop === null) {
          this.lastRejectValue = RejectReason.NoCrop;
          return false;
        }
        if (tile.growth < crop.growthDays || tile.regrowLeft > 0) {
          this.lastRejectValue = RejectReason.NotMature;
          return false;
        }
        const amount = this.harvestAmount(crop);
        if (!this.canGive(crop.produce, amount)) {
          this.lastRejectValue = RejectReason.InventoryFull;
          return false;
        }
        if (crop.regrowDays > 0) {
          tile.regrowLeft = crop.regrowDays;
          tile.watered = false;
        } else {
          tile.hasCrop = false;
          tile.growth = 0;
          tile.cropId = "";
          tile.regrowLeft = 0;
          tile.watered = false;
        }
        this.give(crop.produce, amount);
        return true;
      },
    );
  }

  public forage(cell: Cell): CommandResult {
    return this.work(
      cell,
      Terrain.Bush,
      this.balance.staminaCost.forage,
      this.balance.minuteCost.forage,
      (tile) => {
        if (!tile.fruit) {
          return false;
        }
        if (!this.canGive(this.catalogData.bushProduce, 1)) {
          this.lastRejectValue = RejectReason.InventoryFull;
          return false;
        }
        tile.fruit = false;
        tile.fruitReadyDay = this.dayValue + this.balance.fruitRegrowDays;
        this.give(this.catalogData.bushProduce, 1);
        return true;
      },
    );
  }

  public smashRock(cell: Cell): CommandResult {
    if (!this.holdingTool("smash")) {
      return this.reject(RejectReason.BadCell);
    }
    return this.work(
      cell,
      Terrain.Rock,
      this.balance.staminaCost.smash,
      this.balance.minuteCost.smash,
      (tile) => {
        tile.terrain = Terrain.Soil;
        tile.tilled = false;
        tile.watered = false;
        tile.hasCrop = false;
        tile.growth = 0;
        tile.cropId = "";
        tile.fruit = false;
        tile.regrowLeft = 0;
        tile.sprinkler = null;
        return true;
      },
    );
  }

  public pickShell(cell: Cell): CommandResult {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (this.timeMinutesValue >= this.balance.dayMinutes) {
      this.commitMorning();
      return this.reject(RejectReason.DayEnded);
    }
    if (!this.inReach(cell)) {
      return this.reject(RejectReason.BadCell);
    }
    const index = this.shellsValue.findIndex((shell) => shell.x === cell.x && shell.y === cell.y);
    const shell = index < 0 ? undefined : this.shellsValue[index];
    if (shell === undefined) {
      return this.reject(RejectReason.BadCell);
    }
    if (this.staminaValue < this.balance.staminaCost.pickShell) {
      return this.reject(RejectReason.NotEnoughStamina);
    }
    if (!this.canGive(shell.itemId, 1)) {
      return this.reject(RejectReason.InventoryFull);
    }
    this.shellsValue.splice(index, 1);
    this.give(shell.itemId, 1);
    this.staminaValue -= this.balance.staminaCost.pickShell;
    this.timeMinutesValue += this.balance.minuteCost.pickShell;
    this.touch();
    if (this.staminaValue === 0) {
      return this.finishFaint();
    }
    if (this.timeMinutesValue >= this.balance.dayMinutes) {
      return this.commitMorning()
        ? this.done(RejectReason.DayEnded, true)
        : this.reject(RejectReason.SaveFailed);
    }
    return this.done(RejectReason.None, true);
  }

  public refillCan(cell: Cell): CommandResult {
    if (!this.holdingTool("water")) {
      return this.reject(RejectReason.BadCell);
    }
    if (this.terrainAt(cell) !== Terrain.Pond || !this.inReach(cell)) {
      return this.reject(RejectReason.BadCell);
    }
    this.wateringCharges = this.wateringCapacity;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public placeSprinkler(cell: Cell): CommandResult {
    const held = this.heldDef;
    const place = held === null ? null : findBehavior(held, "placeable");
    if (held === null || place === null) {
      return this.reject(RejectReason.BadCell);
    }
    if (place.kind !== "sprinkler") {
      return this.reject(RejectReason.BadCell);
    }
    const itemId = held.id;
    return this.work(cell, Terrain.Soil, 0, 0, (tile) => {
      if (!tile.tilled || tile.hasCrop || tile.sprinkler !== null) {
        return false;
      }
      if (!this.inventory.tryRemoveFromSlot(this.selectedSlotValue, 1)) {
        return false;
      }
      tile.sprinkler = itemId;
      return true;
    });
  }

  public canSite(kind: BuildingKind, anchor: Cell, ignoreId: string | null = null): boolean {
    const def = this.defOf(kind);
    return def !== null && this.siteFits(def, anchor, ignoreId);
  }

  public buildingOffers(): readonly BuildingDef[] {
    const built = this.sites.filter((site) => site.stage === "built").map((site) => site.kind);
    return this.buildingDefs.filter(
      (def) => def.id !== "tent" && def.id !== "house" && isUnlocked(def, this.dayValue, built),
    );
  }

  public canPlaceHome(anchor: Cell, nextKind: BuildingKind = "house"): boolean {
    return this.homeSiteFits(nextKind, anchor);
  }

  public orderBuilding(kind: BuildingKind, anchor: Cell): CommandResult {
    const gate = this.atMerchant();
    if (gate !== null) {
      return gate;
    }
    if (kind === "tent" || kind === "house") {
      return this.reject(RejectReason.NotUnlocked);
    }
    const def = this.defOf(kind);
    if (def === null || !this.buildingOffers().some((offer) => offer.id === kind)) {
      return this.reject(RejectReason.NotUnlocked);
    }
    if (!this.siteFits(def, anchor, null)) {
      return this.reject(RejectReason.IllegalSite);
    }
    if (this.goldValue < def.price) {
      return this.reject(RejectReason.NotEnoughGold);
    }
    this.goldValue -= def.price;
    this.sites.push(this.makeSite(def, anchor, "ordered", 0));
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public cancelBuilding(id: string): CommandResult {
    const gate = this.atMerchant();
    if (gate !== null) {
      return gate;
    }
    const site = this.sites.find((entry) => entry.id === id);
    if (site === undefined || site.stage === "built") {
      return this.reject(RejectReason.BadCell);
    }
    this.goldValue += site.price;
    this.sites = this.sites.filter((entry) => entry.id !== id);
    this.animals = this.animals.filter((animal) => animal.home !== id);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public relocateBuilding(id: string, anchor: Cell): CommandResult {
    const gate = this.atMerchant();
    if (gate !== null) {
      return gate;
    }
    const site = this.sites.find((entry) => entry.id === id);
    if (site === undefined || site.stage === "built") {
      return this.reject(RejectReason.BadCell);
    }
    const def = this.defOf(site.kind);
    if (def === null || !this.siteFits(def, anchor, site.id)) {
      return this.reject(RejectReason.IllegalSite);
    }
    site.anchor = { ...anchor };
    site.stage = "ordered";
    site.daysRemaining = 0;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public orderHouseUpgrade(anchor: Cell): CommandResult {
    const gate = this.merchantOnIsland();
    if (gate !== null) {
      return gate;
    }
    if (this.homeSite.kind !== "tent" || this.homeSite.job !== "none") {
      return this.reject(RejectReason.BadCell);
    }
    const house = this.defOf("house");
    if (house === null) {
      return this.reject(RejectReason.BadCell);
    }
    if (!this.homeSiteFits("house", anchor)) {
      return this.reject(RejectReason.IllegalSite);
    }
    if (this.goldValue < house.price) {
      return this.reject(RejectReason.NotEnoughGold);
    }
    this.goldValue -= house.price;
    this.homeSite.job = "upgrade";
    this.homeSite.jobAnchor = { ...anchor };
    this.homeSite.jobPrice = house.price;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public beginDemolish(id: string): CommandResult {
    const gate = this.merchantOnIsland();
    if (gate !== null) {
      return gate;
    }
    if (id === this.homeSite.id) {
      return this.reject(RejectReason.BadCell);
    }
    const site = this.sites.find((entry) => entry.id === id);
    if (site?.stage !== "built" || site.job !== "none") {
      return this.reject(RejectReason.BadCell);
    }
    site.job = "demolish";
    site.jobAnchor = null;
    site.jobPrice = 0;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public beginRelocate(id: string, anchor: Cell): CommandResult {
    const gate = this.merchantOnIsland();
    if (gate !== null) {
      return gate;
    }
    if (id === this.homeSite.id) {
      if (this.homeSite.job !== "none" || !this.homeSiteFits(this.homeSite.kind, anchor)) {
        return this.reject(
          this.homeSite.job !== "none" ? RejectReason.BadCell : RejectReason.IllegalSite,
        );
      }
      this.homeSite.job = "relocate";
      this.homeSite.jobAnchor = { ...anchor };
      this.homeSite.jobPrice = 0;
      this.touch();
      return this.done(RejectReason.None, true);
    }
    const site = this.sites.find((entry) => entry.id === id);
    if (site?.stage !== "built" || site.job !== "none") {
      return this.reject(RejectReason.BadCell);
    }
    const def = this.defOf(site.kind);
    if (def === null || !this.siteFits(def, anchor, site.id)) {
      return this.reject(RejectReason.IllegalSite);
    }
    site.job = "relocate";
    site.jobAnchor = { ...anchor };
    site.jobPrice = 0;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public cancelJob(id: string): CommandResult {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (id === this.homeSite.id) {
      if (this.homeSite.job === "none") {
        return this.reject(RejectReason.BadCell);
      }
      if (this.homeSite.job === "upgrade") {
        this.goldValue += this.homeSite.jobPrice;
      }
      this.homeSite.job = "none";
      this.homeSite.jobAnchor = null;
      this.homeSite.jobPrice = 0;
      this.touch();
      return this.done(RejectReason.None, true);
    }
    const site = this.sites.find((entry) => entry.id === id);
    if (site === undefined || site.job === "none") {
      return this.reject(RejectReason.BadCell);
    }
    site.job = "none";
    site.jobAnchor = null;
    site.jobPrice = 0;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public signAt(cell: Cell): string | null {
    const homeSign = this.signMatches(this.homeSite, cell);
    if (homeSign) {
      return this.homeSite.id;
    }
    for (const site of this.sites) {
      if (this.signMatches(site, cell)) {
        return site.id;
      }
    }
    return null;
  }

  public placeFurniture(plane: FurniturePlane, x: number, y: number): CommandResult {
    const located = this.furnitureHost();
    if (located === null) {
      return this.reject(RejectReason.BadCell);
    }
    const held = this.heldFurniture();
    if (held?.plane !== plane) {
      return this.reject(RejectReason.MissingItem);
    }
    const grid = this.interiorOf(located.kind);
    if (grid === null || !this.cellAccepts(grid, plane, x, y)) {
      return this.reject(RejectReason.BadCell);
    }
    if (this.furnitureOccupies(located.id, plane, x, y)) {
      return this.reject(RejectReason.BadCell);
    }
    if (!this.inventory.tryRemoveFromSlot(this.selectedSlotValue, 1)) {
      return this.reject(RejectReason.MissingItem);
    }
    this.furniture.push({ buildingId: located.id, plane, x, y, itemId: held.itemId });
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public takeFurniture(plane: FurniturePlane, x: number, y: number): CommandResult {
    const located = this.furnitureHost();
    if (located === null || this.heldDef !== null) {
      return this.reject(RejectReason.BadCell);
    }
    const index = this.furniture.findIndex(
      (piece) =>
        piece.buildingId === located.id && piece.plane === plane && piece.x === x && piece.y === y,
    );
    const piece = index < 0 ? undefined : this.furniture[index];
    if (piece === undefined) {
      return this.reject(RejectReason.BadCell);
    }
    if (!this.give(piece.itemId, 1)) {
      return this.reject(RejectReason.InventoryFull);
    }
    this.furniture.splice(index, 1);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public debugPlaceBuilding(kind: BuildingKind, anchor: Cell): CommandResult {
    if (kind === "tent" || kind === "house") {
      return this.reject(RejectReason.BadCell);
    }
    const def = this.defOf(kind);
    if (def === null) {
      return this.reject(RejectReason.BadCell);
    }
    if (!this.siteFits(def, anchor, null)) {
      return this.reject(RejectReason.IllegalSite);
    }
    this.sites.push(this.makeSite(def, anchor, "built", 0));
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public enterBuilding(id: string): CommandResult {
    if (this.isFishingValue || this.placeId !== "outdoors") {
      return this.reject(RejectReason.BadCell);
    }
    if (id === "tent") {
      const def = this.defOf(this.homeSite.kind);
      if (def === null || !sameCell(this.playerCell, doorCell(def, this.homeSite.anchor))) {
        return this.reject(RejectReason.BadCell);
      }
      this.placeId = "tent";
      this.touch();
      return this.done(RejectReason.None, true);
    }
    const site = this.sites.find((entry) => entry.id === id);
    if (site === undefined) {
      return this.reject(RejectReason.BadCell);
    }
    if (site.stage !== "built") {
      return this.reject(RejectReason.UnderConstruction);
    }
    const def = this.defOf(site.kind);
    if (def === null || !sameCell(this.playerCell, doorCell(def, site.anchor))) {
      return this.reject(RejectReason.BadCell);
    }
    this.placeId = site.id;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public exitBuilding(): CommandResult {
    if (this.isFishingValue || this.placeId === "outdoors") {
      return this.reject(RejectReason.BadCell);
    }
    this.placeId = "outdoors";
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public useInteriorCell(cell: Cell): CommandResult {
    if (this.placeId === "tent" || this.placeId === "outdoors") {
      return this.reject(RejectReason.BadCell);
    }
    const site = this.sites.find((entry) => entry.id === this.placeId);
    if (site?.stage !== "built") {
      return this.reject(RejectReason.BadCell);
    }
    if (site.kind === "greenhouse") {
      return this.useGreenhouseCell(site, cell);
    }
    return this.useLivestockCell(site, cell);
  }

  public interiorPlot(cell: Cell): InteriorPlot | null {
    const site = this.sites.find((entry) => entry.id === this.placeId);
    if (site?.kind !== "greenhouse") {
      return null;
    }
    const plot = plotAt(site.plots, cell);
    return plot === null ? null : { ...plot };
  }

  public animalsAt(buildingId: string): readonly BarnAnimal[] {
    return this.animals
      .filter((animal) => animal.home === buildingId)
      .map((animal) => ({ ...animal }));
  }

  public hayIn(buildingId: string): number {
    return this.sites.find((site) => site.id === buildingId)?.hay ?? 0;
  }

  public shipHeld(cell: Cell): CommandResult {
    if (!this.isShippingCell(cell) || !this.inReach(cell)) {
      return this.reject(RejectReason.BadCell);
    }
    const slot = this.inventory.slot(this.selectedSlotValue);
    if (slot === null || this.sellPrice(slot.id) <= 0) {
      return this.reject(RejectReason.MissingItem);
    }
    const quality = stackQuality(slot);
    const existing = this.shipping.find(
      (stack) => stack.id === slot.id && stack.quality === quality,
    );
    if (existing !== undefined) {
      existing.count += slot.count;
    } else {
      this.shipping.push({ id: slot.id, count: slot.count, quality });
    }
    this.inventory.tryRemoveFromSlot(this.selectedSlotValue, slot.count);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public animalCount(home: string): number {
    return this.animals.filter((animal) => animal.home === home).length;
  }

  public hayCount(home: string): number {
    return this.hayIn(home);
  }

  public shipmentCount(): number {
    return this.shipping.reduce((sum, stack) => sum + stack.count, 0);
  }

  public cropIdAt(cell: Cell): string {
    return this.tileAt(cell).cropId;
  }

  public sprinklerAt(cell: Cell): string | null {
    return this.tileAt(cell).sprinkler;
  }

  public isMature(cell: Cell): boolean {
    const tile = this.tileAt(cell);
    if (!tile.hasCrop || tile.regrowLeft > 0) {
      return false;
    }
    return tile.growth >= this.growthLimit(tile.cropId);
  }

  public debugSetRandom(rng: () => number): void {
    this.random01 = rng;
  }

  public debugSetDay(day: number): void {
    this.dayValue = Math.max(1, Math.trunc(day));
    this.touch();
  }

  public debugSetWatering(charges: number): void {
    this.wateringCharges = Math.max(0, Math.trunc(charges));
    this.touch();
  }

  public debugAddHay(buildingId: string, count: number): void {
    const site = this.sites.find((entry) => entry.id === buildingId);
    if (site === undefined) {
      return;
    }
    site.hay = Math.min(HAY_CAPACITY, Math.max(0, site.hay + count));
    this.touch();
  }

  public beginFishing(cell: Cell): CommandResult {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (!this.holdingTool("fish")) {
      return this.reject(RejectReason.BadCell);
    }
    const prepared = this.prepare(cell, Terrain.Fishing);
    if (prepared !== null) {
      return prepared;
    }
    if (!this.spend(this.balance.staminaCost.fish, this.balance.minuteCost.fish)) {
      return this.reject(this.lastRejectValue);
    }
    this.isFishingValue = true;
    this.touch();
    if (this.staminaValue === 0) {
      this.isFishingValue = false;
      return this.finishFaint();
    }
    if (this.timeMinutesValue >= this.balance.dayMinutes) {
      this.isFishingValue = false;
      this.commitMorning();
      return this.done(RejectReason.DayEnded, false);
    }
    return this.done(RejectReason.None, true);
  }

  public resolveFishing(hooked: boolean): CommandResult {
    if (!this.isFishingValue) {
      return this.reject(RejectReason.BadCell);
    }
    this.isFishingValue = false;
    if (hooked && !this.give(this.catalogData.fishProduce, 1)) {
      return this.reject(RejectReason.InventoryFull);
    }
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public eatSlot(slot: number): CommandResult {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    const stack = this.inventory.slot(slot);
    if (stack === null) {
      return this.reject(RejectReason.MissingItem);
    }
    const def = this.catalogData.find(stack.id);
    const food = def !== null ? findBehavior(def, "food") : null;
    if (food === null || food.heal <= 0) {
      return this.reject(RejectReason.MissingItem);
    }
    this.inventory.tryRemoveFromSlot(slot, 1);
    this.staminaValue = Math.min(this.balance.staminaMax, this.staminaValue + food.heal);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public sleep(): CommandResult {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (this.placeId !== "tent") {
      return this.reject(RejectReason.BadCell);
    }
    return this.commitMorning()
      ? this.done(RejectReason.None, true)
      : this.reject(RejectReason.SaveFailed);
  }

  public enterTent(): CommandResult {
    return this.enterBuilding("tent");
  }

  public exitTent(): CommandResult {
    if (this.placeId !== "tent") {
      return this.reject(RejectReason.BadCell);
    }
    return this.exitBuilding();
  }

  public buy(itemId: string, count: number): CommandResult {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (!this.merchantPresent || !this.inReach(SimWorld.boatCell)) {
      return this.reject(this.merchantPresent ? RejectReason.BadCell : RejectReason.MerchantAbsent);
    }
    const def = this.catalogData.find(itemId);
    const buy = def !== null ? findBehavior(def, "buyable") : null;
    if (def === null || buy === null || count < 1) {
      return this.reject(RejectReason.BadCell);
    }
    if (!this.offerAllows(itemId)) {
      return this.reject(RejectReason.BadCell);
    }
    if (!this.shopKeeps(def)) {
      return this.reject(RejectReason.NotUnlocked);
    }
    if (!this.canBuyMore(itemId) || (itemId === "hammer" && count > 1)) {
      return this.reject(RejectReason.BadCell);
    }
    const tool = findBehavior(def, "tool");
    const cost = buy.price * count;
    if (this.goldValue < cost) {
      return this.reject(RejectReason.NotEnoughGold);
    }
    if (tool !== null && tool.replaces.length > 0) {
      if (count !== 1 || !this.inventory.tryRemove(tool.replaces, 1)) {
        return this.reject(RejectReason.MissingItem);
      }
      this.goldValue -= cost;
      this.give(itemId, 1);
      if (tool.action === "water" && tool.capacity > 0) {
        this.wateringCharges = tool.capacity;
      }
      this.touch();
      return this.done(RejectReason.None, true);
    }
    if (!this.canGive(itemId, count)) {
      return this.reject(RejectReason.InventoryFull);
    }
    this.goldValue -= cost;
    this.give(itemId, count);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public sell(itemId: string, count: number): CommandResult {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (!this.merchantPresent || !this.inReach(SimWorld.boatCell)) {
      return this.reject(this.merchantPresent ? RejectReason.BadCell : RejectReason.MerchantAbsent);
    }
    const price = this.sellPrice(itemId);
    if (price === 0 || count < 1 || this.count(itemId) < count) {
      return this.reject(RejectReason.MissingItem);
    }
    let remaining = count;
    let payout = 0;
    for (let i = this.inventory.capacity - 1; i >= 0 && remaining > 0; i -= 1) {
      const slot = this.inventory.slot(i);
      if (slot === null) {
        continue;
      }
      if (slot.id !== itemId) {
        continue;
      }
      const moved = Math.min(slot.count, remaining);
      payout += qualityPrice(price, stackQuality(slot)) * moved;
      this.inventory.tryRemoveFromSlot(i, moved);
      remaining -= moved;
    }
    this.goldValue += payout;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public equipPack(itemId: string): boolean {
    for (let i = 0; i < this.inventory.capacity; i += 1) {
      if (this.inventory.slot(i)?.id === itemId) {
        return this.equipPackSlot(i).ok;
      }
    }
    return false;
  }

  public equipPackSlot(slot: number): CommandResult {
    const stack = this.inventory.slot(slot);
    if (stack === null) {
      return this.reject(RejectReason.MissingItem);
    }
    const def = this.catalogData.find(stack.id);
    const pack = def !== null ? findBehavior(def, "backpack") : null;
    if (def === null || pack === null) {
      return this.reject(RejectReason.BadCell);
    }
    const nextCapacity = Math.max(this.inventory.baseSlots, pack.slots);
    if (nextCapacity < this.inventory.capacity && !this.inventory.canShrinkTo(nextCapacity)) {
      return this.reject(RejectReason.InventoryFull);
    }

    const previous = this.inventory.equippedPack;
    this.inventory.tryRemoveFromSlot(slot, 1);
    this.inventory.resize(nextCapacity, def.id);
    if (previous !== null && previous.length > 0) {
      if (this.inventory.slot(slot) === null && slot < this.inventory.capacity) {
        this.inventory.tryAdd(previous, 1, this.catalogData.require(previous).maxStack);
      } else {
        this.give(previous, 1);
      }
    }
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public unequipPack(): CommandResult {
    const previous = this.inventory.equippedPack;
    if (previous === null || previous.length === 0) {
      return this.reject(RejectReason.MissingItem);
    }
    if (!this.inventory.canShrinkTo(this.inventory.baseSlots)) {
      return this.reject(RejectReason.InventoryFull);
    }
    if (!this.inventory.hasEmptyInRange(0, this.inventory.baseSlots)) {
      return this.reject(RejectReason.InventoryFull);
    }

    this.inventory.resize(this.inventory.baseSlots, null);
    this.give(previous, 1);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public talk(cell: Cell): CommandResult {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (!sameCell(cell, SimWorld.boatCell) || !this.inReach(cell)) {
      return this.reject(RejectReason.BadCell);
    }
    if (!this.merchantPresent) {
      return this.reject(RejectReason.MerchantAbsent);
    }
    const talk = this.selectMerchantTalk();
    this.touch();
    this.lastRejectValue = RejectReason.None;
    return CommandResult.success(talk.lines).withTalk(talk.id, talk.id === SHOP_DIALOGUE_ID);
  }

  public advanceClock(realSeconds: number): CommandResult {
    if (realSeconds <= 0) {
      return this.done(RejectReason.None, true);
    }
    this.minuteFraction += realSeconds * this.balance.minutesPerRealSecond;
    const whole = Math.trunc(this.minuteFraction);
    this.minuteFraction -= whole;
    if (whole <= 0) {
      return this.done(RejectReason.None, true);
    }
    this.timeMinutesValue += whole;
    if (this.timeMinutesValue >= this.balance.dayMinutes) {
      this.isFishingValue = false;
      return this.commitMorning()
        ? this.done(RejectReason.DayEnded, true)
        : this.reject(RejectReason.SaveFailed);
    }
    return this.done(RejectReason.None, true);
  }

  public save(storage: SaveStorage | null = this.saveStorage): CommandResult {
    if (storage === null) {
      return this.reject(RejectReason.SaveFailed);
    }
    return storage.write(serializeSaveDto(this.capture()))
      ? this.done(RejectReason.None, true)
      : this.reject(RejectReason.SaveFailed);
  }

  public serializeSave(): string {
    return serializeSaveDto(this.capture());
  }

  public debugSetStamina(value: number): void {
    this.staminaValue = clampInt(value, 0, this.balance.staminaMax);
  }

  public debugAddGold(delta: number): void {
    this.goldValue = Math.max(0, this.goldValue + delta);
  }

  public debugSmashRock(cell: Cell): boolean {
    const tile = this.rawTile(cell.x, cell.y);
    if (tile?.terrain !== Terrain.Rock) {
      return false;
    }
    tile.terrain = Terrain.Soil;
    tile.tilled = false;
    tile.watered = false;
    tile.hasCrop = false;
    tile.growth = 0;
    tile.cropId = "";
    tile.fruit = false;
    tile.regrowLeft = 0;
    tile.sprinkler = null;
    this.touch();
    return true;
  }

  public debugPlaceShell(cell: Cell, itemId: string): boolean {
    if (this.shellsValue.length >= this.balance.shells.cap) {
      return false;
    }
    if (!this.balance.shells.weights.some((entry) => entry.itemId === itemId)) {
      return false;
    }
    if (!isEligibleSand(cell, this.shellsValue, this.balance.shells.spacing)) {
      return false;
    }
    this.shellsValue.push({ x: cell.x, y: cell.y, itemId });
    this.touch();
    return true;
  }

  public debugClearShells(): void {
    this.shellsValue = [];
    this.touch();
  }

  public debugRefreshShells(): void {
    this.shellsValue = refreshBeachShells(this.shellsValue, this.balance.shells, this.random01);
    this.touch();
  }

  public debugGive(item: string, count: number): boolean {
    if (count <= 0) {
      return false;
    }
    if (!this.give(item, count)) {
      this.lastRejectValue = RejectReason.InventoryFull;
      return false;
    }
    this.touch();
    return true;
  }

  public debugFill(): void {
    this.staminaValue = this.balance.staminaMax;
    this.touch();
  }

  public debugAddHours(hours: number): void {
    this.timeMinutesValue += hours * 60;
    if (this.timeMinutesValue >= this.balance.dayMinutes) {
      this.commitMorning();
    } else {
      this.touch();
    }
  }

  public debugJump(): void {
    this.dayValue += daysUntilNextMerchant(this.dayValue);
    this.timeMinutesValue = 0;
    this.minuteFraction = 0;
    this.touch();
  }

  public debugSleep(): CommandResult {
    return this.commitMorning()
      ? this.done(RejectReason.None, true)
      : this.reject(RejectReason.SaveFailed);
  }

  public debugWaterAll(): void {
    for (const col of this.tiles) {
      for (const tile of col) {
        if (tile.tilled) {
          tile.watered = true;
        }
      }
    }
    this.touch();
  }

  public debugGrow(): void {
    for (const col of this.tiles) {
      for (const tile of col) {
        if (tile.hasCrop && tile.growth < this.growthLimit(tile.cropId)) {
          tile.growth += 1;
        }
      }
    }
    this.touch();
  }

  public debugSetOpeningSeen(value: boolean): void {
    this.openingSeenValue = value;
    this.replayOpeningValue = false;
    this.touch();
  }

  public debugSetQuestTill(value: boolean): void {
    this.questTillValue = value;
    this.syncQuestDone();
  }

  public debugSetQuestPlant(value: boolean): void {
    this.questPlantValue = value;
    this.syncQuestDone();
  }

  public debugSetQuestWater(value: boolean): void {
    this.questWaterValue = value;
    this.syncQuestDone();
  }

  public debugSetQuestDone(value: boolean): void {
    if (value) {
      this.questTillValue = true;
      this.questPlantValue = true;
      this.questWaterValue = true;
      this.questDoneValue = true;
    } else {
      this.questTillValue = false;
      this.questPlantValue = false;
      this.questWaterValue = false;
      this.questDoneValue = false;
      if (this.rodValue !== RodGiftState.Delivered) {
        this.rodValue = RodGiftState.Inactive;
      }
    }
    this.touch();
  }

  public debugSetRodGift(state: RodGiftState): void {
    this.rodValue = state;
    if (state === RodGiftState.WaitSlot) {
      this.revisionValue += 1;
      return;
    }
    this.touch();
  }

  public debugReplayOpening(): void {
    if (!this.openingSeenValue) {
      return;
    }
    this.replayOpeningValue = true;
    this.touch();
  }

  public debugPresetAxeShop(): void {
    this.dayValue = 8;
    this.goldValue = 100;
    this.timeMinutesValue = 0;
    this.minuteFraction = 0;
    this.touch();
  }

  public debugSetRestTold(value: boolean): void {
    this.restToldValue = value;
    this.touch();
  }

  public debugSetFaintHintSeen(value: boolean): void {
    this.faintHintSeenValue = value;
    this.touch();
  }

  public debugSetOpeningStay(value: boolean): void {
    this.openingStayValue = value;
    this.touch();
  }

  public debugSetIndoors(value: boolean): void {
    this.placeId = value ? "tent" : "outdoors";
    this.touch();
  }

  public debugPlaceHouse(anchor: Cell): CommandResult {
    if (!this.homeSiteFits("house", anchor)) {
      return this.reject(RejectReason.IllegalSite);
    }
    if (this.homeSite.kind === "tent") {
      const to = this.interiorOf("house");
      if (to !== null) {
        this.furniture = retargetFurniture(this.furniture, this.homeSite.id, to, (itemId) =>
          this.give(itemId, 1),
        );
      }
    }
    const house = this.defOf("house");
    this.homeSite.kind = "house";
    this.homeSite.anchor = { ...anchor };
    this.homeSite.stage = "built";
    this.homeSite.daysRemaining = 0;
    this.homeSite.price = 0;
    this.homeSite.job = "none";
    this.homeSite.jobAnchor = null;
    this.homeSite.jobPrice = 0;
    if (house !== null) {
      this.homeSite.buildDays = house.buildDays;
    }
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public debugFinishJob(id: string): CommandResult {
    if (id === this.homeSite.id) {
      if (this.homeSite.job === "none") {
        return this.reject(RejectReason.BadCell);
      }
      this.resolveHomeJob();
      this.touch();
      return this.done(RejectReason.None, true);
    }
    const site = this.sites.find((entry) => entry.id === id);
    if (site === undefined || site.job === "none") {
      return this.reject(RejectReason.BadCell);
    }
    if (site.job === "demolish") {
      this.animals = this.animals.filter((animal) => animal.home !== site.id);
      this.furniture = this.furniture.filter((piece) => piece.buildingId !== site.id);
      this.sites = this.sites.filter((entry) => entry.id !== site.id);
    } else if (site.jobAnchor !== null) {
      site.anchor = { ...site.jobAnchor };
      site.job = "none";
      site.jobAnchor = null;
      site.jobPrice = 0;
    }
    this.touch();
    return this.done(RejectReason.None, true);
  }

  private work(
    cell: Cell,
    terrain: Terrain,
    stamina: number,
    minutes: number,
    effect: (tile: Tile) => boolean,
  ): CommandResult {
    const failed = this.prepare(cell, terrain);
    if (failed !== null) {
      return failed;
    }
    if (this.staminaValue < stamina) {
      return this.reject(RejectReason.NotEnoughStamina);
    }
    const tile = this.rawTile(cell.x, cell.y);
    if (tile === null) {
      return this.reject(RejectReason.BadCell);
    }
    const rejectBefore = this.lastRejectValue;
    if (!effect(tile)) {
      if (this.lastRejectValue === rejectBefore) {
        this.lastRejectValue = RejectReason.BadCell;
      }
      return CommandResult.fail(this.lastRejectValue);
    }
    this.staminaValue -= stamina;
    this.timeMinutesValue += minutes;
    this.touch();
    if (this.staminaValue === 0) {
      return this.finishFaint();
    }
    if (this.timeMinutesValue >= this.balance.dayMinutes) {
      return this.commitMorning()
        ? this.done(RejectReason.DayEnded, true)
        : this.reject(RejectReason.SaveFailed);
    }
    return this.done(RejectReason.None, true);
  }

  private prepare(cell: Cell, terrain: Terrain): CommandResult | null {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (this.timeMinutesValue >= this.balance.dayMinutes) {
      this.commitMorning();
      return this.reject(RejectReason.DayEnded);
    }
    const tile = this.rawTile(cell.x, cell.y);
    if (tile === null || !this.inReach(cell) || !this.terrainMatches(tile.terrain, terrain)) {
      return this.reject(RejectReason.BadCell);
    }
    return null;
  }

  private spend(stamina: number, minutes: number): boolean {
    if (this.staminaValue < stamina) {
      this.lastRejectValue = RejectReason.NotEnoughStamina;
      return false;
    }
    this.staminaValue -= stamina;
    this.timeMinutesValue += minutes;
    return true;
  }

  private finishFaint(): CommandResult {
    const first = !this.faintHintSeenValue;
    this.faintHintSeenValue = true;
    if (!this.commitMorning()) {
      if (first) {
        this.faintHintSeenValue = false;
      }
      return this.reject(RejectReason.SaveFailed);
    }
    return CommandResult.success().withFaint(first);
  }

  private commitMorning(): boolean {
    const captured = this.capture();
    const nextDay = captured.day + 1;
    const seasonChanged = seasonOf(nextDay) !== seasonOf(captured.day);
    const grown = captured.cells.map((tile) => this.growOvernight(tile, nextDay, seasonChanged));
    const nextCells = this.sprinkle(grown);
    this.resolveJobs();
    const hayNow: Record<string, number> = {};
    for (const site of this.sites) {
      hayNow[site.id] = site.hay;
    }
    const animalStep = advanceAnimals(this.animals, hayNow, this.random01);
    const nextBuildings = this.advancedSites(animalStep.hay);
    const merchantMorning = isMerchantDay(nextDay);
    let shippedGold = 0;
    if (merchantMorning) {
      for (const stack of this.shipping) {
        shippedGold += qualityPrice(this.sellPrice(stack.id), stack.quality) * stack.count;
      }
    }
    const after = this.capture();
    const nextShells = refreshBeachShells(this.shellsValue, this.balance.shells, this.random01);
    const next: SaveDto = {
      ...after,
      openingStay: this.restToldValue ? false : captured.openingStay,
      indoors: true,
      location: "tent",
      day: nextDay,
      rodGift:
        captured.rodGift === "ready" && !isMerchantDay(nextDay) ? "waitMerchant" : captured.rodGift,
      timeMinutes: 0,
      stamina: this.balance.staminaMax,
      gold: after.gold + shippedGold,
      cells: nextCells,
      wateringCharges: this.wateringCharges,
      hayCoop: 0,
      hayBarn: 0,
      animals: animalStep.animals,
      buildings: nextBuildings,
      home: this.writeSite(this.homeSite),
      furniture: this.furniture.map((piece) => ({ ...piece })),
      shipping: merchantMorning ? [] : this.shipping.map((stack) => ({ ...stack })),
      rocks: this.remainingRocks(),
      shells: nextShells,
    };

    if (this.saveStorage !== null && !this.saveStorage.write(serializeSaveDto(next))) {
      this.apply(captured);
      this.restoreInventory(captured);
      return false;
    }

    this.apply(next);
    this.minuteFraction = 0;
    this.touch();
    return true;
  }

  private capture(): SaveDto {
    const cells: SaveTileDto[] = [];
    for (let x = 0; x < SimWorld.width; x += 1) {
      for (let y = 0; y < SimWorld.height; y += 1) {
        const tile = this.rawTile(x, y);
        if (
          tile === null ||
          (tile.terrain !== Terrain.Soil &&
            tile.terrain !== Terrain.Greenhouse &&
            tile.terrain !== Terrain.Bush)
        ) {
          continue;
        }
        cells.push({
          x,
          y,
          tilled: tile.tilled,
          watered: tile.watered,
          hasCrop: tile.hasCrop,
          growth: tile.growth,
          cropId: tile.cropId,
          fruit: tile.fruit,
          fruitReadyDay: tile.fruitReadyDay,
          regrowLeft: tile.regrowLeft,
          sprinkler: tile.sprinkler,
        });
      }
    }

    return {
      version: 8,
      rocks: this.remainingRocks(),
      shells: this.shellsValue.map((shell) => ({ ...shell })),
      day: this.dayValue,
      timeMinutes: this.timeMinutesValue,
      stamina: this.staminaValue,
      gold: this.goldValue,
      introSeen: this.openingSeenValue,
      openingSeen: this.openingSeenValue,
      questTill: this.questTillValue,
      questPlant: this.questPlantValue,
      questWater: this.questWaterValue,
      questDone: this.questDoneValue,
      rodGift: writeRodGiftState(this.rodValue),
      restTold: this.restToldValue,
      openingStay: this.openingStayValue,
      faintHintSeen: this.faintHintSeenValue,
      indoors: this.placeId !== "outdoors",
      location: this.placeId,
      selectedSlot: this.selectedSlotValue,
      equippedPack: this.inventory.equippedPack,
      poseX: this.poseValue.x,
      poseZ: this.poseValue.z,
      poseYaw: this.poseValue.yaw,
      inventory: new Map(),
      slots: this.inventory.capture(),
      cells,
      wateringCharges: this.wateringCharges,
      hayCoop: 0,
      hayBarn: 0,
      animals: this.animals.map((animal) => ({ ...animal })),
      buildings: this.sites.map((site) => this.writeSite(site)),
      home: this.writeSite(this.homeSite),
      furniture: this.furniture.map((piece) => ({ ...piece })),
      shipping: this.shipping.map((stack) => ({ ...stack })),
    };
  }

  private apply(dto: SaveDto): void {
    this.dayValue = dto.day;
    this.timeMinutesValue = dto.timeMinutes;
    this.staminaValue = dto.stamina;
    this.goldValue = dto.gold;
    this.copyQuest(dto);
    this.settleRodAfterDayChange();
    this.isFishingValue = false;
    for (const tile of dto.cells) {
      if (this.legacyGreenhouse(dto, tile.x, tile.y)) {
        continue;
      }
      const cell = this.rawTile(tile.x, tile.y);
      if (cell === null) {
        continue;
      }
      cell.tilled = tile.tilled;
      cell.watered = tile.watered;
      cell.hasCrop = tile.hasCrop;
      cell.growth = tile.growth;
      cell.cropId =
        (tile.cropId === null || tile.cropId.length === 0) && tile.hasCrop
          ? "taro"
          : (tile.cropId ?? "");
      cell.fruit = tile.fruit;
      cell.fruitReadyDay = tile.fruitReadyDay;
      cell.regrowLeft = tile.regrowLeft ?? 0;
      cell.sprinkler = tile.sprinkler ?? null;
    }
    if (dto.wateringCharges !== undefined) {
      this.wateringCharges = dto.wateringCharges;
    }
    this.restoreSites(dto);
    this.restoreHome(dto);
    this.shipping = (dto.shipping ?? []).map((stack) => ({ ...stack }));
    this.restoreRocksAndShells(dto);
    this.animalSeq = this.animals.reduce((max, animal) => {
      const parsed = Number.parseInt(animal.id.replace("animal-", ""), 10);
      return Number.isFinite(parsed) ? Math.max(max, parsed + 1) : max;
    }, 1);
  }

  private remainingRocks(): Cell[] {
    return this.rockLayout
      .filter((cell) => this.terrainAt(cell) === Terrain.Rock)
      .map((cell) => ({ x: cell.x, y: cell.y }));
  }

  private offerAllows(itemId: string): boolean {
    if (itemId === "axe") {
      return this.axeOffered;
    }
    const rule = this.shopOfferRules.find((entry) => entry.itemId === itemId);
    if (rule === undefined) {
      return true;
    }
    if (rule.requiresMerchant && !this.merchantPresent) {
      return false;
    }
    if (this.dayValue < rule.minDay) {
      return false;
    }
    return rule.minGold === null || this.goldValue >= rule.minGold;
  }

  private mapTerrain(x: number, y: number): Terrain {
    let terrain = Terrain.Tree;
    if (x >= 1 && x <= 26 && y >= 0 && y <= 2) terrain = Terrain.Water;
    if (x >= 1 && x <= 26 && y >= 3 && y <= 4) terrain = Terrain.Sand;
    if (x >= 4 && x <= 22 && y >= 5 && y <= 20) terrain = Terrain.Clearing;
    if (x >= 8 && x <= 11 && y >= 8 && y <= 11) terrain = Terrain.Soil;
    if ((x === 6 || x === 7) && (y === 6 || y === 7)) terrain = Terrain.Pond;
    if (x === SimWorld.shippingCell.x && y === SimWorld.shippingCell.y) terrain = Terrain.Shipping;
    if (x === SimWorld.tentCell.x && y === SimWorld.tentCell.y) terrain = Terrain.Tent;
    if (x === SimWorld.fishingCell.x && y === SimWorld.fishingCell.y) terrain = Terrain.Fishing;
    if (SimWorld.bushes.some((bush) => bush.x === x && bush.y === y)) terrain = Terrain.Bush;
    return terrain;
  }

  private rockCellOccupied(cell: Cell): boolean {
    if (this.reservedCells(null).some((taken) => sameCell(taken, cell))) {
      return true;
    }
    const tile = this.rawTile(cell.x, cell.y);
    if (tile === null) {
      return true;
    }
    if (tile.tilled || tile.hasCrop) {
      return true;
    }
    return tile.sprinkler !== null && tile.sprinkler.length > 0;
  }

  private dropOccupiedRocks(): void {
    for (const cell of this.rockLayout) {
      if (!this.rockCellOccupied(cell)) {
        continue;
      }
      const tile = this.rawTile(cell.x, cell.y);
      if (tile === null) {
        continue;
      }
      tile.terrain = this.mapTerrain(cell.x, cell.y);
    }
  }

  private clearRockTile(tile: Tile): void {
    tile.terrain = Terrain.Rock;
    tile.tilled = false;
    tile.watered = false;
    tile.hasCrop = false;
    tile.growth = 0;
    tile.cropId = "";
    tile.fruit = false;
    tile.regrowLeft = 0;
    tile.sprinkler = null;
  }

  private restoreRocksAndShells(dto: SaveDto): void {
    if (dto.version < 8) {
      this.dropOccupiedRocks();
      this.shellsValue = [];
      return;
    }
    const still = new Set((dto.rocks ?? []).map((cell) => cellKey(cell)));
    for (const cell of this.rockLayout) {
      const tile = this.rawTile(cell.x, cell.y);
      if (tile === null) {
        continue;
      }
      if (still.has(cellKey(cell))) {
        this.clearRockTile(tile);
      } else {
        tile.terrain = Terrain.Soil;
      }
    }
    this.shellsValue = (dto.shells ?? []).map((shell) => ({
      x: shell.x,
      y: shell.y,
      itemId: shell.itemId,
    }));
  }

  private buildMap(): void {
    for (let x = 0; x < SimWorld.width; x += 1) {
      for (let y = 0; y < SimWorld.height; y += 1) {
        let terrain = Terrain.Tree;
        if (x >= 1 && x <= 26 && y >= 0 && y <= 2) terrain = Terrain.Water;
        if (x >= 1 && x <= 26 && y >= 3 && y <= 4) terrain = Terrain.Sand;
        if (x >= 4 && x <= 22 && y >= 5 && y <= 20) terrain = Terrain.Clearing;
        if (x >= 8 && x <= 11 && y >= 8 && y <= 11) terrain = Terrain.Soil;
        if ((x === 6 || x === 7) && (y === 6 || y === 7)) terrain = Terrain.Pond;
        if (x === SimWorld.shippingCell.x && y === SimWorld.shippingCell.y)
          terrain = Terrain.Shipping;
        const tile = this.rawTile(x, y);
        if (tile !== null) {
          tile.terrain = terrain;
          tile.fruit = false;
          tile.fruitReadyDay = 1;
        }
      }
    }
    const tentTile = this.rawTile(SimWorld.tentCell.x, SimWorld.tentCell.y);
    if (tentTile !== null) {
      tentTile.terrain = Terrain.Tent;
    }
    const fishingTile = this.rawTile(SimWorld.fishingCell.x, SimWorld.fishingCell.y);
    if (fishingTile !== null) {
      fishingTile.terrain = Terrain.Fishing;
    }
    for (const bush of SimWorld.bushes) {
      const tile = this.rawTile(bush.x, bush.y);
      if (tile !== null) {
        tile.terrain = Terrain.Bush;
        tile.fruit = true;
        tile.fruitReadyDay = 1;
      }
    }
    for (const rock of this.rockLayout) {
      const tile = this.rawTile(rock.x, rock.y);
      if (tile !== null) {
        tile.terrain = Terrain.Rock;
      }
    }
  }

  private readQuest(dto: SaveDto): void {
    if (dto.version < 3) {
      this.openingSeenValue = true;
      this.questTillValue = true;
      this.questPlantValue = true;
      this.questWaterValue = true;
      this.questDoneValue = true;
      this.rodValue = RodGiftState.Delivered;
      this.restToldValue = true;
      this.openingStayValue = false;
      this.faintHintSeenValue = false;
      this.placeId = "outdoors";
      this.replayOpeningValue = false;
      return;
    }

    this.copyQuest(dto);
    if (dto.version < 4) {
      if (this.rodValue !== RodGiftState.Delivered) {
        this.rodValue = RodGiftState.Inactive;
      }
      this.restToldValue = this.rodValue === RodGiftState.Delivered;
      this.openingStayValue = !this.restToldValue;
      this.faintHintSeenValue = false;
      this.placeId = "outdoors";
    }
    this.settleRodAfterDayChange();
  }

  private copyQuest(dto: SaveDto): void {
    this.openingSeenValue = dto.openingSeen;
    this.questTillValue = dto.questTill;
    this.questPlantValue = dto.questPlant;
    this.questWaterValue = dto.questWater;
    this.questDoneValue = dto.questDone;
    this.rodValue = parseRodGiftState(dto.rodGift);
    this.restToldValue = dto.restTold;
    this.openingStayValue = dto.openingStay;
    this.faintHintSeenValue = dto.faintHintSeen;
    this.placeId =
      dto.version >= 6
        ? (dto.location ?? (dto.indoors ? "tent" : "outdoors"))
        : dto.indoors
          ? "tent"
          : "outdoors";
    this.replayOpeningValue = false;
  }

  private script(id: string): AutoDialogue {
    const entry: DialogueScript = this.dialogues.find(id);
    return { id: entry.id, lines: entry.lines };
  }

  private noteFarm(step: FarmStep): void {
    if (!this.openingSeenValue || this.questDoneValue) {
      return;
    }
    switch (step) {
      case FarmStep.Till:
        if (this.questTillValue) return;
        this.questTillValue = true;
        break;
      case FarmStep.Plant:
        if (this.questPlantValue) return;
        this.questPlantValue = true;
        break;
      case FarmStep.Water:
        if (this.questWaterValue) return;
        this.questWaterValue = true;
        break;
    }
    if (this.questTillValue && this.questPlantValue && this.questWaterValue) {
      this.questDoneValue = true;
    }
  }

  private syncQuestDone(): void {
    const done = this.questTillValue && this.questPlantValue && this.questWaterValue;
    if (done && !this.questDoneValue) {
      this.questDoneValue = true;
    } else if (!done && this.questDoneValue) {
      this.questDoneValue = false;
      if (this.rodValue === RodGiftState.Ready || this.rodValue === RodGiftState.WaitMerchant) {
        this.rodValue = RodGiftState.Inactive;
      }
    }
    this.touch();
  }

  private settleRodAfterDayChange(): void {
    if (this.rodValue === RodGiftState.Ready && !this.merchantPresent) {
      this.rodValue = RodGiftState.WaitMerchant;
    }
  }

  private tryDeliverPendingRod(): void {
    if (this.deliveringRod || this.rodValue !== RodGiftState.WaitSlot) {
      return;
    }
    this.deliveringRod = true;
    if (this.count("fishing_rod") > 0 || this.give("fishing_rod", 1)) {
      this.rodValue = RodGiftState.Delivered;
    }
    this.deliveringRod = false;
  }

  private selectMerchantTalk(): AutoDialogue {
    if (this.rodValue !== RodGiftState.Delivered) {
      if (!this.questTillValue) return this.script(HINT_TILL_DIALOGUE_ID);
      if (!this.questPlantValue) return this.script(HINT_PLANT_DIALOGUE_ID);
      if (!this.questWaterValue) return this.script(HINT_WATER_DIALOGUE_ID);
      return this.script(ROD_DIALOGUE_ID);
    }
    if (!this.restToldValue) {
      return this.script(REST_DIALOGUE_ID);
    }
    return this.script(SHOP_DIALOGUE_ID);
  }

  private reject(reason: RejectReason): CommandResult {
    this.lastRejectValue = reason;
    return CommandResult.fail(reason);
  }

  private done(reason: RejectReason, ok: boolean): CommandResult {
    this.lastRejectValue = reason;
    return ok ? CommandResult.success() : CommandResult.fail(reason);
  }

  private itemSortOrder(id: string): number {
    const def = this.catalogData.find(id);
    if (def === null) return 99;
    if (findBehavior(def, "tool") !== null) return 0;
    if (findBehavior(def, "weapon") !== null) return 1;
    if (findBehavior(def, "seed") !== null) return 2;
    if (findBehavior(def, "food") !== null) return 3;
    if (findBehavior(def, "backpack") !== null) return 4;
    if (findBehavior(def, "sellable") !== null) return 5;
    return 6;
  }

  private holdingTool(action: string): boolean {
    const stack = this.inventory.slot(this.selectedSlotValue);
    if (stack === null) return false;
    const def = this.catalogData.find(stack.id);
    const tool = def !== null ? findBehavior(def, "tool") : null;
    return tool?.action === action;
  }

  private selectedSeedCrop(): string | null {
    const stack = this.inventory.slot(this.selectedSlotValue);
    if (stack === null) return null;
    const def = this.catalogData.find(stack.id);
    const seed = def !== null ? findBehavior(def, "seed") : null;
    return seed !== null ? seed.crop : null;
  }

  private growthLimit(cropId: string | null): number {
    const crop = this.catalogData.findCrop(
      cropId === null || cropId.length === 0 ? "taro" : cropId,
    );
    return crop !== null ? crop.growthDays : this.taroGrowthDays;
  }

  private canGive(itemId: string, count: number, quality: ItemQuality = "normal"): boolean {
    const def = this.catalogData.find(itemId);
    if (def === null || !this.inventory.canAdd(itemId, count, def.maxStack, quality)) {
      return false;
    }
    return !this.wouldUseReservedRodSlot(itemId, count, def.maxStack);
  }

  private wouldUseReservedRodSlot(itemId: string, count: number, maxStack: number): boolean {
    if (this.rodValue === RodGiftState.Delivered || itemId === "fishing_rod") {
      return false;
    }
    let room = 0;
    for (let i = 0; i < this.inventory.capacity; i += 1) {
      const slot = this.inventory.slot(i);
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
    for (let i = 0; i < this.inventory.capacity; i += 1) {
      if (this.inventory.slot(i) === null) {
        empty += 1;
      }
    }
    return empty - slotsNeeded < 1;
  }

  private give(itemId: string, count: number, quality: ItemQuality = "normal"): boolean {
    const def = this.catalogData.require(itemId);
    if (!this.canGive(itemId, count, quality)) {
      return false;
    }
    return this.inventory.tryAdd(itemId, count, def.maxStack, quality);
  }

  private atMerchant(): CommandResult | null {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (!this.merchantPresent || !this.inReach(SimWorld.boatCell)) {
      return this.reject(this.merchantPresent ? RejectReason.BadCell : RejectReason.MerchantAbsent);
    }
    return null;
  }

  private defOf(kind: BuildingKind): BuildingDef | null {
    return this.buildingDefs.find((entry) => entry.id === kind) ?? null;
  }

  private copySite(site: PlacedBuilding): PlacedBuilding {
    return {
      ...site,
      anchor: { ...site.anchor },
      jobAnchor: site.jobAnchor === null ? null : { ...site.jobAnchor },
      plots: site.plots.map((plot) => ({ ...plot })),
    };
  }

  private defaultHome(): PlacedBuilding {
    const def = this.defOf("tent");
    return {
      id: "tent",
      kind: "tent",
      anchor: { ...SimWorld.tentCell },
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

  private merchantOnIsland(): CommandResult | null {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (!this.merchantPresent) {
      return this.reject(RejectReason.MerchantAbsent);
    }
    return null;
  }

  private signMatches(site: PlacedBuilding, cell: Cell): boolean {
    if (site.job === "none") {
      return false;
    }
    const current = this.defOf(site.kind);
    if (site.job === "demolish") {
      return current !== null && sameCell(cell, doorFrontCell(current, site.anchor));
    }
    const kind = site.job === "upgrade" ? "house" : site.kind;
    const next = this.defOf(kind);
    if (next === null || site.jobAnchor === null) {
      return false;
    }
    if (sameCell(cell, doorFrontCell(next, site.jobAnchor))) {
      return true;
    }
    return (
      site.job === "relocate" &&
      current !== null &&
      sameCell(cell, doorFrontCell(current, site.anchor))
    );
  }

  private furnitureHost(): { readonly id: string; readonly kind: BuildingKind } | null {
    if (this.placeId === this.homeSite.id) {
      return { id: this.homeSite.id, kind: this.homeSite.kind };
    }
    const site = this.sites.find((entry) => entry.id === this.placeId);
    if (site?.stage !== "built") {
      return null;
    }
    return { id: site.id, kind: site.kind };
  }

  private cellAccepts(grid: InteriorGrid, plane: FurniturePlane, x: number, y: number): boolean {
    return plane === "floor" ? floorExists(grid, x, y) : wallSide(grid, x, y) !== null;
  }

  private furnitureOccupies(
    buildingId: string,
    plane: FurniturePlane,
    x: number,
    y: number,
  ): boolean {
    return this.furniture.some(
      (piece) =>
        piece.buildingId === buildingId && piece.plane === plane && piece.x === x && piece.y === y,
    );
  }

  private resolveJobs(): void {
    const kept: PlacedBuilding[] = [];
    for (const site of this.sites) {
      if (site.job === "demolish") {
        this.animals = this.animals.filter((animal) => animal.home !== site.id);
        this.furniture = this.furniture.filter((piece) => piece.buildingId !== site.id);
        continue;
      }
      if (site.job === "relocate" && site.jobAnchor !== null) {
        site.anchor = { ...site.jobAnchor };
        site.job = "none";
        site.jobAnchor = null;
        site.jobPrice = 0;
      }
      kept.push(site);
    }
    this.sites = kept;
    this.resolveHomeJob();
  }

  private resolveHomeJob(): void {
    const home = this.homeSite;
    if (home.job === "upgrade" && home.jobAnchor !== null) {
      const house = this.defOf("house");
      const to = this.interiorOf("house");
      if (to !== null) {
        this.furniture = retargetFurniture(this.furniture, home.id, to, (itemId) =>
          this.give(itemId, 1),
        );
      }
      if (house !== null) {
        home.kind = "house";
        home.buildDays = house.buildDays;
      }
      home.anchor = { ...home.jobAnchor };
      home.price = 0;
      home.stage = "built";
      home.daysRemaining = 0;
    } else if (home.job === "relocate" && home.jobAnchor !== null) {
      home.anchor = { ...home.jobAnchor };
    } else {
      return;
    }
    home.job = "none";
    home.jobAnchor = null;
    home.jobPrice = 0;
  }

  private restoreHome(dto: SaveDto): void {
    if (dto.version < 7 || dto.home === undefined) {
      this.homeSite = this.defaultHome();
      this.furniture = [];
      return;
    }
    const raw = dto.home;
    if ((raw.kind !== "tent" && raw.kind !== "house") || raw.stage !== "built") {
      this.homeSite = this.defaultHome();
      this.furniture = [];
      return;
    }
    this.homeSite = this.readPlaced(raw, []);
    this.homeSite.id = "tent";
    const furniture: PlacedFurniture[] = [];
    for (const piece of dto.furniture ?? []) {
      if (piece.plane !== "floor" && piece.plane !== "wall") {
        continue;
      }
      furniture.push({
        buildingId: piece.buildingId,
        plane: piece.plane,
        x: piece.x,
        y: piece.y,
        itemId: piece.itemId,
      });
    }
    this.furniture = furniture;
  }

  private readPlaced(raw: SaveBuildingDto, plots: InteriorPlot[]): PlacedBuilding {
    const kind = raw.kind;
    if (
      kind !== "tent" &&
      kind !== "house" &&
      kind !== "coop" &&
      kind !== "barn" &&
      kind !== "greenhouse"
    ) {
      throw new Error(`Unknown building '${kind}'.`);
    }
    const stage =
      raw.stage === "ordered" || raw.stage === "construction" || raw.stage === "built"
        ? raw.stage
        : "built";
    const job: BuildingJob =
      raw.job === "upgrade" || raw.job === "demolish" || raw.job === "relocate" ? raw.job : "none";
    return {
      id: raw.id,
      kind,
      anchor: { x: raw.anchorX, y: raw.anchorY },
      stage,
      daysRemaining: raw.daysRemaining,
      price: raw.price,
      buildDays: raw.buildDays,
      hay: raw.hay,
      plots,
      job,
      jobAnchor:
        raw.jobAnchorX === null || raw.jobAnchorY === null
          ? null
          : { x: raw.jobAnchorX, y: raw.jobAnchorY },
      jobPrice: raw.jobPrice,
    };
  }

  private makeSite(
    def: BuildingDef,
    anchor: Cell,
    stage: PlacedBuilding["stage"],
    daysRemaining: number,
  ): PlacedBuilding {
    const site: PlacedBuilding = {
      id: `b-${this.siteSeq}`,
      kind: def.id,
      anchor: { ...anchor },
      stage,
      daysRemaining,
      price: def.price,
      buildDays: def.buildDays,
      hay: 0,
      plots: emptyPlots(def.id),
      job: "none",
      jobAnchor: null,
      jobPrice: 0,
    };
    this.siteSeq += 1;
    return site;
  }

  private siteBlocks(cell: Cell): boolean {
    if (this.footprintBlocks(this.homeSite, cell, true)) {
      return true;
    }
    if (this.jobFootprintBlocks(this.homeSite, cell)) {
      return true;
    }
    for (const site of this.sites) {
      if (this.footprintBlocks(site, cell, false) || this.jobFootprintBlocks(site, cell)) {
        return true;
      }
    }
    return false;
  }

  private footprintBlocks(site: PlacedBuilding, cell: Cell, home: boolean): boolean {
    const def = this.defOf(site.kind);
    if (def === null || !footprintCells(def, site.anchor).some((spot) => sameCell(spot, cell))) {
      return false;
    }
    if (site.stage === "built" && sameCell(cell, doorCell(def, site.anchor))) {
      return false;
    }
    if (home && site.job === "upgrade") {
      const tent = this.defOf("tent");
      if (tent !== null && footprintCells(tent, site.anchor).some((spot) => sameCell(spot, cell))) {
        return false;
      }
    }
    return true;
  }

  private jobFootprintBlocks(site: PlacedBuilding, cell: Cell): boolean {
    if (site.job === "none" || site.job === "demolish" || site.jobAnchor === null) {
      return false;
    }
    const kind = site.job === "upgrade" ? "house" : site.kind;
    const def = this.defOf(kind);
    if (def === null) {
      return false;
    }
    const current = this.defOf(site.kind);
    const old =
      current === null
        ? []
        : footprintCells(current, site.anchor).filter((spot) => {
            if (site.job === "upgrade" && site.kind === "tent") {
              return true;
            }
            return site.stage === "built" && sameCell(spot, doorCell(current, site.anchor));
          });
    if (old.some((spot) => sameCell(spot, cell))) {
      return false;
    }
    if (footprintCells(def, site.jobAnchor).some((spot) => sameCell(spot, cell))) {
      return true;
    }
    return (
      sameCell(cell, shippingCellFor(def, site.jobAnchor)) && (kind === "tent" || kind === "house")
    );
  }

  private siteFits(def: BuildingDef, anchor: Cell, ignoreId: string | null): boolean {
    const occupied = this.reservedCells(ignoreId);
    const footprint = footprintCells(def, anchor);
    const blocked = new Set<string>([
      ...occupied.map((cell) => `${cell.x},${cell.y}`),
      ...footprint.map((cell) => `${cell.x},${cell.y}`),
    ]);
    const open = (cell: Cell): boolean =>
      this.isWalkable(cell) && !blocked.has(`${cell.x},${cell.y}`);
    const neighbors = (cell: Cell): Cell[] => [
      { x: cell.x + 1, y: cell.y },
      { x: cell.x - 1, y: cell.y },
      { x: cell.x, y: cell.y + 1 },
      { x: cell.x, y: cell.y - 1 },
    ];
    if (
      !canPlace(
        def,
        anchor,
        occupied,
        (cell) => this.terrainAt(cell) === Terrain.Clearing,
        (cell) => this.isWalkable(cell) && !occupied.some((taken) => sameCell(taken, cell)),
      )
    ) {
      return false;
    }
    const start = this.homeDoorFront();
    return pathsStayOpen(
      start,
      [neighbors(SimWorld.boatCell), neighbors(SimWorld.fishingCell)],
      open,
    );
  }

  private reservedCells(ignoreId: string | null): Cell[] {
    const cells: Cell[] = [];
    const pushSite = (site: PlacedBuilding, includeShipping: boolean): void => {
      if (site.id === ignoreId) {
        return;
      }
      const def = this.defOf(site.kind);
      if (def === null) {
        return;
      }
      cells.push(...footprintCells(def, site.anchor));
      if (includeShipping) {
        cells.push(shippingCellFor(def, site.anchor));
      }
      if ((site.job === "upgrade" || site.job === "relocate") && site.jobAnchor !== null) {
        const nextKind = site.job === "upgrade" ? "house" : site.kind;
        const next = this.defOf(nextKind);
        if (next === null) {
          return;
        }
        cells.push(...footprintCells(next, site.jobAnchor));
        if (nextKind === "tent" || nextKind === "house") {
          cells.push(shippingCellFor(next, site.jobAnchor));
        }
      }
    };
    pushSite(this.homeSite, true);
    for (const site of this.sites) {
      pushSite(site, false);
    }
    return cells;
  }

  private homeDoorFront(): Cell {
    const def = this.defOf(this.homeSite.kind);
    return def === null ? { ...SimWorld.tentDoorFront } : doorFrontCell(def, this.homeSite.anchor);
  }

  private homeSiteFits(nextKind: BuildingKind, anchor: Cell): boolean {
    const next = this.defOf(nextKind);
    const current = this.defOf(this.homeSite.kind);
    if (next === null || current === null) {
      return false;
    }
    const neighbors = (cell: Cell): Cell[] => [
      { x: cell.x + 1, y: cell.y },
      { x: cell.x - 1, y: cell.y },
      { x: cell.x, y: cell.y + 1 },
      { x: cell.x, y: cell.y - 1 },
    ];
    return homeSiteLegal(
      next,
      anchor,
      current,
      this.homeSite.anchor,
      (cell) => this.terrainAt(cell) === Terrain.Clearing,
      this.reservedCells(this.homeSite.id),
      (start, blocked) =>
        pathsStayOpen(
          start,
          [neighbors(SimWorld.boatCell), neighbors(SimWorld.fishingCell)],
          (cell) => this.terrainWalkable(cell) && !blocked.has(cellKey(cell)),
        ),
    );
  }

  private terrainWalkable(cell: Cell): boolean {
    const tile = this.rawTile(cell.x, cell.y);
    if (tile === null) {
      return false;
    }
    if (this.merchantPresent && sameCell(cell, SimWorld.boatCell)) {
      return false;
    }
    return (
      tile.terrain === Terrain.Sand ||
      tile.terrain === Terrain.Clearing ||
      tile.terrain === Terrain.Soil ||
      tile.terrain === Terrain.Greenhouse ||
      tile.terrain === Terrain.Tent
    );
  }

  private hasBuilt(kind: BuildingKind): boolean {
    return this.sites.some((site) => site.kind === kind && site.stage === "built");
  }

  private shopKeeps(def: ItemDef): boolean {
    const seed = findBehavior(def, "seed");
    if (seed !== null) {
      const crop = this.catalogData.findCrop(seed.crop);
      if (crop !== null && crop.greenhouseOnly && !this.hasBuilt("greenhouse")) {
        return false;
      }
      if (
        crop !== null &&
        !canPlantCrop(
          this.cropRules(crop),
          this.dayValue,
          crop.greenhouseOnly && this.hasBuilt("greenhouse"),
        )
      ) {
        return false;
      }
    }
    const place = findBehavior(def, "placeable");
    if (place?.kind === "animal") {
      const home = place.home === "barn" ? "barn" : "coop";
      if (!this.hasBuilt(home)) {
        return false;
      }
    }
    if (findBehavior(def, "feed") !== null && !this.hasBuilt("coop") && !this.hasBuilt("barn")) {
      return false;
    }
    return true;
  }

  private useGreenhouseCell(site: PlacedBuilding, cell: Cell): CommandResult {
    const plot = plotAt(site.plots, cell);
    if (plot === null) {
      return this.reject(RejectReason.BadCell);
    }
    if (this.holdingTool("till")) {
      return this.workPlot(
        plot,
        this.balance.staminaCost.till,
        this.balance.minuteCost.till,
        () => {
          if (plot.tilled || plot.sprinkler !== null) {
            return false;
          }
          plot.tilled = true;
          this.noteFarm(FarmStep.Till);
          return true;
        },
      );
    }
    if (this.holdingTool("water")) {
      return this.workPlot(
        plot,
        this.balance.staminaCost.water,
        this.balance.minuteCost.water,
        () => {
          if (!plot.tilled || plot.watered) {
            return false;
          }
          if (this.wateringCharges <= 0) {
            this.lastRejectValue = RejectReason.EmptyCan;
            return false;
          }
          this.wateringCharges -= 1;
          plot.watered = true;
          this.noteFarm(FarmStep.Water);
          return true;
        },
      );
    }
    const held = this.heldDef;
    const seed = held === null ? null : findBehavior(held, "seed");
    if (held !== null && seed !== null) {
      const crop = this.catalogData.findCrop(seed.crop);
      if (crop === null || !canPlantCrop(this.cropRules(crop), this.dayValue, true)) {
        return this.reject(RejectReason.OutOfSeason);
      }
      return this.workPlot(
        plot,
        this.balance.staminaCost.plant,
        this.balance.minuteCost.plant,
        () => {
          if (!plot.tilled || plot.hasCrop || plot.sprinkler !== null) {
            return false;
          }
          if (!this.inventory.tryRemoveFromSlot(this.selectedSlotValue, 1)) {
            this.lastRejectValue = RejectReason.MissingSeed;
            return false;
          }
          plot.hasCrop = true;
          plot.cropId = crop.id;
          plot.growth = 0;
          this.noteFarm(FarmStep.Plant);
          return true;
        },
      );
    }
    const place = held === null ? null : findBehavior(held, "placeable");
    if (held !== null && place?.kind === "sprinkler") {
      return this.workPlot(plot, 0, 0, () => {
        if (!plot.tilled || plot.hasCrop || plot.sprinkler !== null) {
          return false;
        }
        if (!this.inventory.tryRemoveFromSlot(this.selectedSlotValue, 1)) {
          return false;
        }
        plot.sprinkler = held.id;
        return true;
      });
    }
    if (!plot.hasCrop) {
      return this.reject(RejectReason.NoCrop);
    }
    const crop = this.catalogData.findCrop(plot.cropId);
    if (crop === null || plot.growth < crop.growthDays || plot.regrowLeft > 0) {
      return this.reject(RejectReason.NotMature);
    }
    const amount = this.harvestAmount(crop);
    if (!this.canGive(crop.produce, amount)) {
      return this.reject(RejectReason.InventoryFull);
    }
    this.give(crop.produce, amount);
    if (crop.regrowDays > 0) {
      plot.regrowLeft = crop.regrowDays;
    } else {
      plot.hasCrop = false;
      plot.cropId = "";
      plot.growth = 0;
    }
    this.touch();
    return this.done(RejectReason.None, true);
  }

  private workPlot(
    _plot: InteriorPlot,
    stamina: number,
    minutes: number,
    effect: () => boolean,
  ): CommandResult {
    if (this.isFishingValue) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (!this.spend(stamina, minutes)) {
      return this.reject(this.lastRejectValue);
    }
    if (!effect()) {
      this.staminaValue += stamina;
      this.timeMinutesValue -= minutes;
      if (this.lastRejectValue === RejectReason.None) {
        this.lastRejectValue = RejectReason.BadCell;
      }
      return this.reject(this.lastRejectValue);
    }
    this.touch();
    if (this.staminaValue === 0) {
      return this.finishFaint();
    }
    if (this.timeMinutesValue >= this.balance.dayMinutes) {
      return this.commitMorning()
        ? this.done(RejectReason.DayEnded, false)
        : this.reject(RejectReason.SaveFailed);
    }
    return this.done(RejectReason.None, true);
  }

  private useLivestockCell(site: PlacedBuilding, cell: Cell): CommandResult {
    const held = this.heldDef;
    const place = held === null ? null : findBehavior(held, "placeable");
    if (place?.kind === "animal") {
      return this.placeAnimal(site, place.home);
    }
    if (held !== null && findBehavior(held, "feed") !== null && cell.x === 0 && cell.y === 0) {
      return this.depositHay(site);
    }
    const residents = this.animals.filter((animal) => animal.home === site.id);
    const animal = cell.y === 1 ? residents[cell.x] : undefined;
    if (animal === undefined) {
      return this.reject(RejectReason.BadCell);
    }
    if (animal.productId !== null) {
      if (!this.give(animal.productId, 1, animal.productQuality)) {
        return this.reject(RejectReason.InventoryFull);
      }
      animal.productId = null;
      animal.productQuality = "normal";
      this.touch();
      return this.done(RejectReason.None, true);
    }
    if (animal.pettedToday) {
      return this.reject(RejectReason.BadCell);
    }
    animal.friendship = Math.min(1000, animal.friendship + 15);
    animal.mood = Math.min(255, animal.mood + 32);
    animal.pettedToday = true;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  private placeAnimal(site: PlacedBuilding, requiredHome: string): CommandResult {
    const held = this.heldDef;
    if (held === null) {
      return this.reject(RejectReason.BadCell);
    }
    const kind = findAnimalKind(held.id);
    if (kind?.home !== site.kind || requiredHome !== site.kind) {
      return this.reject(RejectReason.BadCell);
    }
    if (this.animalCount(site.id) >= BUILDING_CAPACITY) {
      return this.reject(RejectReason.BuildingFull);
    }
    if (!this.inventory.tryRemoveFromSlot(this.selectedSlotValue, 1)) {
      return this.reject(RejectReason.MissingItem);
    }
    this.animals.push({
      id: `animal-${this.animalSeq}`,
      kind: kind.id,
      home: site.id,
      friendship: 0,
      mood: 128,
      ageDays: 0,
      daysSinceProduce: 0,
      pettedToday: false,
      productId: null,
      productQuality: "normal",
    });
    this.animalSeq += 1;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  private depositHay(site: PlacedBuilding): CommandResult {
    const slot = this.inventory.slot(this.selectedSlotValue);
    if (slot === null) {
      return this.reject(RejectReason.MissingItem);
    }
    const room = HAY_CAPACITY - site.hay;
    if (room <= 0) {
      return this.reject(RejectReason.BuildingFull);
    }
    const moved = Math.min(room, slot.count);
    this.inventory.tryRemoveFromSlot(this.selectedSlotValue, moved);
    site.hay += moved;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  private advancedSites(hay: Readonly<Record<string, number>>): SaveBuildingDto[] {
    return this.sites.map((site) => {
      const progressed = advanceOvernight(
        { stage: site.stage, daysRemaining: site.daysRemaining },
        site.buildDays,
      );
      const plots =
        site.kind === "greenhouse"
          ? this.growPlots(site.plots)
          : site.plots.map((plot) => ({ ...plot }));
      return this.writeSite({
        ...site,
        stage: progressed.stage,
        daysRemaining: progressed.daysRemaining,
        hay: hay[site.id] ?? site.hay,
        plots,
      });
    });
  }

  private growPlots(plots: readonly InteriorPlot[]): InteriorPlot[] {
    const next = plots.map((plot) => {
      const copy = { ...plot, watered: false };
      const crop = copy.hasCrop ? this.catalogData.findCrop(copy.cropId) : null;
      if (crop !== null && plot.watered) {
        if (copy.growth < crop.growthDays) {
          copy.growth += 1;
        } else if (copy.regrowLeft > 0) {
          copy.regrowLeft -= 1;
        }
      }
      return copy;
    });
    const watered = new Set<number>();
    next.forEach((plot, index) => {
      if (plot.sprinkler === null) {
        return;
      }
      const def = this.catalogData.find(plot.sprinkler);
      const place = def !== null ? findBehavior(def, "placeable") : null;
      const tier = parseSprinklerTier(place?.home ?? "");
      if (tier === null) {
        return;
      }
      const origin = { x: index % 3, y: Math.floor(index / 3) };
      for (const offset of sprinklerOffsets(tier)) {
        const x = origin.x + offset.x;
        const y = origin.y + offset.y;
        if (x >= 0 && y >= 0 && x <= 2 && y <= 2) {
          watered.add(y * 3 + x);
        }
      }
    });
    return next.map((plot, index) =>
      plot.tilled && watered.has(index) ? { ...plot, watered: true } : plot,
    );
  }

  private writeSite(site: PlacedBuilding): SaveBuildingDto {
    const plots: SavePlotDto[] = site.plots.map((plot, index) => ({
      x: index % 3,
      y: Math.floor(index / 3),
      tilled: plot.tilled,
      watered: plot.watered,
      hasCrop: plot.hasCrop,
      growth: plot.growth,
      cropId: plot.cropId.length === 0 ? null : plot.cropId,
      regrowLeft: plot.regrowLeft,
      sprinkler: plot.sprinkler,
    }));
    return {
      id: site.id,
      kind: site.kind,
      anchorX: site.anchor.x,
      anchorY: site.anchor.y,
      stage: site.stage,
      daysRemaining: site.daysRemaining,
      price: site.price,
      buildDays: site.buildDays,
      hay: site.hay,
      plots,
      job: site.job,
      jobAnchorX: site.jobAnchor?.x ?? null,
      jobAnchorY: site.jobAnchor?.y ?? null,
      jobPrice: site.jobPrice,
    };
  }

  private restoreSites(dto: SaveDto): void {
    if (dto.version < 6) {
      this.sites = [];
      this.animals = [];
      this.siteSeq = 1;
      this.animalSeq = 1;
      return;
    }
    const sites: PlacedBuilding[] = [];
    for (const raw of dto.buildings ?? []) {
      if (raw.kind !== "coop" && raw.kind !== "barn" && raw.kind !== "greenhouse") {
        continue;
      }
      if (raw.stage !== "ordered" && raw.stage !== "construction" && raw.stage !== "built") {
        continue;
      }
      const plots: InteriorPlot[] = raw.kind === "greenhouse" ? emptyPlots("greenhouse") : [];
      for (const plot of raw.plots) {
        const target = plotAt(plots, { x: plot.x, y: plot.y });
        if (target === null) {
          continue;
        }
        target.tilled = plot.tilled;
        target.watered = plot.watered;
        target.hasCrop = plot.hasCrop;
        target.growth = plot.growth;
        target.cropId = plot.cropId ?? "";
        target.regrowLeft = plot.regrowLeft ?? 0;
        target.sprinkler = plot.sprinkler ?? null;
      }
      sites.push(this.readPlaced(raw, plots));
    }
    this.sites = sites;
    this.siteSeq = sites.reduce((max, site) => {
      const parsed = Number.parseInt(site.id.replace("b-", ""), 10);
      return Number.isFinite(parsed) ? Math.max(max, parsed + 1) : max;
    }, 1);
    this.animals = (dto.animals ?? [])
      .filter((animal) => sites.some((site) => site.id === animal.home))
      .map((animal) => ({ ...animal }));
  }

  private legacyGreenhouse(dto: SaveDto, x: number, y: number): boolean {
    return dto.version < 6 && x >= 12 && x <= 14 && y >= 10 && y <= 12;
  }

  private cropRules(crop: CropDef): CropRules {
    return {
      seasons: seasonsOrAll(crop.seasons),
      growthDays: crop.growthDays,
      regrowDays: crop.regrowDays,
      minYield: crop.minYield,
      extraChance: crop.extraChance,
      greenhouseOnly: crop.greenhouseOnly,
    };
  }

  private harvestAmount(crop: CropDef): number {
    return crop.extraChance > 0 && this.random01() < crop.extraChance
      ? crop.minYield + 1
      : crop.minYield;
  }

  private isGreenhouse(tile: Tile): boolean {
    return tile.terrain === Terrain.Greenhouse;
  }

  private isFarmSoil(tile: Tile): boolean {
    return tile.terrain === Terrain.Soil || tile.terrain === Terrain.Greenhouse;
  }

  private terrainMatches(actual: Terrain, expected: Terrain): boolean {
    if (expected === Terrain.Soil) {
      return actual === Terrain.Soil || actual === Terrain.Greenhouse;
    }
    return actual === expected;
  }

  private growOvernight(tile: SaveTileDto, nextDay: number, seasonChanged: boolean): SaveTileDto {
    const terrain = this.rawTile(tile.x, tile.y)?.terrain ?? Terrain.Tree;
    const greenhouse = terrain === Terrain.Greenhouse;
    const farm = terrain === Terrain.Soil || greenhouse;
    let growth = tile.growth;
    let hasCrop = tile.hasCrop;
    let cropId = tile.cropId ?? "";
    let regrowLeft = tile.regrowLeft ?? 0;
    if (hasCrop && cropId.length === 0) {
      cropId = "taro";
    }
    const crop = hasCrop ? this.catalogData.findCrop(cropId) : null;
    if (farm && crop !== null && tile.watered) {
      if (growth < crop.growthDays) {
        growth += 1;
      } else if (regrowLeft > 0) {
        regrowLeft -= 1;
      }
    }
    if (
      farm &&
      crop !== null &&
      seasonChanged &&
      !cropSurvives(this.cropRules(crop), nextDay, greenhouse)
    ) {
      hasCrop = false;
      growth = 0;
      cropId = "";
      regrowLeft = 0;
    }
    let fruit = tile.fruit;
    if (terrain === Terrain.Bush && !fruit && nextDay >= tile.fruitReadyDay) {
      fruit = true;
    }
    return {
      x: tile.x,
      y: tile.y,
      tilled: tile.tilled,
      watered: false,
      hasCrop,
      growth,
      cropId: cropId.length === 0 ? null : cropId,
      fruit,
      fruitReadyDay: tile.fruitReadyDay,
      regrowLeft,
      sprinkler: tile.sprinkler ?? null,
    };
  }

  private sprinkle(cells: readonly SaveTileDto[]): SaveTileDto[] {
    const watered = new Set<string>();
    for (const tile of cells) {
      if (tile.sprinkler === undefined || tile.sprinkler === null || tile.sprinkler.length === 0) {
        continue;
      }
      const def = this.catalogData.find(tile.sprinkler);
      const place = def !== null ? findBehavior(def, "placeable") : null;
      const tier = parseSprinklerTier(place?.home ?? "");
      if (tier === null) {
        continue;
      }
      for (const offset of sprinklerOffsets(tier)) {
        watered.add(`${tile.x + offset.x},${tile.y + offset.y}`);
      }
    }
    return cells.map((tile) => {
      const terrain = this.rawTile(tile.x, tile.y)?.terrain;
      const farm = terrain === Terrain.Soil || terrain === Terrain.Greenhouse;
      if (!farm || !tile.tilled || !watered.has(`${tile.x},${tile.y}`)) {
        return tile;
      }
      return { ...tile, watered: true };
    });
  }

  private restoreInventory(dto: SaveDto): void {
    if (dto.version >= 2) {
      let capacity = this.inventory.baseSlots;
      if (dto.equippedPack !== null && dto.equippedPack.length > 0) {
        const pack = this.catalogData.find(dto.equippedPack);
        const bonus = pack !== null ? findBehavior(pack, "backpack") : null;
        if (bonus !== null) {
          capacity = Math.max(capacity, bonus.slots);
        }
      }
      this.inventory.load(dto.slots, dto.equippedPack, capacity);
      return;
    }

    for (const [key, value] of dto.inventory) {
      const id =
        key === "Fruit"
          ? "fruit"
          : key === "Fish"
            ? "fish"
            : key === "TaroSeed"
              ? "taro_seed"
              : key === "Taro"
                ? "taro"
                : key;
      const def = this.catalogData.find(id);
      if (def === null) {
        continue;
      }
      this.inventory.tryRemove(id, this.inventory.count(id));
      this.inventory.tryAdd(id, value, def.maxStack);
    }
  }

  private get playerCell(): Cell {
    return { x: Math.floor(this.poseValue.x), y: Math.floor(this.poseValue.z) };
  }

  private inReach(cell: Cell): boolean {
    const player = this.playerCell;
    return Math.max(Math.abs(cell.x - player.x), Math.abs(cell.y - player.y)) <= 1;
  }

  private rawTile(x: number, y: number): Tile | null {
    if (x < 0 || x >= SimWorld.width || y < 0 || y >= SimWorld.height) {
      return null;
    }
    return this.tiles[x]?.[y] ?? null;
  }

  private tileAt(cell: Cell): Tile {
    return (
      this.rawTile(cell.x, cell.y) ?? {
        terrain: Terrain.Tree,
        tilled: false,
        watered: false,
        hasCrop: false,
        growth: 0,
        cropId: "",
        fruit: false,
        fruitReadyDay: 1,
        regrowLeft: 0,
        sprinkler: null,
      }
    );
  }

  private touch(): void {
    this.revisionValue += 1;
    this.tryDeliverPendingRod();
  }
}

export class SimDebug {
  private readonly world: SimWorld;

  constructor(world: SimWorld) {
    this.world = world;
  }

  public setStamina(value: number): void {
    this.world.debugSetStamina(value);
  }

  public addGold(delta: number): void {
    this.world.debugAddGold(delta);
  }

  public giveItem(item: string, count: number): boolean {
    return this.world.debugGive(item, count);
  }

  public equipPack(item: string): boolean {
    return this.world.equipPack(item);
  }

  public fillStamina(): void {
    this.world.debugFill();
  }

  public addHours(hours: number): void {
    this.world.debugAddHours(hours);
  }

  public jumpToNextMerchantDay(): void {
    this.world.debugJump();
  }

  public sleepNow(): CommandResult {
    return this.world.debugSleep();
  }

  public waterAll(): void {
    this.world.debugWaterAll();
  }

  public setDay(day: number): void {
    this.world.debugSetDay(day);
  }

  public fillCan(): void {
    this.world.debugSetWatering(this.world.wateringCapacity);
  }

  public addHay(buildingId: string, count: number): void {
    this.world.debugAddHay(buildingId, count);
  }

  public placeBuilding(kind: BuildingKind, anchor: Cell): CommandResult {
    return this.world.debugPlaceBuilding(kind, anchor);
  }

  public growAllCrops(): void {
    this.world.debugGrow();
  }

  public setOpeningSeen(value: boolean): void {
    this.world.debugSetOpeningSeen(value);
  }

  public setQuestTill(value: boolean): void {
    this.world.debugSetQuestTill(value);
  }

  public setQuestPlant(value: boolean): void {
    this.world.debugSetQuestPlant(value);
  }

  public setQuestWater(value: boolean): void {
    this.world.debugSetQuestWater(value);
  }

  public setQuestDone(value: boolean): void {
    this.world.debugSetQuestDone(value);
  }

  public setRodGift(state: RodGiftState): void {
    this.world.debugSetRodGift(state);
  }

  public replayOpening(): void {
    this.world.debugReplayOpening();
  }

  public completeQuest(): void {
    this.world.debugSetQuestDone(true);
  }

  public resetQuest(): void {
    this.world.debugSetQuestDone(false);
  }

  public presetAxeShop(): void {
    this.world.debugPresetAxeShop();
  }

  public smashRock(cell: Cell): boolean {
    return this.world.debugSmashRock(cell);
  }

  public placeShell(cell: Cell, itemId: string): boolean {
    return this.world.debugPlaceShell(cell, itemId);
  }

  public clearShells(): void {
    this.world.debugClearShells();
  }

  public refreshShells(): void {
    this.world.debugRefreshShells();
  }

  public setRestTold(value: boolean): void {
    this.world.debugSetRestTold(value);
  }

  public setFaintHintSeen(value: boolean): void {
    this.world.debugSetFaintHintSeen(value);
  }

  public setOpeningStay(value: boolean): void {
    this.world.debugSetOpeningStay(value);
  }

  public setIndoors(value: boolean): void {
    this.world.debugSetIndoors(value);
  }

  public placeHouse(anchor: Cell): CommandResult {
    return this.world.debugPlaceHouse(anchor);
  }

  public finishBuildingJob(id: string): CommandResult {
    return this.world.debugFinishJob(id);
  }
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function reasonKey(reason: RejectReason): string {
  switch (reason) {
    case RejectReason.NotEnoughStamina:
      return "notEnoughStamina";
    case RejectReason.BadCell:
      return "badCell";
    case RejectReason.MissingSeed:
      return "missingSeed";
    case RejectReason.NoCrop:
      return "noCrop";
    case RejectReason.NotMature:
      return "notMature";
    case RejectReason.MerchantAbsent:
      return "merchantAbsent";
    case RejectReason.NotEnoughGold:
      return "notEnoughGold";
    case RejectReason.MissingItem:
      return "missingItem";
    case RejectReason.InventoryFull:
      return "inventoryFull";
    case RejectReason.AlreadyFishing:
      return "alreadyFishing";
    case RejectReason.DayEnded:
      return "dayEnded";
    case RejectReason.SaveFailed:
      return "saveFailed";
    case RejectReason.EmptyCan:
      return "emptyCan";
    case RejectReason.OutOfSeason:
      return "outOfSeason";
    case RejectReason.BuildingFull:
      return "buildingFull";
    case RejectReason.NotUnlocked:
      return "notUnlocked";
    case RejectReason.IllegalSite:
      return "illegalSite";
    case RejectReason.UnderConstruction:
      return "underConstruction";
    case RejectReason.None:
      return "";
  }
}

function parseSaveDto(raw: unknown): SaveDto {
  if (!isRecord(raw)) {
    throw new Error("Empty or non-object save.");
  }
  const version = requireInt(raw, "version", "save");
  const rawSlots = raw["slots"] !== undefined ? readArray(raw, "slots", "save") : [];
  const slots: (SaveSlotDto | null)[] = rawSlots.map((entry) => {
    if (entry === null) {
      return null;
    }
    if (!isRecord(entry)) {
      throw new Error("Invalid save slot.");
    }
    const quality = parseQuality(readString(entry, "quality"));
    return quality === "normal"
      ? { id: readString(entry, "id"), count: readInt(entry, "count") }
      : { id: readString(entry, "id"), count: readInt(entry, "count"), quality };
  });

  const rawCells = raw["cells"] !== undefined ? readArray(raw, "cells", "save") : [];
  const cells: SaveTileDto[] = rawCells.map((entry) => {
    if (!isRecord(entry)) {
      throw new Error("Invalid save cell.");
    }
    return {
      x: requireInt(entry, "x", "save cell"),
      y: requireInt(entry, "y", "save cell"),
      tilled: readBoolean(entry, "tilled"),
      watered: readBoolean(entry, "watered"),
      hasCrop: readBoolean(entry, "hasCrop"),
      growth: readInt(entry, "growth"),
      cropId: readOptionalString(entry, "cropId"),
      fruit: readBoolean(entry, "fruit"),
      fruitReadyDay: readInt(entry, "fruitReadyDay", 1),
      regrowLeft: readInt(entry, "regrowLeft"),
      sprinkler: readOptionalString(entry, "sprinkler"),
    };
  });

  const dto: SaveDto = {
    version,
    day: readInt(raw, "day", 1),
    timeMinutes: readInt(raw, "timeMinutes"),
    stamina: readInt(raw, "stamina"),
    gold: readInt(raw, "gold"),
    introSeen: readBoolean(raw, "introSeen"),
    openingSeen: readBoolean(raw, "openingSeen"),
    questTill: readBoolean(raw, "questTill"),
    questPlant: readBoolean(raw, "questPlant"),
    questWater: readBoolean(raw, "questWater"),
    questDone: readBoolean(raw, "questDone"),
    rodGift: readString(raw, "rodGift"),
    restTold: readBoolean(raw, "restTold"),
    openingStay: readBoolean(raw, "openingStay"),
    faintHintSeen: readBoolean(raw, "faintHintSeen"),
    indoors: readBoolean(raw, "indoors"),
    location: readString(raw, "location", readBoolean(raw, "indoors") ? "tent" : "outdoors"),
    selectedSlot: readInt(raw, "selectedSlot"),
    equippedPack: readOptionalString(raw, "equippedPack"),
    poseX: readNumber(raw, "poseX"),
    poseZ: readNumber(raw, "poseZ"),
    poseYaw: readNumber(raw, "poseYaw"),
    inventory: readIntMap(raw, "inventory"),
    slots,
    cells,
  };
  if (raw["wateringCharges"] !== undefined) {
    dto.wateringCharges = readInt(raw, "wateringCharges");
  }
  if (raw["hayCoop"] !== undefined) {
    dto.hayCoop = readInt(raw, "hayCoop");
  }
  if (raw["hayBarn"] !== undefined) {
    dto.hayBarn = readInt(raw, "hayBarn");
  }
  const animals = parseAnimals(raw["animals"]);
  if (animals !== undefined) {
    dto.animals = animals;
  }
  const shipping = parseGoods(raw["shipping"]);
  if (shipping !== undefined) {
    dto.shipping = shipping;
  }
  const buildings = parseBuildingsSave(raw["buildings"]);
  if (buildings !== undefined) {
    dto.buildings = buildings;
  }
  if (isRecord(raw["home"])) {
    const plotsRaw = Array.isArray(raw["home"]["plots"]) ? raw["home"]["plots"] : [];
    const plots: SavePlotDto[] = [];
    for (const plot of plotsRaw) {
      if (!isRecord(plot)) {
        continue;
      }
      plots.push({
        x: readInt(plot, "x"),
        y: readInt(plot, "y"),
        tilled: readBoolean(plot, "tilled"),
        watered: readBoolean(plot, "watered"),
        hasCrop: readBoolean(plot, "hasCrop"),
        growth: readInt(plot, "growth"),
        cropId: readOptionalString(plot, "cropId"),
        regrowLeft: readInt(plot, "regrowLeft"),
        sprinkler: readOptionalString(plot, "sprinkler"),
      });
    }
    dto.home = readSavedBuilding(raw["home"], plots);
  }
  if (Array.isArray(raw["furniture"])) {
    const furniture: SaveFurnitureDto[] = [];
    for (const piece of raw["furniture"]) {
      if (!isRecord(piece)) {
        continue;
      }
      furniture.push({
        buildingId: readString(piece, "buildingId"),
        plane: readString(piece, "plane"),
        x: readInt(piece, "x"),
        y: readInt(piece, "y"),
        itemId: readString(piece, "itemId"),
      });
    }
    dto.furniture = furniture;
  }
  if (Array.isArray(raw["rocks"])) {
    const rocks: Cell[] = [];
    for (const entry of raw["rocks"]) {
      if (!isRecord(entry)) {
        continue;
      }
      rocks.push({ x: readInt(entry, "x"), y: readInt(entry, "y") });
    }
    dto.rocks = rocks;
  }
  if (Array.isArray(raw["shells"])) {
    const shells: SaveShellDto[] = [];
    for (const entry of raw["shells"]) {
      if (!isRecord(entry)) {
        continue;
      }
      shells.push({
        x: readInt(entry, "x"),
        y: readInt(entry, "y"),
        itemId: readString(entry, "itemId"),
      });
    }
    dto.shells = shells;
  }
  return dto;
}

function parseBuildingsSave(raw: unknown): SaveDto["buildings"] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const buildings: NonNullable<SaveDto["buildings"]>[number][] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) {
      continue;
    }
    const plotsRaw = Array.isArray(entry["plots"]) ? entry["plots"] : [];
    const plots: SavePlotDto[] = [];
    for (const plot of plotsRaw) {
      if (!isRecord(plot)) {
        continue;
      }
      plots.push({
        x: readInt(plot, "x"),
        y: readInt(plot, "y"),
        tilled: readBoolean(plot, "tilled"),
        watered: readBoolean(plot, "watered"),
        hasCrop: readBoolean(plot, "hasCrop"),
        growth: readInt(plot, "growth"),
        cropId: readOptionalString(plot, "cropId"),
        regrowLeft: readInt(plot, "regrowLeft"),
        sprinkler: readOptionalString(plot, "sprinkler"),
      });
    }
    buildings.push(readSavedBuilding(entry, plots));
  }
  return buildings;
}

function readSavedBuilding(
  entry: Record<string, unknown>,
  plots: SavePlotDto[],
): NonNullable<SaveDto["buildings"]>[number] {
  const anchorX = typeof entry["jobAnchorX"] === "number" ? readInt(entry, "jobAnchorX") : null;
  const anchorY = typeof entry["jobAnchorY"] === "number" ? readInt(entry, "jobAnchorY") : null;
  return {
    id: readString(entry, "id"),
    kind: readString(entry, "kind"),
    anchorX: readInt(entry, "anchorX"),
    anchorY: readInt(entry, "anchorY"),
    stage: readString(entry, "stage"),
    daysRemaining: readInt(entry, "daysRemaining"),
    price: readInt(entry, "price"),
    buildDays: readInt(entry, "buildDays"),
    hay: readInt(entry, "hay"),
    plots,
    job: readString(entry, "job", "none"),
    jobAnchorX: anchorX,
    jobAnchorY: anchorY,
    jobPrice: readInt(entry, "jobPrice"),
  };
}

function parseAnimals(raw: unknown): SaveDto["animals"] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const animals: NonNullable<SaveDto["animals"]>[number][] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) {
      continue;
    }
    const home = readString(entry, "home");
    if (home.length === 0) {
      continue;
    }
    animals.push({
      id: readString(entry, "id"),
      kind: readString(entry, "kind"),
      home,
      friendship: readInt(entry, "friendship"),
      mood: readInt(entry, "mood", 128),
      ageDays: readInt(entry, "ageDays"),
      daysSinceProduce: readInt(entry, "daysSinceProduce"),
      pettedToday: readBoolean(entry, "pettedToday"),
      productId: readOptionalString(entry, "productId"),
      productQuality: parseQuality(readString(entry, "productQuality")),
    });
  }
  return animals;
}

function parseGoods(raw: unknown): SaveDto["shipping"] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const goods: NonNullable<SaveDto["shipping"]>[number][] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) {
      continue;
    }
    goods.push({
      id: readString(entry, "id"),
      count: readInt(entry, "count"),
      quality: parseQuality(readString(entry, "quality")),
    });
  }
  return goods;
}

function serializeSaveDto(dto: SaveDto): string {
  const inventoryRecord: Record<string, number> = {};
  for (const [k, v] of dto.inventory) {
    inventoryRecord[k] = v;
  }
  return JSON.stringify(
    {
      version: dto.version,
      day: dto.day,
      timeMinutes: dto.timeMinutes,
      stamina: dto.stamina,
      gold: dto.gold,
      introSeen: dto.introSeen,
      openingSeen: dto.openingSeen,
      questTill: dto.questTill,
      questPlant: dto.questPlant,
      questWater: dto.questWater,
      questDone: dto.questDone,
      rodGift: dto.rodGift,
      restTold: dto.restTold,
      openingStay: dto.openingStay,
      faintHintSeen: dto.faintHintSeen,
      indoors: dto.indoors,
      location: dto.location ?? (dto.indoors ? "tent" : "outdoors"),
      selectedSlot: dto.selectedSlot,
      equippedPack: dto.equippedPack,
      poseX: dto.poseX,
      poseZ: dto.poseZ,
      poseYaw: dto.poseYaw,
      inventory: inventoryRecord,
      slots: dto.slots,
      cells: dto.cells,
      wateringCharges: dto.wateringCharges ?? 0,
      hayCoop: dto.hayCoop ?? 0,
      hayBarn: dto.hayBarn ?? 0,
      animals: dto.animals ?? [],
      shipping: dto.shipping ?? [],
      buildings: dto.buildings ?? [],
      ...(dto.home !== undefined ? { home: dto.home } : {}),
      furniture: dto.furniture ?? [],
      rocks: dto.rocks ?? [],
      shells: dto.shells ?? [],
    },
    null,
    2,
  );
}
