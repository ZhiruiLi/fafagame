import {
  CapsuleGeometry,
  Color,
  DodecahedronGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  type BufferGeometry,
} from "three";

function cellHash(x: number, y: number, salt: number): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function clayPart(
  geometry: BufferGeometry,
  colorHex: string,
  roughness = 0.85,
  emissive?: { readonly color: string; readonly intensity: number },
): Mesh {
  const material = new MeshStandardMaterial({
    color: new Color(colorHex),
    roughness,
    metalness: 0,
    flatShading: false,
  });
  if (emissive !== undefined) {
    material.emissive = new Color(emissive.color);
    material.emissiveIntensity = emissive.intensity;
  }
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildClayRock(x: number, y: number): Group {
  const root = new Group();
  const mainScale = 0.92 + cellHash(x, y, 1) * 0.16;
  const sideAngle = cellHash(x, y, 2) * Math.PI * 2;

  const main = clayPart(new DodecahedronGeometry(0.3, 1), "#A39A8C");
  main.scale.set(1.15 * mainScale, 0.78 * mainScale, 1.02 * mainScale);
  main.position.set(0, 0.22, 0);
  main.rotation.set(0.12, cellHash(x, y, 3) * 1.4, 0.08);
  root.add(main);

  const side = clayPart(new DodecahedronGeometry(0.18, 1), "#8E867A");
  side.scale.set(1.08, 0.74, 0.96);
  side.position.set(Math.cos(sideAngle) * 0.24, 0.13, Math.sin(sideAngle) * 0.2);
  side.rotation.y = sideAngle;
  root.add(side);

  if (cellHash(x, y, 4) > 0.35) {
    const pebbleAngle = sideAngle + 2.1;
    const pebble = clayPart(new DodecahedronGeometry(0.1, 1), "#9A9386");
    pebble.scale.set(1.2, 0.62, 0.95);
    pebble.position.set(Math.cos(pebbleAngle) * 0.18, 0.08, Math.sin(pebbleAngle) * 0.16);
    root.add(pebble);
  }

  root.rotation.y = cellHash(x, y, 5) * Math.PI * 2;
  return root;
}

function buildScallop(): Group {
  const root = new Group();
  const hinge = clayPart(new SphereGeometry(0.07, 12, 10), "#FBE3D4");
  hinge.scale.set(1.6, 0.42, 0.7);
  hinge.position.set(0, 0.05, 0.14);
  root.add(hinge);

  const fan = clayPart(new SphereGeometry(0.2, 18, 12), "#F2B8A6");
  fan.scale.set(1.2, 0.28, 1.02);
  fan.position.set(0, 0.08, 0);
  fan.rotation.x = 0.18;
  root.add(fan);

  const edge = clayPart(new SphereGeometry(0.2, 16, 10), "#FBE3D4");
  edge.scale.set(1.28, 0.16, 1.08);
  edge.position.set(0, 0.07, -0.01);
  root.add(edge);

  for (const angle of [-0.58, -0.29, 0, 0.29, 0.58]) {
    const rib = clayPart(new CapsuleGeometry(0.018, 0.2, 4, 8), "#E59A88");
    rib.rotation.x = Math.PI / 2 + 0.16;
    rib.rotation.z = -angle;
    rib.position.set(Math.sin(angle) * 0.1, 0.12, -Math.cos(angle) * 0.02);
    root.add(rib);
  }
  root.scale.setScalar(1.05);
  return root;
}

function buildSpiral(): Group {
  const root = new Group();
  const whorls: readonly { x: number; r: number; color: string }[] = [
    { x: -0.16, r: 0.055, color: "#E08A45" },
    { x: -0.08, r: 0.08, color: "#F4DCB4" },
    { x: 0.01, r: 0.105, color: "#E08A45" },
    { x: 0.11, r: 0.125, color: "#F4DCB4" },
    { x: 0.2, r: 0.1, color: "#E08A45" },
  ];
  for (const whorl of whorls) {
    const seg = clayPart(new SphereGeometry(whorl.r, 14, 12), whorl.color);
    seg.scale.set(0.9, 0.82, 1.05);
    seg.position.set(whorl.x, 0.11, 0);
    root.add(seg);
  }
  const lip = clayPart(new SphereGeometry(0.07, 12, 10), "#F4DCB4");
  lip.scale.set(0.5, 0.85, 0.9);
  lip.position.set(0.25, 0.12, 0.02);
  root.add(lip);
  const mouth = clayPart(new SphereGeometry(0.045, 10, 8), "#B5653E");
  mouth.scale.set(0.45, 0.7, 0.75);
  mouth.position.set(0.27, 0.12, 0.04);
  root.add(mouth);
  root.scale.setScalar(1.15);
  return root;
}

function buildPearl(openAngle: number): Group {
  const root = new Group();
  const bottom = clayPart(new SphereGeometry(0.2, 16, 12), "#B7A6B5");
  bottom.scale.set(1.15, 0.28, 1.02);
  bottom.position.set(0, 0.07, 0);
  root.add(bottom);
  const bottomEdge = clayPart(new SphereGeometry(0.2, 14, 10), "#E8CFC8");
  bottomEdge.scale.set(1.22, 0.12, 1.08);
  bottomEdge.position.set(0, 0.09, 0);
  root.add(bottomEdge);
  const lining = clayPart(new SphereGeometry(0.16, 14, 10), "#F3E6EA");
  lining.scale.set(1.05, 0.14, 0.95);
  lining.position.set(0, 0.1, 0.01);
  root.add(lining);

  const hinge = new Group();
  hinge.position.set(0, 0.1, -0.16);
  hinge.rotation.x = -openAngle;
  const top = clayPart(new SphereGeometry(0.2, 16, 12), "#B7A6B5");
  top.scale.set(1.15, 0.24, 1.02);
  top.position.set(0, 0.02, 0.16);
  hinge.add(top);
  const topEdge = clayPart(new SphereGeometry(0.2, 14, 10), "#E8CFC8");
  topEdge.scale.set(1.22, 0.1, 1.08);
  topEdge.position.set(0, 0.0, 0.16);
  hinge.add(topEdge);
  const topLining = clayPart(new SphereGeometry(0.15, 12, 10), "#F3E6EA");
  topLining.scale.set(1.05, 0.12, 0.92);
  topLining.position.set(0, -0.01, 0.16);
  hinge.add(topLining);
  root.add(hinge);

  const pearl = clayPart(new SphereGeometry(0.09, 20, 14), "#FFF9F0", 0.28, {
    color: "#FFF4E0",
    intensity: 0.15,
  });
  pearl.position.set(0, 0.16, 0.02);
  root.add(pearl);
  root.scale.setScalar(1.12);
  return root;
}

export function buildClayShell(itemId: string, x: number, y: number): Group {
  let root: Group;
  if (itemId === "shell_pearl") {
    const open = ((35 + cellHash(x, y, 8) * 10) * Math.PI) / 180;
    root = buildPearl(open);
  } else if (itemId === "shell_spiral") {
    root = buildSpiral();
    root.rotation.y = ((30 + cellHash(x, y, 9) * 10) * Math.PI) / 180;
  } else {
    root = buildScallop();
  }
  if (itemId !== "shell_spiral") {
    root.rotation.y = cellHash(x, y, 7) * Math.PI * 2;
  }
  return root;
}
