import { describe, expect, it } from "vitest";
import {
  advanceAnimals,
  dayOfSeason,
  daysUntilNextMerchant,
  isMerchantDay,
  qualityPrice,
  seasonOf,
  sprinklerOffsets,
  toolFootprint,
  type BarnAnimal,
} from "../src/sim/farm-rules.js";

function chicken(overrides: Partial<BarnAnimal> = {}): BarnAnimal {
  return {
    id: "animal-1",
    kind: "chicken",
    home: "coop",
    friendship: 0,
    mood: 200,
    ageDays: 2,
    daysSinceProduce: 0,
    pettedToday: true,
    productId: null,
    productQuality: "normal",
    ...overrides,
  };
}

describe("stardew farm rules", () => {
  it("visits on Monday, Wednesday, and Friday", () => {
    expect(isMerchantDay(1)).toBe(false);
    expect(isMerchantDay(2)).toBe(true);
    expect(isMerchantDay(4)).toBe(true);
    expect(isMerchantDay(6)).toBe(true);
    expect(isMerchantDay(8)).toBe(false);
    expect(isMerchantDay(9)).toBe(true);
    expect(daysUntilNextMerchant(1)).toBe(1);
    expect(daysUntilNextMerchant(2)).toBe(2);
    expect(daysUntilNextMerchant(6)).toBe(3);
    expect(daysUntilNextMerchant(7)).toBe(2);
  });

  it("splits the year into four 28-day seasons", () => {
    expect(seasonOf(1)).toBe("spring");
    expect(dayOfSeason(28)).toBe(28);
    expect(seasonOf(29)).toBe("summer");
    expect(dayOfSeason(29)).toBe(1);
    expect(seasonOf(57)).toBe("fall");
    expect(seasonOf(85)).toBe("winter");
    expect(seasonOf(113)).toBe("spring");
  });

  it("builds tool footprints and sprinkler rings", () => {
    expect(toolFootprint({ x: 2, y: 2 }, { x: 1, y: 0 }, "line3")).toHaveLength(3);
    expect(sprinklerOffsets("basic")).toHaveLength(4);
    expect(sprinklerOffsets("quality")).toHaveLength(8);
    expect(sprinklerOffsets("iridium")).toHaveLength(24);
  });

  it("truncates quality sell prices", () => {
    expect(qualityPrice(50, "normal")).toBe(50);
    expect(qualityPrice(50, "silver")).toBe(62);
    expect(qualityPrice(50, "gold")).toBe(75);
    expect(qualityPrice(50, "iridium")).toBe(100);
  });

  it("lets a fed chicken lay a normal egg on the third morning", () => {
    const first = advanceAnimals(
      [chicken({ ageDays: 0, mood: 128 })],
      { coop: 3, barn: 0 },
      () => 0,
    );
    const second = advanceAnimals(first.animals, first.hay, () => 0);
    const third = advanceAnimals(second.animals, second.hay, () => 0);
    expect(third.animals[0]?.productId).toBe("egg");
    expect(third.animals[0]?.productQuality).toBe("normal");
    expect(third.hay["coop"]).toBe(0);
  });

  it("gives an unfed animal nothing to collect", () => {
    const step = advanceAnimals([chicken()], { coop: 0, barn: 0 }, () => 0);
    expect(step.animals[0]?.productId).toBeNull();
    expect(step.animals[0]?.friendship).toBe(0);
  });

  it("requires friendship 200 before a deluxe product", () => {
    const low = advanceAnimals(
      [chicken({ friendship: 199, mood: 255, ageDays: 3 })],
      { coop: 1, barn: 0 },
      () => 0,
    );
    expect(low.animals[0]?.productId).toBe("egg");
    const high = advanceAnimals(
      [chicken({ friendship: 200, mood: 255, ageDays: 3 })],
      { coop: 1, barn: 0 },
      () => 0,
    );
    expect(high.animals[0]?.productId).toBe("large_egg");
  });
});
