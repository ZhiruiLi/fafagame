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
  pathsStayOpen,
  shippingCellFor,
  type BuildingDef,
  type BuildingKind,
  type BuildingProgress,
  type PlacedBuilding,
} from "./buildings.js";
import { clearSurfaceAnomalyInCells } from "./drift-and-anomalies.js";
import {
  floorExists,
  retargetFurniture,
  wallSide,
  type FurniturePlane,
  type InteriorGrid,
  type PlacedFurniture,
} from "./interiors.js";
import {
  BOAT_CELL,
  FISHING_CELL,
  SHIPPING_CELL,
  TENT_DOOR_FRONT,
  orthogonalNeighbors,
  terrainWalkable,
} from "./island-map.js";
import { findBehavior, type ItemDef } from "./items.js";
import { RejectReason, Terrain, sameCell, type Cell, type CommandResult } from "./types.js";
import type { WorldContext } from "./world-state.js";

function heldDef(ctx: WorldContext): ItemDef | null {
  const stack = ctx.state.inventory.slot(ctx.state.selectedSlot);
  return stack === null ? null : ctx.content.catalog.find(stack.id);
}

function terrainAt(ctx: WorldContext, cell: Cell): Terrain {
  const tile = ctx.rawTile(cell.x, cell.y);
  return tile !== null ? tile.terrain : Terrain.Tree;
}

function atMerchant(ctx: WorldContext): CommandResult | null {
  if (ctx.state.isFishing) {
    return ctx.reject(RejectReason.AlreadyFishing);
  }
  if (!ctx.merchantPresent() || !ctx.inReach(BOAT_CELL)) {
    return ctx.reject(ctx.merchantPresent() ? RejectReason.BadCell : RejectReason.MerchantAbsent);
  }
  return null;
}

function merchantOnIsland(ctx: WorldContext): CommandResult | null {
  if (ctx.state.isFishing) {
    return ctx.reject(RejectReason.AlreadyFishing);
  }
  if (!ctx.merchantPresent()) {
    return ctx.reject(RejectReason.MerchantAbsent);
  }
  return null;
}

export function defOf(ctx: WorldContext, kind: BuildingKind): BuildingDef | null {
  return ctx.content.buildings.find((entry) => entry.id === kind) ?? null;
}

export function interiorOf(ctx: WorldContext, kind: BuildingKind): InteriorGrid | null {
  return ctx.content.interiors.find((grid) => grid.id === kind) ?? null;
}

export function copySite(site: PlacedBuilding): PlacedBuilding {
  return {
    ...site,
    anchor: { ...site.anchor },
    jobAnchor: site.jobAnchor === null ? null : { ...site.jobAnchor },
    plots: site.plots.map((plot) => ({ ...plot })),
  };
}

export function makeSite(
  ctx: WorldContext,
  def: BuildingDef,
  anchor: Cell,
  stage: PlacedBuilding["stage"],
  daysRemaining: number,
): PlacedBuilding {
  const site: PlacedBuilding = {
    id: `b-${ctx.state.siteSeq}`,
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
  ctx.state.siteSeq += 1;
  return site;
}

export function hasBuilt(ctx: WorldContext, kind: BuildingKind): boolean {
  return ctx.state.sites.some((site) => site.kind === kind && site.stage === "built");
}

export function shippingCell(ctx: WorldContext): Cell {
  const def = defOf(ctx, ctx.state.homeSite.kind);
  return def === null ? { ...SHIPPING_CELL } : shippingCellFor(def, ctx.state.homeSite.anchor);
}

export function isShippingCell(ctx: WorldContext, cell: Cell): boolean {
  return sameCell(cell, shippingCell(ctx));
}

function homeDoorFront(ctx: WorldContext): Cell {
  const def = defOf(ctx, ctx.state.homeSite.kind);
  return def === null ? { ...TENT_DOOR_FRONT } : doorFrontCell(def, ctx.state.homeSite.anchor);
}

function footprintBlocks(
  ctx: WorldContext,
  site: PlacedBuilding,
  cell: Cell,
  home: boolean,
): boolean {
  const def = defOf(ctx, site.kind);
  if (def === null || !footprintCells(def, site.anchor).some((spot) => sameCell(spot, cell))) {
    return false;
  }
  if (site.stage === "built" && sameCell(cell, doorCell(def, site.anchor))) {
    return false;
  }
  if (home && site.job === "upgrade") {
    const tent = defOf(ctx, "tent");
    if (tent !== null && footprintCells(tent, site.anchor).some((spot) => sameCell(spot, cell))) {
      return false;
    }
  }
  return true;
}

function jobFootprintBlocks(ctx: WorldContext, site: PlacedBuilding, cell: Cell): boolean {
  if (site.job === "none" || site.job === "demolish" || site.jobAnchor === null) {
    return false;
  }
  const kind = site.job === "upgrade" ? "house" : site.kind;
  const def = defOf(ctx, kind);
  if (def === null) {
    return false;
  }
  const current = defOf(ctx, site.kind);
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

export function siteBlocks(ctx: WorldContext, cell: Cell): boolean {
  if (footprintBlocks(ctx, ctx.state.homeSite, cell, true)) {
    return true;
  }
  if (jobFootprintBlocks(ctx, ctx.state.homeSite, cell)) {
    return true;
  }
  for (const site of ctx.state.sites) {
    if (footprintBlocks(ctx, site, cell, false) || jobFootprintBlocks(ctx, site, cell)) {
      return true;
    }
  }
  return false;
}

export function isWalkable(ctx: WorldContext, cell: Cell): boolean {
  if (isShippingCell(ctx, cell) || siteBlocks(ctx, cell)) {
    return false;
  }
  return terrainWalkable(ctx.state.tiles, cell, ctx.merchantPresent());
}

export function reservedCells(ctx: WorldContext, ignoreId: string | null): Cell[] {
  const cells: Cell[] = [];
  const pushSite = (site: PlacedBuilding, includeShipping: boolean): void => {
    if (site.id === ignoreId) {
      return;
    }
    const def = defOf(ctx, site.kind);
    if (def === null) {
      return;
    }
    cells.push(...footprintCells(def, site.anchor));
    if (includeShipping) {
      cells.push(shippingCellFor(def, site.anchor));
    }
    if ((site.job === "upgrade" || site.job === "relocate") && site.jobAnchor !== null) {
      const nextKind = site.job === "upgrade" ? "house" : site.kind;
      const next = defOf(ctx, nextKind);
      if (next === null) {
        return;
      }
      cells.push(...footprintCells(next, site.jobAnchor));
      if (nextKind === "tent" || nextKind === "house") {
        cells.push(shippingCellFor(next, site.jobAnchor));
      }
    }
  };
  pushSite(ctx.state.homeSite, true);
  for (const site of ctx.state.sites) {
    pushSite(site, false);
  }
  if (ctx.state.caveRevealed) {
    cells.push({ ...ctx.content.caveEntranceCell });
  }
  return cells;
}

export function siteFits(
  ctx: WorldContext,
  def: BuildingDef,
  anchor: Cell,
  ignoreId: string | null,
): boolean {
  const occupied = reservedCells(ctx, ignoreId);
  const footprint = footprintCells(def, anchor);
  const blocked = new Set<string>([
    ...occupied.map((cell) => `${cell.x},${cell.y}`),
    ...footprint.map((cell) => `${cell.x},${cell.y}`),
  ]);
  const open = (cell: Cell): boolean =>
    isWalkable(ctx, cell) && !blocked.has(`${cell.x},${cell.y}`);
  if (
    !canPlace(
      def,
      anchor,
      occupied,
      (cell) => terrainAt(ctx, cell) === Terrain.Clearing,
      (cell) => isWalkable(ctx, cell) && !occupied.some((taken) => sameCell(taken, cell)),
    )
  ) {
    return false;
  }
  const start = homeDoorFront(ctx);
  return pathsStayOpen(
    start,
    [orthogonalNeighbors(BOAT_CELL), orthogonalNeighbors(FISHING_CELL)],
    open,
  );
}

export function homeSiteFits(ctx: WorldContext, nextKind: BuildingKind, anchor: Cell): boolean {
  const next = defOf(ctx, nextKind);
  const current = defOf(ctx, ctx.state.homeSite.kind);
  if (next === null || current === null) {
    return false;
  }
  return homeSiteLegal(
    next,
    anchor,
    current,
    ctx.state.homeSite.anchor,
    (cell) => terrainAt(ctx, cell) === Terrain.Clearing,
    reservedCells(ctx, ctx.state.homeSite.id),
    (start, blocked) =>
      pathsStayOpen(
        start,
        [orthogonalNeighbors(BOAT_CELL), orthogonalNeighbors(FISHING_CELL)],
        (cell) =>
          terrainWalkable(ctx.state.tiles, cell, ctx.merchantPresent()) &&
          !blocked.has(cellKey(cell)),
      ),
  );
}

export function canSite(
  ctx: WorldContext,
  kind: BuildingKind,
  anchor: Cell,
  ignoreId: string | null = null,
): boolean {
  const def = defOf(ctx, kind);
  return def !== null && siteFits(ctx, def, anchor, ignoreId);
}

export function buildingOffers(ctx: WorldContext): readonly BuildingDef[] {
  const built = ctx.state.sites.filter((site) => site.stage === "built").map((site) => site.kind);
  return ctx.content.buildings.filter(
    (def) => def.id !== "tent" && def.id !== "house" && isUnlocked(def, ctx.state.day, built),
  );
}

export function canPlaceHome(
  ctx: WorldContext,
  anchor: Cell,
  nextKind: BuildingKind = "house",
): boolean {
  return homeSiteFits(ctx, nextKind, anchor);
}

export function orderBuilding(ctx: WorldContext, kind: BuildingKind, anchor: Cell): CommandResult {
  const gate = atMerchant(ctx);
  if (gate !== null) {
    return gate;
  }
  if (kind === "tent" || kind === "house") {
    return ctx.reject(RejectReason.NotUnlocked);
  }
  const def = defOf(ctx, kind);
  if (def === null || !buildingOffers(ctx).some((offer) => offer.id === kind)) {
    return ctx.reject(RejectReason.NotUnlocked);
  }
  if (!siteFits(ctx, def, anchor, null)) {
    return ctx.reject(RejectReason.IllegalSite);
  }
  if (ctx.state.gold < def.price) {
    return ctx.reject(RejectReason.NotEnoughGold);
  }
  ctx.state.gold -= def.price;
  ctx.state.sites.push(makeSite(ctx, def, anchor, "ordered", 0));
  clearSurfaceAnomalyInCells(ctx, footprintCells(def, anchor));
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function cancelBuilding(ctx: WorldContext, id: string): CommandResult {
  const gate = atMerchant(ctx);
  if (gate !== null) {
    return gate;
  }
  const site = ctx.state.sites.find((entry) => entry.id === id);
  if (site === undefined || site.stage === "built") {
    return ctx.reject(RejectReason.BadCell);
  }
  ctx.state.gold += site.price;
  ctx.state.sites = ctx.state.sites.filter((entry) => entry.id !== id);
  ctx.state.animals = ctx.state.animals.filter((animal) => animal.home !== id);
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function relocateBuilding(ctx: WorldContext, id: string, anchor: Cell): CommandResult {
  const gate = atMerchant(ctx);
  if (gate !== null) {
    return gate;
  }
  const site = ctx.state.sites.find((entry) => entry.id === id);
  if (site === undefined || site.stage === "built") {
    return ctx.reject(RejectReason.BadCell);
  }
  const def = defOf(ctx, site.kind);
  if (def === null || !siteFits(ctx, def, anchor, site.id)) {
    return ctx.reject(RejectReason.IllegalSite);
  }
  site.anchor = { ...anchor };
  site.stage = "ordered";
  site.daysRemaining = 0;
  clearSurfaceAnomalyInCells(ctx, footprintCells(def, anchor));
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function orderHouseUpgrade(ctx: WorldContext, anchor: Cell): CommandResult {
  const gate = merchantOnIsland(ctx);
  if (gate !== null) {
    return gate;
  }
  if (ctx.state.homeSite.kind !== "tent" || ctx.state.homeSite.job !== "none") {
    return ctx.reject(RejectReason.BadCell);
  }
  const house = defOf(ctx, "house");
  if (house === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!homeSiteFits(ctx, "house", anchor)) {
    return ctx.reject(RejectReason.IllegalSite);
  }
  if (ctx.state.gold < house.price) {
    return ctx.reject(RejectReason.NotEnoughGold);
  }
  ctx.state.gold -= house.price;
  ctx.state.homeSite.job = "upgrade";
  ctx.state.homeSite.jobAnchor = { ...anchor };
  ctx.state.homeSite.jobPrice = house.price;
  clearSurfaceAnomalyInCells(ctx, footprintCells(house, anchor));
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function beginDemolish(ctx: WorldContext, id: string): CommandResult {
  const gate = merchantOnIsland(ctx);
  if (gate !== null) {
    return gate;
  }
  if (id === ctx.state.homeSite.id) {
    return ctx.reject(RejectReason.BadCell);
  }
  const site = ctx.state.sites.find((entry) => entry.id === id);
  if (site?.stage !== "built" || site.job !== "none") {
    return ctx.reject(RejectReason.BadCell);
  }
  site.job = "demolish";
  site.jobAnchor = null;
  site.jobPrice = 0;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function beginRelocate(ctx: WorldContext, id: string, anchor: Cell): CommandResult {
  const gate = merchantOnIsland(ctx);
  if (gate !== null) {
    return gate;
  }
  if (id === ctx.state.homeSite.id) {
    if (ctx.state.homeSite.job !== "none" || !homeSiteFits(ctx, ctx.state.homeSite.kind, anchor)) {
      return ctx.reject(
        ctx.state.homeSite.job !== "none" ? RejectReason.BadCell : RejectReason.IllegalSite,
      );
    }
    ctx.state.homeSite.job = "relocate";
    ctx.state.homeSite.jobAnchor = { ...anchor };
    ctx.state.homeSite.jobPrice = 0;
    ctx.touch();
    return ctx.done(RejectReason.None, true);
  }
  const site = ctx.state.sites.find((entry) => entry.id === id);
  if (site?.stage !== "built" || site.job !== "none") {
    return ctx.reject(RejectReason.BadCell);
  }
  const def = defOf(ctx, site.kind);
  if (def === null || !siteFits(ctx, def, anchor, site.id)) {
    return ctx.reject(RejectReason.IllegalSite);
  }
  site.job = "relocate";
  site.jobAnchor = { ...anchor };
  site.jobPrice = 0;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function cancelJob(ctx: WorldContext, id: string): CommandResult {
  if (ctx.state.isFishing) {
    return ctx.reject(RejectReason.AlreadyFishing);
  }
  if (id === ctx.state.homeSite.id) {
    if (ctx.state.homeSite.job === "none") {
      return ctx.reject(RejectReason.BadCell);
    }
    if (ctx.state.homeSite.job === "upgrade") {
      ctx.state.gold += ctx.state.homeSite.jobPrice;
    }
    ctx.state.homeSite.job = "none";
    ctx.state.homeSite.jobAnchor = null;
    ctx.state.homeSite.jobPrice = 0;
    ctx.touch();
    return ctx.done(RejectReason.None, true);
  }
  const site = ctx.state.sites.find((entry) => entry.id === id);
  if (site === undefined || site.job === "none") {
    return ctx.reject(RejectReason.BadCell);
  }
  site.job = "none";
  site.jobAnchor = null;
  site.jobPrice = 0;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

function signMatches(ctx: WorldContext, site: PlacedBuilding, cell: Cell): boolean {
  if (site.job === "none") {
    return false;
  }
  const current = defOf(ctx, site.kind);
  if (site.job === "demolish") {
    return current !== null && sameCell(cell, doorFrontCell(current, site.anchor));
  }
  const kind = site.job === "upgrade" ? "house" : site.kind;
  const next = defOf(ctx, kind);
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

export function signAt(ctx: WorldContext, cell: Cell): string | null {
  if (signMatches(ctx, ctx.state.homeSite, cell)) {
    return ctx.state.homeSite.id;
  }
  for (const site of ctx.state.sites) {
    if (signMatches(ctx, site, cell)) {
      return site.id;
    }
  }
  return null;
}

export function enterBuilding(ctx: WorldContext, id: string): CommandResult {
  if (ctx.state.isFishing || ctx.state.placeId !== "outdoors") {
    return ctx.reject(RejectReason.BadCell);
  }
  if (id === "tent") {
    const def = defOf(ctx, ctx.state.homeSite.kind);
    if (def === null || !sameCell(ctx.playerCell(), doorCell(def, ctx.state.homeSite.anchor))) {
      return ctx.reject(RejectReason.BadCell);
    }
    ctx.state.placeId = "tent";
    ctx.touch();
    return ctx.done(RejectReason.None, true);
  }
  const site = ctx.state.sites.find((entry) => entry.id === id);
  if (site === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (site.stage !== "built") {
    return ctx.reject(RejectReason.UnderConstruction);
  }
  const def = defOf(ctx, site.kind);
  if (def === null || !sameCell(ctx.playerCell(), doorCell(def, site.anchor))) {
    return ctx.reject(RejectReason.BadCell);
  }
  ctx.state.placeId = site.id;
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function exitBuilding(ctx: WorldContext): CommandResult {
  if (ctx.state.isFishing || ctx.state.placeId === "outdoors") {
    return ctx.reject(RejectReason.BadCell);
  }
  ctx.state.placeId = "outdoors";
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function enterTent(ctx: WorldContext): CommandResult {
  return enterBuilding(ctx, "tent");
}

export function exitTent(ctx: WorldContext): CommandResult {
  if (ctx.state.placeId !== "tent") {
    return ctx.reject(RejectReason.BadCell);
  }
  return exitBuilding(ctx);
}

export function furnitureIn(ctx: WorldContext, buildingId: string): readonly PlacedFurniture[] {
  return ctx.state.furniture
    .filter((piece) => piece.buildingId === buildingId)
    .map((piece) => ({ ...piece }));
}

export function heldFurniture(
  ctx: WorldContext,
): { readonly plane: FurniturePlane; readonly itemId: string } | null {
  const held = heldDef(ctx);
  const furniture = held === null ? null : findBehavior(held, "furniture");
  if (held === null || furniture === null) {
    return null;
  }
  return { plane: furniture.plane, itemId: held.id };
}

function furnitureHost(
  ctx: WorldContext,
): { readonly id: string; readonly kind: BuildingKind } | null {
  if (ctx.state.placeId === ctx.state.homeSite.id) {
    return { id: ctx.state.homeSite.id, kind: ctx.state.homeSite.kind };
  }
  const site = ctx.state.sites.find((entry) => entry.id === ctx.state.placeId);
  if (site?.stage !== "built") {
    return null;
  }
  return { id: site.id, kind: site.kind };
}

function cellAccepts(grid: InteriorGrid, plane: FurniturePlane, x: number, y: number): boolean {
  return plane === "floor" ? floorExists(grid, x, y) : wallSide(grid, x, y) !== null;
}

function furnitureOccupies(
  ctx: WorldContext,
  buildingId: string,
  plane: FurniturePlane,
  x: number,
  y: number,
): boolean {
  return ctx.state.furniture.some(
    (piece) =>
      piece.buildingId === buildingId && piece.plane === plane && piece.x === x && piece.y === y,
  );
}

export function placeFurniture(
  ctx: WorldContext,
  plane: FurniturePlane,
  x: number,
  y: number,
): CommandResult {
  const located = furnitureHost(ctx);
  if (located === null) {
    return ctx.reject(RejectReason.BadCell);
  }
  const held = heldFurniture(ctx);
  if (held?.plane !== plane) {
    return ctx.reject(RejectReason.MissingItem);
  }
  const grid = interiorOf(ctx, located.kind);
  if (grid === null || !cellAccepts(grid, plane, x, y)) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (furnitureOccupies(ctx, located.id, plane, x, y)) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!ctx.state.inventory.tryRemoveFromSlot(ctx.state.selectedSlot, 1)) {
    return ctx.reject(RejectReason.MissingItem);
  }
  ctx.state.furniture.push({ buildingId: located.id, plane, x, y, itemId: held.itemId });
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function takeFurniture(
  ctx: WorldContext,
  plane: FurniturePlane,
  x: number,
  y: number,
): CommandResult {
  const located = furnitureHost(ctx);
  if (located === null || heldDef(ctx) !== null) {
    return ctx.reject(RejectReason.BadCell);
  }
  const index = ctx.state.furniture.findIndex(
    (piece) =>
      piece.buildingId === located.id && piece.plane === plane && piece.x === x && piece.y === y,
  );
  const piece = index < 0 ? undefined : ctx.state.furniture[index];
  if (piece === undefined) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!ctx.give(piece.itemId, 1)) {
    return ctx.reject(RejectReason.InventoryFull);
  }
  ctx.state.furniture.splice(index, 1);
  ctx.touch();
  return ctx.done(RejectReason.None, true);
}

export function resolveHomeJob(ctx: WorldContext): void {
  const home = ctx.state.homeSite;
  if (home.job === "upgrade" && home.jobAnchor !== null) {
    const house = defOf(ctx, "house");
    const to = interiorOf(ctx, "house");
    if (to !== null) {
      ctx.state.furniture = retargetFurniture(ctx.state.furniture, home.id, to, (itemId) =>
        ctx.give(itemId, 1),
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

export function resolveJobs(ctx: WorldContext): void {
  const kept: PlacedBuilding[] = [];
  for (const site of ctx.state.sites) {
    if (site.job === "demolish") {
      ctx.state.animals = ctx.state.animals.filter((animal) => animal.home !== site.id);
      ctx.state.furniture = ctx.state.furniture.filter((piece) => piece.buildingId !== site.id);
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
  ctx.state.sites = kept;
  resolveHomeJob(ctx);
}

export function advancedSites(ctx: WorldContext): ReadonlyMap<string, BuildingProgress> {
  const progress = new Map<string, BuildingProgress>();
  for (const site of ctx.state.sites) {
    progress.set(
      site.id,
      advanceOvernight({ stage: site.stage, daysRemaining: site.daysRemaining }, site.buildDays),
    );
  }
  return progress;
}
