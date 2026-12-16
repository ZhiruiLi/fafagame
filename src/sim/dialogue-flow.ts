import {
  isRecord,
  readArray,
  readInt,
  readString,
  readStringArray,
  requireString,
} from "./json-guard.js";
import { RodGiftState } from "./types.js";

export const OPENING_DIALOGUE_ID = "opening";
export const ROD_DIALOGUE_ID = "rod";
export const HINT_TILL_DIALOGUE_ID = "hint_till";
export const HINT_PLANT_DIALOGUE_ID = "hint_plant";
export const HINT_WATER_DIALOGUE_ID = "hint_water";
export const REST_DIALOGUE_ID = "rest";
export const SHOP_DIALOGUE_ID = "shop";

const REQUIRED_DIALOGUE_IDS = [
  OPENING_DIALOGUE_ID,
  HINT_TILL_DIALOGUE_ID,
  HINT_PLANT_DIALOGUE_ID,
  HINT_WATER_DIALOGUE_ID,
  ROD_DIALOGUE_ID,
  REST_DIALOGUE_ID,
  SHOP_DIALOGUE_ID,
] as const;

export interface ShopOffer {
  readonly itemId: string;
  readonly price: number;
}

export interface AutoDialogue {
  readonly id: string;
  readonly lines: readonly string[];
}

export interface DialogueAction {
  readonly type: string;
  readonly id: string;
  readonly count: number;
}

export interface DialogueScript {
  readonly id: string;
  readonly lines: readonly string[];
  readonly onComplete: readonly DialogueAction[];
}

export class DialogueBook {
  public static readonly empty = new DialogueBook(new Map());
  private readonly byId: ReadonlyMap<string, DialogueScript>;

  private constructor(byId: ReadonlyMap<string, DialogueScript>) {
    this.byId = byId;
  }

  public find(id: string): DialogueScript {
    return (
      this.byId.get(id) ?? {
        id,
        lines: [],
        onComplete: [],
      }
    );
  }

  public static parse(raw: unknown): DialogueBook {
    if (!isRecord(raw)) {
      throw new Error("Invalid dialogues.json root.");
    }
    const entries = readArray(raw, "dialogues", "dialogues.json");
    const map = new Map<string, DialogueScript>();
    for (const entry of entries) {
      if (!isRecord(entry)) {
        throw new Error("Dialogue entry must be an object.");
      }
      const id = requireString(entry, "id", "dialogue entry");
      const lines = readStringArray(entry, "lines");
      const rawActions =
        entry["onComplete"] !== undefined ? readArray(entry, "onComplete", `dialogue '${id}'`) : [];
      const onComplete: DialogueAction[] = rawActions.map((act) => {
        if (!isRecord(act)) {
          throw new Error(`Dialogue action in '${id}' must be an object.`);
        }
        return {
          type: readString(act, "type"),
          id: readString(act, "id"),
          count: readInt(act, "count"),
        };
      });
      map.set(id, { id, lines, onComplete });
    }

    for (const requiredId of REQUIRED_DIALOGUE_IDS) {
      if (!map.has(requiredId)) {
        throw new Error(`Missing required dialogue '${requiredId}'.`);
      }
    }

    return new DialogueBook(map);
  }
}

export function parseRodGiftState(value: string | null | undefined): RodGiftState {
  switch (value ?? "") {
    case "ready":
      return RodGiftState.Ready;
    case "waitMerchant":
      return RodGiftState.WaitMerchant;
    case "waitSlot":
      return RodGiftState.WaitSlot;
    case "delivered":
      return RodGiftState.Delivered;
    default:
      return RodGiftState.Inactive;
  }
}

export function writeRodGiftState(state: RodGiftState): string {
  switch (state) {
    case RodGiftState.Ready:
      return "ready";
    case RodGiftState.WaitMerchant:
      return "waitMerchant";
    case RodGiftState.WaitSlot:
      return "waitSlot";
    case RodGiftState.Delivered:
      return "delivered";
    case RodGiftState.Inactive:
      return "inactive";
  }
}
