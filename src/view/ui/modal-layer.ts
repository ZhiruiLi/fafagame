import {
  daysUntilNextMerchant,
  findBehavior,
  formatText,
  type BuildingKind,
  type CaveTradeOfferDef,
  type FurniturePlane,
  type ItemDef,
  type SimWorld,
} from "../../sim/index.js";
import type { AssetCache } from "../asset-cache.js";
import type { GridDir } from "../input/semantic-input.js";
import { drawItemSlot } from "./item-slot-button.js";
import { describeItemBehaviors, type ItemTooltipOverlay } from "./item-tooltip.js";
import { drawLoreModal, type ActiveLoreModal } from "./modal-lore.js";
import { drawPaintedDoorModal } from "./modal-painted-door.js";
import { UiFocusController, drawDashedHeldOutline, drawWarmFocusRing } from "./ui-focus.js";
import { IconKind, iconToImageKey, resolveItemIcon } from "./ui-icon.js";
import type { HitRegionRegistry } from "./ui-layout.js";
import {
  UI_COLORS,
  drawCard,
  drawPill,
  pointInRect,
  uiFont,
  type Rect,
  type UiSkinCache,
} from "./ui-theme.js";

export enum ModalKind {
  None = "None",
  Bag = "Bag",
  Shop = "Shop",
  Shipping = "Shipping",
  Lore = "Lore",
  PaintedDoor = "PaintedDoor",
}

export interface ModalCallbacks {
  onSelectSlot(slot: number): void;
  onMoveSlot(from: number, to: number): void;
  onMoveOne(from: number, to: number): void;
  onQuickMove(slot: number): void;
  onSortBag(): void;
  onEatSlot(slot: number): void;
  onEquipPackSlot(slot: number): void;
  onUnequipPack(): void;
  onBuy(itemId: string): void;
  onSell(itemId: string, count: number): void;
  onShippingDeposit(bagSlot: number, count: number): void;
  onShippingWithdraw(shippingIndex: number, count: number): void;
  onShippingDepositAll(): void;
  onUiClick?(): void;
  onBuild(kind: BuildingKind): void;
  onCancelBuild(id: string): void;
  onMoveBuild(id: string): void;
  onUpgradeHouse(): void;
  onEditBuildings(): void;
  onDemolish(id: string): void;
  onRelocate(id: string): void;
  onTradeOffer?(offerId: string): void;
  onTakeLoreFurniture?(plane: FurniturePlane, x: number, y: number): void;
  onSelectPaintedDoor?(fromDoorId: string, targetDoorId: string): void;
}

export class ModalLayer {
  public readonly focus = new UiFocusController();

  private activeKind: ModalKind = ModalKind.None;
  private activeLore: ActiveLoreModal | null = null;
  private activePaintedDoorFrom: string | null = null;
  private heldSlot: number | null = null;
  private packDenyUntil = 0;
  private shopScrollY = 0;
  private shopScrollMax = 0;
  private shopScrollRect: Rect | null = null;
  private readonly shopItemContentBounds = new Map<
    string,
    { readonly top: number; readonly bottom: number }
  >();
  private lastPointerX = -9999;
  private lastPointerY = -9999;
  private editChrome: { id: string; name: string; canDemolish: boolean } | null = null;
  private readonly callbacks: ModalCallbacks;

  constructor(callbacks: ModalCallbacks) {
    this.callbacks = callbacks;
  }

  public get active(): ModalKind {
    return this.activeKind;
  }

  public get isHoldingSlot(): boolean {
    return this.heldSlot !== null;
  }

  public handleCancel(): boolean {
    if (this.activeKind === ModalKind.Bag && this.heldSlot !== null) {
      this.heldSlot = null;
      return true;
    }
    return this.close();
  }

  public handleNavigation(
    dir: GridDir | null,
    dtMs: number,
    confirm: boolean,
    quickTransfer: boolean,
  ): boolean {
    if (this.activeKind === ModalKind.None) {
      return false;
    }
    const moved = this.focus.updateDirection(dir, dtMs);
    if (moved && this.activeKind === ModalKind.Shop) {
      this.scrollFocusedShopItemIntoView();
    }
    let handled = moved;
    if (confirm) {
      handled = this.focus.confirm() || handled;
    }
    if (quickTransfer) {
      handled = this.focus.quickTransfer() || handled;
    }
    return handled;
  }

  private scrollFocusedShopItemIntoView(): void {
    const id = this.focus.focusedId;
    if (id === null || this.shopScrollRect === null) {
      return;
    }
    const bounds = this.shopItemContentBounds.get(id);
    if (bounds === undefined) {
      return;
    }
    const viewH = this.shopScrollRect.height;
    if (bounds.top < this.shopScrollY) {
      this.shopScrollY = Math.max(0, bounds.top - 8);
    } else if (bounds.bottom > this.shopScrollY + viewH) {
      this.shopScrollY = Math.min(this.shopScrollMax, bounds.bottom - viewH + 8);
    }
  }

  public toggleBag(world: SimWorld): void {
    if (this.activeKind === ModalKind.Bag) {
      this.close();
      return;
    }
    this.open(ModalKind.Bag, world);
  }

  public openShop(world: SimWorld): void {
    this.shopScrollY = 0;
    this.open(ModalKind.Shop, world);
  }

  public openShipping(world: SimWorld): void {
    this.open(ModalKind.Shipping, world);
  }

  public openLore(
    world: SimWorld,
    loreId: string,
    placedRef?: { readonly plane: FurniturePlane; readonly x: number; readonly y: number },
  ): void {
    this.activeLore = placedRef !== undefined ? { loreId, placedRef } : { loreId };
    this.open(ModalKind.Lore, world);
  }

  public openPaintedDoor(world: SimWorld, fromDoorId: string): void {
    this.activePaintedDoorFrom = fromDoorId;
    this.open(ModalKind.PaintedDoor, world);
  }

  public refreshActive(world: SimWorld): void {
    if (this.activeKind === ModalKind.None) {
      return;
    }
    this.sanitizeHeldSlot(world);
  }

  public setEditChrome(target: { id: string; name: string; canDemolish: boolean } | null): void {
    this.editChrome = target;
  }

  public close(): boolean {
    if (this.activeKind === ModalKind.None) {
      return false;
    }
    this.activeKind = ModalKind.None;
    this.activeLore = null;
    this.activePaintedDoorFrom = null;
    this.heldSlot = null;
    this.shopScrollRect = null;
    this.shopItemContentBounds.clear();
    this.focus.reset();
    return true;
  }

  public cuePackSlotDenied(nowSec: number): void {
    this.packDenyUntil = nowSec + 0.45;
  }

  public handleWheel(deltaY: number, pointerX: number, pointerY: number): boolean {
    if (this.activeKind !== ModalKind.Shop || this.shopScrollRect === null) {
      return false;
    }
    if (!pointInRect(pointerX, pointerY, this.shopScrollRect)) {
      return false;
    }
    this.shopScrollY = Math.min(this.shopScrollMax, Math.max(0, this.shopScrollY + deltaY * 0.45));
    return true;
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    assets: AssetCache,
    skins: UiSkinCache,
    hits: HitRegionRegistry,
    tooltip: ItemTooltipOverlay,
    world: SimWorld,
    options: {
      readonly logicalW: number;
      readonly logicalH: number;
      readonly pointerX: number;
      readonly pointerY: number;
      readonly pressedRegionId: string | null;
      readonly nowSec: number;
    },
  ): void {
    if (this.activeKind === ModalKind.None) {
      tooltip.setCursorStack(null, 0);
      tooltip.setCursorAnchor(null);
      tooltip.setPanelAnchor(null);
      tooltip.clearIfOwner("modal");
      if (this.editChrome !== null) {
        this.drawEditBar(
          ctx,
          hits,
          options.logicalW,
          options.logicalH,
          options.pointerX,
          options.pointerY,
          options.pressedRegionId,
        );
      }
      return;
    }

    const { logicalW, logicalH, pointerX, pointerY, pressedRegionId, nowSec } = options;
    const pointerMoved = pointerX !== this.lastPointerX || pointerY !== this.lastPointerY;
    this.lastPointerX = pointerX;
    this.lastPointerY = pointerY;
    this.focus.clear();
    this.sanitizeHeldSlot(world);

    ctx.fillStyle = "rgba(36, 23, 18, 0.44)";
    ctx.fillRect(0, 0, logicalW, logicalH);
    hits.add({
      id: "modal-backdrop",
      rect: { x: 0, y: 0, width: logicalW, height: logicalH },
      cursor: "default",
      onLeftClick: () => {
        this.close();
      },
    });

    if (this.activeKind === ModalKind.Bag) {
      this.drawBagWindow(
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
        pointerMoved,
        pressedRegionId,
        nowSec,
      );
    } else if (this.activeKind === ModalKind.Lore && this.activeLore !== null) {
      tooltip.setCursorStack(null, 0);
      tooltip.setCursorAnchor(null);
      tooltip.setPanelAnchor(null);
      tooltip.clearIfOwner("modal");
      drawLoreModal(ctx, assets, hits, world, this.activeLore, {
        logicalW,
        logicalH,
        pointerX,
        pointerY,
        pointerMoved,
        pressedRegionId,
        focus: this.focus,
        onClose: () => {
          this.close();
        },
        onTakeFurniture: (plane, x, y) => {
          this.callbacks.onTakeLoreFurniture?.(plane, x, y);
        },
      });
    } else if (this.activeKind === ModalKind.PaintedDoor && this.activePaintedDoorFrom !== null) {
      tooltip.setCursorStack(null, 0);
      tooltip.setCursorAnchor(null);
      tooltip.setPanelAnchor(null);
      tooltip.clearIfOwner("modal");
      drawPaintedDoorModal(ctx, assets, skins, hits, world, this.activePaintedDoorFrom, {
        logicalW,
        logicalH,
        pointerX,
        pointerY,
        pointerMoved,
        pressedRegionId,
        focus: this.focus,
        onSelectDoor: (fromDoorId, targetDoorId) => {
          this.close();
          this.callbacks.onSelectPaintedDoor?.(fromDoorId, targetDoorId);
        },
      });
    } else if (this.activeKind === ModalKind.Shipping) {
      tooltip.setCursorStack(null, 0);
      tooltip.setCursorAnchor(null);
      this.drawShippingWindow(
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
        pointerMoved,
        pressedRegionId,
      );
    } else {
      tooltip.setCursorStack(null, 0);
      tooltip.setCursorAnchor(null);
      this.drawShopWindow(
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
        pointerMoved,
        pressedRegionId,
      );
    }
  }

  private open(kind: ModalKind, world: SimWorld): void {
    this.activeKind = kind;
    this.focus.reset();
    if (kind === ModalKind.Bag) {
      this.focus.setFocus(`bag-slot-${world.selectedSlot}`);
    } else if (kind === ModalKind.Shipping) {
      this.focus.setFocus("ship-bag-0");
    } else if (kind === ModalKind.Lore) {
      this.focus.setFocus("lore-close");
    }
    this.callbacks.onUiClick?.();
    if (kind === ModalKind.Shop || kind === ModalKind.Shipping) {
      this.heldSlot = null;
    } else {
      this.sanitizeHeldSlot(world);
    }
  }

  private sanitizeHeldSlot(world: SimWorld): void {
    if (
      this.heldSlot !== null &&
      (this.heldSlot < 0 ||
        this.heldSlot >= world.bag.capacity ||
        world.bag.slot(this.heldSlot) === null)
    ) {
      this.heldSlot = null;
    }
  }

  private drawBagWindow(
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
    pointerMoved: boolean,
    pressedRegionId: string | null,
    nowSec: number,
  ): void {
    const t = world.text;
    const p = t.prompts;
    const extraCount = Math.max(6, world.bag.capacity - world.hotbarSlots);
    const extraRows = Math.max(1, Math.ceil(extraCount / 6));
    const winW = 606;
    const winH = 338 + (extraRows - 1) * 70;
    const winX = Math.round((logicalW - winW) * 0.5);
    const winY = Math.round((logicalH - winH) * 0.5);
    const winRect: Rect = { x: winX, y: winY, width: winW, height: winH };

    tooltip.setPanelAnchor(winRect);
    skins.drawWindowPanel(ctx, winRect);
    hits.add({ id: "bag-window", rect: winRect, cursor: "default" });

    const pad = 22;
    let curY = winY + pad;

    ctx.drawImage(assets.getImage(iconToImageKey(IconKind.Bag)), winX + pad, curY + 2, 24, 24);
    ctx.font = uiFont(21, 700);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(p.bagTitle, winX + pad + 32, curY + 14);
    const titleW = ctx.measureText(p.bagTitle).width;

    const capText = formatText(p.bagCapacityPill, world.bag.capacity);
    ctx.font = uiFont(13, 600);
    const capW = Math.ceil(ctx.measureText(capText).width + 18);
    const capX = winX + pad + 32 + titleW + 10;
    drawPill(
      ctx,
      { x: capX, y: curY + 3, width: capW, height: 22 },
      UI_COLORS.paperRecessed,
      UI_COLORS.woodBorder,
      1,
      999,
    );
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "center";
    ctx.fillText(capText, capX + capW * 0.5, curY + 14);

    const closeLabel = `${t.close} [${p.keyClose}]`;
    ctx.font = uiFont(14, 600);
    const closeBtnW = Math.ceil(ctx.measureText(closeLabel).width + 24);
    const closeRect: Rect = {
      x: winX + winW - pad - closeBtnW,
      y: curY,
      width: closeBtnW,
      height: 30,
    };
    const sortBtnW = Math.ceil(ctx.measureText(p.bagSort).width + 24);
    const sortRect: Rect = {
      x: closeRect.x - 8 - sortBtnW,
      y: curY,
      width: sortBtnW,
      height: 30,
    };

    const sortHover = pointInRect(pointerX, pointerY, sortRect);
    const closeHover = pointInRect(pointerX, pointerY, closeRect);
    if (pointerMoved && sortHover) this.focus.setFocus("bag-sort");
    if (pointerMoved && closeHover) this.focus.setFocus("bag-close");

    const doSort = (): void => {
      this.heldSlot = null;
      this.callbacks.onSortBag();
    };
    const doClose = (): void => {
      this.close();
    };
    this.focus.register({ id: "bag-sort", rect: sortRect, onConfirm: doSort });
    this.focus.register({ id: "bag-close", rect: closeRect, onConfirm: doClose });

    hits.add({
      id: "bag-sort",
      rect: sortRect,
      cursor: "pointer",
      onLeftClick: doSort,
    });
    hits.add({
      id: "bag-close",
      rect: closeRect,
      cursor: "pointer",
      onLeftClick: doClose,
    });

    curY += 38;
    ctx.fillStyle = "#DECBB0";
    ctx.fillRect(winX + pad, curY, winW - pad * 2, 2);
    curY += 12;

    const gridX = winX + pad;
    const gridW = 6 * 64 + 5 * 6;
    const splitTop = curY;

    ctx.font = uiFont(13, 600);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(p.bagHotbarRow, gridX, curY);
    curY += 22;

    const hotbarY = curY;
    const slotRects = new Map<string, Rect>();

    for (let i = 0; i < 6; i += 1) {
      const rect: Rect = {
        x: gridX + i * 70,
        y: hotbarY,
        width: 64,
        height: 64,
      };
      const id = `bag-slot-${i}`;
      slotRects.set(id, rect);
      const hovered = pointInRect(pointerX, pointerY, rect);
      if (pointerMoved && hovered) {
        this.focus.setFocus(id);
      }
      this.focus.register({
        id,
        rect,
        grid: { group: "bag", row: 0, col: i },
        onConfirm: () => {
          this.handleBagSlotLeftClick(world, i, false);
        },
        onQuickTransfer: () => {
          this.handleBagSlotLeftClick(world, i, true);
        },
      });
      hits.add({
        id,
        rect,
        cursor: "pointer",
        onLeftClick: (shift) => {
          this.focus.setFocus(id);
          this.handleBagSlotLeftClick(world, i, shift);
        },
        onRightClick: () => {
          this.focus.setFocus(id);
          this.handleBagSlotRightClick(world, i);
        },
      });
    }

    curY += 70;
    const expanded = world.bag.capacity > world.hotbarSlots;
    ctx.font = uiFont(13, 600);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(expanded ? p.bagExtraRow : `${p.bagExtraRow} · ${p.bagLockedHint}`, gridX, curY);
    curY += 22;

    const extraY = curY;
    const totalExtraSlots = extraRows * 6;
    for (let i = 0; i < totalExtraSlots; i += 1) {
      const slotIdx = world.hotbarSlots + i;
      const col = i % 6;
      const row = Math.trunc(i / 6);
      const rect: Rect = {
        x: gridX + col * 70,
        y: extraY + row * 70,
        width: 64,
        height: 64,
      };
      const locked = slotIdx >= world.bag.capacity;
      const id = `bag-slot-${slotIdx}`;
      slotRects.set(id, rect);
      const hovered = pointInRect(pointerX, pointerY, rect);
      if (!locked) {
        if (pointerMoved && hovered) {
          this.focus.setFocus(id);
        }
        this.focus.register({
          id,
          rect,
          grid: { group: "bag", row: row + 1, col },
          onConfirm: () => {
            this.handleBagSlotLeftClick(world, slotIdx, false);
          },
          onQuickTransfer: () => {
            this.handleBagSlotLeftClick(world, slotIdx, true);
          },
        });
        hits.add({
          id,
          rect,
          cursor: "pointer",
          onLeftClick: (shift) => {
            this.focus.setFocus(id);
            this.handleBagSlotLeftClick(world, slotIdx, shift);
          },
          onRightClick: () => {
            this.focus.setFocus(id);
            this.handleBagSlotRightClick(world, slotIdx);
          },
        });
      }
    }

    const splitBottom = extraY + extraRows * 70 - 6;
    const dividerX = gridX + gridW + 16;
    const equipColX = dividerX + 18;
    const equipColW = winX + winW - pad - equipColX;
    const equipCenterX = equipColX + equipColW * 0.5;
    const equipBlockY = splitTop + (splitBottom - splitTop - 122) * 0.5;
    const packRect: Rect = {
      x: Math.round(equipCenterX - 36),
      y: Math.round(equipBlockY + 24),
      width: 72,
      height: 72,
    };
    const packHovered = pointInRect(pointerX, pointerY, packRect);
    if (pointerMoved && packHovered) {
      this.focus.setFocus("bag-equip-pack");
    }
    const doPackClick = (): void => {
      this.focus.setFocus("bag-equip-pack");
      this.handlePackSlotClick(world);
    };
    this.focus.register({ id: "bag-equip-pack", rect: packRect, onConfirm: doPackClick });
    hits.add({
      id: "bag-equip-pack",
      rect: packRect,
      cursor: "pointer",
      onLeftClick: doPackClick,
      onRightClick: doPackClick,
    });

    const focusedId = this.focus.ensureValid(`bag-slot-${world.selectedSlot}`);

    skins.drawButton(ctx, sortRect, p.bagSort, {
      primary: false,
      hovered: sortHover || focusedId === "bag-sort",
      pressed: pressedRegionId === "bag-sort",
      fontSize: 14,
    });
    if (focusedId === "bag-sort") drawWarmFocusRing(ctx, sortRect, 10, 3);

    skins.drawButton(ctx, closeRect, closeLabel, {
      primary: false,
      hovered: closeHover || focusedId === "bag-close",
      pressed: pressedRegionId === "bag-close",
      fontSize: 14,
    });
    if (focusedId === "bag-close") drawWarmFocusRing(ctx, closeRect, 10, 3);

    for (let i = 0; i < 6; i += 1) {
      const id = `bag-slot-${i}`;
      const rect = slotRects.get(id);
      if (rect === undefined) continue;
      const stack = world.bag.slot(i);
      const def = stack !== null ? world.catalog.find(stack.id) : null;
      drawItemSlot(ctx, assets, skins, {
        rect,
        def,
        count: stack?.count ?? 0,
        quality: stack?.quality,
        keyHint: String(i + 1),
        selected: i === world.selectedSlot,
        ghosted: this.heldSlot === i,
        hovered: pointInRect(pointerX, pointerY, rect) || focusedId === id,
        pressed: pressedRegionId === id,
      });
      if (this.heldSlot === i) drawDashedHeldOutline(ctx, rect, 10);
      if (focusedId === id) drawWarmFocusRing(ctx, rect, 12, 3.5);
    }

    for (let i = 0; i < totalExtraSlots; i += 1) {
      const slotIdx = world.hotbarSlots + i;
      const id = `bag-slot-${slotIdx}`;
      const rect = slotRects.get(id);
      if (rect === undefined) continue;
      const locked = slotIdx >= world.bag.capacity;
      const stack = locked ? null : world.bag.slot(slotIdx);
      const def = stack !== null ? world.catalog.find(stack.id) : null;
      drawItemSlot(ctx, assets, skins, {
        rect,
        def,
        count: stack?.count ?? 0,
        quality: stack?.quality,
        locked,
        ghosted: this.heldSlot === slotIdx,
        hovered: pointInRect(pointerX, pointerY, rect) || focusedId === id,
        pressed: pressedRegionId === id,
      });
      if (this.heldSlot === slotIdx) drawDashedHeldOutline(ctx, rect, 10);
      if (focusedId === id) drawWarmFocusRing(ctx, rect, 12, 3.5);
    }

    ctx.fillStyle = "#DECBB0";
    ctx.fillRect(dividerX, splitTop, 2, splitBottom - splitTop);

    ctx.font = uiFont(13, 600);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(p.bagEquipHeader, equipCenterX, equipBlockY);

    const packDef = world.equippedPackDef;
    drawItemSlot(ctx, assets, skins, {
      rect: packRect,
      def: packDef,
      count: packDef !== null ? 1 : 0,
      emptySilhouette: IconKind.Bag,
      selected: packDef !== null,
      hovered: packHovered || focusedId === "bag-equip-pack",
      pressed: pressedRegionId === "bag-equip-pack",
      denyTint: nowSec < this.packDenyUntil,
    });
    if (focusedId === "bag-equip-pack") drawWarmFocusRing(ctx, packRect, 12, 3.5);

    const packStatus =
      packDef !== null
        ? `${packDef.name} · ${formatText(p.bagCapacityPill, world.bag.capacity)}`
        : p.bagPackSlotEmpty;
    ctx.font = uiFont(13, 600);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(packStatus, equipCenterX, packRect.y + packRect.height + 8);

    const footerDividerY = splitBottom + 12;
    ctx.fillStyle = "#DECBB0";
    ctx.fillRect(winX + pad, footerDividerY, winW - pad * 2, 2);

    ctx.font = uiFont(12, 600);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(p.bagControlsHint, winX + winW * 0.5, footerDividerY + 10);

    // Focus-driven tooltip (Spec 4.2): held item takes priority, otherwise focused node
    if (this.heldSlot !== null) {
      const heldStack = world.bag.slot(this.heldSlot);
      const heldDef = heldStack !== null ? world.catalog.find(heldStack.id) : null;
      tooltip.setCursorStack(heldDef, heldStack?.count ?? 0);
      const focusNode = this.focus.focusedNode;
      if (focusNode !== null) {
        tooltip.setCursorAnchor({
          x: focusNode.rect.x + focusNode.rect.width * 0.5,
          y: focusNode.rect.y + focusNode.rect.height * 0.5,
        });
      } else {
        tooltip.setCursorAnchor(null);
      }
      if (heldDef !== null && heldStack !== null) {
        tooltip.showItem(
          "modal",
          world,
          heldDef,
          heldStack.count,
          "",
          heldStack.quality ?? "normal",
        );
      } else {
        tooltip.clearIfOwner("modal");
      }
    } else {
      tooltip.setCursorStack(null, 0);
      tooltip.setCursorAnchor(null);
      if (focusedId === "bag-equip-pack") {
        if (packDef !== null) {
          tooltip.showItem("modal", world, packDef, 1, p.hintUnequip);
        } else {
          tooltip.showText("modal", p.bagPackSlotEmpty, p.bagLockedHint);
        }
      } else if (focusedId?.startsWith("bag-slot-") === true) {
        const idx = Number.parseInt(focusedId.slice("bag-slot-".length), 10);
        const stack =
          Number.isInteger(idx) && idx < world.bag.capacity ? world.bag.slot(idx) : null;
        const def = stack !== null ? world.catalog.find(stack.id) : null;
        if (def !== null && stack !== null) {
          tooltip.showItem("modal", world, def, stack.count, "", stack.quality ?? "normal");
        } else {
          tooltip.clearIfOwner("modal");
        }
      } else {
        tooltip.clearIfOwner("modal");
      }
    }
  }

  private drawShippingWindow(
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
    pointerMoved: boolean,
    pressedRegionId: string | null,
  ): void {
    const t = world.text;
    const p = t.prompts;
    const shipping = world.shippingSlots();
    const capacity = world.shippingCapacity();
    const displayShippingSlots = Math.max(capacity, shipping.length);
    const shippingRows = Math.max(2, Math.ceil(displayShippingSlots / 6));
    const bagRows = Math.max(2, Math.ceil(Math.max(12, world.bag.capacity) / 6));

    const pad = 22;
    const gridW = 6 * 64 + 5 * 6;
    const winW = gridW + pad * 2;
    const winH = 128 + shippingRows * 70 + 36 + bagRows * 70 + 60;
    const winX = Math.round((logicalW - winW) * 0.5);
    const winY = Math.round((logicalH - winH) * 0.5);
    const winRect: Rect = { x: winX, y: winY, width: winW, height: winH };

    tooltip.setPanelAnchor(winRect);
    skins.drawWindowPanel(ctx, winRect);
    hits.add({ id: "shipping-window", rect: winRect, cursor: "default" });

    let curY = winY + pad;

    ctx.drawImage(assets.getImage(iconToImageKey(IconKind.Coin)), winX + pad, curY + 2, 24, 24);
    ctx.font = uiFont(21, 700);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("出货箱", winX + pad + 30, curY + 14);

    const closeLabel = `${t.close} [${p.keyClose}]`;
    ctx.font = uiFont(14, 600);
    const closeW = Math.ceil(ctx.measureText(closeLabel).width + 24);
    const closeRect: Rect = {
      x: winX + winW - pad - closeW,
      y: curY,
      width: closeW,
      height: 30,
    };
    const closeHover = pointInRect(pointerX, pointerY, closeRect);
    if (pointerMoved && closeHover) this.focus.setFocus("shipping-close");
    const doClose = (): void => {
      this.callbacks.onUiClick?.();
      this.close();
    };
    this.focus.register({ id: "shipping-close", rect: closeRect, onConfirm: doClose });
    hits.add({
      id: "shipping-close",
      rect: closeRect,
      cursor: "pointer",
      onLeftClick: doClose,
    });

    const estGold = world.shippingEstimatedGold();
    const estText = `预计结账：${estGold} 金`;
    ctx.font = uiFont(15, 700);
    const estPillW = Math.ceil(ctx.measureText(estText).width + 24);
    const estRect: Rect = {
      x: closeRect.x - 10 - estPillW,
      y: curY + 1,
      width: estPillW,
      height: 28,
    };
    drawPill(ctx, estRect, "#FFF1CF", "#E0B861", 1, 999);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "center";
    ctx.fillText(estText, estRect.x + estPillW * 0.5, estRect.y + 14);

    curY += 34;
    const daysLeft = daysUntilNextMerchant(world.day);
    const countdown = daysLeft === 1 ? "明晨结账" : `距结账还剩 ${daysLeft} 天`;
    ctx.font = uiFont(12, 600);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`商人日（周一/三/五）清晨结账 · ${countdown}`, winX + pad, curY);

    curY += 22;
    ctx.fillStyle = "#DECBB0";
    ctx.fillRect(winX + pad, curY, winW - pad * 2, 2);
    curY += 10;

    const gridX = winX + pad;
    ctx.font = uiFont(13, 600);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`出货箱（${shipping.length}/${capacity}）`, gridX, curY);
    curY += 22;

    const binTopY = curY;
    const binRects: Rect[] = [];
    const shippingSlotCount = shippingRows * 6;
    for (let i = 0; i < shippingSlotCount; i += 1) {
      const col = i % 6;
      const row = Math.trunc(i / 6);
      const rect: Rect = {
        x: gridX + col * 70,
        y: binTopY + row * 70,
        width: 64,
        height: 64,
      };
      binRects.push(rect);
      const entry = shipping[i] ?? null;
      const id = `ship-bin-${i}`;
      const hovered = pointInRect(pointerX, pointerY, rect);
      if (pointerMoved && hovered) {
        this.focus.setFocus(id);
      }
      const withdrawAll = (): void => {
        if (entry !== null) {
          this.callbacks.onShippingWithdraw(i, entry.count);
        }
      };
      this.focus.register({
        id,
        rect,
        grid: { group: "ship-bin", row, col },
        onConfirm: withdrawAll,
        onQuickTransfer: withdrawAll,
      });
      if (entry !== null) {
        hits.add({
          id,
          rect,
          cursor: "pointer",
          onLeftClick: withdrawAll,
          onRightClick: () => {
            this.callbacks.onShippingWithdraw(i, 1);
          },
        });
      }
    }

    curY += shippingRows * 70 + 8;
    ctx.fillStyle = "#DECBB0";
    ctx.fillRect(winX + pad, curY, winW - pad * 2, 2);
    curY += 10;

    ctx.font = uiFont(13, 600);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(p.bagTitle, gridX, curY);
    curY += 22;

    const bagTopY = curY;
    const bagRects: Rect[] = [];
    const totalBagSlots = bagRows * 6;
    for (let i = 0; i < totalBagSlots; i += 1) {
      const col = i % 6;
      const row = Math.trunc(i / 6);
      const rect: Rect = {
        x: gridX + col * 70,
        y: bagTopY + row * 70,
        width: 64,
        height: 64,
      };
      bagRects.push(rect);
      const locked = i >= world.bag.capacity;
      const stack = locked ? null : world.bag.slot(i);
      const sellable = stack !== null && world.sellPrice(stack.id) > 0;
      const id = `ship-bag-${i}`;
      const hovered = pointInRect(pointerX, pointerY, rect);
      if (!locked) {
        if (pointerMoved && hovered) {
          this.focus.setFocus(id);
        }
        const depositAllStack = (): void => {
          if (stack !== null) {
            this.callbacks.onShippingDeposit(i, stack.count);
          }
        };
        this.focus.register({
          id,
          rect,
          grid: { group: "ship-bag", row, col },
          onConfirm: depositAllStack,
          onQuickTransfer: depositAllStack,
        });
      }
      if (!locked && stack !== null) {
        hits.add({
          id,
          rect,
          cursor: sellable ? "pointer" : "default",
          onLeftClick: () => {
            this.focus.setFocus(id);
            this.callbacks.onShippingDeposit(i, stack.count);
          },
          onRightClick: () => {
            this.focus.setFocus(id);
            this.callbacks.onShippingDeposit(i, 1);
          },
        });
      }
    }

    const footerDividerY = curY + bagRows * 70 + 2;
    ctx.fillStyle = "#DECBB0";
    ctx.fillRect(winX + pad, footerDividerY, winW - pad * 2, 2);

    const footerY = footerDividerY + 12;
    ctx.font = uiFont(12, 600);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("左键 整组 · 右键 1 个", gridX, footerY + 17);

    const depositAllEnabled = this.canDepositAnyPureSellable(world);
    const depositAllLabel = "一键放入可售物";
    ctx.font = uiFont(14, 600);
    const depositAllW = Math.ceil(ctx.measureText(depositAllLabel).width + 28);
    const depositAllRect: Rect = {
      x: winX + winW - pad - depositAllW,
      y: footerY,
      width: depositAllW,
      height: 34,
    };
    const depHover = depositAllEnabled && pointInRect(pointerX, pointerY, depositAllRect);
    if (depositAllEnabled) {
      if (pointerMoved && depHover) {
        this.focus.setFocus("shipping-deposit-all");
      }
      const doDepositAll = (): void => {
        this.callbacks.onShippingDepositAll();
      };
      this.focus.register({
        id: "shipping-deposit-all",
        rect: depositAllRect,
        onConfirm: doDepositAll,
      });
      hits.add({
        id: "shipping-deposit-all",
        rect: depositAllRect,
        cursor: "pointer",
        onLeftClick: doDepositAll,
      });
    }

    const focusedId = this.focus.ensureValid("ship-bag-0");

    skins.drawButton(ctx, closeRect, closeLabel, {
      primary: false,
      hovered: closeHover || focusedId === "shipping-close",
      pressed: pressedRegionId === "shipping-close",
      fontSize: 14,
    });
    if (focusedId === "shipping-close") drawWarmFocusRing(ctx, closeRect, 10, 3);

    for (let i = 0; i < shippingSlotCount; i += 1) {
      const rect = binRects[i];
      if (rect === undefined) continue;
      const entry = shipping[i] ?? null;
      const def = entry !== null ? world.catalog.find(entry.id) : null;
      const id = `ship-bin-${i}`;
      drawItemSlot(ctx, assets, skins, {
        rect,
        def,
        count: entry?.count ?? 0,
        quality: entry?.quality,
        hovered: (entry !== null && pointInRect(pointerX, pointerY, rect)) || focusedId === id,
        pressed: pressedRegionId === id,
      });
      if (focusedId === id) drawWarmFocusRing(ctx, rect, 12, 3.5);
    }

    for (let i = 0; i < totalBagSlots; i += 1) {
      const rect = bagRects[i];
      if (rect === undefined) continue;
      const locked = i >= world.bag.capacity;
      const stack = locked ? null : world.bag.slot(i);
      const def = stack !== null ? world.catalog.find(stack.id) : null;
      const sellable = stack !== null && world.sellPrice(stack.id) > 0;
      const id = `ship-bag-${i}`;
      drawItemSlot(ctx, assets, skins, {
        rect,
        def,
        count: stack?.count ?? 0,
        quality: stack?.quality,
        keyHint: i < world.hotbarSlots ? String(i + 1) : "",
        locked,
        ghosted: stack !== null && !sellable,
        hovered: (!locked && sellable && pointInRect(pointerX, pointerY, rect)) || focusedId === id,
        pressed: sellable && pressedRegionId === id,
      });
      if (focusedId === id) drawWarmFocusRing(ctx, rect, 12, 3.5);
    }

    skins.drawButton(ctx, depositAllRect, depositAllLabel, {
      primary: true,
      hovered: depHover || focusedId === "shipping-deposit-all",
      pressed: depositAllEnabled && pressedRegionId === "shipping-deposit-all",
      disabled: !depositAllEnabled,
      fontSize: 14,
    });
    if (focusedId === "shipping-deposit-all") drawWarmFocusRing(ctx, depositAllRect, 10, 3);

    // Focus-driven tooltip
    if (focusedId?.startsWith("ship-bin-") === true) {
      const idx = Number.parseInt(focusedId.slice("ship-bin-".length), 10);
      const entry = shipping[idx] ?? null;
      const def = entry !== null ? world.catalog.find(entry.id) : null;
      if (def !== null && entry !== null) {
        tooltip.showItem("modal", world, def, entry.count, "", entry.quality, true);
      } else {
        tooltip.clearIfOwner("modal");
      }
    } else if (focusedId?.startsWith("ship-bag-") === true) {
      const idx = Number.parseInt(focusedId.slice("ship-bag-".length), 10);
      const stack = idx < world.bag.capacity ? world.bag.slot(idx) : null;
      const def = stack !== null ? world.catalog.find(stack.id) : null;
      if (def !== null && stack !== null) {
        const sellable = world.sellPrice(stack.id) > 0;
        if (sellable) {
          tooltip.showItem("modal", world, def, stack.count, "", stack.quality ?? "normal", true);
        } else {
          tooltip.showText("modal", def.name, "不可出货");
        }
      } else {
        tooltip.clearIfOwner("modal");
      }
    } else {
      tooltip.clearIfOwner("modal");
    }
  }

  private canDepositAnyPureSellable(world: SimWorld): boolean {
    const shipping = world.shippingSlots();
    const hasSpace = shipping.length < world.shippingCapacity();
    for (let i = 0; i < world.bag.capacity; i += 1) {
      const stack = world.bag.slot(i);
      if (stack === null || world.sellPrice(stack.id) <= 0) {
        continue;
      }
      const def = world.catalog.find(stack.id);
      if (def === null || findBehavior(def, "food") !== null) {
        continue;
      }
      if (hasSpace) {
        return true;
      }
      const quality = stack.quality ?? "normal";
      if (
        shipping.some(
          (entry) =>
            entry.id === stack.id && entry.quality === quality && entry.count < def.maxStack,
        )
      ) {
        return true;
      }
    }
    return false;
  }

  private drawShopWindow(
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
    pointerMoved: boolean,
    pressedRegionId: string | null,
  ): void {
    const t = world.text;
    const p = t.prompts;
    const winW = 540;
    const winH = 444;
    const winX = Math.round((logicalW - winW) * 0.5);
    const winY = Math.round((logicalH - winH) * 0.5);
    const winRect: Rect = { x: winX, y: winY, width: winW, height: winH };

    tooltip.setPanelAnchor(winRect);
    this.shopItemContentBounds.clear();
    const shopTooltipMap = new Map<string, ItemDef>();
    const firstShopFocus: { id: string | null } = { id: null };
    const noteFocusId = (id: string, contentTop: number, contentHeight: number): void => {
      firstShopFocus.id ??= id;
      this.shopItemContentBounds.set(id, {
        top: contentTop,
        bottom: contentTop + contentHeight,
      });
    };

    skins.drawWindowPanel(ctx, winRect);
    hits.add({ id: "shop-window", rect: winRect, cursor: "default" });

    const pad = 22;
    let curY = winY + pad;

    ctx.drawImage(assets.getImage(iconToImageKey(IconKind.Merchant)), winX + pad, curY + 2, 26, 26);
    ctx.font = uiFont(21, 700);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(p.shopTitle, winX + pad + 34, curY + 15);

    const closeLabel = `${t.close} [${p.keyClose}]`;
    ctx.font = uiFont(14, 600);
    const closeW = Math.ceil(ctx.measureText(closeLabel).width + 24);
    const closeRect: Rect = {
      x: winX + winW - pad - closeW,
      y: curY,
      width: closeW,
      height: 30,
    };
    const closeHover = pointInRect(pointerX, pointerY, closeRect);
    if (pointerMoved && closeHover) {
      this.focus.setFocus("shop-close");
    }
    const doClose = (): void => {
      this.close();
    };
    this.focus.register({ id: "shop-close", rect: closeRect, onConfirm: doClose });
    hits.add({
      id: "shop-close",
      rect: closeRect,
      cursor: "pointer",
      onLeftClick: doClose,
    });

    const goldText = formatText(t.gold, world.gold);
    ctx.font = uiFont(16, 700);
    const goldPillW = Math.ceil(20 + 18 + 5 + ctx.measureText(goldText).width);
    const goldRect: Rect = {
      x: closeRect.x - 10 - goldPillW,
      y: curY + 1,
      width: goldPillW,
      height: 28,
    };
    drawPill(ctx, goldRect, "#FFF1CF", "#E0B861", 1, 999);
    ctx.drawImage(
      assets.getImage(iconToImageKey(IconKind.Coin)),
      goldRect.x + 10,
      goldRect.y + 5,
      18,
      18,
    );
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "left";
    ctx.fillText(goldText, goldRect.x + 33, goldRect.y + 14);

    curY += 40;
    ctx.fillStyle = "#DECBB0";
    ctx.fillRect(winX + pad, curY, winW - pad * 2, 2);
    curY += 12;

    const scrollRect: Rect = {
      x: winX + pad,
      y: curY,
      width: winW - pad * 2,
      height: winY + winH - pad - curY,
    };
    this.shopScrollRect = scrollRect;

    const buildOffers = world.buildingOffers();
    const pending = world.buildings.filter((site) => site.stage !== "built");
    const showUpgrade = world.home.kind === "tent" && world.home.job === "none";
    const offers = world.shopListings();
    const caveTrades = world.caveTradeOffers();
    const sellItems: ItemDef[] = [];
    for (const def of world.catalog.items) {
      if (findBehavior(def, "sellable") !== null) {
        sellItems.push(def);
      }
    }

    const rowHeightBuy = 66;
    const rowHeightSell = 62;
    const rowHeightTrade = 66;
    const buildRows = buildOffers.length + pending.length + (showUpgrade ? 1 : 0) + 1;
    const tradeSectionH =
      caveTrades.length > 0 ? 26 + caveTrades.length * (rowHeightTrade + 8) + 6 : 0;
    const totalContentH =
      tradeSectionH +
      (buildRows > 0 ? 26 + buildRows * (54 + 8) : 0) +
      26 +
      offers.length * (rowHeightBuy + 8) +
      34 +
      sellItems.length * (rowHeightSell + 8);
    this.shopScrollMax = Math.max(0, totalContentH - scrollRect.height);
    this.shopScrollY = Math.min(this.shopScrollMax, Math.max(0, this.shopScrollY));

    ctx.save();
    ctx.beginPath();
    ctx.rect(scrollRect.x, scrollRect.y, scrollRect.width, scrollRect.height);
    ctx.clip();

    const focusedBeforeDraw = this.focus.focusedId;
    let rowY = scrollRect.y - this.shopScrollY;
    if (caveTrades.length > 0) {
      ctx.font = uiFont(15, 600);
      ctx.fillStyle = UI_COLORS.inkMuted;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(p.shopTradeHeader, scrollRect.x, rowY);
      rowY += 26;
      for (const trade of caveTrades) {
        const cardRect: Rect = {
          x: scrollRect.x,
          y: rowY,
          width: scrollRect.width - (this.shopScrollMax > 0 ? 10 : 0),
          height: rowHeightTrade,
        };
        const def = world.catalog.find(trade.resultItemId);
        if (def !== null) {
          shopTooltipMap.set(`shop-trade-${trade.id}`, def);
        }
        noteFocusId(
          `shop-trade-${trade.id}`,
          rowY - scrollRect.y + this.shopScrollY,
          rowHeightTrade,
        );
        this.drawCaveTradeRow(
          ctx,
          assets,
          skins,
          hits,
          world,
          trade,
          cardRect,
          scrollRect,
          pointerX,
          pointerY,
          pointerMoved,
          pressedRegionId,
          focusedBeforeDraw,
        );
        rowY += rowHeightTrade + 8;
      }
      rowY += 6;
    }
    if (buildRows > 0) {
      ctx.font = uiFont(15, 600);
      ctx.fillStyle = UI_COLORS.inkMuted;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("建造", scrollRect.x, rowY);
      rowY += 26;
      if (showUpgrade) {
        const cardRect: Rect = {
          x: scrollRect.x,
          y: rowY,
          width: scrollRect.width - (this.shopScrollMax > 0 ? 10 : 0),
          height: 54,
        };
        noteFocusId("upgrade-house-primary", rowY - scrollRect.y + this.shopScrollY, 54);
        this.drawBuildRow(
          ctx,
          skins,
          hits,
          cardRect,
          scrollRect,
          pointerX,
          pointerY,
          pointerMoved,
          pressedRegionId,
          focusedBeforeDraw,
          "upgrade-house",
          "升级木屋",
          "1000 金 · 第二天早上",
          assets.getImage("iconBuild"),
          () => {
            this.callbacks.onUpgradeHouse();
          },
        );
        rowY += 62;
      }
      {
        const cardRect: Rect = {
          x: scrollRect.x,
          y: rowY,
          width: scrollRect.width - (this.shopScrollMax > 0 ? 10 : 0),
          height: 54,
        };
        noteFocusId("edit-buildings-primary", rowY - scrollRect.y + this.shopScrollY, 54);
        this.drawBuildRow(
          ctx,
          skins,
          hits,
          cardRect,
          scrollRect,
          pointerX,
          pointerY,
          pointerMoved,
          pressedRegionId,
          focusedBeforeDraw,
          "edit-buildings",
          "整理建筑",
          "点一座建成的建筑",
          assets.getImage("iconBuild"),
          () => {
            this.callbacks.onEditBuildings();
          },
        );
        rowY += 62;
      }
      for (const offer of buildOffers) {
        const cardRect: Rect = {
          x: scrollRect.x,
          y: rowY,
          width: scrollRect.width - (this.shopScrollMax > 0 ? 10 : 0),
          height: 54,
        };
        const icon = assets.getImage(
          offer.id === "coop" ? "iconCoop" : offer.id === "barn" ? "iconBarn" : "iconGreenhouse",
        );
        noteFocusId(`build-${offer.id}-primary`, rowY - scrollRect.y + this.shopScrollY, 54);
        this.drawBuildRow(
          ctx,
          skins,
          hits,
          cardRect,
          scrollRect,
          pointerX,
          pointerY,
          pointerMoved,
          pressedRegionId,
          focusedBeforeDraw,
          `build-${offer.id}`,
          offer.name,
          `${String(offer.price)} 金 · ${String(offer.buildDays)} 天`,
          icon,
          () => {
            this.callbacks.onBuild(offer.id);
          },
        );
        rowY += 62;
      }
      for (const site of pending) {
        const cardRect: Rect = {
          x: scrollRect.x,
          y: rowY,
          width: scrollRect.width - (this.shopScrollMax > 0 ? 10 : 0),
          height: 54,
        };
        const label =
          site.stage === "ordered" ? "木牌与绳子" : `工地还剩 ${String(site.daysRemaining)} 天`;
        const name = site.kind === "coop" ? "鸡舍" : site.kind === "barn" ? "牛棚" : "温室";
        noteFocusId(`site-${site.id}-primary`, rowY - scrollRect.y + this.shopScrollY, 54);
        noteFocusId(`site-${site.id}-secondary`, rowY - scrollRect.y + this.shopScrollY, 54);
        this.drawBuildRow(
          ctx,
          skins,
          hits,
          cardRect,
          scrollRect,
          pointerX,
          pointerY,
          pointerMoved,
          pressedRegionId,
          focusedBeforeDraw,
          `site-${site.id}`,
          `${name} · ${label}`,
          "商人在时可以取消或改位置",
          assets.getImage("iconBuild"),
          () => {
            this.callbacks.onCancelBuild(site.id);
          },
          () => {
            this.callbacks.onMoveBuild(site.id);
          },
        );
        rowY += 62;
      }
    }
    ctx.font = uiFont(15, 600);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(p.shopBuyHeader, scrollRect.x, rowY);
    rowY += 26;

    for (const offer of offers) {
      const def = world.catalog.require(offer.itemId);
      const cardRect: Rect = {
        x: scrollRect.x,
        y: rowY,
        width: scrollRect.width - (this.shopScrollMax > 0 ? 10 : 0),
        height: rowHeightBuy,
      };
      shopTooltipMap.set(`shop-buy-${def.id}`, def);
      noteFocusId(`shop-buy-${def.id}`, rowY - scrollRect.y + this.shopScrollY, rowHeightBuy);
      this.drawShopBuyRow(
        ctx,
        assets,
        skins,
        hits,
        world,
        def,
        offer.price,
        cardRect,
        scrollRect,
        pointerX,
        pointerY,
        pointerMoved,
        pressedRegionId,
        focusedBeforeDraw,
      );
      rowY += rowHeightBuy + 8;
    }

    rowY += 4;
    ctx.font = uiFont(15, 600);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(p.shopSellHeader, scrollRect.x, rowY);
    rowY += 26;

    for (const def of sellItems) {
      const cardRect: Rect = {
        x: scrollRect.x,
        y: rowY,
        width: scrollRect.width - (this.shopScrollMax > 0 ? 10 : 0),
        height: rowHeightSell,
      };
      shopTooltipMap.set(`shop-sell-one-${def.id}`, def);
      shopTooltipMap.set(`shop-sell-all-${def.id}`, def);
      noteFocusId(`shop-sell-one-${def.id}`, rowY - scrollRect.y + this.shopScrollY, rowHeightSell);
      noteFocusId(`shop-sell-all-${def.id}`, rowY - scrollRect.y + this.shopScrollY, rowHeightSell);
      this.drawShopSellRow(
        ctx,
        assets,
        skins,
        hits,
        world,
        def,
        cardRect,
        scrollRect,
        pointerX,
        pointerY,
        pointerMoved,
        pressedRegionId,
        focusedBeforeDraw,
      );
      rowY += rowHeightSell + 8;
    }

    ctx.restore();

    const focusedId = this.focus.ensureValid(firstShopFocus.id ?? "shop-close");
    skins.drawButton(ctx, closeRect, closeLabel, {
      primary: false,
      hovered: closeHover || focusedId === "shop-close",
      pressed: pressedRegionId === "shop-close",
      fontSize: 14,
    });
    if (focusedId === "shop-close") {
      drawWarmFocusRing(ctx, closeRect, 10, 3);
    }

    const focusedDef = focusedId !== null ? (shopTooltipMap.get(focusedId) ?? null) : null;
    if (focusedDef !== null) {
      tooltip.showItem("modal", world, focusedDef, Math.max(1, world.count(focusedDef.id)));
    } else {
      tooltip.clearIfOwner("modal");
    }

    if (this.shopScrollMax > 0) {
      const trackX = scrollRect.x + scrollRect.width - 6;
      const ratio = scrollRect.height / totalContentH;
      const thumbH = Math.max(24, scrollRect.height * ratio);
      const thumbY =
        scrollRect.y + (this.shopScrollY / this.shopScrollMax) * (scrollRect.height - thumbH);
      drawPill(ctx, { x: trackX, y: thumbY, width: 5, height: thumbH }, "rgba(122, 101, 88, 0.45)");
    }
  }

  private drawCaveTradeRow(
    ctx: CanvasRenderingContext2D,
    assets: AssetCache,
    skins: UiSkinCache,
    hits: HitRegionRegistry,
    world: SimWorld,
    offer: CaveTradeOfferDef,
    cardRect: Rect,
    clipRect: Rect,
    pointerX: number,
    pointerY: number,
    pointerMoved: boolean,
    pressedRegionId: string | null,
    focusedId: string | null,
  ): void {
    const def = world.catalog.find(offer.resultItemId);
    if (def === null) {
      return;
    }
    const p = world.text.prompts;
    drawCard(ctx, cardRect);

    const iconImg = assets.getImage(iconToImageKey(resolveItemIcon(def.icon)));
    ctx.drawImage(iconImg, cardRect.x + 12, cardRect.y + 13, 40, 40);

    const ownedOnce = offer.oncePerSave && world.ownsCaveTradeResult(offer.resultItemId);
    const resultTool = findBehavior(def, "tool");
    const missingPrecursor =
      resultTool !== null && resultTool.replaces.length > 0 && world.count(resultTool.replaces) < 1;
    let hasMaterials = world.gold >= offer.goldCost && !missingPrecursor;
    const parts: string[] = [];
    for (const mat of offer.materials) {
      const matDef = world.catalog.find(mat.itemId);
      const have = world.count(mat.itemId);
      if (have < mat.count) {
        hasMaterials = false;
      }
      parts.push(`${matDef?.name ?? mat.itemId} ${String(have)}/${String(mat.count)}`);
    }
    if (offer.goldCost > 0) {
      parts.push(`${String(offer.goldCost)} 金`);
    }

    ctx.font = uiFont(15, 700);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(def.name, cardRect.x + 62, cardRect.y + 13);

    ctx.font = uiFont(12, 600);
    ctx.fillStyle = ownedOnce || hasMaterials ? UI_COLORS.inkMuted : UI_COLORS.berry;
    ctx.fillText(parts.join(" · "), cardRect.x + 62, cardRect.y + 37);

    const btnW = 78;
    const btnRect: Rect = {
      x: cardRect.x + cardRect.width - btnW - 12,
      y: cardRect.y + Math.round((cardRect.height - 34) / 2),
      width: btnW,
      height: 34,
    };
    const disabled = ownedOnce || !hasMaterials;
    const regionId = `shop-trade-${offer.id}`;
    const visibleInScroll =
      cardRect.y + cardRect.height >= clipRect.y && cardRect.y <= clipRect.y + clipRect.height;
    const hovered =
      !disabled &&
      visibleInScroll &&
      pointInRect(pointerX, pointerY, clipRect) &&
      pointInRect(pointerX, pointerY, btnRect);
    if (pointerMoved && hovered) {
      this.focus.setFocus(regionId);
    }
    const doTrade = (): void => {
      if (!disabled) {
        this.callbacks.onUiClick?.();
        this.callbacks.onTradeOffer?.(offer.id);
      }
    };
    this.focus.register({ id: regionId, rect: btnRect, onConfirm: doTrade });

    skins.drawButton(ctx, btnRect, ownedOnce ? p.owned : p.tradeAction, {
      primary: !disabled,
      disabled,
      hovered: hovered || focusedId === regionId,
      pressed: !disabled && pressedRegionId === regionId,
      fontSize: 13,
    });
    if (focusedId === regionId) {
      drawWarmFocusRing(ctx, btnRect, 10, 3);
    }

    if (!disabled && visibleInScroll) {
      hits.add({
        id: regionId,
        rect: btnRect,
        cursor: "pointer",
        onLeftClick: doTrade,
      });
    }
  }

  private drawBuildRow(
    ctx: CanvasRenderingContext2D,
    skins: UiSkinCache,
    hits: HitRegionRegistry,
    cardRect: Rect,
    clipRect: Rect,
    pointerX: number,
    pointerY: number,
    pointerMoved: boolean,
    pressedRegionId: string | null,
    focusedId: string | null,
    id: string,
    title: string,
    detail: string,
    image: CanvasImageSource,
    onPrimary: () => void,
    onSecondary?: () => void,
  ): void {
    const buttonW = onSecondary === undefined ? 72 : 64;
    const primary: Rect = {
      x: cardRect.x + cardRect.width - buttonW - 10,
      y: cardRect.y + 12,
      width: buttonW,
      height: 30,
    };
    const primaryId = `${id}-primary`;
    this.focus.register({ id: primaryId, rect: primary, onConfirm: onPrimary });
    const secondary: Rect | null =
      onSecondary !== undefined
        ? { x: primary.x - buttonW - 8, y: primary.y, width: buttonW, height: 30 }
        : null;
    const secondaryId = `${id}-secondary`;
    if (secondary !== null && onSecondary !== undefined) {
      this.focus.register({ id: secondaryId, rect: secondary, onConfirm: onSecondary });
    }

    if (cardRect.y + cardRect.height < clipRect.y || cardRect.y > clipRect.y + clipRect.height) {
      return;
    }
    drawCard(ctx, cardRect, {
      bg: UI_COLORS.paperWarm,
      border: UI_COLORS.woodBorder,
      borderWidth: 2,
      radius: 12,
      shadow: false,
    });
    ctx.drawImage(image, cardRect.x + 10, cardRect.y + 6, 42, 42);
    ctx.font = uiFont(16, 700);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(title, cardRect.x + 62, cardRect.y + 20);
    ctx.font = uiFont(13, 500);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.fillText(detail, cardRect.x + 62, cardRect.y + 38);

    const primaryLabel = onSecondary === undefined ? "摆放" : "取消";
    const primaryHover =
      pointInRect(pointerX, pointerY, clipRect) && pointInRect(pointerX, pointerY, primary);
    if (pointerMoved && primaryHover) {
      this.focus.setFocus(primaryId);
    }
    skins.drawButton(ctx, primary, primaryLabel, {
      primary: true,
      hovered: primaryHover || focusedId === primaryId,
      pressed: pressedRegionId === primaryId,
      fontSize: 13,
    });
    if (focusedId === primaryId) {
      drawWarmFocusRing(ctx, primary, 10, 3);
    }
    hits.add({
      id: primaryId,
      rect: primary,
      cursor: "pointer",
      onLeftClick: () => {
        onPrimary();
      },
    });
    if (secondary !== null && onSecondary !== undefined) {
      const secHover =
        pointInRect(pointerX, pointerY, clipRect) && pointInRect(pointerX, pointerY, secondary);
      if (pointerMoved && secHover) {
        this.focus.setFocus(secondaryId);
      }
      skins.drawButton(ctx, secondary, "改位置", {
        primary: false,
        hovered: secHover || focusedId === secondaryId,
        pressed: pressedRegionId === secondaryId,
        fontSize: 13,
      });
      if (focusedId === secondaryId) {
        drawWarmFocusRing(ctx, secondary, 10, 3);
      }
      hits.add({
        id: secondaryId,
        rect: secondary,
        cursor: "pointer",
        onLeftClick: () => {
          onSecondary();
        },
      });
    }
  }

  private drawShopBuyRow(
    ctx: CanvasRenderingContext2D,
    assets: AssetCache,
    skins: UiSkinCache,
    hits: HitRegionRegistry,
    world: SimWorld,
    def: ItemDef,
    price: number,
    cardRect: Rect,
    clipRect: Rect,
    pointerX: number,
    pointerY: number,
    pointerMoved: boolean,
    pressedRegionId: string | null,
    focusedId: string | null,
  ): void {
    const alreadyOwned = !world.canBuyMore(def.id);
    const canBuy = !alreadyOwned && world.gold >= price;
    const btnLabel = alreadyOwned
      ? world.text.prompts.owned
      : `${world.text.buySeed} · ${formatText(world.text.gold, price)}`;
    ctx.font = uiFont(15, 600);
    const btnW = Math.max(116, Math.ceil(ctx.measureText(btnLabel).width + 28));
    const btnRect: Rect = {
      x: cardRect.x + cardRect.width - 10 - btnW,
      y: cardRect.y + (cardRect.height - 36) * 0.5,
      width: btnW,
      height: 36,
    };
    const id = `shop-buy-${def.id}`;
    this.focus.register({
      id,
      rect: btnRect,
      onConfirm: () => {
        if (canBuy) {
          this.callbacks.onBuy(def.id);
        }
      },
    });

    const visible =
      btnRect.y + btnRect.height > clipRect.y && btnRect.y < clipRect.y + clipRect.height;
    if (!visible) {
      return;
    }

    drawCard(ctx, cardRect, {
      bg: UI_COLORS.paperWarm,
      border: UI_COLORS.terracotta,
      borderWidth: 2,
      radius: 12,
      shadow: false,
    });

    const badgeRect: Rect = {
      x: cardRect.x + 10,
      y: cardRect.y + (cardRect.height - 42) * 0.5,
      width: 42,
      height: 42,
    };
    drawPill(ctx, badgeRect, UI_COLORS.paper, UI_COLORS.woodBorder, 1, 10);
    ctx.drawImage(
      assets.getImage(iconToImageKey(resolveItemIcon(def.icon))),
      badgeRect.x + 1,
      badgeRect.y + 1,
      40,
      40,
    );

    const textX = badgeRect.x + badgeRect.width + 10;
    ctx.font = uiFont(17, 700);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(def.name, textX, cardRect.y + 22);
    const nameW = ctx.measureText(def.name).width;

    const ownedText = formatText(world.text.prompts.ownedCount, world.count(def.id));
    ctx.font = uiFont(13, 600);
    const ownedW = Math.ceil(ctx.measureText(ownedText).width + 16);
    drawPill(
      ctx,
      { x: textX + nameW + 8, y: cardRect.y + 12, width: ownedW, height: 20 },
      UI_COLORS.paperRecessed,
    );
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "center";
    ctx.fillText(ownedText, textX + nameW + 8 + ownedW * 0.5, cardRect.y + 22);

    const desc = describeItemBehaviors(world, def).join(" · ");
    ctx.font = uiFont(13, 500);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "left";
    ctx.fillText(desc, textX, cardRect.y + 45);

    const hovered =
      pointInRect(pointerX, pointerY, clipRect) && pointInRect(pointerX, pointerY, btnRect);
    if (pointerMoved && hovered) {
      this.focus.setFocus(id);
    }

    skins.drawButton(ctx, btnRect, btnLabel, {
      primary: true,
      hovered: hovered || focusedId === id,
      pressed: pressedRegionId === id,
      disabled: !canBuy,
      fontSize: 15,
    });
    if (focusedId === id) {
      drawWarmFocusRing(ctx, btnRect, 10, 3);
    }

    if (canBuy) {
      hits.add({
        id,
        rect: btnRect,
        cursor: "pointer",
        onLeftClick: () => {
          this.callbacks.onBuy(def.id);
        },
      });
    }
  }

  private drawShopSellRow(
    ctx: CanvasRenderingContext2D,
    assets: AssetCache,
    skins: UiSkinCache,
    hits: HitRegionRegistry,
    world: SimWorld,
    def: ItemDef,
    cardRect: Rect,
    clipRect: Rect,
    pointerX: number,
    pointerY: number,
    pointerMoved: boolean,
    pressedRegionId: string | null,
    focusedId: string | null,
  ): void {
    const count = world.count(def.id);
    const price = world.sellPrice(def.id);
    const allLabel = `${world.text.sellAll} (+${Math.max(1, count) * price})`;
    ctx.font = uiFont(14, 600);
    const sellAllW = Math.max(96, Math.ceil(ctx.measureText(allLabel).width + 26));
    const sellOneW = Math.max(58, Math.ceil(ctx.measureText(world.text.sellOne).width + 22));

    const sellAllRect: Rect = {
      x: cardRect.x + cardRect.width - 8 - sellAllW,
      y: cardRect.y + (cardRect.height - 34) * 0.5,
      width: sellAllW,
      height: 34,
    };
    const sellOneRect: Rect = {
      x: sellAllRect.x - 6 - sellOneW,
      y: sellAllRect.y,
      width: sellOneW,
      height: 34,
    };

    const enabled = count >= 1;
    const sellOneId = `shop-sell-one-${def.id}`;
    const sellAllId = `shop-sell-all-${def.id}`;
    this.focus.register({
      id: sellOneId,
      rect: sellOneRect,
      onConfirm: () => {
        if (enabled) this.callbacks.onSell(def.id, 1);
      },
    });
    this.focus.register({
      id: sellAllId,
      rect: sellAllRect,
      onConfirm: () => {
        if (enabled) this.callbacks.onSell(def.id, Math.max(1, count));
      },
    });

    const visible =
      cardRect.y + cardRect.height > clipRect.y && cardRect.y < clipRect.y + clipRect.height;
    if (!visible) {
      return;
    }

    drawCard(ctx, cardRect, {
      bg: UI_COLORS.paperWarm,
      border: UI_COLORS.woodBorder,
      borderWidth: 1,
      radius: 12,
      shadow: false,
    });

    const badgeRect: Rect = {
      x: cardRect.x + 8,
      y: cardRect.y + (cardRect.height - 36) * 0.5,
      width: 36,
      height: 36,
    };
    drawPill(ctx, badgeRect, UI_COLORS.paper, UI_COLORS.woodBorder, 1, 10);
    ctx.drawImage(
      assets.getImage(iconToImageKey(resolveItemIcon(def.icon))),
      badgeRect.x + 1,
      badgeRect.y + 1,
      34,
      34,
    );

    const textX = badgeRect.x + badgeRect.width + 10;
    ctx.font = uiFont(16, 700);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(def.name, textX, cardRect.y + 20);
    const nameW = ctx.measureText(def.name).width;

    const ownedText = formatText(world.text.prompts.ownedCount, count);
    ctx.font = uiFont(13, 600);
    const ownedW = Math.ceil(ctx.measureText(ownedText).width + 16);
    drawPill(
      ctx,
      { x: textX + nameW + 8, y: cardRect.y + 10, width: ownedW, height: 20 },
      UI_COLORS.paperRecessed,
    );
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "center";
    ctx.fillText(ownedText, textX + nameW + 8 + ownedW * 0.5, cardRect.y + 20);

    ctx.font = uiFont(13, 500);
    ctx.fillStyle = UI_COLORS.inkMuted;
    ctx.textAlign = "left";
    ctx.fillText(formatText(world.text.prompts.unitPrice, price), textX, cardRect.y + 42);

    const inClip = pointInRect(pointerX, pointerY, clipRect);
    const oneHover = inClip && pointInRect(pointerX, pointerY, sellOneRect);
    const allHover = inClip && pointInRect(pointerX, pointerY, sellAllRect);
    if (pointerMoved && oneHover) this.focus.setFocus(sellOneId);
    if (pointerMoved && allHover) this.focus.setFocus(sellAllId);

    skins.drawButton(ctx, sellOneRect, world.text.sellOne, {
      primary: false,
      hovered: oneHover || focusedId === sellOneId,
      pressed: pressedRegionId === sellOneId,
      disabled: !enabled,
      fontSize: 14,
    });
    if (focusedId === sellOneId) {
      drawWarmFocusRing(ctx, sellOneRect, 10, 3);
    }
    skins.drawButton(ctx, sellAllRect, allLabel, {
      primary: true,
      hovered: allHover || focusedId === sellAllId,
      pressed: pressedRegionId === sellAllId,
      disabled: !enabled,
      fontSize: 14,
    });
    if (focusedId === sellAllId) {
      drawWarmFocusRing(ctx, sellAllRect, 10, 3);
    }

    if (enabled) {
      hits.add({
        id: sellOneId,
        rect: sellOneRect,
        cursor: "pointer",
        onLeftClick: () => {
          this.callbacks.onSell(def.id, 1);
        },
      });
      hits.add({
        id: sellAllId,
        rect: sellAllRect,
        cursor: "pointer",
        onLeftClick: () => {
          this.callbacks.onSell(def.id, Math.max(1, count));
        },
      });
    }
  }

  private handleBagSlotLeftClick(world: SimWorld, index: number, shift: boolean): void {
    if (index < 0 || index >= world.bag.capacity) {
      return;
    }

    if (shift) {
      this.heldSlot = null;
      if (world.bag.capacity > world.hotbarSlots) {
        this.callbacks.onQuickMove(index);
      } else if (index !== world.selectedSlot) {
        this.callbacks.onMoveSlot(world.selectedSlot, index);
      }
      return;
    }

    if (this.heldSlot === null) {
      if (world.bag.slot(index) !== null) {
        this.heldSlot = index;
      } else if (index < world.hotbarSlots) {
        this.callbacks.onSelectSlot(index);
      }
      return;
    }

    const src = this.heldSlot;
    this.heldSlot = null;
    if (src === index) {
      return;
    }
    this.callbacks.onMoveSlot(src, index);
  }

  private handleBagSlotRightClick(world: SimWorld, index: number): void {
    if (index < 0 || index >= world.bag.capacity) {
      return;
    }

    if (this.heldSlot !== null) {
      const src = this.heldSlot;
      if (src === index) {
        this.heldSlot = null;
        return;
      }
      this.callbacks.onMoveOne(src, index);
      return;
    }

    const stack = world.bag.slot(index);
    if (stack === null) {
      return;
    }
    const def = world.catalog.find(stack.id);
    if (def === null) {
      return;
    }
    const lore = findBehavior(def, "lore");
    if (lore !== null) {
      this.openLore(world, lore.loreId);
      return;
    }
    if (findBehavior(def, "food") !== null) {
      this.callbacks.onEatSlot(index);
      return;
    }
    if (findBehavior(def, "backpack") !== null) {
      this.callbacks.onEquipPackSlot(index);
      return;
    }
    this.heldSlot = index;
  }

  private handlePackSlotClick(world: SimWorld): void {
    if (this.heldSlot !== null) {
      const src = this.heldSlot;
      this.heldSlot = null;
      this.callbacks.onEquipPackSlot(src);
      return;
    }
    if (world.equippedPackDef !== null) {
      this.callbacks.onUnequipPack();
    }
  }

  private drawEditBar(
    ctx: CanvasRenderingContext2D,
    hits: HitRegionRegistry,
    logicalW: number,
    logicalH: number,
    pointerX: number,
    pointerY: number,
    pressedRegionId: string | null,
  ): void {
    const chrome = this.editChrome;
    if (chrome === null) {
      return;
    }
    const width = chrome.canDemolish ? 280 : 180;
    const rect: Rect = {
      x: (logicalW - width) / 2,
      y: logicalH - 78,
      width,
      height: 58,
    };
    drawCard(ctx, rect, { bg: "#F6EFE3", border: "#6F5A4B", radius: 12, shadow: false });
    ctx.font = uiFont(14, 700);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(chrome.name, rect.x + 12, rect.y + 29);
    const moveRect: Rect = {
      x: rect.x + rect.width - (chrome.canDemolish ? 148 : 76),
      y: rect.y + 12,
      width: 64,
      height: 34,
    };
    this.paintEditButton(
      ctx,
      hits,
      moveRect,
      pointerX,
      pointerY,
      pressedRegionId,
      "edit-move",
      "搬迁",
      () => {
        this.callbacks.onRelocate(chrome.id);
      },
    );
    if (!chrome.canDemolish) {
      return;
    }
    const demoRect: Rect = { x: rect.x + rect.width - 76, y: rect.y + 12, width: 64, height: 34 };
    this.paintEditButton(
      ctx,
      hits,
      demoRect,
      pointerX,
      pointerY,
      pressedRegionId,
      "edit-demolish",
      "拆除",
      () => {
        this.callbacks.onDemolish(chrome.id);
      },
    );
  }

  private paintEditButton(
    ctx: CanvasRenderingContext2D,
    hits: HitRegionRegistry,
    rect: Rect,
    pointerX: number,
    pointerY: number,
    pressedRegionId: string | null,
    id: string,
    label: string,
    onClick: () => void,
  ): void {
    const hot = pointInRect(pointerX, pointerY, rect);
    const fill = pressedRegionId === id ? "#E7C56A" : hot ? "#F3D48A" : "#FFF1CF";
    drawCard(ctx, rect, { bg: fill, border: "#C4A574", radius: 8, shadow: false });
    ctx.font = uiFont(14, 700);
    ctx.fillStyle = UI_COLORS.ink;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, rect.x + rect.width / 2, rect.y + rect.height / 2);
    hits.add({ id, rect, cursor: "pointer", onLeftClick: onClick });
  }
}
