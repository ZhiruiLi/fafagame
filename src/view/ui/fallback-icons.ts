import type { PlatformApi } from "../../platform/platform-api.js";

export type OptionalItemIconKey = "iconAxe";

function strokeAndFill(
  ctx: CanvasRenderingContext2D,
  fill: string,
  stroke = "#4A3428",
  lineWidth = 5,
): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = stroke;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
}

function drawAxe(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.translate(64, 64);
  ctx.rotate(-Math.PI / 4);

  ctx.beginPath();
  ctx.roundRect(-7, -30, 14, 82, 6);
  strokeAndFill(ctx, "#A96E42");

  ctx.beginPath();
  ctx.moveTo(4, -30);
  ctx.quadraticCurveTo(36, -34, 38, -8);
  ctx.quadraticCurveTo(36, 14, 4, 6);
  ctx.lineTo(-16, 2);
  ctx.quadraticCurveTo(-22, -12, -16, -26);
  ctx.closePath();
  strokeAndFill(ctx, "#7A828C");

  ctx.beginPath();
  ctx.moveTo(27, -25);
  ctx.quadraticCurveTo(35, -8, 26, 8);
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#DDE4EC";
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.restore();
}

export function createFallbackItemIcon(
  platform: PlatformApi,
  _key: OptionalItemIconKey,
): HTMLCanvasElement {
  const surface = platform.createOffscreen2D(128, 128);
  const ctx = surface.context;
  ctx.clearRect(0, 0, 128, 128);
  drawAxe(ctx);
  return surface.source;
}
