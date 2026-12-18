import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBuildings, type BuildingDef, type BuildingKind } from "../src/sim/buildings.js";
import { FISHING_CELL, MAP_WIDTH, mapTerrain } from "../src/sim/island-map.js";
import { Terrain } from "../src/sim/types.js";
import { resolveCircleMove } from "../src/view/collision.js";
import {
  crossedIntoDoor,
  doorOutsidePoint,
  doorWorld,
  footprintBlockers,
  singleDepthBackWall,
  standingInDoor,
} from "../src/view/building-scene.js";
import { clampOutdoorCameraFocus } from "../src/view/forest-details.js";
import { createWaterMaterial } from "../src/view/shaders.js";

const catalogue = parseBuildings(
  JSON.parse(readFileSync(new URL("../src/content/buildings.json", import.meta.url), "utf8")),
);

function building(kind: BuildingKind): BuildingDef {
  const found = catalogue.find((entry) => entry.id === kind);
  if (found === undefined) {
    throw new Error(kind);
  }
  return found;
}

describe("door approach", () => {
  it("lets a person-sized circle reach the inner trigger between the frames", () => {
    const def = building("coop");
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
    const door = doorWorld(building("coop"), { x: 16, y: 8 });
    expect(crossedIntoDoor(door.x + 0.5, door.z + 0.2, door)).toBe(false);
    expect(crossedIntoDoor(door.x, door.z - 0.2, door)).toBe(false);
  });

  it("places single-depth tent back wall on the north side and allows smooth south entry/exit", () => {
    const tent = building("tent");
    const anchor = { x: 4, y: 6 };
    const door = doorWorld(tent, anchor);
    const backWall = singleDepthBackWall(door);

    expect(backWall.minZ).toBeLessThan(door.z);
    expect(backWall.maxZ).toBeLessThan(door.z);
    expect((backWall.minZ + backWall.maxZ) / 2).toBeCloseTo(door.z - 0.5, 5);

    const colliders = [...footprintBlockers(tent, anchor, true), backWall];

    // Walking northward (-z) from south outside the tent enters smoothly.
    const outside = doorOutsidePoint(tent, anchor);
    expect(outside.x).toBeCloseTo(door.x, 5);
    expect(outside.z).toBeCloseTo(door.z + 1, 5);
    expect(standingInDoor(outside.x, outside.z, door)).toBe(false);
    expect(crossedIntoDoor(outside.x, outside.z, door, true)).toBe(false);

    // Exiting outside does not overlap any tent collider.
    const nudged = resolveCircleMove(outside.x, outside.z, 0, 0, 0.28, colliders);
    expect(nudged.x).toBeCloseTo(outside.x, 5);
    expect(nudged.z).toBeCloseTo(outside.z, 5);

    let x = outside.x;
    let z = outside.z;
    let enteredFromSouth = false;
    for (let step = 0; step < 80; step += 1) {
      const next = resolveCircleMove(x, z, 0, -0.05, 0.28, colliders);
      x = next.x;
      z = next.z;
      if (crossedIntoDoor(x, z, door, true)) {
        enteredFromSouth = true;
        break;
      }
    }
    expect(enteredFromSouth).toBe(true);

    // Approaching southward (+z) from behind the tent is blocked by the north back wall.
    let northX = door.x;
    let northZ = door.z - 1;
    let enteredFromNorth = false;
    for (let step = 0; step < 80; step += 1) {
      const next = resolveCircleMove(northX, northZ, 0, 0.05, 0.28, colliders);
      northX = next.x;
      northZ = next.z;
      if (crossedIntoDoor(northX, northZ, door, true)) {
        enteredFromNorth = true;
        break;
      }
    }
    expect(enteredFromNorth).toBe(false);
    expect(northZ).toBeLessThan(backWall.minZ);
  });

  it("keeps upgraded house outside point consistent with multi-depth buildings", () => {
    const house = building("house");
    const anchor = { x: 4, y: 12 };
    const door = doorWorld(house, anchor);
    const outside = doorOutsidePoint(house, anchor);
    expect(outside.x).toBeCloseTo(door.x, 5);
    expect(outside.z).toBeCloseTo(door.z - 1, 5);
  });
});

describe("playtest environment polish", () => {
  it("keeps sea rows y=0..2 free of trees across the full map width", () => {
    for (let y = 0; y <= 2; y += 1) {
      for (let x = 0; x < MAP_WIDTH; x += 1) {
        const expected =
          x === FISHING_CELL.x && y === FISHING_CELL.y ? Terrain.Fishing : Terrain.Water;
        expect(mapTerrain(x, y)).toBe(expected);
      }
    }
  });

  it("exposes uShoreZ and transparency on the water shader material", () => {
    const mat = createWaterMaterial(20.0);
    expect(mat.transparent).toBe(true);
    expect(mat.depthWrite).toBe(false);
    expect(mat.uniforms["uShoreZ"]?.value).toBe(20.0);
    expect(mat.fragmentShader).toContain("uniform float uShoreZ");
    expect(mat.fragmentShader).not.toContain("float shore = 13.0");
  });

  it("clamps outdoor camera focus dynamically around the island edges at 16:9", () => {
    const pitchRad = (-40 * Math.PI) / 180;
    const halfH = 4.5;
    const halfW = halfH * (16 / 9);
    const nw = clampOutdoorCameraFocus(0, 0, halfW, halfH, pitchRad, 0.55);
    const se = clampOutdoorCameraFocus(28, 23, halfW, halfH, pitchRad, 0.55);

    expect(nw.x).toBeCloseTo(8.0, 2);
    expect(se.x).toBeCloseTo(20.0, 2);
    expect(nw.z).toBeCloseTo(5.5, 1);
    expect(se.z).toBeCloseTo(17.5, 1);

    // Ultrawide viewports center horizontally on the island midpoint.
    const ultrawide = clampOutdoorCameraFocus(2, 10, 16, halfH, pitchRad, 0.55);
    expect(ultrawide.x).toBeCloseTo(14.0, 2);
  });
});
