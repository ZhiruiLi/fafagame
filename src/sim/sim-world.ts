import {
  advanceClock as runAdvanceClock,
  commitMorning as runCommitMorning,
  runTimedAction,
} from "./action-runner.js";
import { parseBalance, parseGameText, type CostTable, type GameText } from "./balance.js";
import {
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
  type BuildingKind,
  type InteriorPlot,
  type PlacedBuilding,
} from "./buildings.js";
import {
  DialogueBook,
  HINT_PLANT_DIALOGUE_ID,
  HINT_TILL_DIALOGUE_ID,
  HINT_WATER_DIALOGUE_ID,
  OPENING_DIALOGUE_ID,
  REST_DIALOGUE_ID,
  ROD_DIALOGUE_ID,
  SHOP_DIALOGUE_ID,
  type AutoDialogue,
  type DialogueScript,
  type ShopOffer,
} from "./dialogue-flow.js";
import {
  BUILDING_CAPACITY,
  HAY_CAPACITY,
  canPlantCrop,
  dayOfSeason,
  daysUntilNextMerchant,
  findAnimalKind,
  isMerchantDay,
  qualityPrice,
  seasonOf,
  seasonsOrAll,
  stepDir,
  toolFootprint,
  type BarnAnimal,
  type CropRules,
} from "./farm-rules.js";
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
  BOAT_CELL,
  BUSHES,
  FISHING_CELL,
  MAP_HEIGHT,
  MAP_WIDTH,
  SHIPPING_CELL,
  TENT_CELL,
  TENT_DOOR_FRONT,
  createEmptyTile,
  inReach as cellsInReach,
  orthogonalNeighbors,
  rawTileAt,
  terrainWalkable,
} from "./island-map.js";
import {
  ItemCatalog,
  findBehavior,
  stackQuality,
  type CropDef,
  type Inventory,
  type ItemDef,
  type ItemStack,
} from "./items.js";
import { assertRockConstraints, parseRockLayout } from "./rocks.js";
import {
  captureSave,
  isSupportedSaveVersion,
  loadSaveIntoWorld,
  parseSaveDto,
  serializeSaveDto,
} from "./save-codec.js";
import {
  eligibleSandCells,
  isEligibleSand,
  refreshBeachShells,
  type BeachShell,
} from "./shells.js";
import { parseShopOffers } from "./shop-offers.js";
import {
  CommandResult,
  RejectReason,
  RodGiftState,
  Terrain,
  areaKindOf,
  sameCell,
  type AreaKind,
  type Cell,
  type ItemQuality,
  type Pose,
  type SaveStorage,
  type Tile,
} from "./types.js";
import {
  createInitialState,
  type ContentBundle,
  type WorldContext,
  type WorldState,
} from "./world-state.js";

export type { ContentBundle } from "./world-state.js";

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
  public static readonly width = MAP_WIDTH;
  public static readonly height = MAP_HEIGHT;
  public static readonly fishingCell: Cell = FISHING_CELL;
  public static readonly boatCell: Cell = BOAT_CELL;
  public static readonly tentCell: Cell = TENT_CELL;
  public static readonly bushes: readonly Cell[] = BUSHES;
  public static readonly shippingCell: Cell = SHIPPING_CELL;
  public static readonly tentDoorFront: Cell = TENT_DOOR_FRONT;

  public static readonly openingDialogueId = OPENING_DIALOGUE_ID;
  public static readonly rodDialogueId = ROD_DIALOGUE_ID;
  public static readonly hintTillDialogueId = HINT_TILL_DIALOGUE_ID;
  public static readonly hintPlantDialogueId = HINT_PLANT_DIALOGUE_ID;
  public static readonly hintWaterDialogueId = HINT_WATER_DIALOGUE_ID;
  public static readonly restDialogueId = REST_DIALOGUE_ID;
  public static readonly shopDialogueId = SHOP_DIALOGUE_ID;

  private readonly content: ContentBundle;
  private readonly state: WorldState;
  private readonly ctx: WorldContext;

  public readonly debug: SimDebug;

  private constructor(content: ContentBundle, saveStorage: SaveStorage | null) {
    this.content = content;
    this.state = createInitialState(content, saveStorage);
    this.ctx = {
      state: this.state,
      content: this.content,
      touch: () => {
        this.touch();
      },
      reject: (reason) => this.reject(reason),
      done: (reason, ok) => this.done(reason, ok),
      rawTile: (x, y) => this.rawTile(x, y),
      playerCell: () => this.playerCell,
      inReach: (cell) => this.inReach(cell),
      give: (itemId, count, quality) => this.give(itemId, count, quality),
      canGive: (itemId, count, quality) => this.canGive(itemId, count, quality),
      sellPrice: (itemId) => this.sellPrice(itemId),
      defOf: (kind) => this.defOf(kind),
      interiorOf: (kind) => this.interiorOf(kind),
      reservedCells: (ignoreId) => this.reservedCells(ignoreId),
      merchantPresent: () => this.merchantPresent,
      settleRodAfterDayChange: () => {
        this.settleRodAfterDayChange();
      },
      tryDeliverPendingRod: () => {
        this.tryDeliverPendingRod();
      },
      resolveJobs: () => {
        this.resolveJobs();
      },
    };
    this.debug = new SimDebug(this);
  }

  public static createNew(
    content: ContentBundle,
    saveStorage: SaveStorage | null = null,
  ): SimWorld {
    return new SimWorld(content, saveStorage);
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
      if (!isSupportedSaveVersion(dto.version)) {
        throw new Error("Unsupported save version.");
      }

      const world = SimWorld.createNew(content, storage);
      loadSaveIntoWorld(world.ctx, dto);
      return { world, loadFailed: false };
    } catch {
      return { world: SimWorld.createNew(content, storage), loadFailed: true };
    }
  }

  public bindSaveStorage(storage: SaveStorage | null): void {
    this.state.saveStorage = storage;
  }

  public get day(): number {
    return this.state.day;
  }

  public get timeMinutes(): number {
    return this.state.timeMinutes;
  }

  public get stamina(): number {
    return this.state.stamina;
  }

  public get gold(): number {
    return this.state.gold;
  }

  public get selectedSlot(): number {
    return this.state.selectedSlot;
  }

  public get openingSeen(): boolean {
    return this.state.openingSeen;
  }

  public get introSeen(): boolean {
    return this.state.openingSeen;
  }

  public get isFishing(): boolean {
    return this.state.isFishing;
  }

  public get pose(): Pose {
    return this.state.pose;
  }

  public get revision(): number {
    return this.state.revision;
  }

  public get lastReject(): RejectReason {
    return this.state.lastReject;
  }

  public get hour(): number {
    return 6 + Math.trunc(this.state.timeMinutes / 60);
  }

  public get minute(): number {
    return this.state.timeMinutes % 60;
  }

  public get merchantPresent(): boolean {
    return this.state.openingStay || isMerchantDay(this.state.day);
  }

  public get catalog(): ItemCatalog {
    return this.content.catalog;
  }

  public get bag(): Inventory {
    return this.state.inventory;
  }

  public get hotbarSlots(): number {
    return this.state.inventory.hotbarSlots;
  }

  public get heldStack(): ItemStack | null {
    return this.state.inventory.slot(this.state.selectedSlot);
  }

  public get heldDef(): ItemDef | null {
    const stack = this.heldStack;
    return stack === null ? null : this.content.catalog.find(stack.id);
  }

  public get equippedPackId(): string | null {
    return this.state.inventory.equippedPack;
  }

  public get equippedPackDef(): ItemDef | null {
    const id = this.state.inventory.equippedPack;
    return id === null || id.length === 0 ? null : this.content.catalog.find(id);
  }

  public get questTill(): boolean {
    return this.state.questTill;
  }

  public get questPlant(): boolean {
    return this.state.questPlant;
  }

  public get questWater(): boolean {
    return this.state.questWater;
  }

  public get questDone(): boolean {
    return this.state.questDone;
  }

  public get rodGift(): RodGiftState {
    return this.state.rodGift;
  }

  public get restTold(): boolean {
    return this.state.restTold;
  }

  public get openingStay(): boolean {
    return this.state.openingStay;
  }

  public get faintHintSeen(): boolean {
    return this.state.faintHintSeen;
  }

  public get indoors(): boolean {
    return this.state.placeId !== "outdoors";
  }

  public get areaKind(): AreaKind {
    return areaKindOf(this.state.placeId);
  }

  public get location(): string {
    return this.state.placeId;
  }

  public get buildings(): readonly PlacedBuilding[] {
    return this.state.sites.map((site) => this.copySite(site));
  }

  public get home(): PlacedBuilding {
    return this.copySite(this.state.homeSite);
  }

  public shippingCell(): Cell {
    const def = this.defOf(this.state.homeSite.kind);
    return def === null
      ? { ...SimWorld.shippingCell }
      : shippingCellFor(def, this.state.homeSite.anchor);
  }

  public isShippingCell(cell: Cell): boolean {
    return sameCell(cell, this.shippingCell());
  }

  public interiorOf(kind: BuildingKind): InteriorGrid | null {
    return this.content.interiors.find((grid) => grid.id === kind) ?? null;
  }

  public furnitureIn(buildingId: string): readonly PlacedFurniture[] {
    return this.state.furniture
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
    return this.state.rodGift === RodGiftState.Delivered;
  }

  public get weekday(): number {
    return (this.state.day - 1) % 7;
  }

  public get weekdayLabel(): string {
    return this.content.text.weekdays.length === 7
      ? (this.content.text.weekdays[this.weekday] ?? "")
      : "";
  }

  public get seasonId(): string {
    return seasonOf(this.state.day);
  }

  public get seasonLabel(): string {
    const labels = this.content.text.seasons;
    const index = ["spring", "summer", "fall", "winter"].indexOf(this.seasonId);
    return labels[index] ?? this.seasonId;
  }

  public get dayOfSeason(): number {
    return dayOfSeason(this.state.day);
  }

  public get wateringLeft(): number {
    return this.state.wateringCharges;
  }

  public get wateringCapacity(): number {
    const held = this.heldDef;
    const tool = held === null ? null : findBehavior(held, "tool");
    if (tool?.action !== "water" || tool.capacity <= 0) {
      return 40;
    }
    return tool.capacity;
  }

  public get axeOffered(): boolean {
    return this.merchantPresent && this.state.day >= 8 && this.state.gold >= 100;
  }

  public get hammerOffered(): boolean {
    return this.offerAllows("hammer");
  }

  public canBuyMore(itemId: string): boolean {
    return itemId !== "hammer" || this.count("hammer") < 1;
  }

  public rockCells(): readonly Cell[] {
    return this.content.rocks.filter((cell) => this.terrainAt(cell) === Terrain.Rock);
  }

  public smashedRockCells(): readonly Cell[] {
    return this.content.rocks.filter((cell) => this.terrainAt(cell) === Terrain.Soil);
  }

  public get beachShells(): readonly BeachShell[] {
    return this.state.shells.map((shell) => ({ ...shell }));
  }

  public shellAt(cell: Cell): string | null {
    const found = this.state.shells.find((shell) => shell.x === cell.x && shell.y === cell.y);
    return found === undefined ? null : found.itemId;
  }

  public eligibleSandCount(): number {
    return eligibleSandCells(this.state.shells, this.content.balance.shells.spacing).length;
  }

  public get staminaMax(): number {
    return this.content.balance.staminaMax;
  }

  public get taroGrowthDays(): number {
    return this.content.catalog.requireCrop("taro").growthDays;
  }

  public get costs(): CostTable {
    return this.content.balance.staminaCost;
  }

  public get nextMerchantDay(): number {
    return this.state.day + daysUntilNextMerchant(this.state.day);
  }

  public get text(): GameText {
    return this.content.text;
  }

  public syncPose(pose: Pose): void {
    this.state.pose = pose;
  }

  public describe(reason: RejectReason): string {
    if (reason === RejectReason.None) {
      return "";
    }
    return this.content.text.reasons.get(reasonKey(reason)) ?? reason;
  }

  public count(item: string): number {
    return this.state.inventory.count(item);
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
    if (this.isShippingCell(cell) || this.siteBlocks(cell)) {
      return false;
    }
    return terrainWalkable(this.state.tiles, cell, this.merchantPresent);
  }

  public sellPrice(item: string): number {
    const def = this.content.catalog.find(item);
    const sell = def !== null ? findBehavior(def, "sellable") : null;
    return sell !== null ? sell.price : 0;
  }

  public buyPrice(item: string): number {
    const def = this.content.catalog.find(item);
    const buy = def !== null ? findBehavior(def, "buyable") : null;
    return buy !== null ? buy.price : 0;
  }

  public takeAutoDialogue(): AutoDialogue | null {
    if (this.state.replayOpening || !this.state.openingSeen) {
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
      if (this.state.replayOpening) {
        this.state.replayOpening = false;
        this.touch();
        return true;
      }
      for (const action of this.content.dialogues.find(OPENING_DIALOGUE_ID).onComplete) {
        if (action.type === "give" && action.count > 0) {
          this.give(action.id, action.count);
        }
      }
      this.state.openingSeen = true;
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
      this.state.rodGift = RodGiftState.Delivered;
      this.touch();
      return true;
    }
    if (id === REST_DIALOGUE_ID) {
      this.state.restTold = true;
      this.touch();
      return true;
    }
    this.touch();
    return true;
  }

  public shopListings(): readonly ShopOffer[] {
    const offers: ShopOffer[] = [];
    for (const def of this.content.catalog.items) {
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
    if (index < 0 || index >= this.state.inventory.hotbarSlots) {
      return this.reject(RejectReason.BadCell);
    }
    this.state.selectedSlot = index;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public activateBagSlot(index: number): CommandResult {
    if (index < 0 || index >= this.state.inventory.capacity) {
      return this.reject(RejectReason.BadCell);
    }
    if (index < this.state.inventory.hotbarSlots) {
      return this.selectSlot(index);
    }
    this.state.inventory.swap(this.state.selectedSlot, index);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public moveSlot(from: number, to: number): CommandResult {
    const { inventory } = this.state;
    if (from < 0 || to < 0 || from >= inventory.capacity || to >= inventory.capacity) {
      return this.reject(RejectReason.BadCell);
    }
    if (inventory.moveOrMerge(from, to, (id) => this.content.catalog.require(id).maxStack)) {
      this.touch();
    }
    return this.done(RejectReason.None, true);
  }

  public moveOneFromSlot(from: number, to: number): CommandResult {
    const { inventory } = this.state;
    if (from < 0 || to < 0 || from >= inventory.capacity || to >= inventory.capacity) {
      return this.reject(RejectReason.BadCell);
    }
    if (inventory.moveOne(from, to, (id) => this.content.catalog.require(id).maxStack)) {
      this.touch();
    }
    return this.done(RejectReason.None, true);
  }

  public quickMoveSlot(slot: number): CommandResult {
    const { inventory } = this.state;
    if (slot < 0 || slot >= inventory.capacity) {
      return this.reject(RejectReason.BadCell);
    }
    if (inventory.quickMove(slot, (id) => this.content.catalog.require(id).maxStack)) {
      this.touch();
    }
    return this.done(RejectReason.None, true);
  }

  public sortBag(): CommandResult {
    this.state.inventory.sort(
      (id) => this.itemSortOrder(id),
      (id) => this.content.catalog.require(id).maxStack,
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
      this.content.balance.staminaCost.till,
      this.content.balance.minuteCost.till,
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
      this.content.balance.staminaCost.plant,
      this.content.balance.minuteCost.plant,
      (tile) => {
        if (!tile.tilled || tile.hasCrop || tile.sprinkler !== null) {
          return false;
        }
        const rules = this.content.catalog.findCrop(crop);
        if (
          rules === null ||
          !canPlantCrop(this.cropRules(rules), this.state.day, this.isGreenhouse(tile))
        ) {
          this.state.lastReject = RejectReason.OutOfSeason;
          return false;
        }
        if (!this.state.inventory.tryRemoveFromSlot(this.state.selectedSlot, 1)) {
          this.state.lastReject = RejectReason.MissingSeed;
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
    if (this.state.wateringCharges <= 0) {
      return this.reject(RejectReason.EmptyCan);
    }
    const tool = this.heldDef !== null ? findBehavior(this.heldDef, "tool") : null;
    const reach = tool?.reach ?? "single";
    const tiles =
      reach === "single" ? [cell] : toolFootprint(cell, stepDir(this.playerCell, cell), reach);
    return this.work(
      cell,
      Terrain.Soil,
      this.content.balance.staminaCost.water,
      this.content.balance.minuteCost.water,
      () => {
        let watered = 0;
        for (const spot of tiles) {
          if (this.state.wateringCharges <= 0) {
            break;
          }
          const tile = this.rawTile(spot.x, spot.y);
          if (tile === null || !this.isFarmSoil(tile) || !tile.tilled || tile.watered) {
            continue;
          }
          tile.watered = true;
          this.state.wateringCharges -= 1;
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
      this.content.balance.staminaCost.harvest,
      this.content.balance.minuteCost.harvest,
      (tile) => {
        if (!tile.hasCrop) {
          this.state.lastReject = RejectReason.NoCrop;
          return false;
        }
        const crop = this.content.catalog.findCrop(tile.cropId.length === 0 ? "taro" : tile.cropId);
        if (crop === null) {
          this.state.lastReject = RejectReason.NoCrop;
          return false;
        }
        if (tile.growth < crop.growthDays || tile.regrowLeft > 0) {
          this.state.lastReject = RejectReason.NotMature;
          return false;
        }
        const amount = this.harvestAmount(crop);
        if (!this.canGive(crop.produce, amount)) {
          this.state.lastReject = RejectReason.InventoryFull;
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
      this.content.balance.staminaCost.forage,
      this.content.balance.minuteCost.forage,
      (tile) => {
        if (!tile.fruit) {
          return false;
        }
        if (!this.canGive(this.content.catalog.bushProduce, 1)) {
          this.state.lastReject = RejectReason.InventoryFull;
          return false;
        }
        tile.fruit = false;
        tile.fruitReadyDay = this.state.day + this.content.balance.fruitRegrowDays;
        this.give(this.content.catalog.bushProduce, 1);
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
      this.content.balance.staminaCost.smash,
      this.content.balance.minuteCost.smash,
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
    let foundIndex = -1;
    let foundShell: BeachShell | undefined;
    return runTimedAction(this.ctx, {
      stamina: this.content.balance.staminaCost.pickShell,
      minutes: this.content.balance.minuteCost.pickShell,
      dayEndOk: true,
      gate: () => {
        if (!this.inReach(cell)) {
          return this.reject(RejectReason.BadCell);
        }
        foundIndex = this.state.shells.findIndex(
          (shell) => shell.x === cell.x && shell.y === cell.y,
        );
        foundShell = foundIndex < 0 ? undefined : this.state.shells[foundIndex];
        return foundShell === undefined ? this.reject(RejectReason.BadCell) : null;
      },
      effect: () => {
        if (foundShell === undefined || foundIndex < 0) {
          return false;
        }
        if (!this.canGive(foundShell.itemId, 1)) {
          this.state.lastReject = RejectReason.InventoryFull;
          return false;
        }
        this.state.shells.splice(foundIndex, 1);
        this.give(foundShell.itemId, 1);
        return true;
      },
    });
  }

  public refillCan(cell: Cell): CommandResult {
    if (!this.holdingTool("water")) {
      return this.reject(RejectReason.BadCell);
    }
    if (this.terrainAt(cell) !== Terrain.Pond || !this.inReach(cell)) {
      return this.reject(RejectReason.BadCell);
    }
    this.state.wateringCharges = this.wateringCapacity;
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
      if (!this.state.inventory.tryRemoveFromSlot(this.state.selectedSlot, 1)) {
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
    const built = this.state.sites
      .filter((site) => site.stage === "built")
      .map((site) => site.kind);
    return this.content.buildings.filter(
      (def) => def.id !== "tent" && def.id !== "house" && isUnlocked(def, this.state.day, built),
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
    if (this.state.gold < def.price) {
      return this.reject(RejectReason.NotEnoughGold);
    }
    this.state.gold -= def.price;
    this.state.sites.push(this.makeSite(def, anchor, "ordered", 0));
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public cancelBuilding(id: string): CommandResult {
    const gate = this.atMerchant();
    if (gate !== null) {
      return gate;
    }
    const site = this.state.sites.find((entry) => entry.id === id);
    if (site === undefined || site.stage === "built") {
      return this.reject(RejectReason.BadCell);
    }
    this.state.gold += site.price;
    this.state.sites = this.state.sites.filter((entry) => entry.id !== id);
    this.state.animals = this.state.animals.filter((animal) => animal.home !== id);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public relocateBuilding(id: string, anchor: Cell): CommandResult {
    const gate = this.atMerchant();
    if (gate !== null) {
      return gate;
    }
    const site = this.state.sites.find((entry) => entry.id === id);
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
    if (this.state.homeSite.kind !== "tent" || this.state.homeSite.job !== "none") {
      return this.reject(RejectReason.BadCell);
    }
    const house = this.defOf("house");
    if (house === null) {
      return this.reject(RejectReason.BadCell);
    }
    if (!this.homeSiteFits("house", anchor)) {
      return this.reject(RejectReason.IllegalSite);
    }
    if (this.state.gold < house.price) {
      return this.reject(RejectReason.NotEnoughGold);
    }
    this.state.gold -= house.price;
    this.state.homeSite.job = "upgrade";
    this.state.homeSite.jobAnchor = { ...anchor };
    this.state.homeSite.jobPrice = house.price;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public beginDemolish(id: string): CommandResult {
    const gate = this.merchantOnIsland();
    if (gate !== null) {
      return gate;
    }
    if (id === this.state.homeSite.id) {
      return this.reject(RejectReason.BadCell);
    }
    const site = this.state.sites.find((entry) => entry.id === id);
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
    if (id === this.state.homeSite.id) {
      if (
        this.state.homeSite.job !== "none" ||
        !this.homeSiteFits(this.state.homeSite.kind, anchor)
      ) {
        return this.reject(
          this.state.homeSite.job !== "none" ? RejectReason.BadCell : RejectReason.IllegalSite,
        );
      }
      this.state.homeSite.job = "relocate";
      this.state.homeSite.jobAnchor = { ...anchor };
      this.state.homeSite.jobPrice = 0;
      this.touch();
      return this.done(RejectReason.None, true);
    }
    const site = this.state.sites.find((entry) => entry.id === id);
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
    if (this.state.isFishing) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (id === this.state.homeSite.id) {
      if (this.state.homeSite.job === "none") {
        return this.reject(RejectReason.BadCell);
      }
      if (this.state.homeSite.job === "upgrade") {
        this.state.gold += this.state.homeSite.jobPrice;
      }
      this.state.homeSite.job = "none";
      this.state.homeSite.jobAnchor = null;
      this.state.homeSite.jobPrice = 0;
      this.touch();
      return this.done(RejectReason.None, true);
    }
    const site = this.state.sites.find((entry) => entry.id === id);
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
    const homeSign = this.signMatches(this.state.homeSite, cell);
    if (homeSign) {
      return this.state.homeSite.id;
    }
    for (const site of this.state.sites) {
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
    if (!this.state.inventory.tryRemoveFromSlot(this.state.selectedSlot, 1)) {
      return this.reject(RejectReason.MissingItem);
    }
    this.state.furniture.push({ buildingId: located.id, plane, x, y, itemId: held.itemId });
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public takeFurniture(plane: FurniturePlane, x: number, y: number): CommandResult {
    const located = this.furnitureHost();
    if (located === null || this.heldDef !== null) {
      return this.reject(RejectReason.BadCell);
    }
    const index = this.state.furniture.findIndex(
      (piece) =>
        piece.buildingId === located.id && piece.plane === plane && piece.x === x && piece.y === y,
    );
    const piece = index < 0 ? undefined : this.state.furniture[index];
    if (piece === undefined) {
      return this.reject(RejectReason.BadCell);
    }
    if (!this.give(piece.itemId, 1)) {
      return this.reject(RejectReason.InventoryFull);
    }
    this.state.furniture.splice(index, 1);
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
    this.state.sites.push(this.makeSite(def, anchor, "built", 0));
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public enterBuilding(id: string): CommandResult {
    if (this.state.isFishing || this.state.placeId !== "outdoors") {
      return this.reject(RejectReason.BadCell);
    }
    if (id === "tent") {
      const def = this.defOf(this.state.homeSite.kind);
      if (def === null || !sameCell(this.playerCell, doorCell(def, this.state.homeSite.anchor))) {
        return this.reject(RejectReason.BadCell);
      }
      this.state.placeId = "tent";
      this.touch();
      return this.done(RejectReason.None, true);
    }
    const site = this.state.sites.find((entry) => entry.id === id);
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
    this.state.placeId = site.id;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public exitBuilding(): CommandResult {
    if (this.state.isFishing || this.state.placeId === "outdoors") {
      return this.reject(RejectReason.BadCell);
    }
    this.state.placeId = "outdoors";
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public useInteriorCell(cell: Cell): CommandResult {
    if (this.state.placeId === "tent" || this.state.placeId === "outdoors") {
      return this.reject(RejectReason.BadCell);
    }
    const site = this.state.sites.find((entry) => entry.id === this.state.placeId);
    if (site?.stage !== "built") {
      return this.reject(RejectReason.BadCell);
    }
    if (site.kind === "greenhouse") {
      return this.useGreenhouseCell(site, cell);
    }
    return this.useLivestockCell(site, cell);
  }

  public interiorPlot(cell: Cell): InteriorPlot | null {
    const site = this.state.sites.find((entry) => entry.id === this.state.placeId);
    if (site?.kind !== "greenhouse") {
      return null;
    }
    const plot = plotAt(site.plots, cell);
    return plot === null ? null : { ...plot };
  }

  public animalsAt(buildingId: string): readonly BarnAnimal[] {
    return this.state.animals
      .filter((animal) => animal.home === buildingId)
      .map((animal) => ({ ...animal }));
  }

  public hayIn(buildingId: string): number {
    return this.state.sites.find((site) => site.id === buildingId)?.hay ?? 0;
  }

  public shipHeld(cell: Cell): CommandResult {
    if (!this.isShippingCell(cell) || !this.inReach(cell)) {
      return this.reject(RejectReason.BadCell);
    }
    const slot = this.state.inventory.slot(this.state.selectedSlot);
    if (slot === null || this.sellPrice(slot.id) <= 0) {
      return this.reject(RejectReason.MissingItem);
    }
    const quality = stackQuality(slot);
    const existing = this.state.shipping.find(
      (stack) => stack.id === slot.id && stack.quality === quality,
    );
    if (existing !== undefined) {
      existing.count += slot.count;
    } else {
      this.state.shipping.push({ id: slot.id, count: slot.count, quality });
    }
    this.state.inventory.tryRemoveFromSlot(this.state.selectedSlot, slot.count);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public animalCount(home: string): number {
    return this.state.animals.filter((animal) => animal.home === home).length;
  }

  public hayCount(home: string): number {
    return this.hayIn(home);
  }

  public shipmentCount(): number {
    return this.state.shipping.reduce((sum, stack) => sum + stack.count, 0);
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
    this.state.random01 = rng;
  }

  public debugSetDay(day: number): void {
    this.state.day = Math.max(1, Math.trunc(day));
    this.touch();
  }

  public debugSetWatering(charges: number): void {
    this.state.wateringCharges = Math.max(0, Math.trunc(charges));
    this.touch();
  }

  public debugAddHay(buildingId: string, count: number): void {
    const site = this.state.sites.find((entry) => entry.id === buildingId);
    if (site === undefined) {
      return;
    }
    site.hay = Math.min(HAY_CAPACITY, Math.max(0, site.hay + count));
    this.touch();
  }

  public beginFishing(cell: Cell): CommandResult {
    if (this.state.isFishing) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (!this.holdingTool("fish")) {
      return this.reject(RejectReason.BadCell);
    }
    return runTimedAction(this.ctx, {
      stamina: this.content.balance.staminaCost.fish,
      minutes: this.content.balance.minuteCost.fish,
      dayEndOk: false,
      ignoreDayEndSaveFailure: true,
      gate: () => this.checkCellGate(cell, Terrain.Fishing),
      effect: () => {
        this.state.isFishing = true;
        return true;
      },
      onFaint: () => {
        this.state.isFishing = false;
      },
      onDayEnd: () => {
        this.state.isFishing = false;
      },
    });
  }

  public resolveFishing(hooked: boolean): CommandResult {
    if (!this.state.isFishing) {
      return this.reject(RejectReason.BadCell);
    }
    this.state.isFishing = false;
    if (hooked && !this.give(this.content.catalog.fishProduce, 1)) {
      return this.reject(RejectReason.InventoryFull);
    }
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public eatSlot(slot: number): CommandResult {
    if (this.state.isFishing) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    const stack = this.state.inventory.slot(slot);
    if (stack === null) {
      return this.reject(RejectReason.MissingItem);
    }
    const def = this.content.catalog.find(stack.id);
    const food = def !== null ? findBehavior(def, "food") : null;
    if (food === null || food.heal <= 0) {
      return this.reject(RejectReason.MissingItem);
    }
    this.state.inventory.tryRemoveFromSlot(slot, 1);
    this.state.stamina = Math.min(this.content.balance.staminaMax, this.state.stamina + food.heal);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public sleep(): CommandResult {
    if (this.state.isFishing) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (this.state.placeId !== "tent") {
      return this.reject(RejectReason.BadCell);
    }
    return runCommitMorning(this.ctx)
      ? this.done(RejectReason.None, true)
      : this.reject(RejectReason.SaveFailed);
  }

  public enterTent(): CommandResult {
    return this.enterBuilding("tent");
  }

  public exitTent(): CommandResult {
    if (this.state.placeId !== "tent") {
      return this.reject(RejectReason.BadCell);
    }
    return this.exitBuilding();
  }

  public buy(itemId: string, count: number): CommandResult {
    if (this.state.isFishing) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (!this.merchantPresent || !this.inReach(SimWorld.boatCell)) {
      return this.reject(this.merchantPresent ? RejectReason.BadCell : RejectReason.MerchantAbsent);
    }
    const def = this.content.catalog.find(itemId);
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
    if (this.state.gold < cost) {
      return this.reject(RejectReason.NotEnoughGold);
    }
    if (tool !== null && tool.replaces.length > 0) {
      if (count !== 1 || !this.state.inventory.tryRemove(tool.replaces, 1)) {
        return this.reject(RejectReason.MissingItem);
      }
      this.state.gold -= cost;
      this.give(itemId, 1);
      if (tool.action === "water" && tool.capacity > 0) {
        this.state.wateringCharges = tool.capacity;
      }
      this.touch();
      return this.done(RejectReason.None, true);
    }
    if (!this.canGive(itemId, count)) {
      return this.reject(RejectReason.InventoryFull);
    }
    this.state.gold -= cost;
    this.give(itemId, count);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public sell(itemId: string, count: number): CommandResult {
    if (this.state.isFishing) {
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
    for (let i = this.state.inventory.capacity - 1; i >= 0 && remaining > 0; i -= 1) {
      const slot = this.state.inventory.slot(i);
      if (slot?.id !== itemId) {
        continue;
      }
      const moved = Math.min(slot.count, remaining);
      payout += qualityPrice(price, stackQuality(slot)) * moved;
      this.state.inventory.tryRemoveFromSlot(i, moved);
      remaining -= moved;
    }
    this.state.gold += payout;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public equipPack(itemId: string): boolean {
    for (let i = 0; i < this.state.inventory.capacity; i += 1) {
      if (this.state.inventory.slot(i)?.id === itemId) {
        return this.equipPackSlot(i).ok;
      }
    }
    return false;
  }

  public equipPackSlot(slot: number): CommandResult {
    const { inventory } = this.state;
    const stack = inventory.slot(slot);
    if (stack === null) {
      return this.reject(RejectReason.MissingItem);
    }
    const def = this.content.catalog.find(stack.id);
    const pack = def !== null ? findBehavior(def, "backpack") : null;
    if (def === null || pack === null) {
      return this.reject(RejectReason.BadCell);
    }
    const nextCapacity = Math.max(inventory.baseSlots, pack.slots);
    if (nextCapacity < inventory.capacity && !inventory.canShrinkTo(nextCapacity)) {
      return this.reject(RejectReason.InventoryFull);
    }

    const previous = inventory.equippedPack;
    inventory.tryRemoveFromSlot(slot, 1);
    inventory.resize(nextCapacity, def.id);
    if (previous !== null && previous.length > 0) {
      if (inventory.slot(slot) === null && slot < inventory.capacity) {
        inventory.tryAdd(previous, 1, this.content.catalog.require(previous).maxStack);
      } else {
        this.give(previous, 1);
      }
    }
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public unequipPack(): CommandResult {
    const { inventory } = this.state;
    const previous = inventory.equippedPack;
    if (previous === null || previous.length === 0) {
      return this.reject(RejectReason.MissingItem);
    }
    if (!inventory.canShrinkTo(inventory.baseSlots)) {
      return this.reject(RejectReason.InventoryFull);
    }
    if (!inventory.hasEmptyInRange(0, inventory.baseSlots)) {
      return this.reject(RejectReason.InventoryFull);
    }

    inventory.resize(inventory.baseSlots, null);
    this.give(previous, 1);
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public talk(cell: Cell): CommandResult {
    if (this.state.isFishing) {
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
    this.state.lastReject = RejectReason.None;
    return CommandResult.success(talk.lines).withTalk(talk.id, talk.id === SHOP_DIALOGUE_ID);
  }

  public advanceClock(realSeconds: number): CommandResult {
    return runAdvanceClock(this.ctx, realSeconds);
  }

  public save(storage: SaveStorage | null = this.state.saveStorage): CommandResult {
    if (storage === null) {
      return this.reject(RejectReason.SaveFailed);
    }
    return storage.write(serializeSaveDto(captureSave(this.ctx)))
      ? this.done(RejectReason.None, true)
      : this.reject(RejectReason.SaveFailed);
  }

  public serializeSave(): string {
    return serializeSaveDto(captureSave(this.ctx));
  }

  public debugSetStamina(value: number): void {
    this.state.stamina = clampInt(value, 0, this.content.balance.staminaMax);
  }

  public debugAddGold(delta: number): void {
    this.state.gold = Math.max(0, this.state.gold + delta);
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
    if (this.state.shells.length >= this.content.balance.shells.cap) {
      return false;
    }
    if (!this.content.balance.shells.weights.some((entry) => entry.itemId === itemId)) {
      return false;
    }
    if (!isEligibleSand(cell, this.state.shells, this.content.balance.shells.spacing)) {
      return false;
    }
    this.state.shells.push({ x: cell.x, y: cell.y, itemId });
    this.touch();
    return true;
  }

  public debugClearShells(): void {
    this.state.shells = [];
    this.touch();
  }

  public debugRefreshShells(): void {
    this.state.shells = refreshBeachShells(
      this.state.shells,
      this.content.balance.shells,
      this.state.random01,
    );
    this.touch();
  }

  public debugGive(item: string, count: number): boolean {
    if (count <= 0) {
      return false;
    }
    if (!this.give(item, count)) {
      this.state.lastReject = RejectReason.InventoryFull;
      return false;
    }
    this.touch();
    return true;
  }

  public debugFill(): void {
    this.state.stamina = this.content.balance.staminaMax;
    this.touch();
  }

  public debugAddHours(hours: number): void {
    this.state.timeMinutes += hours * 60;
    if (this.state.timeMinutes >= this.content.balance.dayMinutes) {
      runCommitMorning(this.ctx);
    } else {
      this.touch();
    }
  }

  public debugJump(): void {
    this.state.day += daysUntilNextMerchant(this.state.day);
    this.state.timeMinutes = 0;
    this.state.minuteFraction = 0;
    this.touch();
  }

  public debugSleep(): CommandResult {
    return runCommitMorning(this.ctx)
      ? this.done(RejectReason.None, true)
      : this.reject(RejectReason.SaveFailed);
  }

  public debugWaterAll(): void {
    for (const col of this.state.tiles) {
      for (const tile of col) {
        if (tile.tilled) {
          tile.watered = true;
        }
      }
    }
    this.touch();
  }

  public debugGrow(): void {
    for (const col of this.state.tiles) {
      for (const tile of col) {
        if (tile.hasCrop && tile.growth < this.growthLimit(tile.cropId)) {
          tile.growth += 1;
        }
      }
    }
    this.touch();
  }

  public debugSetOpeningSeen(value: boolean): void {
    this.state.openingSeen = value;
    this.state.replayOpening = false;
    this.touch();
  }

  public debugSetQuestTill(value: boolean): void {
    this.state.questTill = value;
    this.syncQuestDone();
  }

  public debugSetQuestPlant(value: boolean): void {
    this.state.questPlant = value;
    this.syncQuestDone();
  }

  public debugSetQuestWater(value: boolean): void {
    this.state.questWater = value;
    this.syncQuestDone();
  }

  public debugSetQuestDone(value: boolean): void {
    if (value) {
      this.state.questTill = true;
      this.state.questPlant = true;
      this.state.questWater = true;
      this.state.questDone = true;
    } else {
      this.state.questTill = false;
      this.state.questPlant = false;
      this.state.questWater = false;
      this.state.questDone = false;
      if (this.state.rodGift !== RodGiftState.Delivered) {
        this.state.rodGift = RodGiftState.Inactive;
      }
    }
    this.touch();
  }

  public debugSetRodGift(state: RodGiftState): void {
    this.state.rodGift = state;
    if (state === RodGiftState.WaitSlot) {
      this.state.revision += 1;
      return;
    }
    this.touch();
  }

  public debugReplayOpening(): void {
    if (!this.state.openingSeen) {
      return;
    }
    this.state.replayOpening = true;
    this.touch();
  }

  public debugPresetAxeShop(): void {
    this.state.day = 8;
    this.state.gold = 100;
    this.state.timeMinutes = 0;
    this.state.minuteFraction = 0;
    this.touch();
  }

  public debugSetRestTold(value: boolean): void {
    this.state.restTold = value;
    this.touch();
  }

  public debugSetFaintHintSeen(value: boolean): void {
    this.state.faintHintSeen = value;
    this.touch();
  }

  public debugSetOpeningStay(value: boolean): void {
    this.state.openingStay = value;
    this.touch();
  }

  public debugSetIndoors(value: boolean): void {
    this.state.placeId = value ? "tent" : "outdoors";
    this.touch();
  }

  public debugPlaceHouse(anchor: Cell): CommandResult {
    if (!this.homeSiteFits("house", anchor)) {
      return this.reject(RejectReason.IllegalSite);
    }
    if (this.state.homeSite.kind === "tent") {
      const to = this.interiorOf("house");
      if (to !== null) {
        this.state.furniture = retargetFurniture(
          this.state.furniture,
          this.state.homeSite.id,
          to,
          (itemId) => this.give(itemId, 1),
        );
      }
    }
    const house = this.defOf("house");
    this.state.homeSite.kind = "house";
    this.state.homeSite.anchor = { ...anchor };
    this.state.homeSite.stage = "built";
    this.state.homeSite.daysRemaining = 0;
    this.state.homeSite.price = 0;
    this.state.homeSite.job = "none";
    this.state.homeSite.jobAnchor = null;
    this.state.homeSite.jobPrice = 0;
    if (house !== null) {
      this.state.homeSite.buildDays = house.buildDays;
    }
    this.touch();
    return this.done(RejectReason.None, true);
  }

  public debugFinishJob(id: string): CommandResult {
    if (id === this.state.homeSite.id) {
      if (this.state.homeSite.job === "none") {
        return this.reject(RejectReason.BadCell);
      }
      this.resolveHomeJob();
      this.touch();
      return this.done(RejectReason.None, true);
    }
    const site = this.state.sites.find((entry) => entry.id === id);
    if (site === undefined || site.job === "none") {
      return this.reject(RejectReason.BadCell);
    }
    if (site.job === "demolish") {
      this.state.animals = this.state.animals.filter((animal) => animal.home !== site.id);
      this.state.furniture = this.state.furniture.filter((piece) => piece.buildingId !== site.id);
      this.state.sites = this.state.sites.filter((entry) => entry.id !== site.id);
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
    let target: Tile | null = null;
    return runTimedAction(this.ctx, {
      stamina,
      minutes,
      dayEndOk: true,
      gate: () => {
        const failed = this.checkCellGate(cell, terrain);
        if (failed !== null) {
          return failed;
        }
        target = this.rawTile(cell.x, cell.y);
        return target === null ? this.reject(RejectReason.BadCell) : null;
      },
      effect: () => (target !== null ? effect(target) : false),
    });
  }

  private checkCellGate(cell: Cell, terrain: Terrain): CommandResult | null {
    const tile = this.rawTile(cell.x, cell.y);
    if (tile === null || !this.inReach(cell) || !this.terrainMatches(tile.terrain, terrain)) {
      return this.reject(RejectReason.BadCell);
    }
    return null;
  }

  private offerAllows(itemId: string): boolean {
    if (itemId === "axe") {
      return this.axeOffered;
    }
    const rule = this.content.shopOffers.find((entry) => entry.itemId === itemId);
    if (rule === undefined) {
      return true;
    }
    if (rule.requiresMerchant && !this.merchantPresent) {
      return false;
    }
    if (this.state.day < rule.minDay) {
      return false;
    }
    return rule.minGold === null || this.state.gold >= rule.minGold;
  }

  private script(id: string): AutoDialogue {
    const entry: DialogueScript = this.content.dialogues.find(id);
    return { id: entry.id, lines: entry.lines };
  }

  private noteFarm(step: FarmStep): void {
    if (!this.state.openingSeen || this.state.questDone) {
      return;
    }
    switch (step) {
      case FarmStep.Till:
        if (this.state.questTill) return;
        this.state.questTill = true;
        break;
      case FarmStep.Plant:
        if (this.state.questPlant) return;
        this.state.questPlant = true;
        break;
      case FarmStep.Water:
        if (this.state.questWater) return;
        this.state.questWater = true;
        break;
    }
    if (this.state.questTill && this.state.questPlant && this.state.questWater) {
      this.state.questDone = true;
    }
  }

  private syncQuestDone(): void {
    const done = this.state.questTill && this.state.questPlant && this.state.questWater;
    if (done && !this.state.questDone) {
      this.state.questDone = true;
    } else if (!done && this.state.questDone) {
      this.state.questDone = false;
      if (
        this.state.rodGift === RodGiftState.Ready ||
        this.state.rodGift === RodGiftState.WaitMerchant
      ) {
        this.state.rodGift = RodGiftState.Inactive;
      }
    }
    this.touch();
  }

  private settleRodAfterDayChange(): void {
    if (this.state.rodGift === RodGiftState.Ready && !this.merchantPresent) {
      this.state.rodGift = RodGiftState.WaitMerchant;
    }
  }

  private tryDeliverPendingRod(): void {
    if (this.state.deliveringRod || this.state.rodGift !== RodGiftState.WaitSlot) {
      return;
    }
    this.state.deliveringRod = true;
    if (this.count("fishing_rod") > 0 || this.give("fishing_rod", 1)) {
      this.state.rodGift = RodGiftState.Delivered;
    }
    this.state.deliveringRod = false;
  }

  private selectMerchantTalk(): AutoDialogue {
    if (this.state.rodGift !== RodGiftState.Delivered) {
      if (!this.state.questTill) return this.script(HINT_TILL_DIALOGUE_ID);
      if (!this.state.questPlant) return this.script(HINT_PLANT_DIALOGUE_ID);
      if (!this.state.questWater) return this.script(HINT_WATER_DIALOGUE_ID);
      return this.script(ROD_DIALOGUE_ID);
    }
    if (!this.state.restTold) {
      return this.script(REST_DIALOGUE_ID);
    }
    return this.script(SHOP_DIALOGUE_ID);
  }

  private reject(reason: RejectReason): CommandResult {
    this.state.lastReject = reason;
    return CommandResult.fail(reason);
  }

  private done(reason: RejectReason, ok: boolean): CommandResult {
    this.state.lastReject = reason;
    return ok ? CommandResult.success() : CommandResult.fail(reason);
  }

  private itemSortOrder(id: string): number {
    const def = this.content.catalog.find(id);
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
    const stack = this.state.inventory.slot(this.state.selectedSlot);
    if (stack === null) return false;
    const def = this.content.catalog.find(stack.id);
    const tool = def !== null ? findBehavior(def, "tool") : null;
    return tool?.action === action;
  }

  private selectedSeedCrop(): string | null {
    const stack = this.state.inventory.slot(this.state.selectedSlot);
    if (stack === null) return null;
    const def = this.content.catalog.find(stack.id);
    const seed = def !== null ? findBehavior(def, "seed") : null;
    return seed !== null ? seed.crop : null;
  }

  private growthLimit(cropId: string | null): number {
    const crop = this.content.catalog.findCrop(
      cropId === null || cropId.length === 0 ? "taro" : cropId,
    );
    return crop !== null ? crop.growthDays : this.taroGrowthDays;
  }

  private canGive(itemId: string, count: number, quality: ItemQuality = "normal"): boolean {
    const def = this.content.catalog.find(itemId);
    if (def === null || !this.state.inventory.canAdd(itemId, count, def.maxStack, quality)) {
      return false;
    }
    return !this.wouldUseReservedRodSlot(itemId, count, def.maxStack);
  }

  private wouldUseReservedRodSlot(itemId: string, count: number, maxStack: number): boolean {
    if (this.state.rodGift === RodGiftState.Delivered || itemId === "fishing_rod") {
      return false;
    }
    const { inventory } = this.state;
    let room = 0;
    for (let i = 0; i < inventory.capacity; i += 1) {
      const slot = inventory.slot(i);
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
    for (let i = 0; i < inventory.capacity; i += 1) {
      if (inventory.slot(i) === null) {
        empty += 1;
      }
    }
    return empty - slotsNeeded < 1;
  }

  private give(itemId: string, count: number, quality: ItemQuality = "normal"): boolean {
    const def = this.content.catalog.require(itemId);
    if (!this.canGive(itemId, count, quality)) {
      return false;
    }
    return this.state.inventory.tryAdd(itemId, count, def.maxStack, quality);
  }

  private atMerchant(): CommandResult | null {
    if (this.state.isFishing) {
      return this.reject(RejectReason.AlreadyFishing);
    }
    if (!this.merchantPresent || !this.inReach(SimWorld.boatCell)) {
      return this.reject(this.merchantPresent ? RejectReason.BadCell : RejectReason.MerchantAbsent);
    }
    return null;
  }

  private defOf(kind: BuildingKind): BuildingDef | null {
    return this.content.buildings.find((entry) => entry.id === kind) ?? null;
  }

  private copySite(site: PlacedBuilding): PlacedBuilding {
    return {
      ...site,
      anchor: { ...site.anchor },
      jobAnchor: site.jobAnchor === null ? null : { ...site.jobAnchor },
      plots: site.plots.map((plot) => ({ ...plot })),
    };
  }

  private merchantOnIsland(): CommandResult | null {
    if (this.state.isFishing) {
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
    if (this.state.placeId === this.state.homeSite.id) {
      return { id: this.state.homeSite.id, kind: this.state.homeSite.kind };
    }
    const site = this.state.sites.find((entry) => entry.id === this.state.placeId);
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
    return this.state.furniture.some(
      (piece) =>
        piece.buildingId === buildingId && piece.plane === plane && piece.x === x && piece.y === y,
    );
  }

  private resolveJobs(): void {
    const kept: PlacedBuilding[] = [];
    for (const site of this.state.sites) {
      if (site.job === "demolish") {
        this.state.animals = this.state.animals.filter((animal) => animal.home !== site.id);
        this.state.furniture = this.state.furniture.filter((piece) => piece.buildingId !== site.id);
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
    this.state.sites = kept;
    this.resolveHomeJob();
  }

  private resolveHomeJob(): void {
    const home = this.state.homeSite;
    if (home.job === "upgrade" && home.jobAnchor !== null) {
      const house = this.defOf("house");
      const to = this.interiorOf("house");
      if (to !== null) {
        this.state.furniture = retargetFurniture(this.state.furniture, home.id, to, (itemId) =>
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

  private makeSite(
    def: BuildingDef,
    anchor: Cell,
    stage: PlacedBuilding["stage"],
    daysRemaining: number,
  ): PlacedBuilding {
    const site: PlacedBuilding = {
      id: `b-${this.state.siteSeq}`,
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
    this.state.siteSeq += 1;
    return site;
  }

  private siteBlocks(cell: Cell): boolean {
    if (this.footprintBlocks(this.state.homeSite, cell, true)) {
      return true;
    }
    if (this.jobFootprintBlocks(this.state.homeSite, cell)) {
      return true;
    }
    for (const site of this.state.sites) {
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
      [orthogonalNeighbors(SimWorld.boatCell), orthogonalNeighbors(SimWorld.fishingCell)],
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
    pushSite(this.state.homeSite, true);
    for (const site of this.state.sites) {
      pushSite(site, false);
    }
    return cells;
  }

  private homeDoorFront(): Cell {
    const def = this.defOf(this.state.homeSite.kind);
    return def === null
      ? { ...SimWorld.tentDoorFront }
      : doorFrontCell(def, this.state.homeSite.anchor);
  }

  private homeSiteFits(nextKind: BuildingKind, anchor: Cell): boolean {
    const next = this.defOf(nextKind);
    const current = this.defOf(this.state.homeSite.kind);
    if (next === null || current === null) {
      return false;
    }
    return homeSiteLegal(
      next,
      anchor,
      current,
      this.state.homeSite.anchor,
      (cell) => this.terrainAt(cell) === Terrain.Clearing,
      this.reservedCells(this.state.homeSite.id),
      (start, blocked) =>
        pathsStayOpen(
          start,
          [orthogonalNeighbors(SimWorld.boatCell), orthogonalNeighbors(SimWorld.fishingCell)],
          (cell) =>
            terrainWalkable(this.state.tiles, cell, this.merchantPresent) &&
            !blocked.has(cellKey(cell)),
        ),
    );
  }

  private hasBuilt(kind: BuildingKind): boolean {
    return this.state.sites.some((site) => site.kind === kind && site.stage === "built");
  }

  private shopKeeps(def: ItemDef): boolean {
    const seed = findBehavior(def, "seed");
    if (seed !== null) {
      const crop = this.content.catalog.findCrop(seed.crop);
      if (crop !== null && crop.greenhouseOnly && !this.hasBuilt("greenhouse")) {
        return false;
      }
      if (
        crop !== null &&
        !canPlantCrop(
          this.cropRules(crop),
          this.state.day,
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
        this.content.balance.staminaCost.till,
        this.content.balance.minuteCost.till,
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
        this.content.balance.staminaCost.water,
        this.content.balance.minuteCost.water,
        () => {
          if (!plot.tilled || plot.watered) {
            return false;
          }
          if (this.state.wateringCharges <= 0) {
            this.state.lastReject = RejectReason.EmptyCan;
            return false;
          }
          this.state.wateringCharges -= 1;
          plot.watered = true;
          this.noteFarm(FarmStep.Water);
          return true;
        },
      );
    }
    const held = this.heldDef;
    const seed = held === null ? null : findBehavior(held, "seed");
    if (held !== null && seed !== null) {
      const crop = this.content.catalog.findCrop(seed.crop);
      if (crop === null || !canPlantCrop(this.cropRules(crop), this.state.day, true)) {
        return this.reject(RejectReason.OutOfSeason);
      }
      return this.workPlot(
        plot,
        this.content.balance.staminaCost.plant,
        this.content.balance.minuteCost.plant,
        () => {
          if (!plot.tilled || plot.hasCrop || plot.sprinkler !== null) {
            return false;
          }
          if (!this.state.inventory.tryRemoveFromSlot(this.state.selectedSlot, 1)) {
            this.state.lastReject = RejectReason.MissingSeed;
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
        if (!this.state.inventory.tryRemoveFromSlot(this.state.selectedSlot, 1)) {
          return false;
        }
        plot.sprinkler = held.id;
        return true;
      });
    }
    if (!plot.hasCrop) {
      return this.reject(RejectReason.NoCrop);
    }
    const crop = this.content.catalog.findCrop(plot.cropId);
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
    return runTimedAction(this.ctx, {
      stamina,
      minutes,
      dayEndOk: false,
      checkDayBefore: false,
      effect,
    });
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
    const residents = this.state.animals.filter((animal) => animal.home === site.id);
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
    if (!this.state.inventory.tryRemoveFromSlot(this.state.selectedSlot, 1)) {
      return this.reject(RejectReason.MissingItem);
    }
    this.state.animals.push({
      id: `animal-${this.state.animalSeq}`,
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
    this.state.animalSeq += 1;
    this.touch();
    return this.done(RejectReason.None, true);
  }

  private depositHay(site: PlacedBuilding): CommandResult {
    const slot = this.state.inventory.slot(this.state.selectedSlot);
    if (slot === null) {
      return this.reject(RejectReason.MissingItem);
    }
    const room = HAY_CAPACITY - site.hay;
    if (room <= 0) {
      return this.reject(RejectReason.BuildingFull);
    }
    const moved = Math.min(room, slot.count);
    this.state.inventory.tryRemoveFromSlot(this.state.selectedSlot, moved);
    site.hay += moved;
    this.touch();
    return this.done(RejectReason.None, true);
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
    return crop.extraChance > 0 && this.state.random01() < crop.extraChance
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

  private get playerCell(): Cell {
    return { x: Math.floor(this.state.pose.x), y: Math.floor(this.state.pose.z) };
  }

  private inReach(cell: Cell): boolean {
    return cellsInReach(this.playerCell, cell);
  }

  private rawTile(x: number, y: number): Tile | null {
    return rawTileAt(this.state.tiles, x, y);
  }

  private tileAt(cell: Cell): Tile {
    return this.rawTile(cell.x, cell.y) ?? createEmptyTile(Terrain.Tree);
  }

  private touch(): void {
    this.state.revision += 1;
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
