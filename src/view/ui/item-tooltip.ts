import { findBehavior, formatText, type ItemDef, type SimWorld } from "../../sim/index.js";
import type { AssetCache } from "../asset-cache.js";
import { iconToImageKey, resolveItemIcon } from "./ui-icon.js";
import {
  UI_COLORS,
  drawCard,
  drawOutlinedText,
  drawPill,
  uiFont,
  wrapTextLines,
} from "./ui-theme.js";

export function describeItemBehaviors(world: SimWorld, def: ItemDef): readonly string[] {
  const p = world.text.prompts;
  const lines: string[] = [];
  if (findBehavior(def, "tool") !== null) {
    lines.push(p.behaviorTool);
  }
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
    lines.push(formatText(p.behaviorSell, sell.price));
  }
  return lines;
}

function defaultActionHint(world: SimWorld, def: ItemDef): string {
  const p = world.text.prompts;
  if (findBehavior(def, "food") !== null) return p.hintEat;
  if (findBehavior(def, "backpack") !== null) return p.hintEquip;
  if (findBehavior(def, "seed") !== null) return p.hintPlant;
  if (findBehavior(def, "tool") !== null) return p.hintTool;
  return "";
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

  public showItem(
    owner: string,
    world: SimWorld,
    def: ItemDef,
    count: number,
    actionHint?: string,
  ): void {
    this.content = {
      owner,
      title: def.name,
      countText: count > 1 ? `×${count}` : "",
      body: describeItemBehaviors(world, def).join("\n"),
      hint: actionHint ?? defaultActionHint(world, def),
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
      const iconImg = assets.getImage(iconToImageKey(resolveItemIcon(this.cursorDef.icon)));
      ctx.drawImage(iconImg, pointerX - 19, pointerY - 19, 40, 40);
      if (this.cursorCount > 1) {
        drawOutlinedText(
          ctx,
          this.cursorCount.toString(),
          pointerX + 24,
          pointerY + 24,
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

    let x = pointerX + 16;
    if (x + boxW + 10 > logicalW) {
      x = Math.max(10, pointerX - boxW - 14);
    }
    let y = pointerY - boxH - 12;
    if (y < 10) {
      y = Math.min(logicalH - boxH - 10, pointerY + 20);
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
