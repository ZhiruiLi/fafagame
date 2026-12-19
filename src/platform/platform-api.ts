import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Texture } from "three";
import type { SaveStorage } from "../sim/index.js";

export type SmokeMode = "none" | "dialogue" | "shop" | "farmActions" | "bag" | "bagExpanded";

export type ActiveInputDevice = "kbm" | "gamepad";

export interface GamepadSnapshot {
  readonly connected: boolean;
  readonly justDisconnected: boolean;
  readonly buttons: readonly boolean[];
  readonly leftTrigger: number;
  readonly rightTrigger: number;
  readonly axisX: number;
  readonly axisY: number;
}

export interface LaunchOptions {
  readonly welcomeMode: boolean;
  readonly smokeMode: SmokeMode;
}

export interface ViewportMetrics {
  readonly width: number;
  readonly height: number;
  readonly devicePixelRatio: number;
}

export interface Offscreen2DSurface {
  readonly source: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  resize(pixelWidth: number, pixelHeight: number): void;
}

export interface InputCallbacks {
  onKeyDown(code: string, repeat: boolean): void;
  onKeyUp(code: string): void;
  onPointerMove(x: number, y: number): void;
  onPointerDown(x: number, y: number, button: number, shiftKey: boolean): void;
  onPointerUp(x: number, y: number, button: number): void;
  onPointerLeave(): void;
  onWheel(deltaPx: number): void;
  onResize(): void;
  onBlur(): void;
}

export interface PlatformApi {
  readonly mainCanvas: HTMLCanvasElement;
  readonly saveStorage: SaveStorage;
  hasSave(): boolean;
  clearSave(): boolean;
  getViewportMetrics(): ViewportMetrics;
  getLaunchOptions(): LaunchOptions;
  createOffscreen2D(pixelWidth: number, pixelHeight: number): Offscreen2DSurface;
  setCursor(cursor: "default" | "pointer"): void;
  loadImage(url: string): Promise<HTMLImageElement>;
  loadTexture(url: string, srgb?: boolean): Promise<Texture>;
  loadGlb(url: string): Promise<GLTF>;
  subscribeInput(callbacks: InputCallbacks): () => void;
  subscribePageHide(listener: () => void): () => void;
  pollGamepad(): GamepadSnapshot;
  getActiveInputDevice(): ActiveInputDevice;
  notifyInputActivity(device: ActiveInputDevice, nowMs?: number): ActiveInputDevice;
  requestFrame(callback: (timeMs: number) => void): number;
  cancelFrame(handle: number): void;
  nowMs(): number;
}
