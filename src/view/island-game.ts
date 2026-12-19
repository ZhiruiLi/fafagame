import {
  ACESFilmicToneMapping,
  Color,
  Group,
  OrthographicCamera,
  PCFShadowMap,
  PointLight,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import {
  RejectReason,
  type BuildingKind,
  type Cell,
  type ContentBundle,
  type SimWorld,
} from "../sim/index.js";
import type { PlatformApi, SmokeMode } from "../platform/platform-api.js";
import { AreaDirector } from "./area-director.js";
import type { AssetCache } from "./asset-cache.js";
import { AudioManager } from "./audio-manager.js";
import { AutosaveController } from "./autosave-controller.js";
import { CaveAreaAdapter } from "./cave-area-adapter.js";
import { FxAndFishing } from "./fx-and-fishing.js";
import { InteractionRouter } from "./interaction-router.js";
import { FarmerView, PropFactory } from "./props.js";
import { applyClayLightingMode } from "./shaders.js";
import { IconKind } from "./ui/ui-icon.js";
import { UiRoot } from "./ui/ui-root.js";
import { UI_COLORS } from "./ui/ui-theme.js";
import {
  CAMERA_ORTHO_SIZE,
  CAMERA_PITCH_RAD,
  cellCenter,
  simToWorld,
  worldToSim,
} from "./world-coords.js";
import type { SemanticFrameEvents } from "./input/semantic-input.js";
import { WorldIndicators } from "./world-indicators.js";
import { WorldScene } from "./world-scene.js";

export class IslandGame {
  private readonly platform: PlatformApi;
  private readonly assets: AssetCache;
  private readonly content: ContentBundle;
  private readonly props: PropFactory;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-8, 8, 4.5, -4.5, 0.5, 160);
  private readonly playerNode = new Group();

  private readonly areas: AreaDirector;
  private readonly audio = new AudioManager();
  private readonly worldScene: WorldScene;
  private readonly indicators: WorldIndicators;
  private readonly fx: FxAndFishing;
  private readonly autosave: AutosaveController;
  private readonly router: InteractionRouter;
  private readonly ui: UiRoot;

  private farmer: FarmerView | null = null;
  private readonly caveAdapters = new Map<string, CaveAreaAdapter>();
  private caveLantern: PointLight | null = null;
  private caveBumpTimerSec = 0;
  private caveBumpDx = 0;
  private caveBumpDy = 0;
  private caveBumpCooldownUntilSec = 0;
  private appliedAtmosphereMode: "outdoor" | "cave_1" | "cave_2" = "outdoor";
  private simWorld: SimWorld | null = null;
  private playing = false;
  private wasLayoutMode = false;

  private frames = 0;
  private smokeMode: SmokeMode = "none";
  private rafHandle = 0;
  private lastTickMs = 0;
  private lastClockSec = 0;
  private unsubscribeInput: (() => void) | null = null;
  private unsubscribePageHide: (() => void) | null = null;

  constructor(platform: PlatformApi, assets: AssetCache, content: ContentBundle) {
    this.platform = platform;
    this.assets = assets;
    this.content = content;
    this.props = new PropFactory(assets);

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

    this.areas = new AreaDirector(this.props, content, this.scene);
    this.worldScene = new WorldScene(assets, content, this.props, this.areas);
    this.areas.registerArea(this.worldScene.createAreaAdapter());
    this.indicators = new WorldIndicators(this.props, content);
    this.fx = new FxAndFishing(this.props);
    this.autosave = new AutosaveController(platform, content);

    this.router = new InteractionRouter({
      platform,
      content,
      camera: this.camera,
      playerNode: this.playerNode,
      areas: this.areas,
      audio: this.audio,
      fx: this.fx,
      getUi: () => this.ui,
      getWorld: () => this.simWorld,
      isPlaying: () => this.playing,
      getNowSec: () => this.lastClockSec,
      showHeldTool: () => {
        this.showHeldTool();
      },
      playFarmerAction: (name) => {
        this.farmer?.playAction(name);
      },
      syncPoseToSim: () => {
        this.syncPoseToSim();
      },
      followCamera: () => {
        this.areas.followCamera(this.simWorld, this.playerNode, this.camera);
      },
      beginWake: (firstFaint) => {
        this.beginWake(firstFaint);
      },
      onCaveMonsterHit: (monsterId, nowSec) => {
        const location = this.simWorld?.location ?? "cave_1";
        this.caveAdapters.get(location)?.triggerMonsterHit(monsterId, nowSec);
      },
      onUnroundedAbsorb: (monsterId, nowSec) => {
        const location = this.simWorld?.location ?? "cave_1";
        this.caveAdapters.get(location)?.triggerUnroundedAbsorb(monsterId, nowSec);
      },
      onQueuerStep: (groupId, nowSec) => {
        const location = this.simWorld?.location ?? "cave_1";
        this.caveAdapters.get(location)?.triggerQueuerStep(groupId, nowSec);
      },
      onPaintedDoorReveal: (doorId, nowSec) => {
        const location = this.simWorld?.location ?? "cave_1";
        this.caveAdapters.get(location)?.triggerPaintedDoorReveal(doorId, nowSec);
      },
      onCaveBlockedBump: (dx, dy) => {
        this.triggerCaveBlockedBump(dx, dy);
      },
      onCaveTransition: () => {
        this.caveBumpTimerSec = 0;
        this.caveBumpCooldownUntilSec = 0;
      },
      onBuildingPlaced: (kind, anchor) => {
        this.handleBuildingPlaced(kind, anchor);
      },
    });

    this.ui = new UiRoot(
      platform,
      assets,
      this.router.createHudCallbacks(),
      this.router.createModalCallbacks(),
    );
    this.ui.setOnDialogueFinished(() => {
      this.router.onDialogueFinished();
    });
    this.ui.setOnDialogueCancelled(() => {
      this.router.onDialogueCancelled();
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
        this.router.onKeyDown(code, repeat);
      },
      onKeyUp: (code) => {
        this.router.onKeyUp(code);
      },
      onPointerMove: (x, y) => {
        this.router.onPointerMove(x, y);
      },
      onPointerDown: (x, y, button, shiftKey) => {
        this.router.onPointerDown(x, y, button, shiftKey);
      },
      onPointerUp: (_x, _y, button) => {
        this.router.onPointerUp(button);
      },
      onPointerLeave: () => {
        this.router.onPointerLeave();
      },
      onWheel: (deltaPx) => {
        this.router.onWheel(deltaPx);
      },
      onResize: () => {
        this.handleResize();
      },
      onBlur: () => {
        this.router.onBlur();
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
      const result = this.autosave.loadForDirectStart(this.smokeMode);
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
    this.audio.dispose();
    this.renderer.dispose();
  }

  public startDebugPlacement(kind: BuildingKind): void {
    this.router.startDebugPlacement(kind);
  }

  public debugSnapCaveCamera(cell?: Cell, yaw = Math.PI): void {
    const world = this.simWorld;
    if (world === null) return;
    if (cell !== undefined) {
      world.debug.teleportCaveCell(cell);
    }
    const activeCave = this.caveAdapters.get(world.location);
    if (activeCave !== undefined && world.caveState !== null) {
      this.playerNode.position.copy(activeCave.cellToWorld(world.caveState.playerCell));
      this.playerNode.rotation.set(0, yaw, 0);
      this.syncPoseToSim();
      this.areas.applyVisibility(world, () => undefined);
      this.areas.followCamera(world, this.playerNode, this.camera);
    }
  }

  public debugOpenPaintedDoorPicker(fromDoorId: string): void {
    if (this.simWorld !== null) {
      this.ui.openPaintedDoor(this.simWorld, fromDoorId);
    }
  }

  public debugCloseModals(): void {
    this.ui.handleEscape();
  }

  private continueGame(): void {
    const result = this.autosave.loadContinue();
    this.beginPlay(result.world, result.loadFailed);
  }

  private startNewGame(): void {
    const fresh = this.autosave.createFreshAfterClear();
    if (fresh === null) {
      return;
    }
    this.beginPlay(fresh, false);
  }

  private beginPlay(world: SimWorld, loadFailed: boolean): void {
    if (this.playing) {
      return;
    }
    this.ui.welcome.close();
    this.router.clearInputState("begin-play");
    this.simWorld = world;
    this.autosave.bindWorld(world, this.smokeMode);
    this.playing = true;

    this.worldScene.mountAndBuild(this.scene, world);
    this.fx.mount(this.scene);
    this.indicators.mount(this.scene);

    this.farmer = new FarmerView(this.props, this.assets, world.catalog);
    this.playerNode.add(this.farmer.root);
    this.caveLantern = new PointLight("#FFD296", 2.4, 7.8, 1.7);
    this.caveLantern.position.set(0.18, 1.15, 0.15);
    this.caveLantern.visible = false;
    this.playerNode.add(this.caveLantern);

    for (const layerDef of [world.caveLayer1, world.caveLayer2]) {
      const adapter = new CaveAreaAdapter(layerDef, this.assets, world.cavePaintedDoors);
      this.caveAdapters.set(layerDef.id, adapter);
      this.scene.add(adapter.root);
      this.areas.registerArea(adapter);
    }

    this.playerNode.position.copy(simToWorld(world.pose.x, world.pose.z));
    this.playerNode.rotation.set(0, world.pose.yaw, 0);
    this.scene.add(this.playerNode);

    this.areas.mountTentInterior();
    this.areas.initLocationState(world, this.playerNode, () => {
      this.indicators.hideSelection();
    });
    const activeCave = this.caveAdapters.get(world.location);
    if (world.areaKind === "cave" && activeCave !== undefined && world.caveState !== null) {
      this.playerNode.position.copy(activeCave.cellToWorld(world.caveState.playerCell));
      this.areas.applyVisibility(world, () => {
        this.indicators.hideSelection();
      });
    }
    this.syncCaveVisualMode(world);

    this.areas.followCamera(world, this.playerNode, this.camera);
    this.router.presentAutoDialogue();

    if (loadFailed) {
      this.ui.toasts.push(world.text.loadFailed, IconKind.Alert, UI_COLORS.berry);
    }

    this.worldScene.refreshDynamic(world);
    this.showHeldTool();
  }

  private step(deltaSec: number, nowSec: number): void {
    this.lastClockSec = nowSec;
    this.worldScene.updateAmbient(nowSec);

    const gamepad = this.platform.pollGamepad();
    const polled = this.router.pollFrame(gamepad, deltaSec * 1000, nowSec * 1000);

    if (!this.playing || this.simWorld === null || this.farmer === null) {
      this.frames += 1;
      this.renderScene(deltaSec, nowSec);
      return;
    }

    const world = this.simWorld;
    this.frames += 1;

    if (this.smokeMode === "none") {
      this.router.presentAutoDialogue();
    } else {
      this.router.runSmokeStep(this.smokeMode, this.frames);
    }

    const blocking = this.ui.isBlockingWorld;
    const layoutActive = this.router.isLayoutMode;
    if (this.wasLayoutMode && !layoutActive) {
      if (world.revision !== this.worldScene.seenRevision) {
        this.worldScene.refreshDynamic(world);
      }
      this.areas.ensurePlayerSafe(world, this.playerNode, () => {
        this.syncPoseToSim();
      });
    }
    this.wasLayoutMode = layoutActive;
    this.playerNode.visible = !layoutActive;

    let moving = false;
    if (
      !polled.suppressMoveThisFrame &&
      !blocking &&
      !layoutActive &&
      !this.fx.isFishing &&
      this.fx.isShadeIdle
    ) {
      if (world.areaKind === "cave") {
        moving = this.stepCaveGridMove(world, polled.events, deltaSec, nowSec);
      } else {
        moving = this.areas.movePlayer(
          world,
          this.playerNode,
          polled.events.moveVec,
          deltaSec,
          polled.events.turnModifierHeld,
        );
      }
    }

    this.syncPoseToSim();
    this.audio.updateEnvironment(world.areaKind, world.pose.z);
    if (!blocking) {
      const dayBefore = world.day;
      const goldBefore = world.gold;
      const tick = world.advanceClock(deltaSec);
      if (!tick.ok) {
        this.router.showFailure(tick.reason);
      } else if (world.day > dayBefore) {
        if (world.gold > goldBefore) {
          this.audio.playSfx("coin");
        }
        this.beginWake(false);
      }
    }

    if (!layoutActive) {
      this.areas.tickDoor(world, this.playerNode, {
        shadeIdle: this.fx.isShadeIdle,
        blockingWorld: blocking,
        shadeThen: (atBlack) => {
          this.fx.shadeThen(atBlack);
        },
        showFailure: (reason) => {
          this.router.showFailure(reason);
        },
        syncPoseToSim: () => {
          this.syncPoseToSim();
        },
        onEnterInside: () => {
          this.indicators.hideSelection();
        },
        onDoorTransition: () => {
          this.router.clearInputState("door-transition");
          this.audio.playSfx("doorOpen");
        },
      });
    }

    this.fx.tickShade(deltaSec);
    this.fx.tickFish(world, deltaSec, this.router.createFishingHooks());
    this.fx.tickParticles(deltaSec);

    const layoutCursorWorld =
      layoutActive && this.router.layoutCursor.cell !== null
        ? cellCenter(this.router.layoutCursor.cell)
        : undefined;
    this.areas.updateCamera(
      world,
      this.playerNode,
      this.camera,
      layoutActive,
      this.router.pressedKeys,
      deltaSec,
      layoutCursorWorld,
    );

    const ghostCell = this.router.placement === null ? null : this.router.layoutCursor.cell;
    this.indicators.updateGhost(world, this.router.placement, ghostCell, this.scene);

    const home = this.areas.homeView(world);
    const resolvedTarget = this.router.resolveCurrentTarget(world);
    this.indicators.update(
      world,
      {
        blocking: blocking || !this.fx.isShadeIdle,
        fishing: this.fx.isFishing,
        placementActive: this.router.placement !== null,
        editMode: this.router.editMode,
        editCursorCell: this.router.editMode ? this.router.layoutCursor.cell : null,
        playerPos: this.playerNode.position,
        resolvedTarget,
        homeBed: home.bed,
        homeExit: home.exit,
      },
      nowSec,
    );

    if (
      (world.indoors !== this.areas.seenIndoors || world.location !== this.areas.seenLocation) &&
      this.fx.isShadeIdle
    ) {
      this.areas.placeForLocation(
        world,
        world.location,
        this.playerNode,
        () => {
          this.syncPoseToSim();
        },
        () => {
          this.indicators.hideSelection();
        },
      );
      const activeCave = this.caveAdapters.get(world.location);
      if (world.areaKind === "cave" && activeCave !== undefined && world.caveState !== null) {
        this.playerNode.position.copy(activeCave.cellToWorld(world.caveState.playerCell));
      }
    }
    this.syncCaveVisualMode(world);
    for (const adapter of this.caveAdapters.values()) {
      adapter.syncFromWorld(world);
    }
    const activeCaveAdapter = this.caveAdapters.get(world.location);
    if (world.areaKind === "cave" && activeCaveAdapter !== undefined && world.caveState !== null) {
      activeCaveAdapter.update(nowSec, world.caveState.playerCell);
    }
    if (this.caveLantern?.visible === true) {
      const isLayer2 = world.location === "cave_2";
      const baseIntensity = isLayer2 ? 2.1 : 2.4;
      const amp = isLayer2 ? 0.045 : 0.035;
      this.caveLantern.intensity =
        baseIntensity * (1 + amp * Math.sin((nowSec * Math.PI * 2) / 3.2));
    }

    if (
      world.revision !== this.worldScene.seenRevision ||
      this.worldScene.merchantShown !== world.merchantPresent
    ) {
      this.worldScene.refreshDynamic(world);
      this.ui.modals.refreshActive(world);
    }

    this.persistProgress(false);

    this.farmer.updateMotion(deltaSec, this.fx.isFishing, moving);
    this.worldScene.updateMerchantClip(deltaSec, this.ui.isDialogueOpen);
    this.showHeldTool();
    this.renderScene(deltaSec, nowSec);
  }

  private syncCaveVisualMode(world: SimWorld): void {
    const mode: "outdoor" | "cave_1" | "cave_2" =
      world.location === "cave_2" ? "cave_2" : world.areaKind === "cave" ? "cave_1" : "outdoor";
    if (this.caveLantern !== null) {
      this.caveLantern.visible = mode !== "outdoor";
      if (mode === "cave_2") {
        this.caveLantern.color.set("#FFC27A");
        this.caveLantern.distance = 6.8;
        this.caveLantern.decay = 1.8;
      } else {
        this.caveLantern.color.set("#FFD296");
        this.caveLantern.distance = 7.8;
        this.caveLantern.decay = 1.7;
      }
    }
    if (this.appliedAtmosphereMode === mode) {
      return;
    }
    this.appliedAtmosphereMode = mode;
    this.worldScene.applyAtmosphereMode(this.scene, mode);
    applyClayLightingMode(this.playerNode, mode);
  }

  private triggerCaveBlockedBump(dx: number, dy: number): void {
    if (this.lastClockSec < this.caveBumpCooldownUntilSec) {
      return;
    }
    this.caveBumpCooldownUntilSec = this.lastClockSec + 0.3;
    this.caveBumpDx = Math.sign(dx);
    this.caveBumpDy = Math.sign(dy);
    this.caveBumpTimerSec = 0.12;
    this.audio.playSfx("rockHit", -0.25);
  }

  private stepCaveGridMove(
    world: SimWorld,
    events: SemanticFrameEvents,
    deltaSec: number,
    nowSec: number,
  ): boolean {
    const activeCave = this.caveAdapters.get(world.location);
    if (activeCave === undefined || world.caveState === null) {
      return false;
    }
    const targetWorld = activeCave.cellToWorld(world.caveState.playerCell);
    if (this.caveBumpTimerSec > 0) {
      this.caveBumpTimerSec = Math.max(0, this.caveBumpTimerSec - deltaSec);
      const t = 1 - this.caveBumpTimerSec / 0.12;
      const offset = Math.sin(t * Math.PI) * 0.12;
      this.playerNode.position.set(
        targetWorld.x + this.caveBumpDx * offset,
        targetWorld.y,
        targetWorld.z + this.caveBumpDy * offset,
      );
    } else {
      this.playerNode.position.lerp(targetWorld, Math.min(1, deltaSec * 14));
    }

    // Spec 2.2A: Alt / LT turn-in-place without moving or advancing turn
    if (events.turnModifierHeld) {
      this.router.caveStep.update(null, deltaSec * 1000, true);
      if (events.moveCardinal !== null) {
        this.playerNode.rotation.set(
          0,
          Math.atan2(events.moveCardinal.dx, events.moveCardinal.dy),
          0,
        );
      }
      return this.playerNode.position.distanceTo(targetWorld) > 0.03;
    }

    const stepDir = this.router.caveStep.update(
      events.moveCardinal,
      deltaSec * 1000,
      events.evadeHeld,
    );
    if (stepDir === null) {
      return this.playerNode.position.distanceTo(targetWorld) > 0.03;
    }

    const { dx, dy } = stepDir;
    this.playerNode.rotation.set(0, Math.atan2(dx, dy), 0);
    const res = world.caveMove(dx, dy);
    if (res.ok) {
      this.router.caveStep.notifyStepResult(true);
      for (const ev of res.caveEvents) {
        if (ev.kind === "playerHit") {
          this.ui.floatingText.spawn(
            activeCave.cellToWorld(world.caveState.playerCell).add(new Vector3(0, 1.55, 0)),
            `-${String(ev.damage)} 生命`,
            "#D64538",
          );
        } else if (ev.kind === "monsterStride") {
          this.audio.playSfx("toddlerStep");
        } else if (ev.kind === "paintedDoorDiscovered") {
          activeCave.triggerPaintedDoorReveal(ev.doorId, nowSec);
          this.audio.playSfx("paintedDoorReveal");
        } else if (ev.kind === "unroundedAbsorb") {
          activeCave.triggerUnroundedAbsorb(ev.monsterId, nowSec);
          this.audio.playSfx("unroundedAbsorb");
        } else if (ev.kind === "wallPatcherSmear") {
          this.audio.playSfx("wallPatcherSmear");
        } else if (ev.kind === "wallPatcherPush") {
          this.audio.playSfx("wallPatcherPush");
        } else if (ev.kind === "queuerStep") {
          activeCave.triggerQueuerStep(ev.groupId, nowSec);
          this.audio.playSfx("queuerStep");
        }
      }
      if (res.fainted) {
        this.beginWake(res.firstFaint);
      }
      return true;
    }
    this.router.caveStep.notifyStepResult(false);
    if (res.reason === RejectReason.BadCell) {
      this.triggerCaveBlockedBump(dx, dy);
    } else if (nowSec > 0) {
      this.router.showFailure(res.reason);
    }
    return false;
  }

  private renderScene(deltaSec: number, nowSec: number): void {
    this.ui.renderFrame(
      this.playing ? this.simWorld : null,
      this.playing ? this.camera : null,
      this.indicators.badges,
      this.fx.getShadeVisualState(),
      deltaSec,
      nowSec,
      this.platform.getActiveInputDevice(),
      this.router.isLayoutMode,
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

  private handleBuildingPlaced(kind: BuildingKind, anchor: Cell): void {
    const world = this.simWorld;
    if (world === null) {
      return;
    }
    this.worldScene.refreshDynamic(world);
    this.ui.modals.refreshActive(world);
    this.areas.ensurePlayerSafe(
      world,
      this.playerNode,
      () => {
        this.syncPoseToSim();
      },
      { kind, anchor },
    );
  }

  private beginWake(firstFaint: boolean): void {
    const world = this.simWorld;
    if (world === null || !this.fx.isShadeIdle) return;
    this.router.clearInputState("wake");
    this.fx.shadeThen(
      () => {
        this.playerNode.position.copy(this.areas.homeView(world).bed);
        this.playerNode.rotation.set(0, 0, 0);
        this.syncPoseToSim();
        this.areas.applyVisibility(world, () => {
          this.indicators.hideSelection();
        });
        this.areas.followCamera(world, this.playerNode, this.camera);
        this.fx.spawnBurst(
          this.playerNode.position.clone().add(new Vector3(0, 0.7, 0)),
          "#FFF1C9",
          8,
        );
      },
      firstFaint ? world.text.faintHint : null,
    );
  }

  private showHeldTool(): void {
    if (this.farmer === null || this.simWorld === null) return;
    this.farmer.showHeld(
      this.simWorld.heldDef?.id ?? null,
      this.simWorld.equippedPackId !== null && this.simWorld.equippedPackId.length > 0,
    );
  }

  private syncPoseToSim(): void {
    const sim = worldToSim(this.playerNode.position.x, this.playerNode.position.z);
    this.simWorld?.syncPose({
      x: sim.x,
      z: sim.z,
      yaw: this.playerNode.rotation.y,
    });
  }

  private persistProgress(forcePose: boolean): void {
    this.autosave.persistProgress(
      this.simWorld,
      this.playing,
      this.smokeMode,
      forcePose,
      (message) => {
        this.ui.toasts.push(message, IconKind.Alert, UI_COLORS.berry);
      },
    );
  }
}
