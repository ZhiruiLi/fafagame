import { Box3, Vector3, type Object3D, type OrthographicCamera } from "three";
import type { GamepadSnapshot, PlatformApi, SmokeMode } from "../platform/platform-api.js";
import {
  RejectReason,
  RodGiftState,
  SimWorld,
  Terrain,
  findBehavior,
  floorExists,
  footprintCells,
  sameCell,
  wallSide,
  type BuildingKind,
  type Cell,
  type CommandResult,
  type ContentBundle,
  type FurniturePlane,
} from "../sim/index.js";
import type { AreaDirector } from "./area-director.js";
import type { AudioManager } from "./audio-manager.js";
import { CAVE_ORIGIN } from "./cave-area-adapter.js";
import { caveFacingCell, type CaveSemanticAction } from "./cave-interaction.js";
import { CaveStepController } from "./cave-step-controller.js";
import {
  FarmRepeatController,
  classifyInteriorFarmAction,
  classifySurfaceFarmAction,
  interiorCellSignature,
  surfaceCellSignature,
} from "./farm-repeat-controller.js";
import type { FishingHooks, FxAndFishing } from "./fx-and-fishing.js";
import { SemanticInput, type GridDir, type SemanticFrameEvents } from "./input/semantic-input.js";
import { LayoutCursorController } from "./layout-cursor.js";
import { PALETTE } from "./palette.js";
import { resolveTargetCell, type ResolvedTarget, type TargetArea } from "./target-resolver.js";
import { TentInterior } from "./tent-interior.js";
import { HudCue, type HudCallbacks } from "./ui/hud-view.js";
import type { ModalCallbacks } from "./ui/modal-layer.js";
import { IconKind } from "./ui/ui-icon.js";
import type { UiRoot } from "./ui/ui-root.js";
import { UI_COLORS } from "./ui/ui-theme.js";
import {
  cellCenter,
  facingCell,
  fishBobberHome,
  inReach,
  interiorGridPoint,
  raycastPointerCaveCell,
  raycastPointerCell,
  worldToCell,
  yawTowardCell,
} from "./world-coords.js";
import type { PlacementMode } from "./world-indicators.js";

export interface InteractionContext {
  readonly platform: PlatformApi;
  readonly content: ContentBundle;
  readonly camera: OrthographicCamera;
  readonly playerNode: Object3D;
  readonly areas: AreaDirector;
  readonly audio: AudioManager;
  readonly fx: FxAndFishing;
  readonly getUi: () => UiRoot;
  readonly getWorld: () => SimWorld | null;
  readonly isPlaying: () => boolean;
  readonly getNowSec: () => number;
  readonly showHeldTool: () => void;
  readonly playFarmerAction: (name: string) => void;
  readonly syncPoseToSim: () => void;
  readonly followCamera: () => void;
  readonly beginWake: (firstFaint: boolean) => void;
  readonly onCaveMonsterHit?: (monsterId: string, nowSec: number) => void;
  readonly onUnroundedAbsorb?: (monsterId: string, nowSec: number) => void;
  readonly onQueuerStep?: (groupId: string, nowSec: number) => void;
  readonly onPaintedDoorReveal?: (doorId: string, nowSec: number) => void;
  readonly onCaveBlockedBump?: (dx: number, dy: number) => void;
  readonly onCaveTransition?: () => void;
  readonly onBuildingPlaced: (kind: BuildingKind, anchor: Cell) => void;
}

const CAVE_LADDER_COOLDOWN_SEC = 0.9;
const FISH_CANCEL_PRIMARY_LOCK_MS = 150;
const DIALOGUE_CANCEL_PRIMARY_LOCK_MS = 200;

export function canContinueOrderingBuilding(
  world: SimWorld,
  kind: BuildingKind,
): { readonly ok: boolean; readonly reason: RejectReason } {
  const offer = world.buildingOffers().find((entry) => entry.id === kind);
  if (offer === undefined) {
    return { ok: false, reason: RejectReason.BuildingFull };
  }
  if (world.gold < offer.price) {
    return { ok: false, reason: RejectReason.NotEnoughGold };
  }
  return { ok: true, reason: RejectReason.None };
}

export class InteractionRouter {
  public readonly input = new SemanticInput();
  public readonly caveStep = new CaveStepController();
  public readonly farmRepeat = new FarmRepeatController();
  public readonly layoutCursor = new LayoutCursorController();

  private readonly ctx: InteractionContext;

  private placementState: PlacementMode | null = null;
  private editModeState = false;
  private ladderCooldownUntilSec = 0;

  private autoDialogueId: string | null = null;
  private merchantTalkId: string | null = null;
  private openShopAfterDialogue = false;
  private suppressAutoDialogueUntilSec = 0;
  private ignorePrimaryUntilMs = 0;
  private lastEvents: SemanticFrameEvents | null = null;

  constructor(ctx: InteractionContext) {
    this.ctx = ctx;
  }

  public get pressedKeys(): ReadonlySet<string> {
    return this.input.heldKeys;
  }

  public get placement(): PlacementMode | null {
    return this.placementState;
  }

  public get editMode(): boolean {
    return this.editModeState;
  }

  public get isLayoutMode(): boolean {
    return this.placementState !== null || this.editModeState;
  }

  public get mouseActive(): boolean {
    return this.input.aim.source === "pointer";
  }

  public get latestEvents(): SemanticFrameEvents | null {
    return this.lastEvents;
  }

  public clearInputState(reason = "transition"): void {
    this.input.clearInputState(reason);
    this.caveStep.reset();
    this.farmRepeat.reset();
    this.ctx.getUi().onPointerUp();
  }

  public pollFrame(
    snapshot: GamepadSnapshot,
    dtMs: number,
    nowMs: number,
  ): {
    readonly events: SemanticFrameEvents;
    readonly suppressMoveThisFrame: boolean;
  } {
    const events = this.input.pollFrame(snapshot, nowMs);
    this.lastEvents = events;
    const ui = this.ctx.getUi();
    const world = this.ctx.getWorld();

    if (events.gamepadDisconnected) {
      this.caveStep.reset();
      this.farmRepeat.reset();
    }

    // Welcome screen or blocking overlays consume semantic UI navigation first
    if (ui.welcome.isOpen) {
      ui.handleSemanticNavigation(
        events.moveCardinal,
        dtMs,
        events.confirmPressed,
        events.cancelPressed,
        false,
      );
      return { events, suppressMoveThisFrame: true };
    }

    if (!this.ctx.isPlaying() || world === null) {
      return { events, suppressMoveThisFrame: true };
    }

    if (ui.isBlockingWorld) {
      this.caveStep.reset();
      this.farmRepeat.reset();
      if (events.bagPressed && !ui.isDialogueOpen) {
        ui.toggleBag(world);
        this.clearInputState("close-bag");
        return { events, suppressMoveThisFrame: true };
      }
      const allowConfirm = nowMs >= this.ignorePrimaryUntilMs && events.confirmPressed;
      const nav = ui.handleSemanticNavigation(
        events.moveCardinal,
        dtMs,
        allowConfirm,
        events.cancelPressed,
        events.quickTransferPressed,
      );
      if (nav.closedOverlay) {
        this.ctx.audio.playUiClick();
        this.clearInputState("close-overlay");
      }
      return { events, suppressMoveThisFrame: true };
    }

    if (!this.ctx.fx.isShadeIdle) {
      this.caveStep.reset();
      this.farmRepeat.reset();
      return { events, suppressMoveThisFrame: true };
    }

    // Fishing cancellation & bite hook (Spec 3.3)
    if (this.ctx.fx.isFishing) {
      if (events.cancelPressed) {
        this.cancelFishing(world, nowMs, true);
        return { events, suppressMoveThisFrame: true };
      }
      if (events.anyMoveInput) {
        this.cancelFishing(world, nowMs, false);
        return { events, suppressMoveThisFrame: true };
      }
      if (events.primaryPressed && nowMs >= this.ignorePrimaryUntilMs) {
        if (this.ctx.fx.isBite) {
          this.ctx.fx.finishFish(world, true, this.createFishingHooks());
          this.ignorePrimaryUntilMs = nowMs + FISH_CANCEL_PRIMARY_LOCK_MS;
        }
      }
      return { events, suppressMoveThisFrame: true };
    }

    // Layout / Edit mode grid cursor & placement (Spec 3.6 & 4.3)
    if (this.isLayoutMode) {
      this.caveStep.reset();
      this.farmRepeat.reset();
      this.layoutCursor.update(events.moveCardinal, dtMs);
      if (events.cancelPressed) {
        this.exitLayoutMode();
        this.ctx.audio.playUiClick();
        return { events, suppressMoveThisFrame: true };
      }
      if ((events.confirmPressed || events.primaryPressed) && nowMs >= this.ignorePrimaryUntilMs) {
        if (this.placementState !== null) {
          this.confirmPlacement(this.layoutCursor.cell);
        } else if (this.editModeState) {
          this.pickEditTarget(this.layoutCursor.cell);
        }
      }
      return { events, suppressMoveThisFrame: true };
    }

    // Bag toggle
    if (events.bagPressed) {
      this.clearInputState("open-bag");
      ui.toggleBag(world);
      return { events, suppressMoveThisFrame: true };
    }

    // Hotbar switching: wheel / LB / RB (wrap) and Digits 1..hotbarSlots (no wrap)
    for (let i = 0; i < events.prevSlotCount; i += 1) {
      this.selectSlot(world.selectedSlot - 1);
    }
    for (let i = 0; i < events.nextSlotCount; i += 1) {
      this.selectSlot(world.selectedSlot + 1);
    }
    if (events.digitPressed !== null) {
      this.selectSlotByDigit(events.digitPressed);
    }

    // Cave evade: Shift / RT (primary) + Gamepad B (secondary when in cave, no modal, no fish, no layout)
    if (world.areaKind === "cave") {
      if (events.evadePressed || events.evadeSecondaryPressed) {
        const dir = events.moveCardinal ?? this.facingCaveDir(world);
        if (dir !== null) {
          this.dispatchCaveSemanticAction("evade", dir);
        }
      } else if (events.evadeHeld && events.moveJustPressed !== null) {
        this.dispatchCaveSemanticAction("evade", events.moveJustPressed);
      }
    }

    // Primary world action & farm hold-to-repeat (Spec 3.1)
    if (events.primaryPressed && nowMs >= this.ignorePrimaryUntilMs) {
      this.farmRepeat.onPrimaryPress();
      this.use(world, true);
    }
    if (events.primaryReleased) {
      this.farmRepeat.onPrimaryRelease();
    }
    if (nowMs >= this.ignorePrimaryUntilMs && this.farmRepeat.tickHold(events.primaryHeld, dtMs)) {
      this.tryFarmRepeatStep(world);
    }

    return { events, suppressMoveThisFrame: false };
  }

  public resolveCurrentTarget(world: SimWorld): ResolvedTarget {
    const area: TargetArea =
      world.areaKind === "cave" ? "cave" : world.indoors ? "interior" : "surface";
    const playerCell =
      area === "cave" && world.caveState !== null ? world.caveState.playerCell : this.playerCell();
    const pointerCell = this.input.aim.source === "pointer" ? this.tryMouseCell() : null;
    return resolveTargetCell(
      world,
      area,
      playerCell,
      this.ctx.playerNode.rotation.y,
      this.input.aim.source,
      pointerCell,
    );
  }

  public createHudCallbacks(): HudCallbacks {
    return {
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
        const world = this.ctx.getWorld();
        if (world !== null) {
          this.clearInputState("open-bag");
          this.ctx.getUi().toggleBag(world);
        }
      },
      isMuted: () => this.ctx.audio.isMuted,
      onToggleMute: () => {
        this.ctx.audio.toggleMute();
      },
    };
  }

  public createModalCallbacks(): ModalCallbacks {
    return {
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
      onShippingDeposit: (bagSlot, count) => {
        this.onShippingDeposit(bagSlot, count);
      },
      onShippingWithdraw: (shippingIndex, count) => {
        this.onShippingWithdraw(shippingIndex, count);
      },
      onShippingDepositAll: () => {
        this.onShippingDepositAll();
      },
      onUiClick: () => {
        this.ctx.audio.playUiClick();
      },
      onBuild: (kind) => {
        this.enterPlacementMode({ kind, relocateId: null, debug: false, intent: "order" });
      },
      onCancelBuild: (id) => {
        const result = this.ctx.getWorld()?.cancelBuilding(id);
        if (result !== undefined && !result.ok) {
          this.showFailure(result.reason);
        }
      },
      onMoveBuild: (id) => {
        const site = this.ctx.getWorld()?.buildings.find((entry) => entry.id === id);
        if (site === undefined) {
          return;
        }
        this.enterPlacementMode({ kind: site.kind, relocateId: id, debug: false, intent: "order" });
      },
      onUpgradeHouse: () => {
        this.enterPlacementMode({
          kind: "house",
          relocateId: null,
          debug: false,
          intent: "upgrade",
        });
      },
      onEditBuildings: () => {
        const ui = this.ctx.getUi();
        ui.modals.close();
        this.placementState = null;
        this.editModeState = true;
        ui.modals.setEditChrome(null);
        this.initLayoutCursor();
        this.clearInputState("enter-edit");
      },
      onDemolish: (id) => {
        const result = this.ctx.getWorld()?.beginDemolish(id);
        if (result !== undefined && !result.ok) {
          this.showFailure(result.reason);
          return;
        }
        this.ctx.getUi().modals.setEditChrome(null);
      },
      onRelocate: (id) => {
        const world = this.ctx.getWorld();
        if (world === null) {
          return;
        }
        const kind =
          id === world.home.id
            ? world.home.kind
            : world.buildings.find((site) => site.id === id)?.kind;
        if (kind === undefined) {
          return;
        }
        this.enterPlacementMode({ kind, relocateId: id, debug: false, intent: "edit" });
      },
      onTradeOffer: (offerId) => {
        const world = this.ctx.getWorld();
        if (world === null) {
          return;
        }
        const res = world.tradeOffer(offerId);
        if (!res.ok) {
          this.showFailure(res.reason);
          return;
        }
        this.ctx.audio.playSfx("coin");
        this.ctx.getUi().modals.refreshActive(world);
        this.ctx.showHeldTool();
      },
      onTakeLoreFurniture: (plane, x, y) => {
        const world = this.ctx.getWorld();
        if (world === null) {
          return;
        }
        const res = world.takeFurniture(plane, x, y);
        if (!res.ok) {
          this.showFailure(res.reason);
        }
      },
      onSelectPaintedDoor: (fromDoorId, targetDoorId) => {
        this.travelPaintedDoor(fromDoorId, targetDoorId);
      },
    };
  }

  public createFishingHooks(): FishingHooks {
    return {
      setBanner: (text, bite, keyHint, cancelHint) => {
        this.ctx.getUi().hud.setFishBanner(text, bite, keyHint, cancelHint ?? "");
      },
      playAction: (name) => {
        this.ctx.playFarmerAction(name);
      },
      showFailure: (reason) => {
        this.showFailure(reason);
      },
      getKeyHints: () => {
        const device = this.ctx.platform.getActiveInputDevice();
        return device === "gamepad"
          ? { primary: "A", cancel: "B" }
          : { primary: this.ctx.getWorld()?.text.prompts.keyUse ?? "空格", cancel: "Esc" };
      },
    };
  }

  public startDebugPlacement(kind: BuildingKind): void {
    this.enterPlacementMode({
      kind,
      relocateId: null,
      debug: true,
      intent: kind === "house" ? "upgrade" : "order",
    });
  }

  public onKeyDown(code: string, repeat: boolean): void {
    this.ctx.audio.unlock();
    if (!this.ctx.fx.isShadeIdle && this.ctx.isPlaying()) {
      return;
    }
    this.input.onKeyDown(code, repeat, this.ctx.platform.nowMs());
  }

  public onKeyUp(code: string): void {
    this.input.onKeyUp(code, this.ctx.platform.nowMs());
  }

  public onPointerMove(x: number, y: number): void {
    const movedEnough = this.input.onPointerMove(x, y);
    if (movedEnough) {
      this.ctx.platform.notifyInputActivity("kbm");
    }
    this.ctx.getUi().onPointerMove(x, y);

    if (this.isLayoutMode && movedEnough) {
      const cell = this.tryMouseCell();
      this.layoutCursor.onPointerMove(cell, true);
    }

    const world = this.ctx.getWorld();
    if (
      this.input.isPointerDown &&
      world !== null &&
      this.ctx.isPlaying() &&
      !this.ctx.getUi().isBlockingWorld &&
      !this.isLayoutMode &&
      !this.ctx.fx.isFishing &&
      this.ctx.fx.isShadeIdle &&
      world.areaKind === "outdoor" &&
      !world.indoors
    ) {
      const nowMs = this.ctx.platform.nowMs();
      const target = this.resolveCurrentTarget(world);
      if (this.farmRepeat.tryMouseDragCell(target.cell, target.inReach, nowMs)) {
        this.tryFarmActionOnSurfaceCell(world, target.cell, true);
      }
    }
  }

  public onPointerDown(x: number, y: number, button: number, shiftKey: boolean): void {
    this.ctx.audio.unlock();
    const nowMs = this.ctx.platform.nowMs();
    this.input.onPointerDown(x, y, button, nowMs);
    const ui = this.ctx.getUi();
    const world = this.ctx.getWorld();
    const consumed = ui.onPointerDown(x, y, button, shiftKey);

    if (!consumed && this.ctx.isPlaying() && !ui.isBlockingWorld && world !== null) {
      if (this.ctx.fx.isFishing) {
        if (button === 2) {
          this.cancelFishing(world, nowMs, true);
        } else if (button === 0 && this.ctx.fx.isBite) {
          this.ctx.fx.finishFish(world, true, this.createFishingHooks());
          this.ignorePrimaryUntilMs = nowMs + FISH_CANCEL_PRIMARY_LOCK_MS;
        }
        return;
      }

      if (this.placementState !== null) {
        if (button === 2) {
          this.exitLayoutMode();
          this.ctx.audio.playUiClick();
        } else if (button === 0) {
          const cell = this.tryMouseCell();
          if (cell !== null) {
            this.layoutCursor.onPointerMove(cell, true);
          }
          this.confirmPlacement(this.layoutCursor.cell);
        }
        return;
      }

      if (this.editModeState) {
        if (button === 2) {
          this.exitLayoutMode();
          this.ctx.audio.playUiClick();
        } else if (button === 0) {
          const cell = this.tryMouseCell();
          if (cell !== null) {
            this.layoutCursor.onPointerMove(cell, true);
          }
          this.pickEditTarget(this.layoutCursor.cell);
        }
        return;
      }

      if (button === 0 && nowMs >= this.ignorePrimaryUntilMs) {
        const target = this.resolveCurrentTarget(world);
        if (world.areaKind === "outdoor" && !world.indoors) {
          this.farmRepeat.onMouseDragStart(target.inReach ? target.cell : null, nowMs);
        }
        this.use(world, false);
      }
    }
  }

  public onPointerUp(button = 0): void {
    this.input.onPointerUp(button, this.ctx.platform.nowMs());
    if (button === 0) {
      this.farmRepeat.onMouseDragEnd();
    }
    this.ctx.getUi().onPointerUp();
  }

  public onPointerLeave(): void {
    this.input.onPointerLeave();
  }

  public onWheel(deltaPx: number): void {
    const ui = this.ctx.getUi();
    if (ui.onWheel(deltaPx)) {
      return;
    }
    if (this.ctx.isPlaying() && !ui.isBlockingWorld && this.ctx.getWorld() !== null) {
      this.input.onWheel(deltaPx, this.ctx.platform.nowMs());
    }
  }

  public onBlur(): void {
    this.clearInputState("blur");
  }

  public dispatchCaveSemanticAction(
    action: CaveSemanticAction,
    payload: { readonly cell?: Cell; readonly dx?: number; readonly dy?: number },
  ): void {
    const world = this.ctx.getWorld();
    if (
      world?.areaKind !== "cave" ||
      world.caveState === null ||
      this.ctx.getUi().isBlockingWorld ||
      this.isLayoutMode ||
      !this.ctx.fx.isShadeIdle
    ) {
      return;
    }
    const prevDay = world.day;
    const playerCell = world.caveState.playerCell;

    if (action === "evade") {
      const dx = payload.dx ?? 0;
      const dy = payload.dy ?? 0;
      if (Math.abs(dx) + Math.abs(dy) !== 1) return;
      this.ctx.playerNode.rotation.set(0, Math.atan2(dx, dy), 0);
      this.caveStep.reset();
      const res = world.caveEvade(dx, dy);
      if (res.ok) {
        this.ctx.audio.playSfx("uiClick", -0.15);
        this.handleCaveTurnResult(world, prevDay, res);
      } else {
        this.ctx.onCaveBlockedBump?.(dx, dy);
      }
      return;
    }

    const cell = payload.cell;
    if (cell === undefined) return;
    const targetWorldPos = new Vector3(
      CAVE_ORIGIN.x + cell.x + 0.5,
      0.35,
      CAVE_ORIGIN.z + cell.y + 0.5,
    );

    if (action === "shove") {
      this.triggerSwing();
      const res = world.caveShove(cell);
      if (res.ok) {
        this.ctx.audio.playSfx("tuantuanHit", -0.12);
        this.ctx.fx.spawnBurst(targetWorldPos, PALETTE.dirt, 5);
        this.handleCaveTurnResult(world, prevDay, res);
      } else if (res.reason === RejectReason.BadCell) {
        this.ctx.onCaveBlockedBump?.(cell.x - playerCell.x, cell.y - playerCell.y);
      } else {
        this.showFailure(res.reason);
      }
      return;
    }

    this.triggerSwing();
    const res = world.caveHitMonster(cell);
    if (res.ok) {
      const hitEv = res.caveEvents.find((ev) => ev.kind === "monsterHit");
      if (hitEv?.kind === "monsterHit" && hitEv.monsterKind === "toddler") {
        this.ctx.audio.playSfx("toddlerHit", hitEv.killed ? -0.1 : 0);
      } else {
        this.ctx.audio.playSfx("tuantuanHit");
      }
      this.ctx.fx.spawnBurst(targetWorldPos, PALETTE.dirt, 7);
      this.handleCaveTurnResult(world, prevDay, res);
    } else {
      this.showFailure(res.reason);
    }
  }

  public tryMouseCell(): Cell | null {
    if (!this.input.aim.isPointerInside) {
      return null;
    }
    const metrics = this.ctx.platform.getViewportMetrics();
    const world = this.ctx.getWorld();
    if (world?.areaKind === "cave") {
      const layer = world.currentCaveLayer ?? world.caveLayer1;
      return raycastPointerCaveCell(
        this.input.aim.x,
        this.input.aim.y,
        metrics.width,
        metrics.height,
        this.ctx.camera,
        CAVE_ORIGIN,
        layer.width,
        layer.height,
      );
    }
    return raycastPointerCell(
      this.input.aim.x,
      this.input.aim.y,
      metrics.width,
      metrics.height,
      this.ctx.camera,
    );
  }

  public selectSlot(slot: number): void {
    const world = this.ctx.getWorld();
    if (world === null) {
      return;
    }
    const count = Math.max(1, world.hotbarSlots);
    const index = ((slot % count) + count) % count;
    const changed = index !== world.selectedSlot;
    world.selectSlot(index);
    if (changed) {
      this.ctx.audio.playUiClick();
    }
    this.ctx.showHeldTool();
    this.ctx.getUi().modals.refreshActive(world);
  }

  public selectSlotByDigit(digit: number): boolean {
    const world = this.ctx.getWorld();
    if (world === null) {
      return false;
    }
    if (digit < 1 || digit > world.hotbarSlots) {
      return false;
    }
    const index = digit - 1;
    const changed = index !== world.selectedSlot;
    world.selectSlot(index);
    if (changed) {
      this.ctx.audio.playUiClick();
    }
    this.ctx.showHeldTool();
    this.ctx.getUi().modals.refreshActive(world);
    return true;
  }

  public presentAutoDialogue(): void {
    const world = this.ctx.getWorld();
    const ui = this.ctx.getUi();
    if (
      world === null ||
      ui.isDialogueOpen ||
      this.ctx.fx.isFishing ||
      this.ctx.getNowSec() < this.suppressAutoDialogueUntilSec
    ) {
      return;
    }
    const auto = world.takeAutoDialogue();
    if (auto === null) {
      return;
    }
    this.autoDialogueId = auto.id;
    this.openShopAfterDialogue = false;
    this.clearInputState("open-dialogue");
    ui.startDialogue(world.text.prompts.merchantName, auto.lines, world.text.continue);
  }

  public onDialogueFinished(): void {
    const world = this.ctx.getWorld();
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
      this.ctx.getUi().openShop(world);
    }
    this.openShopAfterDialogue = false;
  }

  public onDialogueCancelled(): void {
    const world = this.ctx.getWorld();
    const nowMs = this.ctx.platform.nowMs();
    this.ignorePrimaryUntilMs = nowMs + DIALOGUE_CANCEL_PRIMARY_LOCK_MS;
    this.openShopAfterDialogue = false;

    if (world !== null) {
      if (this.autoDialogueId !== null) {
        const id = this.autoDialogueId;
        this.autoDialogueId = null;
        world.completeAutoDialogue(id);
        this.suppressAutoDialogueUntilSec = this.ctx.getNowSec() + 0.5;
      }
      if (this.merchantTalkId !== null) {
        const id = this.merchantTalkId;
        this.merchantTalkId = null;
        world.completeMerchantTalk(id);
      }
    }
    this.clearInputState("dialogue-cancel");
  }

  public showFailure(reason: RejectReason): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    const ui = this.ctx.getUi();
    const nowSec = this.ctx.getNowSec();
    switch (reason) {
      case RejectReason.NotEnoughStamina:
        ui.hud.cue(HudCue.Stamina, true, false, nowSec);
        break;
      case RejectReason.NotEnoughGold:
        ui.hud.cue(HudCue.Gold, true, false, nowSec);
        break;
      case RejectReason.MissingSeed:
      case RejectReason.MissingItem:
        ui.hud.cue(HudCue.Hotbar, true, false, nowSec);
        break;
      case RejectReason.InventoryFull:
        ui.hud.cue(HudCue.Hotbar, true, false, nowSec);
        ui.toasts.push(world.describe(reason), IconKind.Alert, UI_COLORS.berry);
        break;
      case RejectReason.SaveFailed:
        ui.toasts.push(world.text.saveFailed, IconKind.Alert, UI_COLORS.berry);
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
      case RejectReason.ShippingFull:
      case RejectReason.NotSellable:
        ui.toasts.push(world.describe(reason), IconKind.Alert, UI_COLORS.berry);
        break;
    }
  }

  public runSmokeStep(smokeMode: SmokeMode, frames: number): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    const ui = this.ctx.getUi();

    if (
      smokeMode !== "dialogue" &&
      this.autoDialogueId !== null &&
      ui.isDialogueOpen &&
      frames <= 4
    ) {
      ui.advanceDialogue();
      return;
    }

    if (smokeMode === "shop") {
      if (frames === 6) {
        world.debug.completeQuest();
        world.debug.setRodGift(RodGiftState.Delivered);
        world.debug.setRestTold(true);
        this.ctx.playerNode.position.copy(cellCenter({ x: 12, y: 4 }));
        this.ctx.syncPoseToSim();
        world.debug.giveItem("fruit", 2);
        world.debug.giveItem("taro", 1);
        world.debug.addGold(30);
        this.performOnCell({ x: 12, y: 4 }, SimWorld.boatCell);
      } else if (frames === 7) {
        ui.advanceDialogue();
      }
    } else if (smokeMode === "farmActions") {
      if (frames === 8) {
        ui.handleEscape();
        this.ctx.playerNode.position.copy(cellCenter({ x: 9, y: 7 }));
        this.ctx.playerNode.rotation.set(0, Math.PI, 0);
        this.ctx.syncPoseToSim();
        this.ctx.followCamera();
        this.selectSlot(0);
        this.performOnCell({ x: 9, y: 7 }, { x: 9, y: 8 });
        this.selectSlot(this.slotHolding("taro_seed"));
        this.performOnCell({ x: 9, y: 7 }, { x: 9, y: 8 });
        this.performOnCell({ x: 9, y: 7 }, { x: 10, y: 8 });
      } else if (frames === 14) {
        this.selectSlot(this.slotHolding("watering_can"));
        this.performOnCell({ x: 9, y: 7 }, { x: 9, y: 8 });
        this.selectSlot(0);
        this.faceCell({ x: 10, y: 8 });
      }
    } else if (smokeMode === "bag" && frames === 6) {
      world.debug.giveItem("fruit", 2);
      world.debug.giveItem("satchel", 1);
      this.selectSlot(this.slotHolding("taro_seed"));
      ui.toggleBag(world);
    } else if (smokeMode === "bagExpanded" && frames === 6) {
      world.debug.giveItem("satchel", 1);
      world.debug.equipPack("satchel");
      world.debug.giveItem("fruit", 2);
      world.debug.giveItem("fish", 1);
      world.debug.giveItem("taro", 3);
      world.quickMoveSlot(this.slotHolding("taro_seed"));
      this.selectSlot(this.slotHolding("watering_can"));
      ui.toggleBag(world);
    }
  }

  private enterPlacementMode(mode: PlacementMode): void {
    const ui = this.ctx.getUi();
    ui.modals.close();
    this.editModeState = false;
    ui.modals.setEditChrome(null);
    this.placementState = mode;
    this.initLayoutCursor();
    this.clearInputState("enter-placement");
  }

  private initLayoutCursor(): void {
    const pointerCell = this.input.aim.source === "pointer" ? this.tryMouseCell() : null;
    const initial = pointerCell ?? facingCell(this.playerCell(), this.ctx.playerNode.rotation.y);
    this.layoutCursor.enter(initial);
  }

  private exitLayoutMode(): void {
    this.placementState = null;
    this.editModeState = false;
    this.layoutCursor.exit();
    this.ctx.getUi().modals.setEditChrome(null);
    this.clearInputState("exit-layout");
  }

  private cancelFishing(world: SimWorld, nowMs: number, clearInputs: boolean): void {
    this.ctx.fx.finishFish(world, false, this.createFishingHooks());
    this.ignorePrimaryUntilMs = nowMs + FISH_CANCEL_PRIMARY_LOCK_MS;
    if (clearInputs) {
      this.clearInputState("fish-cancel");
    }
  }

  private facingCaveDir(world: SimWorld): GridDir | null {
    if (world.caveState === null) {
      return null;
    }
    const faced = caveFacingCell(world.caveState.playerCell, this.ctx.playerNode.rotation.y);
    return {
      dx: faced.x - world.caveState.playerCell.x,
      dy: faced.y - world.caveState.playerCell.y,
    };
  }

  private onHandSlotClicked(): void {
    const world = this.ctx.getWorld();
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
    const world = this.ctx.getWorld();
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
      if (world.stamina >= world.staminaMax && world.hp >= world.maxHp) {
        this.ctx.getUi().hud.cue(HudCue.Stamina, false, true, this.ctx.getNowSec());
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
    const world = this.ctx.getWorld();
    if (world === null) return;
    world.moveSlot(from, to);
    this.ctx.showHeldTool();
    this.ctx.getUi().modals.refreshActive(world);
  }

  private onMoveOne(from: number, to: number): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    world.moveOneFromSlot(from, to);
    this.ctx.showHeldTool();
    this.ctx.getUi().modals.refreshActive(world);
  }

  private onQuickMove(slot: number): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    world.quickMoveSlot(slot);
    this.ctx.showHeldTool();
    this.ctx.getUi().modals.refreshActive(world);
  }

  private onSortBag(): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    world.sortBag();
    this.ctx.audio.playUiClick();
    this.ctx.showHeldTool();
    this.ctx.getUi().modals.refreshActive(world);
  }

  private onEquipPackSlot(slot: number): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    const res = world.equipPackSlot(slot);
    if (!res.ok) {
      this.showFailure(res.reason);
      this.ctx.getUi().modals.cuePackSlotDenied(this.ctx.getNowSec());
    }
    this.ctx.showHeldTool();
    this.ctx.getUi().modals.refreshActive(world);
  }

  private onUnequipPack(): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    const res = world.unequipPack();
    if (!res.ok) {
      this.showFailure(res.reason);
      const ui = this.ctx.getUi();
      ui.modals.cuePackSlotDenied(this.ctx.getNowSec());
      if (res.reason === RejectReason.InventoryFull) {
        ui.toasts.push(world.text.prompts.packUnequipBlocked, IconKind.Bag, UI_COLORS.berry);
      }
    }
    this.ctx.showHeldTool();
    this.ctx.getUi().modals.refreshActive(world);
  }

  private onBuyItem(itemId: string): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    const res = world.buy(itemId, 1);
    if (res.ok) {
      this.ctx.audio.playSfx("coin");
    } else {
      this.showFailure(res.reason);
    }
    this.ctx.getUi().modals.refreshActive(world);
  }

  private onSellItem(itemId: string, count: number): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    const res = world.sell(itemId, count);
    if (res.ok) {
      this.ctx.audio.playSfx("coin");
    } else {
      this.showFailure(res.reason);
    }
    this.ctx.getUi().modals.refreshActive(world);
  }

  private onShippingDeposit(bagSlot: number, count: number): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    const res = world.depositToShippingBox(bagSlot, count);
    const ui = this.ctx.getUi();
    if (!res.ok) {
      this.showFailure(res.reason);
    } else {
      this.ctx.audio.playUiClick();
      if (res.partial) {
        ui.toasts.push(`出货箱满了，已放入 ${res.moved} 个。`, IconKind.Alert, UI_COLORS.berry);
      }
    }
    this.ctx.showHeldTool();
    ui.modals.refreshActive(world);
  }

  private onShippingWithdraw(shippingIndex: number, count: number): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    const res = world.withdrawFromShippingBox(shippingIndex, count);
    const ui = this.ctx.getUi();
    if (!res.ok) {
      this.showFailure(res.reason);
    } else {
      this.ctx.audio.playUiClick();
      if (res.partial) {
        ui.toasts.push(`背包满了，仅取回 ${res.moved} 个。`, IconKind.Alert, UI_COLORS.berry);
      }
    }
    this.ctx.showHeldTool();
    ui.modals.refreshActive(world);
  }

  private onShippingDepositAll(): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    const res = world.depositAllShippable();
    const ui = this.ctx.getUi();
    if (!res.ok) {
      if (res.reason === RejectReason.ShippingFull) {
        this.showFailure(res.reason);
      }
    } else {
      this.ctx.audio.playUiClick();
      if (res.partial) {
        ui.toasts.push("出货箱满了，部分物品未放入。", IconKind.Alert, UI_COLORS.berry);
      }
    }
    this.ctx.showHeldTool();
    ui.modals.refreshActive(world);
  }

  private onEatSlot(slot: number): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    const hpBefore = world.hp;
    const res = world.eatSlot(slot);
    if (res.ok) {
      const origin = this.ctx.playerNode.position.clone().add(new Vector3(0, 0.8, 0));
      this.ctx.fx.spawnBurst(origin, PALETTE.leafLight, 6);
      const healedHp = world.hp - hpBefore;
      if (world.areaKind === "cave" && healedHp > 0) {
        this.ctx
          .getUi()
          .floatingText.spawn(
            this.ctx.playerNode.position.clone().add(new Vector3(0, 1.55, 0)),
            `+${String(healedHp)} 生命`,
            "#5FA360",
          );
      }
    } else if (world.stamina >= world.staminaMax && world.hp >= world.maxHp) {
      this.ctx.getUi().hud.cue(HudCue.Stamina, false, true, this.ctx.getNowSec());
    } else {
      this.showFailure(res.reason);
    }
    this.ctx.getUi().modals.refreshActive(world);
  }

  private heldAction(): string {
    const world = this.ctx.getWorld();
    if (world === null) return "";
    const stack = world.bag.slot(world.selectedSlot);
    if (stack === null) return "";
    const def = world.catalog.find(stack.id);
    if (def === null) return "";
    return findBehavior(def, "tool")?.action ?? "";
  }

  private holdingSeed(): boolean {
    const world = this.ctx.getWorld();
    if (world === null) return false;
    const stack = world.bag.slot(world.selectedSlot);
    if (stack === null) return false;
    const def = world.catalog.find(stack.id);
    return def !== null && findBehavior(def, "seed") !== null;
  }

  private use(world: SimWorld, fromKeyboardOrGamepad: boolean): void {
    if (this.ctx.getUi().isBlockingWorld || !this.ctx.fx.isShadeIdle) {
      return;
    }
    if (this.ctx.fx.isBite) {
      this.ctx.fx.finishFish(world, true, this.createFishingHooks());
      return;
    }
    if (this.ctx.fx.isFishing) {
      return;
    }
    if (world.areaKind === "cave") {
      this.useInCave(world, fromKeyboardOrGamepad);
      return;
    }
    if (world.indoors) {
      this.useInside(false);
      return;
    }

    const playerCell = this.playerCell();
    const resolved = this.resolveCurrentTarget(world);

    if (resolved.source === "pointer" && !resolved.inReach) {
      if (fromKeyboardOrGamepad) {
        // Spec 1.3: Space/A on out-of-reach pointer cell -> no action, no facing change, subtle blocked bump
        const dx = Math.sign(resolved.cell.x - playerCell.x);
        const dy = Math.sign(playerCell.y - resolved.cell.y);
        this.ctx.onCaveBlockedBump?.(dx, dy);
      } else {
        this.faceCell(resolved.cell);
      }
      return;
    }

    this.performOnCell(playerCell, resolved.cell);
  }

  private tryFarmRepeatStep(world: SimWorld): void {
    if (this.ctx.getUi().isBlockingWorld || !this.ctx.fx.isShadeIdle || this.ctx.fx.isFishing) {
      this.farmRepeat.stopHold();
      return;
    }
    if (world.areaKind === "cave") {
      return;
    }
    if (world.indoors) {
      this.useInside(true);
      return;
    }
    const resolved = this.resolveCurrentTarget(world);
    if (!resolved.inReach) {
      return;
    }
    this.tryFarmActionOnSurfaceCell(world, resolved.cell, true);
  }

  private tryFarmActionOnSurfaceCell(world: SimWorld, cell: Cell, isRepeat: boolean): void {
    const kind = classifySurfaceFarmAction(world, cell);
    if (kind === null) {
      return;
    }
    const beforeSig = surfaceCellSignature(world, cell);
    if (isRepeat && this.farmRepeat.shouldSkipSignature(beforeSig)) {
      return;
    }
    const playerCell = this.playerCell();
    if (!sameCell(cell, playerCell)) {
      this.faceCell(cell);
    }
    const prevDay = world.day;
    let res: CommandResult;
    this.triggerSwing();
    if (kind === "harvest") {
      res = world.harvest(cell);
      if (res.ok) {
        this.ctx.audio.playHarvest();
        this.ctx.fx.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.25, 0)), PALETTE.clay, 8);
      }
    } else if (kind === "till") {
      res = world.till(cell);
      if (res.ok) {
        this.ctx.audio.playSfx("till");
        this.ctx.fx.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.12, 0)), PALETTE.dirt, 7);
      }
    } else if (kind === "plant") {
      res = world.plant(cell);
      if (res.ok) {
        this.ctx.audio.playSfx("plant");
        this.ctx.fx.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.16, 0)), PALETTE.leafLight, 6);
      }
    } else {
      res = world.water(cell);
      if (res.ok) {
        this.ctx.audio.playSfx("water");
        this.ctx.fx.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.16, 0)), PALETTE.sea, 8);
      }
    }

    if (res.ok) {
      this.farmRepeat.recordSuccessSignature(surfaceCellSignature(world, cell));
      if (res.fainted || world.day > prevDay) {
        this.farmRepeat.stopHold();
        this.ctx.beginWake(res.firstFaint);
      }
    } else {
      this.farmRepeat.stopHold();
      this.showFailure(res.reason);
    }
  }

  private performOnCell(playerCell: Cell, cell: Cell): void {
    const world = this.ctx.getWorld();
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
        this.clearInputState("open-dialogue");
        this.ctx
          .getUi()
          .startDialogue(world.text.prompts.merchantName, talk.lines, world.text.continue);
      } else if (!talk.ok) {
        this.showFailure(talk.reason);
      }
      return;
    }

    const terrain = world.terrainAt(cell);
    const drift = world.beachDrift;
    if (drift !== null && sameCell(drift, cell)) {
      this.triggerSwing();
      const picked = world.pickDriftRelic(cell);
      if (picked.ok) {
        this.ctx.audio.playSfx("fragmentPickup");
        this.ctx.fx.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.25, 0)), "#FFE2B0", 8);
        this.checkRollover(prevDay, picked);
      } else {
        this.showFailure(picked.reason);
      }
      return;
    }

    const shellId = world.shellAt(cell);
    if (shellId !== null) {
      this.triggerSwing();
      const picked = world.pickShell(cell);
      if (picked.ok) {
        this.ctx.audio.playShellPickup(shellId);
        this.ctx.fx.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.2, 0)), PALETTE.sand, 6);
        this.checkRollover(prevDay, picked);
      } else {
        this.showFailure(picked.reason);
      }
      return;
    }

    if (terrain === Terrain.CaveEntrance) {
      const nowSec = this.ctx.getNowSec();
      if (!this.ctx.fx.isShadeIdle || nowSec < this.ladderCooldownUntilSec) {
        return;
      }
      const started = this.ctx.fx.shadeThen(() => {
        const entered = world.enterCave();
        if (!entered.ok) {
          this.showFailure(entered.reason);
          return;
        }
        const spawn = world.caveState?.playerCell ?? world.caveLayer1.spawnCell;
        this.ctx.playerNode.position.set(
          CAVE_ORIGIN.x + spawn.x + 0.5,
          0,
          CAVE_ORIGIN.z + spawn.y + 0.5,
        );
        this.ctx.playerNode.rotation.set(0, 0, 0);
        this.ctx.syncPoseToSim();
        this.ctx.areas.applyVisibility(world, () => undefined);
      });
      if (started) {
        this.ladderCooldownUntilSec = nowSec + CAVE_LADDER_COOLDOWN_SEC;
        this.clearInputState("enter-cave");
        this.ctx.onCaveTransition?.();
        this.ctx.audio.playLadderSequence(false);
      }
      return;
    }

    if (terrain === Terrain.Rock) {
      this.triggerSwing();
      const smashed = world.smashRock(cell);
      if (smashed.ok) {
        if (world.terrainAt(cell) === Terrain.Rock) {
          this.ctx.audio.playSfx("rockHit");
        } else {
          this.ctx.audio.playSfx("rockBreak");
          if (world.terrainAt(cell) === Terrain.CaveEntrance) {
            this.ctx
              .getUi()
              .toasts.push(world.text.feedback.caveRevealed, IconKind.Alert, UI_COLORS.terracotta);
          }
        }
        this.ctx.fx.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.35, 0)), PALETTE.dirt, 8);
        this.checkRollover(prevDay, smashed);
      } else {
        if (smashed.reason === RejectReason.BadCell) {
          this.ctx.audio.playSfx("rockHit");
        }
        this.showFailure(smashed.reason);
      }
      return;
    }

    if (terrain === Terrain.Bush) {
      this.triggerSwing();
      if (!world.fruitReady(cell)) {
        return;
      }
      const forage = world.forage(cell);
      if (forage.ok) {
        this.ctx.audio.playHarvest();
        this.ctx.fx.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.35, 0)), PALETTE.berry, 6);
        this.checkRollover(prevDay, forage);
      } else {
        this.showFailure(forage.reason);
      }
      return;
    }

    if (world.isMature(cell)) {
      this.tryFarmActionOnSurfaceCell(world, cell, false);
      return;
    }

    if (terrain === Terrain.Pond && this.heldAction() === "water") {
      this.triggerSwing();
      const refill = world.refillCan(cell);
      if (refill.ok) {
        this.ctx.audio.playSfx("water");
        this.ctx.fx.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.2, 0)), PALETTE.sea, 8);
      } else {
        this.showFailure(refill.reason);
      }
      return;
    }

    const signId = world.signAt(cell);
    if (signId !== null) {
      this.triggerSwing();
      const cancelled = world.cancelJob(signId);
      if (!cancelled.ok) {
        this.showFailure(cancelled.reason);
      }
      return;
    }

    if (world.canOpenShippingBox(cell)) {
      this.clearInputState("open-shipping");
      this.ctx.getUi().openShipping(world);
      return;
    }

    if (terrain === Terrain.Soil || terrain === Terrain.Greenhouse) {
      if (this.tryPlaceSprinkler(cell, prevDay)) {
        return;
      }
      if (this.handleSoilAction(cell)) {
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
          this.ctx.playFarmerAction("fish_cast");
          this.ctx.fx.startFish(world, this.createFishingHooks());
          this.ctx.fx.spawnBurst(fishBobberHome(), PALETTE.sea, 6);
        } else if (cast.fainted || world.day > prevDay) {
          this.ctx.beginWake(cast.firstFaint);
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
    const world = this.ctx.getWorld();
    if (world === null) return false;
    const def = world.heldDef;
    if (def === null) return false;

    if (findBehavior(def, "food") !== null) {
      if (world.stamina >= world.staminaMax && world.hp >= world.maxHp) {
        this.ctx.getUi().hud.cue(HudCue.Stamina, false, true, this.ctx.getNowSec());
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

  private handleSoilAction(cell: Cell): boolean {
    const world = this.ctx.getWorld();
    if (world === null) return false;
    const action = this.heldAction();

    if (action === "till" && !world.isTilled(cell)) {
      this.tryFarmActionOnSurfaceCell(world, cell, false);
      return true;
    }

    if (this.holdingSeed() && world.isTilled(cell) && !world.hasCrop(cell)) {
      this.tryFarmActionOnSurfaceCell(world, cell, false);
      return true;
    }

    if (action === "water") {
      if (!world.isTilled(cell) || world.isWatered(cell)) {
        return true;
      }
      this.tryFarmActionOnSurfaceCell(world, cell, false);
      return true;
    }

    return false;
  }

  private tryPlaceSprinkler(cell: Cell, prevDay: number): boolean {
    const world = this.ctx.getWorld();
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
      this.ctx.fx.spawnBurst(cellCenter(cell).add(new Vector3(0, 0.2, 0)), PALETTE.sea, 6);
      this.checkRollover(prevDay, placed);
    } else {
      this.showFailure(placed.reason);
    }
    return true;
  }

  private confirmPlacement(cell: Cell | null): void {
    const world = this.ctx.getWorld();
    const mode = this.placementState;
    if (world === null || mode === null || cell === null) {
      return;
    }
    const result =
      mode.intent === "upgrade"
        ? mode.debug
          ? world.debug.placeHouse(cell)
          : world.orderHouseUpgrade(cell)
        : mode.intent === "edit" && mode.relocateId !== null
          ? world.beginRelocate(mode.relocateId, cell)
          : mode.debug
            ? world.debug.placeBuilding(mode.kind, cell)
            : mode.relocateId !== null
              ? world.relocateBuilding(mode.relocateId, cell)
              : world.orderBuilding(mode.kind, cell);
    if (result.ok) {
      this.ctx.onBuildingPlaced(mode.kind, cell);
      // Spec 3.6: continuous placement for shop building orders
      if (mode.intent === "order" && mode.relocateId === null && !mode.debug) {
        const cont = canContinueOrderingBuilding(world, mode.kind);
        if (cont.ok) {
          return;
        }
        this.exitLayoutMode();
        this.showFailure(cont.reason);
        return;
      }
      this.exitLayoutMode();
    } else {
      this.showFailure(result.reason);
    }
  }

  private pickEditTarget(cell: Cell | null): void {
    const world = this.ctx.getWorld();
    if (world === null || cell === null) {
      return;
    }
    const homeDef = this.ctx.content.buildings.find((entry) => entry.id === world.home.kind);
    if (
      homeDef !== undefined &&
      world.home.stage === "built" &&
      world.home.job === "none" &&
      footprintCells(homeDef, world.home.anchor).some((spot) => sameCell(spot, cell))
    ) {
      this.ctx
        .getUi()
        .modals.setEditChrome({ id: world.home.id, name: homeDef.name, canDemolish: false });
      return;
    }
    for (const site of world.buildings) {
      const def = this.ctx.content.buildings.find((entry) => entry.id === site.kind);
      if (
        def === undefined ||
        site.stage !== "built" ||
        site.job !== "none" ||
        !footprintCells(def, site.anchor).some((spot) => sameCell(spot, cell))
      ) {
        continue;
      }
      this.ctx.getUi().modals.setEditChrome({ id: site.id, name: def.name, canDemolish: true });
      return;
    }
  }

  private tryFurniture(world: SimWorld, pos: Vector3): boolean {
    const held = world.heldFurniture();
    const host =
      world.location === "tent"
        ? this.ctx.areas.homeView(world).root
        : this.ctx.areas.getRoom(world.location)?.root;
    const kind =
      world.location === "tent"
        ? world.home.kind
        : world.buildings.find((site) => site.id === world.location)?.kind;
    if (host === undefined || kind === undefined) {
      return false;
    }
    const grid = world.interiorOf(kind);
    if (grid === null) {
      return false;
    }
    host.updateWorldMatrix(true, true);
    const bounds = new Box3().setFromObject(host);
    if (bounds.isEmpty()) {
      return false;
    }
    const reach = 0.75 * 0.75;
    const best = { plane: "floor" as FurniturePlane, x: 0, y: 0, dist: reach + 1 };
    const nearer = (plane: FurniturePlane, x: number, y: number): void => {
      const point = interiorGridPoint(bounds, grid, x, y);
      const dx = pos.x - point.x;
      const dz = pos.z - point.z;
      const dist = dx * dx + dz * dz;
      if (dist > reach || dist > best.dist) {
        return;
      }
      best.plane = plane;
      best.x = x;
      best.y = y;
      best.dist = dist;
    };
    if (held !== null) {
      for (let y = 0; y < grid.depth; y += 1) {
        for (let x = 0; x < grid.width; x += 1) {
          const exists =
            held.plane === "floor" ? floorExists(grid, x, y) : wallSide(grid, x, y) !== null;
          if (exists) {
            nearer(held.plane, x, y);
          }
        }
      }
    } else {
      for (const piece of world.furnitureIn(
        world.location === "tent" ? world.home.id : world.location,
      )) {
        nearer(piece.plane, piece.x, piece.y);
      }
    }
    if (best.dist > reach) {
      return false;
    }
    if (held !== null) {
      this.finishInterior(world.placeFurniture(best.plane, best.x, best.y));
    } else {
      const buildingId = world.location === "tent" ? world.home.id : world.location;
      const piece = world
        .furnitureIn(buildingId)
        .find((entry) => entry.plane === best.plane && entry.x === best.x && entry.y === best.y);
      const def = piece !== undefined ? world.catalog.find(piece.itemId) : null;
      const lore = def !== null ? findBehavior(def, "lore") : null;
      if (lore !== null) {
        this.clearInputState("open-lore");
        this.ctx.getUi().openLore(world, lore.loreId, {
          plane: best.plane,
          x: best.x,
          y: best.y,
        });
      } else {
        this.finishInterior(world.takeFurniture(best.plane, best.x, best.y));
      }
    }
    return true;
  }

  private useInCave(world: SimWorld, fromKeyboardOrGamepad: boolean): void {
    const cave = world.caveState;
    if (cave === null) {
      return;
    }
    const playerCell = cave.playerCell;
    const resolved = this.resolveCurrentTarget(world);
    const target = resolved.caveTarget;

    if (resolved.source === "pointer" && !resolved.actionable) {
      const dx = Math.sign(resolved.cell.x - playerCell.x);
      const dy = Math.sign(resolved.cell.y - playerCell.y);
      if (fromKeyboardOrGamepad) {
        if (!resolved.inReach) {
          this.ctx.onCaveBlockedBump?.(dx, dy);
        }
      } else if (dx !== 0 || dy !== 0) {
        this.ctx.playerNode.rotation.set(0, Math.atan2(dx, dy), 0);
      }
      return;
    }

    if (target === null) {
      return;
    }

    const dx = target.cell.x - playerCell.x;
    const dy = target.cell.y - playerCell.y;
    if (dx !== 0 || dy !== 0) {
      this.ctx.playerNode.rotation.set(0, Math.atan2(dx, dy), 0);
    }

    const targetWorldPos = new Vector3(
      CAVE_ORIGIN.x + target.cell.x + 0.5,
      0.35,
      CAVE_ORIGIN.z + target.cell.y + 0.5,
    );
    const prevDay = world.day;

    if (target.kind === "exit") {
      const nowSec = this.ctx.getNowSec();
      if (!target.actionable || !this.ctx.fx.isShadeIdle || nowSec < this.ladderCooldownUntilSec) {
        return;
      }
      const started = this.ctx.fx.shadeThen(() => {
        const exited = world.exitCave();
        if (!exited.ok) {
          this.showFailure(exited.reason);
          return;
        }
        const landing = world.caveExitLandingCell();
        this.ctx.playerNode.position.copy(cellCenter(landing));
        this.ctx.playerNode.rotation.set(0, 0, 0);
        this.ctx.syncPoseToSim();
        this.ctx.areas.applyVisibility(world, () => undefined);
      });
      if (started) {
        this.ladderCooldownUntilSec = nowSec + CAVE_LADDER_COOLDOWN_SEC;
        this.clearInputState("exit-cave");
        this.ctx.onCaveTransition?.();
        this.ctx.audio.playLadderSequence(true);
      }
      return;
    }

    if (target.kind === "enterLayer2" || target.kind === "exitLayer2") {
      const nowSec = this.ctx.getNowSec();
      if (!target.actionable || !this.ctx.fx.isShadeIdle || nowSec < this.ladderCooldownUntilSec) {
        return;
      }
      const goingUp = target.kind === "exitLayer2";
      const started = this.ctx.fx.shadeThen(() => {
        const switched = goingUp ? world.exitCaveLayer2() : world.enterCaveLayer2();
        if (!switched.ok) {
          this.showFailure(switched.reason);
          return;
        }
        const spawn = world.caveState?.playerCell ?? world.caveLayer2.spawnCell;
        this.ctx.playerNode.position.set(
          CAVE_ORIGIN.x + spawn.x + 0.5,
          0,
          CAVE_ORIGIN.z + spawn.y + 0.5,
        );
        this.ctx.playerNode.rotation.set(0, 0, 0);
        this.ctx.syncPoseToSim();
        this.ctx.areas.applyVisibility(world, () => undefined);
      });
      if (started) {
        this.ladderCooldownUntilSec = nowSec + CAVE_LADDER_COOLDOWN_SEC;
        this.clearInputState("cave-ladder");
        this.ctx.onCaveTransition?.();
        this.ctx.audio.playLadderSequence(goingUp);
      }
      return;
    }

    if (target.kind === "paintedDoor") {
      const doorId = target.doorId;
      if (!target.actionable || doorId === undefined || !this.ctx.fx.isShadeIdle) {
        return;
      }
      const targets = world.availablePaintedDoorTargets(doorId);
      if (targets.length === 0) {
        return;
      }
      if (targets.length === 1 && targets[0] !== undefined) {
        this.travelPaintedDoor(doorId, targets[0].id);
        return;
      }
      this.clearInputState("open-painted-door");
      this.ctx.audio.playUiClick();
      this.ctx.getUi().openPaintedDoor(world, doorId);
      return;
    }

    this.caveStep.reset();

    if (target.kind === "unseal") {
      this.triggerSwing();
      const res = world.caveUnsealLayer2(target.cell);
      if (res.ok) {
        this.ctx.audio.playSfx("sealBreak");
        this.ctx.fx.spawnBurst(targetWorldPos, "#D97E45", 10);
        this.handleCaveTurnResult(world, prevDay, res);
      } else {
        this.showFailure(res.reason);
      }
      return;
    }

    if (target.kind === "monster") {
      this.dispatchCaveSemanticAction(target.monsterAction === "shove" ? "shove" : "hit", {
        cell: target.cell,
      });
      return;
    }

    if (target.kind === "ore") {
      this.triggerSwing();
      const res = world.caveMineOre(target.cell);
      if (res.ok) {
        this.ctx.audio.playSfx("rockBreak");
        this.ctx.fx.spawnBurst(targetWorldPos, PALETTE.sand, 8);
        this.handleCaveTurnResult(world, prevDay, res);
      } else {
        if (res.reason === RejectReason.BadCell) {
          this.ctx.audio.playSfx("rockHit");
        }
        this.showFailure(res.reason);
      }
      return;
    }

    this.triggerSwing();
    const res = world.cavePickFragment(target.cell);
    if (res.ok) {
      this.ctx.audio.playSfx("fragmentPickup");
      this.ctx.fx.spawnBurst(targetWorldPos, "#FFE2B0", 8);
      this.handleCaveTurnResult(world, prevDay, res);
    } else {
      this.showFailure(res.reason);
    }
  }

  private travelPaintedDoor(fromDoorId: string, targetDoorId: string): void {
    const world = this.ctx.getWorld();
    const nowSec = this.ctx.getNowSec();
    if (world === null || !this.ctx.fx.isShadeIdle || nowSec < this.ladderCooldownUntilSec) {
      return;
    }
    const started = this.ctx.fx.shadeThen(() => {
      const res = world.usePaintedDoor(fromDoorId, targetDoorId);
      if (!res.ok) {
        this.showFailure(res.reason);
        return;
      }
      const landing = world.caveState?.playerCell ?? world.caveLayer1.spawnCell;
      this.ctx.playerNode.position.set(
        CAVE_ORIGIN.x + landing.x + 0.5,
        0,
        CAVE_ORIGIN.z + landing.y + 0.5,
      );
      this.ctx.playerNode.rotation.set(0, 0, 0);
      this.ctx.syncPoseToSim();
      this.ctx.areas.applyVisibility(world, () => undefined);
      this.ctx.followCamera();
    });
    if (started) {
      this.ladderCooldownUntilSec = nowSec + 0.5;
      this.clearInputState("painted-door");
      this.ctx.onCaveTransition?.();
      this.ctx.audio.playSfx("paintedDoorPass");
    }
  }

  private handleCaveTurnResult(world: SimWorld, prevDay: number, res: CommandResult): void {
    const nowSec = this.ctx.getNowSec();
    for (const ev of res.caveEvents) {
      if (ev.kind === "monsterHit") {
        this.ctx.onCaveMonsterHit?.(ev.monsterId, nowSec);
      } else if (ev.kind === "caveImpact" && ev.damage === 0) {
        this.ctx.onCaveMonsterHit?.(ev.targetId, nowSec);
      } else if (ev.kind === "monsterStride") {
        this.ctx.audio.playSfx("toddlerStep");
      } else if (ev.kind === "paintedDoorDiscovered") {
        this.ctx.onPaintedDoorReveal?.(ev.doorId, nowSec);
        this.ctx.audio.playSfx("paintedDoorReveal");
      } else if (ev.kind === "unroundedAbsorb") {
        this.ctx.onUnroundedAbsorb?.(ev.monsterId, nowSec);
        this.ctx.audio.playSfx("unroundedAbsorb");
      } else if (ev.kind === "unroundedDrop") {
        this.ctx.audio.playSfx("unroundedDrop");
      } else if (ev.kind === "wallPatcherSmear") {
        this.ctx.audio.playSfx("wallPatcherSmear");
      } else if (ev.kind === "wallPatcherPush") {
        this.ctx.audio.playSfx("wallPatcherPush");
      } else if (ev.kind === "queuerStep") {
        this.ctx.onQueuerStep?.(ev.groupId, nowSec);
        this.ctx.audio.playSfx("queuerStep");
      } else if (ev.kind === "playerHit") {
        this.ctx
          .getUi()
          .floatingText.spawn(
            this.ctx.playerNode.position.clone().add(new Vector3(0, 1.55, 0)),
            `-${String(ev.damage)} 生命`,
            "#D64538",
          );
      } else if (ev.kind === "dropPartial") {
        this.ctx
          .getUi()
          .toasts.push(world.text.feedback.caveDropPartial, IconKind.Alert, UI_COLORS.terracotta);
      }
    }
    this.checkRollover(prevDay, res);
  }

  private useInside(isRepeat: boolean): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    const pos = this.ctx.playerNode.position;
    if (!isRepeat && this.tryFurniture(world, pos)) {
      return;
    }
    if (world.location === "tent") {
      if (!isRepeat && TentInterior.near(pos, this.ctx.areas.homeView(world).bed)) {
        this.trySleepInBed();
      }
      return;
    }
    const room = this.ctx.areas.getRoom(world.location);
    if (room === undefined) return;
    if (!isRepeat && room.trough !== null && TentInterior.near(pos, room.trough)) {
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
      if (isRepeat) {
        if (classifyInteriorFarmAction(world, nearest.cell) === null) {
          return;
        }
        const sig = interiorCellSignature(world, nearest.cell);
        if (this.farmRepeat.shouldSkipSignature(sig)) {
          return;
        }
      }
      const before = world.interiorPlot(nearest.cell);
      const wasTilled = before?.tilled === true;
      const hadCrop = before?.hasCrop === true;
      const wasWatered = before?.watered === true;
      const prevDay = world.day;
      const res = world.useInteriorCell(nearest.cell);
      this.finishInterior(res);
      if (res.ok) {
        this.farmRepeat.recordSuccessSignature(interiorCellSignature(world, nearest.cell));
        const after = world.interiorPlot(nearest.cell);
        if (hadCrop && after?.hasCrop !== true) {
          this.ctx.audio.playHarvest();
        } else if (!wasTilled && after?.tilled === true) {
          this.ctx.audio.playSfx("till");
        } else if (!hadCrop && after?.hasCrop === true) {
          this.ctx.audio.playSfx("plant");
        } else if (!wasWatered && after?.watered === true) {
          this.ctx.audio.playSfx("water");
        }
        if (res.fainted || world.day > prevDay) {
          this.farmRepeat.stopHold();
          this.ctx.beginWake(res.firstFaint);
        }
      } else if (isRepeat) {
        this.farmRepeat.stopHold();
      }
      return;
    }
    if (!isRepeat) {
      const residents = world.animalsAt(world.location);
      residents.forEach((_animal, index) => {
        const spot = room.spawn.clone().add(new Vector3((index - 1.5) * 0.7, 0, -0.2));
        if (TentInterior.near(pos, spot)) {
          this.finishInterior(world.useInteriorCell({ x: index, y: 1 }));
        }
      });
    }
  }

  private trySleepInBed(): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    this.ctx.syncPoseToSim();
    const goldBefore = world.gold;
    const sleep = world.sleep();
    if (sleep.ok) {
      this.ctx.audio.playSfx("sleep");
      if (world.gold > goldBefore) {
        this.ctx.audio.playSfx("coin");
      }
      this.ctx.beginWake(false);
    } else {
      this.showFailure(sleep.reason);
    }
  }

  private finishInterior(result: CommandResult): void {
    if (!result.ok) {
      this.showFailure(result.reason);
    }
  }

  private checkRollover(prevDay: number, result: CommandResult): void {
    const world = this.ctx.getWorld();
    if (world === null) return;
    if (result.fainted || world.day > prevDay) {
      this.ctx.beginWake(result.firstFaint);
    }
  }

  private triggerSwing(): void {
    this.ctx.playFarmerAction("swing");
  }

  private faceCell(cell: Cell): void {
    const yaw = yawTowardCell(this.ctx.playerNode.position.x, this.ctx.playerNode.position.z, cell);
    if (yaw !== null) {
      this.ctx.playerNode.rotation.set(0, yaw, 0);
    }
  }

  private playerCell(): Cell {
    return worldToCell(this.ctx.playerNode.position.x, this.ctx.playerNode.position.z);
  }

  private slotHolding(id: string): number {
    const world = this.ctx.getWorld();
    if (world === null) return 0;
    for (let i = 0; i < world.hotbarSlots; i += 1) {
      if (world.bag.slot(i)?.id === id) {
        return i;
      }
    }
    return 0;
  }
}
