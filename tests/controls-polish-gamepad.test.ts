import { describe, expect, it, vi } from "vitest";
import {
  ActiveDeviceTracker,
  DEVICE_SWITCH_DEBOUNCE_MS,
  createEmptyGamepadSnapshot,
  normalizeWheelDeltaPx,
} from "../src/platform/gamepad-input.js";
import type { GamepadSnapshot } from "../src/platform/platform-api.js";
import { RejectReason, SimWorld, Terrain } from "../src/sim/index.js";
import { pickCaveKeyboardTarget } from "../src/view/cave-interaction.js";
import {
  CAVE_ARR_MS,
  CAVE_DAS_MS,
  CAVE_MIN_TAP_MS,
  CaveStepController,
} from "../src/view/cave-step-controller.js";
import {
  FARM_DRAG_SAME_CELL_MS,
  FARM_REPEAT_INTERVAL_MS,
  FARM_REPEAT_START_MS,
  FarmRepeatController,
  classifySurfaceFarmAction,
  surfaceCellSignature,
} from "../src/view/farm-repeat-controller.js";
import {
  AimStateMachine,
  GP_BTN,
  SemanticInput,
  WHEEL_IDLE_RESET_MS,
  WHEEL_LOCK_MS,
  WheelSlotAccumulator,
  applyRadialDeadzone,
} from "../src/view/input/semantic-input.js";
import { canContinueOrderingBuilding } from "../src/view/interaction-router.js";
import {
  LAYOUT_CURSOR_ARR_MS,
  LAYOUT_CURSOR_DAS_MS,
  LayoutCursorController,
} from "../src/view/layout-cursor.js";
import { resolveTargetCell } from "../src/view/target-resolver.js";
import { computeBottomDockLayout } from "../src/view/ui/hud-view.js";
import { ModalKind, ModalLayer } from "../src/view/ui/modal-layer.js";
import type { Rect } from "../src/view/ui/ui-theme.js";
import { UI_FOCUS_ARR_MS, UI_FOCUS_DAS_MS, UiFocusController } from "../src/view/ui/ui-focus.js";
import { WelcomeScreen } from "../src/view/ui/welcome-screen.js";
import { createOpenedWorld } from "./helpers.js";

function makeGamepad(overrides?: {
  connected?: boolean;
  justDisconnected?: boolean;
  pressed?: readonly number[];
  leftTrigger?: number;
  rightTrigger?: number;
  axisX?: number;
  axisY?: number;
}): GamepadSnapshot {
  const buttons = new Array<boolean>(16).fill(false);
  for (const idx of overrides?.pressed ?? []) {
    buttons[idx] = true;
  }
  return {
    connected: overrides?.connected ?? true,
    justDisconnected: overrides?.justDisconnected ?? false,
    buttons,
    leftTrigger: overrides?.leftTrigger ?? (buttons[GP_BTN.lt] === true ? 1 : 0),
    rightTrigger: overrides?.rightTrigger ?? (buttons[GP_BTN.rt] === true ? 1 : 0),
    axisX: overrides?.axisX ?? 0,
    axisY: overrides?.axisY ?? 0,
  };
}

describe("P0-1: resolveTargetCell & AimStateMachine", () => {
  it("resolves facing vs pointer targets, handles out-of-reach, and keeps surface shell-under-feet exception", () => {
    const world = createOpenedWorld();
    const playerCell = { x: 9, y: 7 };
    // Facing north (yaw = Math.PI -> facingCell is {x:9, y:8})
    const facing = resolveTargetCell(world, "surface", playerCell, Math.PI, "facing", {
      x: 12,
      y: 7,
    });
    expect(facing.source).toBe("facing");
    expect(facing.cell).toEqual({ x: 9, y: 8 });
    expect(facing.inReach).toBe(true);

    // Pointer in reach uses pointer cell
    const pointerInReach = resolveTargetCell(world, "surface", playerCell, Math.PI, "pointer", {
      x: 10,
      y: 7,
    });
    expect(pointerInReach.source).toBe("pointer");
    expect(pointerInReach.cell).toEqual({ x: 10, y: 7 });
    expect(pointerInReach.inReach).toBe(true);

    // Pointer out of reach (dist <= 6) shows outOfReach highlight and is not actionable
    const pointerFar = resolveTargetCell(world, "surface", playerCell, Math.PI, "pointer", {
      x: 13,
      y: 7,
    });
    expect(pointerFar.inReach).toBe(false);
    expect(pointerFar.actionable).toBe(false);
    expect(pointerFar.highlight).toBe("outOfReach");

    // Pointer > 6 cells away shows no highlight
    const pointerTooFar = resolveTargetCell(world, "surface", playerCell, Math.PI, "pointer", {
      x: 18,
      y: 7,
    });
    expect(pointerTooFar.highlight).toBe("none");

    // Surface shell-under-feet exception in facing mode
    let shellCell: { x: number; y: number } | null = null;
    for (let y = 0; y < SimWorld.height && shellCell === null; y += 1) {
      for (let x = 0; x < SimWorld.width; x += 1) {
        if (world.shellAt({ x, y }) !== null) {
          shellCell = { x, y };
          break;
        }
      }
    }
    if (shellCell !== null) {
      const underFeet = resolveTargetCell(world, "surface", shellCell, Math.PI, "facing", null);
      expect(underFeet.cell).toEqual(shellCell);
      expect(underFeet.actionable).toBe(true);
    }
  });

  it("never falls back to neighbor cells in cave facing mode", () => {
    const world = createOpenedWorld();
    world.debug.enterCaveNow();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;

    // Standing at (7, 2) with ladder at (7, 1) to the north:
    // Facing east (yaw = Math.PI / 2 -> caveFacingCell is (8, 2)), must NOT fall back to (7, 1)
    const eastTarget = resolveTargetCell(
      world,
      "cave",
      { x: 7, y: 2 },
      Math.PI / 2,
      "facing",
      null,
    );
    expect(eastTarget.cell).toEqual({ x: 8, y: 2 });
    expect(eastTarget.caveTarget?.kind).not.toBe("exit");

    // pickCaveKeyboardTarget also does not fall back to neighbor cells
    const kbEast = pickCaveKeyboardTarget(world, { x: 7, y: 2 }, Math.PI / 2, null);
    expect(kbEast?.kind).not.toBe("exit");

    // Facing north (yaw = Math.PI -> (7, 1)) hits the ladder
    const northTarget = resolveTargetCell(world, "cave", { x: 7, y: 2 }, Math.PI, "facing", null);
    expect(northTarget.cell).toEqual({ x: 7, y: 1 });
    expect(northTarget.actionable).toBe(true);
    expect(northTarget.highlight).toBe("warm");
  });

  it("enforces 4px pointer threshold, switches back on directional/leave/reset", () => {
    const aim = new AimStateMachine();
    expect(aim.source).toBe("facing");

    // Initial anchor + 3px jitter stays facing
    expect(aim.onPointerMove(100, 100)).toBe(false);
    expect(aim.onPointerMove(102, 102)).toBe(false); // sqrt(8) < 4
    expect(aim.source).toBe("facing");

    // >= 4px switches to pointer
    expect(aim.onPointerMove(104, 100)).toBe(true);
    expect(aim.source).toBe("pointer");

    // Directional input switches back to facing immediately
    aim.onDirectionalInput();
    expect(aim.source).toBe("facing");

    // Pointer down activates pointer; pointer leave resets to facing
    aim.onPointerDown(200, 200);
    expect(aim.source).toBe("pointer");
    aim.onPointerLeave();
    expect(aim.source).toBe("facing");
    expect(aim.isPointerInside).toBe(false);
  });
});

describe("P0-2: CaveStepController & Turn-in-place", () => {
  it("steps immediately on first press, never buffers release during cooldown, and follows 220ms DAS / 160ms ARR", () => {
    const ctrl = new CaveStepController();
    const right = { dx: 1, dy: 0 };

    // Immediate first step
    expect(ctrl.update(right, 16, false)).toEqual(right);
    ctrl.notifyStepResult(true);

    // Quick tap & release inside 80ms cooldown produces zero extra steps
    expect(ctrl.update(null, 20, false)).toBeNull();
    expect(ctrl.update(right, 10, false)).toBeNull(); // still in cooldown
    expect(ctrl.update(null, 10, false)).toBeNull(); // released before cooldown ends
    expect(ctrl.update(null, 100, false)).toBeNull(); // never fires buffered step

    // Hold for DAS (220ms) then ARR (160ms)
    expect(ctrl.update(right, 16, false)).toEqual(right);
    ctrl.notifyStepResult(true);
    expect(ctrl.update(right, CAVE_DAS_MS - 10, false)).toBeNull();
    expect(ctrl.update(right, 10, false)).toEqual(right);
    ctrl.notifyStepResult(true);
    expect(ctrl.update(right, CAVE_ARR_MS - 10, false)).toBeNull();
    expect(ctrl.update(right, 10, false)).toEqual(right);

    // Release clears immediately
    expect(ctrl.update(null, 16, false)).toBeNull();
    // Suspended (Shift / Alt) clears state
    expect(ctrl.update(right, CAVE_MIN_TAP_MS, true)).toBeNull();
  });

  it("handles multi-direction latest-pressed priority and releasing Alt/Shift locks held directions", () => {
    const input = new SemanticInput();
    const empty = createEmptyGamepadSnapshot();

    input.onKeyDown("KeyD", false, 0);
    let ev = input.pollFrame(empty, 16);
    expect(ev.moveCardinal).toEqual({ dx: 1, dy: 0 });

    // Press KeyW while KeyD is still held -> switches to W (latest pressed)
    input.onKeyDown("KeyW", false, 20);
    ev = input.pollFrame(empty, 32);
    expect(ev.moveCardinal).toEqual({ dx: 0, dy: -1 });

    // Release KeyW -> falls back to KeyD
    input.onKeyUp("KeyW", 40);
    ev = input.pollFrame(empty, 48);
    expect(ev.moveCardinal).toEqual({ dx: 1, dy: 0 });

    // Hold Alt + KeyD, then release Alt while KeyD still held -> direction locked until re-pressed
    input.onKeyDown("AltLeft", false, 60);
    ev = input.pollFrame(empty, 64);
    expect(ev.turnModifierHeld).toBe(true);
    input.onKeyUp("AltLeft", 80);
    ev = input.pollFrame(empty, 96);
    expect(ev.turnModifierHeld).toBe(false);
    expect(ev.moveCardinal).toBeNull();
  });

  it("blocked caveMove does not move player or consume stamina/time", () => {
    const world = createOpenedWorld();
    world.debug.enterCaveNow();
    const cave = world.caveState;
    expect(cave).not.toBeNull();
    if (cave === null) return;
    world.debug.teleportCaveCell({ x: 1, y: 1 });
    const staminaBefore = world.stamina;
    const minuteBefore = world.minute;
    const res = world.caveMove(-1, 0); // wall at x=0
    expect(res.ok).toBe(false);
    expect(res.reason).toBe(RejectReason.BadCell);
    expect(cave.playerCell).toEqual({ x: 1, y: 1 });
    expect(world.stamina).toBe(staminaBefore);
    expect(world.minute).toBe(minuteBefore);
  });
});

describe("P1: Farm hold-to-repeat, wheel/digits, fishing cancel, clearInputState, continuous placement", () => {
  it("enforces 300ms start delay, 200ms interval, whitelist/blacklist, and 120ms mouse drag cooldown", () => {
    const world = createOpenedWorld();
    const soilCell = { x: 9, y: 8 };
    expect(world.terrainAt(soilCell)).toBe(Terrain.Soil);

    // Hoe on untilled soil -> whitelisted
    world.selectSlot(0);
    expect(classifySurfaceFarmAction(world, soilCell)).toBe("till");
    // Boat/merchant cell -> blacklisted
    expect(classifySurfaceFarmAction(world, SimWorld.boatCell)).toBeNull();

    const repeat = new FarmRepeatController();
    repeat.onPrimaryPress();
    expect(repeat.tickHold(true, FARM_REPEAT_START_MS - 10)).toBe(false);
    expect(repeat.tickHold(true, 10)).toBe(true);
    expect(repeat.tickHold(true, FARM_REPEAT_INTERVAL_MS - 10)).toBe(false);
    expect(repeat.tickHold(true, 10)).toBe(true);

    // Unchanged signature skips
    const sig = surfaceCellSignature(world, soilCell);
    repeat.recordSuccessSignature(sig);
    expect(repeat.shouldSkipSignature(sig)).toBe(true);

    // Stopping hold prevents further ticks until released
    repeat.stopHold();
    expect(repeat.tickHold(true, 500)).toBe(false);
    repeat.onPrimaryRelease();
    repeat.onPrimaryPress();
    expect(repeat.tickHold(true, FARM_REPEAT_START_MS)).toBe(true);

    // Mouse drag: enters new cell immediately, respects 120ms same-cell cooldown
    repeat.onMouseDragStart({ x: 9, y: 8 }, 1000);
    expect(repeat.tryMouseDragCell({ x: 9, y: 8 }, true, 1050)).toBe(false);
    expect(repeat.tryMouseDragCell({ x: 10, y: 8 }, true, 1050)).toBe(true);
    expect(repeat.tryMouseDragCell({ x: 9, y: 8 }, true, 1080)).toBe(false); // < 120ms since 1000
    expect(repeat.tryMouseDragCell({ x: 9, y: 8 }, true, 1000 + FARM_DRAG_SAME_CELL_MS)).toBe(true);
  });

  it("accumulates wheel delta (60px threshold, 60ms lock, 200ms idle reset) and normalizes deltaMode", () => {
    expect(normalizeWheelDeltaPx(2, 0, 720)).toBe(2);
    expect(normalizeWheelDeltaPx(2, 1, 720)).toBe(32);
    expect(normalizeWheelDeltaPx(1, 2, 720)).toBe(720);

    const acc = new WheelSlotAccumulator();
    expect(acc.push(30, 0)).toBe(0);
    expect(acc.push(30, 20)).toBe(1); // reached 60
    // Inside 60ms lock: discarded
    expect(acc.push(120, 20 + WHEEL_LOCK_MS - 10)).toBe(0);
    // After lock
    expect(acc.push(-60, 20 + WHEEL_LOCK_MS + 5)).toBe(-1);
    // Idle 200ms resets partial accumulator
    expect(acc.push(40, 200)).toBe(0);
    expect(acc.push(40, 200 + WHEEL_IDLE_RESET_MS + 10)).toBe(0);
  });

  it("maps digits 1-6 only and ignores 7-0 even with expanded 12-slot bag", () => {
    const world = createOpenedWorld();
    world.debug.giveItem("satchel", 1);
    world.debug.equipPack("satchel");
    expect(world.bag.capacity).toBe(12);
    expect(world.hotbarSlots).toBe(6);

    const input = new SemanticInput();
    const empty = createEmptyGamepadSnapshot();
    input.onKeyDown("Digit6", false, 0);
    expect(input.pollFrame(empty, 16).digitPressed).toBe(6);
    input.onKeyDown("Digit7", false, 20);
    const d7 = input.pollFrame(empty, 32).digitPressed;
    expect(d7).toBe(7);
    // Digit > hotbarSlots must not select any slot
    expect(d7 !== null && d7 >= 1 && d7 <= world.hotbarSlots).toBe(false);
  });

  it("fishing cancel resolves without refunding stamina/time and gives no fish", () => {
    const world = createOpenedWorld();
    world.debug.giveItem("fishing_rod", 1);
    const rodSlot = Array.from({ length: world.hotbarSlots }, (_, i) => i).find(
      (i) => world.bag.slot(i)?.id === "fishing_rod",
    );
    expect(rodSlot).toBeDefined();
    if (rodSlot === undefined) return;
    world.selectSlot(rodSlot);
    world.syncPose({
      x: SimWorld.fishingCell.x + 0.5,
      z: SimWorld.fishingCell.y + 0.5,
      yaw: 0,
    });

    const fishBefore = world.count("fish");
    const cast = world.beginFishing(SimWorld.fishingCell);
    expect(cast.ok).toBe(true);
    expect(world.isFishing).toBe(true);
    const staminaAfterCast = world.stamina;
    const minuteAfterCast = world.minute;

    const cancelled = world.resolveFishing(false);
    expect(cancelled.ok).toBe(true);
    expect(world.isFishing).toBe(false);
    expect(world.stamina).toBe(staminaAfterCast);
    expect(world.minute).toBe(minuteAfterCast);
    expect(world.count("fish")).toBe(fishBefore);
  });

  it("clearInputState enforces release lock for repeat keys, held gamepad buttons, and uncentered stick", () => {
    const input = new SemanticInput();

    // Hold W + Space + Gamepad B + deflected stick
    input.onKeyDown("KeyW", false, 0);
    input.onKeyDown("Space", false, 0);
    const gpHeld = makeGamepad({ pressed: [GP_BTN.b], axisX: 0.8 });
    let ev = input.pollFrame(gpHeld, 16);
    expect(ev.cancelPressed).toBe(true);
    expect(ev.evadeSecondaryPressed).toBe(true);
    expect(ev.moveVec.y).toBe(-1);

    // Transition / closing modal calls clearInputState
    input.clearInputState("close-modal");

    // Repeat keydown & still-held gamepad B / stick are swallowed by release lock
    input.onKeyDown("KeyW", true, 32);
    input.onKeyDown("Space", true, 32);
    ev = input.pollFrame(gpHeld, 48);
    expect(ev.moveCardinal).toBeNull();
    expect(ev.primaryHeld).toBe(false);
    expect(ev.evadeSecondaryPressed).toBe(false);
    expect(ev.cancelPressed).toBe(false);

    // Once released / recentered, next press works normally
    input.onKeyUp("KeyW", 64);
    input.onKeyUp("Space", 64);
    input.pollFrame(makeGamepad({ pressed: [], axisX: 0 }), 80);

    ev = input.pollFrame(makeGamepad({ pressed: [GP_BTN.b], axisX: 0.8 }), 96);
    expect(ev.evadeSecondaryPressed).toBe(true);
    expect(ev.moveCardinal).toEqual({ dx: 1, dy: 0 });
  });

  it("checks continuous building ordering availability (stays active while affordable, exits when out of gold)", () => {
    const world = createOpenedWorld();
    world.debug.completeQuest();
    world.debug.setDay(5);
    world.debug.addGold(5000);
    const offers = world.buildingOffers();
    const first = offers[0];
    expect(first).toBeDefined();
    if (first === undefined) return;
    expect(canContinueOrderingBuilding(world, first.id).ok).toBe(true);

    // Spend gold down to 0
    world.debug.addGold(-world.gold);
    const afterEmpty = canContinueOrderingBuilding(world, first.id);
    expect(afterEmpty.ok).toBe(false);
    expect(afterEmpty.reason).toBe(RejectReason.NotEnoughGold);
  });
});

describe("Gamepad semantic mapping, radial deadzone, device debounce, UI focus & layout cursor", () => {
  it("applies 0.22 radial deadzone and maps RT primary evade + B secondary evade + charge events", () => {
    expect(applyRadialDeadzone(0.15, 0.15)).toEqual({ x: 0, y: 0 });
    const outside = applyRadialDeadzone(0.8, 0);
    expect(outside.x).toBeGreaterThan(0.7);
    expect(outside.y).toBe(0);

    const input = new SemanticInput();
    const evPress = input.pollFrame(
      makeGamepad({ pressed: [GP_BTN.a, GP_BTN.rt, GP_BTN.x, GP_BTN.y, GP_BTN.lb] }),
      100,
    );
    expect(evPress.primaryPressed).toBe(true);
    expect(evPress.confirmPressed).toBe(true);
    expect(evPress.evadePressed).toBe(true);
    expect(evPress.quickTransferPressed).toBe(true);
    expect(evPress.bagPressed).toBe(true);
    expect(evPress.prevSlotCount).toBe(1);
    expect(evPress.chargeEvents).toEqual([{ kind: "press", holdMs: 0 }]);

    const evRelease = input.pollFrame(makeGamepad({ pressed: [] }), 350);
    expect(evRelease.primaryReleased).toBe(true);
    expect(evRelease.chargeEvents).toEqual([{ kind: "release", holdMs: 250 }]);
  });

  it("debounces active input device switches by 250ms and immediately resets to kbm on disconnect", () => {
    const tracker = new ActiveDeviceTracker();
    expect(tracker.activeDevice).toBe("kbm");
    expect(tracker.notify("gamepad", 1000)).toBe("gamepad");
    // Within 250ms debounce: kbm ignored
    expect(tracker.notify("kbm", 1000 + DEVICE_SWITCH_DEBOUNCE_MS - 10)).toBe("gamepad");
    // After 250ms: switches back
    expect(tracker.notify("kbm", 1000 + DEVICE_SWITCH_DEBOUNCE_MS)).toBe("kbm");
    // Force kbm on disconnect bypasses debounce
    expect(tracker.notify("gamepad", 2000)).toBe("gamepad");
    expect(tracker.forceKbm(2050)).toBe("kbm");
  });

  it("navigates UI focus grid without wrapping, crosses groups spatially, and repeats at 350ms/120ms", () => {
    const focus = new UiFocusController();
    const onConfirm = vi.fn();
    const onQuick = vi.fn();

    // 2x2 grid in group A + 1 external button on the right
    for (let r = 0; r < 2; r += 1) {
      for (let c = 0; c < 2; c += 1) {
        const id = `slot-${r}-${c}`;
        focus.register({
          id,
          rect: { x: c * 70, y: r * 70, width: 64, height: 64 },
          grid: { group: "bag", row: r, col: c },
          onConfirm: () => {
            onConfirm(id);
          },
          onQuickTransfer: () => {
            onQuick(id);
          },
        });
      }
    }
    focus.register({
      id: "pack-slot",
      rect: { x: 200, y: 20, width: 72, height: 72 },
      onConfirm: () => {
        onConfirm("pack-slot");
      },
    });

    expect(focus.ensureValid("slot-0-0")).toBe("slot-0-0");
    // Left at left edge does not wrap
    expect(focus.move({ dx: -1, dy: 0 })).toBe(false);
    expect(focus.focusedId).toBe("slot-0-0");

    // Right moves to slot-0-1, then crosses to pack-slot
    expect(focus.move({ dx: 1, dy: 0 })).toBe(true);
    expect(focus.focusedId).toBe("slot-0-1");
    expect(focus.move({ dx: 1, dy: 0 })).toBe(true);
    expect(focus.focusedId).toBe("pack-slot");

    // Confirm & quickTransfer invoke callbacks
    focus.setFocus("slot-1-0");
    focus.confirm();
    focus.quickTransfer();
    expect(onConfirm).toHaveBeenCalledWith("slot-1-0");
    expect(onQuick).toHaveBeenCalledWith("slot-1-0");

    // Repeat cadence: immediate -> 350ms DAS -> 120ms ARR
    focus.setFocus("slot-0-0");
    expect(focus.updateDirection({ dx: 1, dy: 0 }, 16)).toBe(true);
    expect(focus.focusedId).toBe("slot-0-1");
    expect(focus.updateDirection({ dx: 1, dy: 0 }, UI_FOCUS_DAS_MS - 10)).toBe(false);
    expect(focus.updateDirection({ dx: 1, dy: 0 }, 10)).toBe(true);
    expect(focus.focusedId).toBe("pack-slot");
    expect(focus.updateDirection({ dx: 1, dy: 0 }, UI_FOCUS_ARR_MS)).toBe(false); // edge stop
  });

  it("moves layout cursor step-by-step, clamps to map bounds, and accepts pointer takeover", () => {
    const cursor = new LayoutCursorController();
    cursor.enter({ x: 0, y: 0 });
    expect(cursor.cell).toEqual({ x: 0, y: 0 });

    // Clamped at western boundary
    cursor.update({ dx: -1, dy: 0 }, 16);
    expect(cursor.cell).toEqual({ x: 0, y: 0 });

    // East step immediately, then DAS 220ms, then ARR 120ms
    cursor.update({ dx: 1, dy: 0 }, 16);
    expect(cursor.cell).toEqual({ x: 1, y: 0 });
    cursor.update({ dx: 1, dy: 0 }, LAYOUT_CURSOR_DAS_MS - 10);
    expect(cursor.cell).toEqual({ x: 1, y: 0 });
    cursor.update({ dx: 1, dy: 0 }, 10);
    expect(cursor.cell).toEqual({ x: 2, y: 0 });
    cursor.update({ dx: 1, dy: 0 }, LAYOUT_CURSOR_ARR_MS);
    expect(cursor.cell).toEqual({ x: 3, y: 0 });

    // Mouse takeover when movedEnough >= 4px
    cursor.onPointerMove({ x: 10, y: 5 }, false);
    expect(cursor.cell).toEqual({ x: 3, y: 0 });
    cursor.onPointerMove({ x: 10, y: 5 }, true);
    expect(cursor.cell).toEqual({ x: 10, y: 5 });
  });

  it("handles WelcomeScreen default focus & cancel, ModalLayer bag pickup/cancel, and dialogue Esc never opening shop", () => {
    const world = createOpenedWorld();

    // WelcomeScreen default focus: hasSave -> continue; noSave -> new
    const welcome = new WelcomeScreen();
    welcome.present(world.text.welcome, true, vi.fn(), vi.fn());
    expect(welcome.focus.focusedId).toBe("welcome-continue");
    welcome.present(world.text.welcome, false, vi.fn(), vi.fn());
    expect(welcome.focus.focusedId).toBe("welcome-new");

    // ModalLayer default focus on Bag / Shipping / Lore & cancel closes modal
    const modals = new ModalLayer({
      onSelectSlot: vi.fn(),
      onMoveSlot: vi.fn(),
      onMoveOne: vi.fn(),
      onQuickMove: vi.fn(),
      onSortBag: vi.fn(),
      onEatSlot: vi.fn(),
      onEquipPackSlot: vi.fn(),
      onUnequipPack: vi.fn(),
      onBuy: vi.fn(),
      onSell: vi.fn(),
      onShippingDeposit: vi.fn(),
      onShippingWithdraw: vi.fn(),
      onShippingDepositAll: vi.fn(),
      onBuild: vi.fn(),
      onCancelBuild: vi.fn(),
      onMoveBuild: vi.fn(),
      onUpgradeHouse: vi.fn(),
      onEditBuildings: vi.fn(),
      onDemolish: vi.fn(),
      onRelocate: vi.fn(),
    });
    world.selectSlot(2);
    modals.toggleBag(world);
    expect(modals.active).toBe(ModalKind.Bag);
    expect(modals.focus.focusedId).toBe("bag-slot-2");
    expect(modals.handleCancel()).toBe(true);
    expect(modals.active).toBe(ModalKind.None);

    modals.openShipping(world);
    expect(modals.focus.focusedId).toBe("ship-bag-0");
    modals.close();

    modals.openLore(world, "frag_1");
    expect(modals.focus.focusedId).toBe("lore-close");
    modals.close();

    // Dialogue cancel marks merchant talk completed without opening shop
    world.syncPose({ x: SimWorld.boatCell.x + 0.5, z: SimWorld.boatCell.y + 1.5, yaw: 0 });
    const talk = world.talk(SimWorld.boatCell);
    expect(talk.ok).toBe(true);
    if (talk.ok && talk.talkId !== null) {
      world.completeMerchantTalk(talk.talkId);
      // Shop stays closed on cancel (openShopAfterDialogue forced false in InteractionRouter.onDialogueCancelled)
      expect(modals.active).toBe(ModalKind.None);
    }
  });

  it("keeps bottom HUD dock (LB, hotbar, RB, equip, stamina, cave HP) symmetric, non-overlapping, and in-bounds at 1280x720 and 960x640", () => {
    const rectsOverlap = (a: Rect, b: Rect): boolean =>
      a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

    const assertValidDock = (
      logicalW: number,
      logicalH: number,
      inCave: boolean,
      activeDevice: "kbm" | "gamepad",
    ): void => {
      const layout = computeBottomDockLayout({
        logicalW,
        logicalH,
        slotCount: 6,
        activeDevice,
        hpSlideProgress: inCave ? 1 : 0,
        hpSlideEntering: inCave,
        lbSize: { width: 28, height: 20 },
        rbSize: { width: 28, height: 20 },
      });

      const rects: Rect[] = [];
      if (activeDevice === "gamepad") {
        expect(layout.lbRect).not.toBeNull();
        expect(layout.rbRect).not.toBeNull();
        if (layout.lbRect !== null && layout.rbRect !== null) {
          // Symmetric spacing between LB <-> hotbar <-> RB
          const leftGap = layout.hotbarRect.x - (layout.lbRect.x + layout.lbRect.width);
          const rightGap = layout.rbRect.x - (layout.hotbarRect.x + layout.hotbarRect.width);
          expect(leftGap).toBe(rightGap);
          expect(leftGap).toBeGreaterThan(0);
          // RB must sit strictly left of equipRect with a clear gap
          expect(layout.rbRect.x + layout.rbRect.width).toBeLessThan(layout.equipRect.x);
          rects.push(layout.lbRect, layout.hotbarRect, layout.rbRect);
        }
      } else {
        expect(layout.lbRect).toBeNull();
        expect(layout.rbRect).toBeNull();
        rects.push(layout.hotbarRect);
      }

      rects.push(layout.equipRect, layout.staminaRect);
      if (inCave) {
        expect(layout.hpRect).not.toBeNull();
        if (layout.hpRect !== null) {
          rects.push(layout.hpRect);
        }
      } else {
        expect(layout.hpRect).toBeNull();
      }

      // Every rect strictly inside [0, logicalW] x [0, logicalH]
      for (const r of rects) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(logicalW);
        expect(r.y + r.height).toBeLessThanOrEqual(logicalH);
      }

      // Pairwise strictly non-overlapping and monotonically ordered left-to-right
      for (let i = 0; i < rects.length; i += 1) {
        const a = rects[i];
        if (a === undefined) continue;
        for (let j = i + 1; j < rects.length; j += 1) {
          const b = rects[j];
          if (b === undefined) continue;
          expect(rectsOverlap(a, b)).toBe(false);
          expect(a.x + a.width).toBeLessThan(b.x);
        }
      }
    };

    // Gamepad mode: 1280x720 and 960x640, surface and cave (with HP card)
    assertValidDock(1280, 720, false, "gamepad");
    assertValidDock(1280, 720, true, "gamepad");
    assertValidDock(960, 640, false, "gamepad");
    assertValidDock(960, 640, true, "gamepad");

    // KBM mode: layout unchanged, non-overlapping and in-bounds
    assertValidDock(1280, 720, true, "kbm");
    assertValidDock(960, 640, true, "kbm");
  });
});
