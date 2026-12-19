import type { SimWorld } from "../../sim/index.js";
import type { AssetCache, UiImageKey } from "../asset-cache.js";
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
    readonly pressedRegionId: string | null;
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

  targets.forEach((door, index) => {
    const x = panelX + PANEL_PAD_X + index * (THUMB_SIZE + THUMB_GAP);
    const y = panelY + PANEL_PAD_Y;
    const rect = { x, y, width: THUMB_SIZE, height: THUMB_SIZE };
    const regionId = `painted-door-target-${door.id}`;
    const hovered = pointInRect(options.pointerX, options.pointerY, rect);
    const pressed = options.pressedRegionId === regionId;

    hits.add({
      id: regionId,
      rect,
      cursor: "pointer",
      onLeftClick: () => {
        options.onSelectDoor(fromDoorId, door.id);
      },
    });

    const img = assets.getImage(doorThumbKey(door.id));
    const offset = pressed ? 1 : 0;
    ctx.drawImage(img, x, y + offset, THUMB_SIZE, THUMB_SIZE);

    if (hovered || pressed) {
      ctx.save();
      ctx.strokeStyle = "#FFE57F";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.roundRect(x - 2, y - 2 + offset, THUMB_SIZE + 4, THUMB_SIZE + 4, 14);
      ctx.stroke();
      ctx.restore();
    }
  });
}
