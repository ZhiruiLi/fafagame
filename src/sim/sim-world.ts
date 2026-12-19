import {
  advanceClock as runAdvanceClock,
  commitMorning as runCommitMorning,
} from "./action-runner.js";
import { parseBalance, parseGameText, type CostTable, type GameText } from "./balance.js";
import * as buildingManager from "./building-manager.js";
import {
  parseBuildings,
  type BuildingDef,
  type BuildingKind,
  type InteriorPlot,
  type PlacedBuilding,
} from "./buildings.js";
import * as cave from "./cave-rules.js";
import type {
  CaveLayerDef,
  CaveLayerState,
  CaveMonsterDef,
  CavePaintedDoorDef,
  CaveTradeOfferDef,
} from "./cave-rules.js";
import * as commerce from "./commerce-and-bag.js";
import {
  DialogueBook,
  HINT_PLANT_DIALOGUE_ID,
  HINT_TILL_DIALOGUE_ID,
  HINT_WATER_DIALOGUE_ID,
  OPENING_DIALOGUE_ID,
  REST_DIALOGUE_ID,
  ROD_DIALOGUE_ID,
  SHOP_DIALOGUE_ID,
  parseMerchantContextDialogues,
  type AutoDialogue,
  type ShopOffer,
} from "./dialogue-flow.js";
import * as driftAndAnomalies from "./drift-and-anomalies.js";
import type { BeachDriftState, SurfaceAnomalyState } from "./drift-and-anomalies.js";
import {
  dayOfSeason,
  daysUntilNextMerchant,
  isMerchantDay,
  seasonOf,
  type BarnAnimal,
} from "./farm-rules.js";
import * as farming from "./farming-actions.js";
import {
  parseInteriors,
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
  rawTileAt,
} from "./island-map.js";
import { ItemCatalog, type Inventory, type ItemDef, type ItemStack } from "./items.js";
import * as livestock from "./livestock-actions.js";
import * as quest from "./quest-blackboard.js";
import { assertRockConstraints, parseCaveEntranceCell, parseRockLayout } from "./rocks.js";
import {
  captureSave,
  isSupportedSaveVersion,
  loadSaveIntoWorld,
  parseSaveDto,
  serializeSaveDto,
} from "./save-codec.js";
import type { BeachShell } from "./shells.js";
import { parseShopOffers } from "./shop-offers.js";
import * as simDebug from "./sim-debug.js";
import { SimDebug } from "./sim-debug.js";
import {
  CommandResult,
  RejectReason,
  RodGiftState,
  Terrain,
  areaKindOf,
  type AreaKind,
  type Cell,
  type Pose,
  type SaveGoodsDto,
  type SaveStorage,
  type ShippingTransferResult,
  type Tile,
} from "./types.js";
import {
  createInitialState,
  type ContentBundle,
  type WorldContext,
  type WorldState,
} from "./world-state.js";

export { SimDebug } from "./sim-debug.js";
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
  readonly caveLayer1: unknown;
  readonly caveLayer2: unknown;
  readonly caveMonsters: unknown;
  readonly cavePaintedDoors: unknown;
  readonly caveTrades: unknown;
  readonly driftRelics: unknown;
  readonly relicDiscoveries: unknown;
  readonly merchantContextDialogues: unknown;
}): ContentBundle {
  const buildings = parseBuildings(raw.buildings);
  const rocks = parseRockLayout(raw.rocks);
  assertRockConstraints(rocks, buildings);
  const caveEntranceCell = parseCaveEntranceCell(raw.rocks, rocks);
  return {
    balance: parseBalance(raw.balance),
    text: parseGameText(raw.strings),
    catalog: ItemCatalog.parse(raw.items),
    dialogues: DialogueBook.parse(raw.dialogues),
    buildings,
    interiors: parseInteriors(raw.interiors),
    rocks,
    caveEntranceCell,
    shopOffers: parseShopOffers(raw.shopOffers),
    caveLayer1: cave.parseCaveLayerDef(raw.caveLayer1),
    caveLayer2: cave.parseCaveLayerDef(raw.caveLayer2),
    caveMonsters: cave.parseCaveMonsters(raw.caveMonsters),
    cavePaintedDoors: cave.parseCavePaintedDoors(raw.cavePaintedDoors),
    caveTrades: cave.parseCaveTrades(raw.caveTrades),
    driftRelics: driftAndAnomalies.parseDriftRelics(raw.driftRelics),
    relicDiscoveries: driftAndAnomalies.parseRelicDiscoveries(raw.relicDiscoveries),
    merchantContextDialogues: parseMerchantContextDialogues(raw.merchantContextDialogues),
  };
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
    const ctx: WorldContext = {
      state: this.state,
      content: this.content,
      touch: () => {
        this.state.revision += 1;
        quest.tryDeliverPendingRod(ctx);
      },
      reject: (reason) => {
        this.state.lastReject = reason;
        return CommandResult.fail(reason);
      },
      done: (reason, ok) => {
        this.state.lastReject = reason;
        return ok ? CommandResult.success() : CommandResult.fail(reason);
      },
      rawTile: (x, y) => rawTileAt(this.state.tiles, x, y),
      playerCell: () => ({ x: Math.floor(this.state.pose.x), y: Math.floor(this.state.pose.z) }),
      inReach: (cell) => cellsInReach(ctx.playerCell(), cell),
      give: (itemId, count, quality) => commerce.give(ctx, itemId, count, quality),
      canGive: (itemId, count, quality) => commerce.canGive(ctx, itemId, count, quality),
      sellPrice: (itemId) => commerce.sellPrice(ctx, itemId),
      defOf: (kind) => buildingManager.defOf(ctx, kind),
      interiorOf: (kind) => buildingManager.interiorOf(ctx, kind),
      reservedCells: (ignoreId) => buildingManager.reservedCells(ctx, ignoreId),
      merchantPresent: () => this.merchantPresent,
      settleRodAfterDayChange: () => {
        quest.settleRodAfterDayChange(ctx);
      },
      tryDeliverPendingRod: () => {
        quest.tryDeliverPendingRod(ctx);
      },
      resolveJobs: () => {
        buildingManager.resolveJobs(ctx);
      },
    };
    this.ctx = ctx;
    this.debug = new SimDebug(ctx);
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

  public get hp(): number {
    return this.state.hp;
  }

  public get maxHp(): number {
    return this.state.maxHp;
  }

  public get caveEvadeCooldown(): number {
    return this.state.caveEvadeCooldown;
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
    return this.state.sites.map((site) => buildingManager.copySite(site));
  }

  public get home(): PlacedBuilding {
    return buildingManager.copySite(this.state.homeSite);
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
    return commerce.wateringCapacity(this.ctx);
  }

  public get axeOffered(): boolean {
    return commerce.axeOffered(this.ctx);
  }

  public get hammerOffered(): boolean {
    return commerce.hammerOffered(this.ctx);
  }

  public get beachShells(): readonly BeachShell[] {
    return this.state.shells.map((shell) => ({ ...shell }));
  }

  public get caveRevealed(): boolean {
    return this.state.caveRevealed;
  }

  public get caveEntrancePending(): boolean {
    return this.state.caveEntrancePending;
  }

  public get caveEntranceCell(): Cell {
    return this.content.caveEntranceCell;
  }

  public get caveLayer1(): CaveLayerDef {
    return this.content.caveLayer1;
  }

  public get caveLayer2(): CaveLayerDef {
    return this.content.caveLayer2;
  }

  public get currentCaveLayer(): CaveLayerDef | null {
    return cave.currentCaveLayerDef(this.ctx);
  }

  public get caveMonsters(): readonly CaveMonsterDef[] {
    return this.content.caveMonsters;
  }

  public get cavePaintedDoors(): readonly CavePaintedDoorDef[] {
    return this.content.cavePaintedDoors;
  }

  public get discoveredPaintedDoors(): readonly string[] {
    return this.state.discoveredPaintedDoors;
  }

  public get ghostWallActive(): boolean {
    return this.state.ghostWall.active;
  }

  public get ghostWallSteps(): number {
    return this.state.ghostWall.steps;
  }

  public availablePaintedDoorTargets(fromDoorId: string): readonly CavePaintedDoorDef[] {
    return cave.availablePaintedDoorTargets(this.ctx, fromDoorId);
  }

  public usePaintedDoor(fromDoorId: string, targetDoorId?: string): CommandResult {
    return cave.usePaintedDoor(this.ctx, fromDoorId, targetDoorId);
  }

  public get caveState(): CaveLayerState | null {
    if (this.state.placeId.startsWith("cave_")) {
      return this.state.caveLayers[this.state.placeId] ?? null;
    }
    return this.state.caveLayers[this.content.caveLayer1.id] ?? null;
  }

  public caveLayerState(layerId: string): CaveLayerState | null {
    return this.state.caveLayers[layerId] ?? null;
  }

  public get caveLayer2Unlocked(): boolean {
    return this.state.caveLayer2Unlocked;
  }

  public get caveLayer2ReturnedOnce(): boolean {
    return this.state.caveLayer2ReturnedOnce;
  }

  public get collectedFragments(): readonly string[] {
    return this.state.collectedFragments;
  }

  public get caveReturnedOnce(): boolean {
    return this.state.caveReturnedOnce;
  }

  public get merchantCaveLineSeen(): number {
    let count = 0;
    for (const id of ["merchant_cave_1", "merchant_cave_2", "merchant_cave_3"]) {
      if (this.state.seenContextualDialogues.includes(id)) {
        count += 1;
      }
    }
    return count;
  }

  public get seenContextualDialogues(): readonly string[] {
    return this.state.seenContextualDialogues;
  }

  public get beachDrift(): BeachDriftState | null {
    return this.state.beachDrift !== null ? { ...this.state.beachDrift } : null;
  }

  public get driftMissDays(): number {
    return this.state.driftMissDays;
  }

  public get surfaceAnomaly(): SurfaceAnomalyState | null {
    return this.state.surfaceAnomaly !== null ? { ...this.state.surfaceAnomaly } : null;
  }

  public pickDriftRelic(cell: Cell): CommandResult {
    return driftAndAnomalies.pickDriftRelic(this.ctx, cell);
  }

  public caveExitLandingCell(): Cell {
    const entrance = this.content.caveEntranceCell;
    const candidates: readonly Cell[] = [
      { x: entrance.x - 1, y: entrance.y },
      { x: entrance.x, y: entrance.y - 1 },
      { x: entrance.x - 1, y: entrance.y - 1 },
      TENT_DOOR_FRONT,
    ];
    for (const candidate of candidates) {
      if (buildingManager.isWalkable(this.ctx, candidate)) {
        return candidate;
      }
    }
    return TENT_DOOR_FRONT;
  }

  public caveTradeOffers(): readonly CaveTradeOfferDef[] {
    return commerce.caveTradeOffers(this.ctx);
  }

  public ownsCaveTradeResult(itemId: string): boolean {
    return commerce.ownsCaveTradeResult(this.ctx, itemId);
  }

  public tradeOffer(offerId: string): CommandResult {
    return commerce.tradeOffer(this.ctx, offerId);
  }

  public enterCave(): CommandResult {
    return cave.enterCave(this.ctx);
  }

  public exitCave(): CommandResult {
    return cave.exitCave(this.ctx);
  }

  public caveUnsealLayer2(cell: Cell): CommandResult {
    return cave.caveUnsealLayer2(this.ctx, cell);
  }

  public enterCaveLayer2(): CommandResult {
    return cave.enterCaveLayer2(this.ctx);
  }

  public exitCaveLayer2(): CommandResult {
    return cave.exitCaveLayer2(this.ctx);
  }

  public caveMove(dx: number, dy: number): CommandResult {
    return cave.caveMove(this.ctx, dx, dy);
  }

  public caveHitMonster(cell: Cell): CommandResult {
    return cave.caveHitMonster(this.ctx, cell);
  }

  public caveShove(cell: Cell): CommandResult {
    return cave.caveShove(this.ctx, cell);
  }

  public caveEvade(dx: number, dy: number): CommandResult {
    return cave.caveEvade(this.ctx, dx, dy);
  }

  public caveMineOre(cell: Cell): CommandResult {
    return cave.caveMineOre(this.ctx, cell);
  }

  public cavePickFragment(cell: Cell): CommandResult {
    return cave.cavePickFragment(this.ctx, cell);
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

  public cropIdAt(cell: Cell): string {
    return this.tileAt(cell).cropId;
  }

  public sprinklerAt(cell: Cell): string | null {
    return this.tileAt(cell).sprinkler;
  }

  public isMature(cell: Cell): boolean {
    return farming.isMature(this.ctx, cell);
  }

  public terrainAt(cell: Cell): Terrain {
    return this.ctx.rawTile(cell.x, cell.y)?.terrain ?? Terrain.Tree;
  }

  public isWalkable(cell: Cell): boolean {
    return buildingManager.isWalkable(this.ctx, cell);
  }

  public shippingCell(): Cell {
    return buildingManager.shippingCell(this.ctx);
  }

  public isShippingCell(cell: Cell): boolean {
    return buildingManager.isShippingCell(this.ctx, cell);
  }

  public interiorOf(kind: BuildingKind): InteriorGrid | null {
    return buildingManager.interiorOf(this.ctx, kind);
  }

  public furnitureIn(buildingId: string): readonly PlacedFurniture[] {
    return buildingManager.furnitureIn(this.ctx, buildingId);
  }

  public heldFurniture(): { readonly plane: FurniturePlane; readonly itemId: string } | null {
    return buildingManager.heldFurniture(this.ctx);
  }

  public canBuyMore(itemId: string): boolean {
    return commerce.canBuyMore(this.ctx, itemId);
  }

  public rockCells(): readonly Cell[] {
    return farming.rockCells(this.ctx);
  }

  public smashedRockCells(): readonly Cell[] {
    return farming.smashedRockCells(this.ctx);
  }

  public shellAt(cell: Cell): string | null {
    return farming.shellAt(this.ctx, cell);
  }

  public eligibleSandCount(): number {
    return farming.eligibleSandCount(this.ctx);
  }

  public sellPrice(item: string): number {
    return commerce.sellPrice(this.ctx, item);
  }

  public buyPrice(item: string): number {
    return commerce.buyPrice(this.ctx, item);
  }

  public takeAutoDialogue(): AutoDialogue | null {
    return quest.takeAutoDialogue(this.ctx);
  }

  public completeAutoDialogue(id: string): boolean {
    return quest.completeAutoDialogue(this.ctx, id);
  }

  public completeMerchantTalk(id: string): boolean {
    return quest.completeMerchantTalk(this.ctx, id);
  }

  public shopListings(): readonly ShopOffer[] {
    return commerce.shopListings(this.ctx);
  }

  public selectSlot(index: number): CommandResult {
    return commerce.selectSlot(this.ctx, index);
  }

  public activateBagSlot(index: number): CommandResult {
    return commerce.activateBagSlot(this.ctx, index);
  }

  public moveSlot(from: number, to: number): CommandResult {
    return commerce.moveSlot(this.ctx, from, to);
  }

  public moveOneFromSlot(from: number, to: number): CommandResult {
    return commerce.moveOneFromSlot(this.ctx, from, to);
  }

  public quickMoveSlot(slot: number): CommandResult {
    return commerce.quickMoveSlot(this.ctx, slot);
  }

  public sortBag(): CommandResult {
    return commerce.sortBag(this.ctx);
  }

  public till(cell: Cell): CommandResult {
    return farming.till(this.ctx, cell);
  }

  public plant(cell: Cell): CommandResult {
    return farming.plant(this.ctx, cell);
  }

  public water(cell: Cell): CommandResult {
    return farming.water(this.ctx, cell);
  }

  public harvest(cell: Cell): CommandResult {
    return farming.harvest(this.ctx, cell);
  }

  public forage(cell: Cell): CommandResult {
    return farming.forage(this.ctx, cell);
  }

  public smashRock(cell: Cell): CommandResult {
    return farming.smashRock(this.ctx, cell);
  }

  public pickShell(cell: Cell): CommandResult {
    return farming.pickShell(this.ctx, cell);
  }

  public refillCan(cell: Cell): CommandResult {
    return farming.refillCan(this.ctx, cell);
  }

  public placeSprinkler(cell: Cell): CommandResult {
    return farming.placeSprinkler(this.ctx, cell);
  }

  public canSite(kind: BuildingKind, anchor: Cell, ignoreId: string | null = null): boolean {
    return buildingManager.canSite(this.ctx, kind, anchor, ignoreId);
  }

  public buildingOffers(): readonly BuildingDef[] {
    return buildingManager.buildingOffers(this.ctx);
  }

  public canPlaceHome(anchor: Cell, nextKind: BuildingKind = "house"): boolean {
    return buildingManager.canPlaceHome(this.ctx, anchor, nextKind);
  }

  public orderBuilding(kind: BuildingKind, anchor: Cell): CommandResult {
    return buildingManager.orderBuilding(this.ctx, kind, anchor);
  }

  public cancelBuilding(id: string): CommandResult {
    return buildingManager.cancelBuilding(this.ctx, id);
  }

  public relocateBuilding(id: string, anchor: Cell): CommandResult {
    return buildingManager.relocateBuilding(this.ctx, id, anchor);
  }

  public orderHouseUpgrade(anchor: Cell): CommandResult {
    return buildingManager.orderHouseUpgrade(this.ctx, anchor);
  }

  public beginDemolish(id: string): CommandResult {
    return buildingManager.beginDemolish(this.ctx, id);
  }

  public beginRelocate(id: string, anchor: Cell): CommandResult {
    return buildingManager.beginRelocate(this.ctx, id, anchor);
  }

  public cancelJob(id: string): CommandResult {
    return buildingManager.cancelJob(this.ctx, id);
  }

  public signAt(cell: Cell): string | null {
    return buildingManager.signAt(this.ctx, cell);
  }

  public placeFurniture(plane: FurniturePlane, x: number, y: number): CommandResult {
    return buildingManager.placeFurniture(this.ctx, plane, x, y);
  }

  public takeFurniture(plane: FurniturePlane, x: number, y: number): CommandResult {
    return buildingManager.takeFurniture(this.ctx, plane, x, y);
  }

  public enterBuilding(id: string): CommandResult {
    return buildingManager.enterBuilding(this.ctx, id);
  }

  public exitBuilding(): CommandResult {
    return buildingManager.exitBuilding(this.ctx);
  }

  public useInteriorCell(cell: Cell): CommandResult {
    if (this.state.placeId === "tent" || this.state.placeId === "outdoors") {
      return this.ctx.reject(RejectReason.BadCell);
    }
    const site = this.state.sites.find((entry) => entry.id === this.state.placeId);
    if (site?.stage !== "built") {
      return this.ctx.reject(RejectReason.BadCell);
    }
    return site.kind === "greenhouse"
      ? farming.useGreenhouseCell(this.ctx, site, cell)
      : livestock.useLivestockCell(this.ctx, site, cell);
  }

  public interiorPlot(cell: Cell): InteriorPlot | null {
    return farming.interiorPlot(this.ctx, cell);
  }

  public animalsAt(buildingId: string): readonly BarnAnimal[] {
    return livestock.animalsAt(this.ctx, buildingId);
  }

  public hayIn(buildingId: string): number {
    return livestock.hayIn(this.ctx, buildingId);
  }

  public shipHeld(cell: Cell): CommandResult {
    return commerce.shipHeld(this.ctx, cell);
  }

  public shippingSlots(): readonly SaveGoodsDto[] {
    return commerce.shippingSlots(this.ctx);
  }

  public shippingCapacity(): number {
    return commerce.shippingCapacity();
  }

  public shippingEstimatedGold(): number {
    return commerce.shippingEstimatedGold(this.ctx);
  }

  public canOpenShippingBox(cell: Cell): boolean {
    return commerce.canOpenShippingBox(this.ctx, cell);
  }

  public depositToShippingBox(bagSlot: number, count: number): ShippingTransferResult {
    return commerce.depositToShippingBox(this.ctx, bagSlot, count);
  }

  public withdrawFromShippingBox(shippingIndex: number, count: number): ShippingTransferResult {
    return commerce.withdrawFromShippingBox(this.ctx, shippingIndex, count);
  }

  public depositAllShippable(options?: { readonly includeFood?: boolean }): ShippingTransferResult {
    return commerce.depositAllShippable(this.ctx, options);
  }

  public animalCount(home: string): number {
    return livestock.animalCount(this.ctx, home);
  }

  public hayCount(home: string): number {
    return livestock.hayIn(this.ctx, home);
  }

  public shipmentCount(): number {
    return commerce.shipmentCount(this.ctx);
  }

  public beginFishing(cell: Cell): CommandResult {
    return farming.beginFishing(this.ctx, cell);
  }

  public resolveFishing(hooked: boolean): CommandResult {
    return farming.resolveFishing(this.ctx, hooked);
  }

  public eatSlot(slot: number): CommandResult {
    return commerce.eatSlot(this.ctx, slot);
  }

  public sleep(): CommandResult {
    if (this.state.isFishing) {
      return this.ctx.reject(RejectReason.AlreadyFishing);
    }
    if (this.state.placeId !== "tent") {
      return this.ctx.reject(RejectReason.BadCell);
    }
    return runCommitMorning(this.ctx)
      ? this.ctx.done(RejectReason.None, true)
      : this.ctx.reject(RejectReason.SaveFailed);
  }

  public enterTent(): CommandResult {
    return buildingManager.enterTent(this.ctx);
  }

  public exitTent(): CommandResult {
    return buildingManager.exitTent(this.ctx);
  }

  public buy(itemId: string, count: number): CommandResult {
    return commerce.buy(this.ctx, itemId, count);
  }

  public sell(itemId: string, count: number): CommandResult {
    return commerce.sell(this.ctx, itemId, count);
  }

  public equipPack(itemId: string): boolean {
    return commerce.equipPack(this.ctx, itemId);
  }

  public equipPackSlot(slot: number): CommandResult {
    return commerce.equipPackSlot(this.ctx, slot);
  }

  public unequipPack(): CommandResult {
    return commerce.unequipPack(this.ctx);
  }

  public talk(cell: Cell): CommandResult {
    return quest.talk(this.ctx, cell);
  }

  public advanceClock(realSeconds: number): CommandResult {
    return runAdvanceClock(this.ctx, realSeconds);
  }

  public save(storage: SaveStorage | null = this.state.saveStorage): CommandResult {
    if (storage === null) {
      return this.ctx.reject(RejectReason.SaveFailed);
    }
    return storage.write(serializeSaveDto(captureSave(this.ctx)))
      ? this.ctx.done(RejectReason.None, true)
      : this.ctx.reject(RejectReason.SaveFailed);
  }

  public serializeSave(): string {
    return serializeSaveDto(captureSave(this.ctx));
  }

  public debugPlaceBuilding(kind: BuildingKind, anchor: Cell): CommandResult {
    return simDebug.debugPlaceBuilding(this.ctx, kind, anchor);
  }

  public debugSetRandom(rng: () => number): void {
    simDebug.debugSetRandom(this.ctx, rng);
  }

  public debugSetDay(day: number): void {
    simDebug.debugSetDay(this.ctx, day);
  }

  public debugSetWatering(charges: number): void {
    simDebug.debugSetWatering(this.ctx, charges);
  }

  public debugAddHay(buildingId: string, count: number): void {
    simDebug.debugAddHay(this.ctx, buildingId, count);
  }

  public debugSetStamina(value: number): void {
    simDebug.debugSetStamina(this.ctx, value);
  }

  public debugAddGold(delta: number): void {
    simDebug.debugAddGold(this.ctx, delta);
  }

  public debugSmashRock(cell: Cell): boolean {
    return simDebug.debugSmashRock(this.ctx, cell);
  }

  public debugPlaceShell(cell: Cell, itemId: string): boolean {
    return simDebug.debugPlaceShell(this.ctx, cell, itemId);
  }

  public debugClearShells(): void {
    simDebug.debugClearShells(this.ctx);
  }

  public debugRefreshShells(): void {
    simDebug.debugRefreshShells(this.ctx);
  }

  public debugGive(item: string, count: number): boolean {
    return simDebug.debugGive(this.ctx, item, count);
  }

  public debugFill(): void {
    simDebug.debugFill(this.ctx);
  }

  public debugAddHours(hours: number): void {
    simDebug.debugAddHours(this.ctx, hours);
  }

  public debugJump(): void {
    simDebug.debugJump(this.ctx);
  }

  public debugSleep(): CommandResult {
    return simDebug.debugSleep(this.ctx);
  }

  public debugWaterAll(): void {
    simDebug.debugWaterAll(this.ctx);
  }

  public debugGrow(): void {
    simDebug.debugGrow(this.ctx);
  }

  public debugSetOpeningSeen(value: boolean): void {
    simDebug.debugSetOpeningSeen(this.ctx, value);
  }

  public debugSetQuestTill(value: boolean): void {
    simDebug.debugSetQuestTill(this.ctx, value);
  }

  public debugSetQuestPlant(value: boolean): void {
    simDebug.debugSetQuestPlant(this.ctx, value);
  }

  public debugSetQuestWater(value: boolean): void {
    simDebug.debugSetQuestWater(this.ctx, value);
  }

  public debugSetQuestDone(value: boolean): void {
    simDebug.debugSetQuestDone(this.ctx, value);
  }

  public debugSetRodGift(state: RodGiftState): void {
    simDebug.debugSetRodGift(this.ctx, state);
  }

  public debugReplayOpening(): void {
    simDebug.debugReplayOpening(this.ctx);
  }

  public debugPresetAxeShop(): void {
    simDebug.debugPresetAxeShop(this.ctx);
  }

  public debugSetRestTold(value: boolean): void {
    simDebug.debugSetRestTold(this.ctx, value);
  }

  public debugSetFaintHintSeen(value: boolean): void {
    simDebug.debugSetFaintHintSeen(this.ctx, value);
  }

  public debugSetOpeningStay(value: boolean): void {
    simDebug.debugSetOpeningStay(this.ctx, value);
  }

  public debugSetIndoors(value: boolean): void {
    simDebug.debugSetIndoors(this.ctx, value);
  }

  public debugPlaceHouse(anchor: Cell): CommandResult {
    return simDebug.debugPlaceHouse(this.ctx, anchor);
  }

  public debugFinishJob(id: string): CommandResult {
    return simDebug.debugFinishJob(this.ctx, id);
  }

  private tileAt(cell: Cell): Tile {
    return this.ctx.rawTile(cell.x, cell.y) ?? createEmptyTile(Terrain.Tree);
  }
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
    case RejectReason.ShippingFull:
      return "shippingFull";
    case RejectReason.NotSellable:
      return "notSellable";
    case RejectReason.None:
      return "";
  }
}
