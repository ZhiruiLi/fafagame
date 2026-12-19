import {
  cellKey,
  emptyPlots,
  plotAt,
  type BuildingJob,
  type InteriorPlot,
  type PlacedBuilding,
} from "./buildings.js";
import {
  captureCaveState,
  generateCaveLayerState,
  resetGhostWall,
  restoreCaveState,
} from "./cave-rules.js";
import { parseRodGiftState, writeRodGiftState } from "./dialogue-flow.js";
import { isCaveEntranceCellEmpty } from "./farming-actions.js";
import { parseQuality } from "./farm-rules.js";
import type { PlacedFurniture } from "./interiors.js";
import { MAP_HEIGHT, MAP_WIDTH, mapTerrain } from "./island-map.js";
import { findBehavior } from "./items.js";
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
  RodGiftState,
  Terrain,
  sameCell,
  type CaveMonsterStance,
  type CaveOreKind,
  type Cell,
  type SaveBuildingDto,
  type SaveCaveLayerDto,
  type SaveCaveMonsterDto,
  type SaveCaveOreDto,
  type SaveDriftRelicDto,
  type SaveDto,
  type SaveFurnitureDto,
  type SavePlotDto,
  type SaveShellDto,
  type SaveSlotDto,
  type SaveSurfaceAnomalyDto,
  type SaveTileDto,
  type SurfaceAnomalyKind,
  type Tile,
} from "./types.js";
import {
  PLAYER_MAX_HP,
  createDefaultHome,
  type ShippingEntry,
  type WorldContext,
} from "./world-state.js";

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export function isSupportedSaveVersion(version: number): boolean {
  return (
    version === 1 ||
    version === 2 ||
    version === 3 ||
    version === 4 ||
    version === 5 ||
    version === 6 ||
    version === 7 ||
    version === 8 ||
    version === 9 ||
    version === 10 ||
    version === 11 ||
    version === 12
  );
}

// --- Sub-domain codec: core stats, inventory, pose, shipping ---

const codecCore = {
  apply(ctx: WorldContext, dto: SaveDto): void {
    ctx.state.day = dto.day;
    ctx.state.timeMinutes = dto.timeMinutes;
    ctx.state.stamina = dto.stamina;
    const maxHp =
      dto.version >= 12 && dto.maxHp !== undefined && Number.isFinite(dto.maxHp) && dto.maxHp > 0
        ? Math.trunc(dto.maxHp)
        : PLAYER_MAX_HP;
    ctx.state.maxHp = maxHp;
    ctx.state.hp =
      dto.version >= 12 && dto.hp !== undefined && Number.isFinite(dto.hp)
        ? clampInt(dto.hp, 0, maxHp)
        : maxHp;
    ctx.state.caveEvadeCooldown = 0;
    ctx.state.gold = dto.gold;
    if (dto.wateringCharges !== undefined) {
      ctx.state.wateringCharges = dto.wateringCharges;
    }
    const shipping: ShippingEntry[] = [];
    for (const stack of dto.shipping ?? []) {
      if (stack.id.length === 0 || stack.count <= 0) {
        continue;
      }
      const maxStack = Math.max(1, ctx.content.catalog.find(stack.id)?.maxStack ?? 99);
      let remaining = stack.count;
      while (remaining > 0) {
        const chunk = Math.min(maxStack, remaining);
        shipping.push({ id: stack.id, count: chunk, quality: stack.quality });
        remaining -= chunk;
      }
    }
    ctx.state.shipping = shipping;
  },

  loadSlotAndPose(ctx: WorldContext, dto: SaveDto): void {
    const maxSlot = Math.max(0, ctx.state.inventory.hotbarSlots - 1);
    ctx.state.selectedSlot = clampInt(dto.selectedSlot, 0, maxSlot);
    ctx.state.pose = { x: dto.poseX, z: dto.poseZ, yaw: dto.poseYaw };
  },

  restoreInventory(ctx: WorldContext, dto: SaveDto): void {
    const { inventory } = ctx.state;
    const { catalog } = ctx.content;
    if (dto.version >= 2) {
      let capacity = inventory.baseSlots;
      if (dto.equippedPack !== null && dto.equippedPack.length > 0) {
        const pack = catalog.find(dto.equippedPack);
        const bonus = pack !== null ? findBehavior(pack, "backpack") : null;
        if (bonus !== null) {
          capacity = Math.max(capacity, bonus.slots);
        }
      }
      inventory.load(dto.slots, dto.equippedPack, capacity);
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
      const def = catalog.find(id);
      if (def === null) {
        continue;
      }
      inventory.tryRemove(id, inventory.count(id));
      inventory.tryAdd(id, value, def.maxStack);
    }
  },
};

// --- Sub-domain codec: quest, dialogue flags & location ---

const codecQuest = {
  copy(ctx: WorldContext, dto: SaveDto): void {
    const { state } = ctx;
    state.openingSeen = dto.openingSeen;
    state.questTill = dto.questTill;
    state.questPlant = dto.questPlant;
    state.questWater = dto.questWater;
    state.questDone = dto.questDone;
    state.rodGift = parseRodGiftState(dto.rodGift);
    state.restTold = dto.restTold;
    state.openingStay = dto.openingStay;
    state.faintHintSeen = dto.faintHintSeen;
    state.placeId =
      dto.version >= 6
        ? (dto.location ?? (dto.indoors ? "tent" : "outdoors"))
        : dto.indoors
          ? "tent"
          : "outdoors";
    state.replayOpening = false;
  },

  read(ctx: WorldContext, dto: SaveDto): void {
    const { state } = ctx;
    if (dto.version < 3) {
      state.openingSeen = true;
      state.questTill = true;
      state.questPlant = true;
      state.questWater = true;
      state.questDone = true;
      state.rodGift = RodGiftState.Delivered;
      state.restTold = true;
      state.openingStay = false;
      state.faintHintSeen = false;
      state.placeId = "outdoors";
      state.replayOpening = false;
      return;
    }

    codecQuest.copy(ctx, dto);
    if (dto.version < 4) {
      if (state.rodGift !== RodGiftState.Delivered) {
        state.rodGift = RodGiftState.Inactive;
      }
      state.restTold = state.rodGift === RodGiftState.Delivered;
      state.openingStay = !state.restTold;
      state.faintHintSeen = false;
      state.placeId = "outdoors";
    }
    ctx.settleRodAfterDayChange();
  },
};

// --- Sub-domain codec: farm tiles ---

function legacyGreenhouse(dto: SaveDto, x: number, y: number): boolean {
  return dto.version < 6 && x >= 12 && x <= 14 && y >= 10 && y <= 12;
}

const codecFarm = {
  capture(ctx: WorldContext): SaveTileDto[] {
    const cells: SaveTileDto[] = [];
    for (let x = 0; x < MAP_WIDTH; x += 1) {
      for (let y = 0; y < MAP_HEIGHT; y += 1) {
        const tile = ctx.rawTile(x, y);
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
    return cells;
  },

  restore(ctx: WorldContext, dto: SaveDto, strictBounds: boolean): void {
    for (const tile of dto.cells) {
      if (legacyGreenhouse(dto, tile.x, tile.y)) {
        continue;
      }
      const cell = ctx.rawTile(tile.x, tile.y);
      if (cell === null) {
        if (strictBounds) {
          throw new Error("Save tile out of bounds.");
        }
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
  },
};

// --- Sub-domain codec: buildings, home, furniture & animals ---

export function writeSite(site: PlacedBuilding): SaveBuildingDto {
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

function readPlaced(raw: SaveBuildingDto, plots: InteriorPlot[]): PlacedBuilding {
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

const codecBuildings = {
  restoreSites(ctx: WorldContext, dto: SaveDto): void {
    const { state } = ctx;
    if (dto.version < 6) {
      state.sites = [];
      state.animals = [];
      state.siteSeq = 1;
      state.animalSeq = 1;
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
      sites.push(readPlaced(raw, plots));
    }
    state.sites = sites;
    state.siteSeq = sites.reduce((max, site) => {
      const parsed = Number.parseInt(site.id.replace("b-", ""), 10);
      return Number.isFinite(parsed) ? Math.max(max, parsed + 1) : max;
    }, 1);
    state.animals = (dto.animals ?? [])
      .filter((animal) => sites.some((site) => site.id === animal.home))
      .map((animal) => ({ ...animal }));
  },

  restoreHome(ctx: WorldContext, dto: SaveDto): void {
    const { state } = ctx;
    if (dto.version < 7 || dto.home === undefined) {
      state.homeSite = createDefaultHome(ctx.content.buildings);
      state.furniture = [];
      return;
    }
    const raw = dto.home;
    if ((raw.kind !== "tent" && raw.kind !== "house") || raw.stage !== "built") {
      state.homeSite = createDefaultHome(ctx.content.buildings);
      state.furniture = [];
      return;
    }
    state.homeSite = readPlaced(raw, []);
    state.homeSite.id = "tent";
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
    state.furniture = furniture;
  },

  recomputeAnimalSeq(ctx: WorldContext): void {
    ctx.state.animalSeq = ctx.state.animals.reduce((max, animal) => {
      const parsed = Number.parseInt(animal.id.replace("animal-", ""), 10);
      return Number.isFinite(parsed) ? Math.max(max, parsed + 1) : max;
    }, 1);
  },
};

// --- Sub-domain codec: rocks & beach shells ---

function clearRockTile(tile: Tile): void {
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

function rockCellOccupied(ctx: WorldContext, cell: Cell): boolean {
  if (ctx.reservedCells(null).some((taken) => sameCell(taken, cell))) {
    return true;
  }
  const tile = ctx.rawTile(cell.x, cell.y);
  if (tile === null) {
    return true;
  }
  if (tile.tilled || tile.hasCrop) {
    return true;
  }
  return tile.sprinkler !== null && tile.sprinkler.length > 0;
}

function dropOccupiedRocks(ctx: WorldContext): void {
  for (const cell of ctx.content.rocks) {
    if (!rockCellOccupied(ctx, cell)) {
      continue;
    }
    const tile = ctx.rawTile(cell.x, cell.y);
    if (tile === null) {
      continue;
    }
    tile.terrain = mapTerrain(cell.x, cell.y);
  }
}

export function remainingRocks(ctx: WorldContext): Cell[] {
  return ctx.content.rocks
    .filter((cell) => ctx.rawTile(cell.x, cell.y)?.terrain === Terrain.Rock)
    .map((cell) => ({ x: cell.x, y: cell.y }));
}

const codecRocksShells = {
  restore(ctx: WorldContext, dto: SaveDto): void {
    if (dto.version < 8) {
      dropOccupiedRocks(ctx);
      ctx.state.shells = [];
      return;
    }
    const still = new Set((dto.rocks ?? []).map((cell) => cellKey(cell)));
    for (const cell of ctx.content.rocks) {
      const tile = ctx.rawTile(cell.x, cell.y);
      if (tile === null) {
        continue;
      }
      if (still.has(cellKey(cell))) {
        clearRockTile(tile);
      } else {
        tile.terrain = Terrain.Soil;
      }
    }
    ctx.state.shells = (dto.shells ?? []).map((shell) => ({
      x: shell.x,
      y: shell.y,
      itemId: shell.itemId,
    }));
  },
};

const codecCave = {
  restore(ctx: WorldContext, dto: SaveDto): void {
    const { state } = ctx;
    const entrance = ctx.content.caveEntranceCell;
    const entranceTile = ctx.rawTile(entrance.x, entrance.y);
    resetGhostWall(ctx);

    if (dto.version <= 8) {
      state.collectedFragments = [];
      state.caveDay = 0;
      state.caveLayers = {};
      state.caveLayer2Unlocked = false;
      state.caveLayer2ReturnedOnce = false;
      state.caveReturnedOnce = false;
      state.seenContextualDialogues = [];
      state.merchantContextLineDay = -1;
      state.beachDrift = null;
      state.driftMissDays = 0;
      state.surfaceAnomaly = null;
      state.discoveredPaintedDoors = [];

      if (entranceTile?.terrain === Terrain.Rock) {
        // Case A: rock is still intact.
        state.caveRevealed = false;
        state.caveEntrancePending = false;
      } else if (entranceTile !== null && isCaveEntranceCellEmpty(ctx)) {
        // Case B: already smashed and empty -> reveal immediately.
        entranceTile.terrain = Terrain.CaveEntrance;
        entranceTile.tilled = false;
        entranceTile.watered = false;
        state.caveRevealed = true;
        state.caveEntrancePending = false;
      } else {
        // Case C: already smashed but occupied by crop/sprinkler/building -> preserve player assets.
        state.caveRevealed = false;
        state.caveEntrancePending = true;
      }
      return;
    }

    state.caveRevealed = dto.caveRevealed === true;
    state.caveEntrancePending = dto.caveEntrancePending === true;
    state.collectedFragments = [...(dto.collectedFragments ?? [])];
    state.caveDay = dto.caveDay ?? 0;
    state.caveLayer2Unlocked = dto.caveLayer2Unlocked === true;
    state.caveLayer2ReturnedOnce = dto.caveLayer2ReturnedOnce === true;
    state.caveReturnedOnce = dto.caveReturnedOnce === true;
    state.beachDrift = dto.beachDrift ? { ...dto.beachDrift } : null;
    state.driftMissDays = Math.max(0, dto.driftMissDays ?? 0);
    state.surfaceAnomaly = dto.surfaceAnomaly ? { ...dto.surfaceAnomaly } : null;
    state.discoveredPaintedDoors = dto.version >= 11 ? [...(dto.discoveredPaintedDoors ?? [])] : [];

    // Migrate caveState (v9) -> caveLayers["cave_1"] (v10)
    const layers: Record<string, ReturnType<typeof restoreCaveState>> = {};
    if (dto.caveLayers !== undefined) {
      for (const [layerId, layerDto] of Object.entries(dto.caveLayers)) {
        layers[layerId] = restoreCaveState(layerDto);
      }
    } else if (dto.version <= 9 && dto.caveState !== undefined) {
      layers[ctx.content.caveLayer1.id] = restoreCaveState(dto.caveState);
    }
    state.caveLayers = layers;

    // Migrate merchantCaveLineSeen (v9) -> seenContextualDialogues (v10)
    if (dto.seenContextualDialogues !== undefined) {
      state.seenContextualDialogues = [...dto.seenContextualDialogues];
    } else {
      const legacyCount = clampInt(dto.merchantCaveLineSeen ?? 0, 0, 3);
      const migrated: string[] = [];
      for (let i = 1; i <= legacyCount; i += 1) {
        migrated.push(`merchant_cave_${String(i)}`);
      }
      state.seenContextualDialogues = migrated;
    }
    state.merchantContextLineDay = dto.merchantContextLineDay ?? -1;

    if (state.caveRevealed && entranceTile !== null) {
      entranceTile.terrain = Terrain.CaveEntrance;
      entranceTile.tilled = false;
      entranceTile.watered = false;
    }

    if (
      state.placeId === ctx.content.caveLayer1.id ||
      state.placeId === ctx.content.caveLayer2.id
    ) {
      const layerDef =
        state.placeId === ctx.content.caveLayer2.id
          ? ctx.content.caveLayer2
          : ctx.content.caveLayer1;
      if (state.caveLayers[layerDef.id] === undefined || state.caveDay !== state.day) {
        state.caveLayers[layerDef.id] = generateCaveLayerState(
          layerDef,
          ctx.content.caveMonsters,
          state.random01,
        );
        state.caveDay = state.day;
      }
      if (state.hp <= 0) {
        state.hp = state.maxHp;
      }
    }
  },
};

// --- Public codec operations ---

export function restoreInventory(ctx: WorldContext, dto: SaveDto): void {
  codecCore.restoreInventory(ctx, dto);
}

export function captureSave(ctx: WorldContext): SaveDto {
  const { state } = ctx;
  const caveLayers: Record<string, SaveCaveLayerDto> = {};
  for (const [layerId, layerState] of Object.entries(state.caveLayers)) {
    const captured = captureCaveState(layerState);
    if (captured !== undefined) {
      caveLayers[layerId] = captured;
    }
  }
  return {
    version: 12,
    rocks: remainingRocks(ctx),
    shells: state.shells.map((shell) => ({ ...shell })),
    caveRevealed: state.caveRevealed,
    caveEntrancePending: state.caveEntrancePending,
    collectedFragments: [...state.collectedFragments],
    caveDay: state.caveDay,
    caveLayers,
    caveLayer2Unlocked: state.caveLayer2Unlocked,
    caveLayer2ReturnedOnce: state.caveLayer2ReturnedOnce,
    caveReturnedOnce: state.caveReturnedOnce,
    seenContextualDialogues: [...state.seenContextualDialogues],
    merchantContextLineDay: state.merchantContextLineDay,
    beachDrift: state.beachDrift !== null ? { ...state.beachDrift } : null,
    driftMissDays: state.driftMissDays,
    surfaceAnomaly: state.surfaceAnomaly !== null ? { ...state.surfaceAnomaly } : null,
    discoveredPaintedDoors: [...state.discoveredPaintedDoors],
    day: state.day,
    timeMinutes: state.timeMinutes,
    stamina: state.stamina,
    hp: state.hp,
    maxHp: state.maxHp,
    gold: state.gold,
    introSeen: state.openingSeen,
    openingSeen: state.openingSeen,
    questTill: state.questTill,
    questPlant: state.questPlant,
    questWater: state.questWater,
    questDone: state.questDone,
    rodGift: writeRodGiftState(state.rodGift),
    restTold: state.restTold,
    openingStay: state.openingStay,
    faintHintSeen: state.faintHintSeen,
    indoors: state.placeId !== "outdoors",
    location: state.placeId,
    selectedSlot: state.selectedSlot,
    equippedPack: state.inventory.equippedPack,
    poseX: state.pose.x,
    poseZ: state.pose.z,
    poseYaw: state.pose.yaw,
    inventory: new Map(),
    slots: state.inventory.capture(),
    cells: codecFarm.capture(ctx),
    wateringCharges: state.wateringCharges,
    hayCoop: 0,
    hayBarn: 0,
    animals: state.animals.map((animal) => ({ ...animal })),
    buildings: state.sites.map((site) => writeSite(site)),
    home: writeSite(state.homeSite),
    furniture: state.furniture.map((piece) => ({ ...piece })),
    shipping: state.shipping.map((stack) => ({ ...stack })),
  };
}

export function applySave(ctx: WorldContext, dto: SaveDto): void {
  codecCore.apply(ctx, dto);
  codecQuest.copy(ctx, dto);
  ctx.settleRodAfterDayChange();
  ctx.state.isFishing = false;
  codecFarm.restore(ctx, dto, false);
  codecBuildings.restoreSites(ctx, dto);
  codecBuildings.restoreHome(ctx, dto);
  codecRocksShells.restore(ctx, dto);
  codecCave.restore(ctx, dto);
  codecBuildings.recomputeAnimalSeq(ctx);
}

export function loadSaveIntoWorld(ctx: WorldContext, dto: SaveDto): void {
  codecCore.apply(ctx, dto);
  codecQuest.read(ctx, dto);
  codecCore.loadSlotAndPose(ctx, dto);
  codecCore.restoreInventory(ctx, dto);
  ctx.tryDeliverPendingRod();
  codecFarm.restore(ctx, dto, true);
  codecBuildings.restoreSites(ctx, dto);
  codecBuildings.restoreHome(ctx, dto);
  codecRocksShells.restore(ctx, dto);
  codecCave.restore(ctx, dto);
}

// --- JSON DTO parsing & serialization ---

export function parseSaveDto(raw: unknown): SaveDto {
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
  if (raw["hp"] !== undefined) {
    dto.hp = readInt(raw, "hp");
  }
  if (raw["maxHp"] !== undefined) {
    dto.maxHp = readInt(raw, "maxHp");
  }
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
    dto.home = readSavedBuilding(raw["home"], parsePlots(raw["home"]["plots"]));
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
  if (raw["caveRevealed"] !== undefined) {
    dto.caveRevealed = readBoolean(raw, "caveRevealed");
  }
  if (raw["caveEntrancePending"] !== undefined) {
    dto.caveEntrancePending = readBoolean(raw, "caveEntrancePending");
  }
  if (Array.isArray(raw["collectedFragments"])) {
    dto.collectedFragments = raw["collectedFragments"].filter(
      (entry): entry is string => typeof entry === "string" && entry.length > 0,
    );
  }
  if (raw["caveDay"] !== undefined) {
    dto.caveDay = readInt(raw, "caveDay");
  }
  if (isRecord(raw["caveState"])) {
    dto.caveState = parseCaveStateDto(raw["caveState"]);
  }
  if (isRecord(raw["caveLayers"])) {
    const layers: Record<string, SaveCaveLayerDto> = {};
    for (const [layerId, entry] of Object.entries(raw["caveLayers"])) {
      if (isRecord(entry)) {
        layers[layerId] = parseCaveStateDto(entry);
      }
    }
    dto.caveLayers = layers;
  }
  if (raw["caveLayer2Unlocked"] !== undefined) {
    dto.caveLayer2Unlocked = readBoolean(raw, "caveLayer2Unlocked");
  }
  if (raw["caveLayer2ReturnedOnce"] !== undefined) {
    dto.caveLayer2ReturnedOnce = readBoolean(raw, "caveLayer2ReturnedOnce");
  }
  if (raw["caveReturnedOnce"] !== undefined) {
    dto.caveReturnedOnce = readBoolean(raw, "caveReturnedOnce");
  }
  if (raw["merchantCaveLineSeen"] !== undefined) {
    dto.merchantCaveLineSeen = readInt(raw, "merchantCaveLineSeen");
  }
  if (Array.isArray(raw["seenContextualDialogues"])) {
    dto.seenContextualDialogues = raw["seenContextualDialogues"].filter(
      (entry): entry is string => typeof entry === "string" && entry.length > 0,
    );
  }
  if (raw["merchantContextLineDay"] !== undefined) {
    dto.merchantContextLineDay = readInt(raw, "merchantContextLineDay", -1);
  }
  if (raw["beachDrift"] === null) {
    dto.beachDrift = null;
  } else if (isRecord(raw["beachDrift"])) {
    const itemId = readString(raw["beachDrift"], "itemId");
    if (itemId.length > 0) {
      const drift: SaveDriftRelicDto = {
        x: readInt(raw["beachDrift"], "x"),
        y: readInt(raw["beachDrift"], "y"),
        itemId,
      };
      dto.beachDrift = drift;
    }
  }
  if (raw["driftMissDays"] !== undefined) {
    dto.driftMissDays = readInt(raw, "driftMissDays");
  }
  if (raw["surfaceAnomaly"] === null) {
    dto.surfaceAnomaly = null;
  } else if (isRecord(raw["surfaceAnomaly"])) {
    const kindRaw = readString(raw["surfaceAnomaly"], "kind");
    if (kindRaw === "neat_pebbles" || kindRaw === "wet_clay_prints") {
      const kind: SurfaceAnomalyKind = kindRaw;
      const anomaly: SaveSurfaceAnomalyDto = {
        x: readInt(raw["surfaceAnomaly"], "x"),
        y: readInt(raw["surfaceAnomaly"], "y"),
        kind,
      };
      dto.surfaceAnomaly = anomaly;
    }
  }
  if (Array.isArray(raw["discoveredPaintedDoors"])) {
    dto.discoveredPaintedDoors = raw["discoveredPaintedDoors"].filter(
      (entry): entry is string => typeof entry === "string" && entry.length > 0,
    );
  }
  return dto;
}

function parseCaveStateDto(raw: Record<string, unknown>): SaveCaveLayerDto {
  const pcRaw = raw["playerCell"];
  const playerCell: Cell = isRecord(pcRaw)
    ? { x: readInt(pcRaw, "x"), y: readInt(pcRaw, "y") }
    : { x: 7, y: 2 };
  const dirRaw = raw["lastPlayerDir"];
  const lastPlayerDir = isRecord(dirRaw)
    ? { dx: readInt(dirRaw, "dx"), dy: readInt(dirRaw, "dy", 1) }
    : { dx: 0, dy: 1 };
  const ores: SaveCaveOreDto[] = [];
  if (Array.isArray(raw["ores"])) {
    for (const entry of raw["ores"]) {
      if (!isRecord(entry)) continue;
      const kindRaw = readString(entry, "kind");
      const kind: CaveOreKind =
        kindRaw === "crystal" ? "crystal" : kindRaw === "kiln" ? "kiln" : "clay";
      ores.push({
        id: readString(entry, "id"),
        x: readInt(entry, "x"),
        y: readInt(entry, "y"),
        kind,
      });
    }
  }
  const monsters: SaveCaveMonsterDto[] = [];
  if (Array.isArray(raw["monsters"])) {
    for (const entry of raw["monsters"]) {
      if (!isRecord(entry)) continue;
      const stanceRaw = readString(entry, "stance");
      const stance: CaveMonsterStance =
        stanceRaw === "windup" || stanceRaw === "staggered" ? stanceRaw : "idle";
      const sizeRaw = readInt(entry, "size", 0);
      const size: 0 | 1 | 2 = sizeRaw === 2 ? 2 : sizeRaw === 1 ? 1 : 0;
      const groupId = readOptionalString(entry, "groupId");
      monsters.push({
        id: readString(entry, "id"),
        kind: readString(entry, "kind"),
        x: readInt(entry, "x"),
        y: readInt(entry, "y"),
        hp: readInt(entry, "hp"),
        stance,
        aimDx: readInt(entry, "aimDx"),
        aimDy: readInt(entry, "aimDy"),
        ...(size > 0 ? { size } : {}),
        ...(entry["turnCounter"] !== undefined
          ? { turnCounter: readInt(entry, "turnCounter") }
          : {}),
        ...(entry["patrolDir"] !== undefined ? { patrolDir: readInt(entry, "patrolDir") } : {}),
        ...(entry["returningToWall"] !== undefined
          ? { returningToWall: readBoolean(entry, "returningToWall") }
          : {}),
        ...(groupId !== null && groupId.length > 0 ? { groupId } : {}),
        ...(entry["homeX"] !== undefined ? { homeX: readInt(entry, "homeX") } : {}),
        ...(entry["homeY"] !== undefined ? { homeY: readInt(entry, "homeY") } : {}),
      });
    }
  }
  const mudBalls: Cell[] = [];
  if (Array.isArray(raw["mudBalls"])) {
    for (const entry of raw["mudBalls"]) {
      if (!isRecord(entry)) continue;
      mudBalls.push({ x: readInt(entry, "x"), y: readInt(entry, "y") });
    }
  }
  const smoothedWalls: Cell[] = [];
  if (Array.isArray(raw["smoothedWalls"])) {
    for (const entry of raw["smoothedWalls"]) {
      if (!isRecord(entry)) continue;
      smoothedWalls.push({ x: readInt(entry, "x"), y: readInt(entry, "y") });
    }
  }
  return { playerCell, lastPlayerDir, ores, monsters, mudBalls, smoothedWalls };
}

function parsePlots(raw: unknown): SavePlotDto[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const plots: SavePlotDto[] = [];
  for (const plot of raw) {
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
  return plots;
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
    buildings.push(readSavedBuilding(entry, parsePlots(entry["plots"])));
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

export function serializeSaveDto(dto: SaveDto): string {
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
      ...(dto.hp !== undefined ? { hp: dto.hp } : {}),
      ...(dto.maxHp !== undefined ? { maxHp: dto.maxHp } : {}),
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
      caveRevealed: dto.caveRevealed ?? false,
      caveEntrancePending: dto.caveEntrancePending ?? false,
      collectedFragments: dto.collectedFragments ?? [],
      caveDay: dto.caveDay ?? 0,
      caveLayers: dto.caveLayers ?? {},
      caveLayer2Unlocked: dto.caveLayer2Unlocked ?? false,
      caveLayer2ReturnedOnce: dto.caveLayer2ReturnedOnce ?? false,
      caveReturnedOnce: dto.caveReturnedOnce ?? false,
      seenContextualDialogues: dto.seenContextualDialogues ?? [],
      merchantContextLineDay: dto.merchantContextLineDay ?? -1,
      beachDrift: dto.beachDrift ?? null,
      driftMissDays: dto.driftMissDays ?? 0,
      surfaceAnomaly: dto.surfaceAnomaly ?? null,
      discoveredPaintedDoors: dto.discoveredPaintedDoors ?? [],
    },
    null,
    2,
  );
}
