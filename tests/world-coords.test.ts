import { Box3, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { SimWorld } from "../src/sim/index.js";
import {
  cellCenter,
  chebyshev,
  facingCell,
  inMap,
  inReach,
  interiorGridPoint,
  simToWorld,
  worldToCell,
  worldToSim,
  yawTowardCell,
} from "../src/view/world-coords.js";

describe("world-coords", () => {
  it("converts between sim coordinates, world coordinates, and grid cells round-trip", () => {
    const worldPos = simToWorld(12.25, 7.5);
    expect(worldPos.x).toBeCloseTo(12.25, 5);
    expect(worldPos.y).toBe(0);
    expect(worldPos.z).toBeCloseTo(SimWorld.height - 7.5, 5);

    const back = worldToSim(worldPos.x, worldPos.z);
    expect(back.x).toBeCloseTo(12.25, 5);
    expect(back.z).toBeCloseTo(7.5, 5);

    const center = cellCenter({ x: 5, y: 9 });
    expect(worldToCell(center.x, center.z)).toEqual({ x: 5, y: 9 });
  });

  it("computes reach, map bounds, facing cell, and yaw toward cell", () => {
    expect(chebyshev({ x: 4, y: 6 }, { x: 5, y: 7 })).toBe(1);
    expect(inReach({ x: 4, y: 6 }, { x: 5, y: 7 })).toBe(true);
    expect(inReach({ x: 4, y: 6 }, { x: 6, y: 6 })).toBe(false);

    expect(inMap({ x: 0, y: 0 })).toBe(true);
    expect(inMap({ x: SimWorld.width - 1, y: SimWorld.height - 1 })).toBe(true);
    expect(inMap({ x: -1, y: 0 })).toBe(false);
    expect(inMap({ x: SimWorld.width, y: 0 })).toBe(false);

    expect(facingCell({ x: 10, y: 10 }, 0)).toEqual({ x: 10, y: 9 });
    expect(facingCell({ x: 10, y: 10 }, Math.PI)).toEqual({ x: 10, y: 11 });
    expect(facingCell({ x: 10, y: 10 }, Math.PI / 2)).toEqual({ x: 11, y: 10 });

    const center = cellCenter({ x: 10, y: 10 });
    expect(yawTowardCell(center.x, center.z, { x: 10, y: 10 })).toBeNull();
    expect(yawTowardCell(center.x, center.z, { x: 11, y: 10 })).toBeCloseTo(Math.PI / 2, 5);
  });

  it("maps interior grid cells onto room bounding boxes", () => {
    const bounds = new Box3(new Vector3(10, 0, 20), new Vector3(14, 2, 24));
    const point = interiorGridPoint(bounds, { id: "tent", width: 4, depth: 4, absent: [] }, 0, 0);
    expect(point.x).toBeCloseTo(10.5, 5);
    expect(point.y).toBe(0);
    expect(point.z).toBeCloseTo(23.5, 5);
  });
});
