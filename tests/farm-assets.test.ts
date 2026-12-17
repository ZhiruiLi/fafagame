import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import items from "../src/content/items.json";
import { loadDefaultContent } from "../src/content/index.js";
import { isItemImageKey } from "../src/view/asset-cache.js";
import { iconToImageKey, resolveItemIcon } from "../src/view/ui/ui-icon.js";

const assets = new URL("../public/assets/", import.meta.url);

function checkModel(path: string): void {
  const file = readFileSync(new URL(`models/${path}.glb`, assets));
  expect(file.toString("ascii", 0, 4), path).toBe("glTF");
  expect(file.readUInt32LE(4), path).toBe(2);
  expect(file.readUInt32LE(8), path).toBe(file.length);
}

describe("farm assets", () => {
  it("ships every growing day, including the planting and harvest days", () => {
    for (const { id, growthDays } of items.crops) {
      if (id === "taro") continue; // The original five taro files have named stages.
      for (let day = 0; day <= growthDays; day += 1) {
        checkModel(`crops/crop-${id.replaceAll("_", "-")}-s${String(day)}`);
      }
    }
  });

  it("resolves dedicated item icons to 256px RGBA images, not LFS pointers", () => {
    for (const { icon } of items.items) {
      if (!icon.startsWith("item-")) continue;
      const key = iconToImageKey(resolveItemIcon(icon));
      expect(isItemImageKey(key), icon).toBe(true);
      const bytes = readFileSync(new URL(`icons/items/icon-${key}.png`, assets));
      expect(bytes.readUInt32BE(0), key).toBe(0x89504e47);
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[24], bytes[25]], key).toEqual([
        256, 256, 8, 6,
      ]);
    }
  });

  it("includes a matching shell and interior for each approved building", () => {
    for (const def of loadDefaultContent().buildings) {
      if (def.id === "tent" || def.id === "house") {
        continue;
      }
      checkModel(`props/prop-${def.id}-tall`);
      checkModel(`props/prop-interior-${def.id}`);
    }
    checkModel("props/prop-tent-tall");
    checkModel("props/prop-interior-tent");
    checkModel("props/prop-build-sign-rope");
    checkModel("props/prop-build-site");
    checkModel("props/prop-ghost-blueprint");
  });
});
