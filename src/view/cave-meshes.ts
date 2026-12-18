import {
  BoxGeometry,
  CapsuleGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from "three";
import type { CaveOreKind } from "../sim/index.js";

function stdMat(
  color: string,
  roughness = 0.85,
  metalness = 0,
  emissive?: string,
  emissiveIntensity = 0,
): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color,
    roughness,
    metalness,
    ...(emissive !== undefined ? { emissive, emissiveIntensity } : {}),
  });
}

export function buildCaveEntranceMesh(): Group {
  const root = new Group();

  // Deep dark pit bottom
  const pit = new Mesh(new CylinderGeometry(0.36, 0.3, 0.12, 24), stdMat("#1F232B", 1.0));
  pit.position.set(0, 0.01, 0);
  root.add(pit);

  const rim = new Mesh(new TorusGeometry(0.4, 0.05, 10, 24), stdMat("#6F5648", 0.9));
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(1, 1, 0.65);
  rim.position.set(0, 0.04, 0);
  root.add(rim);

  // 9 rounded clay stones around pit rim
  const stoneColors = ["#A39A8C", "#8E867A", "#9A9386"];
  for (let i = 0; i < 9; i += 1) {
    const angle = (i / 9) * Math.PI * 2 + 0.18;
    const radius = 0.38;
    const s = 0.1 + ((i * 37) % 10) * 0.004;
    const stone = new Mesh(
      new DodecahedronGeometry(s, 1),
      stdMat(stoneColors[i % stoneColors.length] ?? "#9A9386", 0.85),
    );
    stone.scale.set(1.05, 0.6, 0.95);
    stone.position.set(Math.cos(angle) * radius, 0.07, Math.sin(angle) * radius);
    stone.rotation.y = angle;
    root.add(stone);
  }

  // Old wooden ladder slightly tilted towards +Z
  const ladder = new Group();
  const railMat = stdMat("#8A5A3A", 0.75);
  const rungMat = stdMat("#774A30", 0.78);
  for (const x of [-0.13, 0.13]) {
    const rail = new Mesh(new CylinderGeometry(0.022, 0.022, 0.72, 10), railMat);
    rail.position.set(x, 0.18, -0.02);
    ladder.add(rail);
  }
  for (let i = 0; i < 4; i += 1) {
    const rung = new Mesh(new CylinderGeometry(0.016, 0.016, 0.26, 8), rungMat);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(0, 0.04 + i * 0.14, -0.02);
    ladder.add(rung);
  }
  ladder.rotation.x = 0.14;
  root.add(ladder);

  // Small warm lantern beside the rim
  const lanternBase = new Mesh(new BoxGeometry(0.1, 0.15, 0.1), stdMat("#774A30", 0.8));
  lanternBase.position.set(0.36, 0.12, 0.28);
  root.add(lanternBase);
  const lanternCore = new Mesh(
    new SphereGeometry(0.036, 10, 8),
    stdMat("#FFC98A", 0.4, 0, "#FFC98A", 0.55),
  );
  lanternCore.position.set(0.36, 0.13, 0.28);
  root.add(lanternCore);

  return root;
}

export function buildCaveOreMesh(kind: CaveOreKind): Group {
  const root = new Group();
  if (kind === "clay") {
    const main = new Mesh(new DodecahedronGeometry(0.28, 1), stdMat("#6E6A66", 0.85));
    main.scale.set(1.15, 0.8, 1.0);
    main.position.set(0, 0.22, 0);
    root.add(main);

    const side = new Mesh(new DodecahedronGeometry(0.16, 1), stdMat("#57534F", 0.88));
    side.position.set(-0.18, 0.13, 0.14);
    root.add(side);

    const nuggets: readonly [number, number, number, number][] = [
      [0.12, 0.32, 0.12, 0.08],
      [-0.08, 0.36, -0.06, 0.09],
      [0.04, 0.24, 0.22, 0.075],
    ];
    for (const [x, y, z, r] of nuggets) {
      const nugget = new Mesh(new DodecahedronGeometry(r, 0), stdMat("#C8793E", 0.55, 0.15));
      nugget.position.set(x, y, z);
      root.add(nugget);
    }

    const patina = new Mesh(new SphereGeometry(0.04, 8, 6), stdMat("#78A699", 0.75));
    patina.position.set(-0.12, 0.28, 0.15);
    root.add(patina);
    return root;
  }

  // Crystal cluster
  const base = new Mesh(new DodecahedronGeometry(0.26, 1), stdMat("#8E6A5C", 0.85));
  base.scale.set(1.15, 0.55, 1.05);
  base.position.set(0, 0.13, 0);
  root.add(base);

  const crystalMat = stdMat("#9FD3C7", 0.52, 0, "#9FD3C7", 0.26);
  const pillars: readonly [number, number, number, number, number, number][] = [
    [0, 0.28, 0, 0.052, 0.17, 0.08],
    [0.12, 0.24, 0.06, 0.042, 0.13, -0.28],
    [-0.11, 0.23, 0.08, 0.04, 0.12, 0.32],
    [0.04, 0.22, -0.11, 0.038, 0.11, -0.22],
  ];
  for (const [x, y, z, r, len, tilt] of pillars) {
    const pillar = new Mesh(new CapsuleGeometry(r, len, 6, 10), crystalMat);
    pillar.position.set(x, y, z);
    pillar.rotation.z = tilt;
    root.add(pillar);
  }
  return root;
}

export function buildCaveRelicMesh(itemId: string, mode: "cave" | "indoor"): Group {
  const root = new Group();
  const body = new Group();
  body.name = "RelicBody";

  if (itemId === "relic_clay_ball") {
    const ball = new Mesh(new SphereGeometry(0.145, 24, 18), stdMat("#8C5A3C", 0.65));
    ball.scale.set(1.04, 0.9, 1.0);
    ball.position.set(0, 0.13, 0);
    body.add(ball);

    const dentMat = stdMat("#6E4630", 0.72);
    for (const [x, y, z] of [
      [-0.05, 0.2, 0.09],
      [0.05, 0.21, 0.08],
      [0.0, 0.24, 0.04],
    ] as const) {
      const dent = new Mesh(new SphereGeometry(0.032, 10, 8), dentMat);
      dent.scale.set(1, 0.45, 1);
      dent.position.set(x, y, z);
      body.add(dent);
    }
  } else if (itemId === "relic_small_tent") {
    const skirt = new Mesh(new BoxGeometry(0.36, 0.04, 0.32), stdMat("#C9784F", 0.85));
    skirt.position.set(0, 0.02, 0);
    body.add(skirt);

    const roof = new Mesh(new ConeGeometry(0.22, 0.22, 4), stdMat("#E6D3B3", 0.82));
    roof.rotation.y = Math.PI / 4;
    roof.position.set(0, 0.13, 0);
    body.add(roof);

    const door = new Mesh(new BoxGeometry(0.09, 0.11, 0.02), stdMat("#5E463F", 0.9));
    door.position.set(0, 0.075, 0.13);
    body.add(door);
  } else {
    // relic_pair_bowls
    const points = [
      new Vector2(0.0, 0.0),
      new Vector2(0.055, 0.0),
      new Vector2(0.076, 0.045),
      new Vector2(0.078, 0.09),
      new Vector2(0.066, 0.09),
      new Vector2(0.052, 0.02),
      new Vector2(0.0, 0.02),
    ];
    const bowlGeo = new LatheGeometry(points, 18);
    const bowlMat = stdMat("#E4CDB0", 0.68);
    const rimMat = stdMat("#F2E2CC", 0.62);
    for (const offsetX of [-0.088, 0.088]) {
      const bowl = new Mesh(bowlGeo, bowlMat);
      bowl.position.set(offsetX, 0, 0);
      body.add(bowl);
      const rim = new Mesh(new TorusGeometry(0.072, 0.011, 8, 18), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(offsetX, 0.09, 0);
      body.add(rim);
    }
  }

  root.add(body);

  if (mode === "cave") {
    const halo = new Mesh(
      new CircleGeometry(0.24, 20),
      new MeshBasicMaterial({
        color: "#FFE2B0",
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
      }),
    );
    halo.name = "RelicHalo";
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(0, 0.015, 0);
    root.add(halo);
  }

  return root;
}

export function buildTuantuanMesh(): Group {
  const root = new Group();
  const bodyMat = stdMat("#8C5A3C", 0.62);
  const body = new Mesh(new SphereGeometry(0.3, 24, 16), bodyMat);
  body.name = "TuantuanBody";
  body.scale.set(1.0, 0.92, 1.0);
  body.position.set(0, 0.27, 0);
  root.add(body);

  // Slightly asymmetric clay eyes
  const eyeMat = stdMat("#3A2A28", 0.5);
  const leftEye = new Mesh(new SphereGeometry(0.028, 10, 8), eyeMat);
  leftEye.scale.set(1, 0.85, 0.6);
  leftEye.position.set(-0.085, 0.34, 0.265);
  root.add(leftEye);

  const rightEye = new Mesh(new SphereGeometry(0.028, 10, 8), eyeMat);
  rightEye.scale.set(1, 0.85, 0.6);
  rightEye.position.set(0.095, 0.348, 0.26);
  root.add(rightEye);

  // 5 evenly spaced 72-degree finger dents on upper hemisphere
  const dentMat = stdMat("#835435", 0.68);
  for (let i = 0; i < 5; i += 1) {
    const angle = (i / 5) * Math.PI * 2;
    const dent = new Mesh(new SphereGeometry(0.045, 8, 6), dentMat);
    dent.scale.set(1, 0.4, 1);
    dent.position.set(Math.cos(angle) * 0.16, 0.48, Math.sin(angle) * 0.16);
    root.add(dent);
  }

  // Subtle clay crack on side
  const crackMat = stdMat("#8C5A3C", 0.62, 0, "#C98A62", 0);
  const crack = new Mesh(new CapsuleGeometry(0.006, 0.12, 4, 6), crackMat);
  crack.name = "TuantuanCrack";
  crack.position.set(0.26, 0.29, 0.08);
  crack.rotation.z = 0.4;
  root.add(crack);

  return root;
}
