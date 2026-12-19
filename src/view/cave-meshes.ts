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
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from "three";
import type { CaveOreKind, SurfaceAnomalyKind } from "../sim/index.js";
import { createCaveClayMaterial } from "./shaders.js";

function stdMat(
  color: string,
  roughness = 0.85,
  metalness = 0,
  emissive?: string,
  emissiveIntensity = 0,
): MeshStandardMaterial {
  return createCaveClayMaterial({
    color,
    roughness,
    metalness,
    ...(emissive !== undefined ? { emissive, emissiveIntensity } : {}),
  });
}

function enableMeshShadows(group: Group): Group {
  group.traverse((obj) => {
    if (obj instanceof Mesh && obj.material instanceof MeshStandardMaterial) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return group;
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

export function buildDeepSealGateMesh(unlocked: boolean): Group {
  const root = new Group();
  root.name = "DeepSealGate";

  if (!unlocked) {
    // Double-cell sealed kiln brick arch spanning (7, 13) and (8, 13), centered at x = 8.0
    const archMat = stdMat("#63463A", 0.92);
    const frame = new Mesh(new BoxGeometry(1.96, 1.32, 0.96), archMat);
    frame.position.set(0.5, 0.66, 0);
    root.add(frame);

    const brickColors = ["#8C5843", "#744A3B", "#9A624A"];
    for (let i = 0; i < 6; i += 1) {
      const brick = new Mesh(
        new BoxGeometry(0.46, 0.26, 0.22),
        stdMat(brickColors[i % brickColors.length] ?? "#8C5843", 0.9),
      );
      brick.position.set(
        0.06 + (i % 3) * 0.44 + (i >= 3 ? 0.1 : 0),
        0.32 + Math.floor(i / 3) * 0.34,
        -0.44,
      );
      root.add(brick);
    }

    // Subtle warm ember seam hinting at kiln warmth below
    const seam = new Mesh(
      new BoxGeometry(0.86, 0.04, 0.04),
      stdMat("#D97E45", 0.5, 0, "#D97E45", 0.25),
    );
    seam.position.set(0.5, 0.14, -0.49);
    root.add(seam);
    return root;
  }

  // Unlocked: (7, 13) downward pit + wooden ladder, (8, 13) broken arch pillar
  const pit = new Mesh(new CylinderGeometry(0.36, 0.32, 0.1, 20), stdMat("#231A18", 1.0));
  pit.position.set(0, 0.02, 0);
  root.add(pit);

  const rim = new Mesh(new TorusGeometry(0.39, 0.055, 10, 20), stdMat("#7A5243", 0.92));
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 0.05, 0);
  root.add(rim);

  const railMat = stdMat("#8A5A3A", 0.78);
  const rungMat = stdMat("#774A30", 0.8);
  for (const ox of [-0.14, 0.14]) {
    const rail = new Mesh(new CylinderGeometry(0.022, 0.022, 0.9, 8), railMat);
    rail.position.set(ox, 0.22, 0.08);
    root.add(rail);
  }
  for (let i = 0; i < 4; i += 1) {
    const rung = new Mesh(new CylinderGeometry(0.016, 0.016, 0.28, 8), rungMat);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(0, 0.08 + i * 0.18, 0.08);
    root.add(rung);
  }

  // Warm glow inside the shaft
  const shaftGlow = new Mesh(
    new CircleGeometry(0.3, 18),
    new MeshBasicMaterial({
      color: "#E88C4F",
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    }),
  );
  shaftGlow.rotation.x = -Math.PI / 2;
  shaftGlow.position.set(0, 0.075, 0);
  root.add(shaftGlow);

  // Remaining arch pillar on (8, 13)
  const pillar = new Mesh(new BoxGeometry(0.98, 1.32, 0.98), stdMat("#63463A", 0.92));
  pillar.position.set(1.0, 0.66, 0);
  root.add(pillar);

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
    return enableMeshShadows(root);
  }

  if (kind === "kiln") {
    // Kiln core ore: warm terracotta rock block + rounded amber core nodules
    const base = new Mesh(new DodecahedronGeometry(0.29, 1), stdMat("#A84D36", 0.86));
    base.scale.set(1.14, 0.82, 1.04);
    base.position.set(0, 0.22, 0);
    root.add(base);

    const shoulder = new Mesh(new DodecahedronGeometry(0.17, 1), stdMat("#7A3E30", 0.9));
    shoulder.position.set(0.17, 0.14, -0.1);
    root.add(shoulder);

    const amberMat = stdMat("#F0A056", 0.62, 0, "#D97236", 0.28);
    const cores: readonly [number, number, number, number][] = [
      [0.02, 0.36, 0.05, 0.095],
      [-0.13, 0.28, 0.12, 0.075],
      [0.14, 0.26, 0.13, 0.072],
    ];
    for (const [x, y, z, r] of cores) {
      const nodule = new Mesh(new SphereGeometry(r, 12, 10), amberMat);
      nodule.position.set(x, y, z);
      root.add(nodule);
    }
    return enableMeshShadows(root);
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
  return enableMeshShadows(root);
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
  } else if (itemId === "relic_kiln_brick") {
    // 3 stacked rounded kiln-fired color bands
    const bot = new Mesh(new BoxGeometry(0.36, 0.066, 0.24), stdMat("#8C6B5C", 0.92));
    bot.position.set(0, 0.033, 0);
    const mid = new Mesh(new BoxGeometry(0.355, 0.066, 0.235), stdMat("#C98A62", 0.9));
    mid.position.set(0, 0.099, 0);
    const top = new Mesh(new BoxGeometry(0.35, 0.066, 0.23), stdMat("#B86646", 0.88));
    top.position.set(0, 0.165, 0);
    const stack = new Group();
    stack.add(bot, mid, top);
    stack.rotation.y = (18 * Math.PI) / 180;
    body.add(stack);
  } else if (itemId === "relic_hand_mold") {
    const plaque = new Group();
    const slab = new Mesh(new BoxGeometry(0.34, 0.07, 0.34), stdMat("#D1AB88", 0.9));
    slab.position.set(0, 0.06, 0);
    plaque.add(slab);

    // Recessed rounded humanoid silhouette (head + torso)
    const recessMat = stdMat("#9E7558", 0.93);
    const rHead = new Mesh(new CylinderGeometry(0.052, 0.052, 0.015, 14), recessMat);
    rHead.position.set(-0.02, 0.093, -0.065);
    const rBody = new Mesh(new BoxGeometry(0.11, 0.015, 0.13), recessMat);
    rBody.position.set(-0.02, 0.093, 0.045);
    plaque.add(rHead, rBody);

    // Shallow practice notches on the right
    const notchMat = stdMat("#B58D6E", 0.92);
    for (const z of [-0.04, 0.05]) {
      const notch = new Mesh(new BoxGeometry(0.035, 0.01, 0.06), notchMat);
      notch.position.set(0.1, 0.094, z);
      plaque.add(notch);
    }
    plaque.rotation.x = (22 * Math.PI) / 180;
    plaque.position.set(0, 0.03, 0);
    body.add(plaque);
  } else if (itemId === "relic_clay_whistle") {
    const whistleMat = stdMat("#B87C56", 0.88);
    const wingMat = stdMat("#986242", 0.9);
    const birdBody = new Mesh(new SphereGeometry(0.11, 16, 12), whistleMat);
    birdBody.scale.set(1.25, 0.92, 0.9);
    birdBody.position.set(0, 0.11, 0);
    body.add(birdBody);

    const birdHead = new Mesh(new SphereGeometry(0.065, 14, 10), whistleMat);
    birdHead.position.set(0.095, 0.175, 0);
    body.add(birdHead);

    const beak = new Mesh(new ConeGeometry(0.024, 0.05, 8), wingMat);
    beak.rotation.z = -Math.PI / 2;
    beak.position.set(0.165, 0.175, 0);
    body.add(beak);

    for (const z of [-0.09, 0.09]) {
      const wing = new Mesh(new SphereGeometry(0.055, 10, 8), wingMat);
      wing.scale.set(1.2, 0.8, 0.35);
      wing.position.set(-0.01, 0.11, z);
      body.add(wing);
    }

    // Same-color clay plug sealing the tail mouthpiece
    const plug = new Mesh(new SphereGeometry(0.045, 10, 8), whistleMat);
    plug.position.set(-0.145, 0.11, 0);
    body.add(plug);
  } else if (itemId === "drift_toy_boat") {
    const hullMat = stdMat("#D9C3A5", 0.9);
    const rimMat = stdMat("#E8DCC8", 0.88);
    const innerMat = stdMat("#B89B7A", 0.92);

    const hull = new Mesh(new CapsuleGeometry(0.1, 0.22, 6, 12), hullMat);
    hull.rotation.z = Math.PI / 2;
    hull.scale.set(0.75, 1.0, 1.12);
    hull.position.set(0, 0.07, 0);
    body.add(hull);

    const deck = new Mesh(new BoxGeometry(0.32, 0.025, 0.16), innerMat);
    deck.position.set(0, 0.11, 0);
    body.add(deck);

    // Two empty side-by-side benches
    for (const ox of [-0.07, 0.07]) {
      const bench = new Mesh(new BoxGeometry(0.055, 0.025, 0.155), rimMat);
      bench.position.set(ox, 0.135, 0);
      body.add(bench);
    }
  } else if (itemId === "drift_small_shoe") {
    const shoeGroup = new Group();
    const clothMat = stdMat("#E2D1B8", 0.92);
    const insideMat = stdMat("#B89F82", 0.95);
    const soleMat = stdMat("#C4A482", 0.94);

    const sole = new Mesh(new BoxGeometry(0.26, 0.03, 0.14), soleMat);
    sole.position.set(0, 0.015, 0);
    shoeGroup.add(sole);

    const vamp = new Mesh(new CapsuleGeometry(0.065, 0.12, 6, 12), clothMat);
    vamp.rotation.z = Math.PI / 2;
    vamp.position.set(0.01, 0.075, 0);
    shoeGroup.add(vamp);

    const collar = new Mesh(new CylinderGeometry(0.055, 0.06, 0.08, 12), clothMat);
    collar.position.set(-0.06, 0.105, 0);
    shoeGroup.add(collar);

    const opening = new Mesh(new CircleGeometry(0.044, 12), insideMat);
    opening.rotation.x = -Math.PI / 2;
    opening.position.set(-0.06, 0.146, 0);
    shoeGroup.add(opening);

    shoeGroup.rotation.y = (-20 * Math.PI) / 180;
    body.add(shoeGroup);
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

  return enableMeshShadows(root);
}

export function buildToddlerMesh(): Group {
  const root = new Group();
  const rig = new Group();
  rig.name = "ToddlerRig";

  // Soft ground shadow
  const shadow = new Mesh(
    new CircleGeometry(0.22, 18),
    new MeshBasicMaterial({
      color: "#1C1412",
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.015, 0);
  root.add(shadow);

  // Torso (pear-shaped unglazed clay)
  const torsoMat = stdMat("#AD8D79", 0.94);
  const torso = new Mesh(new CapsuleGeometry(0.135, 0.16, 8, 14), torsoMat);
  torso.name = "ToddlerTorso";
  torso.position.set(0, 0.34, 0);
  rig.add(torso);

  // Head (blank smooth clay face — strictly avoiding uncanny valley)
  const head = new Mesh(new SphereGeometry(0.175, 16, 14), stdMat("#B89A86", 0.93));
  head.scale.set(1.04, 0.96, 1.0);
  head.position.set(0, 0.6, 0);
  head.rotation.z = 0.08;
  rig.add(head);

  // Tiny clay cap echoing hand_mold
  const cap = new Mesh(new SphereGeometry(0.16, 14, 8), stdMat("#A38370", 0.94));
  cap.scale.set(1.05, 0.42, 1.05);
  cap.position.set(0, 0.72, 0);
  cap.rotation.z = -0.06;
  rig.add(cap);

  // Short arms
  const armMat = stdMat("#B49581", 0.93);
  const leftArm = new Mesh(new CapsuleGeometry(0.048, 0.12, 6, 10), armMat);
  leftArm.name = "ToddlerArmL";
  leftArm.position.set(-0.17, 0.36, 0);
  leftArm.rotation.z = 0.35;
  rig.add(leftArm);

  const rightArm = new Mesh(new CapsuleGeometry(0.048, 0.12, 6, 10), armMat);
  rightArm.name = "ToddlerArmR";
  rightArm.position.set(0.17, 0.36, 0);
  rightArm.rotation.z = -0.35;
  rig.add(rightArm);

  // Short legs
  const legMat = stdMat("#9C7D6B", 0.95);
  for (const ox of [-0.085, 0.085]) {
    const leg = new Mesh(new CapsuleGeometry(0.055, 0.1, 6, 10), legMat);
    leg.position.set(ox, 0.11, 0);
    rig.add(leg);
  }

  root.add(rig);
  return enableMeshShadows(root);
}

export function buildToddlerTelegraphTile(): Group {
  const group = new Group();
  group.name = "ToddlerTelegraph";

  const fill = new Mesh(
    new CircleGeometry(0.38, 24),
    new MeshBasicMaterial({
      color: "#F0B878",
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );
  fill.name = "TelegraphFill";
  fill.rotation.x = -Math.PI / 2;
  fill.position.set(0, 0.032, 0);
  group.add(fill);

  const ring = new Mesh(
    new RingGeometry(0.34, 0.39, 24),
    new MeshBasicMaterial({
      color: "#F0B878",
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  ring.name = "TelegraphRing";
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(0, 0.036, 0);
  group.add(ring);

  return group;
}

export function buildSurfaceAnomalyMesh(kind: SurfaceAnomalyKind): Group {
  const root = new Group();
  root.name = `SurfaceAnomaly_${kind}`;

  if (kind === "neat_pebbles") {
    const colors = ["#9E988E", "#B6AFA3", "#8A847B"];
    const radius = 0.29;
    for (let i = 0; i < 6; i += 1) {
      const angle = (i * Math.PI) / 3;
      const pebble = new Mesh(
        new SphereGeometry(0.052, 10, 8),
        stdMat(colors[i % colors.length] ?? "#9E988E", 0.88),
      );
      pebble.scale.set(1.12, 0.56, 0.96);
      pebble.position.set(Math.cos(angle) * radius, 0.022, Math.sin(angle) * radius);
      root.add(pebble);
    }
    return root;
  }

  // wet_clay_prints: pair of small damp clay footprints facing inland (-Z)
  const printMat = new MeshStandardMaterial({
    color: "#7B5D48",
    roughness: 0.52,
    metalness: 0,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const haloMat = new MeshStandardMaterial({
    color: "#B89A76",
    roughness: 0.65,
    metalness: 0,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const pairs: readonly [number, number, number][] = [
    [-0.09, 0.04, 0.1],
    [0.09, -0.04, -0.1],
  ];
  for (const [px, pz, rot] of pairs) {
    const foot = new Group();
    const sole = new Mesh(new CircleGeometry(0.046, 12), printMat);
    sole.scale.set(0.92, 1.35, 1);
    sole.rotation.x = -Math.PI / 2;
    sole.position.set(0, 0.028, -0.025);
    const heel = new Mesh(new CircleGeometry(0.032, 10), printMat);
    heel.rotation.x = -Math.PI / 2;
    heel.position.set(0, 0.028, 0.045);
    const damp = new Mesh(new CircleGeometry(0.072, 12), haloMat);
    damp.scale.set(0.85, 1.35, 1);
    damp.rotation.x = -Math.PI / 2;
    damp.position.set(0, 0.024, 0.005);
    foot.add(damp, sole, heel);
    foot.position.set(px, 0, pz);
    foot.rotation.y = rot;
    root.add(foot);
  }
  return root;
}

export function buildMudBallMesh(): Group {
  const root = new Group();
  root.name = "CaveMudBall";

  const shadow = new Mesh(
    new CircleGeometry(0.085, 12),
    new MeshBasicMaterial({
      color: "#1C1412",
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.012, 0);
  root.add(shadow);

  const ball = new Mesh(new SphereGeometry(0.075, 14, 10), stdMat("#9A6A4C", 0.9));
  ball.scale.set(1.0, 0.88, 1.0);
  ball.position.set(0, 0.066, 0);
  root.add(ball);

  const dentMat = stdMat("#7E543B", 0.92);
  const dentA = new Mesh(new SphereGeometry(0.022, 8, 6), dentMat);
  dentA.scale.set(1, 0.45, 1);
  dentA.position.set(-0.025, 0.115, 0.032);
  root.add(dentA);

  const dentB = new Mesh(new SphereGeometry(0.018, 8, 6), dentMat);
  dentB.scale.set(1, 0.45, 1);
  dentB.position.set(0.032, 0.105, -0.02);
  root.add(dentB);

  return root;
}

export function buildUnroundedMesh(size: 0 | 1 | 2): Group {
  const root = new Group();
  root.name = "UnroundedRoot";

  const radius = size === 2 ? 0.41 : size === 1 ? 0.34 : 0.27;
  const shadow = new Mesh(
    new CircleGeometry(radius * 0.95, 18),
    new MeshBasicMaterial({
      color: "#1C1412",
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.014, 0);
  root.add(shadow);

  const rig = new Group();
  rig.name = "UnroundedRig";
  rig.position.set(0, radius * 0.92, 0);

  const body = new Mesh(new SphereGeometry(radius, 20, 16), stdMat("#9C6B4E", 0.91));
  body.name = "UnroundedBody";
  body.scale.set(1.04, 0.92, 1.0);
  rig.add(body);

  // Embedded lumpy mud balls: 3 for size 0, 6 for size 1, 10 for size 2 (no eyes!)
  const lumpCount = size === 2 ? 10 : size === 1 ? 6 : 3;
  const lumpMat = stdMat("#A8785A", 0.92);
  const lumpMatLight = stdMat("#C08C68", 0.9);
  for (let i = 0; i < lumpCount; i += 1) {
    const phi = (i * 2.399963) % (Math.PI * 2);
    const elev = -0.2 + ((i % 4) / 3) * 0.95;
    const lumpR = 0.072 + (i % 3) * 0.01;
    const dist = radius * 0.86;
    const lump = new Mesh(new SphereGeometry(lumpR, 12, 10), i % 3 === 0 ? lumpMatLight : lumpMat);
    lump.position.set(
      Math.cos(phi) * Math.cos(elev) * dist,
      Math.sin(elev) * dist * 0.88,
      Math.sin(phi) * Math.cos(elev) * dist,
    );
    rig.add(lump);
  }

  root.add(rig);
  return enableMeshShadows(root);
}

export function buildWallPatcherMesh(): Group {
  const root = new Group();
  root.name = "WallPatcherRoot";

  const shadow = new Mesh(
    new CircleGeometry(0.32, 18),
    new MeshBasicMaterial({
      color: "#1C1412",
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.014, 0);
  root.add(shadow);

  const rig = new Group();
  rig.name = "WallPatcherRig";

  // Short sturdy legs
  const footMat = stdMat("#8E705F", 0.94);
  for (const ox of [-0.13, 0.13]) {
    const foot = new Mesh(new CapsuleGeometry(0.075, 0.08, 6, 10), footMat);
    foot.position.set(ox, 0.09, 0);
    rig.add(foot);
  }

  // Squat neckless body merging directly into head
  const body = new Mesh(new SphereGeometry(0.29, 18, 14), stdMat("#A88470", 0.93));
  body.name = "WallPatcherBody";
  body.scale.set(1.06, 0.98, 0.96);
  body.position.set(0, 0.38, 0);
  rig.add(body);

  // Smooth featureless head merged into top of torso
  const head = new Mesh(new SphereGeometry(0.21, 16, 14), stdMat("#B08E7A", 0.92));
  head.scale.set(1.02, 0.9, 0.98);
  head.position.set(0, 0.62, 0);
  rig.add(head);

  // Two large flat trowel-like palms (0.26 x 0.08 x 0.20m)
  const palmMat = stdMat("#B6967F", 0.91);
  const leftPalm = new Mesh(new CylinderGeometry(0.11, 0.12, 0.07, 14), palmMat);
  leftPalm.name = "WallPatcherPalmL";
  leftPalm.scale.set(1.15, 1, 0.9);
  leftPalm.rotation.z = Math.PI / 2;
  leftPalm.position.set(-0.34, 0.42, 0.06);
  rig.add(leftPalm);

  const rightPalm = new Mesh(new CylinderGeometry(0.11, 0.12, 0.07, 14), palmMat);
  rightPalm.name = "WallPatcherPalmR";
  rightPalm.scale.set(1.15, 1, 0.9);
  rightPalm.rotation.z = Math.PI / 2;
  rightPalm.position.set(0.34, 0.42, 0.06);
  rig.add(rightPalm);

  root.add(rig);
  return enableMeshShadows(root);
}

export function buildQueuerMesh(): Group {
  const root = new Group();
  root.name = "QueuerRoot";

  const shadow = new Mesh(
    new CircleGeometry(0.14, 14),
    new MeshBasicMaterial({
      color: "#1C1412",
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.014, 0);
  root.add(shadow);

  const rig = new Group();
  rig.name = "QueuerRig";

  // Small upright clay figure (~0.52m tall), blank smooth face, straight posture (no head tilt)
  const legMat = stdMat("#9C7D6B", 0.94);
  for (const ox of [-0.045, 0.045]) {
    const leg = new Mesh(new CapsuleGeometry(0.032, 0.06, 6, 8), legMat);
    leg.position.set(ox, 0.075, 0);
    rig.add(leg);
  }

  const torso = new Mesh(new CapsuleGeometry(0.088, 0.1, 8, 12), stdMat("#AD8D79", 0.93));
  torso.name = "QueuerTorso";
  torso.position.set(0, 0.24, 0);
  rig.add(torso);

  const head = new Mesh(new SphereGeometry(0.1, 14, 12), stdMat("#B89A86", 0.92));
  head.position.set(0, 0.42, 0);
  rig.add(head);

  // Arms hanging straight at sides
  const armMat = stdMat("#B49581", 0.93);
  for (const ox of [-0.115, 0.115]) {
    const arm = new Mesh(new CapsuleGeometry(0.028, 0.09, 6, 8), armMat);
    arm.position.set(ox, 0.24, 0);
    rig.add(arm);
  }

  root.add(rig);
  return enableMeshShadows(root);
}
