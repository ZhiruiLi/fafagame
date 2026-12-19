import {
  findBehavior,
  formatText,
  qualityPrice,
  type ItemDef,
  type ItemQuality,
  type SimWorld,
} from "../../sim/index.js";
import type { AssetCache } from "../asset-cache.js";
import { iconToImageKey, resolveItemIcon } from "./ui-icon.js";
import {
  UI_COLORS,
  drawCard,
  drawOutlinedText,
  drawPill,
  uiFont,
  wrapTextLines,
  type Rect,
} from "./ui-theme.js";

export function qualityLabel(quality: ItemQuality): string {
  switch (quality) {
    case "silver":
      return "银星";
    case "gold":
      return "金星";
    case "iridium":
      return "铱星";
    case "normal":
      return "";
  }
}

export function describeItemBehaviors(
  world: SimWorld,
  def: ItemDef,
  quality: ItemQuality = "normal",
  subtotalCount = 0,
): readonly string[] {
  const p = world.text.prompts;
  const lines: string[] = [];
  const seed = findBehavior(def, "seed");
  const crop = seed !== null ? world.catalog.findCrop(seed.crop) : null;
  if (crop !== null) {
    lines.push(formatText(p.behaviorSeed, crop.growthDays));
  }
  const food = findBehavior(def, "food");
  if (food !== null) {
    lines.push(formatText(p.behaviorFood, food.heal));
  }
  const weapon = findBehavior(def, "weapon");
  if (weapon !== null) {
    lines.push(formatText(p.behaviorWeapon, weapon.damage));
  }
  const pack = findBehavior(def, "backpack");
  if (pack !== null) {
    lines.push(formatText(p.behaviorPack, pack.slots));
  }
  const sell = findBehavior(def, "sellable");
  if (sell !== null) {
    const unit = qualityPrice(sell.price, quality);
    lines.push(formatText(p.behaviorSell, unit));
    if (subtotalCount > 1) {
      lines.push(`小计 ${unit * subtotalCount} 金`);
    }
  }
  return lines;
}

interface TooltipContent {
  readonly owner: string;
  readonly title: string;
  readonly countText: string;
  readonly body: string;
  readonly hint: string;
}

export class ItemTooltipOverlay {
  private content: TooltipContent | null = null;
  private cursorDef: ItemDef | null = null;
  private cursorCount = 0;
  private panelAnchor: Rect | null = null;
  private cursorAnchor: { readonly x: number; readonly y: number } | null = null;

  public setPanelAnchor(rect: Rect | null): void {
    this.panelAnchor = rect;
  }

  public setCursorAnchor(pos: { readonly x: number; readonly y: number } | null): void {
    this.cursorAnchor = pos;
  }

  public showItem(
    owner: string,
    world: SimWorld,
    def: ItemDef,
    count: number,
    actionHint = "",
    quality: ItemQuality = "normal",
    showSubtotal = false,
  ): void {
    const qLabel = qualityLabel(quality);
    this.content = {
      owner,
      title: qLabel.length > 0 ? `${def.name}（${qLabel}）` : def.name,
      countText: count > 1 ? `×${count}` : "",
      body: describeItemBehaviors(world, def, quality, showSubtotal ? count : 0).join("\n"),
      hint: actionHint,
    };
  }

  public showText(owner: string, title: string, body = "", hint = ""): void {
    this.content = {
      owner,
      title,
      countText: "",
      body,
      hint,
    };
  }

  public clearIfOwner(owner: string): void {
    if (this.content?.owner === owner) {
      this.content = null;
    }
  }

  public hide(): void {
    this.content = null;
  }

  public setCursorStack(def: ItemDef | null, count: number): void {
    if (def === null || count <= 0) {
      this.cursorDef = null;
      this.cursorCount = 0;
      return;
    }
    this.cursorDef = def;
    this.cursorCount = count;
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    assets: AssetCache,
    pointerX: number,
    pointerY: number,
    logicalW: number,
    logicalH: number,
  ): void {
    if (this.cursorDef !== null && this.cursorCount > 0) {
      const cx = this.cursorAnchor !== null ? this.cursorAnchor.x : pointerX;
      const cy = this.cursorAnchor !== null ? this.cursorAnchor.y : pointerY;
      const iconImg = assets.getImage(iconToImageKey(resolveItemIcon(this.cursorDef.icon)));
      ctx.drawImage(iconImg, cx - 19, cy - 19, 40, 40);
      if (this.cursorCount > 1) {
        drawOutlinedText(
          ctx,
          this.cursorCount.toString(),
          cx + 24,
          cy + 24,
          uiFont(14, 700),
          UI_COLORS.creamText,
          UI_COLORS.ink,
          4,
          "right",
          "bottom",
        );
      }
    }

    const tip = this.content;
    if (tip === null) {
      return;
    }

    const pad = 10;
    const minBodyW = 180;
    ctx.font = uiFont(16, 700);
    let headW = ctx.measureText(tip.title).width;
    let pillW = 0;
    if (tip.countText.length > 0) {
      ctx.font = uiFont(12, 600);
      pillW = ctx.measureText(tip.countText).width + 14;
      headW += 8 + pillW;
    }

    ctx.font = uiFont(13, 500);
    const bodyLines = tip.body.length > 0 ? wrapTextLines(ctx, tip.body, 220) : [];
    let bodyMaxW = 0;
    for (const line of bodyLines) {
      bodyMaxW = Math.max(bodyMaxW, ctx.measureText(line).width);
    }

    ctx.font = uiFont(12, 600);
    const hintLines = tip.hint.length > 0 ? wrapTextLines(ctx, tip.hint, 220) : [];
    let hintMaxW = 0;
    for (const line of hintLines) {
      hintMaxW = Math.max(hintMaxW, ctx.measureText(line).width);
    }

    const contentW = Math.max(minBodyW, headW, bodyMaxW, hintMaxW);
    const boxW = Math.ceil(contentW + pad * 2);

    const headH = 22;
    const bodyH = bodyLines.length > 0 ? 4 + bodyLines.length * 18 : 0;
    const hintH = hintLines.length > 0 ? 4 + hintLines.length * 16 : 0;
    const boxH = Math.ceil(pad * 2 + headH + bodyH + hintH);

    let x: number;
    let y: number;
    if (this.panelAnchor !== null) {
      const rightX = this.panelAnchor.x + this.panelAnchor.width + 14;
      const leftX = this.panelAnchor.x - boxW - 14;
      if (rightX + boxW + 10 <= logicalW) {
        x = rightX;
        y = Math.max(12, Math.min(logicalH - boxH - 12, this.panelAnchor.y + 12));
      } else if (leftX >= 10) {
        x = leftX;
        y = Math.max(12, Math.min(logicalH - boxH - 12, this.panelAnchor.y + 12));
      } else {
        x = Math.max(10, Math.min(logicalW - boxW - 10, this.panelAnchor.x));
        y = Math.max(10, this.panelAnchor.y - boxH - 10);
      }
    } else {
      x = pointerX + 16;
      if (x + boxW + 10 > logicalW) {
        x = Math.max(10, pointerX - boxW - 14);
      }
      y = pointerY - boxH - 12;
      if (y < 10) {
        y = Math.min(logicalH - boxH - 10, pointerY + 20);
      }
    }

    drawCard(
      ctx,
      { x, y, width: boxW, height: boxH },
      {
        bg: "rgba(255, 250, 237, 0.97)",
        border: "#6D4F3E",
        borderWidth: 2,
        radius: 10,
        shadow: true,
      },
    );

    let curY = y + pad;
    ctx.font = uiFont(16, 700);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(tip.title, x + pad, curY + 11);

    if (tip.countText.length > 0) {
      ctx.font = uiFont(16, 700);
      const titleW = ctx.measureText(tip.title).width;
      const pillX = x + pad + titleW + 8;
      drawPill(
        ctx,
        { x: pillX, y: curY + 2, width: pillW, height: 18 },
        UI_COLORS.paperRecessed,
        undefined,
        0,
        8,
      );
      ctx.font = uiFont(12, 600);
      ctx.fillStyle = UI_COLORS.inkMuted;
      ctx.textAlign = "center";
      ctx.fillText(tip.countText, pillX + pillW * 0.5, curY + 11);
    }
    curY += headH;

    if (bodyLines.length > 0) {
      curY += 4;
      ctx.font = uiFont(13, 500);
      ctx.fillStyle = UI_COLORS.inkMuted;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      for (const line of bodyLines) {
        ctx.fillText(line, x + pad, curY);
        curY += 18;
      }
    }

    if (hintLines.length > 0) {
      curY += 4;
      ctx.font = uiFont(12, 600);
      ctx.fillStyle = UI_COLORS.terracottaDeep;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      for (const line of hintLines) {
        ctx.fillText(line, x + pad, curY);
        curY += 16;
      }
    }
  }
}
