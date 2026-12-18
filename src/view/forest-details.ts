import {
  BufferAttribute,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  type Object3D,
} from "three";
import { SimWorld, sameCell, type Cell } from "../sim/index.js";
import { addClayBall, addClayBox, addClayCapsule, addClayCylinder } from "./clay-kit.js";
import type { PropFactory } from "./props.js";
import { createClayMaterial } from "./shaders.js";

const COVER_MIN_X = 0;
const COVER_MAX_X = SimWorld.width;
const COVER_MIN_Z = -2.15;
const COVER_MAX_Z = 23.85;

const MIST_VERTEX_SHADER = /* glsl */ `
attribute vec3 aTint;
attribute vec4 aMistParams;

varying vec2 vUv;
varying vec3 vTint;
varying vec4 vParams;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vTint = aTint;
  vParams = aMistParams;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const MIST_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;

varying vec2 vUv;
varying vec3 vTint;
varying vec4 vParams;
varying vec3 vWorldPos;

void main() {
  vec2 centered = (vUv - 0.5) * 2.0;
  float radial = 1.0 - smoothstep(0.18, 1.0, length(centered));
  float t = uTime * vParams.z + vParams.w;
  float w1 = 0.5 + 0.5 * sin(vWorldPos.x * 0.42 + t + sin(vWorldPos.z * 0.36 - t * 0.6));
  float w2 = 0.5 + 0.5 * cos(vWorldPos.z * 0.51 - t * 0.8 + sin(vWorldPos.x * 0.28 + t * 0.4));
  float wisp = mix(0.68, 1.0, 0.5 * (w1 + w2));

  float outerWest = smoothstep(3.2, -2.5, vWorldPos.x);
  float outerEast = smoothstep(24.8, 30.5, vWorldPos.x);
  float outerNorth = smoothstep(2.0, -2.8, vWorldPos.z);
  float outerFactor = max(outerNorth, max(outerWest, outerEast));
  float opacity = vParams.x + vParams.y * outerFactor;

  float alpha = clamp(radial * wisp * opacity, 0.0, 0.72);
  if (alpha < 0.01) {
    discard;
  }
  gl_FragColor = vec4(vTint, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const FOREST_HOOK_CELLS: readonly Cell[] = [
  { x: 1, y: 13 },
  { x: 2, y: 19 },
  { x: 9, y: 22 },
];

export interface PeekGapSpec {
  readonly cell: Cell;
  readonly offsetX: number;
  readonly offsetZ: number;
  readonly scale: number;
}

export const PEEK_GAP_CELLS: readonly PeekGapSpec[] = [
  { cell: { x: 2, y: 13 }, offsetX: 0.24, offsetZ: -0.28, scale: 0.68 },
  { cell: { x: 2, y: 18 }, offsetX: -0.42, offsetZ: 0.22, scale: 0.62 },
  { cell: { x: 3, y: 18 }, offsetX: 0.36, offsetZ: 0.18, scale: 0.66 },
  { cell: { x: 3, y: 19 }, offsetX: 0.26, offsetZ: -0.14, scale: 0.72 },
  { cell: { x: 9, y: 21 }, offsetX: 0.28, offsetZ: 0.16, scale: 0.7 },
];

export function isForestHookCell(cell: Cell): boolean {
  return FOREST_HOOK_CELLS.some((entry) => sameCell(entry, cell));
}

export function peekGapForCell(cell: Cell): PeekGapSpec | null {
  return PEEK_GAP_CELLS.find((entry) => sameCell(entry.cell, cell)) ?? null;
}

export function clampOutdoorCameraFocus(
  focusX: number,
  focusZ: number,
  halfW: number,
  halfH: number,
  pitchRad: number,
  focusY: number,
): { readonly x: number; readonly z: number } {
  const minX = COVER_MIN_X + halfW;
  const maxX = COVER_MAX_X - halfW;
  const clampedX =
    minX <= maxX ? Math.min(maxX, Math.max(minX, focusX)) : (COVER_MIN_X + COVER_MAX_X) * 0.5;

  const pitch = Math.max(0.15, Math.abs(pitchRad));
  const groundHalfZ = halfH / Math.sin(pitch);
  const groundOffsetZ = -focusY / Math.tan(pitch);
  const minZ = COVER_MIN_Z + groundHalfZ - groundOffsetZ;
  const maxZ = COVER_MAX_Z - groundHalfZ - groundOffsetZ;
  const clampedZ =
    minZ <= maxZ ? Math.min(maxZ, Math.max(minZ, focusZ)) : (COVER_MIN_Z + COVER_MAX_Z) * 0.5;

  return { x: clampedX, z: clampedZ };
}

interface MistPatchSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly tint: string;
  readonly baseOpacity: number;
  readonly edgeBoost: number;
  readonly driftSpeed: number;
  readonly phase: number;
}

const MIST_PATCHES: readonly MistPatchSpec[] = [
  // West forest: low & high layers
  {
    x: 0.4,
    y: 0.62,
    z: 6.0,
    width: 7.4,
    depth: 9.5,
    tint: "#DCEAE4",
    baseOpacity: 0.24,
    edgeBoost: 0.04,
    driftSpeed: 0.16,
    phase: 0.3,
  },
  {
    x: 0.2,
    y: 0.78,
    z: 13.0,
    width: 7.2,
    depth: 8.8,
    tint: "#DCEAE4",
    baseOpacity: 0.28,
    edgeBoost: 0.04,
    driftSpeed: 0.14,
    phase: 1.7,
  },
  {
    x: -0.6,
    y: 1.76,
    z: 5.5,
    width: 7.6,
    depth: 10.5,
    tint: "#CFE2DF",
    baseOpacity: 0.24,
    edgeBoost: 0.36,
    driftSpeed: 0.11,
    phase: 2.4,
  },
  {
    x: -0.4,
    y: 1.98,
    z: 13.2,
    width: 7.4,
    depth: 9.6,
    tint: "#CFE2DF",
    baseOpacity: 0.26,
    edgeBoost: 0.38,
    driftSpeed: 0.12,
    phase: 4.1,
  },
  // North forest: low & high layers
  {
    x: 7.5,
    y: 0.58,
    z: -0.4,
    width: 14.5,
    depth: 5.8,
    tint: "#DCEAE4",
    baseOpacity: 0.25,
    edgeBoost: 0.05,
    driftSpeed: 0.15,
    phase: 0.9,
  },
  {
    x: 20.5,
    y: 0.82,
    z: -0.5,
    width: 14.5,
    depth: 5.8,
    tint: "#DCEAE4",
    baseOpacity: 0.29,
    edgeBoost: 0.04,
    driftSpeed: 0.13,
    phase: 3.1,
  },
  {
    x: 7.2,
    y: 1.72,
    z: -1.1,
    width: 15.5,
    depth: 6.2,
    tint: "#CFE2DF",
    baseOpacity: 0.26,
    edgeBoost: 0.38,
    driftSpeed: 0.1,
    phase: 1.5,
  },
  {
    x: 20.8,
    y: 2.04,
    z: -1.2,
    width: 15.5,
    depth: 6.2,
    tint: "#CFE2DF",
    baseOpacity: 0.28,
    edgeBoost: 0.4,
    driftSpeed: 0.09,
    phase: 5.0,
  },
  // East forest: low & high layers
  {
    x: 27.4,
    y: 0.64,
    z: 6.0,
    width: 8.0,
    depth: 9.5,
    tint: "#DCEAE4",
    baseOpacity: 0.23,
    edgeBoost: 0.05,
    driftSpeed: 0.15,
    phase: 2.1,
  },
  {
    x: 27.6,
    y: 0.8,
    z: 13.0,
    width: 8.0,
    depth: 8.8,
    tint: "#DCEAE4",
    baseOpacity: 0.28,
    edgeBoost: 0.04,
    driftSpeed: 0.14,
    phase: 4.6,
  },
  {
    x: 28.4,
    y: 1.78,
    z: 5.6,
    width: 8.2,
    depth: 10.5,
    tint: "#CFE2DF",
    baseOpacity: 0.24,
    edgeBoost: 0.36,
    driftSpeed: 0.11,
    phase: 0.6,
  },
  {
    x: 28.5,
    y: 2.02,
    z: 13.2,
    width: 8.2,
    depth: 9.6,
    tint: "#CFE2DF",
    baseOpacity: 0.26,
    edgeBoost: 0.39,
    driftSpeed: 0.1,
    phase: 3.7,
  },
];

export class ForestDetails {
  public readonly group = new Group();
  private readonly mistMat: ShaderMaterial;
  private readonly lanternWickMat: MeshBasicMaterial;
  private readonly lanternGlowMat: MeshBasicMaterial;
  private readonly lanternWickMesh: Mesh;

  constructor(props: PropFactory, rng: () => number) {
    this.group.name = "ForestDetails";
    this.mistMat = createForestMistMaterial();

    this.buildOuterCanopy(props, rng);
    this.buildOuterBeachStrips();
    this.buildForestMist();
    this.buildMossyStoneArch();
    const lantern = this.buildForestLantern();
    this.lanternWickMat = lantern.wickMat;
    this.lanternGlowMat = lantern.glowMat;
    this.lanternWickMesh = lantern.wickMesh;
    this.buildNorthernSteps();
  }

  public update(nowSec: number): void {
    const timeUniform = this.mistMat.uniforms["uTime"];
    if (timeUniform !== undefined && typeof timeUniform.value === "number") {
      timeUniform.value = nowSec;
    }

    const pulse = 0.5 + 0.5 * Math.sin(nowSec * 1.4);
    const scale = 0.94 + pulse * 0.18;
    this.lanternWickMesh.scale.set(scale, scale, scale);
    this.lanternWickMat.color.set("#FFE09A").multiplyScalar(0.92 + pulse * 0.24);
    this.lanternGlowMat.opacity = 0.26 + pulse * 0.18;
  }

  private buildOuterBeachStrips(): void {
    // Seamless beach extension for ultrawide viewports on X in [-10, 0] and [28, 38], Z in [18.2, 23.0].
    // Matches tex-island-ground.png edge sand (#E3C18C) and fades softly into dark forest grass toward north.
    const texHeight = 32;
    const data = new Uint8Array(texHeight * 4);
    const grass = new Color("#446B50");
    const mid = new Color("#7F9C63");
    const sand = new Color("#E3C18C");
    const tmp = new Color();
    for (let row = 0; row < texHeight; row += 1) {
      // PlaneGeometry UV v=0 is south (+Z=23.0) and v=1 is north (+Z=18.2) after rotateX(-PI/2).
      const tSouth = 1 - row / (texHeight - 1);
      let alpha = 1;
      if (tSouth < 0.28) {
        const k = tSouth / 0.28;
        tmp.copy(grass).lerp(mid, k);
        alpha = k * k;
      } else if (tSouth < 0.42) {
        const k = (tSouth - 0.28) / 0.14;
        tmp.copy(mid).lerp(sand, k);
      } else {
        tmp.copy(sand);
      }
      data[row * 4] = Math.round(tmp.r * 255);
      data[row * 4 + 1] = Math.round(tmp.g * 255);
      data[row * 4 + 2] = Math.round(tmp.b * 255);
      data[row * 4 + 3] = Math.round(alpha * 255);
    }
    const stripTex = new DataTexture(data, 1, texHeight, RGBAFormat);
    stripTex.colorSpace = SRGBColorSpace;
    stripTex.magFilter = LinearFilter;
    stripTex.minFilter = LinearFilter;
    stripTex.needsUpdate = true;

    const stripMat = new MeshStandardMaterial({
      map: stripTex,
      roughness: 1.0,
      metalness: 0.0,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });

    const stripDepth = 4.8;
    const stripCenterZ = 18.2 + stripDepth * 0.5;
    for (const centerX of [-5, SimWorld.width + 5]) {
      const geo = new PlaneGeometry(10, stripDepth);
      geo.rotateX(-Math.PI / 2);
      const mesh = new Mesh(geo, stripMat);
      mesh.position.set(centerX, 0.02, stripCenterZ);
      mesh.receiveShadow = true;
      mesh.renderOrder = 0;
      this.group.add(mesh);
    }
  }

  private buildOuterCanopy(props: PropFactory, rng: () => number): void {
    const canopy = new Group();
    canopy.name = "OuterCanopy";
    const darkPalette: readonly [Color, Color] = [new Color("#3E634B"), new Color("#4A7053")];
    const materialCaches: readonly [
      Map<string, MeshStandardMaterial | ShaderMaterial>,
      Map<string, MeshStandardMaterial | ShaderMaterial>,
    ] = [new Map(), new Map()];

    const placeOuterTree = (gx: number, gz: number): void => {
      const jitterX = (rng() - 0.5) * 0.42;
      const jitterZ = (rng() - 0.5) * 0.42;
      const wx = gx + jitterX;
      const wz = Math.min(18.3, gz + jitterZ);
      const tree = props.tree(rng());
      const variant = rng() < 0.5 ? 0 : 1;
      darkenTreeMaterials(tree, darkPalette[variant], materialCaches[variant]);
      tree.position.set(wx, 0, wz);
      tree.rotation.set(0, rng() * Math.PI * 2, 0);
      const scale = 0.96 + rng() * 0.2;
      tree.scale.set(scale, scale, scale);
      canopy.add(tree);
    };

    // West band: X in [-4, 0], Z in [0.5, 18.5]
    for (let x = -4; x <= -1; x += 1) {
      for (let z = 0; z <= 18; z += 1) {
        if (z + 0.5 > 18.5) continue;
        placeOuterTree(x + 0.5, z + 0.5);
      }
    }

    // East band: X in [28, 32], Z in [0.5, 18.5]
    for (let x = 28; x <= 31; x += 1) {
      for (let z = 0; z <= 18; z += 1) {
        if (z + 0.5 > 18.5) continue;
        placeOuterTree(x + 0.5, z + 0.5);
      }
    }

    // North band + NW & NE corners: X in [-4, 32], Z in [-4, 0]
    for (let x = -4; x <= 31; x += 1) {
      for (let z = -4; z <= -1; z += 1) {
        placeOuterTree(x + 0.5, z + 0.5);
      }
    }

    this.group.add(canopy);
  }

  private buildForestMist(): void {
    const mistGroup = new Group();
    mistGroup.name = "ForestMist";

    for (const spec of MIST_PATCHES) {
      const geo = new PlaneGeometry(spec.width, spec.depth, 1, 1);
      geo.rotateX(-Math.PI / 2);
      const count = geo.attributes["position"]?.count ?? 0;
      const tintColor = new Color(spec.tint);
      const tints = new Float32Array(count * 3);
      const params = new Float32Array(count * 4);
      for (let i = 0; i < count; i += 1) {
        tints[i * 3] = tintColor.r;
        tints[i * 3 + 1] = tintColor.g;
        tints[i * 3 + 2] = tintColor.b;
        params[i * 4] = spec.baseOpacity;
        params[i * 4 + 1] = spec.edgeBoost;
        params[i * 4 + 2] = spec.driftSpeed;
        params[i * 4 + 3] = spec.phase;
      }
      geo.setAttribute("aTint", new BufferAttribute(tints, 3));
      geo.setAttribute("aMistParams", new BufferAttribute(params, 4));

      const mesh = new Mesh(geo, this.mistMat);
      mesh.position.set(spec.x, spec.y, spec.z);
      mesh.renderOrder = 2;
      mistGroup.add(mesh);
    }

    this.group.add(mistGroup);
  }

  private buildMossyStoneArch(): void {
    // West mid tile (1, 13) -> world (1.5, 0, 9.5)
    const arch = new Group();
    arch.name = "HookMossyStoneArch";
    arch.position.set(1.5, 0, 9.5);
    arch.rotation.set(0, 0.24, 0);

    // Two weathered stone pillars (~1.4m wide span, ~1.35m total arch height)
    const leftPillar = addClayCapsule(arch, 0.16, 0.92, "#7E8680", { x: -0.54, y: 0.44, z: 0 });
    leftPillar.rotation.z = 0.04;
    const rightPillar = addClayCapsule(arch, 0.16, 0.9, "#5D6560", { x: 0.54, y: 0.43, z: 0.03 });
    rightPillar.rotation.z = -0.05;

    addClayBox(arch, { x: 0.42, y: 0.16, z: 0.36 }, "#5D6560", { x: -0.55, y: 0.08, z: 0 });
    addClayBox(arch, { x: 0.42, y: 0.16, z: 0.36 }, "#5D6560", { x: 0.55, y: 0.08, z: 0.03 });

    const archRing = new Mesh(
      new TorusGeometry(0.56, 0.15, 12, 22, Math.PI),
      createClayMaterial("#7E8680", 0.4),
    );
    archRing.position.set(0, 0.78, 0.01);
    arch.add(archRing);

    const keystone = addClayBox(arch, { x: 0.26, y: 0.22, z: 0.34 }, "#5D6560", {
      x: 0.02,
      y: 1.32,
      z: 0.02,
    });
    keystone.rotation.z = -0.06;

    // Moss pads clinging to arch
    addClayBall(arch, 0.14, "#557D53", { x: -0.44, y: 0.96, z: 0.1 }, { x: 1.2, y: 0.65, z: 0.9 });
    addClayBall(arch, 0.12, "#749B63", { x: -0.22, y: 1.26, z: 0.08 }, { x: 1.3, y: 0.6, z: 0.9 });
    addClayBall(arch, 0.13, "#557D53", { x: 0.36, y: 1.12, z: 0.1 }, { x: 1.15, y: 0.6, z: 0.85 });
    addClayBall(arch, 0.11, "#749B63", { x: 0.52, y: 0.24, z: 0.14 }, { x: 1.2, y: 0.6, z: 0.9 });

    // Half-buried tilted carved stele with dark spiral recess
    const stele = new Group();
    stele.position.set(0.06, 0.26, 0.32);
    stele.rotation.set(0.14, -0.22, 0.18);
    addClayBox(stele, { x: 0.36, y: 0.58, z: 0.13 }, "#5D6560", { x: 0, y: 0, z: 0 });
    addClayBall(stele, 0.18, "#7E8680", { x: 0, y: 0.26, z: 0 }, { x: 1.0, y: 0.55, z: 0.38 });

    const spiralOuter = new Mesh(
      new TorusGeometry(0.095, 0.016, 8, 18, Math.PI * 1.65),
      createClayMaterial("#434D4A", 0.3),
    );
    spiralOuter.position.set(0, 0.05, 0.068);
    stele.add(spiralOuter);

    const spiralInner = new Mesh(
      new TorusGeometry(0.048, 0.014, 8, 14, Math.PI * 1.5),
      createClayMaterial("#434D4A", 0.3),
    );
    spiralInner.position.set(0.01, 0.05, 0.07);
    spiralInner.rotation.z = 1.4;
    stele.add(spiralInner);

    addClayBall(
      stele,
      0.08,
      "#557D53",
      { x: -0.14, y: -0.18, z: 0.06 },
      { x: 1.2, y: 0.6, z: 0.8 },
    );
    arch.add(stele);

    this.group.add(arch);
  }

  private buildForestLantern(): {
    readonly wickMat: MeshBasicMaterial;
    readonly glowMat: MeshBasicMaterial;
    readonly wickMesh: Mesh;
  } {
    // NW forest tile (2, 19) -> world (2.5, 0, 3.5)
    const root = new Group();
    root.name = "HookForestLantern";
    root.position.set(2.5, 0, 3.5);
    root.rotation.set(0, 0.35, 0);

    const post = addClayCylinder(root, 0.085, 1.46, "#6B513D", { x: 0, y: 0.71, z: 0 });
    post.rotation.z = 0.09;
    post.rotation.x = -0.04;

    const arm = addClayCylinder(root, 0.042, 0.48, "#6B513D", { x: 0.16, y: 1.32, z: 0.04 });
    arm.rotation.z = Math.PI / 2 - 0.12;

    // Rounded open-cage tin lantern hanging at arm end so the warm wick shines through
    const lantern = new Group();
    lantern.position.set(0.35, 1.1, 0.04);
    addClayCylinder(lantern, 0.018, 0.16, "#5A5450", { x: 0, y: 0.18, z: 0 });
    addClayBall(lantern, 0.13, "#5A5450", { x: 0, y: 0.1, z: 0 }, { x: 1.0, y: 0.42, z: 1.0 });
    addClayBall(lantern, 0.11, "#5A5450", { x: 0, y: -0.11, z: 0 }, { x: 1.0, y: 0.38, z: 1.0 });
    for (let i = 0; i < 4; i += 1) {
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      addClayCylinder(lantern, 0.013, 0.19, "#5A5450", {
        x: Math.cos(angle) * 0.096,
        y: -0.005,
        z: Math.sin(angle) * 0.096,
      });
    }

    const wickMat = new MeshBasicMaterial({ color: "#FFE09A" });
    const wickMesh = new Mesh(new SphereGeometry(0.086, 14, 10), wickMat);
    wickMesh.position.set(0, -0.005, 0);
    lantern.add(wickMesh);

    const glowMat = new MeshBasicMaterial({
      color: "#FFD27D",
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const glowHalo = new Mesh(new SphereGeometry(0.26, 14, 10), glowMat);
    glowHalo.position.set(0, -0.005, 0);
    lantern.add(glowHalo);

    root.add(lantern);

    // 5 small glowing mushrooms at the base of the post
    const mushrooms: readonly { readonly x: number; readonly z: number; readonly s: number }[] = [
      { x: -0.18, z: 0.14, s: 1.0 },
      { x: -0.06, z: 0.24, s: 0.78 },
      { x: 0.16, z: 0.18, s: 0.92 },
      { x: 0.22, z: -0.08, s: 0.74 },
      { x: -0.2, z: -0.1, s: 0.84 },
    ];
    for (const shroom of mushrooms) {
      const capH = 0.13 * shroom.s;
      addClayCylinder(root, 0.022 * shroom.s, capH, "#EFE6D5", {
        x: shroom.x,
        y: capH * 0.5,
        z: shroom.z,
      });
      addClayBall(
        root,
        0.068 * shroom.s,
        "#AEE6D2",
        { x: shroom.x, y: capH, z: shroom.z },
        { x: 1.15, y: 0.62, z: 1.15 },
      );
    }

    this.group.add(root);
    return { wickMat, glowMat, wickMesh };
  }

  private buildNorthernSteps(): void {
    // North mid-west tile (9, 22) -> world (9.5, 0, 0.5)
    const steps = new Group();
    steps.name = "HookNorthernSteps";
    steps.position.set(9.5, 0, 0.5);

    const tiers: readonly {
      readonly y: number;
      readonly z: number;
      readonly w: number;
      readonly h: number;
      readonly d: number;
      readonly yaw: number;
      readonly color: string;
    }[] = [
      { y: 0.08, z: 0.44, w: 1.28, h: 0.16, d: 0.42, yaw: 0.05, color: "#A5A698" },
      { y: 0.24, z: 0.02, w: 1.2, h: 0.18, d: 0.42, yaw: -0.04, color: "#8A8D84" },
      { y: 0.42, z: -0.42, w: 1.12, h: 0.2, d: 0.44, yaw: 0.06, color: "#595D58" },
    ];

    for (const tier of tiers) {
      const slab = addClayBox(steps, { x: tier.w, y: tier.h, z: tier.d }, tier.color, {
        x: 0,
        y: tier.y,
        z: tier.z,
      });
      slab.rotation.y = tier.yaw;
      // Rounded stone shoulders
      addClayBall(
        steps,
        tier.h * 0.58,
        tier.color,
        { x: -tier.w * 0.46, y: tier.y, z: tier.z },
        { x: 1.1, y: 0.85, z: 1.4 },
      );
      addClayBall(
        steps,
        tier.h * 0.58,
        tier.color,
        { x: tier.w * 0.46, y: tier.y, z: tier.z },
        { x: 1.1, y: 0.85, z: 1.4 },
      );
    }

    // Dark green vines creeping over step edges
    const vineCoords: readonly { readonly x: number; readonly y: number; readonly z: number }[] = [
      { x: -0.48, y: 0.18, z: 0.5 },
      { x: -0.36, y: 0.26, z: 0.26 },
      { x: -0.26, y: 0.36, z: 0.02 },
      { x: 0.46, y: 0.35, z: -0.1 },
      { x: 0.38, y: 0.52, z: -0.36 },
    ];
    for (const v of vineCoords) {
      addClayBall(steps, 0.075, "#4B7349", v, { x: 1.4, y: 0.55, z: 1.1 });
    }

    // Scattered dry leaves on the steps
    const leafCoords: readonly { readonly x: number; readonly y: number; readonly z: number }[] = [
      { x: 0.22, y: 0.17, z: 0.46 },
      { x: -0.14, y: 0.34, z: 0.06 },
      { x: 0.3, y: 0.34, z: -0.04 },
      { x: -0.08, y: 0.53, z: -0.4 },
    ];
    for (const leaf of leafCoords) {
      addClayBall(steps, 0.055, "#C48A5A", leaf, { x: 1.25, y: 0.28, z: 0.9 });
    }

    this.group.add(steps);
  }
}

function createForestMistMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: MIST_VERTEX_SHADER,
    fragmentShader: MIST_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
  });
}

function darkenTreeMaterials(
  root: Object3D,
  forestTint: Color,
  cache: Map<string, MeshStandardMaterial | ShaderMaterial>,
): void {
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) {
      return;
    }
    const source = Array.isArray(obj.material) ? obj.material : [obj.material];
    const next: (MeshStandardMaterial | ShaderMaterial)[] = [];
    for (const mat of source) {
      if (mat instanceof MeshStandardMaterial) {
        const cached = cache.get(mat.uuid);
        if (cached !== undefined) {
          next.push(cached);
          continue;
        }
        const cloned = mat.clone();
        cloned.color.lerp(forestTint, 0.38);
        cloned.color.multiplyScalar(0.87);
        cache.set(mat.uuid, cloned);
        next.push(cloned);
      } else if (mat instanceof ShaderMaterial) {
        const cached = cache.get(mat.uuid);
        if (cached !== undefined) {
          next.push(cached);
          continue;
        }
        const cloned = mat.clone();
        const albedo = cloned.uniforms["uAlbedo"];
        if (albedo !== undefined && albedo.value instanceof Color) {
          albedo.value = albedo.value.clone().lerp(forestTint, 0.38).multiplyScalar(0.87);
        }
        cache.set(mat.uuid, cloned);
        next.push(cloned);
      }
    }
    if (next.length === 1 && next[0] !== undefined) {
      obj.material = next[0];
    } else if (next.length > 1) {
      obj.material = next;
    }
  });
}
