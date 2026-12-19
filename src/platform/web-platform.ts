import {
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  TextureLoader,
  type Texture,
} from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { SaveStorage } from "../sim/index.js";
import {
  ActiveDeviceTracker,
  createEmptyGamepadSnapshot,
  hasGamepadActivity,
  normalizeWheelDeltaPx,
  readGamepadSnapshot,
} from "./gamepad-input.js";
import type {
  ActiveInputDevice,
  GamepadSnapshot,
  InputCallbacks,
  LaunchOptions,
  Offscreen2DSurface,
  PlatformApi,
  SmokeMode,
  ViewportMetrics,
} from "./platform-api.js";

const SAVE_KEY = "fafagame.save.v1";

class BrowserSaveStorage implements SaveStorage {
  public read(): string | null {
    try {
      return window.localStorage.getItem(SAVE_KEY);
    } catch {
      return null;
    }
  }

  public write(data: string): boolean {
    try {
      window.localStorage.setItem(SAVE_KEY, data);
      return true;
    } catch {
      return false;
    }
  }

  public remove(): boolean {
    try {
      window.localStorage.removeItem(SAVE_KEY);
      return true;
    } catch {
      return false;
    }
  }
}

class BrowserOffscreen2DSurface implements Offscreen2DSurface {
  public readonly source: HTMLCanvasElement;
  public readonly context: CanvasRenderingContext2D;

  constructor(pixelWidth: number, pixelHeight: number) {
    this.source = document.createElement("canvas");
    this.source.width = Math.max(1, pixelWidth);
    this.source.height = Math.max(1, pixelHeight);
    const ctx = this.source.getContext("2d");
    if (ctx === null) {
      throw new Error("2D canvas context unavailable.");
    }
    this.context = ctx;
  }

  public resize(pixelWidth: number, pixelHeight: number): void {
    const w = Math.max(1, pixelWidth);
    const h = Math.max(1, pixelHeight);
    if (this.source.width !== w || this.source.height !== h) {
      this.source.width = w;
      this.source.height = h;
    }
  }
}

function parseSmokeMode(raw: string | null): SmokeMode {
  switch (raw) {
    case "dialogue":
      return "dialogue";
    case "shop":
      return "shop";
    case "demo":
    case "farm-actions":
      return "farmActions";
    case "bag":
      return "bag";
    case "bag-expanded":
      return "bagExpanded";
    case null:
    default:
      return "none";
  }
}

function isDebugUiTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.closest("[data-debug-panel='true']") !== null;
}

function isEditableElement(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) {
    return false;
  }
  if (el.isContentEditable) {
    return true;
  }
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (target instanceof Element && isEditableElement(target)) {
    return true;
  }
  return isEditableElement(document.activeElement);
}

export class WebPlatform implements PlatformApi {
  public readonly mainCanvas: HTMLCanvasElement;
  public readonly saveStorage: SaveStorage = new BrowserSaveStorage();
  private readonly gltfLoader = new GLTFLoader();
  private readonly textureLoader = new TextureLoader();
  private readonly deviceTracker = new ActiveDeviceTracker();
  private lastCursor: "default" | "pointer" = "default";
  private activeGamepadIndex: number | null = null;
  private gamepadDisconnectedFlag = false;

  constructor(container: HTMLElement) {
    const canvas = document.createElement("canvas");
    canvas.tabIndex = 0;
    container.appendChild(canvas);
    this.mainCanvas = canvas;
  }

  public hasSave(): boolean {
    return this.saveStorage.read() !== null;
  }

  public clearSave(): boolean {
    return this.saveStorage.remove?.() ?? false;
  }

  public getViewportMetrics(): ViewportMetrics {
    const rect = this.mainCanvas.getBoundingClientRect();
    const width = Math.max(320, Math.round(rect.width > 0 ? rect.width : window.innerWidth));
    const height = Math.max(240, Math.round(rect.height > 0 ? rect.height : window.innerHeight));
    return {
      width,
      height,
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    };
  }

  public getLaunchOptions(): LaunchOptions {
    const params = new URLSearchParams(window.location.search);
    const welcomeParam = params.get("welcome");
    return {
      welcomeMode: welcomeParam === "1" || welcomeParam === "true",
      smokeMode: parseSmokeMode(params.get("smoke")),
    };
  }

  public createOffscreen2D(pixelWidth: number, pixelHeight: number): Offscreen2DSurface {
    return new BrowserOffscreen2DSurface(pixelWidth, pixelHeight);
  }

  public setCursor(cursor: "default" | "pointer"): void {
    if (this.lastCursor !== cursor) {
      this.lastCursor = cursor;
      this.mainCanvas.style.cursor = cursor;
    }
  }

  public loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = "async";
      image.onload = () => {
        resolve(image);
      };
      image.onerror = () => {
        reject(new Error(`Failed to load image '${url}'.`));
      };
      image.src = url;
    });
  }

  public loadTexture(url: string, srgb = true): Promise<Texture> {
    return new Promise((resolve, reject) => {
      this.textureLoader.load(
        url,
        (texture) => {
          texture.colorSpace = srgb ? SRGBColorSpace : texture.colorSpace;
          texture.wrapS = ClampToEdgeWrapping;
          texture.wrapT = ClampToEdgeWrapping;
          texture.minFilter = LinearMipmapLinearFilter;
          texture.magFilter = LinearFilter;
          texture.generateMipmaps = true;
          texture.needsUpdate = true;
          resolve(texture);
        },
        undefined,
        () => {
          reject(new Error(`Failed to load texture '${url}'.`));
        },
      );
    });
  }

  public loadGlb(url: string): Promise<GLTF> {
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(
        url,
        (gltf) => {
          resolve(gltf);
        },
        undefined,
        () => {
          reject(new Error(`Failed to load model '${url}'.`));
        },
      );
    });
  }

  public subscribeInput(callbacks: InputCallbacks): () => void {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.code === "F1") {
        callbacks.onBlur();
        return;
      }
      if (isDebugUiTarget(event.target) || isEditableTarget(event.target)) {
        return;
      }
      if (
        event.code === "Space" ||
        event.code === "ArrowUp" ||
        event.code === "ArrowDown" ||
        event.code === "ArrowLeft" ||
        event.code === "ArrowRight" ||
        event.code === "AltLeft" ||
        event.code === "AltRight"
      ) {
        event.preventDefault();
      }
      this.deviceTracker.notify("kbm", this.nowMs());
      callbacks.onKeyDown(event.code, event.repeat);
    };

    const onKeyUp = (event: KeyboardEvent): void => {
      callbacks.onKeyUp(event.code);
    };

    const canvasCoords = (event: PointerEvent): { x: number; y: number } => {
      const rect = this.mainCanvas.getBoundingClientRect();
      return {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
    };

    const onPointerMove = (event: PointerEvent): void => {
      const { x, y } = canvasCoords(event);
      callbacks.onPointerMove(x, y);
    };

    const onPointerDown = (event: PointerEvent): void => {
      this.mainCanvas.focus({ preventScroll: true });
      this.deviceTracker.notify("kbm", this.nowMs());
      const { x, y } = canvasCoords(event);
      callbacks.onPointerDown(x, y, event.button, event.shiftKey);
    };

    const onPointerUp = (event: PointerEvent): void => {
      const { x, y } = canvasCoords(event);
      callbacks.onPointerUp(x, y, event.button);
    };

    const onPointerLeave = (): void => {
      callbacks.onPointerLeave();
    };

    const onContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
    };

    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      this.deviceTracker.notify("kbm", this.nowMs());
      const metrics = this.getViewportMetrics();
      const deltaPx = normalizeWheelDeltaPx(event.deltaY, event.deltaMode, metrics.height);
      callbacks.onWheel(deltaPx);
    };

    const onGamepadDisconnected = (event: GamepadEvent): void => {
      if (this.activeGamepadIndex === null || event.gamepad.index === this.activeGamepadIndex) {
        this.activeGamepadIndex = null;
        this.gamepadDisconnectedFlag = true;
        this.deviceTracker.forceKbm(this.nowMs());
      }
    };

    const onResize = (): void => {
      callbacks.onResize();
    };

    const onBlur = (): void => {
      callbacks.onBlur();
    };

    const onVisibilityChange = (): void => {
      if (document.visibilityState === "hidden") {
        callbacks.onBlur();
      }
    };

    const onFocusIn = (event: FocusEvent): void => {
      if (isDebugUiTarget(event.target) || isEditableTarget(event.target)) {
        callbacks.onBlur();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    this.mainCanvas.addEventListener("pointermove", onPointerMove);
    this.mainCanvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);
    this.mainCanvas.addEventListener("pointerleave", onPointerLeave);
    this.mainCanvas.addEventListener("contextmenu", onContextMenu);
    this.mainCanvas.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onBlur);
    window.addEventListener("gamepaddisconnected", onGamepadDisconnected);
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("focusin", onFocusIn);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      this.mainCanvas.removeEventListener("pointermove", onPointerMove);
      this.mainCanvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      this.mainCanvas.removeEventListener("pointerleave", onPointerLeave);
      this.mainCanvas.removeEventListener("contextmenu", onContextMenu);
      this.mainCanvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("gamepaddisconnected", onGamepadDisconnected);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("focusin", onFocusIn);
    };
  }

  public pollGamepad(): GamepadSnapshot {
    const pads =
      typeof navigator !== "undefined" && typeof navigator.getGamepads === "function"
        ? navigator.getGamepads()
        : [];
    let chosen: Gamepad | null = null;
    if (this.activeGamepadIndex !== null) {
      const current = pads[this.activeGamepadIndex] ?? null;
      if (current?.connected === true) {
        chosen = current;
      } else {
        this.activeGamepadIndex = null;
        this.gamepadDisconnectedFlag = true;
        this.deviceTracker.forceKbm(this.nowMs());
      }
    }
    if (chosen === null) {
      for (const candidate of pads) {
        if (candidate?.connected === true) {
          chosen = candidate;
          this.activeGamepadIndex = candidate.index;
          break;
        }
      }
    }
    if (chosen === null) {
      const disconnected = this.gamepadDisconnectedFlag;
      this.gamepadDisconnectedFlag = false;
      return createEmptyGamepadSnapshot(disconnected);
    }
    this.gamepadDisconnectedFlag = false;
    const snapshot = readGamepadSnapshot(chosen);
    if (hasGamepadActivity(snapshot)) {
      this.deviceTracker.notify("gamepad", this.nowMs());
    }
    return snapshot;
  }

  public getActiveInputDevice(): ActiveInputDevice {
    return this.deviceTracker.activeDevice;
  }

  public notifyInputActivity(device: ActiveInputDevice, nowMs?: number): ActiveInputDevice {
    return this.deviceTracker.notify(device, nowMs ?? this.nowMs());
  }

  public subscribePageHide(listener: () => void): () => void {
    const onVisibility = (): void => {
      if (document.visibilityState === "hidden") {
        listener();
      }
    };
    window.addEventListener("pagehide", listener);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", listener);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }

  public requestFrame(callback: (timeMs: number) => void): number {
    return window.requestAnimationFrame(callback);
  }

  public cancelFrame(handle: number): void {
    window.cancelAnimationFrame(handle);
  }

  public nowMs(): number {
    return performance.now();
  }
}
