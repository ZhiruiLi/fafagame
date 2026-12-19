import balanceRaw from "./balance.json";
import buildingsRaw from "./buildings.json";
import caveLayer1Raw from "./cave-layer-1.json";
import caveLayer2Raw from "./cave-layer-2.json";
import caveMonstersRaw from "./cave-monsters.json";
import cavePaintedDoorsRaw from "./cave-painted-doors.json";
import caveTradesRaw from "./cave-trades.json";
import dialoguesRaw from "./dialogues.json";
import driftRelicsRaw from "./drift-relics.json";
import interiorsRaw from "./interiors.json";
import itemsRaw from "./items.json";
import merchantContextDialoguesRaw from "./merchant-context-dialogues.json";
import relicDiscoveriesRaw from "./relic-discoveries.json";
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
    caveLayer2: caveLayer2Raw,
    caveMonsters: caveMonstersRaw,
    cavePaintedDoors: cavePaintedDoorsRaw,
    caveTrades: caveTradesRaw,
    driftRelics: driftRelicsRaw,
    relicDiscoveries: relicDiscoveriesRaw,
    merchantContextDialogues: merchantContextDialoguesRaw,
  });
}
