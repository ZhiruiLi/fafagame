import type { ActiveInputDevice, GamepadSnapshot } from "./platform-api.js";

export const DEVICE_SWITCH_DEBOUNCE_MS = 250;
export const GAMEPAD_STICK_DEADZONE = 0.22;
export const GAMEPAD_TRIGGER_THRESHOLD = 0.3;
export const STANDARD_BUTTON_COUNT = 16;

export function normalizeWheelDeltaPx(
  deltaY: number,
  deltaMode: number,
  viewportHeight: number,
): number {
  if (deltaMode === 1) {
    return deltaY * 16;
  }
  if (deltaMode === 2) {
    return deltaY * Math.max(1, viewportHeight);
  }
  return deltaY;
}

export function hasGamepadActivity(snapshot: GamepadSnapshot): boolean {
  if (!snapshot.connected) {
    return false;
  }
  for (const pressed of snapshot.buttons) {
    if (pressed) {
      return true;
    }
  }
  if (
    snapshot.leftTrigger > GAMEPAD_TRIGGER_THRESHOLD ||
    snapshot.rightTrigger > GAMEPAD_TRIGGER_THRESHOLD
  ) {
    return true;
  }
  return Math.hypot(snapshot.axisX, snapshot.axisY) > GAMEPAD_STICK_DEADZONE;
}

export class ActiveDeviceTracker {
  private device: ActiveInputDevice = "kbm";
  private lastSwitchMs = Number.NEGATIVE_INFINITY;

  public get activeDevice(): ActiveInputDevice {
    return this.device;
  }

  public notify(device: ActiveInputDevice, nowMs: number): ActiveInputDevice {
    if (device === this.device) {
      return this.device;
    }
    if (nowMs - this.lastSwitchMs < DEVICE_SWITCH_DEBOUNCE_MS) {
      return this.device;
    }
    this.device = device;
    this.lastSwitchMs = nowMs;
    return this.device;
  }

  public forceKbm(nowMs: number): ActiveInputDevice {
    this.device = "kbm";
    this.lastSwitchMs = nowMs;
    return this.device;
  }
}

export function createEmptyGamepadSnapshot(justDisconnected = false): GamepadSnapshot {
  return {
    connected: false,
    justDisconnected,
    buttons: new Array<boolean>(STANDARD_BUTTON_COUNT).fill(false),
    leftTrigger: 0,
    rightTrigger: 0,
    axisX: 0,
    axisY: 0,
  };
}

export function readGamepadSnapshot(pad: Gamepad): GamepadSnapshot {
  const buttons: boolean[] = [];
  for (let i = 0; i < STANDARD_BUTTON_COUNT; i += 1) {
    const btn = pad.buttons[i];
    if (btn === undefined) {
      buttons.push(false);
    } else if (i === 6 || i === 7) {
      buttons.push(btn.pressed || btn.value > GAMEPAD_TRIGGER_THRESHOLD);
    } else {
      buttons.push(btn.pressed);
    }
  }
  const leftTrigger = pad.buttons[6]?.value ?? (buttons[6] === true ? 1 : 0);
  const rightTrigger = pad.buttons[7]?.value ?? (buttons[7] === true ? 1 : 0);
  const axisX = pad.axes[0] ?? 0;
  const axisY = pad.axes[1] ?? 0;
  return {
    connected: pad.connected,
    justDisconnected: false,
    buttons,
    leftTrigger,
    rightTrigger,
    axisX: Number.isFinite(axisX) ? axisX : 0,
    axisY: Number.isFinite(axisY) ? axisY : 0,
  };
}
