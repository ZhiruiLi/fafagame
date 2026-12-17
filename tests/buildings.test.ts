import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  advanceOvernight,
  canPlace,
  doorCell,
  footprintCells,
  isUnlocked,
  parseBuildings,
  type BuildingDef,
  type BuildingKind,
} from "../src/sim/buildings.js";

const catalogue = parseBuildings(
  JSON.parse(readFileSync(new URL("../src/content/buildings.json", import.meta.url), "utf8")),
);

function def(id: BuildingKind): BuildingDef {
  const found = catalogue.find((entry) => entry.id === id);
  if (found === undefined) {
    throw new Error(id);
  }
  return found;
}

describe("building catalogue", () => {
  it("uses the approved prices, sizes, and durations", () => {
    expect(def("coop")).toMatchObject({ price: 400, buildDays: 2, width: 3, depth: 2 });
    expect(def("barn")).toMatchObject({ price: 800, buildDays: 3, width: 4, depth: 2 });
    expect(def("greenhouse")).toMatchObject({ price: 1500, buildDays: 4, width: 4, depth: 3 });
  });

  it("hides a building until its unlock is met", () => {
    expect(isUnlocked(def("coop"), 2, [])).toBe(false);
    expect(isUnlocked(def("coop"), 3, [])).toBe(true);
    expect(isUnlocked(def("barn"), 20, [])).toBe(false);
    expect(isUnlocked(def("barn"), 20, ["coop"])).toBe(true);
    expect(isUnlocked(def("greenhouse"), 14, [])).toBe(false);
    expect(isUnlocked(def("greenhouse"), 15, [])).toBe(true);
  });

  it("puts the door on the south edge", () => {
    expect(doorCell(def("coop"), { x: 10, y: 8 })).toEqual({ x: 11, y: 9 });
    expect(doorCell(def("barn"), { x: 10, y: 8 })).toEqual({ x: 11, y: 9 });
    expect(doorCell(def("greenhouse"), { x: 10, y: 8 })).toEqual({ x: 11, y: 10 });
    expect(footprintCells(def("coop"), { x: 10, y: 8 })).toHaveLength(6);
  });

  it("rejects occupied ground and a blocked door front", () => {
    const coop = def("coop");
    const open = (): boolean => true;
    const frontOpen = (): boolean => true;
    expect(canPlace(coop, { x: 10, y: 8 }, [{ x: 10, y: 8 }], open, frontOpen)).toBe(false);
    expect(canPlace(coop, { x: 10, y: 8 }, [], () => false, frontOpen)).toBe(false);
    expect(canPlace(coop, { x: 10, y: 8 }, [], open, () => false)).toBe(false);
    expect(canPlace(coop, { x: 10, y: 8 }, [], open, frontOpen)).toBe(true);
  });

  it("starts the site the next morning and finishes after the configured days", () => {
    const days = def("coop").buildDays;
    const site = advanceOvernight({ stage: "ordered", daysRemaining: 0 }, days);
    expect(site).toEqual({ stage: "construction", daysRemaining: 2 });
    const second = advanceOvernight(site, days);
    expect(second).toEqual({ stage: "construction", daysRemaining: 1 });
    const done = advanceOvernight(second, days);
    expect(done).toEqual({ stage: "built", daysRemaining: 0 });
    expect(advanceOvernight(done, days)).toEqual(done);
  });
});
