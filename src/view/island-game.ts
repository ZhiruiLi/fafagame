import {
  ACESFilmicToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  Ray,
  SRGBColorSpace,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Object3D,
  type ShaderMaterial,
} from "three";
import type { PlatformApi, SmokeMode } from "../platform/platform-api.js";
import {
  RejectReason,
  RodGiftState,
  SimWorld,
  Terrain,
  findBehavior,
  formatText,
  sameCell,
  type Cell,
  type BuildingKind,
  type CommandResult,
  type ContentBundle,
} from "../sim/index.js";
import type { AssetCache } from "./asset-cache.js";
import { addClayBall, addClayCapsule } from "./clay-kit.js";
import { boxFromCenter, resolveCircleMove, type BoxCollider2D } from "./collision.js";
import { PALETTE } from "./palette.js";
import { FarmerView, PropFactory, type ClipPlayer } from "./props.js";
import {
  createClayMaterial,
  createWaterMaterial,
  setClayColor,
  setWaterTime,
  sunDirectionFromGodotDegrees,
} from "./shaders.js";
import {
  RoomInterior,
  animalKey,
  crossedIntoDoor,
  doorWorld,
  footprintBlockers,
  interiorKey,
  placeShell,
  placeStretch,
  shellKey,
  tintGhost,
} from "./building-scene.js";
import { TentInterior } from "./tent-interior.js";
import { HudCue } from "./ui/hud-view.js";
import { IconKind, resolveItemIcon, type IconRef } from "./ui/ui-icon.js";
import { UiRoot, type ShadeVisualState } from "./ui/ui-root.js";
import { UI_COLORS } from "./ui/ui-theme.js";
import type { WorldBadgeSpec } from "./ui/world-indicator-layer.js";

const PLAYER_RADIUS = 0.28;
const MOVE_SPEED = 3.4;
const CAMERA_ORTHO_SIZE = 9.0;
const CAMERA_PITCH_RAD = (-40 * Math.PI) / 180;

type FishPhase = "None" | "Wait" | "Bite";
type ShadePhase = "Idle" | "Out" | "Hold" | "In";

interface ClayParticle {
  readonly mesh: Mesh;
  vx: number;
  vy: number;
  vz: number;
  readonly life: number;
  age: number;
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rngRange(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}

function chebyshev(a: Cell, b: Cell): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function inReach(a: Cell, b: Cell): boolean {
  return chebyshev(a, b) <= 1;
}

function inMap(cell: Cell): boolean {
  return cell.x >= 0 && cell.x < SimWorld.width && cell.y >= 0 && cell.y < SimWorld.height;
}

function simToWorld(sx: number, sz: number): Vector3 {
  return new Vector3(sx, 0, SimWorld.height - sz);
}

function cellCenter(cell: Cell): Vector3 {
  return new Vector3(cell.x + 0.5, 0, SimWorld.height - cell.y - 0.5);
}

function worldToCell(wx: number, wz: number): Cell {
  return { x: Math.floor(wx), y: Math.floor(SimWorld.height - wz) };
}

function fishBobberHome(): Vector3 {
  const base = cellCenter(SimWorld.fishingCell);
  return new Vector3(base.x, 0.035, base.z + 0.86);
}

export class IslandGame {
  private readonly platform: PlatformApi;
  private readonly assets: AssetCache;
  private readonly content: ContentBundle;
  private readonly props: PropFactory;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-8, 8, 4.5, -4.5, 0.5, 160);
  private readonly ui: UiRoot;

  private readonly outdoors = new Group();
  private readonly dynamicGroup = new Group();
  private readonly fxRoot = new Group();
  private readonly interior: TentInterior;
  private readonly playerNode = new Group();
  private readonly selectionFrame: Group;
  private readonly selectionMat: ShaderMaterial;
  private readonly bobber: Object3D;
  private readonly biteAlert = new Group();
  private readonly waterMat: ShaderMaterial;

  private farmer: FarmerView | null = null;
  private merchantClip: ClipPlayer | null = null;
  private simWorld: SimWorld | null = null;
  private playing = false;

  private readonly outdoorStaticColliders: BoxCollider2D[] = [];
  private siteColliders: BoxCollider2D[] = [];
  private readonly rooms = new Map<string, RoomInterior>();
  private placement: {
    readonly kind: BuildingKind;
    readonly relocateId: string | null;
    readonly debug: boolean;
  } | null = null;
  private ghost: Object3D | null = null;
  private ghostKind: BuildingKind | null = null;
  private ghostCell: Cell | null = null;
  private ghostLegal = false;
  private doorArmed = true;
  private boatCollider: BoxCollider2D | null = null;
  private readonly particles: ClayParticle[] = [];
  private readonly badges: WorldBadgeSpec[] = [];
  private readonly pressedKeys = new Set<string>();
  private readonly rng = createMulberry32(90125);

  private shadePhase: ShadePhase = "Idle";
  private shadeTime = 0;
  private shadeAction: (() => void) | null = null;
  private shadeHold: string | null = null;
  private shadeAlpha = 0;
  private shadeShowLabel = false;

  private fishPhase: FishPhase = "None";
  private fishTime = 0;
  private fishWait = 2;
  private splashCooldown = 0;

  private seenRevision = -1;
  private merchantShown = false;
  private seenIndoors = false;
  private seenLocation = "outdoors";
  private autoDialogueId: string | null = null;
  private merchantTalkId: string | null = null;
  private openShopAfterDialogue = false;

  private mouseActive = false;
  private pointerVpX = -9999;
  private pointerVpY = -9999;
  private frames = 0;
  private smokeMode: SmokeMode = "none";
  private rafHandle = 0;
  private lastTickMs = 0;
  private lastClockSec = 0;
  private unsubscribeInput: (() => void) | null = null;
  private unsubscribePageHide: (() => void) | null = null;
  private persistedRevision = -1;
  private persistedMinute = -1;
  private persistedPoseX = 0;
  private persistedPoseZ = 0;
  private persistedPoseYaw = 0;
  private hasPersistedSnapshot = false;
  private lastPosePersistMs = 0;
  private autosaveNoticeShown = false;

  constructor(platform: PlatformApi, assets: AssetCache, content: ContentBundle) {
    this.platform = platform;
    this.assets = assets;
    this.content = content;
    this.props = new PropFactory(assets);
    this.interior = new TentInterior(this.props.model("tentInterior"));

    this.renderer = new WebGLRenderer({
      canvas: platform.mainCanvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.72;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.autoClear = false;

    this.scene.background = new Color("#B7D4E4");
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.set(CAMERA_PITCH_RAD, 0, 0);

    const frame = PropFactory.createSelectionFrame("#FFE89E");
    this.selectionFrame = frame.node;
    this.selectionMat = frame.material;
    this.selectionFrame.visible = false;

    this.waterMat = createWaterMaterial();
    this.bobber = this.props.model("fxBobber");
    this.bobber.visible = false;

    addClayCapsule(this.biteAlert, 0.04, 0.18, PALETTE.berry, { x: 0, y: 0.42, z: 0 });
    addClayBall(this.biteAlert, 0.045, PALETTE.berry, { x: 0, y: 0.24, z: 0 });
    this.biteAlert.visible = false;

    this.ui = new UiRoot(
      platform,
      assets,
      {
        onSelectSlot: (slot) => {
          this.selectSlot(slot);
        },
        onQuickUseSlot: (slot) => {
          this.onHotbarQuickUse(slot);
        },
        onHandSlotClicked: () => {
          this.onHandSlotClicked();
        },
        onBagRequested: () => {
          if (this.simWorld !== null) {
            this.ui.toggleBag(this.simWorld);
          }
        },
      },
      {
        onSelectSlot: (slot) => {
          this.selectSlot(slot);
        },
        onMoveSlot: (from, to) => {
          this.onMoveSlot(from, to);
        },
        onMoveOne: (from, to) => {
          this.onMoveOne(from, to);
        },
        onQuickMove: (slot) => {
          this.onQuickMove(slot);
        },
        onSortBag: () => {
          this.onSortBag();
        },
        onEatSlot: (slot) => {
          this.onEatSlot(slot);
        },
        onEquipPackSlot: (slot) => {
          this.onEquipPackSlot(slot);
        },
        onUnequipPack: () => {
          this.onUnequipPack();
        },
        onBuy: (itemId) => {
          this.onBuyItem(itemId);
        },
        onSell: (itemId, count) => {
          this.onSellItem(itemId, count);
        },
        onBuild: (kind) => {
          this.ui.modals.close();
          this.placement = { kind, relocateId: null, debug: false };
        },
        onCancelBuild: (id) => {
          const result = this.simWorld?.cancelBuilding(id);
          if (result !== undefined && !result.ok) {
            this.showFailure(result.reason);
          }
        },
        onMoveBuild: (id) => {
          const site = this.simWorld?.buildings.find((entry) => entry.id === id);
          if (site === undefined) {
            return;
          }
          this.ui.modals.close();
          this.placement = { kind: site.kind, relocateId: id, debug: false };
        },
      },
    );
    this.ui.setOnDialogueFinished(() => {
      this.onDialogueFinished();
    });
  }

  public get world(): SimWorld | null {
    return this.playing ? this.simWorld : null;
  }

  public start(): void {
    const launch = this.platform.getLaunchOptions();
    this.smokeMode = launch.smokeMode;
    this.handleResize();

    this.unsubscribePageHide = this.platform.subscribePageHide(() => {
      this.persistProgress(true);
    });
    this.unsubscribeInput = this.platform.subscribeInput({
      onKeyDown: (code, repeat) => {
        this.onKeyDown(code, repeat);
      },
      onKeyUp: (code) => {
        this.pressedKeys.delete(code);
      },
      onPointerMove: (x, y) => {
        this.mouseActive = true;
        this.pointerVpX = x;
        this.pointerVpY = y;
        this.ui.onPointerMove(x, y);
      },
      onPointerDown: (x, y, button, shiftKey) => {
        this.mouseActive = true;
        this.pointerVpX = x;
        this.pointerVpY = y;
        const consumed = this.ui.onPointerDown(x, y, button, shiftKey);
        if (!consumed && this.playing && !this.ui.isBlockingWorld && this.placement !== null) {
          if (button === 2) {
            this.placement = null;
          } else if (button === 0) {
            this.confirmPlacement();
          }
        } else if (!consumed && button === 0 && this.playing && !this.ui.isBlockingWorld) {
          this.use(false);
        }
      },
      onPointerUp: () => {
        this.ui.onPointerUp();
      },
      onWheel: (deltaY) => {
        if (this.ui.onWheel(deltaY)) {
          return;
        }
        if (this.playing && !this.ui.isBlockingWorld && this.simWorld !== null) {
          if (deltaY < 0) {
            this.selectSlot(this.simWorld.selectedSlot - 1);
          } else if (deltaY > 0) {
            this.selectSlot(this.simWorld.selectedSlot + 1);
          }
        }
      },
      onResize: () => {
        this.handleResize();
      },
      onBlur: () => {
        this.pressedKeys.clear();
        this.ui.onPointerUp();
      },
    });

    if (launch.welcomeMode && this.smokeMode === "none") {
      this.ui.welcome.present(
        this.content.text.welcome,
        this.platform.hasSave(),
        () => {
          this.continueGame();
        },
        () => {
          this.startNewGame();
        },
      );
    } else {
      const result =
        this.smokeMode === "none" && this.platform.hasSave()
          ? SimWorld.tryLoad(this.platform.saveStorage, this.content)
          : { world: SimWorld.createNew(this.content), loadFailed: false };
      this.beginPlay(result.world, result.loadFailed);
    }

    this.lastTickMs = this.platform.nowMs();
    const tick = (nowMs: number): void => {
      const rawDelta = (nowMs - this.lastTickMs) / 1000;
      this.lastTickMs = nowMs;
      const deltaSec = Math.min(0.1, Math.max(0, rawDelta));
      const nowSec = nowMs / 1000;
      this.step(deltaSec, nowSec);
      this.rafHandle = this.platform.requestFrame(tick);
    };
    this.rafHandle = this.platform.requestFrame(tick);
  }

  public dispose(): void {
    this.persistProgress(true);
    this.platform.cancelFrame(this.rafHandle);
    this.unsubscribeInput?.();
    this.unsubscribeInput = null;
    this.unsubscribePageHide?.();
    this.unsubscribePageHide = null;
    this.renderer.dispose();
  }

  private continueGame(): void {
    const result = this.platform.hasSave()
      ? SimWorld.tryLoad(this.platform.saveStorage, this.content)
      : { world: SimWorld.createNew(this.content), loadFailed: false };
    this.beginPlay(result.world, result.loadFailed);
  }

  private startNewGame(): void {
    if (!this.platform.clearSave()) {
      return;
    }
    this.beginPlay(SimWorld.createNew(this.content), false);
  }

  private beginPlay(world: SimWorld, loadFailed: boolean): void {
    if (this.playing) {
      return;
    }
    this.ui.welcome.close();
    this.simWorld = world;
    world.bindSaveStorage(this.smokeMode === "none" ? this.platform.saveStorage : null);
    this.playing = true;

    this.buildAtmosphere();
    this.outdoors.name = "Outdoors";
    this.scene.add(this.outdoors);
    this.buildGround();
    this.buildBlockers();
    this.buildTrees();
    this.buildFarmStructures();

    this.dynamicGroup.name = "Dynamic";
    this.scene.add(this.dynamicGroup);
    this.fxRoot.name = "Effects";
    this.scene.add(this.fxRoot);

    this.scene.add(this.selectionFrame);
    this.scene.add(this.bobber);
    this.scene.add(this.biteAlert);

    this.farmer = new FarmerView(this.props, this.assets, world.catalog);
    this.playerNode.add(this.farmer.root);
    const initialPos = simToWorld(world.pose.x, world.pose.z);
    this.playerNode.position.copy(initialPos);
    this.playerNode.rotation.set(0, world.pose.yaw, 0);
    this.scene.add(this.playerNode);

    this.scene.add(this.interior.root);
    this.seenLocation = world.location;
    this.seenIndoors = world.indoors;
    if (world.indoors) {
      this.playerNode.position.copy(this.interior.bedStand);
      this.applyIndoorVisibility();
    }

    this.followCamera();
    this.presentAutoDialogue();

    if (loadFailed) {
      this.ui.toasts.push(world.text.loadFailed, IconKind.Alert, UI_COLORS.berry);
    }

    this.refreshDynamic();
    this.showHeldTool();
  }

  private step(deltaSec: number, nowSec: number): void {
    this.lastClockSec = nowSec;
    setWaterTime(this.waterMat, nowSec);

    if (!this.playing || this.simWorld === null || this.farmer === null) {
      this.frames += 1;
      this.renderScene(deltaSec, nowSec);
      return;
    }

    const world = this.simWorld;
    this.frames += 1;

    if (this.smokeMode === "none") {
      this.presentAutoDialogue();
    } else {
      this.runSmokeStep();
    }

    const blocking = this.ui.isBlockingWorld;
    let moving = false;
    if (!blocking && this.fishPhase === "None") {
      moving = this.move(deltaSec);
    }

    this.syncPoseToSim();
    if (!blocking) {
      const dayBefore = world.day;
      const tick = world.advanceClock(deltaSec);
      if (!tick.ok) {
        this.showFailure(tick.reason);
      } else if (world.day > dayBefore) {
        this.beginWake(false);
      }
    }

    this.tickDoor();
    this.updateGhost(world);
    this.tickShade(deltaSec);
    this.tickFish(deltaSec);
    this.tickParticles(deltaSec);
    this.followCamera();
    this.updateWorldIndicators(nowSec);

    if (
      (world.indoors !== this.seenIndoors || world.location !== this.seenLocation) &&
      this.shadePhase === "Idle"
    ) {
      this.placeForLocation(world.location);
    }

    if (world.revision !== this.seenRevision || this.merchantShown !== world.merchantPresent) {
      this.refreshDynamic();
      this.ui.modals.refreshActive(world);
    }

    this.persistProgress(false);

    this.farmer.updateMotion(deltaSec, this.fishPhase !== "None", moving);
    if (this.merchantClip !== null) {
      const clip = this.ui.isDialogueOpen ? "talk" : "idle";
      if (this.merchantClip.currentAnimation !== clip) {
        this.merchantClip.play(clip, 0.1, true);
      }
      this.merchantClip.update(deltaSec);
    }

    this.showHeldTool();
    this.renderScene(deltaSec, nowSec);
  }

  private renderScene(deltaSec: number, nowSec: number): void {
    const shadeState: ShadeVisualState = {
      alpha: this.shadeAlpha,
      text: this.shadeShowLabel ? this.shadeHold : null,
    };
    this.ui.renderFrame(
      this.playing ? this.simWorld : null,
      this.playing ? this.camera : null,
      this.badges,
      shadeState,
      deltaSec,
      nowSec,
    );

    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.ui.hudScene, this.ui.hudCamera);
  }

  private handleResize(): void {
    const metrics = this.platform.getViewportMetrics();
    this.renderer.setPixelRatio(metrics.devicePixelRatio);
    this.renderer.setSize(metrics.width, metrics.height, false);

    const aspect = metrics.width / Math.max(1, metrics.height);
    const halfH = CAMERA_ORTHO_SIZE * 0.5;
    const halfW = halfH * aspect;
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();

    this.ui.resize(metrics.width, metrics.height, metrics.devicePixelRatio);
  }

  private onKeyDown(code: string, repeat: boolean): void {
    this.pressedKeys.add(code);
    if (!this.playing || this.simWorld === null || repeat) {
      if (this.ui.welcome.isOpen && code === "Escape" && !repeat) {
        this.ui.handleEscape();
      }
      return;
    }

    if (code === "Escape") {
      if (this.placement !== null) {
        this.placement = null;
        return;
      }
      this.ui.handleEscape();
      return;
    }
    if (code === "KeyI" && !this.ui.isDialogueOpen) {
      this.ui.toggleBag(this.simWorld);
      return;
    }
    if ((code === "Space" || code === "Enter") && this.ui.isDialogueOpen) {
      this.ui.advanceDialogue();
      return;
    }
    if (code === "Space" && !this.ui.isBlockingWorld) {
      this.use(true);
      return;
    }
    if (!this.ui.isBlockingWorld && code.startsWith("Digit")) {
      const digit = Number.parseInt(code.slice(5), 10);
      if (digit >= 1 && digit <= 9) {
        this.selectSlot(digit - 1);
      }
    }
  }

  private move(deltaSec: number): boolean {
    if (this.shadePhase !== "Idle" || this.simWorld === null) {
      return false;
    }

    let ix = 0;
    let iz = 0;
    if (this.pressedKeys.has("KeyW") || this.pressedKeys.has("ArrowUp")) iz -= 1;
    if (this.pressedKeys.has("KeyS") || this.pressedKeys.has("ArrowDown")) iz += 1;
    if (this.pressedKeys.has("KeyD") || this.pressedKeys.has("ArrowRight")) ix += 1;
    if (this.pressedKeys.has("KeyA") || this.pressedKeys.has("ArrowLeft")) ix -= 1;

    if (ix === 0 && iz === 0) {
      return false;
    }

    const len = Math.hypot(ix, iz);
    const nx = ix / len;
    const nz = iz / len;

    const colliders = this.activeColliders();
    const resolved = resolveCircleMove(
      this.playerNode.position.x,
      this.playerNode.position.z,
      nx * MOVE_SPEED * deltaSec,
      nz * MOVE_SPEED * deltaSec,
      PLAYER_RADIUS,
      colliders,
    );

    const moved =
      Math.hypot(resolved.x - this.playerNode.position.x, resolved.z - this.playerNode.position.z) >
      0.0005;

    this.playerNode.position.x = resolved.x;
    this.playerNode.position.z = resolved.z;
    this.playerNode.rotation.set(0, Math.atan2(nx, nz), 0);

    const hovered = this.tryMouseCell();
    if (hovered !== null && !inReach(this.playerCell(), hovered)) {
      this.mouseActive = false;
    }
    return moved;
  }

  private activeColliders(): readonly BoxCollider2D[] {
    const location = this.simWorld?.location ?? "outdoors";
    if (location === "tent") {
      return this.interior.colliders;
    }
    if (location !== "outdoors") {
      return this.rooms.get(location)?.colliders ?? [];
    }
    if (this.boatCollider === null) {
      return [...this.outdoorStaticColliders, ...this.siteColliders];
    }
    return [...this.outdoorStaticColliders, ...this.siteColliders, this.boatCollider];
  }

  private selectSlot(slot: number): void {
    const world = this.simWorld;
    if (world === null) {
      return;
    }
    const count = Math.max(1, world.hotbarSlots);
    const index = ((slot % count) + count) % count;
    world.selectSlot(index);
    this.showHeldTool();
    this.ui.modals.refreshActive(world);
  }

  private onHandSlotClicked(): void {
    const world = this.simWorld;
    if (world === null) {
      return;
    }
    if (world.heldStack !== null) {
      for (let i = 0; i < world.hotbarSlots; i += 1) {
        if (world.bag.slot(i) === null) {
          this.selectSlot(i);
          return;
        }
      }
      return;
    }
    for (let i = 0; i < world.hotbarSlots; i += 1) {
      if (world.bag.slot(i) !== null) {
        this.selectSlot(i);
        return;
      }
    }
  }

  private onHotbarQuickUse(slot: number): void {
    const world = this.simWorld;
    if (world === null) {
      return;
    }
    this.selectSlot(slot);
    const stack = world.bag.slot(slot);
    if (stack === null) {
      return;
    }
    const def = world.catalog.find(stack.id);
    if (def === null) {
      return;
    }
    if (findBehavior(def, "food") !== null) {
      if (world.stamina >= world.staminaMax) {
        this.ui.hud.cue(HudCue.Stamina, false, true, this.lastClockSec);
        return;
      }
      this.onEatSlot(slot);
      return;
    }
    if (findBehavior(def, "backpack") !== null) {
      this.onEquipPackSlot(slot);
    }
  }

  private onMoveSlot(from: number, to: number): void {
    const world = this.simWorld;
    if (world === null) return;
    world.moveSlot(from, to);
    this.showHeldTool();
    this.ui.modals.refreshActive(world);
  }

  private onMoveOne(from: number, to: number): void {
    const world = this.simWorld;
    if (world === null) return;
    world.moveOneFromSlot(from, to);
    this.showHeldTool();
    this.ui.modals.refreshActive(world);
  }

  private onQuickMove(slot: number): void {
    const world = this.simWorld;
    if (world === null) return;
    world.quickMoveSlot(slot);
    this.showHeldTool();
    this.ui.modals.refreshActive(world);
  }

  private onSortBag(): void {
    const world = this.simWorld;
    if (world === null) return;
    world.sortBag();
    this.showHeldTool();
    this.ui.modals.refreshActive(world);
  }

  private onEquipPackSlot(slot: number): void {
    const world = this.simWorld;
    if (world === null) return;
    const res = world.equipPackSlot(slot);
    if (!res.ok) {
      this.showFailure(res.reason);
      this.ui.modals.cuePackSlotDenied(this.lastClockSec);
    }
    this.showHeldTool();
    this.ui.modals.refreshActive(world);
  }

  private onUnequipPack(): void {
    const world = this.simWorld;
    if (world === null) return;
    const res = world.unequipPack();
    if (!res.ok) {
      this.showFailure(res.reason);
      this.ui.modals.cuePackSlotDenied(this.lastClockSec);
      if (res.reason === RejectReason.InventoryFull) {
        this.ui.toasts.push(world.text.prompts.packUnequipBlocked, IconKind.Bag, UI_COLORS.berry);
      }
    }
    this.showHeldTool();
    this.ui.modals.refreshActive(world);
  }

  private onBuyItem(itemId: string): void {
    const world = this.simWorld;
    if (world === null) return;
    const res = world.buy(itemId, 1);
    if (!res.ok) {
      this.showFailure(res.reason);
    }
    this.ui.modals.refreshActive(world);
  }

  private onSellItem(itemId: string, count: number): void {
    const world = this.simWorld;
    if (world === null) return;
    const res = world.sell(itemId, count);
    if (!res.ok) {
      this.showFailure(res.reason);
    }
    this.ui.modals.refreshActive(world);
  }

  private onEatSlot(slot: number): void {
    const world = this.simWorld;
    if (world === null) return;
    const res = world.eatSlot(slot);
    if (res.ok) {
      const origin = this.playerNode.position.clone().add(new Vector3(0, 0.8, 0));
      this.spawnBurst(origin, PALETTE.leafLight, 6);
    } else {
      this.showFailure(res.reason);
    }
    this.ui.modals.refreshActive(world);
  }

  private showHeldTool(): void {
    if (this.farmer === null || this.simWorld === null) return;
    this.farmer.showHeld(
      this.simWorld.heldDef?.id ?? null,
      this.simWorld.equippedPackId !== null && this.simWorld.equippedPackId.length > 0,
    );
  }

  private heldAction(): string {
    const world = this.simWorld;
    if (world === null) return "";
    const stack = world.bag.slot(world.selectedSlot);
    if (stack === null) return "";
    const def = world.catalog.find(stack.id);
    if (def === null) return "";
    return findBehavior(def, "tool")?.action ?? "";
  }

  private holdingSeed(): boolean {
    const world = this.simWorld;
    if (world === null) return false;
    const stack = world.bag.slot(world.selectedSlot);
    if (stack === null) return false;
    const def = world.catalog.find(stack.id);
    return def !== null && findBehavior(def, "seed") !== null;
  }

  private use(fromKeyboard: boolean): void {
    if (this.ui.isBlockingWorld || this.simWorld === null) {
      return;
    }
    if (this.fishPhase === "Bite") {
      this.finishFish(true);
      return;
    }
    if (this.fishPhase !== "None") {
      return;
    }
    if (this.shadePhase !== "Idle") {
      return;
    }
    if (this.simWorld.indoors) {
      this.useInside();
      return;
    }

    const playerCell = this.playerCell();
    const mouseCell = this.tryMouseCell();
    let target: Cell;
    if (fromKeyboard) {
      target =
        mouseCell !== null && inReach(playerCell, mouseCell)
          ? mouseCell
          : this.facingCell(playerCell);
    } else {
      if (mouseCell === null) return;
      if (!inReach(playerCell, mouseCell)) {
        this.faceCell(mouseCell);
        return;
      }
      target = mouseCell;
    }

    this.performOnCell(playerCell, target);
  }

  private performOnCell(playerCell: Cell, cell: Cell): void {
    const world = this.simWorld;
    if (world === null) return;
    const prevDay = world.day;

    if (!sameCell(cell, playerCell)) {
      this.faceCell(cell);
    }

    if (sameCell(cell, SimWorld.boatCell) && world.merchantPresent) {
      this.triggerSwing();
      const talk = world.talk(cell);
      if (talk.ok && talk.lines.length > 0) {
        this.autoDialogueId = null;
        this.merchantTalkId = talk.talkId;
        this.openShopAfterDialogue = talk.openShop;
        this.ui.startDialogue(world.text.prompts.merchantName, talk.lines, world.text.continue);
      } else if (!talk.ok) {
        this.showFailure(talk.reason);
      }
      return;
    }

    const terrain = world.terrainAt(cell);
    if (terrain === Terrain.Bush) {
      this.triggerSwing();
      if (!world.fruitReady(cell)) {
        return;
      }
      const forage = world.forage(cell);
      if (forage.ok) {
        this.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.35, 0)), PALETTE.berry, 6);
        this.checkRollover(prevDay, forage);
      } else {
        this.showFailure(forage.reason);
      }
      return;
    }

    if (world.isMature(cell)) {
      this.triggerSwing();
      const harvest = world.harvest(cell);
      if (harvest.ok) {
        this.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.25, 0)), PALETTE.clay, 8);
        this.checkRollover(prevDay, harvest);
      } else {
        this.showFailure(harvest.reason);
      }
      return;
    }

    if (terrain === Terrain.Pond && this.heldAction() === "water") {
      this.triggerSwing();
      const refill = world.refillCan(cell);
      if (refill.ok) {
        this.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.2, 0)), PALETTE.sea, 8);
      } else {
        this.showFailure(refill.reason);
      }
      return;
    }

    if (terrain === Terrain.Shipping) {
      this.triggerSwing();
      const shipped = world.shipHeld(cell);
      if (shipped.ok) {
        this.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.3, 0)), PALETTE.clay, 6);
      } else {
        this.showFailure(shipped.reason);
      }
      return;
    }

    if (terrain === Terrain.Soil || terrain === Terrain.Greenhouse) {
      if (this.tryPlaceSprinkler(cell, prevDay)) {
        return;
      }
      if (this.handleSoilAction(cell, prevDay)) {
        return;
      }
    }

    if (terrain === Terrain.Fishing || terrain === Terrain.Water) {
      if (this.heldAction() === "fish") {
        let fishTarget = cell;
        if (terrain === Terrain.Water) {
          if (inReach(playerCell, SimWorld.fishingCell)) {
            fishTarget = SimWorld.fishingCell;
          } else {
            return;
          }
        }
        this.faceCell(fishTarget);
        const cast = world.beginFishing(fishTarget);
        if (cast.ok && world.isFishing) {
          this.farmer?.playAction("fish_cast");
          this.startFish();
          this.spawnBurst(fishBobberHome(), PALETTE.sea, 6);
        } else if (cast.fainted || world.day > prevDay) {
          this.beginWake(cast.firstFaint);
        } else if (!cast.ok) {
          this.showFailure(cast.reason);
        }
        return;
      }
    }

    if (this.tryUseHeldItemInWorld()) {
      return;
    }

    this.triggerSwing();
  }

  private tryUseHeldItemInWorld(): boolean {
    const world = this.simWorld;
    if (world === null) return false;
    const def = world.heldDef;
    if (def === null) return false;

    if (findBehavior(def, "food") !== null) {
      if (world.stamina >= world.staminaMax) {
        this.ui.hud.cue(HudCue.Stamina, false, true, this.lastClockSec);
        return true;
      }
      this.onEatSlot(world.selectedSlot);
      return true;
    }
    if (findBehavior(def, "backpack") !== null) {
      this.onEquipPackSlot(world.selectedSlot);
      return true;
    }
    return false;
  }

  private handleSoilAction(cell: Cell, prevDay: number): boolean {
    const world = this.simWorld;
    if (world === null) return false;
    const action = this.heldAction();

    if (action === "till" && !world.isTilled(cell)) {
      this.triggerSwing();
      const till = world.till(cell);
      if (till.ok) {
        this.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.12, 0)), PALETTE.dirt, 7);
        this.checkRollover(prevDay, till);
      } else {
        this.showFailure(till.reason);
      }
      return true;
    }

    if (this.holdingSeed() && world.isTilled(cell) && !world.hasCrop(cell)) {
      this.plantSeedOnCell(cell, prevDay);
      return true;
    }

    if (action === "water") {
      if (!world.isTilled(cell) || world.isWatered(cell)) {
        return true;
      }
      this.triggerSwing();
      const water = world.water(cell);
      if (water.ok) {
        this.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.16, 0)), PALETTE.sea, 8);
        this.checkRollover(prevDay, water);
      } else {
        this.showFailure(water.reason);
      }
      return true;
    }

    return false;
  }

  private tryPlaceSprinkler(cell: Cell, prevDay: number): boolean {
    const world = this.simWorld;
    if (world === null) return false;
    const held = world.heldDef;
    const place = held === null ? null : findBehavior(held, "placeable");
    if (place === null) {
      return false;
    }
    if (place.kind !== "sprinkler") {
      return false;
    }
    this.triggerSwing();
    const placed = world.placeSprinkler(cell);
    if (placed.ok) {
      this.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.2, 0)), PALETTE.sea, 6);
      this.checkRollover(prevDay, placed);
    } else {
      this.showFailure(placed.reason);
    }
    return true;
  }

  private plantSeedOnCell(cell: Cell, prevDay: number): void {
    const world = this.simWorld;
    if (world === null) return;
    this.triggerSwing();
    const plant = world.plant(cell);
    if (plant.ok) {
      this.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.16, 0)), PALETTE.leafLight, 6);
      this.checkRollover(prevDay, plant);
    } else {
      this.showFailure(plant.reason);
    }
  }

  private placeForLocation(location: string): void {
    if (location === "tent") {
      this.playerNode.position.copy(this.interior.bedStand);
    } else if (location === "outdoors") {
      this.playerNode.position.copy(cellCenter(SimWorld.tentDoorFront));
    } else {
      const site = this.simWorld?.buildings.find((entry) => entry.id === location);
      if (site !== undefined) {
        this.playerNode.position.copy(this.ensureRoom(site.id, site.kind).spawn);
      }
    }
    this.playerNode.rotation.set(0, 0, 0);
    this.syncPoseToSim();
    this.applyIndoorVisibility();
  }

  public startDebugPlacement(kind: BuildingKind): void {
    this.placement = { kind, relocateId: null, debug: true };
  }

  private confirmPlacement(): void {
    const world = this.simWorld;
    const mode = this.placement;
    const cell = this.tryMouseCell();
    if (world === null || mode === null || cell === null) {
      return;
    }
    const result = mode.debug
      ? world.debug.placeBuilding(mode.kind, cell)
      : mode.relocateId !== null
        ? world.relocateBuilding(mode.relocateId, cell)
        : world.orderBuilding(mode.kind, cell);
    if (result.ok) {
      this.placement = null;
    } else {
      this.showFailure(result.reason);
    }
  }

  private tickDoor(): void {
    const world = this.simWorld;
    if (world === null || this.shadePhase !== "Idle" || this.ui.isBlockingWorld) {
      return;
    }
    const pos = this.playerNode.position;
    if (world.location === "outdoors") {
      const door = this.doorUnder(world, pos);
      if (door === null || !crossedIntoDoor(pos.x, pos.z, door.point)) {
        if (door === null) {
          this.doorArmed = true;
        }
        return;
      }
      if (!this.doorArmed) {
        return;
      }
      this.doorArmed = false;
      this.shadeThen(() => {
        const entered = world.enterBuilding(door.id);
        if (!entered.ok) {
          this.showFailure(entered.reason);
          return;
        }
        this.placeJustInside(door.id);
      });
      return;
    }
    const leaving = world.location;
    const outward =
      leaving === "tent"
        ? pos.z > this.interior.exitPoint.z + 0.22 &&
          Math.abs(pos.x - this.interior.exitPoint.x) < 0.55
        : (this.rooms.get(leaving)?.crossedOut(pos) ?? false);
    if (!outward) {
      this.doorArmed = true;
      return;
    }
    if (!this.doorArmed) {
      return;
    }
    this.doorArmed = false;
    this.shadeThen(() => {
      if (!world.exitBuilding().ok) {
        return;
      }
      this.placeOutside(leaving);
    });
  }

  private doorUnder(world: SimWorld, pos: Vector3): { id: string; point: Vector3 } | null {
    const tent = cellCenter(SimWorld.tentCell);
    if (Math.abs(pos.x - tent.x) < 0.34 && pos.z > tent.z - 0.45 && pos.z < tent.z + 0.48) {
      return { id: "tent", point: tent };
    }
    for (const site of world.buildings) {
      if (site.stage !== "built") {
        continue;
      }
      const def = this.content.buildings.find((entry) => entry.id === site.kind);
      if (def === undefined) {
        continue;
      }
      const point = doorWorld(def, site.anchor);
      if (Math.abs(pos.x - point.x) < 0.34 && pos.z > point.z - 0.45 && pos.z < point.z + 0.48) {
        return { id: site.id, point };
      }
    }
    return null;
  }

  private placeJustInside(id: string): void {
    if (id === "tent") {
      this.playerNode.position.copy(this.interior.spawn);
    } else {
      const site = this.simWorld?.buildings.find((entry) => entry.id === id);
      if (site !== undefined) {
        this.playerNode.position.copy(this.ensureRoom(site.id, site.kind).spawn);
      }
    }
    this.playerNode.rotation.set(0, Math.PI, 0);
    this.syncPoseToSim();
    this.applyIndoorVisibility();
  }

  private placeOutside(location: string): void {
    if (location === "tent") {
      this.playerNode.position.copy(cellCenter(SimWorld.tentDoorFront));
    } else {
      const site = this.simWorld?.buildings.find((entry) => entry.id === location);
      const def = this.content.buildings.find((entry) => entry.id === site?.kind);
      if (site !== undefined && def !== undefined) {
        const door = doorWorld(def, site.anchor);
        this.playerNode.position.set(door.x, 0, door.z - 1);
      }
    }
    this.playerNode.rotation.set(0, 0, 0);
    this.syncPoseToSim();
    this.applyIndoorVisibility();
  }

  private ensureRoom(id: string, kind: BuildingKind): RoomInterior {
    const existing = this.rooms.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const room = new RoomInterior(
      this.props.model(interiorKey(kind)),
      new Vector3(80 + (this.rooms.size + 1) * 24, 0, 40),
    );
    room.root.visible = false;
    this.scene.add(room.root);
    this.rooms.set(id, room);
    return room;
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
        this.fillRoom(world, site.id, this.ensureRoom(site.id, site.kind));
      } else {
        placeStretch(model, def, site.anchor);
      }
      this.dynamicGroup.add(model);
      this.siteColliders.push(...footprintBlockers(def, site.anchor, site.stage === "built"));
    }
    for (const id of [...this.rooms.keys()]) {
      if (live.has(id)) {
        continue;
      }
      this.rooms.get(id)?.root.removeFromParent();
      this.rooms.delete(id);
    }
  }

  private updateGhost(world: SimWorld): void {
    const mode = this.placement;
    const cell = mode === null ? null : this.tryMouseCell();
    if (mode === null || cell === null) {
      this.ghost?.removeFromParent();
      this.ghost = null;
      this.ghostKind = null;
      this.ghostCell = null;
      return;
    }
    const def = this.content.buildings.find((entry) => entry.id === mode.kind);
    if (def === undefined) {
      return;
    }
    if (this.ghost === null || this.ghostKind !== mode.kind) {
      this.ghost?.removeFromParent();
      this.ghost = this.props.model("propGhost");
      this.scene.add(this.ghost);
      this.ghostKind = mode.kind;
      this.ghostCell = null;
    }
    const legal = world.canSite(def.id, cell, mode.relocateId);
    const moved = this.ghostCell?.x !== cell.x || this.ghostCell.y !== cell.y;
    if (moved || this.ghostLegal !== legal) {
      placeStretch(this.ghost, def, cell);
      tintGhost(this.ghost, legal);
      this.ghostCell = { x: cell.x, y: cell.y };
      this.ghostLegal = legal;
    }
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

  private finishInterior(result: CommandResult): void {
    if (!result.ok) {
      this.showFailure(result.reason);
    }
  }

  private trySleepInBed(): void {
    const world = this.simWorld;
    if (world === null) return;
    this.syncPoseToSim();
    const sleep = world.sleep();
    if (sleep.ok) {
      this.beginWake(false);
    } else {
      this.showFailure(sleep.reason);
    }
  }

  private useInside(): void {
    const world = this.simWorld;
    if (world === null) return;
    const pos = this.playerNode.position;
    if (world.location === "tent") {
      if (TentInterior.near(pos, this.interior.bedStand)) {
        this.trySleepInBed();
      }
      return;
    }
    const room = this.rooms.get(world.location);
    if (room === undefined) return;
    if (room.trough !== null && TentInterior.near(pos, room.trough)) {
      this.finishInterior(world.useInteriorCell({ x: 0, y: 0 }));
      return;
    }
    let nearest = room.plots[0];
    let best = Number.POSITIVE_INFINITY;
    for (const plot of room.plots) {
      const dx = pos.x - plot.point.x;
      const dz = pos.z - plot.point.z;
      const dist = dx * dx + dz * dz;
      if (dist < best) {
        best = dist;
        nearest = plot;
      }
    }
    if (nearest !== undefined && best < 0.8) {
      this.finishInterior(world.useInteriorCell(nearest.cell));
      return;
    }
    const residents = world.animalsAt(world.location);
    residents.forEach((_animal, index) => {
      const spot = room.spawn.clone().add(new Vector3((index - 1.5) * 0.7, 0, -0.2));
      if (TentInterior.near(pos, spot)) {
        this.finishInterior(world.useInteriorCell({ x: index, y: 1 }));
      }
    });
  }

  private checkRollover(prevDay: number, result: CommandResult): void {
    if (this.simWorld === null) return;
    if (result.fainted || this.simWorld.day > prevDay) {
      this.beginWake(result.firstFaint);
    }
  }

  private beginWake(firstFaint: boolean): void {
    const world = this.simWorld;
    if (world === null || this.shadePhase !== "Idle") return;
    this.shadeThen(
      () => {
        this.playerNode.position.copy(this.interior.bedStand);
        this.playerNode.rotation.set(0, 0, 0);
        this.syncPoseToSim();
        this.applyIndoorVisibility();
        this.spawnBurst(this.playerNode.position.clone().add(new Vector3(0, 0.7, 0)), "#FFF1C9", 8);
      },
      firstFaint ? world.text.faintHint : null,
    );
  }

  private applyIndoorVisibility(): void {
    const location = this.simWorld?.location ?? "outdoors";
    const inside = location !== "outdoors";
    this.seenLocation = location;
    this.seenIndoors = inside;
    this.outdoors.visible = !inside;
    this.dynamicGroup.visible = !inside;
    this.interior.root.visible = location === "tent";
    for (const [id, room] of this.rooms) {
      room.root.visible = id === location;
    }
    if (inside) {
      this.selectionFrame.visible = false;
    }
  }

  private shadeThen(atBlack: () => void, hold: string | null = null): void {
    this.shadeAction = atBlack;
    this.shadeHold = hold;
    this.shadeShowLabel = false;
    this.shadeAlpha = 0;
    this.shadePhase = "Out";
    this.shadeTime = 0;
  }

  private tickShade(deltaSec: number): void {
    if (this.shadePhase === "Idle") {
      return;
    }
    this.shadeTime += deltaSec;
    const fade = 0.28;

    if (this.shadePhase === "Out") {
      const alpha = Math.min(1, Math.max(0, this.shadeTime / fade));
      this.shadeAlpha = alpha;
      if (alpha < 1) {
        return;
      }
      this.shadeAction?.();
      this.shadeAction = null;
      this.shadeTime = 0;
      if (this.shadeHold !== null && this.shadeHold.length > 0) {
        this.shadeShowLabel = true;
        this.shadePhase = "Hold";
      } else {
        this.shadePhase = "In";
      }
      return;
    }

    if (this.shadePhase === "Hold") {
      if (this.shadeTime < 1.15) {
        return;
      }
      this.shadeShowLabel = false;
      this.shadePhase = "In";
      this.shadeTime = 0;
      return;
    }

    const fadeIn = 1 - Math.min(1, Math.max(0, this.shadeTime / fade));
    this.shadeAlpha = fadeIn;
    if (fadeIn > 0) {
      return;
    }
    this.shadeAlpha = 0;
    this.shadePhase = "Idle";
  }

  private showFailure(reason: RejectReason): void {
    if (this.simWorld === null) return;
    switch (reason) {
      case RejectReason.NotEnoughStamina:
        this.ui.hud.cue(HudCue.Stamina, true, false, this.lastClockSec);
        break;
      case RejectReason.NotEnoughGold:
        this.ui.hud.cue(HudCue.Gold, true, false, this.lastClockSec);
        break;
      case RejectReason.MissingSeed:
      case RejectReason.MissingItem:
      case RejectReason.InventoryFull:
        this.ui.hud.cue(HudCue.Hotbar, true, false, this.lastClockSec);
        break;
      case RejectReason.SaveFailed:
        this.ui.toasts.push(this.simWorld.text.saveFailed, IconKind.Alert, UI_COLORS.berry);
        break;
      case RejectReason.None:
      case RejectReason.BadCell:
      case RejectReason.NoCrop:
      case RejectReason.NotMature:
      case RejectReason.MerchantAbsent:
      case RejectReason.AlreadyFishing:
      case RejectReason.DayEnded:
        break;
      case RejectReason.EmptyCan:
      case RejectReason.OutOfSeason:
      case RejectReason.BuildingFull:
      case RejectReason.NotUnlocked:
      case RejectReason.IllegalSite:
      case RejectReason.UnderConstruction:
        this.ui.toasts.push(this.simWorld.describe(reason), IconKind.Alert, UI_COLORS.berry);
        break;
    }
  }

  private startFish(): void {
    const world = this.simWorld;
    if (world === null) return;
    this.fishPhase = "Wait";
    this.fishTime = 0;
    this.splashCooldown = 0;
    this.fishWait = rngRange(this.rng, 1.5, 3.0);
    this.ui.hud.setFishBanner(world.text.fishing, false, world.text.prompts.keyUse);
    this.bobber.position.copy(fishBobberHome());
    this.bobber.visible = true;
    this.biteAlert.visible = false;
  }

  private tickFish(deltaSec: number): void {
    const world = this.simWorld;
    if (world === null) return;

    if (this.fishPhase === "None") {
      if (!world.isFishing) {
        this.bobber.visible = false;
        this.biteAlert.visible = false;
      }
      return;
    }

    if (!world.isFishing) {
      this.fishPhase = "None";
      this.ui.hud.setFishBanner(null, false, "");
      this.bobber.visible = false;
      this.biteAlert.visible = false;
      return;
    }

    this.fishTime += deltaSec;
    const spot = fishBobberHome();
    if (this.fishPhase === "Wait") {
      this.bobber.position.set(spot.x, spot.y + Math.sin(this.fishTime * 5.5) * 0.04, spot.z);
      if (this.fishTime >= this.fishWait) {
        this.fishPhase = "Bite";
        this.fishTime = 0;
        this.ui.hud.setFishBanner(world.text.bite, true, world.text.prompts.keyUse);
        this.biteAlert.visible = true;
        this.spawnBurst(spot, "#FFFFFF", 7);
      }
    } else {
      this.bobber.position.set(spot.x, spot.y - 0.06 + Math.sin(this.fishTime * 28) * 0.07, spot.z);
      this.biteAlert.position.set(
        spot.x,
        spot.y + Math.abs(Math.sin(this.fishTime * 16)) * 0.08,
        spot.z,
      );
      this.splashCooldown -= deltaSec;
      if (this.splashCooldown <= 0) {
        this.splashCooldown = 0.18;
        this.spawnBurst(spot, "#D8F1F5", 3);
      }
      if (this.fishTime >= 0.85) {
        this.finishFish(false);
      }
    }
  }

  private finishFish(hooked: boolean): void {
    const world = this.simWorld;
    if (world === null) return;
    const spot = fishBobberHome();
    const result = world.resolveFishing(hooked);
    this.fishPhase = "None";
    this.ui.hud.setFishBanner(null, false, "");
    this.bobber.visible = false;
    this.biteAlert.visible = false;
    this.farmer?.playAction("fish_pull");

    if (result.ok && hooked) {
      this.spawnBurst(spot.clone().add(new Vector3(0, 0.15, 0)), PALETTE.sea, 9);
    } else if (!result.ok) {
      this.showFailure(result.reason);
    }
  }

  private updateWorldIndicators(nowSec: number): void {
    this.badges.length = 0;
    const world = this.simWorld;
    if (world === null) return;
    const p = world.text.prompts;
    const blocking = this.ui.isBlockingWorld;

    if (world.indoors) {
      this.selectionFrame.visible = false;
      if (TentInterior.near(this.playerNode.position, this.interior.bedStand)) {
        this.badges.push({
          id: "bed",
          worldPos: this.playerNode.position.clone().add(new Vector3(0, 1.46, 0)),
          text: p.sleep,
          accent: UI_COLORS.terracotta,
          icon: IconKind.Tent,
          keyHint: null,
          pulse: false,
          darkBg: true,
        });
      } else if (TentInterior.near(this.playerNode.position, this.interior.exitPoint)) {
        this.badges.push({
          id: "exit",
          worldPos: this.playerNode.position.clone().add(new Vector3(0, 1.46, 0)),
          text: p.leaveTent,
          accent: UI_COLORS.terracotta,
          icon: IconKind.Tent,
          keyHint: null,
          pulse: false,
          darkBg: true,
        });
      }
      return;
    }

    if (
      world.merchantPresent &&
      world.openingSeen &&
      chebyshev(this.playerCell(), SimWorld.boatCell) <= 4
    ) {
      this.badges.push({
        id: "merchant",
        worldPos: cellCenter(SimWorld.boatCell).add(new Vector3(0.1, 1.65, 0)),
        text: p.badgeMerchantOpen,
        accent: UI_COLORS.sea,
        icon: IconKind.Merchant,
        keyHint: null,
        pulse: false,
        darkBg: true,
      });
    }

    if (world.stamina <= 30 || world.hour >= 20) {
      this.badges.push({
        id: "tent",
        worldPos: cellCenter(SimWorld.tentCell).add(new Vector3(0, 1.86, 0)),
        text: p.badgeTentRest,
        accent: UI_COLORS.amber,
        icon: IconKind.Tent,
        keyHint: null,
        pulse: true,
        darkBg: true,
      });
    }

    if (blocking || this.fishPhase !== "None") {
      this.selectionFrame.visible = false;
      return;
    }

    const player = this.playerCell();
    const hovered = this.mouseActive ? this.tryMouseCell() : null;
    const cell = hovered ?? this.facingCell(player);
    const reach = inReach(player, cell);
    const dist = chebyshev(player, cell);

    if (
      sameCell(player, SimWorld.tentCell) &&
      (hovered === null || sameCell(cell, SimWorld.tentCell))
    ) {
      this.selectionFrame.visible = true;
      this.selectionFrame.scale.set(1, 1, 1);
      this.selectionFrame.position.copy(
        cellCenter(SimWorld.tentCell).add(new Vector3(0, 0.055, 0)),
      );
      setClayColor(this.selectionMat, "#FFE57F");
      this.removeBadge("tent");
      this.badges.push({
        id: "target",
        worldPos: cellCenter(SimWorld.tentCell).add(new Vector3(0, 1.86, 0)),
        text: p.enterTent,
        accent: UI_COLORS.terracotta,
        icon: IconKind.Tent,
        keyHint: null,
        pulse: false,
        darkBg: true,
      });
      return;
    }

    if (!inMap(cell) || dist > 6) {
      this.selectionFrame.visible = false;
      return;
    }

    this.selectionFrame.visible = true;
    const pulse = 1 + Math.sin(nowSec * 6.25) * 0.03;
    this.selectionFrame.scale.set(pulse, 1, pulse);
    const center = cellCenter(cell);
    this.selectionFrame.position.set(center.x, world.isTilled(cell) ? 0.136 : 0.075, center.z);

    if (!reach) {
      setClayColor(this.selectionMat, "#E08363");
      if (this.isInterestingCell(cell)) {
        this.badges.push({
          id: "target",
          worldPos: cellCenter(cell).add(new Vector3(0, 0.45, 0)),
          text: p.walkCloser,
          accent: UI_COLORS.berry,
          icon: null,
          keyHint: null,
          pulse: false,
          darkBg: true,
        });
      }
      return;
    }

    const actionInfo = this.describeCellAction(player, cell);
    setClayColor(this.selectionMat, actionInfo.actionable ? "#FFE57F" : "#FFF6E8");
    if (actionInfo.text.length > 0) {
      if (sameCell(cell, SimWorld.boatCell)) this.removeBadge("merchant");
      if (sameCell(cell, SimWorld.tentCell)) this.removeBadge("tent");
      const yOffset = sameCell(cell, SimWorld.tentCell)
        ? 1.86
        : sameCell(cell, SimWorld.boatCell)
          ? 1.65
          : world.hasCrop(cell)
            ? 0.75
            : 0.48;
      this.badges.push({
        id: "target",
        worldPos: cellCenter(cell).add(new Vector3(0, yOffset, 0)),
        text: actionInfo.text,
        accent: actionInfo.actionable ? UI_COLORS.terracotta : UI_COLORS.woodBorder,
        icon: actionInfo.icon,
        keyHint: null,
        pulse: false,
        darkBg: true,
      });
    }
  }

  private removeBadge(id: string): void {
    const idx = this.badges.findIndex((b) => b.id === id);
    if (idx >= 0) {
      this.badges.splice(idx, 1);
    }
  }

  private isInterestingCell(cell: Cell): boolean {
    if (this.simWorld === null) return false;
    if (sameCell(cell, SimWorld.boatCell) && this.simWorld.merchantPresent) {
      return true;
    }
    if (sameCell(cell, SimWorld.tentCell) || sameCell(cell, SimWorld.fishingCell)) {
      return true;
    }
    const t = this.simWorld.terrainAt(cell);
    return (
      t === Terrain.Soil ||
      t === Terrain.Greenhouse ||
      t === Terrain.Bush ||
      t === Terrain.Pond ||
      t === Terrain.Coop ||
      t === Terrain.Barn ||
      t === Terrain.Shipping
    );
  }

  private describeCellAction(
    player: Cell,
    cell: Cell,
  ): { readonly text: string; readonly actionable: boolean; readonly icon: IconRef | null } {
    const world = this.simWorld;
    if (world === null) {
      return { text: "", actionable: false, icon: null };
    }
    const p = world.text.prompts;

    if (sameCell(cell, SimWorld.tentCell)) {
      if (sameCell(player, SimWorld.tentCell)) {
        return { text: p.enterTent, actionable: true, icon: IconKind.Tent };
      }
      return {
        text: world.text.feedback.enterTentToSleep,
        actionable: false,
        icon: IconKind.Tent,
      };
    }

    if (sameCell(cell, SimWorld.boatCell) && world.merchantPresent) {
      return { text: p.talkMerchant, actionable: true, icon: IconKind.Merchant };
    }

    const terrain = world.terrainAt(cell);
    if (terrain === Terrain.Bush) {
      if (world.fruitReady(cell)) {
        return { text: p.forage, actionable: true, icon: IconKind.Fruit };
      }
      return { text: p.bushRegrow, actionable: false, icon: IconKind.Fruit };
    }

    const crop = world.catalog.findCrop(world.cropIdAt(cell));
    const cropIcon =
      crop === null ? IconKind.Taro : resolveItemIcon(world.catalog.find(crop.produce)?.icon);
    const heldIcon = resolveItemIcon(world.heldDef?.icon);
    if (world.isMature(cell)) {
      return { text: p.harvest, actionable: true, icon: cropIcon };
    }

    if (terrain === Terrain.Pond && this.heldAction() === "water") {
      return { text: p.refill, actionable: true, icon: heldIcon };
    }
    if (terrain === Terrain.Coop || terrain === Terrain.Barn) {
      return {
        text: p.tend,
        actionable: true,
        icon: terrain === Terrain.Coop ? IconKind.Coop : IconKind.Barn,
      };
    }
    if (terrain === Terrain.Shipping) {
      return { text: p.ship, actionable: true, icon: IconKind.Coin };
    }

    if (terrain === Terrain.Soil || terrain === Terrain.Greenhouse) {
      const action = this.heldAction();
      if (action === "till" && !world.isTilled(cell)) {
        return { text: p.till, actionable: true, icon: heldIcon };
      }
      if (this.holdingSeed() && world.isTilled(cell) && !world.hasCrop(cell)) {
        return { text: p.plant, actionable: true, icon: heldIcon };
      }
      if (this.holdingSeed() && !world.isTilled(cell)) {
        return { text: p.needHoeHint, actionable: false, icon: IconKind.Hoe };
      }
      if (action === "water" && world.isTilled(cell) && !world.isWatered(cell)) {
        return { text: p.water, actionable: true, icon: heldIcon };
      }
      if (action === "water" && !world.isTilled(cell)) {
        return { text: world.text.feedback.tillFirst, actionable: false, icon: IconKind.Hoe };
      }
      if (world.isTilled(cell) && !world.hasCrop(cell) && action === "till") {
        return { text: p.needSeedHint, actionable: false, icon: IconKind.Seed };
      }
      if (world.hasCrop(cell)) {
        const cropDays = crop?.growthDays ?? world.taroGrowthDays;
        const growth = world.growthAt(cell);
        return {
          text: world.isWatered(cell)
            ? formatText(world.text.feedback.cropWatered, growth, cropDays)
            : formatText(world.text.feedback.cropNeedsWater, growth, cropDays),
          actionable: false,
          icon: cropIcon,
        };
      }
    }

    if (terrain === Terrain.Fishing || terrain === Terrain.Water) {
      if (
        this.heldAction() === "fish" &&
        (terrain === Terrain.Fishing || inReach(player, SimWorld.fishingCell))
      ) {
        return { text: p.fish, actionable: true, icon: IconKind.Rod };
      }
      return {
        text:
          this.heldAction() === "fish"
            ? world.text.feedback.fishAtPier
            : world.text.feedback.useRodToFish,
        actionable: false,
        icon: IconKind.Rod,
      };
    }

    const held = world.heldDef;
    if (held !== null) {
      if (findBehavior(held, "food") !== null && world.stamina < world.staminaMax) {
        return {
          text: formatText(p.eatInHand, held.name),
          actionable: true,
          icon: resolveItemIcon(held.icon),
        };
      }
      if (findBehavior(held, "backpack") !== null) {
        return {
          text: formatText(p.equipInHand, held.name),
          actionable: true,
          icon: resolveItemIcon(held.icon),
        };
      }
    }

    return { text: "", actionable: false, icon: null };
  }

  private presentAutoDialogue(): void {
    const world = this.simWorld;
    if (world === null || this.ui.isDialogueOpen || this.fishPhase !== "None") {
      return;
    }
    const auto = world.takeAutoDialogue();
    if (auto === null) {
      return;
    }
    this.autoDialogueId = auto.id;
    this.openShopAfterDialogue = false;
    this.ui.startDialogue(world.text.prompts.merchantName, auto.lines, world.text.continue);
  }

  private onDialogueFinished(): void {
    const world = this.simWorld;
    if (world === null) return;

    if (this.autoDialogueId !== null) {
      const id = this.autoDialogueId;
      this.autoDialogueId = null;
      world.completeAutoDialogue(id);
      this.presentAutoDialogue();
      return;
    }

    if (this.merchantTalkId !== null) {
      const id = this.merchantTalkId;
      this.merchantTalkId = null;
      world.completeMerchantTalk(id);
    }

    if (this.openShopAfterDialogue && world.merchantPresent) {
      this.ui.openShop(world);
    }
    this.openShopAfterDialogue = false;
  }

  private tryMouseCell(): Cell | null {
    const metrics = this.platform.getViewportMetrics();
    if (
      this.pointerVpX < 0 ||
      this.pointerVpY < 0 ||
      this.pointerVpX > metrics.width ||
      this.pointerVpY > metrics.height
    ) {
      return null;
    }

    const ndc = new Vector2(
      (this.pointerVpX / metrics.width) * 2 - 1,
      -(this.pointerVpY / metrics.height) * 2 + 1,
    );
    const ray = new Ray();
    ray.origin.set(ndc.x, ndc.y, -1).unproject(this.camera);
    const far = new Vector3(ndc.x, ndc.y, 1).unproject(this.camera);
    ray.direction.copy(far).sub(ray.origin).normalize();

    if (Math.abs(ray.direction.y) < 0.0001) {
      return null;
    }
    const t = -ray.origin.y / ray.direction.y;
    if (t <= 0) {
      return null;
    }
    const hitX = ray.origin.x + ray.direction.x * t;
    const hitZ = ray.origin.z + ray.direction.z * t;
    const cell = worldToCell(hitX, hitZ);
    return inMap(cell) ? cell : null;
  }

  private followCamera(): void {
    const focus = this.playerNode.position.clone().add(new Vector3(0, 0.55, 0));
    const localZ = new Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion);
    this.camera.position.copy(focus).addScaledVector(localZ, 18);
  }

  private triggerSwing(): void {
    this.farmer?.playAction("swing");
  }

  private tickParticles(deltaSec: number): void {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      if (p === undefined) continue;
      p.age += deltaSec;
      if (p.age >= p.life) {
        this.fxRoot.remove(p.mesh);
        p.mesh.geometry.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 9.5 * deltaSec;
      p.mesh.position.x += p.vx * deltaSec;
      p.mesh.position.y += p.vy * deltaSec;
      p.mesh.position.z += p.vz * deltaSec;
      if (p.mesh.position.y < 0.04) {
        p.mesh.position.y = 0.04;
        p.vx *= 0.5;
        p.vz *= 0.5;
        p.vy = 0;
      }
      const shrink = Math.max(0.01, 1 - p.age / p.life);
      p.mesh.scale.set(shrink, shrink, shrink);
    }
  }

  private spawnBurst(origin: Vector3, colorHex: string, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const angle = rngRange(this.rng, 0, Math.PI * 2);
      const speed = rngRange(this.rng, 0.7, 1.8);
      const up = rngRange(this.rng, 1.8, 3.2);
      const ball = addClayBall(this.fxRoot, rngRange(this.rng, 0.035, 0.06), colorHex, origin);
      this.particles.push({
        mesh: ball,
        vx: Math.cos(angle) * speed,
        vy: up,
        vz: Math.sin(angle) * speed,
        life: rngRange(this.rng, 0.32, 0.48),
        age: 0,
      });
    }
  }

  private faceCell(cell: Cell): void {
    const target = cellCenter(cell);
    const dx = target.x - this.playerNode.position.x;
    const dz = target.z - this.playerNode.position.z;
    if (dx * dx + dz * dz < 0.001) {
      return;
    }
    this.playerNode.rotation.set(0, Math.atan2(dx, dz), 0);
  }

  private playerCell(): Cell {
    return worldToCell(this.playerNode.position.x, this.playerNode.position.z);
  }

  private facingCell(from: Cell): Cell {
    const yaw = this.playerNode.rotation.y;
    const dx = Math.round(Math.sin(yaw));
    let dz = Math.round(Math.cos(yaw));
    if (dx === 0 && dz === 0) {
      dz = 1;
    }
    return { x: from.x + dx, y: from.y - dz };
  }

  private syncPoseToSim(): void {
    this.simWorld?.syncPose({
      x: this.playerNode.position.x,
      z: SimWorld.height - this.playerNode.position.z,
      yaw: this.playerNode.rotation.y,
    });
  }

  private persistProgress(forcePose: boolean): void {
    const world = this.simWorld;
    if (!this.playing || world === null || this.smokeMode !== "none") {
      return;
    }

    const pose = world.pose;
    const stateDirty =
      !this.hasPersistedSnapshot ||
      world.revision !== this.persistedRevision ||
      world.timeMinutes !== this.persistedMinute;
    const poseDirty =
      this.hasPersistedSnapshot &&
      (Math.abs(pose.x - this.persistedPoseX) > 0.05 ||
        Math.abs(pose.z - this.persistedPoseZ) > 0.05 ||
        Math.abs(pose.yaw - this.persistedPoseYaw) > 0.05);
    if (!stateDirty && !poseDirty) {
      return;
    }
    if (
      !stateDirty &&
      poseDirty &&
      !forcePose &&
      this.platform.nowMs() - this.lastPosePersistMs < 1000
    ) {
      return;
    }

    const saved = world.save();
    if (!saved.ok) {
      if (!this.autosaveNoticeShown) {
        this.autosaveNoticeShown = true;
        this.ui.toasts.push(world.text.saveFailed, IconKind.Alert, UI_COLORS.berry);
      }
      return;
    }

    this.autosaveNoticeShown = false;
    this.hasPersistedSnapshot = true;
    this.persistedRevision = world.revision;
    this.persistedMinute = world.timeMinutes;
    this.persistedPoseX = pose.x;
    this.persistedPoseZ = pose.z;
    this.persistedPoseYaw = pose.yaw;
    this.lastPosePersistMs = this.platform.nowMs();
  }

  private refreshDynamic(): void {
    const world = this.simWorld;
    if (world === null) return;
    this.seenRevision = world.revision;
    this.merchantShown = world.merchantPresent;

    this.dynamicGroup.clear();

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

    const tent = this.props.model("propTent");
    tent.position.copy(cellCenter(SimWorld.tentCell)).add(new Vector3(0, 0.028, 0));
    this.dynamicGroup.add(tent);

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

  private buildAtmosphere(): void {
    const ambient = new AmbientLight("#E2EBFF", 1.35);
    this.scene.add(ambient);

    const sun = new DirectionalLight("#FFF3DA", 2.35);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -18;
    sun.shadow.camera.right = 18;
    sun.shadow.camera.top = 16;
    sun.shadow.camera.bottom = -16;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 80;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;

    const dir = sunDirectionFromGodotDegrees(-48, -26);
    sun.target.position.set(14, 0, 11.5);
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 22;
    sun.shadow.camera.bottom = -22;
    sun.position.copy(sun.target.position).addScaledVector(dir, 30);
    this.scene.add(sun);
    this.scene.add(sun.target);
  }

  private buildGround(): void {
    const waterGeo = new PlaneGeometry(70, 48);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMesh = new Mesh(waterGeo, this.waterMat);
    waterMesh.position.set(14, 0.025, 28);
    this.outdoors.add(waterMesh);

    const meadowGeo = new PlaneGeometry(36, 28);
    meadowGeo.rotateX(-Math.PI / 2);
    const meadowMesh = new Mesh(meadowGeo, createClayMaterial("#416A52"));
    meadowMesh.position.set(14, 0.01, 11.5);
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

    for (let i = 0; i < 7; i += 1) {
      const shell = this.props.model("envBeachDeco");
      shell.position.set(3.2 + i * 1.8, 0.02, 11.6 + (i % 2) * 0.55);
      shell.rotation.set(0, i * 2.4, 0);
      const scale = 0.7 + (i % 3) * 0.15;
      shell.scale.set(scale, scale, scale);
      this.outdoors.add(shell);
    }
  }

  private buildFarmStructures(): void {
    const pond = this.props.model("pond");
    pond.position.copy(cellCenter({ x: 6, y: 6 })).add(new Vector3(0.5, 0.02, -0.5));
    this.outdoors.add(pond);

    const bin = this.props.model("shippingBin");
    bin.position.copy(cellCenter(SimWorld.shippingCell)).add(new Vector3(0, 0.02, 0));
    this.outdoors.add(bin);
  }

  private buildTrees(): void {
    const world = this.simWorld;
    if (world === null) return;
    const grove = createMulberry32(4061);
    for (let x = 0; x < SimWorld.width; x += 1) {
      for (let y = 0; y < SimWorld.height; y += 1) {
        const cell: Cell = { x, y };
        if (world.terrainAt(cell) !== Terrain.Tree) continue;
        const tree = this.props.tree(grove());
        const center = cellCenter(cell);
        tree.position.set(
          center.x + rngRange(grove, -0.08, 0.08),
          0,
          center.z + rngRange(grove, -0.08, 0.08),
        );
        tree.rotation.set(0, rngRange(grove, 0, Math.PI * 2), 0);
        const s = rngRange(grove, 0.94, 1.04);
        tree.scale.set(s, s, s);
        this.outdoors.add(tree);
      }
    }
  }

  private buildBlockers(): void {
    const world = this.simWorld;
    if (world === null) return;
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
    const tent = cellCenter(SimWorld.tentCell);
    this.outdoorStaticColliders.push(boxFromCenter(tent.x - 0.425, tent.z, 0.15, 0.9));
    this.outdoorStaticColliders.push(boxFromCenter(tent.x + 0.425, tent.z, 0.15, 0.9));
    this.outdoorStaticColliders.push(boxFromCenter(tent.x, tent.z + 0.5, 0.55, 0.12));
  }

  private runSmokeStep(): void {
    const world = this.simWorld;
    if (world === null) return;

    if (
      this.smokeMode !== "dialogue" &&
      this.autoDialogueId !== null &&
      this.ui.isDialogueOpen &&
      this.frames <= 4
    ) {
      this.ui.advanceDialogue();
      return;
    }

    if (this.smokeMode === "shop") {
      if (this.frames === 6) {
        world.debug.completeQuest();
        world.debug.setRodGift(RodGiftState.Delivered);
        world.debug.setRestTold(true);
        this.playerNode.position.copy(cellCenter({ x: 12, y: 4 }));
        this.syncPoseToSim();
        world.debug.giveItem("fruit", 2);
        world.debug.giveItem("taro", 1);
        world.debug.addGold(30);
        this.performOnCell({ x: 12, y: 4 }, SimWorld.boatCell);
      } else if (this.frames === 7) {
        this.ui.advanceDialogue();
      }
    } else if (this.smokeMode === "farmActions") {
      if (this.frames === 8) {
        this.ui.handleEscape();
        this.playerNode.position.copy(cellCenter({ x: 9, y: 7 }));
        this.playerNode.rotation.set(0, Math.PI, 0);
        this.syncPoseToSim();
        this.followCamera();
        this.selectSlot(0);
        this.performOnCell({ x: 9, y: 7 }, { x: 9, y: 8 });
        this.selectSlot(this.slotHolding("taro_seed"));
        this.performOnCell({ x: 9, y: 7 }, { x: 9, y: 8 });
        this.performOnCell({ x: 9, y: 7 }, { x: 10, y: 8 });
      } else if (this.frames === 14) {
        this.selectSlot(this.slotHolding("watering_can"));
        this.performOnCell({ x: 9, y: 7 }, { x: 9, y: 8 });
        this.selectSlot(0);
        this.faceCell({ x: 10, y: 8 });
      }
    } else if (this.smokeMode === "bag" && this.frames === 6) {
      world.debug.giveItem("fruit", 2);
      world.debug.giveItem("satchel", 1);
      this.selectSlot(this.slotHolding("taro_seed"));
      this.ui.toggleBag(world);
    } else if (this.smokeMode === "bagExpanded" && this.frames === 6) {
      world.debug.giveItem("satchel", 1);
      world.debug.equipPack("satchel");
      world.debug.giveItem("fruit", 2);
      world.debug.giveItem("fish", 1);
      world.debug.giveItem("taro", 3);
      world.quickMoveSlot(this.slotHolding("taro_seed"));
      this.selectSlot(this.slotHolding("watering_can"));
      this.ui.toggleBag(world);
    }
  }

  private slotHolding(id: string): number {
    const world = this.simWorld;
    if (world === null) return 0;
    for (let i = 0; i < world.hotbarSlots; i += 1) {
      if (world.bag.slot(i)?.id === id) {
        return i;
      }
    }
    return 0;
  }
}
