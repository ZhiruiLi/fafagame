import type { SimWorld } from "../../sim/index.js";
import type { AssetCache, UiImageKey } from "../asset-cache.js";
import { drawWarmFocusRing, type UiFocusController } from "./ui-focus.js";
import type { HitRegionRegistry } from "./ui-layout.js";
import { pointInRect, type UiSkinCache } from "./ui-theme.js";

const THUMB_SIZE = 108;
const THUMB_GAP = 18;
const PANEL_PAD_X = 28;
const PANEL_PAD_Y = 24;

function doorThumbKey(doorId: string): UiImageKey {
  switch (doorId) {
    case "door_c1_entry":
      return "thumbDoorC1Entry";
    case "door_c1_east":
      return "thumbDoorC1East";
    case "door_c2_entry":
      return "thumbDoorC2Entry";
    case "door_c2_east":
      return "thumbDoorC2East";
    default:
      return "thumbDoorC1Entry";
  }
}

export function drawPaintedDoorModal(
  ctx: CanvasRenderingContext2D,
  assets: AssetCache,
  skins: UiSkinCache,
  hits: HitRegionRegistry,
  world: SimWorld,
  fromDoorId: string,
  options: {
    readonly logicalW: number;
    readonly logicalH: number;
    readonly pointerX: number;
    readonly pointerY: number;
    readonly pointerMoved: boolean;
    readonly pressedRegionId: string | null;
    readonly focus: UiFocusController;
    readonly onSelectDoor: (fromDoorId: string, targetDoorId: string) => void;
  },
): void {
  const targets = world.availablePaintedDoorTargets(fromDoorId);
  if (targets.length === 0) {
    return;
  }

  const contentW = targets.length * THUMB_SIZE + Math.max(0, targets.length - 1) * THUMB_GAP;
  const panelW = contentW + PANEL_PAD_X * 2;
  const panelH = THUMB_SIZE + PANEL_PAD_Y * 2;
  const panelX = Math.round((options.logicalW - panelW) * 0.5);
  const panelY = Math.round((options.logicalH - panelH) * 0.5);

  const panelRect = { x: panelX, y: panelY, width: panelW, height: panelH };
  hits.add({
    id: "painted-door-panel-bg",
    rect: panelRect,
    cursor: "default",
  });

  skins.drawNineSlice(ctx, "panelWoodPaper", panelRect, 32, 32);

  const rects = targets.map((door, index) => {
    const x = panelX + PANEL_PAD_X + index * (THUMB_SIZE + THUMB_GAP);
    const y = panelY + PANEL_PAD_Y;
    const rect = { x, y, width: THUMB_SIZE, height: THUMB_SIZE };
    const regionId = `painted-door-target-${door.id}`;
    const hovered = pointInRect(options.pointerX, options.pointerY, rect);
    if (options.pointerMoved && hovered) {
      options.focus.setFocus(regionId);
    }
    const action = (): void => {
      options.onSelectDoor(fromDoorId, door.id);
    };
    options.focus.register({
      id: regionId,
      rect,
      grid: { group: "painted-door", row: 0, col: index },
      onConfirm: action,
    });
    hits.add({
      id: regionId,
      rect,
      cursor: "pointer",
      onLeftClick: action,
    });
    return { door, rect, regionId, hovered };
  });

  const defaultId = rects[0]?.regionId ?? null;
  const focusedId = options.focus.ensureValid(defaultId);

  for (const item of rects) {
    const pressed = options.pressedRegionId === item.regionId;
    const img = assets.getImage(doorThumbKey(item.door.id));
    const offset = pressed ? 1 : 0;
    ctx.drawImage(img, item.rect.x, item.rect.y + offset, THUMB_SIZE, THUMB_SIZE);

    if (focusedId === item.regionId) {
      drawWarmFocusRing(
        ctx,
        { x: item.rect.x, y: item.rect.y + offset, width: THUMB_SIZE, height: THUMB_SIZE },
        14,
        4.5,
      );
    } else if (item.hovered || pressed) {
      ctx.save();
      ctx.strokeStyle = "#FFE57F";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(item.rect.x - 2, item.rect.y - 2 + offset, THUMB_SIZE + 4, THUMB_SIZE + 4, 14);
      ctx.stroke();
      ctx.restore();
    }
  }
}
