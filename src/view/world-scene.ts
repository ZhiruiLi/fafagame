import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  type Object3D,
  type Scene,
  type ShaderMaterial,
} from "three";
import {
  SimWorld,
  Terrain,
  floorExists,
  sameCell,
  wallSide,
  type BuildingKind,
  type Cell,
  type ContentBundle,
  type FurniturePlane,
  type InteriorGrid,
} from "../sim/index.js";
import type { AreaSceneAdapter, InteriorRoomHost } from "./area-director.js";
import type { AssetCache } from "./asset-cache.js";
import {
  animalKey,
  clayBuilding,
  clayFurniture,
  doorWorld,
  footprintBlockers,
  placeShell,
  placeStretch,
  shellKey,
  singleDepthBackWall,
  type RoomInterior,
} from "./building-scene.js";
import {
  CAVE_LAYER1_VOID_COLOR,
  CAVE_LAYER2_VOID_COLOR,
  CAVE_ORIGIN,
} from "./cave-area-adapter.js";
import { boxFromCenter, type BoxCollider2D } from "./collision.js";
import {
  ForestDetails,
  clampOutdoorCameraFocus,
  isForestHookCell,
  peekGapForCell,
} from "./forest-details.js";
import type { ClipPlayer, PropFactory } from "./props.js";
import {
  buildCaveEntranceMesh,
  buildCaveRelicMesh,
  buildSurfaceAnomalyMesh,
} from "./cave-meshes.js";
import { buildClayRock, buildClayShell } from "./rock-shell-mesh.js";
import {
  createClayMaterial,
  createWaterMaterial,
  setWaterTime,
  sunDirectionFromGodotDegrees,
} from "./shaders.js";
import { cellCenter, createMulberry32, interiorGridPoint, rngRange } from "./world-coords.js";

export class WorldScene {
  public readonly outdoors = new Group();
  public readonly dynamicGroup = new Group();

  private readonly assets: AssetCache;
  private readonly content: ContentBundle;
  private readonly props: PropFactory;
  private readonly rooms: InteriorRoomHost;
  private readonly waterMat: ShaderMaterial;

  private readonly outdoorStaticColliders: BoxCollider2D[] = [];
  private siteColliders: BoxCollider2D[] = [];
  private boatCollider: BoxCollider2D | null = null;
  private forestDetails: ForestDetails | null = null;
  private merchantClip: ClipPlayer | null = null;
  private ambientLight: AmbientLight | null = null;
  private caveHemiLight: HemisphereLight | null = null;
  private sunLight: DirectionalLight | null = null;
  private seenRevisionState = -1;
  private merchantShownState = false;

  constructor(
    assets: AssetCache,
    content: ContentBundle,
    props: PropFactory,
    rooms: InteriorRoomHost,
  ) {
    this.assets = assets;
    this.content = content;
    this.props = props;
    this.rooms = rooms;
    this.waterMat = createWaterMaterial(SimWorld.height - 3);
    this.outdoors.name = "Outdoors";
    this.dynamicGroup.name = "Dynamic";
  }

  public get seenRevision(): number {
    return this.seenRevisionState;
  }

  public get merchantShown(): boolean {
    return this.merchantShownState;
  }

  public mountAndBuild(scene: Scene, world: SimWorld): void {
    this.buildAtmosphere(scene);
    scene.add(this.outdoors);
    this.buildGround();
    this.buildBlockers(world);
    this.buildTrees(world);
    this.forestDetails = new ForestDetails(this.props, createMulberry32(7319));
    this.outdoors.add(this.forestDetails.group);
    this.buildFarmStructures();
    scene.add(this.dynamicGroup);
  }

  public createAreaAdapter(): AreaSceneAdapter {
    return {
      id: "outdoors",
      root: this.outdoors,
      spawnPoint: cellCenter(SimWorld.tentDoorFront),
      exitPoint: null,
      setVisible: (visible: boolean): void => {
        this.outdoors.visible = visible;
        this.dynamicGroup.visible = visible;
      },
      getColliders: (): readonly BoxCollider2D[] => this.getOutdoorColliders(),
      clampCameraFocus: (focus: Vector3, halfW: number, halfH: number, pitchRad: number): void => {
        const clamped = clampOutdoorCameraFocus(focus.x, focus.z, halfW, halfH, pitchRad, focus.y);
        focus.x = clamped.x;
        focus.z = clamped.z;
      },
    };
  }

  public getOutdoorColliders(): readonly BoxCollider2D[] {
    if (this.boatCollider === null) {
      return [...this.outdoorStaticColliders, ...this.siteColliders];
    }
    return [...this.outdoorStaticColliders, ...this.siteColliders, this.boatCollider];
  }

  public updateAmbient(nowSec: number): void {
    setWaterTime(this.waterMat, nowSec);
    this.forestDetails?.update(nowSec);
  }

  public updateMerchantClip(deltaSec: number, isDialogueOpen: boolean): void {
    if (this.merchantClip === null) {
      return;
    }
    const clip = isDialogueOpen ? "talk" : "idle";
    if (this.merchantClip.currentAnimation !== clip) {
      this.merchantClip.play(clip, 0.1, true);
    }
    this.merchantClip.update(deltaSec);
  }

  public refreshDynamic(world: SimWorld): void {
    this.seenRevisionState = world.revision;
    this.merchantShownState = world.merchantPresent;

    this.dynamicGroup.clear();
    this.buildBlockers(world);

    for (const rock of world.rockCells()) {
      const center = cellCenter(rock);
      const pile = buildClayRock(rock.x, rock.y);
      pile.position.copy(center);
      this.dynamicGroup.add(pile);
    }

    if (world.caveRevealed) {
      const entrance = buildCaveEntranceMesh();
      entrance.position.copy(cellCenter(world.caveEntranceCell));
      this.dynamicGroup.add(entrance);
    }

    for (const shell of world.beachShells) {
      const center = cellCenter(shell);
      const prop = buildClayShell(shell.itemId, shell.x, shell.y);
      prop.position.copy(center);
      this.dynamicGroup.add(prop);
    }

    const drift = world.beachDrift;
    if (drift !== null) {
      const driftMesh = buildCaveRelicMesh(drift.itemId, "cave");
      driftMesh.position.copy(cellCenter(drift)).add(new Vector3(0, 0.02, 0));
      this.dynamicGroup.add(driftMesh);
    }

    const anomaly = world.surfaceAnomaly;
    if (anomaly !== null) {
      const anomalyMesh = buildSurfaceAnomalyMesh(anomaly.kind);
      anomalyMesh.position.copy(cellCenter(anomaly));
      this.dynamicGroup.add(anomalyMesh);
    }

    for (let x = 0; x < SimWorld.width; x += 1) {
      for (let y = 0; y < SimWorld.height; y += 1) {
        const cell: Cell = { x, y };
        const terrain = world.terrainAt(cell);
        if (terrain !== Terrain.Soil && terrain !== Terrain.Greenhouse) {
          continue;
        }
        const plot = this.props.plot(world.isTilled(cell), world.isWatered(cell));
        plot.position.copy(cellCenter(cell)).add(new Vector3(0, 0.032, 0));
        this.dynamicGroup.add(plot);
        if (world.hasCrop(cell)) {
          const def =
            world.catalog.findCrop(world.cropIdAt(cell)) ?? world.catalog.requireCrop("taro");
          // A repeat crop retains its full growth counter while the next fruit ripens.
          const stage = world.isMature(cell)
            ? def.growthDays
            : Math.max(0, Math.min(world.growthAt(cell), def.growthDays - 1));
          const crop = this.props.crop(def.id, stage);
          crop.position.copy(cellCenter(cell)).add(new Vector3(0, 0.108, 0));
          this.dynamicGroup.add(crop);
        }
        const device = world.sprinklerAt(cell);
        if (device !== null) {
          const sprinkler = this.props.sprinkler(device);
          sprinkler.position.copy(cellCenter(cell)).add(new Vector3(0, 0.12, 0));
          this.dynamicGroup.add(sprinkler);
        }
      }
    }

    for (const bush of SimWorld.bushes) {
      const node = this.props.bush(world.fruitReady(bush));
      node.position.copy(cellCenter(bush)).add(new Vector3(0, 0.028, 0));
      this.dynamicGroup.add(node);
    }

    this.merchantClip = null;
    this.boatCollider = null;
    if (world.merchantPresent) {
      const boat = this.props.boat();
      boat.root.position.copy(cellCenter(SimWorld.boatCell)).add(new Vector3(0, 0.02, 0.43));
      this.dynamicGroup.add(boat.root);
      this.merchantClip = boat.merchantClip;
      const boatCenter = cellCenter(SimWorld.boatCell);
      this.boatCollider = boxFromCenter(boatCenter.x, boatCenter.z, 0.92, 0.92);
    }
    this.drawSites(world);
  }

  private buildAtmosphere(scene: Scene): void {
    const ambient = new AmbientLight("#E2EBFF", 1.35);
    this.ambientLight = ambient;
    scene.add(ambient);

    const hemi = new HemisphereLight("#EBDAC8", "#523B31", 0);
    this.caveHemiLight = hemi;
    scene.add(hemi);

    const sun = new DirectionalLight("#FFF3DA", 2.35);
    this.sunLight = sun;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 22;
    sun.shadow.camera.bottom = -22;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 80;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 2.5;

    const dir = sunDirectionFromGodotDegrees(-48, -26);
    sun.target.position.set(14, 0, 11.5);
    sun.position.copy(sun.target.position).addScaledVector(dir, 30);
    scene.add(sun);
    scene.add(sun.target);
  }

  public applyAtmosphereMode(scene: Scene, mode: "outdoor" | "cave_1" | "cave_2"): void {
    const dir = sunDirectionFromGodotDegrees(-48, -26);
    if (mode === "cave_2") {
      if (this.ambientLight !== null) {
        this.ambientLight.intensity = 0;
      }
      if (this.caveHemiLight !== null) {
        this.caveHemiLight.color.set("#C9A590");
        this.caveHemiLight.groundColor.set("#3B211A");
        this.caveHemiLight.intensity = 0.58;
      }
      if (this.sunLight !== null) {
        this.sunLight.color.set("#FFD0A1");
        this.sunLight.intensity = 1.05;
        this.sunLight.castShadow = true;
        this.sunLight.shadow.bias = -0.0006;
        this.sunLight.shadow.normalBias = 0.025;
        this.sunLight.shadow.radius = 2.5;
        this.sunLight.shadow.camera.left = -16;
        this.sunLight.shadow.camera.right = 16;
        this.sunLight.shadow.camera.top = 12;
        this.sunLight.shadow.camera.bottom = -12;
        this.sunLight.shadow.camera.updateProjectionMatrix();
        this.sunLight.target.position.set(CAVE_ORIGIN.x + 12, 0, CAVE_ORIGIN.z + 7);
        this.sunLight.position.copy(this.sunLight.target.position).addScaledVector(dir, 30);
        this.sunLight.target.updateMatrixWorld();
      }
      scene.background = new Color(CAVE_LAYER2_VOID_COLOR);
      scene.fog = new FogExp2(CAVE_LAYER2_VOID_COLOR, 0.024);
      return;
    }

    if (mode === "cave_1") {
      if (this.ambientLight !== null) {
        this.ambientLight.intensity = 0;
      }
      if (this.caveHemiLight !== null) {
        this.caveHemiLight.color.set("#EBDAC8");
        this.caveHemiLight.groundColor.set("#523B31");
        this.caveHemiLight.intensity = 0.72;
      }
      if (this.sunLight !== null) {
        this.sunLight.color.set("#FFE3BE");
        this.sunLight.intensity = 1.35;
        this.sunLight.castShadow = true;
        this.sunLight.shadow.bias = -0.0006;
        this.sunLight.shadow.normalBias = 0.025;
        this.sunLight.shadow.radius = 2.5;
        this.sunLight.shadow.camera.left = -16;
        this.sunLight.shadow.camera.right = 16;
        this.sunLight.shadow.camera.top = 12;
        this.sunLight.shadow.camera.bottom = -12;
        this.sunLight.shadow.camera.updateProjectionMatrix();
        this.sunLight.target.position.set(CAVE_ORIGIN.x + 12, 0, CAVE_ORIGIN.z + 7);
        this.sunLight.position.copy(this.sunLight.target.position).addScaledVector(dir, 30);
        this.sunLight.target.updateMatrixWorld();
      }
      scene.background = new Color(CAVE_LAYER1_VOID_COLOR);
      scene.fog = new FogExp2(CAVE_LAYER1_VOID_COLOR, 0.014);
      return;
    }

    if (this.ambientLight !== null) {
      this.ambientLight.color.set("#E2EBFF");
      this.ambientLight.intensity = 1.35;
    }
    if (this.caveHemiLight !== null) {
      this.caveHemiLight.intensity = 0;
    }
    if (this.sunLight !== null) {
      this.sunLight.color.set("#FFF3DA");
      this.sunLight.intensity = 2.35;
      this.sunLight.castShadow = true;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.02;
      this.sunLight.shadow.camera.left = -24;
      this.sunLight.shadow.camera.right = 24;
      this.sunLight.shadow.camera.top = 22;
      this.sunLight.shadow.camera.bottom = -22;
      this.sunLight.shadow.camera.updateProjectionMatrix();
      this.sunLight.target.position.set(14, 0, 11.5);
      this.sunLight.position.copy(this.sunLight.target.position).addScaledVector(dir, 30);
      this.sunLight.target.updateMatrixWorld();
    }
    scene.background = new Color("#B7D4E4");
    scene.fog = null;
  }

  private buildGround(): void {
    // Sea rows are sim y 0..2. World z grows south, so those cells occupy z >= height - 3.
    const shoreZ = SimWorld.height - 3;
    const shoreOverlap = 1.0;
    const oceanDepth = 24 + shoreOverlap;
    const oceanWidth = SimWorld.width + 24;
    const waterGeo = new PlaneGeometry(oceanWidth, oceanDepth);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMesh = new Mesh(waterGeo, this.waterMat);
    waterMesh.position.set(SimWorld.width / 2, 0.025, shoreZ - shoreOverlap + oceanDepth / 2);
    waterMesh.renderOrder = 1;
    this.outdoors.add(waterMesh);

    // Covers X in [-10, 38], Z in [-8, 26] under outer forest & island.
    const meadowGeo = new PlaneGeometry(48, 34);
    meadowGeo.rotateX(-Math.PI / 2);
    const meadowMesh = new Mesh(meadowGeo, createClayMaterial("#355744"));
    meadowMesh.position.set(14, 0.01, 9);
    meadowMesh.receiveShadow = true;
    this.outdoors.add(meadowMesh);

    const islandGeo = new PlaneGeometry(28, 23);
    islandGeo.rotateX(-Math.PI / 2);
    const islandMat = new MeshStandardMaterial({
      map: this.assets.groundTexture,
      roughness: 1.0,
      metalness: 0.0,
      side: DoubleSide,
    });
    const islandMesh = new Mesh(islandGeo, islandMat);
    islandMesh.position.set(14, 0.02, 11.5);
    islandMesh.receiveShadow = true;
    this.outdoors.add(islandMesh);

    const pier = this.props.model("propFishingPier");
    pier.position.copy(cellCenter(SimWorld.fishingCell));
    this.outdoors.add(pier);

    const sandTint = new Color("#EAD9BC");
    for (let i = 0; i < 7; i += 1) {
      const shell = this.props.model("envBeachDeco");
      shell.position.copy(cellCenter({ x: 3 + i * 2, y: i % 2 === 0 ? 3 : 4 }));
      shell.rotation.set(0, i * 2.4, 0);
      const scale = 0.44 + (i % 3) * 0.08;
      shell.scale.set(scale, scale, scale);
      shell.traverse((obj) => {
        if (obj instanceof Mesh && obj.material instanceof MeshStandardMaterial) {
          const mat = obj.material.clone();
          mat.color.lerp(sandTint, 0.72);
          obj.material = mat;
        }
      });
      this.outdoors.add(shell);
    }
  }

  private buildFarmStructures(): void {
    const pond = this.props.model("pond");
    pond.position.copy(cellCenter({ x: 6, y: 6 })).add(new Vector3(0.5, 0.02, -0.5));
    this.outdoors.add(pond);
  }

  private buildTrees(world: SimWorld): void {
    const grove = createMulberry32(4061);
    for (let x = 0; x < SimWorld.width; x += 1) {
      for (let y = 0; y < SimWorld.height; y += 1) {
        const cell: Cell = { x, y };
        if (world.terrainAt(cell) !== Terrain.Tree) continue;
        if (isForestHookCell(cell)) continue;
        const tree = this.props.tree(grove());
        const center = cellCenter(cell);
        const peekGap = peekGapForCell(cell);
        const offsetX = peekGap?.offsetX ?? rngRange(grove, -0.08, 0.08);
        const offsetZ = peekGap?.offsetZ ?? rngRange(grove, -0.08, 0.08);
        tree.position.set(center.x + offsetX, 0, center.z + offsetZ);
        tree.rotation.set(0, rngRange(grove, 0, Math.PI * 2), 0);
        const s = peekGap?.scale ?? rngRange(grove, 0.94, 1.04);
        tree.scale.set(s, s, s);
        this.outdoors.add(tree);
      }
    }
  }

  private buildBlockers(world: SimWorld): void {
    this.outdoorStaticColliders.length = 0;
    for (let x = 0; x < SimWorld.width; x += 1) {
      for (let y = 0; y < SimWorld.height; y += 1) {
        const cell: Cell = { x, y };
        if (world.isWalkable(cell)) continue;
        if (sameCell(cell, SimWorld.boatCell)) continue;
        const center = cellCenter(cell);
        this.outdoorStaticColliders.push(boxFromCenter(center.x, center.z, 0.92, 0.92));
      }
    }
  }

  private drawSites(world: SimWorld): void {
    this.siteColliders = [];
    const live = new Set<string>();
    for (const site of world.buildings) {
      live.add(site.id);
      const def = this.content.buildings.find((entry) => entry.id === site.kind);
      if (def === undefined) {
        continue;
      }
      const model = this.props.model(
        site.stage === "ordered"
          ? "propSignRope"
          : site.stage === "construction"
            ? "propBuildSite"
            : shellKey(site.kind),
      );
      if (site.stage === "built") {
        placeShell(model, site.anchor, def.width, def.depth);
        this.fillRoom(world, site.id, this.rooms.ensureRoom(site.id, site.kind));
      } else {
        placeStretch(model, def, site.anchor);
      }
      this.dynamicGroup.add(model);
      this.siteColliders.push(...footprintBlockers(def, site.anchor, site.stage === "built"));
      if (site.stage === "built" && (site.job === "demolish" || site.job === "relocate")) {
        const rope = this.props.model("propSignRope");
        placeStretch(rope, def, site.anchor);
        this.dynamicGroup.add(rope);
      }
      if (site.job === "relocate" && site.jobAnchor !== null) {
        const rope = this.props.model("propSignRope");
        placeStretch(rope, def, site.jobAnchor);
        this.dynamicGroup.add(rope);
        this.siteColliders.push(...footprintBlockers(def, site.jobAnchor, false));
      }
    }
    this.drawHome(world);
    this.refreshFurniture(world);
    this.rooms.pruneRooms(live);
  }

  private drawHome(world: SimWorld): void {
    const def = this.content.buildings.find((entry) => entry.id === world.home.kind);
    if (def === undefined) {
      return;
    }
    if (world.home.kind === "tent") {
      const tent = this.props.model("propTent");
      tent.position.copy(cellCenter(world.home.anchor)).add(new Vector3(0, 0.028, 0));
      this.dynamicGroup.add(tent);
    } else {
      const shell = clayBuilding(def.width, def.depth, "#C4895A");
      placeShell(shell, world.home.anchor, def.width, def.depth);
      this.dynamicGroup.add(shell);
    }
    this.siteColliders.push(...footprintBlockers(def, world.home.anchor, true));
    if (def.depth === 1) {
      const door = doorWorld(def, world.home.anchor);
      this.siteColliders.push(singleDepthBackWall(door));
    }
    if (world.home.job === "upgrade" && world.home.jobAnchor !== null) {
      const house = this.content.buildings.find((entry) => entry.id === "house");
      if (house !== undefined) {
        const rope = this.props.model("propSignRope");
        placeStretch(rope, house, world.home.jobAnchor);
        this.dynamicGroup.add(rope);
        this.siteColliders.push(...footprintBlockers(house, world.home.jobAnchor, false));
      }
    }
    if (world.home.job === "relocate" && world.home.jobAnchor !== null) {
      const oldRope = this.props.model("propSignRope");
      placeStretch(oldRope, def, world.home.anchor);
      this.dynamicGroup.add(oldRope);
      const rope = this.props.model("propSignRope");
      placeStretch(rope, def, world.home.jobAnchor);
      this.dynamicGroup.add(rope);
      this.siteColliders.push(...footprintBlockers(def, world.home.jobAnchor, false));
    }
    const bin = this.props.model("shippingBin");
    const binCell = world.shippingCell();
    bin.position.copy(cellCenter(binCell)).add(new Vector3(0, 0.02, 0));
    this.dynamicGroup.add(bin);
    const binCenter = cellCenter(binCell);
    this.siteColliders.push(boxFromCenter(binCenter.x, binCenter.z, 0.62, 0.62));
  }

  private fillRoom(world: SimWorld, id: string, room: RoomInterior): void {
    const previous = room.root.getObjectByName("herd");
    if (previous !== undefined) {
      room.root.remove(previous);
    }
    const herd = new Group();
    herd.name = "herd";
    const origin = room.spawn.clone().sub(room.root.position);
    world.animalsAt(id).forEach((animal, index) => {
      const model = this.props.model(animalKey(animal.kind));
      model.position.set(origin.x + (index - 1.5) * 0.7, 0, origin.z - 0.35);
      herd.add(model);
    });
    room.root.add(herd);
  }

  private refreshFurniture(world: SimWorld): void {
    const homeKind = world.home.kind === "house" ? "house" : "tent";
    const homeRoot =
      homeKind === "house" ? this.rooms.ensureHouseRoom().root : this.rooms.getTentRoot();
    this.paintFurniture(homeRoot, world.home.id, homeKind, world);
    for (const site of world.buildings) {
      if (site.stage !== "built") {
        continue;
      }
      const room = this.rooms.getRoom(site.id);
      if (room !== undefined) {
        this.paintFurniture(room.root, site.id, site.kind, world);
      }
    }
  }

  private paintFurniture(
    root: Object3D,
    buildingId: string,
    kind: BuildingKind,
    world: SimWorld,
  ): void {
    const previous = root.getObjectByName("furnishings");
    if (previous !== undefined) {
      root.remove(previous);
    }
    const grid = world.interiorOf(kind);
    const group = new Group();
    group.name = "furnishings";
    if (grid === null) {
      root.add(group);
      return;
    }
    root.updateWorldMatrix(true, true);
    const bounds = new Box3().setFromObject(root);
    if (bounds.isEmpty()) {
      root.add(group);
      return;
    }
    const here =
      world.location === buildingId || (buildingId === world.home.id && world.location === "tent");
    const held = here ? world.heldFurniture() : null;
    if (held !== null) {
      this.addFurnitureHighlights(group, root, bounds, grid, world, buildingId, held.plane);
    }
    for (const piece of world.furnitureIn(buildingId)) {
      const isRelicOrDrift = piece.itemId.startsWith("relic_") || piece.itemId.startsWith("drift_");
      const mesh = isRelicOrDrift
        ? buildCaveRelicMesh(piece.itemId, "indoor")
        : clayFurniture(piece.plane);
      const point = interiorGridPoint(bounds, grid, piece.x, piece.y);
      mesh.position.copy(root.worldToLocal(point));
      if (piece.plane === "wall") {
        mesh.position.y = 0.9;
      } else if (isRelicOrDrift) {
        mesh.position.y = 0.08;
      }
      group.add(mesh);
    }
    root.add(group);
  }

  private addFurnitureHighlights(
    group: Group,
    root: Object3D,
    bounds: Box3,
    grid: InteriorGrid,
    world: SimWorld,
    buildingId: string,
    plane: FurniturePlane,
  ): void {
    for (let y = 0; y < grid.depth; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        const open =
          plane === "floor"
            ? world
                .furnitureIn(buildingId)
                .every((piece) => piece.plane !== "floor" || piece.x !== x || piece.y !== y)
            : world
                .furnitureIn(buildingId)
                .every((piece) => piece.plane !== "wall" || piece.x !== x || piece.y !== y);
        const exists = plane === "floor" ? floorExists(grid, x, y) : wallSide(grid, x, y) !== null;
        if (!exists || !open) {
          continue;
        }
        const marker = new Mesh(
          new PlaneGeometry(0.34, 0.34),
          new MeshStandardMaterial({
            color: "#F3D48A",
            roughness: 1,
            transparent: true,
            opacity: 0.55,
          }),
        );
        marker.rotation.x = -Math.PI / 2;
        const point = interiorGridPoint(bounds, grid, x, y);
        marker.position.copy(root.worldToLocal(point));
        marker.position.y = plane === "wall" ? 0.9 : 0.08;
        group.add(marker);
      }
    }
  }
}
