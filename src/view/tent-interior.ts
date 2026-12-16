import { Group, Vector3 } from "three";
import { addClayBox } from "./clay-kit.js";
import { boxFromCenter, type BoxCollider2D } from "./collision.js";
import { PALETTE } from "./palette.js";

export class TentInterior {
  public static readonly origin = new Vector3(80, 0, 8);

  public readonly root = new Group();
  public readonly spawn: Vector3;
  public readonly bedStand: Vector3;
  public readonly exitPoint: Vector3;
  public readonly colliders: readonly BoxCollider2D[];

  constructor() {
    this.root.name = "TentInterior";
    this.root.position.copy(TentInterior.origin);
    this.root.visible = false;

    addClayBox(this.root, { x: 4.4, y: 0.08, z: 3.6 }, PALETTE.sand, { x: 0, y: 0.04, z: 0 });
    addClayBox(this.root, { x: 4.4, y: 1.7, z: 0.14 }, PALETTE.sail, { x: 0, y: 0.9, z: -1.75 });
    addClayBox(this.root, { x: 0.14, y: 1.7, z: 3.6 }, PALETTE.sail, { x: -2.15, y: 0.9, z: 0 });
    addClayBox(this.root, { x: 0.14, y: 1.7, z: 3.6 }, PALETTE.sail, { x: 2.15, y: 0.9, z: 0 });
    addClayBox(this.root, { x: 1.4, y: 1.7, z: 0.14 }, PALETTE.sail, { x: -1.45, y: 0.9, z: 1.75 });
    addClayBox(this.root, { x: 1.4, y: 1.7, z: 0.14 }, PALETTE.sail, { x: 1.45, y: 0.9, z: 1.75 });
    addClayBox(this.root, { x: 1.35, y: 0.28, z: 0.75 }, PALETTE.clay, { x: 0, y: 0.22, z: -1.05 });
    addClayBox(this.root, { x: 1.2, y: 0.08, z: 0.58 }, PALETTE.sail, { x: 0, y: 0.4, z: -1.05 });
    addClayBox(this.root, { x: 0.7, y: 0.05, z: 0.7 }, PALETTE.dirt, { x: 0, y: 0.1, z: 1.15 });

    const ox = TentInterior.origin.x;
    const oz = TentInterior.origin.z;
    this.colliders = [
      boxFromCenter(ox + 0, oz - 1.75, 4.4, 0.14),
      boxFromCenter(ox - 2.15, oz + 0, 0.14, 3.6),
      boxFromCenter(ox + 2.15, oz + 0, 0.14, 3.6),
      boxFromCenter(ox - 1.45, oz + 1.75, 1.4, 0.14),
      boxFromCenter(ox + 1.45, oz + 1.75, 1.4, 0.14),
      boxFromCenter(ox + 0, oz + 1.75, 1.5, 0.14),
    ];

    this.bedStand = TentInterior.origin.clone().add(new Vector3(0, 0, -0.7));
    this.exitPoint = TentInterior.origin.clone().add(new Vector3(0, 0, 1.15));
    this.spawn = TentInterior.origin.clone().add(new Vector3(0, 0, 0.35));
  }

  public static near(player: Vector3, point: Vector3): boolean {
    const dx = player.x - point.x;
    const dz = player.z - point.z;
    return dx * dx + dz * dz < 0.75 * 0.75;
  }
}
