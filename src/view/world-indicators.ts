import { Vector3, type Group, type Object3D, type Scene, type ShaderMaterial } from "three";
import {
  SimWorld,
  Terrain,
  findBehavior,
  formatText,
  sameCell,
  type BuildingKind,
  type Cell,
  type ContentBundle,
} from "../sim/index.js";
import { placeStretch, tintGhost } from "./building-scene.js";
import { PropFactory } from "./props.js";
import { setClayColor } from "./shaders.js";
import { TentInterior } from "./tent-interior.js";
import { IconKind, resolveItemIcon, type IconRef } from "./ui/ui-icon.js";
import { UI_COLORS } from "./ui/ui-theme.js";
import type { WorldBadgeSpec } from "./ui/world-indicator-layer.js";
import { cellCenter, chebyshev, facingCell, inMap, inReach, worldToCell } from "./world-coords.js";

export interface PlacementMode {
  readonly kind: BuildingKind;
  readonly relocateId: string | null;
  readonly debug: boolean;
  readonly intent: "order" | "upgrade" | "edit";
}

export interface IndicatorFrameState {
  readonly blocking: boolean;
  readonly fishing: boolean;
  readonly placementActive: boolean;
  readonly editMode: boolean;
  readonly playerPos: Vector3;
  readonly playerYaw: number;
  readonly mouseActive: boolean;
  readonly hoveredCell: Cell | null;
  readonly homeBed: Vector3;
  readonly homeExit: Vector3;
}

interface CellActionDescription {
  readonly text: string;
  readonly actionable: boolean;
  readonly icon: IconRef | null;
}

export class WorldIndicators {
  public readonly badges: WorldBadgeSpec[] = [];

  private readonly props: PropFactory;
  private readonly content: ContentBundle;
  private readonly selectionFrame: Group;
  private readonly selectionMat: ShaderMaterial;

  private ghost: Object3D | null = null;
  private ghostKind: BuildingKind | null = null;
  private ghostCell: Cell | null = null;
  private ghostLegal = false;

  constructor(props: PropFactory, content: ContentBundle) {
    this.props = props;
    this.content = content;
    const frame = PropFactory.createSelectionFrame("#FFE89E");
    this.selectionFrame = frame.node;
    this.selectionMat = frame.material;
    this.selectionFrame.visible = false;
  }

  public mount(scene: Scene): void {
    scene.add(this.selectionFrame);
  }

  public hideSelection(): void {
    this.selectionFrame.visible = false;
  }

  public updateGhost(
    world: SimWorld,
    mode: PlacementMode | null,
    cell: Cell | null,
    scene: Scene,
  ): void {
    if (mode === null || cell === null) {
      this.ghost?.removeFromParent();
      this.ghost = null;
      this.ghostKind = null;
      this.ghostCell = null;
      return;
    }
    const def = this.content.buildings.find((entry) => entry.id === mode.kind);
    if (def === undefined) {
      return;
    }
    if (this.ghost === null || this.ghostKind !== mode.kind) {
      this.ghost?.removeFromParent();
      this.ghost = this.props.model("propGhost");
      scene.add(this.ghost);
      this.ghostKind = mode.kind;
      this.ghostCell = null;
    }
    const legal =
      mode.intent === "upgrade"
        ? world.canPlaceHome(cell, "house")
        : mode.intent === "edit" && mode.relocateId === world.home.id
          ? world.canPlaceHome(cell, world.home.kind)
          : world.canSite(def.id, cell, mode.relocateId);
    const moved = this.ghostCell?.x !== cell.x || this.ghostCell.y !== cell.y;
    if (moved || this.ghostLegal !== legal) {
      placeStretch(this.ghost, def, cell);
      tintGhost(this.ghost, legal);
      this.ghostCell = { x: cell.x, y: cell.y };
      this.ghostLegal = legal;
    }
  }

  public update(world: SimWorld, state: IndicatorFrameState, nowSec: number): void {
    this.badges.length = 0;
    const p = world.text.prompts;

    if (world.indoors) {
      this.selectionFrame.visible = false;
      if (world.location === "tent" && TentInterior.near(state.playerPos, state.homeBed)) {
        this.badges.push({
          id: "bed",
          worldPos: state.playerPos.clone().add(new Vector3(0, 1.46, 0)),
          text: p.sleep,
          accent: UI_COLORS.terracotta,
          icon: IconKind.Tent,
          keyHint: null,
          pulse: false,
          darkBg: true,
        });
      } else if (world.location === "tent" && TentInterior.near(state.playerPos, state.homeExit)) {
        this.badges.push({
          id: "exit",
          worldPos: state.playerPos.clone().add(new Vector3(0, 1.46, 0)),
          text: p.leaveTent,
          accent: UI_COLORS.terracotta,
          icon: IconKind.Tent,
          keyHint: null,
          pulse: false,
          darkBg: true,
        });
      }
      return;
    }

    const player = worldToCell(state.playerPos.x, state.playerPos.z);

    if (world.merchantPresent && world.openingSeen && chebyshev(player, SimWorld.boatCell) <= 4) {
      this.badges.push({
        id: "merchant",
        worldPos: cellCenter(SimWorld.boatCell).add(new Vector3(0.1, 1.65, 0)),
        text: p.badgeMerchantOpen,
        accent: UI_COLORS.sea,
        icon: IconKind.Merchant,
        keyHint: null,
        pulse: false,
        darkBg: true,
      });
    }

    if (world.stamina <= 30 || world.hour >= 20) {
      this.badges.push({
        id: "tent",
        worldPos: cellCenter(SimWorld.tentCell).add(new Vector3(0, 1.86, 0)),
        text: p.badgeTentRest,
        accent: UI_COLORS.amber,
        icon: IconKind.Tent,
        keyHint: null,
        pulse: true,
        darkBg: true,
      });
    }

    if (state.blocking || state.fishing || state.placementActive || state.editMode) {
      this.selectionFrame.visible = false;
      return;
    }

    const hovered = state.mouseActive ? state.hoveredCell : null;
    const cell = hovered ?? facingCell(player, state.playerYaw);
    const reach = inReach(player, cell);
    const dist = chebyshev(player, cell);

    if (
      sameCell(player, SimWorld.tentCell) &&
      (hovered === null || sameCell(cell, SimWorld.tentCell))
    ) {
      this.selectionFrame.visible = true;
      this.selectionFrame.scale.set(1, 1, 1);
      this.selectionFrame.position.copy(
        cellCenter(SimWorld.tentCell).add(new Vector3(0, 0.055, 0)),
      );
      setClayColor(this.selectionMat, "#FFE57F");
      this.removeBadge("tent");
      this.badges.push({
        id: "target",
        worldPos: cellCenter(SimWorld.tentCell).add(new Vector3(0, 1.86, 0)),
        text: p.enterTent,
        accent: UI_COLORS.terracotta,
        icon: IconKind.Tent,
        keyHint: null,
        pulse: false,
        darkBg: true,
      });
      return;
    }

    if (!inMap(cell) || dist > 6) {
      this.selectionFrame.visible = false;
      return;
    }

    this.selectionFrame.visible = true;
    const pulse = 1 + Math.sin(nowSec * 6.25) * 0.03;
    this.selectionFrame.scale.set(pulse, 1, pulse);
    const center = cellCenter(cell);
    this.selectionFrame.position.set(center.x, world.isTilled(cell) ? 0.136 : 0.075, center.z);

    if (!reach) {
      setClayColor(this.selectionMat, "#E08363");
      if (this.isInterestingCell(world, cell)) {
        this.badges.push({
          id: "target",
          worldPos: cellCenter(cell).add(new Vector3(0, 0.45, 0)),
          text: p.walkCloser,
          accent: UI_COLORS.berry,
          icon: null,
          keyHint: null,
          pulse: false,
          darkBg: true,
        });
      }
      return;
    }

    const actionInfo = this.describeCellAction(world, player, cell);
    setClayColor(this.selectionMat, actionInfo.actionable ? "#FFE57F" : "#FFF6E8");
    if (actionInfo.text.length > 0) {
      if (sameCell(cell, SimWorld.boatCell)) this.removeBadge("merchant");
      if (sameCell(cell, SimWorld.tentCell)) this.removeBadge("tent");
      const yOffset = sameCell(cell, SimWorld.tentCell)
        ? 1.86
        : sameCell(cell, SimWorld.boatCell)
          ? 1.65
          : world.hasCrop(cell)
            ? 0.75
            : 0.48;
      this.badges.push({
        id: "target",
        worldPos: cellCenter(cell).add(new Vector3(0, yOffset, 0)),
        text: actionInfo.text,
        accent: actionInfo.actionable ? UI_COLORS.terracotta : UI_COLORS.woodBorder,
        icon: actionInfo.icon,
        keyHint: null,
        pulse: false,
        darkBg: true,
      });
    }
  }

  private removeBadge(id: string): void {
    const idx = this.badges.findIndex((b) => b.id === id);
    if (idx >= 0) {
      this.badges.splice(idx, 1);
    }
  }

  private isInterestingCell(world: SimWorld, cell: Cell): boolean {
    if (sameCell(cell, SimWorld.boatCell) && world.merchantPresent) {
      return true;
    }
    if (sameCell(cell, SimWorld.tentCell) || sameCell(cell, SimWorld.fishingCell)) {
      return true;
    }
    if (world.shellAt(cell) !== null || world.terrainAt(cell) === Terrain.Rock) {
      return true;
    }
    const t = world.terrainAt(cell);
    return (
      t === Terrain.Soil ||
      t === Terrain.Greenhouse ||
      t === Terrain.Bush ||
      t === Terrain.Pond ||
      t === Terrain.Coop ||
      t === Terrain.Barn ||
      t === Terrain.Shipping
    );
  }

  private describeCellAction(world: SimWorld, player: Cell, cell: Cell): CellActionDescription {
    const p = world.text.prompts;

    if (sameCell(cell, SimWorld.tentCell)) {
      if (sameCell(player, SimWorld.tentCell)) {
        return { text: p.enterTent, actionable: true, icon: IconKind.Tent };
      }
      return {
        text: world.text.feedback.enterTentToSleep,
        actionable: false,
        icon: IconKind.Tent,
      };
    }

    if (sameCell(cell, SimWorld.boatCell) && world.merchantPresent) {
      return { text: p.talkMerchant, actionable: true, icon: IconKind.Merchant };
    }

    const shellId = world.shellAt(cell);
    if (shellId !== null) {
      return {
        text: p.pickShell,
        actionable: true,
        icon: resolveItemIcon(world.catalog.find(shellId)?.icon),
      };
    }

    const terrain = world.terrainAt(cell);
    if (terrain === Terrain.Rock) {
      const heldIcon = resolveItemIcon(world.heldDef?.icon);
      if (heldAction(world) === "smash") {
        return { text: p.smash, actionable: true, icon: heldIcon };
      }
      return { text: p.smash, actionable: false, icon: heldIcon };
    }

    if (terrain === Terrain.Bush) {
      if (world.fruitReady(cell)) {
        return { text: p.forage, actionable: true, icon: IconKind.Fruit };
      }
      return { text: p.bushRegrow, actionable: false, icon: IconKind.Fruit };
    }

    const crop = world.catalog.findCrop(world.cropIdAt(cell));
    const cropIcon =
      crop === null ? IconKind.Taro : resolveItemIcon(world.catalog.find(crop.produce)?.icon);
    const heldIcon = resolveItemIcon(world.heldDef?.icon);
    if (world.isMature(cell)) {
      return { text: p.harvest, actionable: true, icon: cropIcon };
    }

    if (terrain === Terrain.Pond && heldAction(world) === "water") {
      return { text: p.refill, actionable: true, icon: heldIcon };
    }
    if (terrain === Terrain.Coop || terrain === Terrain.Barn) {
      return {
        text: p.tend,
        actionable: true,
        icon: terrain === Terrain.Coop ? IconKind.Coop : IconKind.Barn,
      };
    }
    if (terrain === Terrain.Shipping) {
      return { text: p.ship, actionable: true, icon: IconKind.Coin };
    }

    if (terrain === Terrain.Soil || terrain === Terrain.Greenhouse) {
      const action = heldAction(world);
      if (action === "till" && !world.isTilled(cell)) {
        return { text: p.till, actionable: true, icon: heldIcon };
      }
      if (holdingSeed(world) && world.isTilled(cell) && !world.hasCrop(cell)) {
        return { text: p.plant, actionable: true, icon: heldIcon };
      }
      if (holdingSeed(world) && !world.isTilled(cell)) {
        return { text: p.needHoeHint, actionable: false, icon: IconKind.Hoe };
      }
      if (action === "water" && world.isTilled(cell) && !world.isWatered(cell)) {
        return { text: p.water, actionable: true, icon: heldIcon };
      }
      if (action === "water" && !world.isTilled(cell)) {
        return { text: world.text.feedback.tillFirst, actionable: false, icon: IconKind.Hoe };
      }
      if (world.isTilled(cell) && !world.hasCrop(cell) && action === "till") {
        return { text: p.needSeedHint, actionable: false, icon: IconKind.Seed };
      }
      if (world.hasCrop(cell)) {
        const cropDays = crop?.growthDays ?? world.taroGrowthDays;
        const growth = world.growthAt(cell);
        return {
          text: world.isWatered(cell)
            ? formatText(world.text.feedback.cropWatered, growth, cropDays)
            : formatText(world.text.feedback.cropNeedsWater, growth, cropDays),
          actionable: false,
          icon: cropIcon,
        };
      }
    }

    if (terrain === Terrain.Fishing || terrain === Terrain.Water) {
      if (
        heldAction(world) === "fish" &&
        (terrain === Terrain.Fishing || inReach(player, SimWorld.fishingCell))
      ) {
        return { text: p.fish, actionable: true, icon: IconKind.Rod };
      }
      return {
        text:
          heldAction(world) === "fish"
            ? world.text.feedback.fishAtPier
            : world.text.feedback.useRodToFish,
        actionable: false,
        icon: IconKind.Rod,
      };
    }

    const held = world.heldDef;
    if (held !== null) {
      if (findBehavior(held, "food") !== null && world.stamina < world.staminaMax) {
        return {
          text: formatText(p.eatInHand, held.name),
          actionable: true,
          icon: resolveItemIcon(held.icon),
        };
      }
      if (findBehavior(held, "backpack") !== null) {
        return {
          text: formatText(p.equipInHand, held.name),
          actionable: true,
          icon: resolveItemIcon(held.icon),
        };
      }
    }

    return { text: "", actionable: false, icon: null };
  }
}

function heldAction(world: SimWorld): string {
  const stack = world.bag.slot(world.selectedSlot);
  if (stack === null) return "";
  const def = world.catalog.find(stack.id);
  if (def === null) return "";
  return findBehavior(def, "tool")?.action ?? "";
}

function holdingSeed(world: SimWorld): boolean {
  const stack = world.bag.slot(world.selectedSlot);
  if (stack === null) return false;
  const def = world.catalog.find(stack.id);
  return def !== null && findBehavior(def, "seed") !== null;
}
