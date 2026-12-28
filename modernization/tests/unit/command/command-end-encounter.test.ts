import { describe, expect, it } from "vitest";
import { CommandCatalog, resolveCommand, type CommandContext } from "../../../runtime/command/index.js";
import { settleCollectionEncounter } from "../../../runtime/command/command-end-encounter.js";
import { createRng } from "../../../runtime/command/rng.js";
import type { DialogueRouter } from "../../../runtime/kojo/types.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { addPantsTemp, getPantsTemp } from "../../../runtime/state/panty-collection.js";
import { CFLAG_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { mockIssueCommandIntent } from "../../../schemas/mock.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

function setup() {
  const state = buildEmptyGameState();
  state.master.location = "神社:境内";
  state.charas[36] = { charaNum: 36, callName: "燐", location: state.master.location, state: emptyCharaSlotState() };
  addPantsTemp(state, 36, 5);
  addPantsTemp(state, 12, 2);
  const rng = createRng(0);
  const ctx: CommandContext = { actor: 0, target: 36, commandNo: 301, state, rng, now: () => 10 };
  return { state, ctx, slot: state.charas[36] };
}

describe("EVENTCOMEND → ボッシュート", () => {
  it.each([false, true])("reads original transit before a single reset, preserving shared inputs (AI %s)", (ai) => {
    const { state } = setup();
    if (ai) state.aiPresentationActive = true;
    const before = structuredClone(state);
    const catalog = new CommandCatalog();
    catalog.register({ commandNo: 301, handler: ctx => ({ state: ctx.state as GameState, outcome: "ok", events: [] }) });
    const calls: number[] = [];
    const dialogueRouter: DialogueRouter = {
      collect: () => [], resolveSpEventKojo: () => [],
      resolveEventKojo(id, arm, snapshot, _rng, args) {
        if (arm !== 9) return [];
        calls.push(arm);
        expect([id, args]).toEqual([36, [0, 1]]);
        expect(getPantsTemp(snapshot, 36, 5)).toBe(1);
        expect(snapshot.charas[36]!.state.CFLAG[CFLAG_ID.弱み握り] ?? 0).toBe(ai ? 0 : 5);
        return [{ text: "指令后口上", form: "PRINTFORML", line: 10 }];
      },
    };
    const result = resolveCommand(mockIssueCommandIntent(0, 301, undefined, 36), state, {
      catalog, dialogueRouter, now: () => 0, rng: createRng(0),
    });
    expect(result.outcome).toBe("ok");
    expect(calls).toEqual([9]);
    expect(result.events).toContainEqual(expect.objectContaining({ kind: "DIALOGUE_LINE", text: "指令后口上" }));
    expect(result.state.pantsTemp).toEqual(ai ? before.pantsTemp : {});
    expect(result.state.flagStore[FLAG_ID.胖次輸送]).toBe(ai ? 1 : 0);
    expect(state).toEqual(before);
  });

  it("does not consume gameplay randomness for AI-mode presentation", () => {
    const { state, ctx } = setup();
    state.aiPresentationActive = true;
    const next = { ...ctx, dialogueRouter: { collect: () => [], resolveSpEventKojo: () => [],
      resolveEventKojo: (_id: number, _arm: number, _state: Readonly<GameState>, rng: CommandContext["rng"]) => {
        rng.int(10); return [];
      } } };
    const before = structuredClone(state);
    expect(settleCollectionEncounter(state, next)).toEqual([]);
    expect(ctx.rng.checkpoint?.()).toBe(0);
    expect(state).toEqual(before);
  });

  it("observes the upstream command, sleep, delay, time-stop and hypnosis gates before rolling", () => {
    for (const skip of ["sleep", "away", "drunk", "delay", "received", "stop", "busy", "hypnosis"]) {
      const { state, ctx, slot } = setup();
      if (skip === "sleep") slot.state.CFLAG[CFLAG_ID.睡眠] = 1;
      if (skip === "away") slot.location = "神社:居間";
      if (skip === "drunk") slot.state.TCVAR[TCVAR_ID.泥酔] = 1;
      if (skip === "delay") slot.state.CFLAG[CFLAG_ID.延迟] = 1;
      if (skip === "received") slot.state.CFLAG[CFLAG_ID.获得胖次] = 1;
      if (skip === "stop") state.flagStore[FLAG_ID.時間停止] = 1;
      if (skip === "busy") setTflag(state, TFLAG_ID.COMABLE管理, 2);
      if (skip === "hypnosis") state.flagStore[FLAG_ID.催眠強度] = 26;
      expect(settleCollectionEncounter(state, ctx), skip).toEqual([]);
      expect(ctx.rng.checkpoint?.(), skip).toBe(0);
      expect(state.flagStore[FLAG_ID.胖次輸送]).toBe(1);
    }
  });

  it("rerolls a prayer and honours a successful escape", () => {
    for (const prayer of [false, true]) {
      const { state, ctx, slot } = setup();
      if (prayer) state.flagStore[FLAG_ID.祈願内容] = 202;
      else state.master.state.TALENT[TALENT_ID.内裤走私者] = 1;
      const events = settleCollectionEncounter(state, ctx);
      expect(ctx.rng.checkpoint?.()).toBe(2);
      expect(events).toHaveLength(prayer ? 0 : 1);
      expect(getPantsTemp(state, 36, 5)).toBe(1);
      expect(slot.state.CFLAG[CFLAG_ID.弱み握り] ?? 0).toBe(0);
    }
  });
});
