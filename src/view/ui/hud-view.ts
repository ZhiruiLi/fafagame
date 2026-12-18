import { formatText, type SimWorld } from "../../sim/index.js";
import type { AssetCache } from "../asset-cache.js";
import { drawItemSlot } from "./item-slot-button.js";
import type { ItemTooltipOverlay } from "./item-tooltip.js";
import { IconKind, iconToImageKey } from "./ui-icon.js";
import type { HitRegionRegistry } from "./ui-layout.js";
import {
  UI_COLORS,
  drawCard,
  drawKeycap,
  drawPill,
  measureKeycapWidth,
  pointInRect,
  uiFont,
  type Rect,
  type UiSkinCache,
} from "./ui-theme.js";

export enum HudCue {
  Stamina = 0,
  Gold = 1,
  Day = 2,
  Hotbar = 3,
}

export interface HudCallbacks {
  onSelectSlot(index: number): void;
  onQuickUseSlot(index: number): void;
  onHandSlotClicked(): void;
  onBagRequested(): void;
  isMuted(): boolean;
  onToggleMute(): void;
}

const STAMINA_BAR_HEIGHT = 50;
const STAMINA_BAR_WIDTH = 14;

export class HudView {
  private readonly callbacks: HudCallbacks;
  private fishMessage: string | null = null;
  private fishUrgent = false;
  private fishKeyText = "";

  private displayStaminaRatio = 1;
  private statsReady = false;
  private seenStamina = 0;
  private seenGold = 0;
  private seenDay = 0;
  private seenSelected = -1;
  private seenSlots = "";
  private heldFlashUntil = 0;

  private readonly cueUntil = [0, 0, 0, 0];
  private readonly cueDeny = [false, false, false, false];
  private readonly cueGain = [false, false, false, false];

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
  }

  public setFishBanner(message: string | null, urgent: boolean, keyText: string): void {
    this.fishMessage = message;
    this.fishUrgent = urgent;
    this.fishKeyText = keyText;
  }

  public cue(kind: HudCue, denied: boolean, gain = false, nowSec = 0): void {
    const duration = denied ? 0.46 : 0.32;
    this.cueUntil[kind] = Math.max(this.cueUntil[kind] ?? 0, nowSec + duration);
    this.cueDeny[kind] = denied;
    this.cueGain[kind] = gain && !denied;
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    assets: AssetCache,
    skins: UiSkinCache,
    hits: HitRegionRegistry,
    tooltip: ItemTooltipOverlay,
    world: SimWorld,
    options: {
      readonly dimmedByOverlay: boolean;
      readonly hideHotbar: boolean;
      readonly logicalW: number;
      readonly logicalH: number;
      readonly pointerX: number;
      readonly pointerY: number;
      readonly pressedRegionId: string | null;
      readonly nowSec: number;
    },
  ): void {
    const {
      dimmedByOverlay,
      hideHotbar,
      logicalW,
      logicalH,
      pointerX,
      pointerY,
      pressedRegionId,
      nowSec,
    } = options;

    this.noticeStats(world, nowSec);

    const targetRatio = Math.min(1, Math.max(0, world.stamina / Math.max(1, world.staminaMax)));
    this.displayStaminaRatio += (targetRatio - this.displayStaminaRatio) * 0.28;

    ctx.save();
    if (dimmedByOverlay) {
      ctx.globalAlpha = 0.52;
    }

    this.drawTopRightCluster(
      ctx,
      assets,
      hits,
      tooltip,
      world,
      logicalW,
      pointerX,
      pointerY,
      pressedRegionId,
      dimmedByOverlay,
      nowSec,
    );

    let hotbarRect: Rect | null = null;
    if (!hideHotbar) {
      hotbarRect = this.drawBottomDock(
        ctx,
        assets,
        skins,
        hits,
        tooltip,
        world,
        logicalW,
        logicalH,
        pointerX,
        pointerY,
        pressedRegionId,
        dimmedByOverlay,
        nowSec,
      );
    }

    if (!hideHotbar && !dimmedByOverlay && hotbarRect !== null) {
      this.drawHeldBanner(ctx, world, hotbarRect, nowSec);
    }

    if (dimmedByOverlay || hideHotbar) {
      tooltip.clearIfOwner("hud");
    }

    this.drawFishBanner(ctx, assets, logicalW, logicalH);
    ctx.restore();
  }

  private drawTopRightCluster(
    ctx: CanvasRenderingContext2D,
    assets: AssetCache,
    hits: HitRegionRegistry,
    tooltip: ItemTooltipOverlay,
    world: SimWorld,
    logicalW: number,
    pointerX: number,
    pointerY: number,
    pressedRegionId: string | null,
    blocked: boolean,
    nowSec: number,
  ): void {
    const t = world.text;
    const skyKind = world.hour >= 18 ? IconKind.Moon : IconKind.Sun;
    const dateText = world.dateVisible
      ? formatText(
          t.date.length > 0 ? t.date : t.day,
          world.seasonLabel,
          world.dayOfSeason,
          world.weekdayLabel,
        )
      : "";
    const timeText = formatText(t.time, world.hour, world.minute);
    const goldText = formatText(t.gold, world.gold);

    ctx.font = uiFont(16, 600);
    const dateW = dateText.length > 0 ? ctx.measureText(dateText).width + 6 : 0;
    ctx.font = uiFont(15, 600);
    const clockW = Math.ceil(ctx.measureText(timeText).width + 16);
    ctx.font = uiFont(16, 600);
    const goldInnerW = 23 + 5 + ctx.measureText(goldText).width;
    const goldPillW = Math.ceil(goldInnerW + 16);

    const contentW = 26 + 6 + dateW + clockW + 6 + goldPillW;
    const cardW = Math.max(268, Math.ceil(contentW + 18));
    const cardH = 44;
    const cardX = logicalW - 16 - cardW;
    const cardY = 14;

    const muteSize = 40;
    const muteRect: Rect = {
      x: cardX - 8 - muteSize,
      y: cardY + Math.round((cardH - muteSize) * 0.5),
      width: muteSize,
      height: muteSize,
    };
    const muted = this.callbacks.isMuted();
    const muteHovered = !blocked && pointInRect(pointerX, pointerY, muteRect);
    const mutePressed = pressedRegionId === "hud-mute";
    drawCard(ctx, muteRect, {
      bg: mutePressed
        ? "rgba(25, 56, 62, 0.98)"
        : muteHovered
          ? "rgba(50, 96, 105, 0.98)"
          : "rgba(37, 78, 85, 0.95)",
      border: muteHovered ? "#E7CFA0" : "#BCA576",
      borderWidth: 2,
      radius: 12,
      shadow: true,
    });
    drawSpeakerIcon(ctx, muteRect, muted);
    if (!blocked) {
      hits.add({
        id: "hud-mute",
        rect: muteRect,
        cursor: "pointer",
        onLeftClick: () => {
          this.callbacks.onToggleMute();
        },
      });
      if (muteHovered) {
        tooltip.showText("hud-mute", muted ? "声音：已静音" : "声音：开启");
      } else {
        tooltip.clearIfOwner("hud-mute");
      }
    } else {
      tooltip.clearIfOwner("hud-mute");
    }

    drawCard(
      ctx,
      { x: cardX, y: cardY, width: cardW, height: cardH },
      {
        bg: "rgba(37, 78, 85, 0.97)",
        border: "#BCA576",
        borderWidth: 2,
        radius: 14,
        shadow: true,
      },
    );

    const skyImg = assets.getImage(iconToImageKey(skyKind));
    ctx.drawImage(skyImg, cardX + 9, cardY + (cardH - 26) * 0.5, 26, 26);

    if (dateText.length > 0) {
      this.withCue(
        ctx,
        HudCue.Day,
        nowSec,
        false,
        {
          x: cardX + 41 + dateW * 0.5,
          y: cardY + cardH * 0.5,
        },
        () => {
          ctx.font = uiFont(16, 600);
          ctx.fillStyle = UI_COLORS.creamText;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(dateText, cardX + 41, cardY + cardH * 0.5);
        },
      );
    }

    const goldX = cardX + cardW - 9 - goldPillW;
    const goldY = cardY + (cardH - 28) * 0.5;
    const clockX = goldX - 6 - clockW;
    const clockY = cardY + (cardH - 24) * 0.5;

    drawPill(ctx, { x: clockX, y: clockY, width: clockW, height: 24 }, "#14383F");
    ctx.font = uiFont(15, 600);
    ctx.fillStyle = UI_COLORS.creamText;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(timeText, clockX + clockW * 0.5, clockY + 12);

    this.withCue(
      ctx,
      HudCue.Gold,
      nowSec,
      false,
      { x: goldX + goldPillW * 0.5, y: goldY + 14 },
      () => {
        drawPill(
          ctx,
          { x: goldX, y: goldY, width: goldPillW, height: 28 },
          "#EFCD8C",
          "#B67B39",
          1,
          999,
        );
        const coinImg = assets.getImage(iconToImageKey(IconKind.Coin));
        ctx.drawImage(coinImg, goldX + 8, goldY + 2.5, 23, 23);
        ctx.font = uiFont(16, 700);
        ctx.fillStyle = UI_COLORS.ink;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(goldText, goldX + 8 + 23 + 5, goldY + 14);
      },
    );
  }

  private drawBottomDock(
    ctx: CanvasRenderingContext2D,
    assets: AssetCache,
    skins: UiSkinCache,
    hits: HitRegionRegistry,
    tooltip: ItemTooltipOverlay,
    world: SimWorld,
    logicalW: number,
    logicalH: number,
    pointerX: number,
    pointerY: number,
    pressedRegionId: string | null,
    blocked: boolean,
    nowSec: number,
  ): Rect {
    const slotCount = world.hotbarSlots;
    const slotSize = 64;
    const hotbarPad = 8;
    const hotbarGap = 6;
    const hotbarW = hotbarPad * 2 + slotCount * slotSize + Math.max(0, slotCount - 1) * hotbarGap;
    const trayH = 80;

    const equipPad = 8;
    const equipGap = 8;
    const equipW = equipPad * 2 + slotSize * 2 + equipGap;

    const staminaW = 86;
    const staminaH = 86;
    const dockGap = 10;
    const totalW = hotbarW + dockGap + equipW + dockGap + staminaW;

    const startX = Math.round((logicalW - totalW) * 0.5);
    const bottomY = logicalH - 12;
    const trayY = bottomY - trayH;

    const hotbarRect: Rect = { x: startX, y: trayY, width: hotbarW, height: trayH };
    const hoverState = { matched: false };

    this.withCue(
      ctx,
      HudCue.Hotbar,
      nowSec,
      false,
      { x: hotbarRect.x + hotbarRect.width * 0.5, y: hotbarRect.y + hotbarRect.height * 0.5 },
      () => {
        drawCard(ctx, hotbarRect, {
          bg: "rgba(71, 51, 41, 0.92)",
          border: "#7A5C49",
          borderWidth: 2,
          radius: 14,
          shadow: true,
        });

        for (let i = 0; i < slotCount; i += 1) {
          const sx = hotbarRect.x + hotbarPad + i * (slotSize + hotbarGap);
          const sy = hotbarRect.y + hotbarPad;
          const rect: Rect = { x: sx, y: sy, width: slotSize, height: slotSize };
          const id = `hud-slot-${i}`;
          const hovered = !blocked && pointInRect(pointerX, pointerY, rect);
          const stack = world.bag.slot(i);
          const def = stack !== null ? world.catalog.find(stack.id) : null;

          drawItemSlot(ctx, assets, skins, {
            rect,
            def,
            count: stack?.count ?? 0,
            quality: stack?.quality,
            keyHint: String(i + 1),
            selected: i === world.selectedSlot,
            hovered,
            pressed: pressedRegionId === id,
          });

          if (!blocked) {
            hits.add({
              id,
              rect,
              cursor: "pointer",
              onLeftClick: () => {
                this.callbacks.onSelectSlot(i);
              },
              onRightClick: () => {
                this.callbacks.onQuickUseSlot(i);
              },
            });
          }

          if (hovered && !hoverState.matched) {
            hoverState.matched = true;
            if (def !== null && stack !== null) {
              tooltip.showItem("hud", world, def, stack.count, "", stack.quality ?? "normal");
            } else {
              tooltip.clearIfOwner("hud");
            }
          }
        }
      },
    );

    const equipRect: Rect = {
      x: startX + hotbarW + dockGap,
      y: trayY,
      width: equipW,
      height: trayH,
    };
    drawCard(ctx, equipRect, {
      bg: "rgba(71, 51, 41, 0.92)",
      border: "#7A5C49",
      borderWidth: 2,
      radius: 14,
      shadow: true,
    });

    const handRect: Rect = {
      x: equipRect.x + equipPad,
      y: equipRect.y + equipPad,
      width: slotSize,
      height: slotSize,
    };
    const handHovered = !blocked && pointInRect(pointerX, pointerY, handRect);
    const heldStack = world.heldStack;
    const heldDef = world.heldDef;
    const p = world.text.prompts;

    this.withCue(
      ctx,
      HudCue.Hotbar,
      nowSec,
      false,
      { x: handRect.x + handRect.width * 0.5, y: handRect.y + handRect.height * 0.5 },
      () => {
        drawItemSlot(ctx, assets, skins, {
          rect: handRect,
          def: heldDef,
          count: heldStack?.count ?? 0,
          quality: heldStack?.quality,
          keyHint: p.heldPrefix,
          emptySilhouette: IconKind.Hand,
          selected: heldDef !== null,
          hovered: handHovered,
          pressed: pressedRegionId === "hud-hand",
        });
      },
    );

    if (!blocked) {
      hits.add({
        id: "hud-hand",
        rect: handRect,
        cursor: "pointer",
        onLeftClick: () => {
          this.callbacks.onHandSlotClicked();
        },
        onRightClick: () => {
          this.callbacks.onQuickUseSlot(world.selectedSlot);
        },
      });
    }

    if (handHovered && !hoverState.matched) {
      hoverState.matched = true;
      if (heldDef !== null && heldStack !== null) {
        tooltip.showItem("hud", world, heldDef, heldStack.count, "", heldStack.quality ?? "normal");
      } else {
        tooltip.showText("hud", p.emptyHands);
      }
    }

    const packRect: Rect = {
      x: equipRect.x + equipPad + slotSize + equipGap,
      y: equipRect.y + equipPad,
      width: slotSize,
      height: slotSize,
    };
    const packHovered = !blocked && pointInRect(pointerX, pointerY, packRect);
    const packDef = world.equippedPackDef;

    drawItemSlot(ctx, assets, skins, {
      rect: packRect,
      def: packDef,
      count: packDef !== null ? 1 : 0,
      keyHint: "I",
      emptySilhouette: IconKind.Bag,
      selected: false,
      hovered: packHovered,
      pressed: pressedRegionId === "hud-pack",
    });

    if (!blocked) {
      hits.add({
        id: "hud-pack",
        rect: packRect,
        cursor: "pointer",
        onLeftClick: () => {
          this.callbacks.onBagRequested();
        },
        onRightClick: () => {
          this.callbacks.onBagRequested();
        },
      });
    }

    if (packHovered && !hoverState.matched) {
      hoverState.matched = true;
      if (packDef !== null) {
        tooltip.showItem("hud", world, packDef, 1, p.packSlotTooltip);
      } else {
        tooltip.showText(
          "hud",
          p.bagPackSlotTitle,
          formatText(p.bagCapacityPill, world.bag.capacity),
          p.packSlotTooltip,
        );
      }
    }

    if (!hoverState.matched) {
      tooltip.clearIfOwner("hud");
    }

    const staminaRect: Rect = {
      x: equipRect.x + equipW + dockGap,
      y: bottomY - staminaH,
      width: staminaW,
      height: staminaH,
    };

    this.withCue(
      ctx,
      HudCue.Stamina,
      nowSec,
      world.stamina <= 20,
      { x: staminaRect.x + staminaRect.width * 0.5, y: staminaRect.y + staminaRect.height * 0.5 },
      () => {
        drawCard(ctx, staminaRect, {
          bg: "rgba(252, 245, 227, 0.95)",
          border: UI_COLORS.woodBorder,
          borderWidth: 2,
          radius: 14,
          shadow: true,
        });

        const frameX = staminaRect.x + 10;
        const frameY = staminaRect.y + 10;
        const wellX = frameX + 4;
        const wellY = frameY + 8;

        ctx.fillStyle = UI_COLORS.woodDark;
        ctx.fillRect(wellX, wellY, STAMINA_BAR_WIDTH, STAMINA_BAR_HEIGHT);

        const fillH = STAMINA_BAR_HEIGHT * this.displayStaminaRatio;
        ctx.fillStyle =
          world.stamina <= 20
            ? UI_COLORS.berry
            : world.stamina <= 45
              ? UI_COLORS.amber
              : UI_COLORS.leaf;
        ctx.fillRect(wellX, wellY + STAMINA_BAR_HEIGHT - fillH, STAMINA_BAR_WIDTH, fillH);

        const frameImg = assets.getImage("staminaFrame");
        ctx.drawImage(frameImg, frameX, frameY, 22, 66);

        const colCenterX = staminaRect.x + 10 + 22 + 8 + 20;
        const iconImg = assets.getImage(iconToImageKey(IconKind.Stamina));
        ctx.drawImage(iconImg, colCenterX - 9, staminaRect.y + 15, 18, 18);

        ctx.font = uiFont(17, 700);
        ctx.fillStyle = world.stamina <= 20 ? UI_COLORS.berry : UI_COLORS.ink;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(world.stamina.toString(), colCenterX, staminaRect.y + 45);

        ctx.font = uiFont(11, 600);
        ctx.fillStyle = UI_COLORS.inkMuted;
        ctx.fillText(`/${world.staminaMax}`, colCenterX, staminaRect.y + 62);
      },
    );

    return hotbarRect;
  }

  private drawHeldBanner(
    ctx: CanvasRenderingContext2D,
    world: SimWorld,
    hotbarRect: Rect,
    nowSec: number,
  ): void {
    const heldStack = world.heldStack;
    const heldDef = world.heldDef;
    if (heldDef === null || heldStack === null) {
      return;
    }
    const remain = this.heldFlashUntil - nowSec;
    if (remain <= 0) {
      return;
    }

    const p = world.text.prompts;
    const text =
      heldStack.count > 1
        ? `${p.heldPrefix}：${heldDef.name} ×${heldStack.count}`
        : `${p.heldPrefix}：${heldDef.name}`;

    ctx.font = uiFont(13, 600);
    const width = Math.ceil(ctx.measureText(text).width + 24);
    const height = 26;
    const x = Math.round(hotbarRect.x + (hotbarRect.width - width) * 0.5);
    const y = Math.round(hotbarRect.y - height - 8);
    const fade = Math.min(1, remain / 0.35);

    ctx.save();
    ctx.globalAlpha *= fade;
    drawPill(ctx, { x, y, width, height }, "rgba(61, 43, 36, 0.88)", "#8A6B57", 1, 10);
    ctx.font = uiFont(13, 600);
    ctx.fillStyle = UI_COLORS.creamText;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + width * 0.5, y + height * 0.5);
    ctx.restore();
  }

  private drawFishBanner(
    ctx: CanvasRenderingContext2D,
    assets: AssetCache,
    logicalW: number,
    logicalH: number,
  ): void {
    if (this.fishMessage === null || this.fishMessage.length === 0) {
      return;
    }
    ctx.font = uiFont(20, 700);
    const textW = ctx.measureText(this.fishMessage).width;
    const keySize =
      this.fishUrgent && this.fishKeyText.length > 0
        ? measureKeycapWidth(ctx, this.fishKeyText, 13)
        : null;
    const keyW = keySize !== null ? keySize.width + 8 : 0;
    const contentW = 22 + 8 + keyW + textW;
    const width = Math.max(380, Math.ceil(contentW + 36));
    const height = 54;
    const x = Math.round((logicalW - width) * 0.5);
    const y = Math.round(logicalH * 0.5 - 152);

    const bg = this.fishUrgent ? "rgba(219, 92, 64, 0.96)" : "rgba(46, 107, 138, 0.93)";
    drawPill(ctx, { x, y, width, height }, bg, "#FFFFFF", 2, 999);

    let cursorX = x + (width - contentW) * 0.5;
    const fishImg = assets.getImage(iconToImageKey(IconKind.Fish));
    ctx.drawImage(fishImg, cursorX, y + (height - 22) * 0.5, 22, 22);
    cursorX += 30;

    if (keySize !== null && this.fishUrgent) {
      drawKeycap(ctx, this.fishKeyText, cursorX, y + (height - keySize.height) * 0.5, false, 13);
      cursorX += keySize.width + 8;
    }

    ctx.font = uiFont(20, 700);
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(this.fishMessage, cursorX, y + height * 0.5);
  }

  private noticeStats(world: SimWorld, nowSec: number): void {
    const slots = slotSignature(world);
    if (!this.statsReady) {
      this.seenStamina = world.stamina;
      this.seenGold = world.gold;
      this.seenDay = world.day;
      this.seenSelected = world.selectedSlot;
      this.seenSlots = slots;
      this.statsReady = true;
      this.heldFlashUntil = world.heldDef !== null ? nowSec + 1.5 : 0;
      return;
    }

    if (world.stamina !== this.seenStamina) {
      this.cue(HudCue.Stamina, false, world.stamina > this.seenStamina, nowSec);
    }
    if (world.gold !== this.seenGold) {
      this.cue(HudCue.Gold, false, world.gold > this.seenGold, nowSec);
    }
    if (world.day !== this.seenDay) {
      this.cue(HudCue.Day, false, true, nowSec);
    }
    if (slots !== this.seenSlots) {
      this.cue(HudCue.Hotbar, false, true, nowSec);
    }
    if (world.selectedSlot !== this.seenSelected) {
      this.heldFlashUntil = world.heldDef !== null ? nowSec + 1.5 : 0;
    }

    this.seenStamina = world.stamina;
    this.seenGold = world.gold;
    this.seenDay = world.day;
    this.seenSelected = world.selectedSlot;
    this.seenSlots = slots;
  }

  private withCue(
    ctx: CanvasRenderingContext2D,
    cue: HudCue,
    nowSec: number,
    lowShake: boolean,
    pivot: { readonly x: number; readonly y: number },
    drawFn: () => void,
  ): void {
    const until = this.cueUntil[cue] ?? 0;
    const deny = this.cueDeny[cue] ?? false;

    if (nowSec >= until && !lowShake) {
      drawFn();
      return;
    }

    ctx.save();
    ctx.translate(pivot.x, pivot.y);
    if (nowSec < until) {
      const remain = until - nowSec;
      const amp = deny ? 1 : 0.6;
      const scale = 1 + Math.sin(remain * 26) * 0.05 * amp;
      const rotRad = deny ? (Math.sin(remain * 42) * 2.6 * Math.PI) / 180 : 0;
      ctx.rotate(rotRad);
      ctx.scale(scale, scale);
    } else if (lowShake) {
      ctx.rotate((Math.sin(nowSec * 18) * 1.4 * Math.PI) / 180);
    }
    ctx.translate(-pivot.x, -pivot.y);
    drawFn();
    ctx.restore();
  }
}

function slotSignature(world: SimWorld): string {
  const parts: string[] = [];
  for (let i = 0; i < world.bag.capacity; i += 1) {
    const slot = world.bag.slot(i);
    parts.push(slot === null ? "-" : `${slot.id}:${slot.count}`);
  }
  return `${parts.join("|")}@${world.equippedPackId ?? ""}`;
}

function drawSpeakerIcon(ctx: CanvasRenderingContext2D, rect: Rect, muted: boolean): void {
  const cx = rect.x + rect.width * 0.5;
  const cy = rect.y + rect.height * 0.5;
  ctx.save();
  ctx.fillStyle = muted ? "#BFAEA2" : UI_COLORS.creamText;
  ctx.strokeStyle = muted ? "#BFAEA2" : UI_COLORS.creamText;
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.beginPath();
  ctx.moveTo(cx - 9, cy - 4);
  ctx.lineTo(cx - 4, cy - 4);
  ctx.lineTo(cx + 2, cy - 9);
  ctx.lineTo(cx + 2, cy + 9);
  ctx.lineTo(cx - 4, cy + 4);
  ctx.lineTo(cx - 9, cy + 4);
  ctx.closePath();
  ctx.fill();

  if (muted) {
    ctx.strokeStyle = "#E87A64";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(cx + 5, cy - 5);
    ctx.lineTo(cx + 12, cy + 5);
    ctx.moveTo(cx + 12, cy - 5);
    ctx.lineTo(cx + 5, cy + 5);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(cx + 3, cy, 4.5, -0.7, 0.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 3, cy, 8.2, -0.72, 0.72);
    ctx.stroke();
  }
  ctx.restore();
}
