import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  CylinderGeometry,
  DataTexture,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RGBAFormat,
  SphereGeometry,
  TorusGeometry,
  UnsignedByteType,
  BoxGeometry,
} from "three";
import {
  GHOST_WALL_EXIT_CELLS,
  GHOST_WALL_LOOP,
  caveTileAt,
  type CaveLayerDef,
  type CavePaintedDoorDef,
} from "../sim/index.js";
import { createCaveClayMaterial } from "./shaders.js";

export interface WallNeighbors {
  readonly north: boolean;
  readonly south: boolean;
  readonly west: boolean;
  readonly east: boolean;
}

interface RectBounds {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly y: number;
}

const WALL_HEIGHT = 1.35;
const BEVEL_START_Y = 1.24;
const BEVEL_MID_Y = 1.305;
const BEVEL_MID_INSET = 0.028;
const BEVEL_TOP_INSET = 0.07;

function pushQuad(
  positions: number[],
  normals: number[],
  uvs: number[],
  p0: readonly [number, number, number],
  p1: readonly [number, number, number],
  p2: readonly [number, number, number],
  p3: readonly [number, number, number],
  uv0: readonly [number, number],
  uv1: readonly [number, number],
  uv2: readonly [number, number],
  uv3: readonly [number, number],
): void {
  const ux = p1[0] - p0[0];
  const uy = p1[1] - p0[1];
  const uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0];
  const vy = p2[1] - p0[1];
  const vz = p2[2] - p0[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;

  // Two triangles: (0,1,2) and (0,2,3)
  const verts = [p0, p1, p2, p0, p2, p3];
  const texs = [uv0, uv1, uv2, uv0, uv2, uv3];
  for (let i = 0; i < 6; i += 1) {
    const v = verts[i];
    const t = texs[i];
    if (v === undefined || t === undefined) continue;
    positions.push(v[0], v[1], v[2]);
    normals.push(nx, ny, nz);
    uvs.push(t[0], t[1]);
  }
}

export function buildRoundedCaveWallGeometry(
  neighbors: WallNeighbors,
  topHeightAt?: (lx: number, lz: number) => number,
): BufferGeometry {
  const ring = (y: number, inset: number): RectBounds => ({
    x0: neighbors.west ? -0.5 : -0.5 + inset,
    x1: neighbors.east ? 0.5 : 0.5 - inset,
    z0: neighbors.north ? -0.5 : -0.5 + inset,
    z1: neighbors.south ? 0.5 : 0.5 - inset,
    y,
  });

  const r0 = ring(0, 0);
  const r1 = ring(BEVEL_START_Y, 0);
  const r2 = ring(BEVEL_MID_Y, BEVEL_MID_INSET);
  const r3 = ring(WALL_HEIGHT, BEVEL_TOP_INSET);

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  const yAtTop = (lx: number, lz: number): number =>
    topHeightAt !== undefined ? WALL_HEIGHT + topHeightAt(lx, lz) : WALL_HEIGHT;

  const bands: readonly [RectBounds, RectBounds, boolean][] = [
    [r0, r1, false],
    [r1, r2, false],
    [r2, r3, true],
  ];

  for (const [lo, hi, isTopBand] of bands) {
    const vLo = lo.y / WALL_HEIGHT;
    const vHi = hi.y / WALL_HEIGHT;
    const yNW = isTopBand ? yAtTop(hi.x0, hi.z0) : hi.y;
    const yNE = isTopBand ? yAtTop(hi.x1, hi.z0) : hi.y;
    const ySE = isTopBand ? yAtTop(hi.x1, hi.z1) : hi.y;
    const ySW = isTopBand ? yAtTop(hi.x0, hi.z1) : hi.y;

    // South face (+Z)
    if (!neighbors.south) {
      pushQuad(
        positions,
        normals,
        uvs,
        [lo.x0, lo.y, lo.z1],
        [lo.x1, lo.y, lo.z1],
        [hi.x1, ySE, hi.z1],
        [hi.x0, ySW, hi.z1],
        [0, vLo],
        [1, vLo],
        [1, vHi],
        [0, vHi],
      );
    }
    // North face (-Z)
    if (!neighbors.north) {
      pushQuad(
        positions,
        normals,
        uvs,
        [lo.x1, lo.y, lo.z0],
        [lo.x0, lo.y, lo.z0],
        [hi.x0, yNW, hi.z0],
        [hi.x1, yNE, hi.z0],
        [0, vLo],
        [1, vLo],
        [1, vHi],
        [0, vHi],
      );
    }
    // East face (+X)
    if (!neighbors.east) {
      pushQuad(
        positions,
        normals,
        uvs,
        [lo.x1, lo.y, lo.z1],
        [lo.x1, lo.y, lo.z0],
        [hi.x1, yNE, hi.z0],
        [hi.x1, ySE, hi.z1],
        [0, vLo],
        [1, vLo],
        [1, vHi],
        [0, vHi],
      );
    }
    // West face (-X)
    if (!neighbors.west) {
      pushQuad(
        positions,
        normals,
        uvs,
        [lo.x0, lo.y, lo.z0],
        [lo.x0, lo.y, lo.z1],
        [hi.x0, ySW, hi.z1],
        [hi.x0, yNW, hi.z0],
        [0, vLo],
        [1, vLo],
        [1, vHi],
        [0, vHi],
      );
    }
  }

  const sideVertexCount = positions.length / 3;

  // Top face (+Y)
  const yNW = yAtTop(r3.x0, r3.z0);
  const yNE = yAtTop(r3.x1, r3.z0);
  const ySE = yAtTop(r3.x1, r3.z1);
  const ySW = yAtTop(r3.x0, r3.z1);

  pushQuad(
    positions,
    normals,
    uvs,
    [r3.x0, ySW, r3.z1],
    [r3.x1, ySE, r3.z1],
    [r3.x1, yNE, r3.z0],
    [r3.x0, yNW, r3.z0],
    [r3.x0 + 0.5, 1 - (r3.z1 + 0.5)],
    [r3.x1 + 0.5, 1 - (r3.z1 + 0.5)],
    [r3.x1 + 0.5, 1 - (r3.z0 + 0.5)],
    [r3.x0 + 0.5, 1 - (r3.z0 + 0.5)],
  );

  const topVertexCount = positions.length / 3 - sideVertexCount;

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  geo.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  geo.addGroup(0, sideVertexCount, 0);
  geo.addGroup(sideVertexCount, topVertexCount, 1);
  return geo;
}

export function createWallFootShadowMaterial(): MeshBasicMaterial {
  const height = 16;
  const data = new Uint8Array(height * 4);
  for (let i = 0; i < height; i += 1) {
    // V = 0 is wall edge (strongest), V = 1 is outer floor edge (fades to 0)
    const t = i / (height - 1);
    const alpha = Math.round(255 * 0.22 * (1 - t) * (1 - t));
    data[i * 4] = 42; // #2A
    data[i * 4 + 1] = 27; // #1B
    data[i * 4 + 2] = 21; // #15
    data[i * 4 + 3] = alpha;
  }
  const tex = new DataTexture(data, 1, height, RGBAFormat, UnsignedByteType);
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.needsUpdate = true;

  return new MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

export function buildWallFootShadows(layer: CaveLayerDef): Group {
  const group = new Group();
  group.name = "CaveWallFootShadows";
  const stripMat = createWallFootShadowMaterial();
  const stripGeo = new PlaneGeometry(1.0, 0.16);
  // Orient so V=0 sits at z = -0.08 (against north wall) and fades toward +Z
  stripGeo.rotateX(-Math.PI / 2);

  for (let y = 0; y < layer.height; y += 1) {
    for (let x = 0; x < layer.width; x += 1) {
      if (caveTileAt(layer, { x, y }) !== "Floor") {
        continue;
      }
      // Check 4 cardinal neighbors for Wall
      const northWall = caveTileAt(layer, { x, y: y - 1 }) === "Wall";
      const southWall = caveTileAt(layer, { x, y: y + 1 }) === "Wall";
      const westWall = caveTileAt(layer, { x: x - 1, y }) === "Wall";
      const eastWall = caveTileAt(layer, { x: x + 1, y }) === "Wall";

      if (northWall) {
        const m = new Mesh(stripGeo, stripMat);
        m.position.set(x + 0.5, 0.004, y + 0.08);
        m.rotation.y = Math.PI;
        group.add(m);
      }
      if (southWall) {
        const m = new Mesh(stripGeo, stripMat);
        m.position.set(x + 0.5, 0.004, y + 0.92);
        group.add(m);
      }
      if (westWall) {
        const m = new Mesh(stripGeo, stripMat);
        m.position.set(x + 0.08, 0.004, y + 0.5);
        m.rotation.y = -Math.PI / 2;
        group.add(m);
      }
      if (eastWall) {
        const m = new Mesh(stripGeo, stripMat);
        m.position.set(x + 0.92, 0.004, y + 0.5);
        m.rotation.y = Math.PI / 2;
        group.add(m);
      }
    }
  }
  return group;
}

export function buildEmberCrackPad(): Group {
  const group = new Group();
  const ringMat = createCaveClayMaterial({ color: "#4B2D22", roughness: 0.94 });
  const coreMat = createCaveClayMaterial({
    color: "#B85D32",
    emissive: "#E88C4F",
    emissiveIntensity: 0.45,
    roughness: 0.78,
  });
  const ring = new Mesh(new TorusGeometry(0.11, 0.032, 8, 16), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.scale.set(1.1, 1.0, 0.55);
  ring.position.set(0, 0.02, 0);
  ring.receiveShadow = true;
  group.add(ring);

  const core = new Mesh(new SphereGeometry(0.085, 10, 8), coreMat);
  core.scale.set(1.1, 0.35, 1.0);
  core.position.set(0, 0.022, 0);
  group.add(core);
  return group;
}

function keyOf(x: number, y: number): string {
  return `${String(x)},${String(y)}`;
}

export function buildCaveEnvironmentProps(
  layer: CaveLayerDef,
  paintedDoors: readonly CavePaintedDoorDef[],
): Group {
  const group = new Group();
  group.name = "CaveEnvironmentProps";

  const forbidden = new Set<string>();
  forbidden.add(keyOf(layer.ladderCell.x, layer.ladderCell.y));
  forbidden.add(keyOf(layer.spawnCell.x, layer.spawnCell.y));
  for (const door of paintedDoors) {
    if (door.layerId === layer.id) {
      forbidden.add(keyOf(door.frontCell.x, door.frontCell.y));
      forbidden.add(keyOf(door.wallCell.x, door.wallCell.y));
    }
  }
  for (const ore of layer.oreCandidates) {
    forbidden.add(keyOf(ore.x, ore.y));
  }
  for (const spawn of layer.monsterSpawns) {
    forbidden.add(keyOf(spawn.x, spawn.y));
  }
  for (const frag of layer.fragments) {
    forbidden.add(keyOf(frag.x, frag.y));
  }
  if (layer.id === "cave_1") {
    for (const c of GHOST_WALL_LOOP) forbidden.add(keyOf(c.x, c.y));
    for (const c of GHOST_WALL_EXIT_CELLS) forbidden.add(keyOf(c.x, c.y));
  }

  const isLayer2 = layer.id === "cave_2";
  const pebbleMatA = createCaveClayMaterial({
    color: isLayer2 ? "#6A4A3E" : "#7C6458",
    roughness: 0.92,
  });
  const pebbleMatB = createCaveClayMaterial({
    color: isLayer2 ? "#825B4A" : "#937868",
    roughness: 0.9,
  });
  const mossMat = createCaveClayMaterial({ color: "#5C7A63", roughness: 0.93 });
  const miniCapMat = createCaveClayMaterial({
    color: "#8BC2B6",
    emissive: "#8BC2B6",
    emissiveIntensity: 0.18,
    roughness: 0.72,
  });
  const woodMatA = createCaveClayMaterial({ color: "#6F4E37", roughness: 0.9 });
  const woodMatB = createCaveClayMaterial({ color: "#5B3E2B", roughness: 0.92 });
  const shardMatA = createCaveClayMaterial({ color: "#9B654C", roughness: 0.9 });
  const shardMatB = createCaveClayMaterial({ color: "#7B4A38", roughness: 0.92 });
  const ashMat = createCaveClayMaterial({ color: "#4A352E", roughness: 0.95 });

  let timberCount = 0;

  for (let y = 1; y < layer.height - 1; y += 1) {
    for (let x = 1; x < layer.width - 1; x += 1) {
      if (caveTileAt(layer, { x, y }) !== "Floor") continue;
      if (forbidden.has(keyOf(x, y))) continue;

      const northWall = caveTileAt(layer, { x, y: y - 1 }) === "Wall";
      const southWall = caveTileAt(layer, { x, y: y + 1 }) === "Wall";
      const westWall = caveTileAt(layer, { x: x - 1, y }) === "Wall";
      const eastWall = caveTileAt(layer, { x: x + 1, y }) === "Wall";
      if (!northWall && !southWall && !westWall && !eastWall) continue;

      const hash = (((x * 374761393) ^ (y * 668265263)) >>> 0) % 100;

      // Old wooden wall-hugging support post (L1 only, non-door north walls, 4-6 per layer)
      if (
        !isLayer2 &&
        northWall &&
        !forbidden.has(keyOf(x, y - 1)) &&
        timberCount < 5 &&
        y >= 3 &&
        x <= 15 &&
        hash % 17 === 0
      ) {
        const post = new Group();
        const beam = new Mesh(new CylinderGeometry(0.045, 0.048, 1.28, 8), woodMatA);
        beam.position.set(0, 0.64, 0);
        beam.receiveShadow = true;
        post.add(beam);

        const cap = new Mesh(new BoxGeometry(0.26, 0.08, 0.1), woodMatB);
        cap.position.set(0, 1.24, 0.02);
        cap.receiveShadow = true;
        post.add(cap);

        post.position.set(x + 0.5, 0, y + 0.06);
        group.add(post);
        timberCount += 1;
        continue;
      }

      // Corner offset toward an adjacent wall
      const ox = westWall ? 0.14 : eastWall ? 0.86 : 0.35 + (hash % 3) * 0.15;
      const oz = northWall ? 0.14 : southWall ? 0.86 : 0.35 + ((hash >> 2) % 3) * 0.15;

      // L1 tiny moss & mini mushrooms in corners
      if (!isLayer2 && (northWall || southWall) && (westWall || eastWall) && hash % 5 === 0) {
        const clump = new Group();
        const pad = new Mesh(new SphereGeometry(0.11, 10, 8), mossMat);
        pad.scale.set(1.3, 0.25, 1.0);
        pad.position.set(0, 0.015, 0);
        pad.receiveShadow = true;
        clump.add(pad);

        for (let i = 0; i < 2; i += 1) {
          const cap = new Mesh(new SphereGeometry(0.036 + i * 0.008, 8, 6), miniCapMat);
          cap.scale.set(1.1, 0.65, 1.1);
          cap.position.set((i - 0.5) * 0.07, 0.055 + i * 0.018, (i - 0.5) * 0.04);
          clump.add(cap);
        }
        clump.position.set(x + ox, 0, y + oz);
        group.add(clump);
        continue;
      }

      // L2 ceramic shards & kiln ash mounds near walls
      if (isLayer2 && hash % 11 === 0) {
        const pile = new Group();
        const ash = new Mesh(new SphereGeometry(0.1, 8, 6), ashMat);
        ash.scale.set(1.2, 0.28, 1.0);
        ash.position.set(0, 0.015, 0);
        ash.receiveShadow = true;
        pile.add(ash);

        for (let i = 0; i < 2; i += 1) {
          const shard = new Mesh(
            new BoxGeometry(0.1, 0.025, 0.07),
            i === 0 ? shardMatA : shardMatB,
          );
          shard.position.set((i - 0.5) * 0.08, 0.022, (i - 0.5) * 0.05);
          shard.rotation.set(0.15 * (i + 1), hash + i * 1.1, 0.1);
          shard.receiveShadow = true;
          pile.add(shard);
        }
        pile.position.set(x + ox, 0, y + oz);
        group.add(pile);
        continue;
      }

      // Clay pebble cluster along wall base (~1 in 13 eligible wall-adjacent cells)
      if (hash % 13 === 0) {
        const pebbles = new Group();
        const count = 2 + (hash % 2);
        for (let i = 0; i < count; i += 1) {
          const r = 0.055 + ((hash + i * 7) % 5) * 0.01;
          const stone = new Mesh(
            new SphereGeometry(r, 8, 6),
            i % 2 === 0 ? pebbleMatA : pebbleMatB,
          );
          stone.scale.set(1.15, 0.55, 0.95);
          stone.position.set((i - 0.5) * 0.09, r * 0.45, ((i % 2) - 0.5) * 0.06);
          stone.receiveShadow = true;
          pebbles.add(stone);
        }
        pebbles.position.set(x + ox, 0, y + oz);
        group.add(pebbles);
      }
    }
  }

  return group;
}
