import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Vector3,
  type Object3D,
  type Scene,
  type ShaderMaterial,
} from "three";
import {
  SimWorld,
  Terrain,
  findBehavior,
  sameCell,
  type BuildingKind,
  type Cell,
  type ContentBundle,
} from "../sim/index.js";
import { placeStretch, tintGhost } from "./building-scene.js";
import { CAVE_ORIGIN } from "./cave-area-adapter.js";
import { describeCaveCellAction, pickCaveKeyboardTarget } from "./cave-interaction.js";
import { PropFactory } from "./props.js";
import { setClayColor } from "./shaders.js";
import { TentInterior } from "./tent-interior.js";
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
}

export class WorldIndicators {
  public readonly badges: WorldBadgeSpec[] = [];

  private readonly props: PropFactory;
  private readonly content: ContentBundle;
  private readonly selectionFrame: Group;
  private readonly selectionMat: ShaderMaterial;
  private readonly doorSelectionFrame: Group;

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
    this.doorSelectionFrame = createDoorWallSelectionFrame("#FFE57F");
    this.doorSelectionFrame.visible = false;
  }

  public mount(scene: Scene): void {
    scene.add(this.selectionFrame);
    scene.add(this.doorSelectionFrame);
  }

  public hideSelection(): void {
    this.selectionFrame.visible = false;
    this.doorSelectionFrame.visible = false;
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

    if (world.areaKind === "cave") {
      if (state.blocking || world.caveState === null) {
        this.selectionFrame.visible = false;
        this.doorSelectionFrame.visible = false;
        return;
      }
      const playerCell = world.caveState.playerCell;
      const hovered = state.mouseActive ? state.hoveredCell : null;
      const target =
        hovered !== null
          ? describeCaveCellAction(world, playerCell, hovered)
          : pickCaveKeyboardTarget(world, playerCell, state.playerYaw, null);

      if (target?.actionable !== true) {
        this.selectionFrame.visible = false;
        this.doorSelectionFrame.visible = false;
        return;
      }
      const pulse = 1 + Math.sin(nowSec * 6.25) * 0.03;
      if (target.kind === "paintedDoor") {
        // Wall-mounted highlight frame on south face of north wall surrounding the painted arch
        this.selectionFrame.visible = false;
        this.doorSelectionFrame.visible = true;
        this.doorSelectionFrame.scale.set(pulse, pulse, 1);
        this.doorSelectionFrame.position.set(
          CAVE_ORIGIN.x + target.cell.x + 0.5,
          0.56,
          CAVE_ORIGIN.z + target.cell.y + 1.0 + 0.018,
        );
        if (target.label.length > 0) {
          const front = target.frontCell ?? { x: target.cell.x, y: target.cell.y + 1 };
          // Place "进入" above the front cell, south of the wall, clear of wall base and player
          this.badges.push({
            id: "cave-target",
            worldPos: new Vector3(
              CAVE_ORIGIN.x + front.x + 0.5,
              1.18,
              CAVE_ORIGIN.z + front.y + 0.25,
            ),
            text: target.label,
            accent: UI_COLORS.terracotta,
            icon: null,
            keyHint: null,
            pulse: false,
            darkBg: true,
          });
        }
        return;
      }

      this.doorSelectionFrame.visible = false;
      this.selectionFrame.visible = true;
      this.selectionFrame.scale.set(pulse, 1, pulse);
      const worldPos = new Vector3(
        CAVE_ORIGIN.x + target.cell.x + 0.5,
        0.075,
        CAVE_ORIGIN.z + target.cell.y + 0.5,
      );
      this.selectionFrame.position.copy(worldPos);
      setClayColor(this.selectionMat, "#FFE57F");
      if (target.label.length > 0) {
        this.badges.push({
          id: "cave-target",
          worldPos: worldPos.clone().add(new Vector3(0, 0.55, 0)),
          text: target.label,
          accent: UI_COLORS.terracotta,
          icon: null,
          keyHint: null,
          pulse: false,
          darkBg: true,
        });
      }
      return;
    }

    this.doorSelectionFrame.visible = false;

    if (world.indoors) {
      this.selectionFrame.visible = false;
      if (state.blocking) {
        return;
      }
      if (world.location === "tent" && TentInterior.near(state.playerPos, state.homeBed)) {
        this.badges.push({
          id: "bed",
          worldPos: state.playerPos.clone().add(new Vector3(0, 1.46, 0)),
          text: p.sleep,
          accent: UI_COLORS.terracotta,
          icon: null,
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
          icon: null,
          keyHint: null,
          pulse: false,
          darkBg: true,
        });
      }
      return;
    }

    if (state.blocking || state.fishing || state.placementActive || state.editMode) {
      this.selectionFrame.visible = false;
      return;
    }

    const player = worldToCell(state.playerPos.x, state.playerPos.z);
    const hovered = state.mouseActive ? state.hoveredCell : null;
    const cell = hovered ?? facingCell(player, state.playerYaw);
    const reach = inReach(player, cell);
    const dist = chebyshev(player, cell);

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
      return;
    }

    const actionInfo = this.describeCellAction(world, player, cell);
    setClayColor(this.selectionMat, actionInfo.actionable ? "#FFE57F" : "#FFF6E8");
    if (actionInfo.actionable && actionInfo.text.length > 0) {
      const yOffset = sameCell(cell, SimWorld.boatCell) ? 1.65 : world.hasCrop(cell) ? 0.75 : 0.48;
      this.badges.push({
        id: "target",
        worldPos: cellCenter(cell).add(new Vector3(0, yOffset, 0)),
        text: actionInfo.text,
        accent: UI_COLORS.terracotta,
        icon: null,
        keyHint: null,
        pulse: false,
        darkBg: true,
      });
    }
  }

  private describeCellAction(world: SimWorld, player: Cell, cell: Cell): CellActionDescription {
    const p = world.text.prompts;

    if (sameCell(cell, SimWorld.boatCell) && world.merchantPresent) {
      return { text: p.talkMerchant, actionable: true };
    }

    if (world.beachDrift !== null && sameCell(world.beachDrift, cell)) {
      return { text: p.pickFragment, actionable: true };
    }

    if (world.shellAt(cell) !== null) {
      return { text: p.pickShell, actionable: true };
    }

    const terrain = world.terrainAt(cell);
    if (terrain === Terrain.CaveEntrance) {
      return { text: p.enterCave, actionable: true };
    }
    if (terrain === Terrain.Rock) {
      if (heldAction(world) === "smash") {
        return { text: p.smash, actionable: true };
      }
      return { text: "", actionable: false };
    }

    if (terrain === Terrain.Bush) {
      if (world.fruitReady(cell)) {
        return { text: p.forage, actionable: true };
      }
      return { text: "", actionable: false };
    }

    if (world.isMature(cell)) {
      return { text: p.harvest, actionable: true };
    }

    if (terrain === Terrain.Pond && heldAction(world) === "water") {
      return { text: p.refill, actionable: true };
    }

    if (terrain === Terrain.Coop || terrain === Terrain.Barn) {
      return { text: p.tend, actionable: true };
    }

    if (world.signAt(cell) !== null) {
      return { text: "取消", actionable: true };
    }

    if (world.isShippingCell(cell)) {
      return { text: p.ship, actionable: true };
    }

    if (terrain === Terrain.Soil || terrain === Terrain.Greenhouse) {
      const action = heldAction(world);
      if (action === "till" && !world.isTilled(cell)) {
        return { text: "", actionable: true };
      }
      if (holdingSeed(world) && world.isTilled(cell) && !world.hasCrop(cell)) {
        return { text: "", actionable: true };
      }
      if (action === "water" && world.isTilled(cell) && !world.isWatered(cell)) {
        return { text: "", actionable: true };
      }
      return { text: "", actionable: false };
    }

    if (terrain === Terrain.Fishing || terrain === Terrain.Water) {
      if (
        heldAction(world) === "fish" &&
        (terrain === Terrain.Fishing || inReach(player, SimWorld.fishingCell))
      ) {
        return { text: p.fish, actionable: true };
      }
      return { text: "", actionable: false };
    }

    return { text: "", actionable: false };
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

function createDoorWallSelectionFrame(color: string): Group {
  const group = new Group();
  group.name = "PaintedDoorWallSelectionFrame";
  const mat = new MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    toneMapped: false,
  });
  const w = 0.78;
  const h = 1.02;
  const thick = 0.04;
  const depth = 0.014;
  const top = new Mesh(new BoxGeometry(w + thick, thick, depth), mat);
  top.position.set(0, h * 0.5, 0);
  const bottom = new Mesh(new BoxGeometry(w + thick, thick, depth), mat);
  bottom.position.set(0, -h * 0.5, 0);
  const left = new Mesh(new BoxGeometry(thick, h, depth), mat);
  left.position.set(-w * 0.5, 0, 0);
  const right = new Mesh(new BoxGeometry(thick, h, depth), mat);
  right.position.set(w * 0.5, 0, 0);
  for (const bar of [top, bottom, left, right]) {
    bar.renderOrder = 6;
    group.add(bar);
  }
  return group;
}
