import { Vector3 } from "three";

export const BUILD_CAMERA_PAN_SPEED = 7.5;
const CAMERA_RETURN_RATE = 10;
const CAMERA_SNAP_EPSILON = 0.015;
const INDOOR_LAYOUT_PAN_LIMIT = 1.2;

export type FocusClamper = (focus: Vector3) => void;

export interface BuildCameraStepInput {
  readonly layoutActive: boolean;
  readonly indoors: boolean;
  readonly playerFocus: Vector3;
  readonly pressedKeys: ReadonlySet<string>;
  readonly deltaSec: number;
  readonly clampFocus: FocusClamper;
  readonly indoorCenter?: Vector3 | undefined;
  readonly cursorTarget?: Vector3 | undefined;
  readonly viewHalfW?: number | undefined;
  readonly viewHalfH?: number | undefined;
}

export class BuildCameraController {
  private readonly focus = new Vector3();
  private initialized = false;
  private active = false;
  private returning = false;

  public get isActive(): boolean {
    return this.active;
  }

  public get isReturning(): boolean {
    return this.returning;
  }

  public get currentFocus(): Vector3 {
    return this.focus.clone();
  }

  public snapTo(target: Vector3, clampFocus?: FocusClamper): void {
    this.focus.copy(target);
    clampFocus?.(this.focus);
    this.initialized = true;
    this.active = false;
    this.returning = false;
  }

  public invalidate(): void {
    this.initialized = false;
    this.active = false;
    this.returning = false;
  }

  public step(input: BuildCameraStepInput): Vector3 {
    const clampedPlayer = input.playerFocus.clone();
    input.clampFocus(clampedPlayer);

    if (!this.initialized) {
      this.focus.copy(clampedPlayer);
      this.initialized = true;
    }

    if (input.layoutActive) {
      if (!this.active) {
        this.active = true;
        this.returning = false;
      }

      if (input.indoors) {
        this.stepIndoorLayout(input, clampedPlayer);
      } else {
        this.stepOutdoorPan(input);
      }

      return this.focus.clone();
    }

    if (this.active) {
      this.active = false;
      this.returning = true;
    }

    if (this.returning) {
      const alpha =
        input.deltaSec <= 0 ? 0 : 1 - Math.exp(-CAMERA_RETURN_RATE * Math.max(0, input.deltaSec));
      this.focus.lerp(clampedPlayer, alpha);
      input.clampFocus(this.focus);
      if (this.focus.distanceTo(clampedPlayer) <= CAMERA_SNAP_EPSILON) {
        this.focus.copy(clampedPlayer);
        this.returning = false;
      }
      return this.focus.clone();
    }

    this.focus.copy(clampedPlayer);
    return this.focus.clone();
  }

  private stepOutdoorPan(input: BuildCameraStepInput): void {
    if (input.cursorTarget !== undefined) {
      const marginX = (input.viewHalfW ?? 7) * 0.55;
      const marginZ = (input.viewHalfH ?? 4.5) * 0.55;
      const dx = input.cursorTarget.x - this.focus.x;
      const dz = input.cursorTarget.z - this.focus.z;
      const alpha =
        input.deltaSec <= 0 ? 1 : 1 - Math.exp(-CAMERA_RETURN_RATE * Math.max(0, input.deltaSec));
      if (Math.abs(dx) > marginX) {
        const targetX = input.cursorTarget.x - Math.sign(dx) * marginX;
        this.focus.x += (targetX - this.focus.x) * alpha;
      }
      if (Math.abs(dz) > marginZ) {
        const targetZ = input.cursorTarget.z - Math.sign(dz) * marginZ;
        this.focus.z += (targetZ - this.focus.z) * alpha;
      }
      this.focus.y = input.playerFocus.y;
      input.clampFocus(this.focus);
      return;
    }

    const dir = readDirectionalInput(input.pressedKeys);
    if (dir.x !== 0 || dir.z !== 0) {
      const dist = BUILD_CAMERA_PAN_SPEED * Math.max(0, input.deltaSec);
      this.focus.x += dir.x * dist;
      this.focus.z += dir.z * dist;
    }
    this.focus.y = input.playerFocus.y;
    input.clampFocus(this.focus);
  }

  private stepIndoorLayout(input: BuildCameraStepInput, fallbackCenter: Vector3): void {
    const center = input.indoorCenter ?? fallbackCenter;
    const alpha =
      input.deltaSec <= 0 ? 0 : 1 - Math.exp(-CAMERA_RETURN_RATE * Math.max(0, input.deltaSec));
    this.focus.lerp(center, alpha);
    this.focus.x = Math.max(
      center.x - INDOOR_LAYOUT_PAN_LIMIT,
      Math.min(center.x + INDOOR_LAYOUT_PAN_LIMIT, this.focus.x),
    );
    this.focus.z = Math.max(
      center.z - INDOOR_LAYOUT_PAN_LIMIT,
      Math.min(center.z + INDOOR_LAYOUT_PAN_LIMIT, this.focus.z),
    );
    this.focus.y = center.y;
  }
}

export function readDirectionalInput(pressedKeys: ReadonlySet<string>): {
  readonly x: number;
  readonly z: number;
} {
  let ix = 0;
  let iz = 0;
  if (pressedKeys.has("KeyW") || pressedKeys.has("ArrowUp")) iz -= 1;
  if (pressedKeys.has("KeyS") || pressedKeys.has("ArrowDown")) iz += 1;
  if (pressedKeys.has("KeyD") || pressedKeys.has("ArrowRight")) ix += 1;
  if (pressedKeys.has("KeyA") || pressedKeys.has("ArrowLeft")) ix -= 1;
  if (ix === 0 && iz === 0) {
    return { x: 0, z: 0 };
  }
  const len = Math.hypot(ix, iz);
  return { x: ix / len, z: iz / len };
}
