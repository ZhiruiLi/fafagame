import type { AssetCache } from "../asset-cache.js";
import { iconToImageKey, type IconKind } from "./ui-icon.js";
import { UI_COLORS, drawPill, uiFont } from "./ui-theme.js";

interface ToastEntry {
  readonly message: string;
  readonly icon: IconKind | null;
  readonly border: string;
  remaining: number;
}

export class ToastQueue {
  private readonly entries: ToastEntry[] = [];

  public push(
    message: string,
    icon: IconKind | null = null,
    border: string = UI_COLORS.terracotta,
  ): void {
    if (message.length === 0) {
      return;
    }
    const last = this.entries[this.entries.length - 1];
    if (last?.message === message) {
      last.remaining = 2.5;
      return;
    }
    while (this.entries.length >= 3) {
      this.entries.shift();
    }
    this.entries.push({ message, icon, border, remaining: 2.5 });
  }

  public tick(deltaSec: number): void {
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      const entry = this.entries[i];
      if (entry === undefined) continue;
      entry.remaining -= deltaSec;
      if (entry.remaining <= 0) {
        this.entries.splice(i, 1);
      }
    }
  }

  public draw(ctx: CanvasRenderingContext2D, assets: AssetCache, logicalW: number): void {
    if (this.entries.length === 0) {
      return;
    }
    let y = 18;
    for (const entry of this.entries) {
      const alpha = entry.remaining < 0.35 ? Math.max(0, entry.remaining / 0.35) : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = uiFont(17, 600);
      const textW = ctx.measureText(entry.message).width;
      const iconW = entry.icon !== null ? 20 + 8 : 0;
      const width = Math.ceil(textW + iconW + 32);
      const height = 38;
      const x = Math.round((logicalW - width) * 0.5);

      drawPill(ctx, { x, y, width, height }, "rgba(255, 247, 235, 0.96)", entry.border, 2, 999);

      let cursorX = x + 16;
      if (entry.icon !== null) {
        const img = assets.getImage(iconToImageKey(entry.icon));
        ctx.drawImage(img, cursorX, y + 9, 20, 20);
        cursorX += 28;
      }

      ctx.font = uiFont(17, 600);
      ctx.fillStyle = UI_COLORS.ink;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(entry.message, cursorX, y + height * 0.5);
      ctx.restore();
      y += height + 8;
    }
  }
}
