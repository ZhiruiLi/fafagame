import type { FurniturePlane, SimWorld } from "../../sim/index.js";
import type { AssetCache } from "../asset-cache.js";
import { drawWarmFocusRing, type UiFocusController } from "./ui-focus.js";
import { iconToImageKey, resolveItemIcon } from "./ui-icon.js";
import type { HitRegionRegistry } from "./ui-layout.js";
import { UI_COLORS, drawCard, drawPill, pointInRect, uiFont, type Rect } from "./ui-theme.js";

export interface ActiveLoreModal {
  readonly loreId: string;
  readonly placedRef?: {
    readonly plane: FurniturePlane;
    readonly x: number;
    readonly y: number;
  };
}

function wrapChineseLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const ch of text) {
    if (ch === "\n") {
      lines.push(current);
      current = "";
      continue;
    }
    const next = current + ch;
    if (current.length > 0 && ctx.measureText(next).width > maxWidth) {
      lines.push(current);
      current = ch;
    } else {
      current = next;
    }
  }
  if (current.length > 0) {
    lines.push(current);
  }
  return lines;
}

export function drawLoreModal(
  ctx: CanvasRenderingContext2D,
  assets: AssetCache,
  hits: HitRegionRegistry,
  world: SimWorld,
  active: ActiveLoreModal,
  options: {
    readonly logicalW: number;
    readonly logicalH: number;
    readonly pointerX: number;
    readonly pointerY: number;
    readonly pointerMoved: boolean;
    readonly pressedRegionId: string | null;
    readonly focus: UiFocusController;
    readonly onClose: () => void;
    readonly onTakeFurniture: (plane: FurniturePlane, x: number, y: number) => void;
  },
): void {
  const { logicalW, logicalH, pointerX, pointerY, pointerMoved, pressedRegionId, focus } = options;
  const entry = world.text.lore[active.loreId];
  const title = entry?.title ?? active.loreId;
  const body = entry?.body ?? "";

  const cardW = 460;
  const cardH = 300;
  const cardRect: Rect = {
    x: Math.round((logicalW - cardW) / 2),
    y: Math.round((logicalH - cardH) / 2),
    width: cardW,
    height: cardH,
  };

  drawCard(ctx, cardRect);
  hits.add({
    id: "lore-card-guard",
    rect: cardRect,
    cursor: "default",
    onLeftClick: () => undefined,
  });

  const def = world.catalog.find(active.loreId);
  if (def !== null) {
    const iconImg = assets.getImage(iconToImageKey(resolveItemIcon(def.icon)));
    ctx.drawImage(iconImg, cardRect.x + 28, cardRect.y + 24, 56, 56);
  }

  ctx.fillStyle = UI_COLORS.ink;
  ctx.font = uiFont(24, 700);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(title, cardRect.x + 98, cardRect.y + 52);

  ctx.fillStyle = UI_COLORS.ink;
  ctx.font = uiFont(17, 500);
  ctx.textBaseline = "top";
  const lines = wrapChineseLines(ctx, body, cardW - 64);
  lines.forEach((line, index) => {
    ctx.fillText(line, cardRect.x + 32, cardRect.y + 102 + index * 28);
  });

  const btnH = 40;
  const btnY = cardRect.y + cardH - btnH - 22;
  const closeRect: Rect = {
    x: cardRect.x + cardW - 128 - 28,
    y: btnY,
    width: 128,
    height: btnH,
  };

  let takeRect: Rect | null = null;
  if (active.placedRef !== undefined) {
    const ref = active.placedRef;
    takeRect = {
      x: closeRect.x - 140 - 12,
      y: btnY,
      width: 140,
      height: btnH,
    };
    const takeAction = (): void => {
      options.onTakeFurniture(ref.plane, ref.x, ref.y);
      options.onClose();
    };
    if (pointerMoved && pointInRect(pointerX, pointerY, takeRect)) {
      focus.setFocus("lore-take");
    }
    focus.register({ id: "lore-take", rect: takeRect, onConfirm: takeAction });
    hits.add({
      id: "lore-take",
      rect: takeRect,
      cursor: "pointer",
      onLeftClick: takeAction,
    });
  }

  const closeHover = pointInRect(pointerX, pointerY, closeRect);
  if (pointerMoved && closeHover) {
    focus.setFocus("lore-close");
  }
  focus.register({ id: "lore-close", rect: closeRect, onConfirm: options.onClose });
  hits.add({
    id: "lore-close",
    rect: closeRect,
    cursor: "pointer",
    onLeftClick: options.onClose,
  });

  const focusedId = focus.ensureValid("lore-close");

  if (takeRect !== null) {
    const takeHover = pointInRect(pointerX, pointerY, takeRect);
    drawPill(
      ctx,
      takeRect,
      pressedRegionId === "lore-take"
        ? UI_COLORS.woodDark
        : takeHover || focusedId === "lore-take"
          ? UI_COLORS.terracotta
          : UI_COLORS.paperWarm,
      UI_COLORS.woodBorder,
      10,
    );
    ctx.fillStyle = UI_COLORS.ink;
    ctx.font = uiFont(15, 700);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      world.text.prompts.takeToBag,
      takeRect.x + takeRect.width / 2,
      takeRect.y + takeRect.height / 2,
    );
    if (focusedId === "lore-take") {
      drawWarmFocusRing(ctx, takeRect, 12, 3.5);
    }
  }

  drawPill(
    ctx,
    closeRect,
    pressedRegionId === "lore-close"
      ? UI_COLORS.woodDark
      : closeHover || focusedId === "lore-close"
        ? UI_COLORS.terracotta
        : UI_COLORS.paperWarm,
    UI_COLORS.woodBorder,
    10,
  );
  ctx.fillStyle = UI_COLORS.ink;
  ctx.font = uiFont(15, 700);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    world.text.close,
    closeRect.x + closeRect.width / 2,
    closeRect.y + closeRect.height / 2,
  );
  if (focusedId === "lore-close") {
    drawWarmFocusRing(ctx, closeRect, 12, 3.5);
  }
}
