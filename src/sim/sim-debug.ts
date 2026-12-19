import { commitMorning, finishFaint } from "./action-runner.js";
import { homeSiteFits, makeSite, resolveHomeJob, siteFits } from "./building-manager.js";
import type { BuildingKind } from "./buildings.js";
import { generateCaveLayerState } from "./cave-rules.js";
import { equipPack, wateringCapacity } from "./commerce-and-bag.js";
import { anomalyCandidatesForKind, eligibleDriftSandCells } from "./drift-and-anomalies.js";
import { HAY_CAPACITY, daysUntilNextMerchant } from "./farm-rules.js";
import { clearRockTileToSoil, growthLimit } from "./farming-actions.js";
import { retargetFurniture } from "./interiors.js";
import { syncQuestDone } from "./quest-blackboard.js";
import { isEligibleSand, refreshBeachShells } from "./shells.js";
import { CommandResult, RejectReason, RodGiftState, Terrain, type Cell } from "./types.js";
import type { WorldContext } from "./world-state.js";

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export function debugPlaceBuilding(
  ctx: WorldContext,
  kind: BuildingKind,
  anchor: Cell,
): CommandResult {
  if (kind === "tent" || kind === "house") {
    return ctx.reject(RejectReason.BadCell);
  }
  const def = ctx.defOf(kind);
  if (def === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!siteFits(ctx, def, anchor, null)) {
    return ctx.reject(RejectReason.IllegalSite);
  }
  ctx.state.sites.push(makeSite(ctx, def, anchor, "built", 0));
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function debugSetRandom(ctx: WorldContext, rng: () => number): void {
  ctx.state.random01 = rng;
}

export function debugSetDay(ctx: WorldContext, day: number): void {
  ctx.state.day = Math.max(1, Math.trunc(day));
  ctx.touch();
}

export function debugSetWatering(ctx: WorldContext, charges: number): void {
  ctx.state.wateringCharges = Math.max(0, Math.trunc(charges));
  ctx.touch();
}

export function debugAddHay(ctx: WorldContext, buildingId: string, count: number): void {
  const site = ctx.state.sites.find((entry) => entry.id === buildingId);
  if (site === undefined) {
    return;
  }
  site.hay = Math.min(HAY_CAPACITY, Math.max(0, site.hay + count));
  ctx.touch();
}

export function debugSetStamina(ctx: WorldContext, value: number): void {
  ctx.state.stamina = clampInt(value, 0, ctx.content.balance.staminaMax);
}

export function debugAddGold(ctx: WorldContext, delta: number): void {
  ctx.state.gold = Math.max(0, ctx.state.gold + delta);
}

export function debugSmashRock(ctx: WorldContext, cell: Cell): boolean {
  const tile = ctx.rawTile(cell.x, cell.y);
  if (tile === null || !clearRockTileToSoil(tile)) {
    return false;
  }
  ctx.touch();
  return true;
}

export function debugPlaceShell(ctx: WorldContext, cell: Cell, itemId: string): boolean {
  if (ctx.state.shells.length >= ctx.content.balance.shells.cap) {
    return false;
  }
  if (!ctx.content.balance.shells.weights.some((entry) => entry.itemId === itemId)) {
    return false;
  }
  if (!isEligibleSand(cell, ctx.state.shells, ctx.content.balance.shells.spacing)) {
    return false;
  }
  ctx.state.shells.push({ x: cell.x, y: cell.y, itemId });
  ctx.touch();
  return true;
}

export function debugClearShells(ctx: WorldContext): void {
  ctx.state.shells = [];
  ctx.touch();
}

export function debugRefreshShells(ctx: WorldContext): void {
  ctx.state.shells = refreshBeachShells(
    ctx.state.shells,
    ctx.content.balance.shells,
    ctx.state.random01,
  );
  ctx.touch();
}

export function debugGive(ctx: WorldContext, item: string, count: number): boolean {
  if (count <= 0) {
    return false;
  }
  if (!ctx.give(item, count)) {
    ctx.state.lastReject = RejectReason.InventoryFull;
    return false;
  }
  ctx.touch();
  return true;
}

export function debugFill(ctx: WorldContext): void {
  ctx.state.stamina = ctx.content.balance.staminaMax;
  ctx.touch();
}

export function debugAddHours(ctx: WorldContext, hours: number): void {
  ctx.state.timeMinutes += hours * 60;
  if (ctx.state.timeMinutes >= ctx.content.balance.dayMinutes) {
    commitMorning(ctx);
  } else {
    ctx.touch();
  }
}

export function debugJump(ctx: WorldContext): void {
  ctx.state.day += daysUntilNextMerchant(ctx.state.day);
  ctx.state.timeMinutes = 0;
  ctx.state.minuteFraction = 0;
  ctx.touch();
}

export function debugSleep(ctx: WorldContext): CommandResult {
  return commitMorning(ctx)
    ? ctx.done(RejectReason.None, true)
    : ctx.reject(RejectReason.SaveFailed);
}

export function debugWaterAll(ctx: WorldContext): void {
  for (const col of ctx.state.tiles) {
    for (const tile of col) {
      if (tile.tilled) {
        tile.watered = true;
      }
    }
  }
  ctx.touch();
}

export function debugGrow(ctx: WorldContext): void {
  for (const col of ctx.state.tiles) {
    for (const tile of col) {
      if (tile.hasCrop && tile.growth < growthLimit(ctx, tile.cropId)) {
        tile.growth += 1;
      }
    }
  }
  ctx.touch();
}

export function debugSetOpeningSeen(ctx: WorldContext, value: boolean): void {
  ctx.state.openingSeen = value;
  ctx.state.replayOpening = false;
  ctx.touch();
}

export function debugSetQuestTill(ctx: WorldContext, value: boolean): void {
  ctx.state.questTill = value;
  syncQuestDone(ctx);
}

export function debugSetQuestPlant(ctx: WorldContext, value: boolean): void {
  ctx.state.questPlant = value;
  syncQuestDone(ctx);
}

export function debugSetQuestWater(ctx: WorldContext, value: boolean): void {
  ctx.state.questWater = value;
  syncQuestDone(ctx);
}

export function debugSetQuestDone(ctx: WorldContext, value: boolean): void {
  if (value) {
    ctx.state.questTill = true;
    ctx.state.questPlant = true;
    ctx.state.questWater = true;
    ctx.state.questDone = true;
  } else {
    ctx.state.questTill = false;
    ctx.state.questPlant = false;
    ctx.state.questWater = false;
    ctx.state.questDone = false;
    if (ctx.state.rodGift !== RodGiftState.Delivered) {
      ctx.state.rodGift = RodGiftState.Inactive;
    }
  }
  ctx.touch();
}

export function debugSetRodGift(ctx: WorldContext, state: RodGiftState): void {
  ctx.state.rodGift = state;
  if (state === RodGiftState.WaitSlot) {
    ctx.state.revision += 1;
    return;
  }
  ctx.touch();
}

export function debugReplayOpening(ctx: WorldContext): void {
  if (!ctx.state.openingSeen) {
    return;
  }
  ctx.state.replayOpening = true;
  ctx.touch();
}

export function debugPresetAxeShop(ctx: WorldContext): void {
  ctx.state.day = 8;
  ctx.state.gold = 100;
  ctx.state.timeMinutes = 0;
  ctx.state.minuteFraction = 0;
  ctx.touch();
}

export function debugSetRestTold(ctx: WorldContext, value: boolean): void {
  ctx.state.restTold = value;
  ctx.touch();
}

export function debugSetFaintHintSeen(ctx: WorldContext, value: boolean): void {
  ctx.state.faintHintSeen = value;
  ctx.touch();
}

export function debugSetOpeningStay(ctx: WorldContext, value: boolean): void {
  ctx.state.openingStay = value;
  ctx.touch();
}

export function debugSetIndoors(ctx: WorldContext, value: boolean): void {
  ctx.state.placeId = value ? "tent" : "outdoors";
  ctx.touch();
}

export function debugPlaceHouse(ctx: WorldContext, anchor: Cell): CommandResult {
  if (!homeSiteFits(ctx, "house", anchor)) {
    return ctx.reject(RejectReason.IllegalSite);
  }
  if (ctx.state.homeSite.kind === "tent") {
    const to = ctx.interiorOf("house");
    if (to !== null) {
      ctx.state.furniture = retargetFurniture(
        ctx.state.furniture,
        ctx.state.homeSite.id,
        to,
        (itemId) => ctx.give(itemId, 1),
      );
    }
  }
  const house = ctx.defOf("house");
  ctx.state.homeSite.kind = "house";
  ctx.state.homeSite.anchor = { ...anchor };
  ctx.state.homeSite.stage = "built";
  ctx.state.homeSite.daysRemaining = 0;
  ctx.state.homeSite.price = 0;
  ctx.state.homeSite.job = "none";
  ctx.state.homeSite.jobAnchor = null;
  ctx.state.homeSite.jobPrice = 0;
  if (house !== null) {
    ctx.state.homeSite.buildDays = house.buildDays;
  }
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function debugFinishJob(ctx: WorldContext, id: string): CommandResult {
  if (id === ctx.state.homeSite.id) {
    if (ctx.state.homeSite.job === "none") {
      return ctx.reject(RejectReason.BadCell);
    }
    resolveHomeJob(ctx);
    ctx.touch();
    return ctx.done(RejectReason.None, true);
  }
  const site = ctx.state.sites.find((entry) => entry.id === id);
  if (site === undefined || site.job === "none") {
    return ctx.reject(RejectReason.BadCell);
  }
  if (site.job === "demolish") {
    ctx.state.animals = ctx.state.animals.filter((animal) => animal.home !== site.id);
    ctx.state.furniture = ctx.state.furniture.filter((piece) => piece.buildingId !== site.id);
    ctx.state.sites = ctx.state.sites.filter((entry) => entry.id !== site.id);
  } else if (site.jobAnchor !== null) {
    site.anchor = { ...site.jobAnchor };
    site.job = "none";
    site.jobAnchor = null;
    site.jobPrice = 0;
  }
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export class SimDebug {
  private readonly ctx: WorldContext;

  constructor(ctx: WorldContext) {
    this.ctx = ctx;
  }

  public setStamina(value: number): void {
    debugSetStamina(this.ctx, value);
  }

  public addGold(delta: number): void {
    debugAddGold(this.ctx, delta);
  }

  public giveItem(item: string, count: number): boolean {
    return debugGive(this.ctx, item, count);
  }

  public equipPack(item: string): boolean {
    return equipPack(this.ctx, item);
  }

  public fillStamina(): void {
    debugFill(this.ctx);
  }

  public addHours(hours: number): void {
    debugAddHours(this.ctx, hours);
  }

  public jumpToNextMerchantDay(): void {
    debugJump(this.ctx);
  }

  public sleepNow(): CommandResult {
    return debugSleep(this.ctx);
  }

  public waterAll(): void {
    debugWaterAll(this.ctx);
  }

  public setDay(day: number): void {
    debugSetDay(this.ctx, day);
  }

  public fillCan(): void {
    debugSetWatering(this.ctx, wateringCapacity(this.ctx));
  }

  public addHay(buildingId: string, count: number): void {
    debugAddHay(this.ctx, buildingId, count);
  }

  public placeBuilding(kind: BuildingKind, anchor: Cell): CommandResult {
    return debugPlaceBuilding(this.ctx, kind, anchor);
  }

  public growAllCrops(): void {
    debugGrow(this.ctx);
  }

  public setOpeningSeen(value: boolean): void {
    debugSetOpeningSeen(this.ctx, value);
  }

  public setQuestTill(value: boolean): void {
    debugSetQuestTill(this.ctx, value);
  }

  public setQuestPlant(value: boolean): void {
    debugSetQuestPlant(this.ctx, value);
  }

  public setQuestWater(value: boolean): void {
    debugSetQuestWater(this.ctx, value);
  }

  public setQuestDone(value: boolean): void {
    debugSetQuestDone(this.ctx, value);
  }

  public setRodGift(state: RodGiftState): void {
    debugSetRodGift(this.ctx, state);
  }

  public replayOpening(): void {
    debugReplayOpening(this.ctx);
  }

  public completeQuest(): void {
    debugSetQuestDone(this.ctx, true);
  }

  public resetQuest(): void {
    debugSetQuestDone(this.ctx, false);
  }

  public presetAxeShop(): void {
    debugPresetAxeShop(this.ctx);
  }

  public smashRock(cell: Cell): boolean {
    return debugSmashRock(this.ctx, cell);
  }

  public placeShell(cell: Cell, itemId: string): boolean {
    return debugPlaceShell(this.ctx, cell, itemId);
  }

  public clearShells(): void {
    debugClearShells(this.ctx);
  }

  public refreshShells(): void {
    debugRefreshShells(this.ctx);
  }

  public setRestTold(value: boolean): void {
    debugSetRestTold(this.ctx, value);
  }

  public setFaintHintSeen(value: boolean): void {
    debugSetFaintHintSeen(this.ctx, value);
  }

  public setOpeningStay(value: boolean): void {
    debugSetOpeningStay(this.ctx, value);
  }

  public setIndoors(value: boolean): void {
    debugSetIndoors(this.ctx, value);
  }

  public placeHouse(anchor: Cell): CommandResult {
    return debugPlaceHouse(this.ctx, anchor);
  }

  public finishBuildingJob(id: string): CommandResult {
    return debugFinishJob(this.ctx, id);
  }

  public revealCaveEntrance(): void {
    const cell = this.ctx.content.caveEntranceCell;
    const tile = this.ctx.rawTile(cell.x, cell.y);
    if (tile !== null) {
      tile.terrain = Terrain.CaveEntrance;
      tile.tilled = false;
      tile.watered = false;
      tile.hasCrop = false;
      tile.growth = 0;
      tile.cropId = "";
      tile.sprinkler = null;
    }
    this.ctx.state.caveRevealed = true;
    this.ctx.state.caveEntrancePending = false;
    this.ctx.touch();
  }

  public enterCaveNow(): void {
    if (!this.ctx.state.caveRevealed) {
      this.revealCaveEntrance();
    }
    const layer1 = this.ctx.content.caveLayer1;
    if (this.ctx.state.caveDay !== this.ctx.state.day) {
      this.ctx.state.caveLayers = {};
      this.ctx.state.caveDay = this.ctx.state.day;
    }
    const existing = this.ctx.state.caveLayers[layer1.id];
    if (existing === undefined) {
      this.ctx.state.caveLayers[layer1.id] = generateCaveLayerState(
        layer1,
        this.ctx.content.caveMonsters,
        this.ctx.state.random01,
      );
    } else {
      existing.playerCell = { ...layer1.spawnCell };
    }
    this.ctx.state.placeId = layer1.id;
    this.ctx.touch();
  }

  public unlockCaveLayer2(): void {
    if (!this.ctx.state.caveRevealed) {
      this.revealCaveEntrance();
    }
    this.ctx.state.caveLayer2Unlocked = true;
    this.ctx.touch();
  }

  public enterCaveLayer2Now(): void {
    this.unlockCaveLayer2();
    const layer2 = this.ctx.content.caveLayer2;
    if (this.ctx.state.caveDay !== this.ctx.state.day) {
      this.ctx.state.caveLayers = {};
      this.ctx.state.caveDay = this.ctx.state.day;
    }
    const existing = this.ctx.state.caveLayers[layer2.id];
    if (existing === undefined) {
      this.ctx.state.caveLayers[layer2.id] = generateCaveLayerState(
        layer2,
        this.ctx.content.caveMonsters,
        this.ctx.state.random01,
      );
    } else {
      existing.playerCell = { ...layer2.spawnCell };
    }
    this.ctx.state.placeId = layer2.id;
    this.ctx.touch();
  }

  public grantCopperHammerAndKiln(): void {
    const inv = this.ctx.state.inventory;
    if (inv.count("hammer_copper") === 0) {
      if (inv.count("hammer") > 0) {
        inv.replaceFirst("hammer", "hammer_copper");
      } else {
        this.ctx.give("hammer_copper", 1);
      }
    }
    this.ctx.give("cave_ore", 10);
    this.ctx.give("cave_crystal", 5);
    this.ctx.give("cave_kiln_core", 10);
    this.ctx.touch();
  }

  public spawnDriftRelicNow(): boolean {
    if (this.ctx.state.beachDrift !== null) {
      return false;
    }
    const nextEntry = this.ctx.content.driftRelics.relics.find(
      (entry) => !this.ctx.state.collectedFragments.includes(entry.itemId),
    );
    if (nextEntry === undefined) {
      return false;
    }
    const eligible = eligibleDriftSandCells(this.ctx.state.shells);
    const cell = eligible[Math.floor(this.ctx.state.random01() * eligible.length)] ?? eligible[0];
    if (cell === undefined) {
      return false;
    }
    this.ctx.state.beachDrift = { x: cell.x, y: cell.y, itemId: nextEntry.itemId };
    this.ctx.state.driftMissDays = 0;
    this.ctx.touch();
    return true;
  }

  public toggleSurfaceAnomalyNow(): boolean {
    const nextKind =
      this.ctx.state.surfaceAnomaly?.kind === "neat_pebbles" ? "wet_clay_prints" : "neat_pebbles";
    const candidates = anomalyCandidatesForKind(
      this.ctx,
      nextKind,
      [],
      [],
      this.ctx.state.shells,
      this.ctx.state.beachDrift,
    );
    const cell =
      candidates[Math.floor(this.ctx.state.random01() * candidates.length)] ?? candidates[0];
    if (cell === undefined) {
      return false;
    }
    this.ctx.state.surfaceAnomaly = { x: cell.x, y: cell.y, kind: nextKind };
    this.ctx.touch();
    return true;
  }

  public resetContextualDialogues(): void {
    this.ctx.state.seenContextualDialogues = [];
    this.ctx.state.merchantContextLineDay = -1;
    this.ctx.touch();
  }

  public exitCaveNow(): void {
    if (this.ctx.state.placeId.startsWith("cave_")) {
      this.ctx.state.caveReturnedOnce = true;
    }
    if (this.ctx.state.placeId === this.ctx.content.caveLayer2.id) {
      this.ctx.state.caveLayer2ReturnedOnce = true;
    }
    this.ctx.state.placeId = "outdoors";
    this.ctx.touch();
  }

  public refreshCaveToday(): void {
    this.ctx.state.caveLayers = {
      [this.ctx.content.caveLayer1.id]: generateCaveLayerState(
        this.ctx.content.caveLayer1,
        this.ctx.content.caveMonsters,
        this.ctx.state.random01,
      ),
      [this.ctx.content.caveLayer2.id]: generateCaveLayerState(
        this.ctx.content.caveLayer2,
        this.ctx.content.caveMonsters,
        this.ctx.state.random01,
      ),
    };
    this.ctx.state.caveDay = this.ctx.state.day;
    this.ctx.touch();
  }

  public resetFragments(): void {
    this.ctx.state.collectedFragments = [];
    this.ctx.touch();
  }

  public setHp(value: number): void {
    this.ctx.state.hp = clampInt(value, 0, this.ctx.state.maxHp);
    this.ctx.touch();
  }

  public damageHp(amount: number): CommandResult {
    return this.simulateCaveHit(amount);
  }

  public fillHp(): void {
    this.ctx.state.hp = this.ctx.state.maxHp;
    this.ctx.touch();
  }

  public zeroStamina(): void {
    this.ctx.state.stamina = 0;
    this.ctx.touch();
  }

  public simulateCaveHit(damage = 12): CommandResult {
    this.ctx.state.hp = Math.max(0, this.ctx.state.hp - Math.max(0, Math.trunc(damage)));
    this.ctx.touch();
    if (this.ctx.state.hp === 0) {
      this.ctx.state.caveEvadeCooldown = 0;
      if (this.ctx.state.placeId.startsWith("cave_")) {
        this.ctx.state.caveReturnedOnce = true;
      }
      if (this.ctx.state.placeId === this.ctx.content.caveLayer2.id) {
        this.ctx.state.caveLayer2ReturnedOnce = true;
      }
      return finishFaint(this.ctx);
    }
    return CommandResult.success();
  }

  public setupCaveSoftlockDemo(): void {
    this.enterCaveNow();
    const layer1Id = this.ctx.content.caveLayer1.id;
    const cave = this.ctx.state.caveLayers[layer1Id];
    if (cave === undefined) {
      return;
    }
    cave.playerCell = { x: 13, y: 3 };
    cave.lastPlayerDir = { dx: -1, dy: 0 };
    // Ensure ore at (13,4) and clear (12,3), (14,3), (13,3) of ores
    cave.ores = cave.ores.filter(
      (o) =>
        !(
          (o.x === 13 && o.y === 3) ||
          (o.x === 12 && o.y === 3) ||
          (o.x === 14 && o.y === 3) ||
          (o.x === 13 && o.y === 4)
        ),
    );
    cave.ores.push({ id: "ore-softlock", x: 13, y: 4, kind: "clay" });
    // Ensure two tuantuan at (12,3) and (14,3)
    cave.monsters = cave.monsters.filter(
      (m) =>
        !(
          (m.x === 13 && m.y === 3) ||
          (m.x === 12 && m.y === 3) ||
          (m.x === 14 && m.y === 3) ||
          (m.x === 13 && m.y === 4)
        ),
    );
    cave.monsters.push(
      {
        id: "m-softlock-w",
        kind: "tuantuan",
        x: 12,
        y: 3,
        hp: 3,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
      },
      {
        id: "m-softlock-e",
        kind: "tuantuan",
        x: 14,
        y: 3,
        hp: 3,
        stance: "idle",
        aimDx: 0,
        aimDy: 0,
      },
    );
    // Remove hammers and set stamina to 0
    const inv = this.ctx.state.inventory;
    inv.tryRemove("hammer", inv.count("hammer"));
    inv.tryRemove("hammer_copper", inv.count("hammer_copper"));
    this.ctx.state.stamina = 0;
    this.ctx.state.caveEvadeCooldown = 0;
    this.ctx.touch();
  }

  public teleportCaveCell(cell: Cell): void {
    const cave = this.ctx.state.caveLayers[this.ctx.state.placeId];
    if (cave === undefined) {
      return;
    }
    cave.playerCell = { x: cell.x, y: cell.y };
    this.ctx.touch();
  }

  public discoverAllPaintedDoors(): void {
    for (const door of this.ctx.content.cavePaintedDoors) {
      if (!this.ctx.state.discoveredPaintedDoors.includes(door.id)) {
        this.ctx.state.discoveredPaintedDoors.push(door.id);
      }
    }
    this.ctx.touch();
  }

  public resetPaintedDoors(): void {
    this.ctx.state.discoveredPaintedDoors = [];
    this.ctx.touch();
  }

  public setGhostWallActive(active: boolean): void {
    this.ctx.state.ghostWall = active
      ? { direction: 1, steps: 6, active: true }
      : { direction: 0, steps: 0, active: false };
    this.ctx.touch();
  }
}
