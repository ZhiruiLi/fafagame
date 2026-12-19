import {
  CanvasTexture,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  type Camera,
} from "three";
import type {
  ActiveInputDevice,
  Offscreen2DSurface,
  PlatformApi,
} from "../../platform/platform-api.js";
import type { FurniturePlane, SimWorld } from "../../sim/index.js";
import type { AssetCache } from "../asset-cache.js";
import type { GridDir } from "../input/semantic-input.js";
import { DialogueOverlay } from "./dialogue-overlay.js";
import { FloatingTextLayer } from "./floating-text-layer.js";
import { HudView, type HudCallbacks } from "./hud-view.js";
import { ItemTooltipOverlay } from "./item-tooltip.js";
import { ModalKind, ModalLayer, type ModalCallbacks } from "./modal-layer.js";
import { ToastQueue } from "./toast-queue.js";
import { HitRegionRegistry } from "./ui-layout.js";
import { UiSkinCache, uiFont } from "./ui-theme.js";
import { WelcomeScreen } from "./welcome-screen.js";
import { WorldIndicatorLayer, type WorldBadgeSpec } from "./world-indicator-layer.js";

export interface ShadeVisualState {
  readonly alpha: number;
  readonly text: string | null;
}

export class UiRoot {
  public readonly indicators = new WorldIndicatorLayer();
  public readonly floatingText = new FloatingTextLayer();
  public readonly hud: HudView;
  public readonly modals: ModalLayer;
  public readonly dialogue: DialogueOverlay;
  public readonly tooltips = new ItemTooltipOverlay();
  public readonly toasts = new ToastQueue();
  public readonly welcome = new WelcomeScreen();

  public readonly hudScene = new Scene();
  public readonly hudCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  private readonly platform: PlatformApi;
  private readonly assets: AssetCache;
  private readonly skins: UiSkinCache;
  private readonly hits = new HitRegionRegistry();
  private readonly surface: Offscreen2DSurface;
  private texture: CanvasTexture;
  private readonly quadMat: MeshBasicMaterial;
  private readonly quadMesh: Mesh;

  private dialogueLines: readonly string[] = [];
  private dialogueIndex = 0;
  private dialogueSpeaker = "";
  private dialogueContinue = "";
  private onDialogueFinished: (() => void) | null = null;
  private onDialogueCancelled: (() => void) | null = null;

  private pointerLogicalX = -9999;
  private pointerLogicalY = -9999;
  private pressedRegionId: string | null = null;
  private uiScale = 1;
  private logicalW = 1280;
  private logicalH = 720;

  constructor(
    platform: PlatformApi,
    assets: AssetCache,
    hudCallbacks: HudCallbacks,
    modalCallbacks: ModalCallbacks,
  ) {
    this.platform = platform;
    this.assets = assets;
    this.skins = new UiSkinCache(assets, platform);
    this.hud = new HudView(hudCallbacks);
    this.modals = new ModalLayer(modalCallbacks);
    this.dialogue = new DialogueOverlay(() => {
      this.advanceDialogue();
    });

    const metrics = platform.getViewportMetrics();
    this.surface = platform.createOffscreen2D(
      Math.round(metrics.width * metrics.devicePixelRatio),
      Math.round(metrics.height * metrics.devicePixelRatio),
    );
    this.texture = this.makeTexture();
    this.quadMat = new MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.quadMesh = new Mesh(new PlaneGeometry(2, 2), this.quadMat);
    this.hudScene.add(this.quadMesh);
    this.resize(metrics.width, metrics.height, metrics.devicePixelRatio);
  }

  public get isDialogueOpen(): boolean {
    return this.dialogue.isOpen;
  }

  public get isBlockingWorld(): boolean {
    return this.welcome.isOpen || this.dialogue.isOpen || this.modals.active !== ModalKind.None;
  }

  public setOnDialogueFinished(cb: () => void): void {
    this.onDialogueFinished = cb;
  }

  public setOnDialogueCancelled(cb: () => void): void {
    this.onDialogueCancelled = cb;
  }

  public resize(vpWidth: number, vpHeight: number, dpr: number): void {
    this.uiScale = Math.max(0.5, Math.min(vpWidth / 1280, vpHeight / 720));
    this.logicalW = vpWidth / this.uiScale;
    this.logicalH = vpHeight / this.uiScale;
    const pixelW = Math.max(1, Math.round(vpWidth * dpr));
    const pixelH = Math.max(1, Math.round(vpHeight * dpr));
    if (this.surface.source.width !== pixelW || this.surface.source.height !== pixelH) {
      this.surface.resize(pixelW, pixelH);
      const old = this.texture;
      this.texture = this.makeTexture();
      this.quadMat.map = this.texture;
      this.quadMat.needsUpdate = true;
      old.dispose();
    }
  }

  public startDialogue(speaker: string, lines: readonly string[], continueText: string): void {
    if (lines.length === 0) {
      return;
    }
    this.modals.close();
    this.dialogueSpeaker = speaker;
    this.dialogueLines = lines;
    this.dialogueIndex = 0;
    this.dialogueContinue = continueText;
    this.dialogue.showLine(speaker, lines, 0, continueText);
  }

  public advanceDialogue(): void {
    if (!this.dialogue.isOpen) {
      return;
    }
    this.dialogueIndex += 1;
    if (this.dialogueIndex < this.dialogueLines.length) {
      this.dialogue.showLine(
        this.dialogueSpeaker,
        this.dialogueLines,
        this.dialogueIndex,
        this.dialogueContinue,
      );
      return;
    }
    this.dialogue.hide();
    this.dialogueLines = [];
    this.onDialogueFinished?.();
  }

  public toggleBag(world: SimWorld): void {
    if (this.dialogue.isOpen || this.welcome.isOpen) {
      return;
    }
    this.modals.toggleBag(world);
  }

  public openShop(world: SimWorld): void {
    this.dialogue.hide();
    this.dialogueLines = [];
    this.modals.openShop(world);
  }

  public openShipping(world: SimWorld): void {
    this.dialogue.hide();
    this.dialogueLines = [];
    this.modals.openShipping(world);
  }

  public openLore(
    world: SimWorld,
    loreId: string,
    placedRef?: { readonly plane: FurniturePlane; readonly x: number; readonly y: number },
  ): void {
    this.dialogue.hide();
    this.dialogueLines = [];
    this.modals.openLore(world, loreId, placedRef);
  }

  public openPaintedDoor(world: SimWorld, fromDoorId: string): void {
    this.dialogue.hide();
    this.dialogueLines = [];
    this.modals.openPaintedDoor(world, fromDoorId);
  }

  public cancelDialogue(): boolean {
    if (!this.dialogue.isOpen) {
      return false;
    }
    this.dialogue.hide();
    this.dialogueLines = [];
    this.onDialogueCancelled?.();
    return true;
  }

  public handleEscape(): boolean {
    if (this.welcome.isOpen) {
      return this.welcome.handleEscape();
    }
    if (this.dialogue.isOpen) {
      return this.cancelDialogue();
    }
    return this.modals.handleCancel();
  }

  public handleSemanticNavigation(
    dir: GridDir | null,
    dtMs: number,
    confirm: boolean,
    cancel: boolean,
    quickTransfer: boolean,
  ): { readonly handled: boolean; readonly closedOverlay: boolean } {
    if (this.welcome.isOpen) {
      if (cancel) {
        return { handled: this.welcome.handleEscape(), closedOverlay: false };
      }
      return {
        handled: this.welcome.handleNavigation(dir, dtMs, confirm),
        closedOverlay: false,
      };
    }

    if (this.dialogue.isOpen) {
      if (cancel) {
        this.cancelDialogue();
        return { handled: true, closedOverlay: true };
      }
      if (confirm) {
        this.advanceDialogue();
        return { handled: true, closedOverlay: !this.dialogue.isOpen };
      }
      return { handled: false, closedOverlay: false };
    }

    if (this.modals.active !== ModalKind.None) {
      if (cancel) {
        const wasHolding = this.modals.isHoldingSlot;
        const ok = this.modals.handleCancel();
        return { handled: ok, closedOverlay: ok && !wasHolding };
      }
      const ok = this.modals.handleNavigation(dir, dtMs, confirm, quickTransfer);
      return { handled: ok, closedOverlay: false };
    }

    return { handled: false, closedOverlay: false };
  }

  public onPointerMove(vpX: number, vpY: number): void {
    this.pointerLogicalX = vpX / this.uiScale;
    this.pointerLogicalY = vpY / this.uiScale;
    const hit = this.hits.hitTest(this.pointerLogicalX, this.pointerLogicalY);
    this.platform.setCursor(hit?.cursor ?? "default");
  }

  public onPointerDown(vpX: number, vpY: number, button: number, shiftKey: boolean): boolean {
    this.pointerLogicalX = vpX / this.uiScale;
    this.pointerLogicalY = vpY / this.uiScale;
    const hit = this.hits.hitTest(this.pointerLogicalX, this.pointerLogicalY);
    if (hit === null) {
      return false;
    }
    if (button === 0) {
      this.pressedRegionId = hit.id;
      hit.onLeftClick?.(shiftKey);
      return true;
    }
    if (button === 2) {
      hit.onRightClick?.();
      return true;
    }
    return true;
  }

  public onPointerUp(): void {
    this.pressedRegionId = null;
  }

  public onWheel(deltaY: number): boolean {
    return this.modals.handleWheel(deltaY, this.pointerLogicalX, this.pointerLogicalY);
  }

  public renderFrame(
    world: SimWorld | null,
    camera: Camera | null,
    badges: readonly WorldBadgeSpec[],
    shade: ShadeVisualState,
    deltaSec: number,
    nowSec: number,
    activeDevice: ActiveInputDevice = "kbm",
    layoutActive = false,
  ): void {
    this.toasts.tick(deltaSec);
    this.floatingText.tick(deltaSec);
    const metrics = this.platform.getViewportMetrics();
    this.resize(metrics.width, metrics.height, metrics.devicePixelRatio);

    const ctx = this.surface.context;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.surface.source.width, this.surface.source.height);
    ctx.setTransform(
      metrics.devicePixelRatio * this.uiScale,
      0,
      0,
      metrics.devicePixelRatio * this.uiScale,
      0,
      0,
    );

    this.hits.clear();

    if (this.welcome.isOpen) {
      this.welcome.draw(
        ctx,
        this.skins,
        this.hits,
        this.logicalW,
        this.logicalH,
        this.pointerLogicalX,
        this.pointerLogicalY,
        this.pressedRegionId,
      );
    } else if (world !== null) {
      const blocking = this.isBlockingWorld;
      this.indicators.draw(
        ctx,
        this.assets,
        camera,
        badges,
        blocking,
        this.logicalW,
        this.logicalH,
        nowSec,
      );

      this.floatingText.draw(ctx, camera, this.logicalW, this.logicalH);

      this.hud.draw(ctx, this.assets, this.skins, this.hits, this.tooltips, world, {
        dimmedByOverlay: blocking,
        hideHotbar: this.dialogue.isOpen,
        layoutActive,
        activeDevice,
        logicalW: this.logicalW,
        logicalH: this.logicalH,
        pointerX: this.pointerLogicalX,
        pointerY: this.pointerLogicalY,
        pressedRegionId: this.pressedRegionId,
        nowSec,
      });

      this.modals.draw(ctx, this.assets, this.skins, this.hits, this.tooltips, world, {
        logicalW: this.logicalW,
        logicalH: this.logicalH,
        pointerX: this.pointerLogicalX,
        pointerY: this.pointerLogicalY,
        pressedRegionId: this.pressedRegionId,
        nowSec,
      });

      this.dialogue.draw(
        ctx,
        this.assets,
        this.skins,
        this.hits,
        this.logicalW,
        this.logicalH,
        this.pointerLogicalX,
        this.pointerLogicalY,
        this.pressedRegionId,
        activeDevice,
      );

      this.tooltips.draw(
        ctx,
        this.assets,
        this.pointerLogicalX,
        this.pointerLogicalY,
        this.logicalW,
        this.logicalH,
      );
    }

    this.toasts.draw(ctx, this.assets, this.logicalW);

    if (shade.alpha > 0.001) {
      ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(1, Math.max(0, shade.alpha))})`;
      ctx.fillRect(0, 0, this.logicalW, this.logicalH);
      this.hits.add({
        id: "shade-blocker",
        rect: { x: 0, y: 0, width: this.logicalW, height: this.logicalH },
        cursor: "default",
      });
      if (shade.text !== null && shade.text.length > 0) {
        ctx.font = uiFont(22, 600);
        ctx.fillStyle = "#FFFFFF";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(shade.text, this.logicalW * 0.5, this.logicalH * 0.5);
      }
    }

    const hoverHit = this.hits.hitTest(this.pointerLogicalX, this.pointerLogicalY);
    this.platform.setCursor(hoverHit?.cursor ?? "default");
    this.texture.needsUpdate = true;
  }

  private makeTexture(): CanvasTexture {
    const tex = new CanvasTexture(this.surface.source);
    tex.colorSpace = SRGBColorSpace;
    tex.minFilter = LinearFilter;
    tex.magFilter = LinearFilter;
    tex.generateMipmaps = false;
    return tex;
  }
}
