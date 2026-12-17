import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBuildings, type BuildingDef } from "../src/sim/buildings.js";
import { resolveCircleMove } from "../src/view/collision.js";
import { crossedIntoDoor, doorWorld, footprintBlockers } from "../src/view/building-scene.js";

const catalogue = parseBuildings(
  JSON.parse(readFileSync(new URL("../src/content/buildings.json", import.meta.url), "utf8")),
);

function coop(): BuildingDef {
  const found = catalogue.find((entry) => entry.id === "coop");
  if (found === undefined) {
    throw new Error("coop");
  }
  return found;
}

describe("door approach", () => {
  it("lets a person-sized circle reach the inner trigger between the frames", () => {
    const def = coop();
    const anchor = { x: 16, y: 8 };
    const door = doorWorld(def, anchor);
    const colliders = footprintBlockers(def, anchor, true);
    let x = door.x;
    let z = door.z - 0.7;
    let entered = false;
    for (let step = 0; step < 80; step += 1) {
      const next = resolveCircleMove(x, z, 0, 0.05, 0.28, colliders);
      x = next.x;
      z = next.z;
      if (crossedIntoDoor(x, z, door)) {
        entered = true;
        break;
      }
    }
    expect(entered).toBe(true);
  });

  it("does not count a step beside the frame as walking in", () => {
    const door = doorWorld(coop(), { x: 16, y: 8 });
    expect(crossedIntoDoor(door.x + 0.5, door.z + 0.2, door)).toBe(false);
    expect(crossedIntoDoor(door.x, door.z - 0.2, door)).toBe(false);
  });
});
