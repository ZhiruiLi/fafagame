import balanceRaw from "./balance.json";
import buildingsRaw from "./buildings.json";
import caveLayer1Raw from "./cave-layer-1.json";
import caveMonstersRaw from "./cave-monsters.json";
import caveTradesRaw from "./cave-trades.json";
import dialoguesRaw from "./dialogues.json";
import interiorsRaw from "./interiors.json";
import itemsRaw from "./items.json";
import rocksRaw from "./rocks.json";
import shopOffersRaw from "./shop-offers.json";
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
    rocks: rocksRaw,
    shopOffers: shopOffersRaw,
    caveLayer1: caveLayer1Raw,
    caveMonsters: caveMonstersRaw,
    caveTrades: caveTradesRaw,
  });
}
