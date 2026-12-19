import { Vector3, type Camera } from "three";
import { uiFont } from "./ui-theme.js";

interface FloatingTextItem {
  readonly worldPos: Vector3;
  readonly text: string;
  readonly color: string;
  readonly offsetX: number;
  elapsed: number;
  readonly duration: number;
}

const DEFAULT_DURATION_SEC = 0.85;

function easeOutCubic(t: number): number {
  const u = 1 - Math.min(1, Math.max(0, t));
  return 1 - u * u * u;
}

export class FloatingTextLayer {
  private readonly items: FloatingTextItem[] = [];
  private readonly projected = new Vector3();
  private staggerIndex = 0;

  public spawn(worldPos: Vector3, text: string, color = "#D64538"): void {
    const offsets = [0, -10, 10, -6, 6];
    const offsetX = offsets[this.staggerIndex % offsets.length] ?? 0;
    this.staggerIndex += 1;
    this.items.push({
      worldPos: worldPos.clone(),
      text,
      color,
      offsetX,
      elapsed: 0,
      duration: DEFAULT_DURATION_SEC,
    });
  }

  public tick(deltaSec: number): void {
    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      const item = this.items[i];
      if (item === undefined) continue;
      item.elapsed += deltaSec;
      if (item.elapsed >= item.duration) {
        this.items.splice(i, 1);
      }
    }
  }

  public clear(): void {
    this.items.length = 0;
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    camera: Camera | null,
    logicalW: number,
    logicalH: number,
  ): void {
    if (camera === null || this.items.length === 0) {
      return;
    }

    for (const item of this.items) {
      this.projected.copy(item.worldPos).project(camera);
      if (this.projected.z > 1 || this.projected.z < -1) {
        continue;
      }

      const sx = (this.projected.x * 0.5 + 0.5) * logicalW + item.offsetX;
      const baseSy = (-this.projected.y * 0.5 + 0.5) * logicalH;
      const progress = Math.min(1, Math.max(0, item.elapsed / item.duration));
      const rise = 34 * easeOutCubic(progress);
      const sy = baseSy - rise;

      // Pop-in scale during first 0.15s: 0.78 -> 1.08 -> 1.0
      let scale = 1.0;
      if (item.elapsed < 0.09) {
        const k = item.elapsed / 0.09;
        scale = 0.78 + (1.08 - 0.78) * easeOutCubic(k);
      } else if (item.elapsed < 0.15) {
        const k = (item.elapsed - 0.09) / 0.06;
        scale = 1.08 - 0.08 * k;
      }

      // Fade out during last 0.30s
      const remain = item.duration - item.elapsed;
      const alpha = remain < 0.3 ? Math.max(0, remain / 0.3) : 1;

      ctx.save();
      ctx.globalAlpha *= alpha;
      ctx.translate(sx, sy);
      ctx.scale(scale, scale);
      ctx.font = uiFont(16, 700);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";

      // Subtle dark brown drop shadow
      ctx.fillStyle = "rgba(58, 42, 40, 0.35)";
      ctx.fillText(item.text, 0, 1.5);

      // Warm parchment outer stroke
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "#FFF6E8";
      ctx.strokeText(item.text, 0, 0);

      // Main fill
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, 0, 0);
      ctx.restore();
    }
  }
}
