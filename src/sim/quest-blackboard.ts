import {
  HINT_PLANT_DIALOGUE_ID,
  HINT_TILL_DIALOGUE_ID,
  HINT_WATER_DIALOGUE_ID,
  OPENING_DIALOGUE_ID,
  REST_DIALOGUE_ID,
  ROD_DIALOGUE_ID,
  SHOP_DIALOGUE_ID,
  type AutoDialogue,
  type DialogueScript,
} from "./dialogue-flow.js";
import { BOAT_CELL } from "./island-map.js";
import { CommandResult, RejectReason, RodGiftState, sameCell, type Cell } from "./types.js";
import type { WorldContext } from "./world-state.js";

export enum FarmStep {
  Till,
  Plant,
  Water,
}

function script(ctx: WorldContext, id: string): AutoDialogue {
  const entry: DialogueScript = ctx.content.dialogues.find(id);
  return { id: entry.id, lines: entry.lines };
}

export function takeAutoDialogue(ctx: WorldContext): AutoDialogue | null {
  if (ctx.state.replayOpening || !ctx.state.openingSeen) {
    return script(ctx, OPENING_DIALOGUE_ID);
  }
  return null;
}

export function completeAutoDialogue(ctx: WorldContext, id: string): boolean {
  const pending = takeAutoDialogue(ctx);
  if (pending?.id !== id) {
    return false;
  }
  if (id === OPENING_DIALOGUE_ID) {
    if (ctx.state.replayOpening) {
      ctx.state.replayOpening = false;
      ctx.touch();
      return true;
    }
    for (const action of ctx.content.dialogues.find(OPENING_DIALOGUE_ID).onComplete) {
      if (action.type === "give" && action.count > 0) {
        ctx.give(action.id, action.count);
      }
    }
    ctx.state.openingSeen = true;
    ctx.touch();
    return true;
  }
  return false;
}

function isCarryingAnyRelic(ctx: WorldContext): boolean {
  const inv = ctx.state.inventory;
  for (let i = 0; i < inv.capacity; i += 1) {
    const slot = inv.slot(i);
    if (slot !== null && (slot.id.startsWith("relic_") || slot.id.startsWith("drift_"))) {
      return true;
    }
  }
  return false;
}

function selectMerchantContextDialogue(ctx: WorldContext): AutoDialogue | null {
  if (!ctx.merchantPresent() || ctx.state.merchantContextLineDay === ctx.state.day) {
    return null;
  }
  const seen = new Set(ctx.state.seenContextualDialogues);
  const allDefs = ctx.content.merchantContextDialogues;
  const carryingRelic = isCarryingAnyRelic(ctx);

  const eligible = allDefs.filter((def) => {
    if (seen.has(def.id)) {
      return false;
    }
    if (def.requiresCaveReturnedOnce === true && !ctx.state.caveReturnedOnce) {
      return false;
    }
    if (def.requiresCaveLayer2ReturnedOnce === true && !ctx.state.caveLayer2ReturnedOnce) {
      return false;
    }
    if (def.requiresCarryingAnyRelic === true && !carryingRelic) {
      return false;
    }
    if (def.requiresPreviousInTierSeen === true) {
      const prevUnseen = allDefs.some(
        (other) => other.tier === def.tier && other.order < def.order && !seen.has(other.id),
      );
      if (prevUnseen) {
        return false;
      }
    }
    return ctx.content.dialogues.find(def.id).lines.length > 0;
  });

  if (eligible.length === 0) {
    return null;
  }
  eligible.sort((a, b) => (a.tier !== b.tier ? a.tier - b.tier : a.order - b.order));
  const chosen = eligible[0];
  if (chosen === undefined) {
    return null;
  }
  const entry = ctx.content.dialogues.find(chosen.id);
  return { id: entry.id, lines: entry.lines };
}

export function selectMerchantTalk(ctx: WorldContext): AutoDialogue {
  if (ctx.state.rodGift !== RodGiftState.Delivered) {
    if (!ctx.state.questTill) return script(ctx, HINT_TILL_DIALOGUE_ID);
    if (!ctx.state.questPlant) return script(ctx, HINT_PLANT_DIALOGUE_ID);
    if (!ctx.state.questWater) return script(ctx, HINT_WATER_DIALOGUE_ID);
    return script(ctx, ROD_DIALOGUE_ID);
  }
  if (!ctx.state.restTold) {
    return script(ctx, REST_DIALOGUE_ID);
  }
  const contextual = selectMerchantContextDialogue(ctx);
  if (contextual !== null) {
    return contextual;
  }
  return script(ctx, SHOP_DIALOGUE_ID);
}

export function completeMerchantTalk(ctx: WorldContext, id: string): boolean {
  const pending = selectMerchantTalk(ctx);
  if (pending.id !== id) {
    return false;
  }
  if (id === ROD_DIALOGUE_ID) {
    if (ctx.state.inventory.count("fishing_rod") === 0 && !ctx.give("fishing_rod", 1)) {
      return false;
    }
    ctx.state.rodGift = RodGiftState.Delivered;
    ctx.touch();
    return true;
  }
  if (id === REST_DIALOGUE_ID) {
    ctx.state.restTold = true;
    ctx.touch();
    return true;
  }
  if (ctx.content.merchantContextDialogues.some((entry) => entry.id === id)) {
    if (!ctx.state.seenContextualDialogues.includes(id)) {
      ctx.state.seenContextualDialogues.push(id);
    }
    ctx.state.merchantContextLineDay = ctx.state.day;
    ctx.touch();
    return true;
  }
  ctx.touch();
  return true;
}

export function talk(ctx: WorldContext, cell: Cell): CommandResult {
  if (ctx.state.isFishing) {
    return ctx.reject(RejectReason.AlreadyFishing);
  }
  if (!sameCell(cell, BOAT_CELL) || !ctx.inReach(cell)) {
    return ctx.reject(RejectReason.BadCell);
  }
  if (!ctx.merchantPresent()) {
    return ctx.reject(RejectReason.MerchantAbsent);
  }
  const chosen = selectMerchantTalk(ctx);
  ctx.touch();
  ctx.state.lastReject = RejectReason.None;
  const isContext = ctx.content.merchantContextDialogues.some((entry) => entry.id === chosen.id);
  const openShop = chosen.id === SHOP_DIALOGUE_ID || isContext;
  return CommandResult.success(chosen.lines).withTalk(chosen.id, openShop);
}

export function noteFarm(ctx: WorldContext, step: FarmStep): void {
  if (!ctx.state.openingSeen || ctx.state.questDone) {
    return;
  }
  switch (step) {
    case FarmStep.Till:
      if (ctx.state.questTill) return;
      ctx.state.questTill = true;
      break;
    case FarmStep.Plant:
      if (ctx.state.questPlant) return;
      ctx.state.questPlant = true;
      break;
    case FarmStep.Water:
      if (ctx.state.questWater) return;
      ctx.state.questWater = true;
      break;
  }
  if (ctx.state.questTill && ctx.state.questPlant && ctx.state.questWater) {
    ctx.state.questDone = true;
  }
}

export function syncQuestDone(ctx: WorldContext): void {
  const done = ctx.state.questTill && ctx.state.questPlant && ctx.state.questWater;
  if (done && !ctx.state.questDone) {
    ctx.state.questDone = true;
  } else if (!done && ctx.state.questDone) {
    ctx.state.questDone = false;
    if (
      ctx.state.rodGift === RodGiftState.Ready ||
      ctx.state.rodGift === RodGiftState.WaitMerchant
    ) {
      ctx.state.rodGift = RodGiftState.Inactive;
    }
  }
  ctx.touch();
}

export function settleRodAfterDayChange(ctx: WorldContext): void {
  if (ctx.state.rodGift === RodGiftState.Ready && !ctx.merchantPresent()) {
    ctx.state.rodGift = RodGiftState.WaitMerchant;
  }
}

export function tryDeliverPendingRod(ctx: WorldContext): void {
  if (ctx.state.deliveringRod || ctx.state.rodGift !== RodGiftState.WaitSlot) {
    return;
  }
  ctx.state.deliveringRod = true;
  if (ctx.state.inventory.count("fishing_rod") > 0 || ctx.give("fishing_rod", 1)) {
    ctx.state.rodGift = RodGiftState.Delivered;
  }
  ctx.state.deliveringRod = false;
}
