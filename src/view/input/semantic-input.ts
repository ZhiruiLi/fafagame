import {
  GAMEPAD_STICK_DEADZONE,
  GAMEPAD_TRIGGER_THRESHOLD,
  STANDARD_BUTTON_COUNT,
} from "../../platform/gamepad-input.js";
import type { GamepadSnapshot } from "../../platform/platform-api.js";

export type AimSource = "facing" | "pointer";

export interface GridDir {
  readonly dx: number;
  readonly dy: number;
}

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface ChargeEvent {
  readonly kind: "press" | "release";
  readonly holdMs: number;
}

export interface SemanticFrameEvents {
  readonly primaryPressed: boolean;
  readonly primaryReleased: boolean;
  readonly primaryHeld: boolean;
  readonly chargeEvents: readonly ChargeEvent[];
  readonly evadePressed: boolean;
  readonly evadeSecondaryPressed: boolean;
  readonly evadeHeld: boolean;
  readonly turnModifierHeld: boolean;
  readonly prevSlotCount: number;
  readonly nextSlotCount: number;
  readonly bagPressed: boolean;
  readonly confirmPressed: boolean;
  readonly cancelPressed: boolean;
  readonly quickTransferPressed: boolean;
  readonly digitPressed: number | null;
  readonly moveVec: Vec2;
  readonly moveCardinal: GridDir | null;
  readonly moveJustPressed: GridDir | null;
  readonly anyMoveInput: boolean;
  readonly gamepadDisconnected: boolean;
}

export const POINTER_ACTIVATE_THRESHOLD_PX = 4;
export const WHEEL_STEP_THRESHOLD_PX = 60;
export const WHEEL_LOCK_MS = 60;
export const WHEEL_IDLE_RESET_MS = 200;

export const GP_BTN = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  dpadUp: 12,
  dpadDown: 13,
  dpadLeft: 14,
  dpadRight: 15,
} as const;

export function keyCodeToCardinal(code: string): GridDir | null {
  if (code === "KeyW" || code === "ArrowUp") return { dx: 0, dy: -1 };
  if (code === "KeyS" || code === "ArrowDown") return { dx: 0, dy: 1 };
  if (code === "KeyA" || code === "ArrowLeft") return { dx: -1, dy: 0 };
  if (code === "KeyD" || code === "ArrowRight") return { dx: 1, dy: 0 };
  return null;
}

export function sameGridDir(a: GridDir | null, b: GridDir | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.dx === b.dx && a.dy === b.dy;
}

export function vecToCardinal(vec: Vec2): GridDir | null {
  if (vec.x === 0 && vec.y === 0) {
    return null;
  }
  if (Math.abs(vec.x) >= Math.abs(vec.y)) {
    return { dx: vec.x > 0 ? 1 : -1, dy: 0 };
  }
  return { dx: 0, dy: vec.y > 0 ? 1 : -1 };
}

export function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  deadzone = GAMEPAD_STICK_DEADZONE,
): Vec2 {
  const mag = Math.hypot(rawX, rawY);
  if (mag <= deadzone || !Number.isFinite(mag)) {
    return { x: 0, y: 0 };
  }
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  return {
    x: (rawX / mag) * scaled,
    y: (rawY / mag) * scaled,
  };
}

export class AimStateMachine {
  private sourceState: AimSource = "facing";
  private anchorX = 0;
  private anchorY = 0;
  private hasAnchor = false;
  private pointerX = -9999;
  private pointerY = -9999;
  private pointerInside = false;

  public get source(): AimSource {
    return this.sourceState;
  }

  public get x(): number {
    return this.pointerX;
  }

  public get y(): number {
    return this.pointerY;
  }

  public get isPointerInside(): boolean {
    return this.pointerInside;
  }

  public onPointerMove(x: number, y: number): boolean {
    this.pointerX = x;
    this.pointerY = y;
    this.pointerInside = true;
    if (!this.hasAnchor) {
      this.anchorX = x;
      this.anchorY = y;
      this.hasAnchor = true;
      return false;
    }
    const dist = Math.hypot(x - this.anchorX, y - this.anchorY);
    if (dist >= POINTER_ACTIVATE_THRESHOLD_PX) {
      this.sourceState = "pointer";
      this.anchorX = x;
      this.anchorY = y;
      return true;
    }
    return false;
  }

  public onPointerDown(x: number, y: number): void {
    this.pointerX = x;
    this.pointerY = y;
    this.pointerInside = true;
    this.anchorX = x;
    this.anchorY = y;
    this.hasAnchor = true;
    this.sourceState = "pointer";
  }

  public onPointerLeave(): void {
    this.pointerInside = false;
    this.pointerX = -9999;
    this.pointerY = -9999;
    this.hasAnchor = false;
    this.sourceState = "facing";
  }

  public onDirectionalInput(): void {
    if (this.sourceState !== "facing") {
      this.sourceState = "facing";
      if (this.pointerInside) {
        this.anchorX = this.pointerX;
        this.anchorY = this.pointerY;
        this.hasAnchor = true;
      }
    }
  }

  public resetToFacing(): void {
    this.sourceState = "facing";
    if (this.pointerInside) {
      this.anchorX = this.pointerX;
      this.anchorY = this.pointerY;
      this.hasAnchor = true;
    } else {
      this.hasAnchor = false;
    }
  }
}

export class WheelSlotAccumulator {
  private acc = 0;
  private lockUntilMs = 0;
  private lastEventMs = Number.NEGATIVE_INFINITY;

  public push(deltaPx: number, nowMs: number): -1 | 0 | 1 {
    if (nowMs - this.lastEventMs >= WHEEL_IDLE_RESET_MS) {
      this.acc = 0;
    }
    this.lastEventMs = nowMs;

    if (nowMs < this.lockUntilMs) {
      return 0;
    }

    this.acc += deltaPx;
    if (Math.abs(this.acc) >= WHEEL_STEP_THRESHOLD_PX) {
      const step: -1 | 1 = this.acc > 0 ? 1 : -1;
      this.acc = 0;
      this.lockUntilMs = nowMs + WHEEL_LOCK_MS;
      return step;
    }
    return 0;
  }

  public reset(): void {
    this.acc = 0;
    this.lockUntilMs = 0;
    this.lastEventMs = Number.NEGATIVE_INFINITY;
  }
}

export class SemanticInput {
  public readonly aim = new AimStateMachine();
  public readonly wheel = new WheelSlotAccumulator();

  private readonly rawKeys = new Set<string>();
  private readonly activeKeys = new Set<string>();
  private readonly lockedKeys = new Set<string>();
  private readonly keyDirStack: string[] = [];

  private rawButtons: boolean[] = new Array<boolean>(STANDARD_BUTTON_COUNT).fill(false);
  private prevActiveButtons: boolean[] = new Array<boolean>(STANDARD_BUTTON_COUNT).fill(false);
  private readonly lockedButtons = new Set<number>();
  private stickLocked = false;
  private rawStickVec: Vec2 = { x: 0, y: 0 };
  private prevGamepadCardinal: GridDir | null = null;
  private prevKeyCardinal: GridDir | null = null;

  private pointerDown = false;
  private pointerDownLocked = false;

  private pendingPrimaryPressed = false;
  private pendingPrimaryReleased = false;
  private pendingEvadePressed = false;
  private pendingBagPressed = false;
  private pendingConfirmPressed = false;
  private pendingCancelPressed = false;
  private pendingPrevSlots = 0;
  private pendingNextSlots = 0;
  private pendingDigit: number | null = null;
  private pendingKeyMoveJustPressed: GridDir | null = null;

  private primaryHeldState = false;
  private chargeActive = false;
  private chargeStartMs = 0;
  private readonly pendingChargeEvents: ChargeEvent[] = [];

  private prevTurnModifierHeld = false;
  private prevEvadeModifierHeld = false;

  public get heldKeys(): ReadonlySet<string> {
    return this.activeKeys;
  }

  public get isPointerDown(): boolean {
    return this.pointerDown && !this.pointerDownLocked;
  }

  public get isTurnModifierHeld(): boolean {
    return (
      this.activeKeys.has("AltLeft") ||
      this.activeKeys.has("AltRight") ||
      this.isActiveButton(GP_BTN.lt)
    );
  }

  public get isEvadeModifierHeld(): boolean {
    return (
      this.activeKeys.has("ShiftLeft") ||
      this.activeKeys.has("ShiftRight") ||
      this.isActiveButton(GP_BTN.rt)
    );
  }

  public onKeyDown(code: string, repeat: boolean, nowMs: number): void {
    this.rawKeys.add(code);
    if (this.lockedKeys.has(code)) {
      return;
    }
    if (repeat) {
      return;
    }
    this.activeKeys.add(code);

    const dir = keyCodeToCardinal(code);
    if (dir !== null) {
      const idx = this.keyDirStack.indexOf(code);
      if (idx >= 0) {
        this.keyDirStack.splice(idx, 1);
      }
      this.keyDirStack.push(code);
      this.pendingKeyMoveJustPressed = dir;
      this.aim.onDirectionalInput();
    }

    if (code === "Space") {
      this.pendingPrimaryPressed = true;
      this.pendingConfirmPressed = true;
      this.beginCharge(nowMs);
    } else if (code === "Enter") {
      this.pendingConfirmPressed = true;
    } else if (code === "Escape") {
      this.pendingCancelPressed = true;
    } else if (code === "KeyI") {
      this.pendingBagPressed = true;
    } else if (code === "ShiftLeft" || code === "ShiftRight") {
      this.pendingEvadePressed = true;
    } else if (code.startsWith("Digit")) {
      const digit = Number.parseInt(code.slice(5), 10);
      if (Number.isInteger(digit) && digit >= 0 && digit <= 9) {
        this.pendingDigit = digit;
      }
    }
  }

  public onKeyUp(code: string, nowMs: number): void {
    this.rawKeys.delete(code);
    this.lockedKeys.delete(code);
    const wasActive = this.activeKeys.delete(code);
    const idx = this.keyDirStack.indexOf(code);
    if (idx >= 0) {
      this.keyDirStack.splice(idx, 1);
    }
    if (code === "Space" && wasActive) {
      this.pendingPrimaryReleased = true;
      this.endCharge(nowMs);
    }
  }

  public onPointerMove(x: number, y: number): boolean {
    return this.aim.onPointerMove(x, y);
  }

  public onPointerDown(x: number, y: number, button: number, nowMs: number): void {
    this.aim.onPointerDown(x, y);
    if (button === 0) {
      this.pointerDown = true;
      this.pointerDownLocked = false;
      this.beginCharge(nowMs);
    }
  }

  public onPointerUp(button: number, nowMs: number): void {
    if (button === 0) {
      const wasDown = this.pointerDown && !this.pointerDownLocked;
      this.pointerDown = false;
      this.pointerDownLocked = false;
      if (wasDown) {
        this.endCharge(nowMs);
      }
    }
  }

  public onPointerLeave(): void {
    this.aim.onPointerLeave();
  }

  public onWheel(deltaPx: number, nowMs: number): -1 | 0 | 1 {
    const step = this.wheel.push(deltaPx, nowMs);
    if (step < 0) {
      this.pendingPrevSlots += 1;
    } else if (step > 0) {
      this.pendingNextSlots += 1;
    }
    return step;
  }

  public clearInputState(_reason = "transition"): void {
    for (const code of this.rawKeys) {
      this.lockedKeys.add(code);
    }
    this.activeKeys.clear();
    this.keyDirStack.length = 0;

    for (let i = 0; i < this.rawButtons.length; i += 1) {
      if (this.rawButtons[i] === true) {
        this.lockedButtons.add(i);
      }
    }
    this.prevActiveButtons.fill(false);

    if (Math.hypot(this.rawStickVec.x, this.rawStickVec.y) > 0) {
      this.stickLocked = true;
    }
    this.prevGamepadCardinal = null;
    this.prevKeyCardinal = null;

    if (this.pointerDown) {
      this.pointerDownLocked = true;
    }
    this.pointerDown = false;
    this.primaryHeldState = false;
    this.chargeActive = false;
    this.pendingChargeEvents.length = 0;

    this.pendingPrimaryPressed = false;
    this.pendingPrimaryReleased = false;
    this.pendingEvadePressed = false;
    this.pendingBagPressed = false;
    this.pendingConfirmPressed = false;
    this.pendingCancelPressed = false;
    this.pendingPrevSlots = 0;
    this.pendingNextSlots = 0;
    this.pendingDigit = null;
    this.pendingKeyMoveJustPressed = null;

    this.wheel.reset();
    this.aim.resetToFacing();
  }

  public lockCurrentDirections(): void {
    for (const code of this.rawKeys) {
      if (keyCodeToCardinal(code) !== null) {
        this.lockedKeys.add(code);
        this.activeKeys.delete(code);
      }
    }
    this.keyDirStack.length = 0;
    for (const idx of [GP_BTN.dpadUp, GP_BTN.dpadDown, GP_BTN.dpadLeft, GP_BTN.dpadRight]) {
      if (this.rawButtons[idx] === true) {
        this.lockedButtons.add(idx);
        this.prevActiveButtons[idx] = false;
      }
    }
    if (Math.hypot(this.rawStickVec.x, this.rawStickVec.y) > 0) {
      this.stickLocked = true;
    }
    this.prevGamepadCardinal = null;
    this.prevKeyCardinal = null;
  }

  public pollFrame(snapshot: GamepadSnapshot, nowMs: number): SemanticFrameEvents {
    let gamepadDisconnected = false;
    if (snapshot.justDisconnected) {
      gamepadDisconnected = true;
      this.rawButtons.fill(false);
      this.rawStickVec = { x: 0, y: 0 };
      this.clearInputState("gamepad-disconnect");
    }

    const activeButtons = new Array<boolean>(STANDARD_BUTTON_COUNT).fill(false);
    if (snapshot.connected) {
      for (let i = 0; i < STANDARD_BUTTON_COUNT; i += 1) {
        const pressed =
          i === GP_BTN.lt
            ? snapshot.leftTrigger > GAMEPAD_TRIGGER_THRESHOLD || snapshot.buttons[i] === true
            : i === GP_BTN.rt
              ? snapshot.rightTrigger > GAMEPAD_TRIGGER_THRESHOLD || snapshot.buttons[i] === true
              : snapshot.buttons[i] === true;
        this.rawButtons[i] = pressed;
        if (!pressed) {
          this.lockedButtons.delete(i);
          activeButtons[i] = false;
        } else if (!this.lockedButtons.has(i)) {
          activeButtons[i] = true;
        }
      }
    } else {
      for (let i = 0; i < STANDARD_BUTTON_COUNT; i += 1) {
        this.rawButtons[i] = false;
        this.lockedButtons.delete(i);
        activeButtons[i] = false;
      }
    }

    const stickVec = snapshot.connected
      ? applyRadialDeadzone(snapshot.axisX, snapshot.axisY)
      : { x: 0, y: 0 };
    this.rawStickVec = stickVec;
    if (stickVec.x === 0 && stickVec.y === 0) {
      this.stickLocked = false;
    }
    const turnModifierHeld =
      this.activeKeys.has("AltLeft") ||
      this.activeKeys.has("AltRight") ||
      activeButtons[GP_BTN.lt] === true;
    const evadeHeld =
      this.activeKeys.has("ShiftLeft") ||
      this.activeKeys.has("ShiftRight") ||
      activeButtons[GP_BTN.rt] === true;

    // Spec 2.2 / 5.10: releasing Alt or Shift while directions are still held must not auto-walk
    if (this.prevTurnModifierHeld && !turnModifierHeld) {
      this.lockCurrentDirections();
    }
    if (this.prevEvadeModifierHeld && !evadeHeld) {
      this.lockCurrentDirections();
    }
    this.prevTurnModifierHeld = turnModifierHeld;
    this.prevEvadeModifierHeld = evadeHeld;

    const effectiveStick = this.stickLocked ? { x: 0, y: 0 } : stickVec;

    const btnJustPressed = (idx: number): boolean =>
      activeButtons[idx] === true && this.prevActiveButtons[idx] !== true;
    const btnJustReleased = (idx: number): boolean =>
      activeButtons[idx] !== true && this.prevActiveButtons[idx] === true;

    const gpAPressed = btnJustPressed(GP_BTN.a);
    const gpAReleased = btnJustReleased(GP_BTN.a);
    const gpBPressed = btnJustPressed(GP_BTN.b);
    const gpXPressed = btnJustPressed(GP_BTN.x);
    const gpYPressed = btnJustPressed(GP_BTN.y);
    const gpLbPressed = btnJustPressed(GP_BTN.lb);
    const gpRbPressed = btnJustPressed(GP_BTN.rb);
    const gpRtPressed = btnJustPressed(GP_BTN.rt);

    if (gpAPressed) {
      this.beginCharge(nowMs);
    }
    if (gpAReleased) {
      this.endCharge(nowMs);
    }

    let dpadX = 0;
    let dpadY = 0;
    if (activeButtons[GP_BTN.dpadUp] === true && !this.lockedButtons.has(GP_BTN.dpadUp)) dpadY -= 1;
    if (activeButtons[GP_BTN.dpadDown] === true && !this.lockedButtons.has(GP_BTN.dpadDown))
      dpadY += 1;
    if (activeButtons[GP_BTN.dpadLeft] === true && !this.lockedButtons.has(GP_BTN.dpadLeft))
      dpadX -= 1;
    if (activeButtons[GP_BTN.dpadRight] === true && !this.lockedButtons.has(GP_BTN.dpadRight))
      dpadX += 1;

    const gpMoveX = dpadX !== 0 ? dpadX : effectiveStick.x;
    const gpMoveY = dpadY !== 0 ? dpadY : effectiveStick.y;
    const gpCardinal = vecToCardinal({ x: gpMoveX, y: gpMoveY });
    const gpMoveJustPressed =
      gpCardinal !== null && !sameGridDir(gpCardinal, this.prevGamepadCardinal) ? gpCardinal : null;
    if (gpCardinal !== null) {
      this.aim.onDirectionalInput();
    }

    let keyX = 0;
    let keyY = 0;
    if (this.activeKeys.has("KeyW") || this.activeKeys.has("ArrowUp")) keyY -= 1;
    if (this.activeKeys.has("KeyS") || this.activeKeys.has("ArrowDown")) keyY += 1;
    if (this.activeKeys.has("KeyA") || this.activeKeys.has("ArrowLeft")) keyX -= 1;
    if (this.activeKeys.has("KeyD") || this.activeKeys.has("ArrowRight")) keyX += 1;

    let moveX = keyX !== 0 || keyY !== 0 ? keyX : gpMoveX;
    let moveY = keyX !== 0 || keyY !== 0 ? keyY : gpMoveY;
    const moveLen = Math.hypot(moveX, moveY);
    if (moveLen > 1) {
      moveX /= moveLen;
      moveY /= moveLen;
    }

    const keyTopCode =
      this.keyDirStack.length > 0 ? this.keyDirStack[this.keyDirStack.length - 1] : undefined;
    const keyCardinal = keyTopCode !== undefined ? keyCodeToCardinal(keyTopCode) : null;
    const moveCardinal = keyCardinal ?? gpCardinal;
    const keyJustPressed =
      this.pendingKeyMoveJustPressed ??
      (keyCardinal !== null && !sameGridDir(keyCardinal, this.prevKeyCardinal)
        ? keyCardinal
        : null);
    const moveJustPressed = keyJustPressed ?? gpMoveJustPressed;

    const primaryPressed = this.pendingPrimaryPressed || gpAPressed;
    const primaryReleased = this.pendingPrimaryReleased || gpAReleased;
    const primaryHeld = this.activeKeys.has("Space") || activeButtons[GP_BTN.a] === true;
    this.primaryHeldState = primaryHeld;

    const events: SemanticFrameEvents = {
      primaryPressed,
      primaryReleased,
      primaryHeld,
      chargeEvents: this.pendingChargeEvents.splice(0),
      evadePressed: this.pendingEvadePressed || gpRtPressed,
      evadeSecondaryPressed: gpBPressed,
      evadeHeld,
      turnModifierHeld,
      prevSlotCount: this.pendingPrevSlots + (gpLbPressed ? 1 : 0),
      nextSlotCount: this.pendingNextSlots + (gpRbPressed ? 1 : 0),
      bagPressed: this.pendingBagPressed || gpYPressed,
      confirmPressed: this.pendingConfirmPressed || gpAPressed,
      cancelPressed: this.pendingCancelPressed || gpBPressed,
      quickTransferPressed: gpXPressed,
      digitPressed: this.pendingDigit,
      moveVec: { x: moveX, y: moveY },
      moveCardinal,
      moveJustPressed,
      anyMoveInput: moveCardinal !== null || moveX !== 0 || moveY !== 0,
      gamepadDisconnected,
    };

    this.prevActiveButtons = activeButtons;
    this.prevGamepadCardinal = gpCardinal;
    this.prevKeyCardinal = keyCardinal;

    this.pendingPrimaryPressed = false;
    this.pendingPrimaryReleased = false;
    this.pendingEvadePressed = false;
    this.pendingBagPressed = false;
    this.pendingConfirmPressed = false;
    this.pendingCancelPressed = false;
    this.pendingPrevSlots = 0;
    this.pendingNextSlots = 0;
    this.pendingDigit = null;
    this.pendingKeyMoveJustPressed = null;

    return events;
  }

  public get isPrimaryHeld(): boolean {
    return this.primaryHeldState;
  }

  private isActiveButton(idx: number): boolean {
    return this.prevActiveButtons[idx] === true;
  }

  private beginCharge(nowMs: number): void {
    if (this.chargeActive) {
      return;
    }
    this.chargeActive = true;
    this.chargeStartMs = nowMs;
    this.pendingChargeEvents.push({ kind: "press", holdMs: 0 });
  }

  private endCharge(nowMs: number): void {
    if (!this.chargeActive) {
      return;
    }
    this.chargeActive = false;
    const holdMs = Math.max(0, nowMs - this.chargeStartMs);
    this.pendingChargeEvents.push({ kind: "release", holdMs });
  }
}
