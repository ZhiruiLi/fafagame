import type { PlatformApi } from "../../platform/platform-api.js";
import type { AssetCache, UiImageKey } from "../asset-cache.js";

export const UI_COLORS = {
  paper: "#FFF8EC",
  paperWarm: "#F6E9D2",
  paperRecessed: "#EDE0C8",
  woodDark: "#4B362C",
  woodBorder: "#C7AA84",
  terracotta: "#D4845A",
  terracottaDeep: "#B5653E",
  leaf: "#6FA86A",
  leafBright: "#86C278",
  amber: "#E2A24B",
  berry: "#DC6448",
  sea: "#4C8DAB",
  seaDeep: "#2E6C8A",
  gold: "#E3A93B",
  ink: "#3A2A28",
  inkMuted: "#7A6558",
  creamText: "#FFF8EC",
} as const;

export const UI_FONT_FAMILY =
  '"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';

export function uiFont(size: number, weight: 500 | 600 | 700 = 600): string {
  return `${weight} ${size}px ${UI_FONT_FAMILY}`;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function pointInRect(px: number, py: number, rect: Rect): boolean {
  return px >= rect.x && px <= rect.x + rect.width && py >= rect.y && py <= rect.y + rect.height;
}

interface TintedSkinEntry {
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  readonly alpha: number;
}

function parseTint(tintHex: string): { readonly rgb: string; readonly alpha: number } {
  const clean = tintHex.startsWith("#") ? tintHex.slice(1) : tintHex;
  if (clean.length === 8) {
    const rgb = `#${clean.slice(0, 6)}`;
    const alpha = parseInt(clean.slice(6, 8), 16) / 255;
    return { rgb, alpha: Number.isFinite(alpha) ? alpha : 1 };
  }
  return { rgb: `#${clean}`, alpha: 1 };
}

export class UiSkinCache {
  private readonly assets: AssetCache;
  private readonly platform: PlatformApi;
  private readonly tintedCache = new Map<string, TintedSkinEntry>();

  constructor(assets: AssetCache, platform: PlatformApi) {
    this.assets = assets;
    this.platform = platform;
  }

  public getSkin(key: UiImageKey, tintHex?: string): TintedSkinEntry {
    const img = this.assets.getImage(key);
    const width = "naturalWidth" in img ? img.naturalWidth || img.width : img.width;
    const height = "naturalHeight" in img ? img.naturalHeight || img.height : img.height;
    if (tintHex === undefined) {
      return { source: img, width, height, alpha: 1 };
    }
    const cacheKey = `${key}:${tintHex.toLowerCase()}`;
    const existing = this.tintedCache.get(cacheKey);
    if (existing !== undefined) {
      return existing;
    }

    const { rgb, alpha } = parseTint(tintHex);
    const surface = this.platform.createOffscreen2D(width, height);
    const ctx = surface.context;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    ctx.globalCompositeOperation = "multiply";
    ctx.fillStyle = rgb;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = "destination-in";
    ctx.drawImage(img, 0, 0, width, height);
    ctx.globalCompositeOperation = "source-over";

    const entry: TintedSkinEntry = {
      source: surface.source,
      width,
      height,
      alpha,
    };
    this.tintedCache.set(cacheKey, entry);
    return entry;
  }

  public drawNineSlice(
    ctx: CanvasRenderingContext2D,
    key: UiImageKey,
    rect: Rect,
    borderH: number,
    borderV = borderH,
    tintHex?: string,
  ): void {
    const skin = this.getSkin(key, tintHex);
    const sw = skin.width;
    const sh = skin.height;
    if (sw <= 0 || sh <= 0 || rect.width <= 0 || rect.height <= 0) {
      return;
    }

    const scaleX = rect.width < borderH * 2 ? rect.width / Math.max(1, borderH * 2) : 1;
    const scaleY = rect.height < borderV * 2 ? rect.height / Math.max(1, borderV * 2) : 1;
    const s = Math.min(scaleX, scaleY);
    const dl = borderH * s;
    const dr = borderH * s;
    const dt = borderV * s;
    const db = borderV * s;

    const sx = [0, borderH, sw - borderH] as const;
    const swParts = [borderH, Math.max(0, sw - borderH * 2), borderH] as const;
    const sy = [0, borderV, sh - borderV] as const;
    const shParts = [borderV, Math.max(0, sh - borderV * 2), borderV] as const;

    const dx = [rect.x, rect.x + dl, rect.x + rect.width - dr] as const;
    const dwParts = [dl, Math.max(0, rect.width - dl - dr), dr] as const;
    const dy = [rect.y, rect.y + dt, rect.y + rect.height - db] as const;
    const dhParts = [dt, Math.max(0, rect.height - dt - db), db] as const;

    const prevAlpha = ctx.globalAlpha;
    if (skin.alpha < 1) {
      ctx.globalAlpha = prevAlpha * skin.alpha;
    }

    for (let row = 0; row < 3; row += 1) {
      const srcY = sy[row] ?? 0;
      const srcH = shParts[row] ?? 0;
      const dstY = dy[row] ?? 0;
      const dstH = dhParts[row] ?? 0;
      if (srcH <= 0 || dstH <= 0) continue;

      for (let col = 0; col < 3; col += 1) {
        const srcX = sx[col] ?? 0;
        const srcW = swParts[col] ?? 0;
        const dstX = dx[col] ?? 0;
        const dstW = dwParts[col] ?? 0;
        if (srcW <= 0 || dstW <= 0) continue;
        ctx.drawImage(skin.source, srcX, srcY, srcW, srcH, dstX, dstY, dstW, dstH);
      }
    }

    ctx.globalAlpha = prevAlpha;
  }

  public drawWindowPanel(ctx: CanvasRenderingContext2D, rect: Rect): void {
    ctx.save();
    ctx.shadowColor = "rgba(36, 23, 18, 0.28)";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 6;
    this.drawNineSlice(ctx, "panelWoodPaper", rect, 32, 32);
    ctx.restore();
  }

  public drawButton(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    text: string,
    options: {
      readonly primary?: boolean;
      readonly hovered?: boolean;
      readonly pressed?: boolean;
      readonly disabled?: boolean;
      readonly fontSize?: number;
    },
  ): void {
    const primary = options.primary ?? false;
    const hovered = options.hovered ?? false;
    const pressed = options.pressed ?? false;
    const disabled = options.disabled ?? false;
    const fontSize = options.fontSize ?? 16;

    if (primary) {
      const key: UiImageKey = disabled
        ? "btnPrimaryDisabled"
        : pressed
          ? "btnPrimaryPressed"
          : hovered
            ? "btnPrimaryHover"
            : "btnPrimary";
      this.drawNineSlice(ctx, key, rect, 24, 15);
      const fg = disabled ? UI_COLORS.woodDark : UI_COLORS.creamText;
      ctx.font = uiFont(fontSize, 600);
      ctx.fillStyle = fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, rect.x + rect.width * 0.5, rect.y + rect.height * 0.5 - (pressed ? 0 : 1));
      return;
    }

    const bg = disabled
      ? "#EDE5D8"
      : pressed
        ? "#E5D3B5"
        : hovered
          ? UI_COLORS.paperWarm
          : UI_COLORS.paper;
    const border = disabled ? "#D8CCB9" : hovered ? UI_COLORS.terracotta : UI_COLORS.woodBorder;
    const lip = disabled || pressed ? 1 : 3;

    drawRoundedBoxWithLip(ctx, rect, 11, bg, border, 2, lip);
    ctx.font = uiFont(fontSize, 600);
    ctx.fillStyle = disabled ? UI_COLORS.inkMuted : UI_COLORS.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, rect.x + rect.width * 0.5, rect.y + rect.height * 0.5 - lip * 0.35);
  }
}

export function drawRoundedPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawCard(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  options: {
    readonly bg?: string;
    readonly border?: string;
    readonly borderWidth?: number;
    readonly radius?: number;
    readonly shadow?: boolean;
  } = {},
): void {
  const bg = options.bg ?? "rgba(255, 248, 236, 0.95)";
  const border = options.border ?? UI_COLORS.woodBorder;
  const borderWidth = options.borderWidth ?? 2;
  const radius = options.radius ?? 16;
  const shadow = options.shadow ?? true;

  ctx.save();
  if (shadow) {
    ctx.shadowColor = "rgba(36, 23, 18, 0.22)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 3;
  }
  drawRoundedPath(ctx, rect.x, rect.y, rect.width, rect.height, radius);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.restore();

  if (borderWidth > 0) {
    ctx.save();
    drawRoundedPath(ctx, rect.x, rect.y, rect.width, rect.height, radius);
    ctx.lineWidth = borderWidth;
    ctx.strokeStyle = border;
    ctx.stroke();
    ctx.restore();
  }
}

export function drawPill(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  bg: string,
  border?: string,
  borderWidth = 0,
  radius = 999,
): void {
  drawCard(ctx, rect, {
    bg,
    border: border ?? "transparent",
    borderWidth,
    radius,
    shadow: false,
  });
}

export function drawRoundedBoxWithLip(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  radius: number,
  bg: string,
  border: string,
  borderWidth: number,
  bottomLip: number,
): void {
  drawRoundedPath(ctx, rect.x, rect.y + bottomLip, rect.width, rect.height - bottomLip, radius);
  ctx.fillStyle = border;
  ctx.fill();

  drawRoundedPath(
    ctx,
    rect.x + borderWidth,
    rect.y + borderWidth,
    rect.width - borderWidth * 2,
    Math.max(0, rect.height - borderWidth - (borderWidth + bottomLip)),
    Math.max(1, radius - borderWidth),
  );
  ctx.fillStyle = bg;
  ctx.fill();

  drawRoundedPath(ctx, rect.x, rect.y, rect.width, rect.height - bottomLip, radius);
  ctx.lineWidth = borderWidth;
  ctx.strokeStyle = border;
  ctx.stroke();
}

export function measureKeycapWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontSize = 13,
): { readonly width: number; readonly height: number } {
  ctx.font = uiFont(fontSize, 700);
  const textWidth = ctx.measureText(text).width;
  return {
    width: Math.ceil(textWidth + 14),
    height: Math.ceil(fontSize + 9),
  };
}

export function drawKeycap(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  dark = true,
  fontSize = 13,
): { readonly width: number; readonly height: number } {
  const size = measureKeycapWidth(ctx, text, fontSize);
  const bg = dark ? UI_COLORS.woodDark : UI_COLORS.paperWarm;
  const border = dark ? "#705446" : UI_COLORS.woodBorder;
  drawRoundedBoxWithLip(ctx, { x, y, width: size.width, height: size.height }, 6, bg, border, 1, 2);
  ctx.font = uiFont(fontSize, 700);
  ctx.fillStyle = dark ? UI_COLORS.creamText : UI_COLORS.ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + size.width * 0.5, y + (size.height - 2) * 0.5);
  return size;
}

export function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  font: string,
  fill: string,
  outlineColor: string,
  outlineWidth: number,
  align: CanvasTextAlign = "left",
  baseline: CanvasTextBaseline = "alphabetic",
): void {
  ctx.save();
  ctx.font = font;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.lineJoin = "round";
  ctx.lineWidth = outlineWidth;
  ctx.strokeStyle = outlineColor;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

export function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): readonly string[] {
  if (text.length === 0) {
    return [];
  }
  const paragraphs = text.split("\n");
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (para.length === 0) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const ch of para) {
      const candidate = current + ch;
      if (current.length > 0 && ctx.measureText(candidate).width > maxWidth) {
        lines.push(current);
        current = ch === " " ? "" : ch;
      } else {
        current = candidate;
      }
    }
    if (current.length > 0) {
      lines.push(current);
    }
  }
  return lines;
}
