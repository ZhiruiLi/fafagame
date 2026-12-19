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
  sameCell,
  type BuildingKind,
  type Cell,
  type ContentBundle,
} from "../sim/index.js";
import { placeStretch, tintGhost } from "./building-scene.js";
import { CAVE_ORIGIN } from "./cave-area-adapter.js";
import { PropFactory } from "./props.js";
import { setClayColor } from "./shaders.js";
import type { ResolvedTarget } from "./target-resolver.js";
import { TentInterior } from "./tent-interior.js";
import { UI_COLORS } from "./ui/ui-theme.js";
import type { WorldBadgeSpec } from "./ui/world-indicator-layer.js";
import { cellCenter } from "./world-coords.js";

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
  readonly editCursorCell: Cell | null;
  readonly playerPos: Vector3;
  readonly resolvedTarget: ResolvedTarget | null;
  readonly homeBed: Vector3;
  readonly homeExit: Vector3;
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
      const resolved = state.resolvedTarget;
      const target = resolved?.caveTarget ?? null;

      if (resolved === null || resolved.highlight === "none" || target === null) {
        this.selectionFrame.visible = false;
        this.doorSelectionFrame.visible = false;
        return;
      }
      const pulse = 1 + Math.sin(nowSec * 6.25) * 0.03;
      if (target.kind === "paintedDoor") {
        this.selectionFrame.visible = false;
        this.doorSelectionFrame.visible = true;
        this.doorSelectionFrame.scale.set(pulse, pulse, 1);
        this.doorSelectionFrame.position.set(
          CAVE_ORIGIN.x + target.cell.x + 0.5,
          0.56,
          CAVE_ORIGIN.z + target.cell.y + 1.0 + 0.018,
        );
        if (resolved.label.length > 0) {
          const front = target.frontCell ?? { x: target.cell.x, y: target.cell.y + 1 };
          this.badges.push({
            id: "cave-target",
            worldPos: new Vector3(
              CAVE_ORIGIN.x + front.x + 0.5,
              1.18,
              CAVE_ORIGIN.z + front.y + 0.25,
            ),
            text: resolved.label,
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
      if (resolved.label.length > 0) {
        this.badges.push({
          id: "cave-target",
          worldPos: worldPos.clone().add(new Vector3(0, 0.55, 0)),
          text: resolved.label,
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

    if (state.editMode && !state.blocking && state.editCursorCell !== null) {
      const pulse = 1 + Math.sin(nowSec * 6.25) * 0.03;
      const center = cellCenter(state.editCursorCell);
      this.selectionFrame.visible = true;
      this.selectionFrame.scale.set(pulse, 1, pulse);
      this.selectionFrame.position.set(center.x, 0.09, center.z);
      setClayColor(this.selectionMat, "#FFE57F");
      return;
    }

    if (state.blocking || state.fishing || state.placementActive || state.editMode) {
      this.selectionFrame.visible = false;
      return;
    }

    const resolved = state.resolvedTarget;
    if (resolved === null || resolved.highlight === "none") {
      this.selectionFrame.visible = false;
      return;
    }

    const cell = resolved.cell;
    this.selectionFrame.visible = true;
    const pulse = 1 + Math.sin(nowSec * 6.25) * 0.03;
    this.selectionFrame.scale.set(pulse, 1, pulse);
    const center = cellCenter(cell);
    this.selectionFrame.position.set(center.x, world.isTilled(cell) ? 0.136 : 0.075, center.z);

    if (resolved.highlight === "outOfReach") {
      setClayColor(this.selectionMat, "#E08363");
      return;
    }

    setClayColor(this.selectionMat, resolved.highlight === "warm" ? "#FFE57F" : "#FFF6E8");
    if (resolved.actionable && resolved.label.length > 0) {
      const yOffset = sameCell(cell, SimWorld.boatCell) ? 1.65 : world.hasCrop(cell) ? 0.75 : 0.48;
      this.badges.push({
        id: "target",
        worldPos: cellCenter(cell).add(new Vector3(0, yOffset, 0)),
        text: resolved.label,
        accent: UI_COLORS.terracotta,
        icon: null,
        keyHint: null,
        pulse: false,
        darkBg: true,
      });
    }
  }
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
