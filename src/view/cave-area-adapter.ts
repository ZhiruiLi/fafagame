import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
} from "three";
import {
  CAVE_LAYER1_LADDER_DOWN_CELL,
  GHOST_WALL_EXIT_CELLS,
  GHOST_WALL_LOOP,
  caveTileAt,
  isDoorActive,
  type CaveLayerDef,
  type CaveMonsterStance,
  type CavePaintedDoorDef,
  type Cell,
  type SimWorld,
} from "../sim/index.js";
import type { AreaSceneAdapter } from "./area-director.js";
import type { AssetCache, CaveSurfaceKey } from "./asset-cache.js";
import {
  buildCaveEnvironmentProps,
  buildEmberCrackPad,
  buildRoundedCaveWallGeometry,
  buildWallFootShadows,
} from "./cave-clay-geometry.js";
import {
  buildCaveOreMesh,
  buildCaveRelicMesh,
  buildDeepSealGateMesh,
  buildMudBallMesh,
  buildQueuerMesh,
  buildToddlerMesh,
  buildToddlerTelegraphTile,
  buildTuantuanMesh,
  buildUnroundedMesh,
  buildWallPatcherMesh,
} from "./cave-meshes.js";
import type { BoxCollider2D } from "./collision.js";
import { createCaveClayMaterial } from "./shaders.js";

export const CAVE_ORIGIN = new Vector3(-80, 0, 40);
export const CAVE_SKIRT_SIZE = 24;
export const CAVE_SKIRT_MARGIN = 22;

const CAVE_SHROUD_VERTEX_SHADER = /* glsl */ `
varying vec2 vLocalXZ;

void main() {
  vec4 localPos = vec4(position, 1.0);
  // PlaneGeometry lies in XY and is rotated -PI/2 around X, so local (x, -y) maps to (x, z) around center.
  vLocalXZ = vec2(localPos.x, -localPos.y);
  gl_Position = projectionMatrix * modelViewMatrix * localPos;
}
`;

const CAVE_SHROUD_FRAGMENT_SHADER = /* glsl */ `
uniform vec2 uHalfInner;
uniform vec3 uSkirtColor;
uniform vec3 uVoidColor;

varying vec2 vLocalXZ;

void main() {
  vec2 q = abs(vLocalXZ) - uHalfInner;
  float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  if (dist <= 0.0) {
    discard;
  }

  // Smoothly cover the outer 0.55m of perimeter wall tops so no hard vertical seam appears.
  float alpha = smoothstep(0.0, 0.55, dist);
  // Softly fade the dark rock skirt outward into the deep void background.
  float fade = smoothstep(0.35, 4.8, dist);
  vec3 color = mix(uSkirtColor, uVoidColor, fade);
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}
`;

export function createCaveOuterSkirtMaterial(
  width: number,
  height: number,
  skirtColor = "#322A2B",
  voidColor = "#1A1D23",
): ShaderMaterial {
  const innerInset = 0.55;
  return new ShaderMaterial({
    vertexShader: CAVE_SHROUD_VERTEX_SHADER,
    fragmentShader: CAVE_SHROUD_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uHalfInner: {
        value: new Vector2(
          Math.max(0.5, width * 0.5 - innerInset),
          Math.max(0.5, height * 0.5 - innerInset),
        ),
      },
      uSkirtColor: { value: new Color(skirtColor) },
      uVoidColor: { value: new Color(voidColor) },
    },
  });
}

interface CaveTheme {
  readonly voidColor: string;
  readonly skirtColor: string;
  readonly floorFallback: string;
  readonly wallFallback: string;
  readonly sealColor: string;
  readonly entryLightColor: string;
  readonly entryLightIntensity: number;
  readonly entryLightDistance: number;
  readonly floorKeys: readonly [CaveSurfaceKey, CaveSurfaceKey, CaveSurfaceKey];
  readonly wallSideKey: CaveSurfaceKey;
  readonly wallTopKey: CaveSurfaceKey;
}

export const CAVE_LAYER1_VOID_COLOR = "#1D1716";
export const CAVE_LAYER1_SKIRT_COLOR = "#4B2A1A";

const CAVE_LAYER1_THEME: CaveTheme = {
  voidColor: CAVE_LAYER1_VOID_COLOR,
  skirtColor: CAVE_LAYER1_SKIRT_COLOR,
  floorFallback: "#A07A64",
  wallFallback: "#926F5D",
  sealColor: "#604A42",
  entryLightColor: "#EADFD0",
  entryLightIntensity: 0.95,
  entryLightDistance: 4.8,
  floorKeys: ["l1Floor1", "l1Floor2", "l1Floor3"],
  wallSideKey: "l1WallSide",
  wallTopKey: "l1WallTop",
};

export const CAVE_LAYER2_VOID_COLOR = "#160B08";
export const CAVE_LAYER2_SKIRT_COLOR = "#280D06";

const CAVE_LAYER2_THEME: CaveTheme = {
  voidColor: CAVE_LAYER2_VOID_COLOR,
  skirtColor: CAVE_LAYER2_SKIRT_COLOR,
  floorFallback: "#8C5E4A",
  wallFallback: "#7F5443",
  sealColor: "#523830",
  entryLightColor: "#E2C5A8",
  entryLightIntensity: 0.78,
  entryLightDistance: 4.5,
  floorKeys: ["l2Floor1", "l2Floor2", "l2Floor3"],
  wallSideKey: "l2WallSide",
  wallTopKey: "l2WallTop",
};

const GHOST_WALL_FLOOR_TINT = new Color("#F7EFE6");
const LAYER2_SMOOTHED_TINT = new Color("#FFF2E2");

interface MonsterRenderEntry {
  readonly node: Group;
  readonly kind: string;
  readonly stance: CaveMonsterStance;
  readonly aimDx: number;
  readonly aimDy: number;
  readonly size: 0 | 1 | 2;
  readonly patrolDir: number;
  readonly groupId: string | null;
}

interface PaintedDoorVisual {
  readonly def: CavePaintedDoorDef;
  readonly group: Group;
  readonly hiddenMat: MeshBasicMaterial;
  readonly discoveredMat: MeshBasicMaterial;
  discovered: boolean;
  revealStartSec: number | null;
  revealProgress: number;
}

interface GhostFingerprintPair {
  readonly faintMat: MeshBasicMaterial;
  readonly clearMat: MeshBasicMaterial;
}

interface GhostFloorEntry {
  readonly material: MeshStandardMaterial;
  readonly baseColor: Color;
}

interface FingerprintPlacement {
  readonly x: number;
  readonly z: number;
  readonly rotY: number;
}

const GHOST_FINGERPRINT_SPOTS: readonly FingerprintPlacement[] = [
  // West divider walls bordering loop (18,6) & (18,7)
  { x: 17.5, z: 6.5, rotY: Math.PI / 2 },
  { x: 17.5, z: 7.5, rotY: Math.PI / 2 },
  // Center divider walls inside loop (20,6) & (21,6)
  { x: 20.5, z: 6.5, rotY: 0 },
  { x: 21.5, z: 6.5, rotY: 0 },
  // North-east corner wall (22,4)
  { x: 22.5, z: 4.5, rotY: 0 },
  // South-east walls (21,9) & (22,9)
  { x: 21.5, z: 9.5, rotY: Math.PI },
  { x: 22.5, z: 9.5, rotY: Math.PI },
  // East wall inner half (shifted -0.18m inward to avoid outer rock shroud overlap)
  { x: 23.32, z: 5.5, rotY: -Math.PI / 2 },
  { x: 23.32, z: 6.5, rotY: -Math.PI / 2 },
  { x: 23.32, z: 7.5, rotY: -Math.PI / 2 },
  { x: 23.32, z: 8.5, rotY: -Math.PI / 2 },
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function cellKey(x: number, y: number): string {
  return `${String(x)},${String(y)}`;
}

export class CaveAreaAdapter implements AreaSceneAdapter {
  public readonly id: string;
  public readonly root = new Group();
  public readonly spawnPoint: Vector3;
  public readonly exitPoint: Vector3;

  private readonly layer: CaveLayerDef;
  private readonly assets: AssetCache | null;
  private readonly paintedDoors: readonly CavePaintedDoorDef[];
  private readonly theme: CaveTheme;
  private readonly dynamicGroup = new Group();
  private readonly monsterNodes = new Map<string, MonsterRenderEntry>();
  private readonly monsterFlashUntil = new Map<string, number>();
  private readonly unroundedPuffUntil = new Map<string, number>();
  private readonly queuerStepStartSec = new Map<string, number>();
  private readonly fragmentNodes = new Map<string, Group>();
  private readonly telegraphNodes: Group[] = [];
  private readonly accentLights: PointLight[] = [];
  private readonly doorVisuals: PaintedDoorVisual[] = [];
  private readonly ghostFloors: GhostFloorEntry[] = [];
  private readonly ghostFingerprints: GhostFingerprintPair[] = [];
  private readonly wallMeshes = new Map<string, Mesh>();

  private seenRevision = -1;
  private ghostWallActive = false;
  private ghostWallBlend = 0;
  private lastUpdateSec = 0;

  constructor(
    layer: CaveLayerDef,
    assets: AssetCache | null = null,
    paintedDoors: readonly CavePaintedDoorDef[] = [],
  ) {
    this.layer = layer;
    this.assets = assets;
    this.paintedDoors = paintedDoors.filter((door) => door.layerId === layer.id);
    this.id = layer.id;
    this.theme = layer.id === "cave_2" ? CAVE_LAYER2_THEME : CAVE_LAYER1_THEME;
    this.root.name = `Cave_${layer.id}`;
    this.root.position.copy(CAVE_ORIGIN);
    this.root.visible = false;

    this.spawnPoint = this.cellToWorld(layer.spawnCell);
    this.exitPoint = this.cellToWorld(layer.ladderCell);

    this.buildStaticShell();
    if (this.assets !== null) {
      this.buildPaintedDoors();
      if (layer.id === "cave_1") {
        this.buildGhostWallFingerprints();
      }
    }
    this.root.add(this.dynamicGroup);
  }

  public cellToWorld(cell: Cell): Vector3 {
    return new Vector3(CAVE_ORIGIN.x + cell.x + 0.5, 0, CAVE_ORIGIN.z + cell.y + 0.5);
  }

  public worldToCell(worldPos: Vector3): Cell {
    return {
      x: Math.floor(worldPos.x - CAVE_ORIGIN.x),
      y: Math.floor(worldPos.z - CAVE_ORIGIN.z),
    };
  }

  public setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  public getColliders(): readonly BoxCollider2D[] {
    return [];
  }

  public clampCameraFocus(focus: Vector3, halfW: number, halfH: number, pitchRad: number): void {
    const worldMinX = CAVE_ORIGIN.x - CAVE_SKIRT_MARGIN;
    const worldMaxX = CAVE_ORIGIN.x + this.layer.width + CAVE_SKIRT_MARGIN;
    const worldMinZ = CAVE_ORIGIN.z - CAVE_SKIRT_MARGIN;
    const worldMaxZ = CAVE_ORIGIN.z + this.layer.height + CAVE_SKIRT_MARGIN;

    const sinPitch = Math.max(0.35, Math.sin(Math.abs(pitchRad)));
    const halfZ = halfH / sinPitch;

    const minX = Math.max(CAVE_ORIGIN.x + 2.5, worldMinX + halfW);
    const maxX = Math.min(CAVE_ORIGIN.x + this.layer.width - 2.5, worldMaxX - halfW);
    const minZ = Math.max(CAVE_ORIGIN.z + 2.0, worldMinZ + halfZ);
    const maxZ = Math.min(CAVE_ORIGIN.z + this.layer.height - 2.0, worldMaxZ - halfZ);

    focus.x =
      minX <= maxX
        ? Math.min(maxX, Math.max(minX, focus.x))
        : CAVE_ORIGIN.x + this.layer.width * 0.5;
    focus.z =
      minZ <= maxZ
        ? Math.min(maxZ, Math.max(minZ, focus.z))
        : CAVE_ORIGIN.z + this.layer.height * 0.5;
  }

  public triggerMonsterHit(monsterId: string, nowSec: number): void {
    this.monsterFlashUntil.set(monsterId, nowSec + 0.25);
  }

  public triggerUnroundedAbsorb(monsterId: string, nowSec: number): void {
    this.unroundedPuffUntil.set(monsterId, nowSec + 0.25);
  }

  public triggerQueuerStep(groupId: string, nowSec: number): void {
    this.queuerStepStartSec.set(groupId, nowSec);
  }

  public triggerPaintedDoorReveal(doorId: string, nowSec: number): void {
    const visual = this.doorVisuals.find((d) => d.def.id === doorId);
    if (visual !== undefined) {
      visual.discovered = true;
      visual.revealStartSec = nowSec;
      visual.revealProgress = 0;
    }
  }

  public syncFromWorld(world: SimWorld): void {
    if (this.seenRevision === world.revision) {
      return;
    }
    this.seenRevision = world.revision;
    this.ghostWallActive = this.layer.id === "cave_1" && world.ghostWallActive;

    // Sync painted doors visibility & discovered state
    for (const visual of this.doorVisuals) {
      const active = isDoorActive(visual.def, world.caveLayer2Unlocked);
      visual.group.visible = active;
      const isDiscovered = world.discoveredPaintedDoors.includes(visual.def.id);
      if (isDiscovered && !visual.discovered) {
        visual.discovered = true;
        if (visual.revealStartSec === null) {
          visual.revealProgress = 1;
        }
      } else if (!isDiscovered) {
        visual.discovered = false;
        visual.revealStartSec = null;
        visual.revealProgress = 0;
      }
    }

    this.dynamicGroup.clear();
    this.monsterNodes.clear();
    this.fragmentNodes.clear();
    this.telegraphNodes.length = 0;

    if (this.layer.id === "cave_1") {
      const gate = buildDeepSealGateMesh(world.caveLayer2Unlocked);
      gate.position.set(
        CAVE_LAYER1_LADDER_DOWN_CELL.x + 0.5,
        0,
        CAVE_LAYER1_LADDER_DOWN_CELL.y + 0.5,
      );
      this.dynamicGroup.add(gate);
    }

    const state = world.caveLayerState(this.id);
    if (state === null) {
      return;
    }

    // Sync wall_patcher smoothed walls on cave_2
    if (this.layer.id === "cave_2") {
      const smoothedSet = new Set(state.smoothedWalls.map((w) => cellKey(w.x, w.y)));
      const baseColor = new Color("#FFFFFF");
      const smoothColor = baseColor.clone().lerp(LAYER2_SMOOTHED_TINT, 0.25);
      for (const [k, wallMesh] of this.wallMeshes) {
        const mats = Array.isArray(wallMesh.material) ? wallMesh.material : [wallMesh.material];
        for (const mat of mats) {
          if (mat instanceof MeshStandardMaterial) {
            if (smoothedSet.has(k)) {
              mat.color.copy(smoothColor);
              mat.roughness = 0.78;
            } else {
              mat.color.copy(baseColor);
              mat.roughness = 0.92;
            }
          }
        }
      }
    }

    for (const ore of state.ores) {
      const mesh = buildCaveOreMesh(ore.kind);
      mesh.position.set(ore.x + 0.5, 0, ore.y + 0.5);
      this.dynamicGroup.add(mesh);
    }

    // Ground mud balls (3D clay spheres; always visible even during ghost wall)
    for (const ball of state.mudBalls) {
      const mesh = buildMudBallMesh();
      mesh.position.set(ball.x + 0.5, 0, ball.y + 0.5);
      this.dynamicGroup.add(mesh);
    }

    for (const frag of this.layer.fragments) {
      if (world.collectedFragments.includes(frag.itemId)) {
        continue;
      }
      const mesh = buildCaveRelicMesh(frag.itemId, "cave");
      mesh.position.set(frag.x + 0.5, 0.01, frag.y + 0.5);
      this.dynamicGroup.add(mesh);
      this.fragmentNodes.set(frag.itemId, mesh);
    }

    for (const monster of state.monsters) {
      let mesh: Group;
      if (monster.kind === "toddler") {
        mesh = buildToddlerMesh();
      } else if (monster.kind === "unrounded") {
        mesh = buildUnroundedMesh(monster.size ?? 0);
      } else if (monster.kind === "wall_patcher") {
        mesh = buildWallPatcherMesh();
      } else if (monster.kind === "queuer") {
        mesh = buildQueuerMesh();
      } else {
        mesh = buildTuantuanMesh();
      }
      mesh.position.set(monster.x + 0.5, 0, monster.y + 0.5);
      if (monster.kind === "toddler" && (monster.aimDx !== 0 || monster.aimDy !== 0)) {
        mesh.rotation.y = Math.atan2(monster.aimDx, monster.aimDy);
      } else if (monster.kind === "wall_patcher") {
        const dir = monster.patrolDir ?? 0;
        const yawTable = [Math.PI / 2, 0, -Math.PI / 2, Math.PI];
        mesh.rotation.y = yawTable[dir] ?? 0;
      }
      this.dynamicGroup.add(mesh);
      this.monsterNodes.set(monster.id, {
        node: mesh,
        kind: monster.kind,
        stance: monster.stance,
        aimDx: monster.aimDx,
        aimDy: monster.aimDy,
        size: monster.size ?? 0,
        patrolDir: monster.patrolDir ?? 0,
        groupId: monster.groupId ?? null,
      });

      // Zero-text warm amber telegraph rings ahead of winding-up toddler (up to 2 Floor cells)
      if (monster.kind === "toddler" && monster.stance === "windup") {
        for (let step = 1; step <= 2; step += 1) {
          const tx = monster.x + monster.aimDx * step;
          const ty = monster.y + monster.aimDy * step;
          if (
            ty <= this.layer.safeMaxY ||
            caveTileAt(this.layer, { x: tx, y: ty }, world.caveLayer2Unlocked) !== "Floor"
          ) {
            break;
          }
          const tile = buildToddlerTelegraphTile();
          tile.position.set(tx + 0.5, 0, ty + 0.5);
          this.dynamicGroup.add(tile);
          this.telegraphNodes.push(tile);
        }
      }
    }
  }

  public update(nowSec: number, playerCell: Cell): void {
    const dt =
      this.lastUpdateSec > 0 ? Math.min(0.1, Math.max(0, nowSec - this.lastUpdateSec)) : 0.016;
    this.lastUpdateSec = nowSec;

    if (!this.root.visible) {
      return;
    }

    const baseIntensity = this.layer.id === "cave_2" ? 0.92 : 0.48;
    this.accentLights.forEach((light, index) => {
      light.intensity =
        baseIntensity * (1 + 0.08 * Math.sin((nowSec * Math.PI * 2) / (5.5 + index * 0.6)));
    });

    // Painted doors 0.9s reveal crossfade + subtle breath
    for (const visual of this.doorVisuals) {
      if (!visual.group.visible) {
        continue;
      }
      if (visual.discovered && visual.revealStartSec !== null) {
        const elapsed = nowSec - visual.revealStartSec;
        visual.revealProgress = smoothstep(0, 0.9, elapsed);
        if (elapsed >= 0.9) {
          visual.revealStartSec = null;
          visual.revealProgress = 1;
        }
      }
      const p = visual.revealProgress;
      const breath = p >= 1 ? 0.97 + 0.03 * Math.sin((nowSec * Math.PI * 2) / 4.0) : 1;
      visual.hiddenMat.opacity = 1 - p;
      visual.discoveredMat.opacity = p * breath;
    }

    // Ghost wall 0.6s activate / 0.4s deactivate blend (cave_1 only)
    if (this.layer.id === "cave_1") {
      const target = this.ghostWallActive ? 1 : 0;
      if (this.ghostWallBlend < target) {
        this.ghostWallBlend = Math.min(1, this.ghostWallBlend + dt / 0.6);
      } else if (this.ghostWallBlend > target) {
        this.ghostWallBlend = Math.max(0, this.ghostWallBlend - dt / 0.4);
      }
      const b = this.ghostWallBlend;
      for (const floorEntry of this.ghostFloors) {
        floorEntry.material.color.copy(floorEntry.baseColor).lerp(GHOST_WALL_FLOOR_TINT, 0.35 * b);
      }
      for (const fp of this.ghostFingerprints) {
        fp.faintMat.opacity = 1 - b;
        fp.clearMat.opacity = b;
      }
    }

    // Fragment subtle hover
    for (const frag of this.layer.fragments) {
      const node = this.fragmentNodes.get(frag.itemId);
      if (node === undefined) {
        continue;
      }
      const near = Math.max(Math.abs(playerCell.x - frag.x), Math.abs(playerCell.y - frag.y)) <= 1;
      const body = node.getObjectByName("RelicBody");
      if (body !== undefined) {
        body.position.y = near ? 0 : Math.sin((nowSec * Math.PI * 2) / 2.8) * 0.015;
      }
      const halo = node.getObjectByName("RelicHalo");
      if (halo instanceof Mesh && halo.material instanceof MeshBasicMaterial) {
        halo.material.opacity = near ? 0.22 : 0.13;
      }
    }

    // Telegraph pulse (strictly zero text)
    const pulseWave = 0.5 + 0.5 * Math.sin(16 * nowSec);
    for (const tile of this.telegraphNodes) {
      const fill = tile.getObjectByName("TelegraphFill");
      if (fill instanceof Mesh && fill.material instanceof MeshBasicMaterial) {
        fill.material.opacity = 0.2 + 0.24 * pulseWave;
      }
      const ring = tile.getObjectByName("TelegraphRing");
      if (ring instanceof Mesh) {
        const s = 0.92 + 0.12 * pulseWave;
        ring.scale.set(s, s, 1);
      }
    }

    // Monster animations
    for (const [id, entry] of this.monsterNodes) {
      const { node, kind, stance } = entry;
      const flashEnd = this.monsterFlashUntil.get(id) ?? 0;

      if (kind === "unrounded") {
        const body = node.getObjectByName("UnroundedBody");
        const puffEnd = this.unroundedPuffUntil.get(id) ?? 0;
        if (flashEnd > nowSec) {
          const remain = (flashEnd - nowSec) / 0.25;
          node.scale.set(1 + 0.1 * remain, 0.86 + 0.14 * (1 - remain), 1 + 0.1 * remain);
          if (body instanceof Mesh && body.material instanceof MeshStandardMaterial) {
            body.material.color.set("#9C6B4E").lerp(new Color("#FFF4E6"), 0.4 * remain);
          }
        } else if (puffEnd > nowSec) {
          const t = 1 - (puffEnd - nowSec) / 0.25;
          const puff = 1 + 0.1 * Math.sin(t * Math.PI);
          node.scale.set(puff, puff, puff);
        } else {
          const breath = 1 + 0.02 * Math.sin((nowSec * Math.PI * 2) / 2.8);
          node.scale.set(1, breath, 1);
          if (body instanceof Mesh && body.material instanceof MeshStandardMaterial) {
            body.material.color.set("#9C6B4E");
          }
        }
        continue;
      }

      if (kind === "wall_patcher") {
        const rig = node.getObjectByName("WallPatcherRig");
        const palmR = node.getObjectByName("WallPatcherPalmR");
        const body = node.getObjectByName("WallPatcherBody");
        if (flashEnd > nowSec) {
          const remain = (flashEnd - nowSec) / 0.25;
          node.scale.set(1 + 0.08 * remain, 1 - 0.14 * remain, 1 + 0.08 * remain);
          if (body instanceof Mesh && body.material instanceof MeshStandardMaterial) {
            body.material.color.set("#A88470").lerp(new Color("#FFF4E6"), 0.35 * remain);
          }
        } else {
          node.scale.set(1, 1, 1);
          if (rig !== undefined) {
            rig.rotation.z = 0.052 * Math.sin((nowSec * Math.PI * 2) / 1.8);
          }
          if (palmR !== undefined) {
            palmR.position.y = 0.42 + 0.07 * Math.sin((nowSec * Math.PI * 2) / 0.6);
          }
          if (body instanceof Mesh && body.material instanceof MeshStandardMaterial) {
            body.material.color.set("#A88470");
          }
        }
        continue;
      }

      if (kind === "queuer") {
        const rig = node.getObjectByName("QueuerRig");
        const torso = node.getObjectByName("QueuerTorso");
        const stepStart =
          entry.groupId !== null ? (this.queuerStepStartSec.get(entry.groupId) ?? -10) : -10;
        const stepElapsed = nowSec - stepStart;
        const hop =
          stepElapsed >= 0 && stepElapsed <= 0.22
            ? 0.04 * Math.sin((stepElapsed / 0.22) * Math.PI)
            : 0;
        if (rig !== undefined) {
          rig.position.y = hop;
        }
        if (flashEnd > nowSec) {
          const remain = (flashEnd - nowSec) / 0.25;
          node.scale.set(1 + 0.1 * remain, 1 - 0.16 * remain, 1 + 0.1 * remain);
          if (torso instanceof Mesh && torso.material instanceof MeshStandardMaterial) {
            torso.material.color.set("#AD8D79").lerp(new Color("#FFF4E6"), 0.4 * remain);
          }
        } else {
          // Strict frame-exact synchronized breathing across the entire group (zero per-member offset)
          const syncBreath = 1 + 0.015 * Math.sin((nowSec * Math.PI * 2) / 2.6);
          node.scale.set(1, syncBreath, 1);
          if (torso instanceof Mesh && torso.material instanceof MeshStandardMaterial) {
            torso.material.color.set("#AD8D79");
          }
        }
        continue;
      }

      if (kind === "toddler") {
        const rig = node.getObjectByName("ToddlerRig");
        const torso = node.getObjectByName("ToddlerTorso");
        if (flashEnd > nowSec) {
          const remain = (flashEnd - nowSec) / 0.25;
          const t = 0.25 - (flashEnd - nowSec);
          const jelly = 1 + 0.12 * Math.exp(-10 * t) * Math.cos(32 * t);
          node.scale.set(jelly, 1, jelly);
          if (rig !== undefined) {
            rig.rotation.x = -0.24 * remain;
            rig.rotation.z = 0;
          }
          if (torso instanceof Mesh && torso.material instanceof MeshStandardMaterial) {
            torso.material.emissive.set("#5A463A");
            torso.material.emissiveIntensity = Math.min(1, remain * 1.6);
          }
        } else if (stance === "windup") {
          node.scale.set(1, 1, 1);
          if (rig !== undefined) {
            rig.rotation.x = 0.31;
            rig.rotation.z = 0.15 * Math.sin(20 * nowSec);
          }
          if (torso instanceof Mesh && torso.material instanceof MeshStandardMaterial) {
            torso.material.emissiveIntensity = 0;
          }
        } else {
          const breath = 1 + 0.03 * Math.sin(2.2 * nowSec + id.length);
          node.scale.set(1, breath, 1);
          if (rig !== undefined) {
            rig.rotation.x = 0;
            rig.rotation.z = 0.03 * Math.sin(1.4 * nowSec + id.length);
          }
          if (torso instanceof Mesh && torso.material instanceof MeshStandardMaterial) {
            torso.material.emissiveIntensity = 0;
          }
        }
        continue;
      }

      // Tuantuan idle breath + hit flash/squash
      const phase = nowSec * ((Math.PI * 2) / 2.4) + id.length;
      const body = node.getObjectByName("TuantuanBody");
      if (flashEnd > nowSec) {
        const remain = (flashEnd - nowSec) / 0.25;
        node.scale.set(1 + 0.12 * remain, 1 - 0.18 * remain, 1 + 0.12 * remain);
        if (body instanceof Mesh && body.material instanceof MeshStandardMaterial) {
          body.material.color.set("#8C5A3C").lerp(new Color("#FFF4E6"), 0.45 * remain);
        }
      } else {
        const s = Math.sin(phase);
        node.scale.set(1 - 0.015 * s, 1 + 0.025 * s, 1 - 0.015 * s);
        if (body instanceof Mesh && body.material instanceof MeshStandardMaterial) {
          body.material.color.set("#8C5A3C");
        }
      }
    }
  }

  private buildPaintedDoors(): void {
    if (this.assets === null) return;
    const isLayer2 = this.layer.id === "cave_2";
    const hiddenTex = this.assets.getCaveDecal(isLayer2 ? "doorC2Hidden" : "doorC1Hidden");
    const discoveredTex = this.assets.getCaveDecal(
      isLayer2 ? "doorC2Discovered" : "doorC1Discovered",
    );
    const decalGeo = new PlaneGeometry(1.0, 1.34375);

    for (const door of this.paintedDoors) {
      const group = new Group();
      group.name = `PaintedDoor_${door.id}`;
      // Placed on south face (+Z) of north wall cell, bottom flush with Y=0
      group.position.set(door.wallCell.x + 0.5, 1.34375 * 0.5, door.wallCell.y + 1.0 + 0.006);

      const hiddenMat = new MeshBasicMaterial({
        map: hiddenTex,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const hiddenMesh = new Mesh(decalGeo, hiddenMat);
      hiddenMesh.renderOrder = 3;

      const discoveredMat = new MeshBasicMaterial({
        map: discoveredTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const discoveredMesh = new Mesh(decalGeo, discoveredMat);
      discoveredMesh.position.z = 0.002;
      discoveredMesh.renderOrder = 4;

      group.add(hiddenMesh, discoveredMesh);
      this.root.add(group);
      this.doorVisuals.push({
        def: door,
        group,
        hiddenMat,
        discoveredMat,
        discovered: false,
        revealStartSec: null,
        revealProgress: 0,
      });
    }
  }

  private buildGhostWallFingerprints(): void {
    if (this.assets === null) return;
    const faintTex = this.assets.getCaveDecal("ghostFingerprintsFaint");
    const clearTex = this.assets.getCaveDecal("ghostFingerprintsClear");
    const geo = new PlaneGeometry(0.92, 0.92);

    for (const spot of GHOST_FINGERPRINT_SPOTS) {
      const faintMat = new MeshBasicMaterial({
        map: faintTex,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      const faintMesh = new Mesh(geo, faintMat);
      faintMesh.rotation.order = "YXZ";
      faintMesh.rotation.x = -Math.PI / 2;
      faintMesh.rotation.y = spot.rotY;
      faintMesh.position.set(spot.x, 1.356, spot.z);
      faintMesh.renderOrder = 3;

      const clearMat = new MeshBasicMaterial({
        map: clearTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const clearMesh = new Mesh(geo, clearMat);
      clearMesh.rotation.order = "YXZ";
      clearMesh.rotation.x = -Math.PI / 2;
      clearMesh.rotation.y = spot.rotY;
      clearMesh.position.set(spot.x, 1.358, spot.z);
      clearMesh.renderOrder = 4;

      this.root.add(faintMesh, clearMesh);
      this.ghostFingerprints.push({ faintMat, clearMat });
    }
  }

  private buildStaticShell(): void {
    const skirt = CAVE_SKIRT_SIZE;
    // Deep rock base plate matching scene.background with toneMapped disabled.
    const voidPlate = new Mesh(
      new PlaneGeometry(this.layer.width + skirt * 2, this.layer.height + skirt * 2),
      new MeshBasicMaterial({ color: this.theme.voidColor, toneMapped: false }),
    );
    voidPlate.name = "CaveVoidPlate";
    voidPlate.rotation.x = -Math.PI / 2;
    voidPlate.position.set(this.layer.width / 2, -0.06, this.layer.height / 2);
    this.root.add(voidPlate);

    // Single seamless outer rock shroud softly blending perimeter wall tops -> skirtColor -> voidColor
    const outerRockShroud = new Mesh(
      new PlaneGeometry(this.layer.width + skirt * 2, this.layer.height + skirt * 2),
      createCaveOuterSkirtMaterial(
        this.layer.width,
        this.layer.height,
        this.theme.skirtColor,
        this.theme.voidColor,
      ),
    );
    outerRockShroud.name = "CaveOuterRockShroud";
    outerRockShroud.rotation.x = -Math.PI / 2;
    outerRockShroud.position.set(this.layer.width / 2, 1.354, this.layer.height / 2);
    outerRockShroud.renderOrder = 2;
    this.root.add(outerRockShroud);

    const floorMats = this.theme.floorKeys.map((key) =>
      createCaveClayMaterial({
        ...(this.assets !== null
          ? { map: this.assets.getCaveSurface(key), color: "#FFFFFF" }
          : { color: this.theme.floorFallback }),
        roughness: 0.94,
        metalness: 0,
      }),
    );
    const wallSideMat = createCaveClayMaterial({
      ...(this.assets !== null
        ? { map: this.assets.getCaveSurface(this.theme.wallSideKey), color: "#FFFFFF" }
        : { color: this.theme.wallFallback }),
      roughness: 0.92,
      metalness: 0,
    });
    const wallTopMat = createCaveClayMaterial({
      ...(this.assets !== null
        ? { map: this.assets.getCaveSurface(this.theme.wallTopKey), color: "#FFFFFF" }
        : { color: this.theme.wallFallback }),
      roughness: 0.93,
      metalness: 0,
    });
    const sealMat = createCaveClayMaterial({
      color: this.theme.sealColor,
      roughness: 0.95,
      metalness: 0,
    });
    // Seamless 1.0 x 0.08 x 1.0 floor tiles (zero black gaps, no checkerboard, no rotation)
    const tileGeo = new BoxGeometry(1.0, 0.08, 1.0);
    const sealGeo = new BoxGeometry(1.0, 1.35, 1.0);

    const ghostFloorKeys = new Set<string>();
    const fingerprintWallKeys = new Set<string>();
    if (this.layer.id === "cave_1") {
      for (const c of GHOST_WALL_LOOP) ghostFloorKeys.add(cellKey(c.x, c.y));
      for (const c of GHOST_WALL_EXIT_CELLS) ghostFloorKeys.add(cellKey(c.x, c.y));
      for (const spot of GHOST_FINGERPRINT_SPOTS) {
        fingerprintWallKeys.add(cellKey(Math.floor(spot.x), Math.floor(spot.z)));
      }
    }

    const isWallLike = (cx: number, cy: number): boolean => {
      if (cx < 0 || cy < 0 || cx >= this.layer.width || cy >= this.layer.height) {
        return true;
      }
      return caveTileAt(this.layer, { x: cx, y: cy }) === "Wall";
    };

    for (let y = 0; y < this.layer.height; y += 1) {
      for (let x = 0; x < this.layer.width; x += 1) {
        const kind = caveTileAt(this.layer, { x, y });
        const key = cellKey(x, y);
        // Deterministic variant assignment (hash % 3, strictly NO 90-degree rotation)
        const h = ((x * 73856093) ^ (y * 19349663)) >>> 0;
        const baseFloorMat = floorMats[h % 3] ?? floorMats[0];
        if (baseFloorMat !== undefined) {
          let floorMat: MeshStandardMaterial;
          if (ghostFloorKeys.has(key)) {
            floorMat = baseFloorMat.clone();
            this.ghostFloors.push({
              material: floorMat,
              baseColor: new Color("#FFFFFF"),
            });
          } else {
            floorMat = baseFloorMat;
          }
          const floor = new Mesh(tileGeo, floorMat);
          floor.position.set(x + 0.5, -0.04, y + 0.5);
          floor.receiveShadow = true;
          this.root.add(floor);
        }

        if (kind === "Wall") {
          const isPerimeter =
            x === 0 || y === 0 || x === this.layer.width - 1 || y === this.layer.height - 1;
          const keepFlatTop = isPerimeter || fingerprintWallKeys.has(key);
          const wallGeo = buildRoundedCaveWallGeometry(
            {
              north: isWallLike(x, y - 1),
              south: isWallLike(x, y + 1),
              west: isWallLike(x - 1, y),
              east: isWallLike(x + 1, y),
            },
            keepFlatTop
              ? undefined
              : (lx, lz) => {
                  const wx = x + 0.5 + lx;
                  const wz = y + 0.5 + lz;
                  return Math.sin(wx * 1.15) * Math.cos(wz * 1.15) * 0.01;
                },
          );
          // On cave_2, give east-expansion interior walls individual materials so wall_patcher can smooth them
          const wallMaterials =
            this.layer.id === "cave_2" && x >= 15
              ? [wallSideMat.clone(), wallTopMat.clone()]
              : [wallSideMat, wallTopMat];
          const wall = new Mesh(wallGeo, wallMaterials);
          wall.position.set(x + 0.5, 0, y + 0.5);
          wall.castShadow = true;
          wall.receiveShadow = true;
          this.root.add(wall);
          if (this.layer.id === "cave_2" && x >= 15) {
            this.wallMeshes.set(key, wall);
          }
        } else if (kind === "DeepSeal" && this.layer.id !== "cave_1") {
          const seal = new Mesh(sealGeo, sealMat);
          seal.position.set(x + 0.5, 0.675, y + 0.5);
          seal.castShadow = true;
          seal.receiveShadow = true;
          this.root.add(seal);
        } else if (kind === "Ladder") {
          this.buildInnerLadder(x + 0.5, y + 0.5);
        }
      }
    }

    this.root.add(buildWallFootShadows(this.layer));
    this.root.add(buildCaveEnvironmentProps(this.layer, this.paintedDoors));

    // Light spilling down the entrance ladder
    const entryLight = new PointLight(
      this.theme.entryLightColor,
      this.theme.entryLightIntensity,
      this.theme.entryLightDistance,
      1.8,
    );
    entryLight.position.set(this.layer.ladderCell.x + 0.5, 2.0, this.layer.ladderCell.y + 0.5);
    this.root.add(entryLight);

    if (this.layer.id === "cave_2") {
      // Existing 4 + 3 east-expansion warm kiln ember point lights (same type & color #E88C4F)
      const emberSpots: readonly { readonly x: number; readonly y: number }[] = [
        { x: 2, y: 5 },
        { x: 13, y: 5 },
        { x: 7.5, y: 7.5 },
        { x: 7.5, y: 11.5 },
        { x: 17, y: 3.5 },
        { x: 21.5, y: 4.5 },
        { x: 19.5, y: 8.5 },
      ];
      for (const spot of emberSpots) {
        const pad = buildEmberCrackPad();
        pad.position.set(spot.x + 0.25, 0, spot.y + 0.25);
        this.root.add(pad);

        const light = new PointLight("#E88C4F", 0.92, 6.0, 1.9);
        light.position.set(spot.x + 0.25, 0.55, spot.y + 0.25);
        this.root.add(light);
        this.accentLights.push(light);
      }
      return;
    }

    // Layer 1: existing 4 + 3 east-expansion cyan fungus lights (same type & color #9FD3C7)
    const fungusSpots: readonly Cell[] = [
      { x: 1, y: 4 },
      { x: 14, y: 4 },
      { x: 5, y: 12 },
      { x: 10, y: 12 },
      { x: 17, y: 3 },
      { x: 22, y: 5 },
      { x: 19, y: 9 },
    ];
    const capMat = createCaveClayMaterial({
      color: "#9FD3C7",
      emissive: "#9FD3C7",
      emissiveIntensity: 0.3,
      roughness: 0.65,
      metalness: 0,
    });
    for (const spot of fungusSpots) {
      const cap = new Mesh(new SphereGeometry(0.09, 10, 8), capMat);
      cap.scale.set(1.2, 0.6, 1.2);
      cap.position.set(spot.x + 0.25, 0.08, spot.y + 0.25);
      this.root.add(cap);

      const light = new PointLight("#9FD3C7", 0.48, 3.4, 1.9);
      light.position.set(spot.x + 0.25, 0.35, spot.y + 0.25);
      this.root.add(light);
      this.accentLights.push(light);
    }
  }

  private buildInnerLadder(cx: number, cz: number): void {
    const railMat = new MeshStandardMaterial({ color: "#8A5A3A", roughness: 0.78, metalness: 0 });
    const rungMat = new MeshStandardMaterial({ color: "#774A30", roughness: 0.8, metalness: 0 });
    for (const ox of [-0.15, 0.15]) {
      const rail = new Mesh(new CylinderGeometry(0.024, 0.024, 2.0, 10), railMat);
      rail.position.set(cx + ox, 1.0, cz - 0.12);
      this.root.add(rail);
    }
    for (let i = 0; i < 6; i += 1) {
      const rung = new Mesh(new CylinderGeometry(0.018, 0.018, 0.3, 8), rungMat);
      rung.rotation.z = Math.PI / 2;
      rung.position.set(cx, 0.2 + i * 0.3, cz - 0.12);
      this.root.add(rung);
    }
  }
}
