import balanceRaw from "./balance.json";
import buildingsRaw from "./buildings.json";
import dialoguesRaw from "./dialogues.json";
import interiorsRaw from "./interiors.json";
import itemsRaw from "./items.json";
import stringsRaw from "./strings.zh.json";
import { createContentBundle, type ContentBundle } from "../sim/index.js";

export function loadDefaultContent(): ContentBundle {
  return createContentBundle({
    balance: balanceRaw,
    strings: stringsRaw,
    items: itemsRaw,
    dialogues: dialoguesRaw,
    buildings: buildingsRaw,
    interiors: interiorsRaw,
  });
}
