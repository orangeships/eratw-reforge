// @vitest-environment jsdom

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, cleanup } from "@testing-library/react";
import GameClient from "./GameClient";
import NightSettlementScreen from "./NightSettlementScreen";
import { BrowserKojoVmLoader } from "./legacy-erb-executor-loader";
import { enableKojoVmEncounterOptIn, enableKojoVmEventOptIn, enableKojoVmSpEventOptIn } from "./legacy-erb-executor-opt-in-router";
import { buildInitialState, useGameStateStore } from "../state/game-state-store";
import { useSceneStore } from "../state/scene-store";
import type { DialogueChoiceSession, DialogueSession } from "../state/dialogue-session";
import {
  currentIntentDeps,
  configureIntent,
  emptyCharaSlotState,
  type DialogueRouter,
  type GameState,
} from "../../../modernization/runtime";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import { ABL_ID, CFLAG_ID, EXP_ID } from "../../../modernization/runtime/state/settlement.js";
import { NIGHTEVENT_DRINK } from "../../../modernization/runtime/world/dayevent.js";
import { selectDayEvent } from "../../../modernization/runtime/world/dayevent.js";
import { runFirstMeeting } from "../../../modernization/runtime/world/first-meeting.js";

const publicDir = resolve(process.cwd(), "../modernization/out/kojo-vm");

async function publicFetch(input: RequestInfo | URL): Promise<Response> {
  const file = new URL(String(input), "http://localhost").pathname.split("/").at(-1);
  if (!file) return { ok: false, json: async () => null } as Response;
  try {
    const text = await readFile(resolve(publicDir, file), "utf8");
    return { ok: true, json: async () => JSON.parse(text) as unknown } as Response;
  } catch {
    return { ok: false, json: async () => null } as Response;
  }
}

const legacyRouter: DialogueRouter = {
  collect: () => [{ text: "legacy output", form: "PRINTFORMW", line: 1 }],
  resolveEventKojo: () => [],
  resolveSpEventKojo: () => [],
  resolveIraiKojo: () => [],
};

function fixtureState(): GameState {
  const state = buildInitialState(0);
  state.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10, season: 1, date: 1 };
  state.master.location = "神社";
  state.charas = {
    59: {
      charaNum: 59,
      callName: "阿吽",
      location: "神社",
      state: emptyCharaSlotState(),
    },
  };
  state.flagStore[7] = 1;
  state.eventLog = [];
  state.readOnlyMetadata = mockEmptyWorldSnapshot();
  return state;
}

function PlayerHarness() {
  const state = useGameStateStore((current) => current.state);
  const applyIntent = useGameStateStore((current) => current.applyIntentAction);
  const resolveWalkEncounter = useGameStateStore((current) => current.resolveWalkEncounterAction);
  if (!state) return null;
  return (
    <GameClient
      state={state}
      onIntent={applyIntent}
      onResolveWalkEncounter={resolveWalkEncounter}
      commandAvailabilityMode="diagnostic"
    />
  );
}


describe("retired ERB executor UI compatibility fixtures", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useSceneStore.setState({
      screen: "mainGame",
      interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 },
    });
    useGameStateStore.setState({
      state: null,
      dialogueQueue: [],
      pendingArrivalEvents: null,
      pendingKojoChoice: null,
      pendingPrompt: null,
      error: null,
    });
  });

  afterEach(() => {
    cleanup();
    useGameStateStore.setState({
      state: null,
      dialogueQueue: [],
      pendingArrivalEvents: null,
      pendingKojoChoice: null,
      pendingPrompt: null,
      error: null,
    });
    vi.useRealTimers();
  });

  it.each([
    ["number", "42", 42],
    ["string", "Aya", "Aya"],
  ] as const)("submits a retired-executor %s continuation through the shared input control", (inputMode, inputText, expectedValue) => {
    const resume = vi.fn(() => ({
      continuationId: undefined,
      pending: null,
      resolution: {
        status: "resolved" as const,
        lines: [{ text: "continuation accepted", form: "PRINTFORMW" as const, line: 8 }],
        effects: [],
        unsupportedPredicates: [],
        unsupportedEffects: [],
        diagnostics: [],
      },
    }));
    const previous = currentIntentDeps();
    const choice: DialogueChoiceSession = {
      kind: "encounter",
      charaNum: 59,
      seed: 1,
      choices: [],
      options: [],
      continuationId: `kojo-vm:${inputMode}`,
      continuationInputMode: inputMode,
      continuationValues: [],
      transcriptStart: 0,
    };
    const session: DialogueSession = {
      id: `encounter:${inputMode}`,
      owner: "encounter",
      priority: 80,
      interruptible: false,
      transcript: [{
        kind: "DIALOGUE_LINE",
        timestamp: 0,
        charaNum: 59,
        text: "请输入",
        form: "PRINTFORMW",
      }],
      choice,
    };
    try {
      configureIntent({
        catalog: previous.catalog,
        dialogueRouter: { ...legacyRouter, resumeContinuation: resume },
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
      useSceneStore.setState({
        interaction: { open: true, rootCommandNo: null, eventLogIndexAtOpen: 0 },
      });
      useGameStateStore.setState({
        state: fixtureState(),
        dialogueQueue: [session],
        pendingArrivalEvents: [...session.transcript],
        pendingKojoChoice: choice,
      });

      render(<PlayerHarness />);
      const input = screen.getByTestId("interaction-choice-input");
      expect(input).toHaveAttribute("type", inputMode === "string" ? "text" : inputMode);
      act(() => {
        fireEvent.change(input, { target: { value: inputText } });
      });
      act(() => {
        fireEvent.click(screen.getByTestId("interaction-choice-submit"));
      });

      expect(resume).toHaveBeenCalledWith(choice.continuationId, expectedValue);
      expect(useGameStateStore.getState().pendingKojoChoice).toBeNull();
      const more = screen.queryByTestId("interaction-more-button");
      if (more) fireEvent.click(more);
      fireEvent.click(screen.getByTestId("interaction-exit-button"));
      expect(useGameStateStore.getState().dialogueQueue).toHaveLength(0);
    } finally {
      configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
    }
  });

  it("replays the historical K42 encounter fixture and closes its owner session", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(42);
    expect(loaded.status).toBe("resolved");
    if (loaded.status !== "resolved") return;

    const previous = currentIntentDeps();
    try {
      const router = await enableKojoVmEncounterOptIn(legacyRouter, [42], {
        loadProgram: async () => loaded,
      });
      configureIntent({
        catalog: previous.catalog,
        dialogueRouter: router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
      const state = fixtureState();
      state.master.callName = "你";
      state.charas = {
        42: { charaNum: 42, callName: "果", location: "神社", state: emptyCharaSlotState() },
      };
      const first = runFirstMeeting(state, 42, {
        now: () => 0,
        router,
        rng: { next: () => 0.5, int: () => 0, pick<T>(values: readonly T[]): T { return values[0]!; } },
      });
      expect(first.pending).toMatchObject({ options: [{ label: "[自报姓名(你)]" }] });
      expect(first.continuationId).toBeDefined();

      const choice: DialogueChoiceSession = {
        kind: "encounter",
        charaNum: 42,
        seed: 1,
        choices: [],
        options: [...first.pending!.options],
        continuationId: first.continuationId,
        continuationValues: [...(first.continuationValues ?? [])],
        transcriptStart: 1,
      };
      const session: DialogueSession = {
        id: "encounter:k42",
        owner: "encounter",
        priority: 80,
        interruptible: false,
        transcript: [...first.events],
        choice,
      };
      state.eventLog = [...first.events];
      useSceneStore.setState({ interaction: { open: true, rootCommandNo: null, eventLogIndexAtOpen: 0 } });
      useGameStateStore.setState({
        state,
        dialogueQueue: [session],
        pendingArrivalEvents: [...first.events],
        pendingKojoChoice: choice,
      });

      render(<PlayerHarness />);
      for (let guard = 0; guard < 200; guard += 1) {
        const more = screen.queryByTestId("interaction-more-button");
        if (!more) break;
        fireEvent.click(more);
      }
      fireEvent.click(screen.getByTestId("interaction-choice-0"));
      expect(useGameStateStore.getState().pendingKojoChoice?.options).toEqual([
        { label: "[0] 是" },
        { label: "[1] 否" },
      ]);
      for (let guard = 0; guard < 200; guard += 1) {
        const more = screen.queryByTestId("interaction-more-button");
        if (!more) break;
        fireEvent.click(more);
      }
      expect(screen.getByTestId("interaction-choice-0").textContent).toContain("[0] 是");
      expect(useGameStateStore.getState().dialogueQueue[0]?.transcript.some((event) => event.kind === "DIALOGUE_LINE" && event.text === "「你…呐」")).toBe(true);

      fireEvent.click(screen.getByTestId("interaction-choice-0"));
      const finalState = useGameStateStore.getState();
      expect(finalState.pendingKojoChoice).toBeNull();
      expect(finalState.state?.displayNames?.[42]?.[0]).toBe("你");
      expect(finalState.dialogueQueue[0]?.choice).toBeNull();
      for (let guard = 0; guard < 200; guard += 1) {
        const more = screen.queryByTestId("interaction-more-button");
        if (!more) break;
        fireEvent.click(more);
      }
      fireEvent.click(screen.getByTestId("interaction-exit-button"));
      expect(useGameStateStore.getState().dialogueQueue).toHaveLength(0);
    } finally {
      configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
    }
  });

  it("renders the historical K42 EVENT 4 fixture in the shared walk card", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(42);
    expect(loaded).toMatchObject({ status: "resolved", eventArms: [4, 6, 9] });
    if (loaded.status !== "resolved") return;

    const previous = currentIntentDeps();
    try {
      const router = await enableKojoVmEventOptIn(legacyRouter, new Map([[42, [4]]]), {
        loadProgram: async () => loaded,
      });
      configureIntent({
        catalog: previous.catalog,
        dialogueRouter: router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
      const state = fixtureState();
      state.master.location = "神社:本堂";
      state.master.callName = "你";
      state.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
      state.sleepSession = null;
      state.charas = {
        42: { charaNum: 42, callName: "果", location: "神社:土間", state: emptyCharaSlotState() },
      };
      useGameStateStore.setState({ state });

      render(<PlayerHarness />);
      act(() => {
        useGameStateStore.getState().walkPathAction(["神社:土間", "神社:居間"]);
      });
      fireEvent.click(screen.getByTestId("walk-greet"));
      expect(screen.getByTestId("walk-encounter-kojo").textContent).toContain("要出门吗");
      expect(screen.getByTestId("walk-encounter-kojo").textContent).toContain("再见啦");
      expect(useGameStateStore.getState().state?.eventLog.some((event) => event.kind === "DIALOGUE_LINE" && event.text.includes("要出门吗"))).toBe(true);
      fireEvent.click(screen.getByTestId("walk-encounter"));
    } finally {
      configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
    }
  });

  it("renders the historical K30 SP_EVENT fixture in the shared night screen", async () => {
    const loaded = await new BrowserKojoVmLoader({ basePath: "/kojo-vm", fetchJson: publicFetch }).loadProgram(30);
    expect(loaded).toMatchObject({ status: "resolved", spEventSubids: [1] });
    if (loaded.status !== "resolved") return;

    const previous = currentIntentDeps();
    try {
      const router = await enableKojoVmSpEventOptIn(legacyRouter, new Map([[30, [1]]]), {
        loadProgram: async () => loaded,
      });
      const fixtureRouter: DialogueRouter = {
        ...router,
        resolveDayEventCondition: (_charaNum, _type, scenario) => ({
          status: "resolved" as const,
          lines: [],
          effects: [],
          unsupportedPredicates: [],
          unsupportedEffects: [],
          diagnostics: [],
          resultSlots: {},
          returnValue: scenario === 0 ? 2 : scenario === NIGHTEVENT_DRINK ? 1 : -1,
        }),
      };
      configureIntent({
        catalog: previous.catalog,
        dialogueRouter: fixtureRouter,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
      const state = fixtureState();
      state.time = { tickValue: 600, dayIndex: 10, hourOfDay: 10, season: 1, date: 11 };
      state.homeLocation = "神社:居間";
      state.master.location = "神社:居間";
      state.master.state.CFLAG[CFLAG_ID.初期位置] = 40;
      state.master.state.CFLAG[CFLAG_ID.現在位置] = 40;
      state.master.state.CFLAG[CFLAG_ID.自宅位置] = 40;
      state.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
      state.sleepSession = { startedAtTick: 600, requestedWakeMinute: 720, forced: false };
      state.dayEventsEnabled = 2;
      state.charas = {
        30: {
          charaNum: 30,
          callName: "映姬",
          location: "神社:居間",
          homeLocation: "神社:居間",
          state: {
            ...emptyCharaSlotState(),
            CFLAG: { [CFLAG_ID.初期位置]: 40, [CFLAG_ID.現在位置]: 40 },
            BASE: { 0: 2000, 1: 2000 },
            ABL: { [ABL_ID.奉仕精神]: 3 },
            EXP: { [EXP_ID.Ｂ経験]: 50 },
          },
        },
      };
      expect(selectDayEvent(state, "night", {
        next: () => 0.4,
        int: () => 1,
        pick<T>(values: readonly T[]): T { return values[0]!; },
        }, fixtureRouter)).toEqual({ target: 30, scenario: NIGHTEVENT_DRINK });
      useGameStateStore.setState({ state });

      function NightHarness() {
        const current = useGameStateStore((store) => store.state);
        const finishSleep = useGameStateStore((store) => store.finishSleepAction);
        if (!current) return null;
        return (
          <NightSettlementScreen
            state={current}
            onSettleSleep={finishSleep}
            onContinue={() => useSceneStore.getState().setScreen("morningMenu")}
          />
        );
      }

      render(<NightHarness />);
      act(() => {
        vi.advanceTimersByTime(160);
      });
      while (screen.queryByTestId("night-more")) {
        fireEvent.click(screen.getByTestId("night-more"));
      }
      expect(screen.getByTestId("night-stream").textContent).toContain("请收下吧");
      expect(useGameStateStore.getState().state?.nightReport?.some(
        (event) => event.kind === "DIALOGUE_LINE" && event.text === "「请收下吧」",
      )).toBe(true);

      while (screen.queryByTestId("night-more")) {
        fireEvent.click(screen.getByTestId("night-more"));
      }
      fireEvent.click(screen.getByTestId("night-continue-menu"));
      expect(useSceneStore.getState().screen).toBe("morningMenu");
    } finally {
      configureIntent({
        catalog: previous.catalog,
        dialogueRouter: previous.router,
        trainMessageRouter: previous.trainMessageRouter,
        callNames: previous.callNames,
      });
    }
  });
});
