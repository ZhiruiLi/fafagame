import { advancedSites } from "./building-manager.js";
import type { BuildingProgress, InteriorPlot } from "./buildings.js";
import { shippingEstimatedGold } from "./commerce-and-bag.js";
import {
  refreshBeachDrift,
  refreshSurfaceAnomaly,
  type BeachDriftState,
  type SurfaceAnomalyState,
} from "./drift-and-anomalies.js";
import { advanceAnimals, isMerchantDay, seasonOf, type BarnAnimal } from "./farm-rules.js";
import {
  growOvernight,
  growPlots,
  sprinkle,
  tryRevealPendingCaveEntrance,
} from "./farming-actions.js";
import {
  applySave,
  captureSave,
  remainingRocks,
  restoreInventory,
  serializeSaveDto,
  writeSite,
} from "./save-codec.js";
import { refreshBeachShells, type BeachShell } from "./shells.js";
import {
  CommandResult,
  RejectReason,
  type SaveBuildingDto,
  type SaveDto,
  type SaveGoodsDto,
  type SaveTileDto,
} from "./types.js";
import type { WorldContext } from "./world-state.js";

export interface ActionCostOptions {
  readonly stamina: number;
  readonly minutes: number;
  readonly dayEndOk: boolean;
  readonly allowZeroStamina?: boolean;
  readonly onFaint?: () => void;
  readonly onDayEnd?: () => void;
  readonly ignoreDayEndSaveFailure?: boolean;
}

export interface TimedActionOptions extends ActionCostOptions {
  readonly checkDayBefore?: boolean;
  readonly gate?: () => CommandResult | null;
  readonly effect: () => boolean;
}

export function finishFaint(ctx: WorldContext, cleanup?: () => void): CommandResult {
  cleanup?.();
  const first = !ctx.state.faintHintSeen;
  ctx.state.faintHintSeen = true;
  if (!commitMorning(ctx)) {
    if (first) {
      ctx.state.faintHintSeen = false;
    }
    return ctx.reject(RejectReason.SaveFailed);
  }
  return CommandResult.success().withFaint(first);
}

export function commitActionCost(ctx: WorldContext, options: ActionCostOptions): CommandResult {
  ctx.state.stamina = Math.max(0, ctx.state.stamina - options.stamina);
  ctx.state.timeMinutes += options.minutes;
  ctx.touch();
  if (options.allowZeroStamina !== true && ctx.state.stamina === 0) {
    return finishFaint(ctx, options.onFaint);
  }
  if (ctx.state.timeMinutes >= ctx.content.balance.dayMinutes) {
    options.onDayEnd?.();
    const saved = commitMorning(ctx);
    if (!saved && options.ignoreDayEndSaveFailure !== true) {
      return ctx.reject(RejectReason.SaveFailed);
    }
    return ctx.done(RejectReason.DayEnded, options.dayEndOk);
  }
  return ctx.done(RejectReason.None, true);
}

export function runTimedAction(ctx: WorldContext, options: TimedActionOptions): CommandResult {
  if (ctx.state.isFishing) {
    return ctx.reject(RejectReason.AlreadyFishing);
  }
  if (options.checkDayBefore !== false && ctx.state.timeMinutes >= ctx.content.balance.dayMinutes) {
    commitMorning(ctx);
    return ctx.reject(RejectReason.DayEnded);
  }
  if (options.gate !== undefined) {
    const failed = options.gate();
    if (failed !== null) {
      return failed;
    }
  }
  if (ctx.state.stamina < options.stamina) {
    return ctx.reject(RejectReason.NotEnoughStamina);
  }
  const rejectBefore = ctx.state.lastReject;
  if (!options.effect()) {
    if (ctx.state.lastReject === rejectBefore) {
      ctx.state.lastReject = RejectReason.BadCell;
    }
    return CommandResult.fail(ctx.state.lastReject);
  }
  return commitActionCost(ctx, options);
}

export function advanceClock(ctx: WorldContext, realSeconds: number): CommandResult {
  if (realSeconds <= 0) {
    return ctx.done(RejectReason.None, true);
  }
  ctx.state.minuteFraction += realSeconds * ctx.content.balance.minutesPerRealSecond;
  const whole = Math.trunc(ctx.state.minuteFraction);
  ctx.state.minuteFraction -= whole;
  if (whole <= 0) {
    return ctx.done(RejectReason.None, true);
  }
  ctx.state.timeMinutes += whole;
  if (ctx.state.timeMinutes >= ctx.content.balance.dayMinutes) {
    ctx.state.isFishing = false;
    return commitMorning(ctx)
      ? ctx.done(RejectReason.DayEnded, true)
      : ctx.reject(RejectReason.SaveFailed);
  }
  return ctx.done(RejectReason.None, true);
}

// --- 6-phase morning pipeline ---

// Phase 1: outdoor farm & greenhouse crop growth + sprinklers
function phaseFarmAndGreenhouse(
  ctx: WorldContext,
  cells: readonly SaveTileDto[],
  nextDay: number,
  seasonChanged: boolean,
): {
  readonly nextCells: SaveTileDto[];
  readonly grownGreenhouse: ReadonlyMap<string, InteriorPlot[]>;
} {
  const grown = cells.map((tile) => growOvernight(ctx, tile, nextDay, seasonChanged));
  const nextCells = sprinkle(ctx, grown);
  const grownGreenhouse = new Map<string, InteriorPlot[]>();
  for (const site of ctx.state.sites) {
    if (site.kind === "greenhouse") {
      grownGreenhouse.set(site.id, growPlots(ctx, site.plots));
    }
  }
  return { nextCells, grownGreenhouse };
}

// Phase 2: building jobs (demolish / relocate / home upgrade) & overnight construction progress
function phaseBuildingsAndJobs(ctx: WorldContext): ReadonlyMap<string, BuildingProgress> {
  ctx.resolveJobs();
  return advancedSites(ctx);
}

// Phase 3: livestock feeding & egg/milk production, merged into next building snapshots
function phaseLivestock(
  ctx: WorldContext,
  buildingProgress: ReadonlyMap<string, BuildingProgress>,
  grownGreenhouse: ReadonlyMap<string, InteriorPlot[]>,
): { readonly animals: BarnAnimal[]; readonly nextBuildings: SaveBuildingDto[] } {
  const hayNow: Record<string, number> = {};
  for (const site of ctx.state.sites) {
    hayNow[site.id] = site.hay;
  }
  const animalStep = advanceAnimals(ctx.state.animals, hayNow, ctx.state.random01);
  const nextBuildings = ctx.state.sites.map((site) => {
    const progressed = buildingProgress.get(site.id) ?? {
      stage: site.stage,
      daysRemaining: site.daysRemaining,
    };
    const plots =
      site.kind === "greenhouse"
        ? (grownGreenhouse.get(site.id) ?? growPlots(ctx, site.plots))
        : site.plots.map((plot) => ({ ...plot }));
    return writeSite({
      ...site,
      stage: progressed.stage,
      daysRemaining: progressed.daysRemaining,
      hay: animalStep.hay[site.id] ?? site.hay,
      plots,
    });
  });
  return { animals: animalStep.animals, nextBuildings };
}

// Phase 4: merchant-day shipping bin settlement
function phaseShippingPayout(
  ctx: WorldContext,
  nextDay: number,
): { readonly shippedGold: number; readonly nextShipping: SaveGoodsDto[] } {
  const merchantMorning = isMerchantDay(nextDay);
  const shippedGold = merchantMorning ? shippingEstimatedGold(ctx) : 0;
  const nextShipping = merchantMorning ? [] : ctx.state.shipping.map((stack) => ({ ...stack }));
  return { shippedGold, nextShipping };
}

// Phase 5: beach shell refresh (avoids beachDrift cell, independent of drift)
function phaseBeachShells(ctx: WorldContext): BeachShell[] {
  return refreshBeachShells(
    ctx.state.shells,
    ctx.content.balance.shells,
    ctx.state.random01,
    ctx.state.beachDrift,
  );
}

// Phase 6: return player to bed, reset morning state, persist with rollback on write failure
function phaseMorningReset(
  ctx: WorldContext,
  captured: SaveDto,
  nextDay: number,
  nextCells: SaveTileDto[],
  animals: BarnAnimal[],
  nextBuildings: SaveBuildingDto[],
  shippedGold: number,
  nextShipping: SaveGoodsDto[],
  nextShells: BeachShell[],
  nextDrift: BeachDriftState | null,
  nextDriftMissDays: number,
  nextAnomaly: SurfaceAnomalyState | null,
  nextCaveReturnedOnce: boolean,
  nextCaveLayer2ReturnedOnce: boolean,
): boolean {
  const after = captureSave(ctx);
  const next: SaveDto = {
    ...after,
    openingStay: ctx.state.restTold ? false : captured.openingStay,
    indoors: true,
    location: "tent",
    day: nextDay,
    rodGift:
      captured.rodGift === "ready" && !isMerchantDay(nextDay) ? "waitMerchant" : captured.rodGift,
    timeMinutes: 0,
    stamina: ctx.content.balance.staminaMax,
    hp: ctx.state.maxHp,
    maxHp: ctx.state.maxHp,
    gold: after.gold + shippedGold,
    cells: nextCells,
    wateringCharges: ctx.state.wateringCharges,
    hayCoop: 0,
    hayBarn: 0,
    animals,
    buildings: nextBuildings,
    home: writeSite(ctx.state.homeSite),
    furniture: ctx.state.furniture.map((piece) => ({ ...piece })),
    shipping: nextShipping,
    rocks: remainingRocks(ctx),
    shells: nextShells,
    caveDay: 0,
    caveLayers: {},
    caveReturnedOnce: nextCaveReturnedOnce,
    caveLayer2ReturnedOnce: nextCaveLayer2ReturnedOnce,
    beachDrift: nextDrift,
    driftMissDays: nextDriftMissDays,
    surfaceAnomaly: nextAnomaly,
  };

  if (ctx.state.saveStorage !== null && !ctx.state.saveStorage.write(serializeSaveDto(next))) {
    applySave(ctx, captured);
    restoreInventory(ctx, captured);
    return false;
  }

  applySave(ctx, next);
  tryRevealPendingCaveEntrance(ctx);
  ctx.state.minuteFraction = 0;
  ctx.state.caveEvadeCooldown = 0;
  ctx.touch();
  return true;
}

export function commitMorning(ctx: WorldContext): boolean {
  const captured = captureSave(ctx);
  const nextDay = captured.day + 1;
  const seasonChanged = seasonOf(nextDay) !== seasonOf(captured.day);

  const { nextCells, grownGreenhouse } = phaseFarmAndGreenhouse(
    ctx,
    captured.cells,
    nextDay,
    seasonChanged,
  );
  const buildingProgress = phaseBuildingsAndJobs(ctx);
  const { animals, nextBuildings } = phaseLivestock(ctx, buildingProgress, grownGreenhouse);
  const { shippedGold, nextShipping } = phaseShippingPayout(ctx, nextDay);
  const nextShells = phaseBeachShells(ctx);
  const wasInCave = ctx.state.placeId.startsWith("cave_");
  const wasInCave2 = ctx.state.placeId === ctx.content.caveLayer2.id;
  const nextCaveReturnedOnce = ctx.state.caveReturnedOnce || wasInCave;
  const nextCaveLayer2ReturnedOnce = ctx.state.caveLayer2ReturnedOnce || wasInCave2;

  const driftResult = refreshBeachDrift(
    ctx.state.beachDrift,
    ctx.state.driftMissDays,
    ctx.content.driftRelics,
    nextDay,
    ctx.state.collectedFragments,
    nextCaveReturnedOnce,
    nextCaveLayer2ReturnedOnce,
    nextShells,
    ctx.state.random01,
  );
  const nextAnomaly = refreshSurfaceAnomaly(
    ctx,
    nextDay,
    nextCells,
    nextBuildings,
    nextShells,
    driftResult.beachDrift,
    nextCaveReturnedOnce,
    nextCaveLayer2ReturnedOnce,
    ctx.state.random01,
  );

  return phaseMorningReset(
    ctx,
    captured,
    nextDay,
    nextCells,
    animals,
    nextBuildings,
    shippedGold,
    nextShipping,
    nextShells,
    driftResult.beachDrift,
    driftResult.driftMissDays,
    nextAnomaly,
    nextCaveReturnedOnce,
    nextCaveLayer2ReturnedOnce,
  );
}
