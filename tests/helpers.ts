import { loadDefaultContent } from "../src/content/index.js";
import { SimWorld, type SaveStorage } from "../src/sim/index.js";

export class MemorySaveStorage implements SaveStorage {
  private payload: string | null = null;
  public failWrites = false;

  constructor(initial: string | null = null) {
    this.payload = initial;
  }

  public read(): string | null {
    return this.payload;
  }

  public write(data: string): boolean {
    if (this.failWrites) {
      return false;
    }
    this.payload = data;
    return true;
  }

  public remove(): boolean {
    this.payload = null;
    return true;
  }
}

export function createFreshWorld(storage: SaveStorage | null = null): SimWorld {
  return SimWorld.createNew(loadDefaultContent(), storage);
}

export function finishOpening(world: SimWorld): void {
  const opening = world.takeAutoDialogue();
  if (opening === null) {
    throw new Error("Expected opening dialogue to be pending.");
  }
  if (!world.completeAutoDialogue(opening.id)) {
    throw new Error("Failed to complete opening dialogue.");
  }
}

export function createOpenedWorld(storage: SaveStorage | null = null): SimWorld {
  const world = createFreshWorld(storage);
  world.syncPose({ x: 7.5, z: 8.5, yaw: 0 });
  finishOpening(world);
  return world;
}

export function slotOf(world: SimWorld, id: string): number {
  for (let i = 0; i < world.bag.capacity; i += 1) {
    if (world.bag.slot(i)?.id === id) {
      return i;
    }
  }
  return -1;
}
