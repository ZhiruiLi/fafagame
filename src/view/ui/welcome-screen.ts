import type { WelcomeText } from "../../sim/index.js";
import type { GridDir } from "../input/semantic-input.js";
import { UiFocusController, drawWarmFocusRing } from "./ui-focus.js";
import type { HitRegionRegistry } from "./ui-layout.js";
import {
  UI_COLORS,
  pointInRect,
  uiFont,
  wrapTextLines,
  type Rect,
  type UiSkinCache,
} from "./ui-theme.js";

export class WelcomeScreen {
  public readonly focus = new UiFocusController();

  private open = false;
  private confirming = false;
  private text: WelcomeText | null = null;
  private hasSave = false;
  private onContinue: (() => void) | null = null;
  private onNewGame: (() => void) | null = null;
  private lastPointerX = -9999;
  private lastPointerY = -9999;

  public get isOpen(): boolean {
    return this.open;
  }

  public present(
    text: WelcomeText,
    hasSave: boolean,
    onContinue: () => void,
    onNewGame: () => void,
  ): void {
    this.text = text;
    this.hasSave = hasSave;
    this.onContinue = onContinue;
    this.onNewGame = onNewGame;
    this.confirming = false;
    this.open = true;
    this.focus.reset();
    this.focus.setFocus(hasSave ? "welcome-continue" : "welcome-new");
  }

  public close(): void {
    this.open = false;
    this.confirming = false;
    this.focus.reset();
  }

  public handleEscape(): boolean {
    if (!this.open || !this.confirming) {
      return false;
    }
    this.confirming = false;
    this.focus.setFocus(this.hasSave ? "welcome-continue" : "welcome-new");
    return true;
  }

  public handleNavigation(dir: GridDir | null, dtMs: number, confirm: boolean): boolean {
    if (!this.open) {
      return false;
    }
    let handled = this.focus.updateDirection(dir, dtMs);
    if (confirm) {
      handled = this.focus.confirm() || handled;
    }
    return handled;
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    skins: UiSkinCache,
    hits: HitRegionRegistry,
    logicalW: number,
    logicalH: number,
    pointerX: number,
    pointerY: number,
    pressedRegionId: string | null,
  ): void {
    if (!this.open || this.text === null) {
      return;
    }

    const pointerMoved = pointerX !== this.lastPointerX || pointerY !== this.lastPointerY;
    this.lastPointerX = pointerX;
    this.lastPointerY = pointerY;
    this.focus.clear();

    ctx.fillStyle = "rgba(20, 36, 42, 0.90)";
    ctx.fillRect(0, 0, logicalW, logicalH);

    hits.add({
      id: "welcome-backdrop",
      rect: { x: 0, y: 0, width: logicalW, height: logicalH },
      cursor: "default",
    });

    const t = this.text;
    const panelW = 440;
    const pad = 24;
    const innerW = panelW - pad * 2;

    ctx.font = uiFont(15, 500);
    const subLines = wrapTextLines(ctx, t.subtitle, innerW);
    ctx.font = uiFont(16, 600);
    const warnLines = this.confirming ? wrapTextLines(ctx, t.confirmNew, innerW) : [];

    const headerH = 40 + subLines.length * 22 + 18;
    const choicesH = this.confirming
      ? warnLines.length * 24 + 14 + 48 + 10 + 48
      : 48 + (this.hasSave ? 10 : 28) + 48;
    const panelH = pad * 2 + headerH + choicesH;
    const panelX = Math.round((logicalW - panelW) * 0.5);
    const panelY = Math.round((logicalH - panelH) * 0.5);
    const panelRect: Rect = { x: panelX, y: panelY, width: panelW, height: panelH };

    skins.drawWindowPanel(ctx, panelRect);
    hits.add({ id: "welcome-panel", rect: panelRect, cursor: "default" });

    let curY = panelY + pad;
    ctx.font = uiFont(32, 700);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(t.title, panelX + panelW * 0.5, curY);
    curY += 42;

    ctx.font = uiFont(15, 500);
    ctx.fillStyle = UI_COLORS.inkMuted;
    for (const line of subLines) {
      ctx.fillText(line, panelX + panelW * 0.5, curY);
      curY += 22;
    }

    curY += 8;
    ctx.fillStyle = UI_COLORS.woodBorder;
    ctx.fillRect(panelX + pad, curY, innerW, 2);
    curY += 16;

    if (!this.confirming) {
      const continueRect: Rect = {
        x: panelX + pad,
        y: curY,
        width: innerW,
        height: 48,
      };
      const continueHover = this.hasSave && pointInRect(pointerX, pointerY, continueRect);
      if (continueHover && pointerMoved) {
        this.focus.setFocus("welcome-continue");
      }
      if (this.hasSave) {
        const triggerContinue = (): void => {
          this.onContinue?.();
        };
        this.focus.register({
          id: "welcome-continue",
          rect: continueRect,
          onConfirm: triggerContinue,
        });
        hits.add({
          id: "welcome-continue",
          rect: continueRect,
          cursor: "pointer",
          onLeftClick: triggerContinue,
        });
      }

      curY += 54;
      if (!this.hasSave) {
        ctx.font = uiFont(14, 600);
        ctx.fillStyle = UI_COLORS.inkMuted;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(t.noSave, panelX + panelW * 0.5, curY);
        curY += 24;
      } else {
        curY += 4;
      }

      const newRect: Rect = {
        x: panelX + pad,
        y: curY,
        width: innerW,
        height: 48,
      };
      const newHover = pointInRect(pointerX, pointerY, newRect);
      if (newHover && pointerMoved) {
        this.focus.setFocus("welcome-new");
      }
      const triggerNew = (): void => {
        if (this.hasSave) {
          this.confirming = true;
          this.focus.setFocus("welcome-confirm");
        } else {
          this.onNewGame?.();
        }
      };
      this.focus.register({
        id: "welcome-new",
        rect: newRect,
        onConfirm: triggerNew,
      });
      hits.add({
        id: "welcome-new",
        rect: newRect,
        cursor: "pointer",
        onLeftClick: triggerNew,
      });

      const focusedId = this.focus.ensureValid(this.hasSave ? "welcome-continue" : "welcome-new");

      skins.drawButton(ctx, continueRect, t.continue, {
        primary: this.hasSave,
        disabled: !this.hasSave,
        hovered: continueHover || focusedId === "welcome-continue",
        pressed: pressedRegionId === "welcome-continue",
        fontSize: 18,
      });
      if (focusedId === "welcome-continue") {
        drawWarmFocusRing(ctx, continueRect, 12, 3.5);
      }

      skins.drawButton(ctx, newRect, t.newGame, {
        primary: !this.hasSave,
        hovered: newHover || focusedId === "welcome-new",
        pressed: pressedRegionId === "welcome-new",
        fontSize: 18,
      });
      if (focusedId === "welcome-new") {
        drawWarmFocusRing(ctx, newRect, 12, 3.5);
      }
    } else {
      ctx.font = uiFont(16, 600);
      ctx.fillStyle = UI_COLORS.ink;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      for (const line of warnLines) {
        ctx.fillText(line, panelX + panelW * 0.5, curY);
        curY += 24;
      }
      curY += 10;

      const btnGap = 12;
      const halfBtnW = Math.floor((innerW - btnGap) * 0.5);
      const confirmRect: Rect = {
        x: panelX + pad,
        y: curY,
        width: halfBtnW,
        height: 48,
      };
      const backRect: Rect = {
        x: panelX + pad + halfBtnW + btnGap,
        y: curY,
        width: innerW - halfBtnW - btnGap,
        height: 48,
      };

      const confirmHover = pointInRect(pointerX, pointerY, confirmRect);
      const backHover = pointInRect(pointerX, pointerY, backRect);
      if (confirmHover && pointerMoved) {
        this.focus.setFocus("welcome-confirm");
      } else if (backHover && pointerMoved) {
        this.focus.setFocus("welcome-back");
      }

      const triggerConfirm = (): void => {
        this.onNewGame?.();
      };
      const triggerBack = (): void => {
        this.confirming = false;
        this.focus.setFocus(this.hasSave ? "welcome-continue" : "welcome-new");
      };

      this.focus.register({
        id: "welcome-confirm",
        rect: confirmRect,
        onConfirm: triggerConfirm,
      });
      this.focus.register({
        id: "welcome-back",
        rect: backRect,
        onConfirm: triggerBack,
      });

      const focusedId = this.focus.ensureValid("welcome-confirm");

      skins.drawButton(ctx, confirmRect, t.confirm, {
        primary: true,
        hovered: confirmHover || focusedId === "welcome-confirm",
        pressed: pressedRegionId === "welcome-confirm",
        fontSize: 18,
      });
      if (focusedId === "welcome-confirm") {
        drawWarmFocusRing(ctx, confirmRect, 12, 3.5);
      }
      hits.add({
        id: "welcome-confirm",
        rect: confirmRect,
        cursor: "pointer",
        onLeftClick: triggerConfirm,
      });

      skins.drawButton(ctx, backRect, t.back, {
        primary: false,
        hovered: backHover || focusedId === "welcome-back",
        pressed: pressedRegionId === "welcome-back",
        fontSize: 18,
      });
      if (focusedId === "welcome-back") {
        drawWarmFocusRing(ctx, backRect, 12, 3.5);
      }
      hits.add({
        id: "welcome-back",
        rect: backRect,
        cursor: "pointer",
        onLeftClick: triggerBack,
      });
    }
  }
}
