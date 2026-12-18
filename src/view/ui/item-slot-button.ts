import type { ItemDef, ItemQuality } from "../../sim/index.js";
import type { AssetCache, UiImageKey } from "../asset-cache.js";
import { IconKind, iconToImageKey, resolveItemIcon } from "./ui-icon.js";
import { UI_COLORS, drawOutlinedText, uiFont, type Rect, type UiSkinCache } from "./ui-theme.js";

export interface SlotDrawOptions {
  readonly rect: Rect;
  readonly def: ItemDef | null;
  readonly count: number;
  readonly quality?: ItemQuality | undefined;
  readonly keyHint?: string;
  readonly emptySilhouette?: IconKind;
  readonly selected?: boolean;
  readonly locked?: boolean;
  readonly ghosted?: boolean;
  readonly hovered?: boolean;
  readonly pressed?: boolean;
  readonly denyTint?: boolean;
}

export function drawItemSlot(
  ctx: CanvasRenderingContext2D,
  assets: AssetCache,
  skins: UiSkinCache,
  options: SlotDrawOptions,
): void {
  const {
    rect,
    def,
    count,
    quality,
    keyHint = "",
    emptySilhouette,
    selected = false,
    locked = false,
    ghosted = false,
    hovered = false,
    pressed = false,
    denyTint = false,
  } = options;

  const hasItem = !locked && def !== null && count > 0;
  const scale = selected && !locked ? 1.06 : 1;
  const drawRect: Rect =
    scale === 1
      ? rect
      : {
          x: rect.x - rect.width * (scale - 1) * 0.5,
          y: rect.y - rect.height * (scale - 1) * 0.5,
          width: rect.width * scale,
          height: rect.height * scale,
        };

  ctx.save();
  if (ghosted) {
    ctx.globalAlpha = 0.42;
  }

  let bgKey: UiImageKey = "slotEmpty";
  let border = 20;
  let tint: string | undefined;

  if (locked) {
    bgKey = "slotEmpty";
    tint = "#C2B49BCC";
  } else if (selected) {
    bgKey = "slotSelected";
    border = 24;
  } else if (hasItem) {
    bgKey = "slotFilled";
    if (pressed) {
      bgKey = "slotSelected";
      border = 24;
    } else if (hovered) {
      tint = "#FFE0AB";
    }
  } else if (hovered) {
    tint = "#FFEACA";
  }

  if (denyTint) {
    tint = "#FFA694";
  }

  skins.drawNineSlice(ctx, bgKey, drawRect, border, border, tint);

  if (locked) {
    const iconSize = rect.width * 0.61;
    const lockImg = assets.getImage(iconToImageKey(IconKind.Lock));
    ctx.save();
    ctx.globalAlpha *= 0.42;
    ctx.drawImage(
      lockImg,
      rect.x + (rect.width - iconSize) * 0.5,
      rect.y + (rect.height - iconSize) * 0.5,
      iconSize,
      iconSize,
    );
    ctx.restore();
    ctx.restore();
    return;
  }

  if (def !== null && count > 0) {
    const itemSize = drawRect.width * 0.96;
    const iconImg = assets.getImage(iconToImageKey(resolveItemIcon(def.icon)));
    ctx.drawImage(
      iconImg,
      drawRect.x + (drawRect.width - itemSize) * 0.5,
      drawRect.y + (drawRect.height - itemSize) * 0.5,
      itemSize,
      itemSize,
    );
  } else if (emptySilhouette !== undefined) {
    const silSize = drawRect.width * 0.61;
    const silImg = assets.getImage(iconToImageKey(emptySilhouette));
    ctx.save();
    ctx.globalAlpha *= 0.32;
    ctx.drawImage(
      silImg,
      drawRect.x + (drawRect.width - silSize) * 0.5,
      drawRect.y + (drawRect.height - silSize) * 0.5,
      silSize,
      silSize,
    );
    ctx.restore();
  }

  if (keyHint.length > 0) {
    const multiChar = keyHint.length > 1;
    const keyColor = multiChar ? UI_COLORS.creamText : selected ? "#A3341D" : UI_COLORS.ink;
    const outlineColor = multiChar ? UI_COLORS.woodDark : UI_COLORS.creamText;
    if (multiChar) {
      drawOutlinedText(
        ctx,
        keyHint,
        drawRect.x + drawRect.width * 0.5,
        drawRect.y - 4,
        uiFont(12, 700),
        keyColor,
        outlineColor,
        4,
        "center",
        "bottom",
      );
    } else {
      drawOutlinedText(
        ctx,
        keyHint,
        drawRect.x + 9,
        drawRect.y + 6,
        uiFont(12, 700),
        keyColor,
        outlineColor,
        4,
        "left",
        "top",
      );
    }
  }

  if (hasItem && quality !== undefined && quality !== "normal") {
    const badgeColor =
      quality === "silver" ? "#DCE4EE" : quality === "gold" ? "#F5C742" : "#B975F5";
    drawOutlinedText(
      ctx,
      "★",
      drawRect.x + 8,
      drawRect.y + drawRect.height - 6,
      uiFont(13, 700),
      badgeColor,
      UI_COLORS.ink,
      3,
      "left",
      "bottom",
    );
  }

  if (hasItem && count > 1) {
    drawOutlinedText(
      ctx,
      count.toString(),
      drawRect.x + drawRect.width - 7,
      drawRect.y + drawRect.height - 5,
      uiFont(13, 700),
      UI_COLORS.ink,
      UI_COLORS.creamText,
      3,
      "right",
      "bottom",
    );
  }

  ctx.restore();
}
