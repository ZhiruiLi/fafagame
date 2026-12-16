import type { WelcomeText } from "../../sim/index.js";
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
  private open = false;
  private confirming = false;
  private text: WelcomeText | null = null;
  private hasSave = false;
  private onContinue: (() => void) | null = null;
  private onNewGame: (() => void) | null = null;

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
  }

  public close(): void {
    this.open = false;
    this.confirming = false;
  }

  public handleEscape(): boolean {
    if (!this.open || !this.confirming) {
      return false;
    }
    this.confirming = false;
    return true;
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
      skins.drawButton(ctx, continueRect, t.continue, {
        primary: this.hasSave,
        disabled: !this.hasSave,
        hovered: this.hasSave && pointInRect(pointerX, pointerY, continueRect),
        pressed: pressedRegionId === "welcome-continue",
        fontSize: 18,
      });
      if (this.hasSave) {
        hits.add({
          id: "welcome-continue",
          rect: continueRect,
          cursor: "pointer",
          onLeftClick: () => {
            this.onContinue?.();
          },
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
      skins.drawButton(ctx, newRect, t.newGame, {
        primary: !this.hasSave,
        hovered: pointInRect(pointerX, pointerY, newRect),
        pressed: pressedRegionId === "welcome-new",
        fontSize: 18,
      });
      hits.add({
        id: "welcome-new",
        rect: newRect,
        cursor: "pointer",
        onLeftClick: () => {
          if (this.hasSave) {
            this.confirming = true;
          } else {
            this.onNewGame?.();
          }
        },
      });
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

      const confirmRect: Rect = {
        x: panelX + pad,
        y: curY,
        width: innerW,
        height: 48,
      };
      skins.drawButton(ctx, confirmRect, t.confirm, {
        primary: true,
        hovered: pointInRect(pointerX, pointerY, confirmRect),
        pressed: pressedRegionId === "welcome-confirm",
        fontSize: 18,
      });
      hits.add({
        id: "welcome-confirm",
        rect: confirmRect,
        cursor: "pointer",
        onLeftClick: () => {
          this.onNewGame?.();
        },
      });
      curY += 58;

      const backRect: Rect = {
        x: panelX + pad,
        y: curY,
        width: innerW,
        height: 48,
      };
      skins.drawButton(ctx, backRect, t.back, {
        primary: false,
        hovered: pointInRect(pointerX, pointerY, backRect),
        pressed: pressedRegionId === "welcome-back",
        fontSize: 18,
      });
      hits.add({
        id: "welcome-back",
        rect: backRect,
        cursor: "pointer",
        onLeftClick: () => {
          this.confirming = false;
        },
      });
    }
  }
}
