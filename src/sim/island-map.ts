import { Terrain, sameCell, type Cell, type Pose, type Tile } from "./types.js";

export const MAP_WIDTH = 28;
export const MAP_HEIGHT = 23;

export const FISHING_CELL: Cell = { x: 10, y: 2 };
export const BOAT_CELL: Cell = { x: 12, y: 3 };
export const TENT_CELL: Cell = { x: 4, y: 6 };
export const TENT_DOOR_FRONT: Cell = { x: 4, y: 7 };
export const SHIPPING_CELL: Cell = { x: 5, y: 6 };
export const SPAWN_CELL: Cell = { x: 10, y: 5 };
export const INITIAL_POSE: Pose = { x: 10.5, z: 5.5, yaw: 0 };

export const BUSHES: readonly Cell[] = [
  { x: 9, y: 13 },
  { x: 14, y: 7 },
  { x: 10, y: 13 },
];

export const WATER_X0 = 0;
export const WATER_X1 = MAP_WIDTH - 1;
export const WATER_Y0 = 0;
export const WATER_Y1 = 2;

export const SAND_X0 = 1;
export const SAND_X1 = 26;
export const SAND_Y0 = 3;
export const SAND_Y1 = 4;

export const CLEARING_X0 = 4;
export const CLEARING_X1 = 22;
export const CLEARING_Y0 = 5;
export const CLEARING_Y1 = 20;

export const SOIL_X0 = 8;
export const SOIL_X1 = 11;
export const SOIL_Y0 = 8;
export const SOIL_Y1 = 11;

export function isInBounds(x: number, y: number): boolean {
  return x >= 0 && x < MAP_WIDTH && y >= 0 && y < MAP_HEIGHT;
}

export function isPondCell(cell: Cell): boolean {
  return (cell.x === 6 || cell.x === 7) && (cell.y === 6 || cell.y === 7);
}

export function isSoilCell(cell: Cell): boolean {
  return cell.x >= SOIL_X0 && cell.x <= SOIL_X1 && cell.y >= SOIL_Y0 && cell.y <= SOIL_Y1;
}

export function isClearingBounds(cell: Cell): boolean {
  return (
    cell.x >= CLEARING_X0 && cell.x <= CLEARING_X1 && cell.y >= CLEARING_Y0 && cell.y <= CLEARING_Y1
  );
}

export function isSandCell(cell: Cell): boolean {
  return cell.x >= SAND_X0 && cell.x <= SAND_X1 && cell.y >= SAND_Y0 && cell.y <= SAND_Y1;
}

export function isBushCell(cell: Cell): boolean {
  return BUSHES.some((bush) => sameCell(bush, cell));
}

export function mapTerrain(x: number, y: number): Terrain {
  let terrain = Terrain.Tree;
  if (x >= WATER_X0 && x <= WATER_X1 && y >= WATER_Y0 && y <= WATER_Y1) terrain = Terrain.Water;
  if (x >= SAND_X0 && x <= SAND_X1 && y >= SAND_Y0 && y <= SAND_Y1) terrain = Terrain.Sand;
  if (x >= CLEARING_X0 && x <= CLEARING_X1 && y >= CLEARING_Y0 && y <= CLEARING_Y1) {
    terrain = Terrain.Clearing;
  }
  if (x >= SOIL_X0 && x <= SOIL_X1 && y >= SOIL_Y0 && y <= SOIL_Y1) terrain = Terrain.Soil;
  if ((x === 6 || x === 7) && (y === 6 || y === 7)) terrain = Terrain.Pond;
  if (x === SHIPPING_CELL.x && y === SHIPPING_CELL.y) terrain = Terrain.Shipping;
  if (x === TENT_CELL.x && y === TENT_CELL.y) terrain = Terrain.Tent;
  if (x === FISHING_CELL.x && y === FISHING_CELL.y) terrain = Terrain.Fishing;
  if (BUSHES.some((bush) => bush.x === x && bush.y === y)) terrain = Terrain.Bush;
  return terrain;
}

export function createEmptyTile(terrain: Terrain = Terrain.Tree): Tile {
  return {
    terrain,
    tilled: false,
    watered: false,
    hasCrop: false,
    growth: 0,
    cropId: "",
    fruit: false,
    fruitReadyDay: 1,
    regrowLeft: 0,
    sprinkler: null,
  };
}

export function buildIslandTiles(rockLayout: readonly Cell[]): Tile[][] {
  const tiles: Tile[][] = [];
  for (let x = 0; x < MAP_WIDTH; x += 1) {
    const col: Tile[] = [];
    for (let y = 0; y < MAP_HEIGHT; y += 1) {
      col.push(createEmptyTile(mapTerrain(x, y)));
    }
    tiles.push(col);
  }
  for (const bush of BUSHES) {
    const tile = rawTileAt(tiles, bush.x, bush.y);
    if (tile !== null) {
      tile.terrain = Terrain.Bush;
      tile.fruit = true;
      tile.fruitReadyDay = 1;
    }
  }
  for (const rock of rockLayout) {
    const tile = rawTileAt(tiles, rock.x, rock.y);
    if (tile !== null) {
      tile.terrain = Terrain.Rock;
    }
  }
  return tiles;
}

export function rawTileAt(tiles: readonly (readonly Tile[])[], x: number, y: number): Tile | null {
  if (!isInBounds(x, y)) {
    return null;
  }
  return tiles[x]?.[y] ?? null;
}

export function isWalkableTerrain(terrain: Terrain): boolean {
  return (
    terrain === Terrain.Sand ||
    terrain === Terrain.Clearing ||
    terrain === Terrain.Soil ||
    terrain === Terrain.Greenhouse ||
    terrain === Terrain.Tent
  );
}

export function terrainWalkable(
  tiles: readonly (readonly Tile[])[],
  cell: Cell,
  merchantPresent: boolean,
): boolean {
  const tile = rawTileAt(tiles, cell.x, cell.y);
  if (tile === null) {
    return false;
  }
  if (merchantPresent && sameCell(cell, BOAT_CELL)) {
    return false;
  }
  return isWalkableTerrain(tile.terrain);
}

export function inReach(origin: Cell, target: Cell): boolean {
  return Math.max(Math.abs(target.x - origin.x), Math.abs(target.y - origin.y)) <= 1;
}

export function orthogonalNeighbors(cell: Cell): Cell[] {
  return [
    { x: cell.x + 1, y: cell.y },
    { x: cell.x - 1, y: cell.y },
    { x: cell.x, y: cell.y + 1 },
    { x: cell.x, y: cell.y - 1 },
  ];
}
