import { Group, Vector3, type Object3D } from "three";
import { replaceInteriorExitWithCutaway } from "./building-scene.js";
import { boxFromCenter, type BoxCollider2D } from "./collision.js";

export class TentInterior {
  public static readonly origin = new Vector3(80, 0, 8);

  public readonly root = new Group();
  public readonly spawn: Vector3;
  public readonly bedStand: Vector3;
  public readonly exitPoint: Vector3;
  public readonly colliders: readonly BoxCollider2D[];

  constructor(model: Object3D) {
    replaceInteriorExitWithCutaway(model);
    this.root.name = "TentInterior";
    this.root.position.copy(TentInterior.origin);
    this.root.visible = false;

    this.root.add(model);

    const ox = TentInterior.origin.x;
    const oz = TentInterior.origin.z;
    this.colliders = [
      boxFromCenter(ox + 0, oz - 1.75, 4.4, 0.14),
      boxFromCenter(ox - 2.15, oz + 0, 0.14, 3.6),
      boxFromCenter(ox + 2.15, oz + 0, 0.14, 3.6),
      boxFromCenter(ox - 1.45, oz + 1.75, 1.4, 0.14),
      boxFromCenter(ox + 1.45, oz + 1.75, 1.4, 0.14),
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
