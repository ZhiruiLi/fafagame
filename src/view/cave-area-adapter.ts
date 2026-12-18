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
import { caveTileAt, type CaveLayerDef, type Cell, type SimWorld } from "../sim/index.js";
import type { AreaSceneAdapter } from "./area-director.js";
import { buildCaveOreMesh, buildCaveRelicMesh, buildTuantuanMesh } from "./cave-meshes.js";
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

  // Smoothly cover the outer 0.55m of perimeter wall tops so no hard #8E6A5C -> #322A2B vertical seam appears.
  float alpha = smoothstep(0.0, 0.55, dist);
  // Softly fade the dark rock skirt outward into the #1A1D23 deep void background.
  float fade = smoothstep(0.35, 4.8, dist);
  vec3 color = mix(uSkirtColor, uVoidColor, fade);
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}
`;

export function createCaveOuterSkirtMaterial(width: number, height: number): ShaderMaterial {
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
      uSkirtColor: { value: new Color("#322A2B") },
      uVoidColor: { value: new Color("#1A1D23") },
    },
  });
}

export class CaveAreaAdapter implements AreaSceneAdapter {
  public readonly id: string;
  public readonly root = new Group();
  public readonly spawnPoint: Vector3;
  public readonly exitPoint: Vector3;

  private readonly layer: CaveLayerDef;
  private readonly dynamicGroup = new Group();
  private readonly monsterNodes = new Map<string, Group>();
  private readonly monsterFlashUntil = new Map<string, number>();
  private readonly fragmentNodes = new Map<string, Group>();
  private readonly fungusLights: PointLight[] = [];

  private seenRevision = -1;

  constructor(layer: CaveLayerDef) {
    this.layer = layer;
    this.id = layer.id;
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
    this.monsterFlashUntil.set(monsterId, nowSec + 0.24);
  }

  public syncFromWorld(world: SimWorld): void {
    if (this.seenRevision === world.revision) {
      return;
    }
    this.seenRevision = world.revision;
    this.dynamicGroup.clear();
    this.monsterNodes.clear();
    this.fragmentNodes.clear();

    const state = world.caveState;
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
      const mesh = buildTuantuanMesh();
      mesh.position.set(monster.x + 0.5, 0, monster.y + 0.5);
      this.dynamicGroup.add(mesh);
      this.monsterNodes.set(monster.id, mesh);
    }
  }

  public update(nowSec: number, playerCell: Cell): void {
    if (!this.root.visible) {
      return;
    }

    // Subtle fungus glow pulse
    this.fungusLights.forEach((light, index) => {
      light.intensity = 0.35 * (1 + 0.08 * Math.sin((nowSec * Math.PI * 2) / (5.5 + index * 0.6)));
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

    // Tuantuan idle breath + hit flash/squash
    for (const [id, node] of this.monsterNodes) {
      const phase = nowSec * ((Math.PI * 2) / 2.4) + id.length;
      const flashEnd = this.monsterFlashUntil.get(id) ?? 0;
      const body = node.getObjectByName("TuantuanBody");
      if (flashEnd > nowSec) {
        const remain = (flashEnd - nowSec) / 0.24;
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
    // Deep rock base plate matching scene.background (#1A1D23) with toneMapped disabled.
    const voidPlate = new Mesh(
      new PlaneGeometry(this.layer.width + skirt * 2, this.layer.height + skirt * 2),
      new MeshBasicMaterial({ color: "#1A1D23", toneMapped: false }),
    );
    voidPlate.name = "CaveVoidPlate";
    voidPlate.rotation.x = -Math.PI / 2;
    voidPlate.position.set(this.layer.width / 2, -0.06, this.layer.height / 2);
    this.root.add(voidPlate);

    // Single seamless outer rock shroud softly blending perimeter wall tops -> #322A2B -> #1A1D23
    // with zero directional side-lighting seams or Z-fighting between N/S/E/W skirts.
    const outerRockShroud = new Mesh(
      new PlaneGeometry(this.layer.width + skirt * 2, this.layer.height + skirt * 2),
      createCaveOuterSkirtMaterial(this.layer.width, this.layer.height),
    );
    outerRockShroud.name = "CaveOuterRockShroud";
    outerRockShroud.rotation.x = -Math.PI / 2;
    outerRockShroud.position.set(this.layer.width / 2, 1.354, this.layer.height / 2);
    outerRockShroud.renderOrder = 2;
    this.root.add(outerRockShroud);

    const floorMatA = new MeshStandardMaterial({ color: "#6F5648", roughness: 0.92, metalness: 0 });
    const floorMatB = new MeshStandardMaterial({ color: "#7C6153", roughness: 0.9, metalness: 0 });
    const wallMat = new MeshStandardMaterial({ color: "#8E6A5C", roughness: 0.88, metalness: 0 });
    const sealMat = new MeshStandardMaterial({ color: "#5E463F", roughness: 0.95, metalness: 0 });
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
        } else if (kind === "DeepSeal") {
          const seal = new Mesh(wallGeo, sealMat);
          seal.position.set(x + 0.5, 0.65, y + 0.5);
          this.root.add(seal);
        } else if (kind === "Ladder") {
          this.buildInnerLadder(x + 0.5, y + 0.5);
        }
      }
    }

    // Cold daylight spilling down the entrance ladder
    const entryLight = new PointLight("#DCE8F2", 1.1, 4.5, 2);
    entryLight.position.set(this.layer.ladderCell.x + 0.5, 2.2, this.layer.ladderCell.y + 0.5);
    this.root.add(entryLight);

    // Subtle low-saturation cyan fungus lights in corners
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
      this.fungusLights.push(light);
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
