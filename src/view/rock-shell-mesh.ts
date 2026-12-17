import {
  CapsuleGeometry,
  DodecahedronGeometry,
  Group,
  Mesh,
  SphereGeometry,
  type BufferGeometry,
} from "three";
import { createClayMaterial } from "./shaders.js";

function cellHash(x: number, y: number, salt: number): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function clayPart(geometry: BufferGeometry, colorHex: string, wrap = 0.55): Mesh {
  const mesh = new Mesh(geometry, createClayMaterial(colorHex, wrap));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildClayRock(x: number, y: number): Group {
  const root = new Group();
  const yaw = cellHash(x, y, 1) * Math.PI * 2;
  const scale = 0.92 + cellHash(x, y, 2) * 0.16;
  const variant = cellHash(x, y, 3);

  // Main warm-grey / blue-grey boulder matching the pond pebbles
  const main = clayPart(new DodecahedronGeometry(0.32, 1), "#8A9096", 0.52);
  main.scale.set(1.12, 0.78, 0.96);
  main.position.set(-0.04, 0.21, 0.02);
  main.rotation.set(0.18 * (variant - 0.5), variant * 2.1, 0.14 * (0.5 - variant));
  root.add(main);

  // Secondary shoulder stone nestled beside the main boulder
  const side = clayPart(new DodecahedronGeometry(0.22, 1), "#737A82", 0.5);
  side.scale.set(1.06, 0.72, 0.94);
  side.position.set(0.21, 0.14, -0.09);
  side.rotation.set(-0.15, variant * 3.4, 0.22);
  root.add(side);

  // Smaller foreground cobble for a grounded cluster silhouette
  const front = clayPart(new DodecahedronGeometry(0.15, 1), "#A2A6A2", 0.55);
  front.scale.set(1.18, 0.62, 0.9);
  front.position.set(-0.14, 0.09, 0.2);
  front.rotation.set(0.1, variant * 4.7, -0.18);
  root.add(front);

  root.rotation.y = yaw;
  root.scale.setScalar(scale);
  return root;
}

function buildScallop(): Group {
  const root = new Group();

  // Hinge ears at the base
  const hinge = clayPart(new SphereGeometry(0.1, 12, 10), "#E4ADA4", 0.6);
  hinge.scale.set(1.5, 0.45, 0.7);
  hinge.position.set(0, 0.06, 0.16);
  root.add(hinge);

  // Wide pale-pink fan body
  const fan = clayPart(new SphereGeometry(0.24, 18, 12), "#F8E5E0", 0.62);
  fan.scale.set(1.22, 0.28, 1.05);
  fan.position.set(0, 0.09, -0.01);
  fan.rotation.x = 0.16;
  root.add(fan);

  // Five distinct radial ridges fanning out from the hinge
  const angles = [-0.58, -0.29, 0, 0.29, 0.58];
  for (const angle of angles) {
    const rib = clayPart(new CapsuleGeometry(0.026, 0.24, 6, 8), "#E8BCB5", 0.62);
    rib.rotation.x = Math.PI / 2 + 0.16;
    rib.rotation.z = -angle;
    rib.position.set(Math.sin(angle) * 0.12, 0.135, 0.01 - Math.cos(angle) * 0.05);
    root.add(rib);
  }

  return root;
}

function buildSpiral(): Group {
  const root = new Group();

  // Reclining tapered spiral conch (lying horizontally on the sand)
  const whorls: readonly { x: number; y: number; r: number; color: string }[] = [
    { x: -0.19, y: 0.09, r: 0.065, color: "#C66C38" },
    { x: -0.11, y: 0.105, r: 0.095, color: "#F3DFC1" },
    { x: -0.01, y: 0.12, r: 0.125, color: "#DC844A" },
    { x: 0.11, y: 0.13, r: 0.15, color: "#F3DFC1" },
    { x: 0.2, y: 0.135, r: 0.125, color: "#D4783F" },
  ];
  for (const whorl of whorls) {
    const seg = clayPart(new SphereGeometry(whorl.r, 14, 12), whorl.color, 0.58);
    seg.scale.set(0.88, 0.85, 1.05);
    seg.position.set(whorl.x, whorl.y, 0);
    root.add(seg);
  }

  // Soft cream inner lip at the wide opening
  const lip = clayPart(new SphereGeometry(0.09, 12, 10), "#F8E7CE", 0.65);
  lip.scale.set(0.55, 0.85, 0.92);
  lip.position.set(0.27, 0.135, 0.03);
  root.add(lip);

  // Subtle tilt so it reclines naturally
  root.rotation.z = 0.08;
  return root;
}

function buildPearl(): Group {
  const root = new Group();

  // Lower valve resting on the sand
  const bottomOuter = clayPart(new SphereGeometry(0.23, 18, 12), "#8B99AB", 0.55);
  bottomOuter.scale.set(1.18, 0.26, 1.04);
  bottomOuter.position.set(0, 0.07, 0);
  root.add(bottomOuter);

  const bottomInner = clayPart(new SphereGeometry(0.19, 14, 10), "#F2D7E3", 0.65);
  bottomInner.scale.set(1.1, 0.16, 0.96);
  bottomInner.position.set(0, 0.1, 0.01);
  root.add(bottomInner);

  // Upper valve hinged open to reveal the pearl
  const upperPivot = new Group();
  upperPivot.position.set(0, 0.11, -0.18);
  upperPivot.rotation.x = -0.68;

  const topOuter = clayPart(new SphereGeometry(0.23, 18, 12), "#9BA9BB", 0.58);
  topOuter.scale.set(1.18, 0.24, 1.04);
  topOuter.position.set(0, 0.03, 0.18);
  upperPivot.add(topOuter);

  const topInner = clayPart(new SphereGeometry(0.18, 14, 10), "#F6E0EA", 0.68);
  topInner.scale.set(1.08, 0.14, 0.94);
  topInner.position.set(0, 0.0, 0.18);
  upperPivot.add(topInner);
  root.add(upperPivot);

  // Luminous pearl nestled inside
  const pearl = clayPart(new SphereGeometry(0.115, 20, 14), "#FFFDF7", 0.92);
  pearl.position.set(0, 0.19, 0.03);
  root.add(pearl);

  return root;
}

export function buildClayShell(itemId: string, x: number, y: number): Group {
  const root =
    itemId === "shell_pearl"
      ? buildPearl()
      : itemId === "shell_spiral"
        ? buildSpiral()
        : buildScallop();
  root.rotation.y = cellHash(x, y, 7) * Math.PI * 2;
  return root;
}
