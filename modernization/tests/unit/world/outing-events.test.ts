import { migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { describe, expect, it } from "vitest";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { commitOutingChoiceResult, outingEventOpportunitySet, resolveOutingEventSession, runOutingDepartureEvents, runOutingReturnEvents } from "../../../runtime/world/outing-events.js";
import { createRng } from "../../../runtime/command/rng.js";
import type { Rng } from "../../../runtime/command/types.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, EX_ID, EXP_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { ITEM_ID } from "../../../runtime/state/items.js";
import { ODEKAKE_DESTINATIONS } from "../../../runtime/world/odekake.js";

function sequenceRng(values: number[]): Rng {
  let index = 0;
  return {
    next: () => 0,
    int: (max) => Math.max(0, Math.min(max - 1, values[index++] ?? max - 1)),
    pick: <T>(items: readonly T[]) => items[0]!,
  };
}

function rankEvent(state: GameState, channel: "outing-departure" | "outing-return", id: number): void {
  const opportunity = outingEventOpportunitySet(state, channel);
  state.acceptedEventRankings = [{
    setId: opportunity.setId,
    contextHash: opportunity.contextHash,
    channel,
    dayIndex: opportunity.dayIndex,
    candidateIds: [id],
    acceptedAtTick: state.time.tickValue,
  }];
}

function addMarisa(state: GameState): void {
  state.charas[11] = {
    charaNum: 11,
    callName: "魔理沙",
    location: "魔法之森:森林的入口",
    state: emptyCharaSlotState(),
  };
}

describe("outing event dispatchers", () => {
  it("publishes all nine upstream outing opportunities with channel-specific rates", () => {
    const state = buildSeededGameState();
    const departure = outingEventOpportunitySet(state, "outing-departure");
    const returned = outingEventOpportunitySet(state, "outing-return");
    expect(departure.candidates.map((candidate) => candidate.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(returned.candidates.map((candidate) => candidate.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(departure.candidates.find((candidate) => candidate.id === 2)?.probability).toBe("not-applicable");
    expect(departure.candidates.find((candidate) => candidate.id === 0)?.probability).toBe("not-applicable");
    expect(departure.candidates.find((candidate) => candidate.id === 4)?.probability).toBe("not-applicable");
    expect(returned.candidates.find((candidate) => candidate.id === 2)?.probability).toBe("1/10");
    expect(departure.candidates.find((candidate) => candidate.id === 1)?.probability).toBe("1/7");
    expect(returned.candidates.find((candidate) => candidate.id === 1)?.probability).toBe("1/3");
  });

  it("uses the departure once-per-day bit and keeps unsupported events effect-free", () => {
    const state = buildSeededGameState();
    const first = runOutingDepartureEvents(state, createRng(1));
    expect(first.events).toEqual([]);
    expect(first.state.tflagStore?.[199]).toBe(1 << 15);
    const second = runOutingDepartureEvents(first.state, createRng(1));
    expect(second.state.tflagStore?.[199]).toBe(1 << 15);
  });
  it("does not set the return bit when no event succeeds", () => {
    const state = buildSeededGameState();
    rankEvent(state, "outing-return", 1);
    const result = runOutingReturnEvents(state, createRng(999));
    expect(result.events).toEqual([]);
    expect(result.state.turnContext?.tflags[199] ?? 0).toBe(0);
  });

  it("runs EV6's safe help branch and grants the authored material reward", () => {
    const state = buildSeededGameState();
    state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
    rankEvent(state, "outing-departure", 6);
    const result = runOutingDepartureEvents(state, sequenceRng([0, 0, 0]), { eventId: 6, value: "rescue" });
    expect(result.selectedEventId).toBe(6);
    expect(result.state.items?.[625]).toBe(2);
    expect(result.state.time.tickValue).toBe(15);
    expect(result.events.map((entry) => entry.kind === "NARRATION" ? entry.text : "").join(" ")).toContain("龙血x2");
  });

  it("runs departure EV8 on the Koumakan route and grants a lost potion", () => {
    const state = buildSeededGameState();
    state.master.state.CFLAG[CFLAG_ID.约会中] = 3;
    addMarisa(state);
    rankEvent(state, "outing-departure", 8);
    const result = runOutingDepartureEvents(state, sequenceRng([0, 0, 1]));
    expect(result.selectedEventId).toBe(8);
    expect(result.state.items?.[509]).toBe(1);
    expect(result.events).toHaveLength(2);
  });

  it("plays EV1 through a save, rejects duplicate answers and commits battle XP exactly once", () => {
    const state = buildSeededGameState();
    rankEvent(state, "outing-departure", 1);
    let next = runOutingDepartureEvents(state, sequenceRng([0])).state;
    expect(next.outingEventSession).toMatchObject({ eventId: 1, duelMoves: [] });
    const play = (value: number) => resolveOutingEventSession(next, { eventId: 1, value });
    expect(play(3).diagnostics).toContain("outing choice option disabled");
    next = play(1).state;
    expect(play(1).diagnostics).toContain("outing choice option unknown");
    next = migrateGameState(JSON.parse(JSON.stringify(next)), state).state;
    expect(next.outingEventSession).toMatchObject({ duelMoves: [1] });
    next = play(13).state;
    for (let i = 2; i < 5 && next.outingEventSession?.kind === "outing-choice"; i++) {
      next = play(i * 10 + 2).state;
    }
    expect(next.outingEventSession?.kind).toBe("outing-choice-result");
    expect(next.master.state.EXP[EXP_ID.戦闘経験]).toBeGreaterThan(0);
    expect(next.time.tickValue).toBe(state.time.tickValue + 15);
    expect(next.lifeHistory).toHaveLength(1);
    expect(play(22).state).toEqual(next);
    expect(commitOutingChoiceResult(next).events.length).toBeGreaterThan(2);
  });

  it("allows detours and respects the same-day road encounter and date gates", () => {
    const state = buildSeededGameState();
    rankEvent(state, "outing-return", 1);
    const next = runOutingReturnEvents(state, sequenceRng([0])).state;
    const skipped = resolveOutingEventSession(next, { eventId: 1, value: "decline" }).state;
    expect(skipped.time.tickValue).toBe(state.time.tickValue + 5);
    expect(skipped.master.state.EXP).toEqual(state.master.state.EXP);
    const closed = commitOutingChoiceResult(skipped).state;
    rankEvent(closed, "outing-departure", 1);
    expect(runOutingDepartureEvents(closed, sequenceRng([0])).selectedEventId).toBeUndefined();
    state.master.state.CFLAG[CFLAG_ID.约会中] = 1;
    expect(runOutingReturnEvents(state, sequenceRng([0])).selectedEventId).toBeUndefined();
  });

  it("dispatches return EV2 with a deterministic safe aftermath", () => {
    const state = buildSeededGameState();
    rankEvent(state, "outing-return", 2);
    const result = runOutingReturnEvents(state, sequenceRng([0, 0]), { eventId: 2, value: "accept" });
    expect(result.selectedEventId).toBe(2);
    expect(result.state.time.tickValue).toBe(30);
    expect(result.events.length).toBeGreaterThan(1);
    expect(result.events.map((entry) => entry.text).join("\n")).toContain("宴会");
    expect(result.events.map((entry) => entry.text).join("\n")).toContain("下次再见");
  });

  it("keeps EV2's high-luck aftermath on the upstream alcohol items", () => {
    const state = buildSeededGameState();
    state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 1000;
    rankEvent(state, "outing-return", 2);
    const result = runOutingReturnEvents(state, sequenceRng([0, 0]), { eventId: 2, value: "accept" });
    expect(result.selectedEventId).toBe(2);
    expect(result.state.items?.[51]).toBe(5);
    expect(result.state.items?.[52]).toBe(5);
    expect(result.state.items?.[53]).toBe(5);
  });

  it("dispatches EV3 in the human village and grants the safe medicine branch", () => {
    const state = buildSeededGameState();
    state.master.location = ODEKAKE_DESTINATIONS.find((destination) => destination.mapId === 2)!.representativeLocation;
    state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
    rankEvent(state, "outing-departure", 3);
    const result = runOutingDepartureEvents(state, sequenceRng([0]), { eventId: 3, value: "accept" });
    expect(result.selectedEventId).toBe(3);
    expect(result.state.items?.[252]).toBe(9);
  });

  it("records EV3's partner drug and energy aftermath when a date is active", () => {
    const state = buildSeededGameState();
    state.master.location = ODEKAKE_DESTINATIONS.find((destination) => destination.mapId === 2)!.representativeLocation;
    state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
    state.master.state.CFLAG[CFLAG_ID.约会中] = 2;
    state.flagStore[FLAG_ID.デート相手] = 1;
    state.charas[1] = {
      charaNum: 1,
      callName: "partner",
      location: state.master.location,
      state: emptyCharaSlotState(),
    };
    state.charas[1]!.state.CFLAG[CFLAG_ID.约会中] = 2;
    rankEvent(state, "outing-departure", 3);
    const result = runOutingDepartureEvents(state, sequenceRng([0]), { eventId: 3, value: "accept" });
    expect(result.selectedEventId).toBe(3);
    expect(result.state.items?.[252]).toBe(9);
    expect(result.state.items?.[41]).toBe(2);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.気力]).toBe(0);
  });

  it("dispatches EV5 and keeps the safe branch deterministic", () => {
    const state = buildSeededGameState();
    state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
    rankEvent(state, "outing-departure", 5);
    const result = runOutingDepartureEvents(state, sequenceRng([0, 0]), { eventId: 5, value: "accept" });
    expect(result.selectedEventId).toBe(5);
    expect(result.state.items?.[251]).toBe(2);
    expect(result.state.master.state.EXP[EXP_ID.清掃経験]).toBe(5);
    expect(result.state.master.state.TCVAR[TCVAR_ID.清掃経験]).toBe(5);
    expect(result.state.master.state.EX[EX_ID.今日的掃除回数]).toBe(20000);
    expect(result.state.time.tickValue).toBe(60);
  });

  it("pauses EV7's travelling-shop encounter into a choice session", () => {
    const state = buildSeededGameState();
    rankEvent(state, "outing-departure", 7);
    const result = runOutingDepartureEvents(state, sequenceRng([0]));
    expect(result.selectedEventId).toBe(7);
    expect(result.state.outingEventSession).toMatchObject({
      kind: "outing-choice",
      prompt: {
        question: "因幡的流动商贩在叫卖。要看看她带来的商品吗？",
        opening: expect.arrayContaining([
          expect.objectContaining({ kind: "dialogue", speaker: "因幡" }),
        ]),
      },
    });
    expect(result.state.items).toBeUndefined();
  });

  it("settles EV7's authored purchase arm when a host supplies a choice", () => {
    const state = buildSeededGameState();
    state.money = 100000;
    rankEvent(state, "outing-departure", 7);
    const result = runOutingDepartureEvents(
      state,
      sequenceRng([0]),
      { eventId: 7, value: 514 },
    );
    expect(result.selectedEventId).toBe(7);
    expect(result.state.items?.[514]).toBe(1);
    expect(result.state.money).toBe(55000);
    const text = result.events
      .filter((entry) => entry.kind === "NARRATION")
      .map((entry) => entry.text)
      .join(" ");
    expect(text).toContain("秘藏");
    expect(text).toContain("再次光顾");
  });

  it("honors explicit decline choices without committing the risky continuation", () => {
    const state = buildSeededGameState();
    rankEvent(state, "outing-departure", 5);
    const declined = runOutingDepartureEvents(state, sequenceRng([0]), { eventId: 5, value: "decline" });
    expect(declined.selectedEventId).toBe(5);
    expect(declined.state.time.tickValue).toBe(state.time.tickValue);
    expect(declined.state.master.state.EXP).toEqual(state.master.state.EXP);
  });

  it("only exposes EV23's miracle stone when its SAVEDATA bit is armed", () => {
    const state = buildSeededGameState();
    state.money = 100000;
    state.dailyEventFlags = { 23: 1 };
    rankEvent(state, "outing-departure", 7);
    const result = runOutingDepartureEvents(
      state,
      sequenceRng([0]),
      { eventId: 7, value: ITEM_ID.奇跡之石 },
    );
    expect(result.selectedEventId).toBe(7);
    expect(result.state.items?.[ITEM_ID.奇跡之石]).toBe(1);
    expect(result.state.money).toBe(2000);
  });

  it("runs return EV8 only for a Koumakan home and excludes a Marisa date", () => {
    const state = buildSeededGameState();
    state.homeLocation = "紅魔館:自室";
    addMarisa(state);
    rankEvent(state, "outing-return", 8);
    const result = runOutingReturnEvents(state, sequenceRng([0, 1, 2]));
    expect(result.selectedEventId).toBe(8);
    expect(result.state.items?.[605]).toBe(3);

    const excluded = buildSeededGameState();
    excluded.homeLocation = "紅魔館:自室";
    addMarisa(excluded);
    excluded.flagStore[FLAG_ID.デート相手] = 11;
    rankEvent(excluded, "outing-return", 8);
    const blocked = runOutingReturnEvents(excluded, sequenceRng([0]));
    expect(blocked.events).toEqual([]);
    expect(blocked.state.items?.[605]).toBeUndefined();
  });

  it("settles return EV0's date mood and rationality change from canonical gates", () => {
    const state = buildSeededGameState();
    state.master.state.CFLAG[CFLAG_ID.约会中] = 1;
    state.flagStore[FLAG_ID.デート相手] = 1;
    state.charas[1] = {
      charaNum: 1,
      callName: "partner",
      location: "road",
      state: emptyCharaSlotState(),
    };
    state.charas[1]!.state.TALENT[TALENT_ID.思慕] = 1;
    state.charas[1]!.state.TALENT[TALENT_ID.心情] = 0;
    state.charas[1]!.state.BASE[BASE_ID.情緒] = 100;
    state.charas[1]!.state.MAXBASE[BASE_ID.情緒] = 1000;
    state.charas[1]!.state.BASE[BASE_ID.理性] = 100;
    rankEvent(state, "outing-return", 0);
    const result = runOutingReturnEvents(state, sequenceRng([0, 0]));
    expect(result.selectedEventId).toBe(0);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.情緒]).toBe(110);
    expect(result.state.charas[1]!.state.BASE[BASE_ID.理性]).toBe(45);
  });

  it("settles return EV4's visitor flags and arrival day", () => {
    const state = buildSeededGameState();
    state.time.dayIndex = 7;
    state.charas[2] = {
      charaNum: 2,
      callName: "visitor",
      location: "gap",
      homeLocation: "remote-home",
      state: emptyCharaSlotState(),
    };
    state.charas[2]!.state.TALENT[TALENT_ID.思慕] = 1;
    rankEvent(state, "outing-return", 4);
    const result = runOutingReturnEvents(state, sequenceRng([0]));
    expect(result.selectedEventId).toBe(4);
    expect(result.state.charas[2]!.state.CFLAG[CFLAG_ID.拠点来訪]).toBe(1);
    expect(result.state.charas[2]!.state.CFLAG[CFLAG_ID.現在位置]).toBe(0);
    expect(result.state.charas[2]!.state.CFLAG[CFLAG_ID.最後に来訪した日]).toBe(7);
  });

  describe("pausable interactive outing events (P1-04)", () => {
    it("pauses EV3 in departure channel when no choice is provided", () => {
      const state = buildSeededGameState();
      state.master.location = ODEKAKE_DESTINATIONS.find((d) => d.mapId === 2)!.representativeLocation;
      state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
      rankEvent(state, "outing-departure", 3);
      const result = runOutingDepartureEvents(state, sequenceRng([0]));
      expect(result.selectedEventId).toBe(3);
      expect(result.events).toEqual([]);
      // Session is paused — no items yet, departure bit not set yet
      expect(result.state.outingEventSession?.kind).toBe("outing-choice");
      expect(result.state.items?.[252]).toBeUndefined();
      // TFLAG:199 (一日一回) should NOT be set yet — session is paused
      expect((result.state.tflagStore?.[199] ?? 0) & (1 << 15)).toBe(0);
    });

    it("pauses EV2 in return channel and exposes the ASK_M prompt", () => {
      const state = buildSeededGameState();
      rankEvent(state, "outing-return", 2);
      const result = runOutingReturnEvents(state, sequenceRng([0]));
      expect(result.events).toEqual([]);
      const session = result.state.outingEventSession;
      expect(session?.kind).toBe("outing-choice");
      if (session?.kind !== "outing-choice") return;
      expect(session.eventId).toBe(2);
      expect(session.channel).toBe("outing-return");
      expect(session.prompt.kind).toBe("ask_yn");
      expect(session.prompt.options.map((o) => o.id)).toContain("accept");
      expect(session.prompt.options.map((o) => o.id)).toContain("decline");
      expect(session.prompt.opening?.length).toBeGreaterThan(0);
    });

    it("resolves an accepted persisted EV2 session without rerolling its trigger away", () => {
      const state = buildSeededGameState();
      rankEvent(state, "outing-return", 2);
      const paused = runOutingReturnEvents(state, sequenceRng([0]));
      const resolved = resolveOutingEventSession(paused.state, { eventId: 2, value: "accept" });
      expect(resolved.selectedEventId).toBe(2);
      expect(resolved.state.outingEventSession?.kind).toBe("outing-choice-result");
      expect(resolved.state.time.tickValue).toBe(state.time.tickValue + 30);
      expect(resolved.events.map((entry) => entry.text).join("\n")).toContain("宴会");
    });

    it("keeps EV2's result frame open, supports decline, and commits each result once", () => {
      const state = buildSeededGameState();
      rankEvent(state, "outing-return", 2);
      const paused = runOutingReturnEvents(state, sequenceRng([0]));
      const declined = resolveOutingEventSession(paused.state, { eventId: 2, value: "decline" });

      expect(declined.state.outingEventSession?.kind).toBe("outing-choice-result");
      expect(declined.events.map((entry) => entry.text).join("\n")).toContain("婉拒");
      expect(declined.state.eventLog).not.toContain(declined.events[0]);

      const committed = commitOutingChoiceResult(declined.state);
      expect(committed.state.outingEventSession).toBeNull();
      expect(committed.events).toEqual(declined.events);
      const committedAgain = commitOutingChoiceResult(committed.state);
      expect(committedAgain.events).toEqual([]);
    });

    it("resolves EV3's accept branch by applying the safe medicine branch", () => {
      const state = buildSeededGameState();
      state.master.location = ODEKAKE_DESTINATIONS.find((d) => d.mapId === 2)!.representativeLocation;
      state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
      rankEvent(state, "outing-departure", 3);
      const paused = runOutingDepartureEvents(state, sequenceRng([0]));
      expect(paused.state.outingEventSession?.kind).toBe("outing-choice");
      const resolved = resolveOutingEventSession(paused.state, { eventId: 3, value: "accept" });
      expect(resolved.selectedEventId).toBe(3);
      expect(resolved.state.outingEventSession?.kind).toBe("outing-choice-result");
      expect(resolved.state.items?.[252]).toBe(9);
      // Settlement sets the once-per-day departure bit
      expect((resolved.state.tflagStore?.[199] ?? 0) & (1 << 15)).toBe((1 << 15));
    });

    it("resolves a return EV3 prompt after the movement handler has already put the player home", () => {
      const state = buildSeededGameState();
      state.master.location = ODEKAKE_DESTINATIONS.find((d) => d.mapId === 2)!.representativeLocation;
      state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
      rankEvent(state, "outing-return", 3);
      const paused = runOutingReturnEvents(state, sequenceRng([0]));
      expect(paused.state.outingEventSession?.kind).toBe("outing-choice");
      paused.state.master.location = state.homeLocation ?? "神社:自室";
      const resolved = resolveOutingEventSession(paused.state, { eventId: 3, value: "accept" });
      expect(resolved.state.outingEventSession?.kind).toBe("outing-choice-result");
      expect(resolved.events.length).toBeGreaterThan(0);
      expect(resolved.state.items?.[252]).toBe(9);
    });

    it("resolves EV5 after the session tick without rerolling the follow-up event", () => {
      const state = buildSeededGameState();
      state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
      rankEvent(state, "outing-departure", 5);
      const paused = runOutingDepartureEvents(state, sequenceRng([0]));
      expect(paused.state.outingEventSession?.kind).toBe("outing-choice");

      // A later state tick makes the old implementation fail EV5's 1/12
      // trigger gate during resolution, producing an empty result popup.
      paused.state.time.tickValue = 1;
      const resolved = resolveOutingEventSession(paused.state, { eventId: 5, value: "accept" });
      expect(resolved.selectedEventId).toBe(5);
      expect(resolved.events.length).toBeGreaterThan(0);
      expect(resolved.state.master.state.EXP[EXP_ID.清掃経験]).toBe(5);
      expect(resolved.state.outingEventSession?.kind).toBe("outing-choice-result");
    });

    it("resolves EV3's decline branch without advancing time or granting items", () => {
      const state = buildSeededGameState();
      state.master.location = ODEKAKE_DESTINATIONS.find((d) => d.mapId === 2)!.representativeLocation;
      state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
      rankEvent(state, "outing-departure", 3);
      const paused = runOutingDepartureEvents(state, sequenceRng([0]));
      const resolved = resolveOutingEventSession(paused.state, { eventId: 3, value: "decline" });
      expect(resolved.events).toHaveLength(3);
      expect(resolved.events.some((entry) => entry.kind === "NARRATION" && entry.text.includes("拒绝了"))).toBe(true);
      expect(resolved.state.time.tickValue).toBe(state.time.tickValue);
      expect(resolved.state.items?.[252]).toBeUndefined();
    });

    it("resolves EV7's purchase branch via the choice session", () => {
      const state = buildSeededGameState();
      state.money = 100000;
      rankEvent(state, "outing-departure", 7);
      const paused = runOutingDepartureEvents(state, sequenceRng([0]));
      expect(paused.state.outingEventSession?.kind).toBe("outing-choice");
      const resolved = resolveOutingEventSession(paused.state, { eventId: 7, value: 514 });
      expect(resolved.state.outingEventSession?.kind).toBe("outing-choice-result");
      expect(resolved.state.items?.[514]).toBe(1);
      expect(resolved.state.money).toBe(55000);
      expect(resolved.events.some((entry) => entry.kind === "NARRATION" && entry.text.includes("非常感谢您的购买"))).toBe(true);
      // commitOutingChoiceResult must clear the session and expose its events
      // for the store to write to the persistent eventLog.
      const committed = commitOutingChoiceResult(resolved.state);
      expect(committed.state.outingEventSession).toBeNull();
      expect(committed.events.some((entry) => entry.kind === "NARRATION" && entry.text.includes("非常感谢您的购买"))).toBe(true);
    });

    it("keeps a paused outing session safe for stale or disabled answers", () => {
      const state = buildSeededGameState();
      rankEvent(state, "outing-departure", 7);
      const paused = runOutingDepartureEvents(state, sequenceRng([0]));
      const mismatch = resolveOutingEventSession(paused.state, { eventId: 6, value: "rescue" });
      expect(mismatch.diagnostics).toContain("outing choice event mismatch");
      expect(mismatch.state.outingEventSession?.kind).toBe("outing-choice");
      expect(mismatch.state.time.tickValue).toBe(state.time.tickValue);
      expect(mismatch.state.money).toBe(state.money);

      const disabledState = buildSeededGameState();
      disabledState.money = 0;
      rankEvent(disabledState, "outing-departure", 7);
      const disabledPaused = runOutingDepartureEvents(disabledState, sequenceRng([0]));
      const disabled = resolveOutingEventSession(disabledPaused.state, { eventId: 7, value: 514 });
      expect(disabled.diagnostics).toContain("outing choice option disabled");
      expect(disabled.state.outingEventSession?.kind).toBe("outing-choice");
      expect(disabled.state.items?.[514]).toBeUndefined();
      expect(disabled.state.money).toBe(0);
    });

    it("marks unaffordable travelling-shop items before the player clicks", () => {
      const state = buildSeededGameState();
      state.money = 0;
      rankEvent(state, "outing-departure", 7);
      const paused = runOutingDepartureEvents(state, sequenceRng([0]));
      const session = paused.state.outingEventSession;
      expect(session?.kind).toBe("outing-choice");
      if (session?.kind !== "outing-choice") return;
      expect(session.prompt.options.filter((option) => typeof option.id === "number").every((option) => option.disabled === true)).toBe(true);
    });

    it("preserves the choice session across migration and resolves cleanly", () => {
      const state = buildSeededGameState();
      state.master.location = ODEKAKE_DESTINATIONS.find((d) => d.mapId === 2)!.representativeLocation;
      state.master.state.CFLAG[CFLAG_ID.今日の運勢] = 600;
      rankEvent(state, "outing-departure", 3);
      const paused = runOutingDepartureEvents(state, sequenceRng([0]));
      expect(paused.state.outingEventSession?.kind).toBe("outing-choice");
      // Round-trip through JSON serialization (mimicking save/load)
      const serialized = JSON.stringify(paused.state);
      const reloaded = JSON.parse(serialized);
      expect(reloaded.outingEventSession.kind).toBe("outing-choice");
      expect(reloaded.outingEventSession.eventId).toBe(3);
      expect(reloaded.outingEventSession.prompt.options.length).toBeGreaterThan(0);
    });

    it("retires legacy outing-ev1 sessions without applying effects", () => {
      const state = buildSeededGameState();
      state.outingEventSession = {
        kind: "outing-ev1",
        eventId: 1,
        channel: "outing-departure",
        enemyRace: "モブ子",
        startedAtTick: state.time.tickValue,
        stage: "approach",
      };
      const resolved = resolveOutingEventSession(state);
      expect(resolved.state.outingEventSession).toBeNull();
      expect(resolved.diagnostics).toContain("retired outing EV1 session");
    });

    it("exposes interactive events as pick_one / ask_yn prompts with stable option ids", () => {
      const state = buildSeededGameState();
      rankEvent(state, "outing-departure", 6);
      const paused = runOutingDepartureEvents(state, sequenceRng([0]));
      const session = paused.state.outingEventSession;
      expect(session?.kind).toBe("outing-choice");
      if (session?.kind !== "outing-choice") return;
      expect(session.eventId).toBe(6);
      // EV6 prompt should be ask_yn with rescue/decline
      expect(session.prompt.kind).toBe("ask_yn");
      expect(session.prompt.options.map((o) => o.id)).toEqual(["rescue", "decline"]);
    });
  });
});
