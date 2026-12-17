import type { PlatformApi } from "../../platform/platform-api.js";

export type OptionalItemIconKey =
  "iconAxe" | "iconHammer" | "iconShellScallop" | "iconShellSpiral" | "iconShellPearl";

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

function drawHammer(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.translate(64, 64);
  ctx.rotate(-Math.PI / 4);

  // Wooden handle
  ctx.beginPath();
  ctx.roundRect(-8, -10, 16, 62, 7);
  strokeAndFill(ctx, "#B67A4B");

  // Handle grip highlight
  ctx.beginPath();
  ctx.roundRect(-4, 20, 4, 24, 2);
  ctx.fillStyle = "#D49B6A";
  ctx.fill();

  // Heavy rounded iron head
  ctx.beginPath();
  ctx.roundRect(-34, -34, 68, 30, 10);
  strokeAndFill(ctx, "#7D858E");

  // Bright top bevel on head
  ctx.beginPath();
  ctx.roundRect(-26, -29, 52, 8, 4);
  ctx.fillStyle = "#AEB6BF";
  ctx.fill();

  ctx.restore();
}

function drawAxe(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.translate(64, 64);
  ctx.rotate(-Math.PI / 4);

  // Wooden handle
  ctx.beginPath();
  ctx.roundRect(-7, -30, 14, 82, 6);
  strokeAndFill(ctx, "#A96E42");

  // Curved axe blade
  ctx.beginPath();
  ctx.moveTo(4, -30);
  ctx.quadraticCurveTo(36, -34, 38, -8);
  ctx.quadraticCurveTo(36, 14, 4, 6);
  ctx.lineTo(-16, 2);
  ctx.quadraticCurveTo(-22, -12, -16, -26);
  ctx.closePath();
  strokeAndFill(ctx, "#7A828C");

  // Bright cutting edge
  ctx.beginPath();
  ctx.moveTo(27, -25);
  ctx.quadraticCurveTo(35, -8, 26, 8);
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#DDE4EC";
  ctx.lineCap = "round";
  ctx.stroke();

  ctx.restore();
}

function drawScallop(ctx: CanvasRenderingContext2D): void {
  // Base hinge ears
  ctx.beginPath();
  ctx.roundRect(42, 88, 44, 16, 6);
  strokeAndFill(ctx, "#E5B4AA");

  // Fan shell body
  ctx.beginPath();
  ctx.moveTo(46, 94);
  ctx.quadraticCurveTo(14, 66, 24, 38);
  ctx.quadraticCurveTo(42, 16, 64, 16);
  ctx.quadraticCurveTo(86, 16, 104, 38);
  ctx.quadraticCurveTo(114, 66, 82, 94);
  ctx.closePath();
  strokeAndFill(ctx, "#F6E1DB");

  // Radial ridges
  ctx.strokeStyle = "#D49B92";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  const ribs: readonly [number, number][] = [
    [34, 42],
    [48, 28],
    [64, 24],
    [80, 28],
    [94, 42],
  ];
  for (const [rx, ry] of ribs) {
    ctx.beginPath();
    ctx.moveTo(64, 88);
    ctx.lineTo(rx, ry);
    ctx.stroke();
  }
}

function drawSpiral(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.translate(64, 66);
  ctx.rotate(-0.28);

  // Tapered spiral body
  ctx.beginPath();
  ctx.moveTo(-42, 16);
  ctx.quadraticCurveTo(-30, -18, 8, -22);
  ctx.quadraticCurveTo(38, -24, 44, 0);
  ctx.quadraticCurveTo(40, 26, 6, 26);
  ctx.quadraticCurveTo(-24, 26, -42, 16);
  ctx.closePath();
  strokeAndFill(ctx, "#DC864E");

  // Cream bands across whorls
  ctx.strokeStyle = "#F5E2C4";
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  for (const x of [-18, -2, 14]) {
    ctx.beginPath();
    ctx.moveTo(x - 4, -14);
    ctx.quadraticCurveTo(x + 5, 2, x - 4, 18);
    ctx.stroke();
  }

  // Opening lip
  ctx.beginPath();
  ctx.ellipse(26, 4, 11, 16, 0.2, 0, Math.PI * 2);
  strokeAndFill(ctx, "#F3D3B3", "#4A3428", 4);

  ctx.restore();
}

function drawPearl(ctx: CanvasRenderingContext2D): void {
  // Upper open shell valve
  ctx.beginPath();
  ctx.moveTo(24, 68);
  ctx.quadraticCurveTo(18, 22, 64, 20);
  ctx.quadraticCurveTo(110, 22, 104, 68);
  ctx.quadraticCurveTo(64, 54, 24, 68);
  ctx.closePath();
  strokeAndFill(ctx, "#9BA9BA");

  // Inner soft pink lining
  ctx.beginPath();
  ctx.moveTo(30, 66);
  ctx.quadraticCurveTo(28, 32, 64, 30);
  ctx.quadraticCurveTo(100, 32, 98, 66);
  ctx.quadraticCurveTo(64, 56, 30, 66);
  ctx.closePath();
  ctx.fillStyle = "#F2D7E2";
  ctx.fill();

  // Lower shell valve
  ctx.beginPath();
  ctx.moveTo(20, 72);
  ctx.quadraticCurveTo(64, 112, 108, 72);
  ctx.quadraticCurveTo(64, 86, 20, 72);
  ctx.closePath();
  strokeAndFill(ctx, "#8A98AA");

  // Luminous pearl
  ctx.beginPath();
  ctx.arc(64, 66, 17, 0, Math.PI * 2);
  strokeAndFill(ctx, "#FFFDF7", "#6B5E58", 4);

  // Specular highlight on pearl
  ctx.beginPath();
  ctx.arc(58, 60, 5, 0, Math.PI * 2);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
}

export function createFallbackItemIcon(
  platform: PlatformApi,
  key: OptionalItemIconKey,
): HTMLCanvasElement {
  const surface = platform.createOffscreen2D(128, 128);
  const ctx = surface.context;
  ctx.clearRect(0, 0, 128, 128);
  switch (key) {
    case "iconHammer":
      drawHammer(ctx);
      break;
    case "iconAxe":
      drawAxe(ctx);
      break;
    case "iconShellScallop":
      drawScallop(ctx);
      break;
    case "iconShellSpiral":
      drawSpiral(ctx);
      break;
    case "iconShellPearl":
      drawPearl(ctx);
      break;
  }
  return surface.source;
}
