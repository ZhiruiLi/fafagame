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
  caveTileAt,
  type CaveLayerDef,
  type CaveMonsterStance,
  type Cell,
  type SimWorld,
} from "../sim/index.js";
import type { AreaSceneAdapter } from "./area-director.js";
import {
  buildCaveOreMesh,
  buildCaveRelicMesh,
  buildDeepSealGateMesh,
  buildToddlerMesh,
  buildToddlerTelegraphTile,
  buildTuantuanMesh,
} from "./cave-meshes.js";
import type { BoxCollider2D } from "./collision.js";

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
  readonly floorA: string;
  readonly floorB: string;
  readonly wallColor: string;
  readonly sealColor: string;
  readonly entryLightColor: string;
  readonly entryLightIntensity: number;
}

const CAVE_LAYER1_THEME: CaveTheme = {
  voidColor: "#1A1D23",
  skirtColor: "#322A2B",
  floorA: "#6F5648",
  floorB: "#7C6153",
  wallColor: "#8E6A5C",
  sealColor: "#5E463F",
  entryLightColor: "#DCE8F2",
  entryLightIntensity: 1.1,
};

const CAVE_LAYER2_THEME: CaveTheme = {
  voidColor: "#231A18",
  skirtColor: "#3E2B25",
  floorA: "#5E453B",
  floorB: "#6E5144",
  wallColor: "#7A5243",
  sealColor: "#51362D",
  entryLightColor: "#D9C4AF",
  entryLightIntensity: 0.75,
};

interface MonsterRenderEntry {
  readonly node: Group;
  readonly kind: string;
  readonly stance: CaveMonsterStance;
  readonly aimDx: number;
  readonly aimDy: number;
}

export class CaveAreaAdapter implements AreaSceneAdapter {
  public readonly id: string;
  public readonly root = new Group();
  public readonly spawnPoint: Vector3;
  public readonly exitPoint: Vector3;

  private readonly layer: CaveLayerDef;
  private readonly theme: CaveTheme;
  private readonly dynamicGroup = new Group();
  private readonly monsterNodes = new Map<string, MonsterRenderEntry>();
  private readonly monsterFlashUntil = new Map<string, number>();
  private readonly fragmentNodes = new Map<string, Group>();
  private readonly telegraphNodes: Group[] = [];
  private readonly accentLights: PointLight[] = [];

  private seenRevision = -1;

  constructor(layer: CaveLayerDef) {
    this.layer = layer;
    this.id = layer.id;
    this.theme = layer.id === "cave_2" ? CAVE_LAYER2_THEME : CAVE_LAYER1_THEME;
    this.root.name = `Cave_${layer.id}`;
    this.root.position.copy(CAVE_ORIGIN);
    this.root.visible = false;

    this.spawnPoint = this.cellToWorld(layer.spawnCell);
    this.exitPoint = this.cellToWorld(layer.ladderCell);

    this.buildStaticShell();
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

  public syncFromWorld(world: SimWorld): void {
    if (this.seenRevision === world.revision) {
      return;
    }
    this.seenRevision = world.revision;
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

    for (const ore of state.ores) {
      const mesh = buildCaveOreMesh(ore.kind);
      mesh.position.set(ore.x + 0.5, 0, ore.y + 0.5);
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
      const mesh = monster.kind === "toddler" ? buildToddlerMesh() : buildTuantuanMesh();
      mesh.position.set(monster.x + 0.5, 0, monster.y + 0.5);
      if (monster.kind === "toddler" && (monster.aimDx !== 0 || monster.aimDy !== 0)) {
        mesh.rotation.y = Math.atan2(monster.aimDx, monster.aimDy);
      }
      this.dynamicGroup.add(mesh);
      this.monsterNodes.set(monster.id, {
        node: mesh,
        kind: monster.kind,
        stance: monster.stance,
        aimDx: monster.aimDx,
        aimDy: monster.aimDy,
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
    if (!this.root.visible) {
      return;
    }

    const baseIntensity = this.layer.id === "cave_2" ? 0.65 : 0.35;
    this.accentLights.forEach((light, index) => {
      light.intensity =
        baseIntensity * (1 + 0.08 * Math.sin((nowSec * Math.PI * 2) / (5.5 + index * 0.6)));
    });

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
            rig.rotation.x = 0.31; // +18 deg forward lean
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
    // with zero directional side-lighting seams or Z-fighting across all aspect ratios.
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

    const floorMatA = new MeshStandardMaterial({
      color: this.theme.floorA,
      roughness: 0.94,
      metalness: 0,
    });
    const floorMatB = new MeshStandardMaterial({
      color: this.theme.floorB,
      roughness: 0.92,
      metalness: 0,
    });
    const wallMat = new MeshStandardMaterial({
      color: this.theme.wallColor,
      roughness: 0.91,
      metalness: 0,
    });
    const sealMat = new MeshStandardMaterial({
      color: this.theme.sealColor,
      roughness: 0.95,
      metalness: 0,
    });
    const tileGeo = new BoxGeometry(0.96, 0.08, 0.96);
    const wallGeo = new BoxGeometry(1.0, 1.35, 1.0);

    for (let y = 0; y < this.layer.height; y += 1) {
      for (let x = 0; x < this.layer.width; x += 1) {
        const kind = caveTileAt(this.layer, { x, y });
        const floor = new Mesh(tileGeo, (x + y) % 2 === 0 ? floorMatA : floorMatB);
        floor.position.set(x + 0.5, -0.04, y + 0.5);
        this.root.add(floor);

        if (kind === "Wall") {
          const wall = new Mesh(wallGeo, wallMat);
          wall.position.set(x + 0.5, 0.675, y + 0.5);
          this.root.add(wall);
        } else if (kind === "DeepSeal" && this.layer.id !== "cave_1") {
          // cave_1 renders its DeepSeal dynamically so unlocking turns it into LadderDown immediately
          const seal = new Mesh(wallGeo, sealMat);
          seal.position.set(x + 0.5, 0.65, y + 0.5);
          this.root.add(seal);
        } else if (kind === "Ladder") {
          this.buildInnerLadder(x + 0.5, y + 0.5);
        }
      }
    }

    // Light spilling down the entrance ladder
    const entryLight = new PointLight(
      this.theme.entryLightColor,
      this.theme.entryLightIntensity,
      4.5,
      1.8,
    );
    entryLight.position.set(this.layer.ladderCell.x + 0.5, 2.0, this.layer.ladderCell.y + 0.5);
    this.root.add(entryLight);

    if (this.layer.id === "cave_2") {
      // 4 subtle warm kiln ember point lights (per art brief §1.3)
      const emberSpots: readonly { readonly x: number; readonly y: number }[] = [
        { x: 2, y: 5 },
        { x: 13, y: 5 },
        { x: 7.5, y: 7.5 },
        { x: 7.5, y: 11.5 },
      ];
      const emberMat = new MeshStandardMaterial({
        color: "#B85D32",
        emissive: "#E88C4F",
        emissiveIntensity: 0.35,
        roughness: 0.78,
        metalness: 0,
      });
      for (const spot of emberSpots) {
        const vent = new Mesh(new SphereGeometry(0.11, 10, 8), emberMat);
        vent.scale.set(1.2, 0.35, 1.2);
        vent.position.set(spot.x + 0.25, 0.04, spot.y + 0.25);
        this.root.add(vent);

        const light = new PointLight("#E88C4F", 0.65, 5.2, 2.0);
        light.position.set(spot.x + 0.25, 0.55, spot.y + 0.25);
        this.root.add(light);
        this.accentLights.push(light);
      }
      return;
    }

    // Layer 1: subtle low-saturation cyan fungus lights in corners
    const fungusSpots: readonly Cell[] = [
      { x: 1, y: 4 },
      { x: 14, y: 4 },
      { x: 5, y: 12 },
      { x: 10, y: 12 },
    ];
    const capMat = new MeshStandardMaterial({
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

      const light = new PointLight("#9FD3C7", 0.35, 2.4, 2);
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
