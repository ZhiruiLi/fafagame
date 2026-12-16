import { Vector3, type Camera } from "three";
import type { AssetCache } from "../asset-cache.js";
import { iconToImageKey, type IconKind } from "./ui-icon.js";
import { UI_COLORS, drawKeycap, drawPill, measureKeycapWidth, uiFont } from "./ui-theme.js";

export interface WorldBadgeSpec {
  readonly id: string;
  readonly worldPos: Vector3;
  readonly text: string;
  readonly accent: string;
  readonly icon: IconKind | null;
  readonly keyHint: string | null;
  readonly pulse: boolean;
  readonly darkBg: boolean;
}

export class WorldIndicatorLayer {
  private readonly projected = new Vector3();

  public draw(
    ctx: CanvasRenderingContext2D,
    assets: AssetCache,
    camera: Camera | null,
    specs: readonly WorldBadgeSpec[],
    hiddenByOverlay: boolean,
    logicalW: number,
    logicalH: number,
    nowSec: number,
  ): void {
    if (camera === null || hiddenByOverlay || specs.length === 0) {
      return;
    }

    for (let i = 0; i < specs.length; i += 1) {
      const spec = specs[i];
      if (spec === undefined) continue;
      this.projected.copy(spec.worldPos).project(camera);
      if (this.projected.z > 1 || this.projected.z < -1) {
        continue;
      }

      const sx = (this.projected.x * 0.5 + 0.5) * logicalW;
      const sy = (-this.projected.y * 0.5 + 0.5) * logicalH;
      if (sx < -80 || sx > logicalW + 80 || sy < -80 || sy > logicalH + 80) {
        continue;
      }

      ctx.font = uiFont(15, 600);
      const textW = ctx.measureText(spec.text).width;
      const iconW = spec.icon !== null ? 18 + 6 : 0;
      const keySize =
        spec.keyHint !== null && spec.keyHint.length > 0
          ? measureKeycapWidth(ctx, spec.keyHint, 12)
          : null;
      const keyW = keySize !== null ? keySize.width + 6 : 0;

      const width = Math.ceil(22 + iconW + keyW + textW);
      const height = 30;
      const bob = spec.pulse ? Math.sin(nowSec * 4.2 + i) * 4 : 0;

      const x = Math.min(Math.max(12, sx - width * 0.5), Math.max(12, logicalW - width - 12));
      const y = Math.min(
        Math.max(12, sy - height - 10 + bob),
        Math.max(12, logicalH - height - 96),
      );

      const bg = spec.darkBg ? "rgba(51, 36, 31, 0.90)" : "rgba(255, 247, 235, 0.95)";
      drawPill(ctx, { x, y, width, height }, bg, spec.accent, 2, 999);

      let cursorX = x + 11;
      if (spec.icon !== null) {
        const img = assets.getImage(iconToImageKey(spec.icon));
        ctx.drawImage(img, cursorX, y + (height - 18) * 0.5, 18, 18);
        cursorX += 24;
      }

      if (spec.keyHint !== null && spec.keyHint.length > 0 && keySize !== null) {
        drawKeycap(ctx, spec.keyHint, cursorX, y + (height - keySize.height) * 0.5, false, 12);
        cursorX += keySize.width + 6;
      }

      ctx.font = uiFont(15, 600);
      ctx.fillStyle = spec.darkBg ? UI_COLORS.creamText : UI_COLORS.ink;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(spec.text, cursorX, y + height * 0.5);
    }
  }
}
