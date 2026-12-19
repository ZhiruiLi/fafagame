import type { ActiveInputDevice } from "../../platform/platform-api.js";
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
  Hp = 4,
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
const DEFAULT_BUMPER_SIZE = { width: 28, height: 20 } as const;

export interface BottomDockLayoutInput {
  readonly logicalW: number;
  readonly logicalH: number;
  readonly slotCount: number;
  readonly activeDevice: ActiveInputDevice;
  readonly hpSlideProgress: number;
  readonly hpSlideEntering: boolean;
  readonly lbSize?: { readonly width: number; readonly height: number };
  readonly rbSize?: { readonly width: number; readonly height: number };
}

export interface BottomDockLayout {
  readonly lbRect: Rect | null;
  readonly hotbarRect: Rect;
  readonly rbRect: Rect | null;
  readonly equipRect: Rect;
  readonly staminaRect: Rect;
  readonly hpRect: Rect | null;
  readonly totalWidth: number;
  readonly dockGap: number;
  readonly bumperGap: number;
}

export function computeBottomDockLayout(input: BottomDockLayoutInput): BottomDockLayout {
  const {
    logicalW,
    logicalH,
    slotCount,
    activeDevice,
    hpSlideProgress,
    hpSlideEntering,
    lbSize = DEFAULT_BUMPER_SIZE,
    rbSize = DEFAULT_BUMPER_SIZE,
  } = input;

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
  const hpW = 86;
  const hpH = 86;
  const edgeMargin = 12;

  const isGamepad = activeDevice === "gamepad";
  const bumperSlotW = isGamepad ? Math.max(lbSize.width, rbSize.width) : 0;
  let dockGap = 10;
  let bumperGap = isGamepad ? 6 : 0;

  const slideEase = hpSlideEntering ? easeOutBack(hpSlideProgress) : easeInCubic(hpSlideProgress);
  const slideClamped = Math.min(1, Math.max(0, slideEase));

  const calcTotalW = (dGap: number, bGap: number): number => {
    const bumperSide = isGamepad ? bumperSlotW + bGap : 0;
    const base = bumperSide + hotbarW + bumperSide + dGap + equipW + dGap + staminaW;
    return base + (dGap + hpW) * slideClamped;
  };

  let totalWidth = calcTotalW(dockGap, bumperGap);
  const maxInnerW = Math.max(0, logicalW - edgeMargin * 2);
  if (totalWidth > maxInnerW) {
    dockGap = 6;
    if (isGamepad) {
      bumperGap = 4;
    }
    totalWidth = calcTotalW(dockGap, bumperGap);
  }

  const startX = Math.max(edgeMargin, Math.round((logicalW - totalWidth) * 0.5));
  const bottomY = logicalH - 12;
  const trayY = bottomY - trayH;

  const bumperSide = isGamepad ? bumperSlotW + bumperGap : 0;
  const hotbarX = startX + bumperSide;
  const hotbarRect: Rect = { x: hotbarX, y: trayY, width: hotbarW, height: trayH };

  const lbRect: Rect | null = isGamepad
    ? {
        x: hotbarX - bumperGap - lbSize.width,
        y: Math.round(trayY + (trayH - lbSize.height) * 0.5),
        width: lbSize.width,
        height: lbSize.height,
      }
    : null;

  const rbRect: Rect | null = isGamepad
    ? {
        x: hotbarX + hotbarW + bumperGap,
        y: Math.round(trayY + (trayH - rbSize.height) * 0.5),
        width: rbSize.width,
        height: rbSize.height,
      }
    : null;

  const equipX = hotbarX + hotbarW + bumperSide + dockGap;
  const equipRect: Rect = { x: equipX, y: trayY, width: equipW, height: trayH };

  const staminaX = equipX + equipW + dockGap;
  const staminaRect: Rect = {
    x: staminaX,
    y: bottomY - staminaH,
    width: staminaW,
    height: staminaH,
  };

  let hpRect: Rect | null = null;
  if (hpSlideProgress > 0.002) {
    const slideOffsetX = hpSlideEntering ? (1 - slideEase) * 24 : (1 - slideClamped) * 20;
    const minHpX = staminaX + staminaW + dockGap;
    const rawHpX = Math.round(minHpX + slideOffsetX);
    const maxHpX = logicalW - edgeMargin - hpW;
    const hpX = Math.max(minHpX, Math.min(maxHpX, rawHpX));
    hpRect = {
      x: hpX,
      y: bottomY - hpH,
      width: hpW,
      height: hpH,
    };
  }

  return {
    lbRect,
    hotbarRect,
    rbRect,
    equipRect,
    staminaRect,
    hpRect,
    totalWidth,
    dockGap,
    bumperGap,
  };
}

export class HudView {
  private readonly callbacks: HudCallbacks;
  private fishMessage: string | null = null;
  private fishUrgent = false;
  private fishKeyText = "";
  private fishCancelKeyText = "";

  private displayStaminaRatio = 1;
  private displayHpRatio = 1;
  private trailHpRatio = 1;
  private trailHoldUntil = 0;
  private hpFlashUntil = 0;
  private hpHitBorderUntil = 0;
  private hpSlideProgress = 0;
  private hpSlideEntering = false;
  private lastDrawSec = 0;
  private statsReady = false;
  private seenStamina = 0;
  private seenHp = 100;
  private seenGold = 0;
  private seenDay = 0;
  private seenSelected = -1;
  private seenSlots = "";
  private heldFlashUntil = 0;

  private readonly cueUntil = [0, 0, 0, 0, 0];
  private readonly cueDeny = [false, false, false, false, false];
  private readonly cueGain = [false, false, false, false, false];

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
  }

  public setFishBanner(
    message: string | null,
    urgent: boolean,
    keyText: string,
    cancelKeyText = "",
  ): void {
    this.fishMessage = message;
    this.fishUrgent = urgent;
    this.fishKeyText = keyText;
    this.fishCancelKeyText = cancelKeyText;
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
      readonly layoutActive?: boolean;
      readonly activeDevice?: ActiveInputDevice;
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
      layoutActive = false,
      activeDevice = "kbm",
      logicalW,
      logicalH,
      pointerX,
      pointerY,
      pressedRegionId,
      nowSec,
    } = options;

    this.noticeStats(world, nowSec);

    const dt = this.lastDrawSec > 0 ? Math.min(0.1, Math.max(0, nowSec - this.lastDrawSec)) : 0.016;
    this.lastDrawSec = nowSec;

    const targetRatio = Math.min(1, Math.max(0, world.stamina / Math.max(1, world.staminaMax)));
    this.displayStaminaRatio += (targetRatio - this.displayStaminaRatio) * 0.28;

    const targetHpRatio = Math.min(1, Math.max(0, world.hp / Math.max(1, world.maxHp)));
    this.displayHpRatio += (targetHpRatio - this.displayHpRatio) * 0.35;
    if (this.trailHpRatio < this.displayHpRatio) {
      this.trailHpRatio = this.displayHpRatio;
    } else if (nowSec >= this.trailHoldUntil && this.trailHpRatio > this.displayHpRatio) {
      this.trailHpRatio = Math.max(this.displayHpRatio, this.trailHpRatio - dt / 0.45);
    }

    const inCave = world.areaKind === "cave";
    if (inCave) {
      this.hpSlideEntering = true;
      this.hpSlideProgress = Math.min(1, this.hpSlideProgress + dt / 0.28);
    } else {
      this.hpSlideEntering = false;
      this.hpSlideProgress = Math.max(0, this.hpSlideProgress - dt / 0.22);
    }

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
    if (!hideHotbar && !layoutActive) {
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
        activeDevice,
        nowSec,
      );
    }

    if (!hideHotbar && !dimmedByOverlay && !layoutActive && hotbarRect !== null) {
      this.drawHeldBanner(ctx, world, hotbarRect, nowSec);
    }

    if (layoutActive && !dimmedByOverlay) {
      this.drawLayoutHintBar(ctx, logicalW, logicalH, activeDevice);
    }

    if (dimmedByOverlay || hideHotbar || layoutActive) {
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
    activeDevice: ActiveInputDevice,
    nowSec: number,
  ): Rect {
    const slotCount = world.hotbarSlots;
    const slotSize = 64;
    const hotbarPad = 8;
    const hotbarGap = 6;
    const equipPad = 8;
    const equipGap = 8;

    const lbSize = activeDevice === "gamepad" ? measureKeycapWidth(ctx, "LB", 11) : undefined;
    const rbSize = activeDevice === "gamepad" ? measureKeycapWidth(ctx, "RB", 11) : undefined;
    const layout = computeBottomDockLayout({
      logicalW,
      logicalH,
      slotCount,
      activeDevice,
      hpSlideProgress: this.hpSlideProgress,
      hpSlideEntering: this.hpSlideEntering,
      ...(lbSize !== undefined ? { lbSize } : {}),
      ...(rbSize !== undefined ? { rbSize } : {}),
    });

    const { hotbarRect, equipRect, staminaRect, lbRect, rbRect, hpRect } = layout;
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
            keyHint: activeDevice === "gamepad" ? "" : String(i + 1),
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
              tooltip.setPanelAnchor(null);
              tooltip.showItem("hud", world, def, stack.count, "", stack.quality ?? "normal");
            } else {
              tooltip.clearIfOwner("hud");
            }
          }
        }

        if (activeDevice === "gamepad" && lbRect !== null && rbRect !== null) {
          drawKeycap(ctx, "LB", lbRect.x, lbRect.y, true, 11);
          drawKeycap(ctx, "RB", rbRect.x, rbRect.y, true, 11);
        }
      },
    );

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
      keyHint: activeDevice === "gamepad" ? "Y" : "I",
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

    if (hpRect !== null) {
      const isLowHp = world.hp <= 25;
      const hpRatio = world.hp / Math.max(1, world.maxHp);
      const lowPulse = isLowHp ? 0.5 + 0.5 * Math.sin((nowSec * Math.PI * 2) / 1.4) : 0;

      ctx.save();
      ctx.globalAlpha *= Math.min(1, Math.max(0, this.hpSlideProgress));
      this.withCue(
        ctx,
        HudCue.Hp,
        nowSec,
        false,
        { x: hpRect.x + hpRect.width * 0.5, y: hpRect.y + hpRect.height * 0.5 },
        () => {
          const borderColor =
            nowSec < this.hpHitBorderUntil
              ? "#C94E3E"
              : isLowHp
                ? lerpHex("#C7AA84", "#DC6448", lowPulse)
                : UI_COLORS.woodBorder;

          drawCard(ctx, hpRect, {
            bg: "rgba(252, 245, 227, 0.95)",
            border: borderColor,
            borderWidth: 2,
            radius: 14,
            shadow: true,
          });

          // Subtle warm-rose top highlight strip distinguishing HP card from stamina card
          ctx.fillStyle = "rgba(217, 107, 88, 0.16)";
          ctx.fillRect(hpRect.x + 10, hpRect.y + 4, hpRect.width - 20, 4);

          const frameX = hpRect.x + 10;
          const frameY = hpRect.y + 10;
          const wellX = frameX + 4;
          const wellY = frameY + 8;

          ctx.fillStyle = UI_COLORS.woodDark;
          ctx.fillRect(wellX, wellY, STAMINA_BAR_WIDTH, STAMINA_BAR_HEIGHT);

          // Trailing chip bar
          const trailH = STAMINA_BAR_HEIGHT * this.trailHpRatio;
          if (trailH > 0.5) {
            ctx.fillStyle = "#F7D9B4";
            ctx.fillRect(wellX, wellY + STAMINA_BAR_HEIGHT - trailH, STAMINA_BAR_WIDTH, trailH);
          }

          // Main HP fill bar (>60% coral red, 26-60% amber-red, <=25% berry red)
          const fillH = STAMINA_BAR_HEIGHT * this.displayHpRatio;
          const fillColor = world.hp <= 25 ? "#C43D32" : hpRatio <= 0.6 ? "#E08443" : "#D95B48";
          ctx.fillStyle = fillColor;
          ctx.fillRect(wellX, wellY + STAMINA_BAR_HEIGHT - fillH, STAMINA_BAR_WIDTH, fillH);
          if (hpRatio > 0.6 && fillH >= 3) {
            ctx.fillStyle = "#F08772";
            ctx.fillRect(wellX, wellY + STAMINA_BAR_HEIGHT - fillH, STAMINA_BAR_WIDTH, 2);
          }

          // Brief warm-white inner flash on hit
          if (nowSec < this.hpFlashUntil) {
            ctx.fillStyle = "rgba(255, 248, 236, 0.55)";
            ctx.fillRect(wellX, wellY, STAMINA_BAR_WIDTH, STAMINA_BAR_HEIGHT);
          }

          const frameImg = assets.getImage("staminaFrame");
          ctx.drawImage(frameImg, frameX, frameY, 22, 66);

          const colCenterX = hpRect.x + 10 + 22 + 8 + 20;
          const heartScale = isLowHp ? 1 + 0.08 * lowPulse : 1;
          drawClayHeartIcon(ctx, colCenterX, hpRect.y + 24, heartScale);

          ctx.font = uiFont(17, 700);
          ctx.fillStyle = isLowHp ? "#C84738" : UI_COLORS.ink;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(world.hp.toString(), colCenterX, hpRect.y + 45);

          ctx.font = uiFont(11, 600);
          ctx.fillStyle = UI_COLORS.inkMuted;
          ctx.fillText(`/${world.maxHp}`, colCenterX, hpRect.y + 62);
        },
      );
      ctx.restore();
    }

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

  private drawLayoutHintBar(
    ctx: CanvasRenderingContext2D,
    logicalW: number,
    logicalH: number,
    activeDevice: ActiveInputDevice,
  ): void {
    const text = activeDevice === "gamepad" ? "A 放置 · B 退出" : "左键 放置 · 右键/Esc 退出";
    ctx.font = uiFont(15, 600);
    const width = Math.ceil(ctx.measureText(text).width + 36);
    const height = 36;
    const x = Math.round((logicalW - width) * 0.5);
    const y = logicalH - height - 18;
    drawPill(ctx, { x, y, width, height }, "rgba(58, 42, 40, 0.90)", "#C7AA84", 2, 999);
    ctx.fillStyle = UI_COLORS.creamText;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + width * 0.5, y + height * 0.5);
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

    const showCancel = !this.fishUrgent && this.fishCancelKeyText.length > 0;
    const cancelKeySize = showCancel ? measureKeycapWidth(ctx, this.fishCancelKeyText, 12) : null;
    ctx.font = uiFont(14, 600);
    const cancelTextW = showCancel ? ctx.measureText("取消").width : 0;
    const cancelBlockW = cancelKeySize !== null ? 14 + cancelKeySize.width + 6 + cancelTextW : 0;

    const contentW = 22 + 8 + keyW + textW + cancelBlockW;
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
    cursorX += textW;

    if (cancelKeySize !== null && showCancel) {
      cursorX += 14;
      drawKeycap(
        ctx,
        this.fishCancelKeyText,
        cursorX,
        y + (height - cancelKeySize.height) * 0.5,
        false,
        12,
      );
      cursorX += cancelKeySize.width + 6;
      ctx.font = uiFont(14, 600);
      ctx.fillStyle = "rgba(255, 248, 236, 0.92)";
      ctx.fillText("取消", cursorX, y + height * 0.5);
    }
  }

  private noticeStats(world: SimWorld, nowSec: number): void {
    const slots = slotSignature(world);
    if (!this.statsReady) {
      this.seenStamina = world.stamina;
      this.seenHp = world.hp;
      this.displayHpRatio = Math.min(1, Math.max(0, world.hp / Math.max(1, world.maxHp)));
      this.trailHpRatio = this.displayHpRatio;
      this.hpSlideProgress = world.areaKind === "cave" ? 1 : 0;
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
    if (world.hp !== this.seenHp) {
      const lost = world.hp < this.seenHp;
      this.cue(HudCue.Hp, lost, !lost, nowSec);
      if (lost) {
        this.trailHoldUntil = nowSec + 0.15;
        this.hpFlashUntil = nowSec + 0.14;
        this.hpHitBorderUntil = nowSec + 0.22;
      }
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
    this.seenHp = world.hp;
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

function easeOutBack(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  const c1 = 1.15;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function easeInCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x;
}

function lerpHex(hexA: string, hexB: string, t: number): string {
  const k = Math.min(1, Math.max(0, t));
  const a = Number.parseInt(hexA.slice(1), 16);
  const b = Number.parseInt(hexB.slice(1), 16);
  const r = Math.round(((a >> 16) & 255) * (1 - k) + ((b >> 16) & 255) * k);
  const g = Math.round(((a >> 8) & 255) * (1 - k) + ((b >> 8) & 255) * k);
  const bl = Math.round((a & 255) * (1 - k) + (b & 255) * k);
  return `rgb(${String(r)}, ${String(g)}, ${String(bl)})`;
}

function drawClayHeartIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  ctx.beginPath();
  ctx.moveTo(0, 6.6);
  ctx.bezierCurveTo(-1.2, 5.4, -7.8, 1.4, -7.8, -2.5);
  ctx.bezierCurveTo(-7.8, -5.8, -5.1, -7.6, -2.5, -7.6);
  ctx.bezierCurveTo(-1.0, -7.6, -0.2, -6.7, 0, -5.7);
  ctx.bezierCurveTo(0.2, -6.7, 1.0, -7.6, 2.5, -7.6);
  ctx.bezierCurveTo(5.1, -7.6, 7.8, -5.8, 7.8, -2.5);
  ctx.bezierCurveTo(7.8, 1.4, 1.2, 5.4, 0, 6.6);
  ctx.closePath();

  ctx.fillStyle = "#D95B48";
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = "#3A2A28";
  ctx.lineJoin = "round";
  ctx.stroke();

  // Warm-white clay highlight dot on upper-left lobe
  ctx.fillStyle = "#FFF2E2";
  ctx.beginPath();
  ctx.ellipse(-3.2, -3.5, 1.8, 1.1, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
