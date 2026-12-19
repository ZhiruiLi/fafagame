import type { ActiveInputDevice } from "../../platform/platform-api.js";
import type { AssetCache } from "../asset-cache.js";
import { drawWarmFocusRing } from "./ui-focus.js";
import { IconKind, iconToImageKey } from "./ui-icon.js";
import type { HitRegionRegistry } from "./ui-layout.js";
import {
  UI_COLORS,
  drawKeycap,
  drawPill,
  measureKeycapWidth,
  pointInRect,
  uiFont,
  wrapTextLines,
  type Rect,
  type UiSkinCache,
} from "./ui-theme.js";

export class DialogueOverlay {
  private open = false;
  private speaker = "";
  private lines: readonly string[] = [];
  private index = 0;
  private continueText = "";
  private readonly onContinue: () => void;

  constructor(onContinue: () => void) {
    this.onContinue = onContinue;
  }

  public get isOpen(): boolean {
    return this.open;
  }

  public showLine(
    speaker: string,
    lines: readonly string[],
    index: number,
    continueText: string,
  ): void {
    this.speaker = speaker;
    this.lines = lines;
    this.index = index;
    this.continueText = continueText;
    this.open = true;
  }

  public hide(): void {
    this.open = false;
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    assets: AssetCache,
    skins: UiSkinCache,
    hits: HitRegionRegistry,
    logicalW: number,
    logicalH: number,
    pointerX: number,
    pointerY: number,
    pressedRegionId: string | null,
    activeDevice: ActiveInputDevice = "kbm",
  ): void {
    if (!this.open) {
      return;
    }

    ctx.fillStyle = "rgba(31, 20, 15, 0.24)";
    ctx.fillRect(0, 0, logicalW, logicalH);
    hits.add({
      id: "dialogue-backdrop",
      rect: { x: 0, y: 0, width: logicalW, height: logicalH },
      cursor: "default",
      onLeftClick: () => {
        this.onContinue();
      },
    });

    const cardW = Math.min(802, logicalW - 32);
    const cardH = 198;
    const cardX = Math.round((logicalW - cardW) * 0.5);
    const cardY = logicalH - 28 - cardH;
    const cardRect: Rect = { x: cardX, y: cardY, width: cardW, height: cardH };

    skins.drawWindowPanel(ctx, cardRect);
    hits.add({
      id: "dialogue-card",
      rect: cardRect,
      cursor: "default",
    });

    const pad = 22;
    const portraitRect: Rect = {
      x: cardX + pad,
      y: cardY + pad,
      width: 154,
      height: 154,
    };
    const portrait = assets.getImage("portraitMerchant");
    ctx.drawImage(
      portrait,
      portraitRect.x,
      portraitRect.y,
      portraitRect.width,
      portraitRect.height,
    );

    const colX = portraitRect.x + portraitRect.width + 16;
    const colW = cardX + cardW - pad - colX;
    let curY = cardY + pad;

    ctx.font = uiFont(15, 700);
    const speakerTextW = ctx.measureText(this.speaker).width;
    const pillW = Math.ceil(24 + 20 + 6 + speakerTextW);
    const pillH = 28;
    drawPill(ctx, { x: colX, y: curY, width: pillW, height: pillH }, UI_COLORS.seaDeep);
    ctx.drawImage(assets.getImage(iconToImageKey(IconKind.Merchant)), colX + 12, curY + 4, 20, 20);
    ctx.fillStyle = UI_COLORS.creamText;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(this.speaker, colX + 38, curY + pillH * 0.5);

    const dots: string[] = [];
    for (let i = 0; i < this.lines.length; i += 1) {
      dots.push(i === this.index ? "●" : "○");
    }
    const stepText = `${dots.join(" ")}   ${this.index + 1} / ${this.lines.length}`;
    ctx.font = uiFont(14, 600);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "right";
    ctx.fillText(stepText, colX + colW, curY + pillH * 0.5);

    curY += pillH + 12;
    const lineText = this.lines[this.index] ?? "";
    ctx.font = uiFont(20, 600);
    const wrapped = wrapTextLines(ctx, lineText, colW);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    for (let i = 0; i < wrapped.length; i += 1) {
      const line = wrapped[i] ?? "";
      ctx.fillText(line, colX, curY + i * 28);
    }

    const btnW = 128;
    const btnH = 36;
    const btnRect: Rect = {
      x: colX + colW - btnW,
      y: cardY + cardH - pad - btnH,
      width: btnW,
      height: btnH,
    };
    const keyLabel = activeDevice === "gamepad" ? "A" : "空格";
    const keySize = measureKeycapWidth(ctx, keyLabel, 13);
    drawKeycap(
      ctx,
      keyLabel,
      btnRect.x - 8 - keySize.width,
      btnRect.y + (btnH - keySize.height) * 0.5,
      true,
      13,
    );

    const btnHovered = pointInRect(pointerX, pointerY, btnRect);
    skins.drawButton(ctx, btnRect, this.continueText, {
      primary: true,
      hovered: btnHovered,
      pressed: pressedRegionId === "dialogue-continue",
      fontSize: 16,
    });
    drawWarmFocusRing(ctx, btnRect, 12, 3);
    hits.add({
      id: "dialogue-continue",
      rect: btnRect,
      cursor: "pointer",
      onLeftClick: () => {
        this.onContinue();
      },
    });
  }
}
