import { readFile } from "node:fs/promises";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  createBrowserKojoRouter,
  type BrowserKojoBundle,
} from "../../../../web/app/game/kojo-router.js";
import { createTauriKojoCacheRouter } from "../../../../web/app/game/tauri-kojo-cache.js";
import { makeIraiId } from "../../../runtime/state/commission.js";
import { comf621HandlerEntry, finishFishingSession } from "../../../runtime/command/handlers/fishing.js";
import { createRng } from "../../../runtime/command/rng.js";
import { createAgentRuntimeState } from "../../../runtime/agent/init.js";
import { KojoCache } from "../../../runtime/kojo/kojo-cache.js";
import { readNodeKojoTextSync } from "../../../runtime/kojo/node-index.js";
import type {
  DialogueRouter,
  InteractiveKojoResolution,
  KojoCommandIndex,
  KojoResolution,
} from "../../../runtime/kojo/types.js";
import type { KojoRosterRouteSample } from "../../../runtime/kojo/roster-matrix.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { settleCollectionEncounter } from "../../../runtime/command/command-end-encounter.js";
import { family337HandlerEntry } from "../../../runtime/command/handlers/family-337.js";
import { resolvePersonalDecision } from "../../../runtime/command/personal-success.js";
import { serveMealHandlerEntry } from "../../../runtime/command/handlers/serve-meal.js";
import { beginTurnContext, beginKojoExecutionFrame, getTflag, setTflag, TFLAG_ID } from "../../../runtime/state/tflag.js";
import { ensureWeatherState } from "../../../runtime/state/weather-state.js";
import { JOB_ID } from "../../../runtime/world/work/work-manifest.js";
import { eikiDiaryField } from "../../../runtime/kojo/personal-dialogue.js";
import { applyKojoEffects } from "../../../runtime/kojo/effects.js";
import { runCharaDiaryAfterTrain, runCharaDiaryBeforeCheck } from "../../../runtime/world/chara-diary.js";
import { validKojoProgress } from "../../../runtime/state/kojo-progress.js";
import { readableDiaryPages } from "../../../runtime/state/diary.js";
import { runDayEnd } from "../../../runtime/state/day-end.js";
import { addItem, itemCount } from "../../../runtime/state/items.js";
import { addPantsTemp, FLAG_PANTY_GAP_AUTO, FLAG_PANTY_SPECIES, getCollectionCount, ITEM_PANTY_GAP } from "../../../runtime/state/panty-collection.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EQUIP_SLOT, EXP_ID, FLAG_ID, SAVEDATA_KEY, SOURCE_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { locationToRoomId, roomIdToLocation } from "../../../runtime/world/room-id-location.js";
import { seedDish } from "../../../runtime/state/dish.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import { KOJO_ROSTER_MATRIX } from "../../../runtime/kojo/roster-matrix.generated.js";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const webGameDir = path.resolve(testDir, "../../../../web/app/game");
const projectRoot = path.resolve(testDir, "../../../../eratw-sub-modding-main");
const kojoRoot = path.join(projectRoot, "ERB", "口上・メッセージ関連");

const initialRooms: Record<number, number> = {};
let routersPromise:
  | Promise<{
      names: Record<number, string>;
      kojoIndex: KojoCommandIndex;
      browser: DialogueRouter;
      cache: KojoCache;
      tauri: DialogueRouter;
    }>
  | undefined;

async function loadRouters() {
  if (routersPromise) return routersPromise;
  routersPromise = (async () => {
  const [browserBundle, charas, kojoIndex] = await Promise.all([
    readJson<BrowserKojoBundle>("kojo.bundle.json"),
    readJson<Record<string, { callName?: string; name?: string; CFLAG: Record<number, number> }>>("charas.bundle.json"),
    readJson<KojoCommandIndex>("kojo-index.json"),
  ]);
  for (const [id, row] of Object.entries(charas)) {
    initialRooms[Number(id)] = row.CFLAG?.[CFLAG_ID.初期位置] ?? 0;
  }
  const names = Object.fromEntries(
    Object.entries(charas).map(([id, value]) => [
      Number(id),
      value.callName ?? value.name ?? `chara-${id}`,
    ]),
  ) as Record<number, string>;
  const browser = createBrowserKojoRouter(browserBundle);
  const cache = new KojoCache(kojoIndex, projectRoot, {
    nameResolver: (charaNum) => names[charaNum],
    readText: readNodeKojoTextSync,
  });
  const tauri = await createTauriKojoCacheRouter(
    { kojoRoot, callNames: names },
    {
      loadIndex: async () => kojoIndex,
      readText: (filePath) => readNodeKojoTextSync(filePath, projectRoot),
    },
  );
  return {
    names,
    kojoIndex,
    browser,
    cache,
    tauri,
  };
  })();
  return routersPromise;
}

async function readJson<T>(fileName: string): Promise<T> {
  return JSON.parse(await readFile(path.join(webGameDir, fileName), "utf8")) as T;
}

function stateFor(charaNum: number, names: Record<number, string | undefined>): GameState {
  const room = "神社:居間";
  const makeSlot = (home: number, location = room) => {
    const stats = emptyCharaSlotState();
    stats.CFLAG[CFLAG_ID.現在位置] = locationToRoomId(location)!;
    stats.CFLAG[CFLAG_ID.初期位置] = home;
    return { location, homeLocation: roomIdToLocation(home) ?? undefined, state: stats };
  };
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: {
      charaNum: 0,
      callName: "MatrixMaster",
      ...makeSlot(locationToRoomId(room)!),
    },
    charas: {
      // K82 checks IS_HERE([[蓮子]]). A known off-screen companion is
      // different from a missing character in a partial game state.
      ...(charaNum === 82 ? {
        81: { charaNum: 81, callName: names[81], ...makeSlot(initialRooms[81]!, roomIdToLocation(initialRooms[81]!) ?? "神社:境内") },
      } : {}),
      [charaNum]: {
        charaNum,
        callName: names[charaNum],
        ...makeSlot(initialRooms[charaNum] ?? 0),
      },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

function rng(sequence: readonly number[] = []) {
  let cursor = 0;
  return {
    next: () => 0,
    int: (max: number) => {
      const raw = sequence[cursor++] ?? 0;
      return max > 0 ? ((raw % max) + max) % max : 0;
    },
    pick: <T>(values: readonly T[]) => values[0]!,
  };
}

function resolveSample(
  router: DialogueRouter,
  charaNum: number,
  category: "COMMAND" | "EVENT",
  key: string,
  state: Readonly<GameState>,
): KojoResolution {
  const id = Number(key.split(":")[1]);
  expect(id).toBeGreaterThanOrEqual(0);
  switch (category) {
    case "COMMAND":
      return router.collectDetailed!(charaNum, id, state, rng());
    case "EVENT":
      return router.resolveEventKojoDetailed!(charaNum, id, state, rng());
  }
}

function resolveRouteSample(
  router: DialogueRouter,
  charaNum: number,
  sample: KojoRosterRouteSample,
  state: Readonly<GameState>,
): unknown {
  switch (sample.category) {
    case "COMMAND":
      return router.collectDetailed!(charaNum, sample.commandNo, state, rng());
    case "EVENT":
      return router.resolveEventKojoDetailed!(charaNum, sample.arm, state, rng());
    case "SP_EVENT":
      return router.resolveSpEventKojoDetailed!(charaNum, sample.subid, state, rng());
    case "ENCOUNTER":
      return router.resolveEncounterKojoDetailed!(charaNum, state, rng());
    case "MARK":
      return router.resolveMarkKojoDetailed!(charaNum, sample.level, state, rng());
    case "COUNTER":
      return router.resolveCounterKojoDetailed!(charaNum, sample.action, state, rng());
    case "PALAM":
      return router.resolvePalamKojoDetailed!(
        charaNum,
        sample.kind,
        sample.detail,
        state,
        rng(),
      );
    case "IRAI":
      return router.resolveIraiKojo!(
        charaNum,
        sample.role,
        sample.scene,
        sample.iraiId,
        state,
        rng(),
      );
    case "DIARY":
      switch (sample.mode) {
        case "EXIST":
          return router.hasDiaryKojo!(charaNum, state, rng());
        case "TEXT":
          return router.resolveDiaryKojoDetailed!(
            charaNum,
            sample.page,
            state,
            rng(),
          );
        case "HAPPEN":
          return router.resolveDiaryHappen!(charaNum, sample.page, state, rng());
      }
  }
}

function applyRouteSampleContext(
  state: GameState,
  sample: KojoRosterRouteSample,
): void {
  delete state.dish;
  setTflag(state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, 0);
  if (state.turnContext) {
    // USERCOM → undress (820) → EVENT:28 uses FIRSTTIME(SELECTCOM).
    if (sample.category === "EVENT" && sample.arm === 28) state.turnContext.selectCom = 820;
    else delete state.turnContext.selectCom;
  }
  if (sample.category !== "COMMAND") return;
  // Commands supply these before consulting personal text, including the
  // meal snapshot after the guests have eaten. Keep the harness realistic.
  if ([413, 414, 415].includes(sample.commandNo)) {
    state.dish = seedDish({ name: "饭团", type: "主食" });
  }
  if (sample.commandNo === 332) setTflag(state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐, 51);
  setTflag(
    state,
    TFLAG_ID.派生コマンド,
    sample.commandKind === "SCOM" ? 1 : 0,
  );
}

function resolveInteractiveSample(
  router: DialogueRouter,
  charaNum: number,
  sample: KojoRosterRouteSample,
  state: Readonly<GameState>,
  choices: readonly number[],
  rngSequence: readonly number[] = [],
): InteractiveKojoResolution {
  switch (sample.category) {
    case "COMMAND":
      return router.collectInteractive!(
        charaNum,
        sample.commandNo,
        state,
        rng(rngSequence),
        choices,
      );
    case "EVENT":
      return router.resolveEventKojoInteractive!(
        charaNum,
        sample.arm,
        state,
        rng(rngSequence),
        undefined,
        choices,
      );
    case "SP_EVENT":
      return router.resolveSpEventKojoInteractive!(
        charaNum,
        sample.subid,
        state,
        rng(rngSequence),
        undefined,
        choices,
      );
    case "ENCOUNTER":
      return router.resolveEncounterKojoInteractive!(
        charaNum,
        state,
        rng(rngSequence),
        choices,
      );
    case "MARK":
      return router.resolveMarkKojoInteractive!(
        charaNum,
        sample.level,
        state,
        rng(rngSequence),
        choices,
      );
    case "COUNTER":
      return router.resolveCounterKojoInteractive!(
        charaNum,
        sample.action,
        state,
        rng(rngSequence),
        choices,
      );
    case "PALAM":
      return router.resolvePalamKojoInteractive!(
        charaNum,
        sample.kind,
        sample.detail,
        state,
        rng(rngSequence),
        undefined,
        choices,
      );
    case "DIARY":
      if (sample.mode === "TEXT") {
        return router.resolveDiaryKojoInteractive!(
          charaNum,
          sample.page,
          state,
          rng(rngSequence),
          undefined,
          choices,
        );
      }
      break;
    case "IRAI":
      break;
  }
  throw new Error(`route is not interactive: ${JSON.stringify(sample)}`);
}

function candidateRngSequences(): number[][] {
  const out: number[][] = [[]];
  for (let length = 1; length <= 3; length += 1) {
    const build = (prefix: number[]): void => {
      if (prefix.length === length) {
        out.push(prefix);
        return;
      }
      for (let value = 0; value < 4; value += 1) {
        build([...prefix, value]);
      }
    };
    build([]);
  }
  return out;
}

function candidateInteractiveStates(base: GameState): GameState[] {
  const states = [base];
  for (const weatherIndex of [4, 5, 6, 7, 8, 10, 11, 12]) {
    const candidate = structuredClone(base);
    candidate.master.location = "神社:境内";
    for (const slot of Object.values(candidate.charas)) {
      slot.location = "神社:境内";
      slot.state.TALENT[143] = 4;
      slot.state.TCVAR[142] = 1;
      slot.state.CFLAG[340] = 900;
    }
    ensureWeatherState(candidate).gensokyoWeatherSystem.fill(weatherIndex);
    states.push(candidate);
  }
  return states;
}

describe("P3 roster browser/cache parity", () => {
  it("keeps each daily SUCCESS hook transactional across Browser, KojoCache and Tauri", async () => {
    const { browser, cache, tauri, names, kojoIndex } = await loadRouters();
    let checked = 0, resolved = 0;
    const routable = new Set(KOJO_ROSTER_MATRIX.filter(x => x.sample).map(x => x.charaNum));
    for (const [key, variants] of Object.entries(kojoIndex.variants)) {
      const id = Number(key);
      if (!routable.has(id)) continue;
      for (const variant of variants) for (const tag of Object.keys(variant.successes ?? {})) {
        const no = Number(tag);
        for (const love of [0, 1]) {
          const state = beginTurnContext(stateFor(id, names), no);
          beginKojoExecutionFrame(state, 0, id, no);
          state.selectedKojoVariants = { [id]: variant.variantCode };
          state.dish = seedDish({ type: "主食", name: "米饭", basepoint: 500 });
          state.charas[id]!.state.TALENT[TALENT_ID.恋慕] = love;
          const original = structuredClone(state);
          const probe = (r: DialogueRouter) => r.resolveSuccessKojoDetailed!(id, no, state, createRng(no + love * 4456));
          const expected = probe(browser);
          const label = `K${id} v${variant.variantCode} COM${no} love=${love}`;
          expect(probe(cache), label).toEqual(expected);
          expect(probe(tauri), label).toEqual(expected);
          expect(state, label).toEqual(original);
          if (expected.status === "resolved") resolved++;
          else expect(expected, label).toMatchObject({ lines: [], effects: [] });
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThanOrEqual(454);
    expect(resolved).toBeGreaterThan(380);
  }, 120_000);

  it("does not present the author's COM356 refusal after AI mode drops the decision", async () => {
    const { browser, cache, tauri, names } = await loadRouters();
    for (const dialogueRouter of [browser, cache, tauri]) {
      const state = beginTurnContext(stateFor(30, names), 356);
      beginKojoExecutionFrame(state, 0, 30, 356);
      state.selectedKojoVariants = { 30: "0" };
      state.master.state.BASE[BASE_ID.気力] = 1000;
      state.charas[30]!.state.CFLAG[CFLAG_ID.既成事実] = 2;
      state.charas[30]!.state.ABL[ABL_ID.露出癖] = 3;
      const decision = (snapshot: GameState) => resolvePersonalDecision({
        state: snapshot, target: 30, actor: 0, commandNo: 356, dialogueRouter, now: () => 0, rng: createRng(11),
      });
      const offline = decision(state);
      expect(offline?.code).toBe(-1);
      expect(offline!.events.length).toBeGreaterThan(0);
      const agentRuntime = createAgentRuntimeState();
      agentRuntime.settings.masterEnabled = true;
      for (const ai of [{ ...state, aiPresentationActive: true }, { ...state, agentRuntime }]) {
        const result = dialogueRouter.resolveSuccessKojoDetailed!(30, 356, ai, createRng(11));
        expect(result).toMatchObject({ status: "gated", lines: [], effects: [] });
        expect(decision(ai)).toBeUndefined();
      }
      expect(getTflag(state, TFLAG_ID.口上によるCOM成否判定)).toBe(0);

      // While working, the same refusal uses the current job label and a one-time receipt.
      state.time.tickValue = 600;
      state.time.hourOfDay = 10;
      const slot = state.charas[30]!.state;
      // COM_ABLE356 checks the current action. The author can still check the shift when off task.
      slot.CFLAG[CFLAG_ID.行动] = 0;
      slot.CFLAG[CFLAG_ID.职种] = JOB_ID.教養;
      slot.TCVAR[TCVAR_ID.工作開始] = 540;
      slot.TCVAR[TCVAR_ID.工作結束] = 1140;
      slot.BASE[BASE_ID.仕事量] = 700;
      slot.MAXBASE[BASE_ID.憤怒] = 900;
      for (const ai of [{ ...state, aiPresentationActive: true }, { ...state, agentRuntime }]) {
        expect(decision(ai)).toBeUndefined();
      }
      const refused = decision(state)!;
      expect(refused.code).toBe(-1);
      expect(refused.events.some(event => event.kind === "DIALOGUE_LINE" && event.text.includes("裁判"))).toBe(true);
      const after = refused.state.charas[30]!.state;
      expect(after.BASE[BASE_ID.憤怒]).toBe(600);
      expect(after.CFLAG[CFLAG_ID.延迟]).toBe(840);
      expect(refused.state.kojoMemory?.[30]?.once['"邪魔"']).toBe(true);
      expect(state.kojoMemory?.[30]?.once['"邪魔"']).toBeUndefined();
      // A subsequent interruption invokes a separate command. Do not apply its prefix.
      expect(dialogueRouter.resolveSuccessKojoDetailed!(30, 356, refused.state, createRng(11)))
        .toMatchObject({ status: "unsupported", effects: [], lines: [] });
      expect(decision(refused.state)).toBeUndefined();
      expect(after.BASE[BASE_ID.憤怒]).toBe(600);
    }
  }, 120_000);

  it("uses the read-only Eiki case 2 query without writing a relationship", async () => {
    const { browser, cache, tauri, names } = await loadRouters();
    for (const dialogueRouter of [browser, cache, tauri]) {
      const state = beginTurnContext(stateFor(30, names), 352);
      beginKojoExecutionFrame(state, 0, 30, 352);
      const flags = state.charas[30]!.state.CFLAG;
      flags[CFLAG_ID.K30_拒绝多重恋爱] = 1;
      const query = () => resolvePersonalDecision({
        state, target: 30, actor: 0, commandNo: 352, dialogueRouter, now: () => 0, rng: createRng(1),
      });
      expect(query()?.code).toBe(0);
      state.master.state.TALENT[TALENT_ID.恋人] = 2;
      for (const [mask, arm] of [[0, 1], [2, 2]] as const) {
        flags[CFLAG_ID.K30_分手标记] = mask;
        const res = query()!;
        expect(res.code).toBe(-1);
        expect(getTflag(res.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(arm);
        expect(res.state.master.state.TALENT[TALENT_ID.恋人]).toBe(2);
      }
      state.charas[30]!.state.TALENT[TALENT_ID.妻] = 1;
      expect(query()?.code).toBe(0);
      expect(getTflag(state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(0);
    }
  }, 120_000);

  it("commits finite win credits and scene rolls only in the original rules", async () => {
    const { browser, cache, tauri, names } = await loadRouters();
    for (const dialogueRouter of [browser, cache, tauri]) {
      const fresh = (id: number, commandNo = 300) => {
        const state = beginTurnContext(stateFor(id, names), commandNo);
        beginKojoExecutionFrame(state, 0, id, commandNo);
        return state;
      };
      const pre = (state: GameState, target: number, commandNo = 300) => resolvePersonalDecision({
        state, target, actor: 0, commandNo, dialogueRouter, now: () => 0, rng: createRng(1),
      });
      const mokou = fresh(61);
      mokou.charas[62] = stateFor(62, names).charas[62]!;
      mokou.charas[62]!.state.TCVAR[TCVAR_ID.弾幕勝負結果] = 1;
      expect(pre({ ...mokou, aiPresentationActive: true }, 61)).toBeUndefined();
      for (const mask of [7, 15, 31, 63, 127, 127]) {
        const res = pre(mokou, 61)!;
        const result = res.state.charas[61]!.state.CFLAG[CFLAG_ID.K61_胜负后判定];
        expect(result).toBe(mask);
        const flags = mokou.charas[61]!.state.CFLAG;
        expect(res.code).toBe(flags[CFLAG_ID.K61_胜负后判定] === mask ? 0 : 1);
        flags[CFLAG_ID.K61_胜负后判定] = mask;
      }
      const koishi = fresh(38);
      koishi.selectedKojoVariants = { 38: "1" };
      const roll = pre(koishi, 38)!;
      const f = roll.state.charas[38]!.state.CFLAG;
      expect(f[CFLAG_ID.K38_指令]).toBe(300);
      expect(f[CFLAG_ID.K38_场景]).toBeGreaterThan(0);
      expect(f[roll.code > 0 ? CFLAG_ID.信頼度 : CFLAG_ID.好感度]).toBe(roll.code);
      expect(pre({ ...koishi, aiPresentationActive: true }, 38)).toBeUndefined();
      const drink = fresh(70, 332);
      drink.charas[70]!.state.BASE[BASE_ID.酒気] = 100;
      const saved = pre(drink, 70, 332)!;
      expect(saved.state.charas[70]!.state.TCVAR[TCVAR_ID.K70_饮酒前酒气]).toBeUndefined();
      const work = fresh(142, 304);
      expect(pre(work, 142, 304)?.state.time.tickValue).toBe(work.time.tickValue + 30);
      expect(pre({ ...work, aiPresentationActive: true }, 142, 304)).toBeUndefined();
    }
  }, 120_000);

  it("applies the cook's selected script only when 4.980 results are active", async () => {
    const { browser, cache, tauri, names } = await loadRouters();
    for (const router of [browser, cache, tauri]) {
      const st = beginTurnContext(stateFor(49, names), 415);
      st.selectedKojoVariants = { 49: "3" };
      st.dish = seedDish({ type: "主食", name: "米饭", basepoint: 500, drg: 41 });
      const serve = (state: GameState) => serveMealHandlerEntry.handler({
        state, target: 49, actor: 0, commandNo: 415, dialogueRouter: router, now: () => 0, rng: createRng(3),
      });
      const r = serve(st);
      expect(r.outcome).toBe("noop");
      expect(getTflag(r.state, TFLAG_ID.SELECTCOM的分岐)).toBe(-2);
      expect(r.state.time.tickValue).toBe(st.time.tickValue);
      expect(r.state.dish).toEqual(st.dish);
      expect(r.state.charas[49]!.state.TCVAR).toEqual(st.charas[49]!.state.TCVAR);
      const ai = serve({ ...st, aiPresentationActive: true });
      expect(ai.outcome).toBe("ok");
      expect(ai.state.time.tickValue).toBe(st.time.tickValue + 40);
      expect(getTflag(ai.state, TFLAG_ID.口上によるCOM成否判定)).toBe(0);
      const trusted = structuredClone(st);
      trusted.charas[49]!.state.TALENT[TALENT_ID.恋慕] = 1;
      expect(serve(trusted).outcome).toBe("ok");
    }
  }, 120_000);

  it("returns the authored IRAI 16 rates, exclusions and result strings across all three routers", async () => {
    const { browser, cache, tauri, names } = await loadRouters();
    for (const [id, code, percent, excluded] of [
      [30, "", 100, Array.from({ length: 22 }, (_, i) => i + 1)],
      [59, "1", 10, [5, 6, 13, 19]], [105, "", 100, []], [111, "", 50, []],
    ] as const) {
      const st = stateFor(id, names);
      st.selectedKojoVariants = { [id]: code };
      const irai = makeIraiId(id, 16);
      const resolve = (scene: string, seed: number) => {
        const [first, ...others] = [browser, cache, tauri].map(router =>
          router.resolveIraiKojoDetailed!(id, "TARGET", scene, irai, st, createRng(seed)));
        for (const other of others) expect(other).toEqual(first);
        expect(first!.status).toBe("resolved");
        expect(first!.effects).toEqual([]);
        return first!.advice;
      };
      expect(resolve("口上委託率", 0)).toEqual({ kind: "rate", percent, excluded });
      const seen = new Set<string>();
      for (const love of [0, 1]) {
        st.time.season = love ? 3 : 1;
        const talents = st.charas[id]!.state.TALENT;
        talents[TALENT_ID.恋人] = talents[TALENT_ID.思慕] = love;
        for (let seed = 0; seed < 24; seed++) {
          const result = resolve("口上専用", seed);
          if (result?.kind !== "topic") throw new Error("missing topic for " + id);
          expect(result.options).toHaveLength(3);
          expect([result.question, ...result.options].every(x => x.trim() && !/[%{}]/.test(x))).toBe(true);
          seen.add(result.question);
        }
      }
      expect(seen.size).toBeGreaterThan(1);
    }
  });

  it("keeps Reimu COM:0 and COM:300 parity through the Tauri adapter", async () => {
    const { browser, cache, names, tauri } = await loadRouters();
    const state = stateFor(1, names);
    for (const commandNo of [0, 300]) {
      const browserResult = browser.collectDetailed!(1, commandNo, state, rng());
      expect(cache.collectDetailed!(1, commandNo, state, rng())).toEqual(browserResult);
      expect(tauri.collectDetailed!(1, commandNo, state, rng())).toEqual(browserResult);
    }
  }, 30_000);

  it.each([true, false])("reaches the workplace invitation after the weather topic with AI=%s", async (aiPresentationActive) => {
    const { browser, cache, names, tauri } = await loadRouters();
    const initial = stateFor(63, names);
    initial.aiPresentationActive = aiPresentationActive;
    initial.time = { tickValue: 800, dayIndex: 32, date: 20, hourOfDay: 13 };
    initial.dailyEventFlags = { 28: 1 };
    initial.charas[63]!.state.TALENT[TALENT_ID.思慕] = 1;
    for (const id of [73, 93]) {
      const friend = stateFor(id, names).charas[id]!;
      friend.state.ABL[ABL_ID.親密] = 2;
      initial.charas[id] = friend;
    }
    const replay = (router: DialogueRouter) => {
      const talk = (state: GameState, choices: number[] = []) =>
        router.collectInteractive!(63, 300, state, rng(), choices);
      const weather = talk(initial);
      expect(weather.status).toBe("resolved");
      expect(weather.pending).toBeNull();
      const next = applyKojoEffects(initial, weather.effects);
      expect(next.charas[63]!.state.TCVAR[TCVAR_ID.K63_天气话题] ?? 0).toBe(aiPresentationActive ? 0 : 1);
      const offer = talk(next);
      expect(offer.pending?.options).toHaveLength(2);
      const answer = talk(next, [0]);
      expect(answer.status).toBe("resolved");
      const end = applyKojoEffects(next, answer.effects);
      expect(end.dlcSavedata?.[SAVEDATA_KEY.K63_KENGAKU]).toBe(1);
      expect(end.charas[63]!.state.TALENT[TALENT_ID.心情] ?? 0).toBe(aiPresentationActive ? 0 : 1);
      runDayEnd(end);
      expect(end.charas[63]!.state.TCVAR[TCVAR_ID.K63_天气话题]).toBeUndefined();
      expect(end.kojoMemory?.[63]?.once['"K63_WEATHER_TODAY"']).toBeUndefined();
      return { weather, offer, answer };
    };
    const expected = replay(browser);
    expect(replay(cache)).toEqual(expected);
    expect(replay(tauri)).toEqual(expected);
  }, 120_000);

  it("delivers the actual COM621 species once on the settlement card, and no phantom catch on a broken line", async () => {
    const { browser, cache, tauri, names } = await loadRouters();
    for (const aiPresentationActive of [true, false]) {
      const state = stateFor(26, names);
      state.selectedKojoVariants = { 26: "1" };
      state.aiPresentationActive = aiPresentationActive;
      state.items = { 37: 1 };
      state.master.state.TALENT[TALENT_ID.釣りLv] = 1;
      state.charas[26]!.state.ABL[ABL_ID.親密] = 5;
      for (const slot of [state.master, state.charas[26]!]) {
        slot.location = "霧之湖";
        slot.state.BASE[BASE_ID.体力] = slot.state.BASE[BASE_ID.気力] = 2000;
      }
      const started = comf621HandlerEntry.handler({
        state, actor: 0, target: 26, commandNo: 621, rng: createRng(1), now: () => 1,
      }).state;
      expect(started.fishingGame?.partner).toBe(26);
      const caught = started.fishingGame!.catch;
      expect(caught.fish?.id).toBeGreaterThan(0);
      for (const outcome of ["landed", "snapped"] as const) {
        const answers = [browser, cache, tauri].map(dialogueRouter => {
          const result = finishFishingSession(started, outcome, 72, () => 2, { dialogueRouter });
          expect(result.events.some(event => event.kind === "DIALOGUE_LINE")).toBe(false);
          const lines = result.settlement?.settlementKojo ?? [];
          expect(lines.filter(l => l.text.includes(caught.name))).toHaveLength(outcome === "landed" ? 1 : 0);
          return lines;
        });
        expect(answers[0]).toEqual(answers[1]);
        expect(answers[1]).toEqual(answers[2]);
      }
    }
  }, 90_000);

  it("settles Eiki's reprimand in the command owner once and never charges AI narration", async () => {
    const { browser, cache, tauri, names } = await loadRouters();
    for (const router of [browser, cache, tauri]) for (const ai of [true, false]) {
      const state = stateFor(30, names);
      state.aiPresentationActive = ai;
      state.charas[17] = stateFor(17, names).charas[17]!;
      const eiki = state.charas[30]!.state;
      const player = state.master.state;
      player.BASE[BASE_ID.体力] = 3000;
      player.BASE[BASE_ID.気力] = player.MAXBASE[BASE_ID.気力] = 900;
      eiki.CFLAG[CFLAG_ID.弱み握り] = 2;
      eiki.CFLAG[CFLAG_ID.信頼度] = 20;
      addPantsTemp(state, 17, 2);
      const ctx = { actor: 0, commandNo: 301, target: 30, state, rng: rng(), rngSeed: 0, now: () => 8, dialogueRouter: router };
      const frame = beginKojoExecutionFrame(state, 0, 30, 301);
      const events = settleCollectionEncounter(state, ctx);
      expect(events.some(e => e.kind === "DIALOGUE_LINE" && e.text.includes("灯笼裤"))).toBe(true);
      expect(state.turnContext?.eikiLectureOwners).toBeUndefined();
      expect(eiki.CFLAG[CFLAG_ID.弱み握り]).toBe(2);
      expect(eiki.CFLAG[CFLAG_ID.信頼度]).toBe(ai ? 20 : 21);
      expect(player.BASE[BASE_ID.体力]).toBe(ai ? 3000 : 2950);
      expect(player.BASE[BASE_ID.気力]).toBe(ai ? 900 : 600);
      expect(state.time.tickValue).toBe(ai ? 0 : 66);
      expect(state.diaryFlags?.[30]?.[5]).toBe(ai ? undefined : 2);
      expect(frame.sourceByChara[30]?.[SOURCE_ID.情愛] ?? 0).toBe(ai ? 0 : 300);
      expect(state.pantsTemp?.[17]?.[2] ?? 0).toBe(ai ? 1 : 0);
      if (!ai) {
        expect(settleCollectionEncounter(state, ctx)).toEqual([]);
        for (const expected of [132, 132]) {
          addPantsTemp(state, 17, 2);
          settleCollectionEncounter(state, ctx);
          expect(state.time.tickValue).toBe(expected);
        }
        expect(eiki.CFLAG[CFLAG_ID.信頼度]).toBe(22);
        expect(player.BASE[BASE_ID.体力]).toBe(2100);
      }
    }
  }, 90_000);

  it("replays Eiki's choices before a single EVENT 31 delivery and preserves the existing collection", async () => {
    const { browser, cache, tauri, names } = await loadRouters();
    for (const router of [browser, cache, tauri]) {
      const state = stateFor(30, names);
      state.time.dayIndex = 7;
      state.charas[17] = stateFor(17, names).charas[17]!;
      state.charas[17]!.state.CFLAG[CFLAG_ID.没穿内裤] = 2;
      const eiki = state.charas[30]!.state;
      eiki.CFLAG[CFLAG_ID.弱み握り] = 5;
      eiki.EQUIP[EQUIP_SLOT.下半身内衣２] = 3;
      addPantsTemp(state, 17, 2);
      const original = structuredClone(state);
      const resolve = (choices: number[]) => router.resolveEventKojoInteractive!(30, 9, state, rng(), [0, 1], choices);
      expect(resolve([]).pending?.options.length).toBe(2);
      expect(router.resolveEventKojoDetailed!(30, 9, state, rng(), [0, 1]).effects).toEqual([]);
      const yes = resolve([0]);
      const no = resolve([1]);
      expect(yes.status, JSON.stringify(yes.diagnostics)).toBe("resolved");
      expect(no.status, JSON.stringify(no.diagnostics)).toBe("resolved");
      expect(state).toEqual(original);
      const yesState = applyKojoEffects(state, yes.effects);
      const noState = applyKojoEffects(state, no.effects);
      const ai = applyKojoEffects({ ...state, aiPresentationActive: true }, yes.effects);
      expect(ai.charas[30]).toEqual(state.charas[30]);
      expect(Object.keys(ai.kojoMemory?.[30]?.progress ?? {}).some(key => key.endsWith(":K30_没收日"))).toBe(false);
      expect(noState.charas[30]!.state.CFLAG[CFLAG_ID.信頼度]).toBe(5);
      expect(noState.charas[30]!.state.TCVAR[TCVAR_ID.K30_保管]).toBeUndefined();
      expect(yesState.charas[30]!.state.TCVAR[TCVAR_ID.K30_保管]).toBe(3);
      expect(yesState.charas[30]!.state.CFLAG[CFLAG_ID.没穿内裤]).toBe(2);
      expect(yesState.charas[30]!.state.EQUIP[EQUIP_SLOT.下半身内衣２]).toBe(0);
      expect(getCollectionCount(yesState, 30, 3)).toBe(0);
      const night = router.resolveEventKojoDetailed!(30, 31, yesState, rng(), [0, 0]);
      expect(night.status, JSON.stringify(night.diagnostics)).toBe("resolved");
      expect(night.lines.some(l => l.text.includes("小熊胖次"))).toBe(true);
      const switched = applyKojoEffects({ ...yesState, aiPresentationActive: true }, night.effects);
      expect(switched.charas[30]!.state.TCVAR[TCVAR_ID.K30_保管]).toBe(3);
      expect(getCollectionCount(switched, 30, 3)).toBe(0);
      const after = applyKojoEffects(yesState, night.effects);
      expect(after.flagStore[FLAG_PANTY_SPECIES]).toBe(1);
      expect(getCollectionCount(applyKojoEffects(after, night.effects), 30, 3)).toBe(1);
      expect(getCollectionCount(after, 30, 3)).toBe(1);
      expect(after.charas[30]!.state.TCVAR[TCVAR_ID.K30_保管] ?? 0).toBe(0);
      const again = router.resolveEventKojoDetailed!(30, 31, after, rng(), [0, 0]);
      expect(getCollectionCount(applyKojoEffects(after, again.effects), 30, 3)).toBe(1);
      const replacement = structuredClone(after);
      replacement.charas[30]!.state.TCVAR[TCVAR_ID.K30_保管] = -1;
      const other = router.resolveEventKojoDetailed!(30, 31, replacement, rng(), [0, 0]);
      expect(other.status, JSON.stringify(other.diagnostics)).toBe("resolved");
      expect(other.lines.some(l => l.text.includes("枕边放着"))).toBe(true);
      const delivered = applyKojoEffects(replacement, other.effects);
      expect(delivered.charas[30]!.state.TCVAR[TCVAR_ID.K30_保管]).toBe(0);
      expect(delivered.flagStore[FLAG_PANTY_SPECIES]).toBe(2);
    }
  }, 90_000);

  it("resolves the selected K36 school visit in all three paths and never leaks the temporary family context", async () => {
    const { browser, cache, tauri, names } = await loadRouters();
    for (const minute of [540, 731, 817]) {
      const s = beginTurnContext(stateFor(36, names), 337);
      beginKojoExecutionFrame(s, 0, 0, 337);
      s.time = { tickValue: 106 * 1440 + minute, hourOfDay: Math.floor(minute / 60), dayIndex: 106, season: 2, date: 9 };
      s.master.location = roomIdToLocation(222)!;
      s.selectedKojoVariants = { 36: "1" };
      s.charas[36]!.state.TALENT[TALENT_ID.育児中] = 1;
      s.flagStore[FLAG_ID.兒童描写] = 1;
      s.children = { 36: [{ id: 1, mother: 36, father: 0, name: "小月", sex: 1, birthdayDay: 37,
        love: 20, independent: false, activity: { action: "授業", tick: s.time.tickValue, hunger: 0 } }] };
      for (const ai of [false, true]) {
        const state = { ...s, ...(ai && { aiPresentationActive: true as const }) };
        const resolve = (router: DialogueRouter) => {
          const r = family337HandlerEntry.handler({ state, actor: 0, target: 0, commandNo: 337, now: () => 1,
            rng: createRng(11), dialogueRouter: router });
          expect(r.state.children![36]![0]!.love).toBe(ai ? 20 : 21);
          expect(r.state.turnContext?.familyVisit).toBeUndefined();
          return r.events.filter(e => e.kind === "DIALOGUE_LINE");
        };
        const lines = resolve(browser);
        expect(lines.length).toBeGreaterThan(0);
        expect(lines.every(l => l.charaNum === 36 && !l.text.includes("%CHILD"))).toBe(true);
        expect(resolve(cache)).toEqual(lines);
        expect(resolve(tauri)).toEqual(lines);
        expect(state.children![36]![0]!.love).toBe(20);
      }
    }
  }, 90_000);

  it("keeps K36 EVENT 9 ownership, choices, gift costs and AI isolation identical across all three paths", async () => {
    const { browser, cache, tauri, names } = await loadRouters();
    for (const mode of ["pending", "no", "yes", "auto", "own", "empty", "ai", "home"]) {
      const state = stateFor(36, names);
      state.selectedKojoVariants = { 36: "1" };
      state.master.homeLocation = mode === "home" ? state.master.location : "神社:境内";
      const target = state.charas[36]!.state;
      target.TALENT[TALENT_ID.恋慕] = 1;
      target.ABL[ABL_ID.欲望] = 5;
      target.EQUIP[EQUIP_SLOT.下半身内衣２] = 6;
      target.CFLAG[CFLAG_ID.睡衣] = 1;
      target.CFLAG[CFLAG_ID.睡衣胖次] = 6;
      if (mode !== "empty") addItem(state, ITEM_PANTY_GAP, 1);
      if (mode === "own") addPantsTemp(state, 36, 5);
      if (mode === "ai") state.aiPresentationActive = true;
      if (["auto", "ai", "home"].includes(mode)) {
        state.flagStore[FLAG_PANTY_GAP_AUTO] = 1;
        addPantsTemp(state, 12, 2);
      }
      const answers = mode === "yes" ? [0] : mode === "no" ? [1] : [];
      const resolve = (router: DialogueRouter) => router.resolveEventKojoInteractive!(
        36, 9, state, rng([1, 1, 1, 1]), [0, 1], answers,
      );
      const before = structuredClone(state);
      const result = resolve(browser);
      expect(resolve(cache), mode).toEqual(result);
      expect(resolve(tauri), mode).toEqual(result);
      expect(state).toEqual(before);
      expect(result.status, mode).toBe("resolved");
      expect(result.lines.length, mode).toBeGreaterThan(0);
      expect(result.pending?.options.length ?? 0, mode).toBe(mode === "pending" ? 2 : 0);
      const accepted = ["auto", "yes", "home"].includes(mode);
      expect(result.effects.some(e => e.kind === "orin-collection"), mode).toBe(accepted);
      const next = applyKojoEffects(state, result.effects);
      expect(getCollectionCount(next, 36, 6), mode).toBe(accepted ? 1 : 0);
      expect(itemCount(next, ITEM_PANTY_GAP), mode).toBe(["auto", "yes", "empty"].includes(mode) ? 0 : 1);
      const after = next.charas[36]!.state;
      expect(after.EQUIP[EQUIP_SLOT.下半身内衣２]).toBe(accepted ? 0 : 6);
      expect(after.CFLAG[CFLAG_ID.睡衣胖次]).toBe(accepted ? 0 : 6);
      expect(after.CFLAG[CFLAG_ID.K36_收藏赠与] ?? 0).toBe(accepted ? 2 : mode === "own" ? 1 : 0);
      expect(applyKojoEffects(next, result.effects)).toEqual(next);
      if (accepted) {
        const switched = { ...state, aiPresentationActive: true };
        expect(applyKojoEffects(switched, result.effects)).toEqual(switched);
        const stale = structuredClone(state);
        stale.charas[36]!.state.EQUIP[EQUIP_SLOT.下半身内衣２] = 3;
        expect(applyKojoEffects(stale, result.effects)).toEqual(stale);
      }
    }
  });

  it("replays start-of-game updates and their legacy choices with and without AI on every adapter", async () => {
    const { browser, cache, tauri, names, kojoIndex } = await loadRouters();
    let variantsChecked = 0;
    let branches = 0;
    const affinityWriters = new Set<number>();
    const base = stateFor(17, names);
    for (const key of Object.keys(names)) {
      const id = Number(key);
      base.charas[id] = stateFor(id, names).charas[id]!;
      base.charas[id]!.state.TALENT[TALENT_ID.性別] = 1;
    }
    for (const [key, variants] of Object.entries(kojoIndex.variants)) {
      const owner = Number(key);
      if (!names[owner]) continue;
      for (const variant of variants) {
        if (!variant.update) continue;
        variantsChecked++;
        for (const ai of [false, true]) {
          const state = structuredClone(base);
          state.selectedKojoVariants = { [owner]: variant.variantCode };
          if (ai) state.aiPresentationActive = true;
          // Force the original 60 / 142 legacy repair branches, independently
          // of any table injected by another test. Exercise 70's six friends.
          state.kojoAffinities = { 142: { 27: 140 }, 60: { 64: 80 }, 70: { 80: 0 } };
          state.charas[owner]!.state.CFLAG[CFLAG_ID.认识] = 1;
          if (owner === 60) {
            const ability = state.charas[60]!.state.ABL;
            ability[ABL_ID.清扫技能] = 2;
            ability[ABL_ID.話術技能] = 3;
            ability[ABL_ID.教養] = 4;
            state.diaryMaxPage = { 60: 4 };
            state.diaryPageSet = { 60: { 1: 2, 2: 4, 3: 1, 4: 3 } };
            state.diaryFlags = { 60: { 1: 1, 2: 2, 3: 3, 4: 1 } };
          }
          const queue: number[][] = [[]];
          const before = JSON.stringify(state);
          while (queue.length) {
            const choices = queue.shift()!;
            const label = [owner, variant.variantCode, ai, choices].join("/");
            expect(choices.length, label).toBeLessThan(8);
            const run = (router: DialogueRouter) => router.resolveUpdateKojoInteractive!(
              owner, state, createRng(1234), choices,
            );
            const actual = run(browser);
            expect(run(cache), label).toEqual(actual);
            expect(run(tauri), label).toEqual(actual);
            expect(actual.diagnostics, label).toEqual([]);
            expect(["resolved", "gated"], label).toContain(actual.status);
            expect(actual.lines.map(l => l.text).join(""), label).not.toMatch(/\{[^}]+\}|%FORMAT_VERSION|TOSTR\(/);
            if (actual.pending) {
              for (let choice = 0; choice < actual.pending.options.length; choice++) queue.push([...choices, choice]);
              continue;
            }
            branches++;
            if (owner === 60) {
              if (ai) {
                expect(actual.effects, label).toEqual([]);
              } else {
                const after = applyKojoEffects(state, actual.effects);
                const slot = after.charas[60]!.state;
                expect(slot.EXP[EXP_ID.清掃経験], label).toBe(50);
                expect(slot.EXP[EXP_ID.会話経験], label).toBe(200);
                expect(slot.ABL[ABL_ID.教養], label).toBe(3);
                expect(slot.EXP[EXP_ID.学習経験], label).toBe(200);
                expect(after.diaryFlags![60], label).toEqual({ 1: 0, 2: 2, 3: 0, 4: 0 });
                expect(after.diaryPageSet![60], label).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0 });
                const switched = { ...state, aiPresentationActive: true };
                expect(applyKojoEffects(switched, actual.effects), label).toEqual(switched);
              }
            }
            if (actual.effects.some(e => e.kind === "npc-affinity")) {
              expect(ai, label).toBe(false);
              affinityWriters.add(owner);
            }
            if (ai) {
              // Diary slots and page mappings are presentation progress.
              // No CFLAG, TALENT, EXP, NPC compatibility or other stats.
              const gameplay = actual.effects.filter(e => {
                if (e.kind === "dialogue-progress") {
                  return e.charaNum !== owner || !validKojoProgress(owner, e.key, e.value);
                }
                if (["memory", "display-name", "string-set", "eiki-diary"].includes(e.kind)) return false;
                return !("target" in e) || !["DIARY", "MAX_DIARY_PAGE", "PAGESET"].includes(e.target.ns);
              });
              expect(gameplay, label).toEqual([]);
            }
          }
          expect(JSON.stringify(state)).toEqual(before);
        }
      }
    }
    expect(variantsChecked).toBe(43);
    expect(branches).toBeGreaterThan(2 * variantsChecked);
    expect([...affinityWriters].sort((a,b) => a - b)).toEqual([36,60,70,73,142]);
  }, 120_000);

  it("plays each active diary variant from nightly checks through readable chapters on all three paths", async () => {
    const { browser, cache, tauri, names, kojoIndex } = await loadRouters();
    let diaries = 0;
    let chapters = 0;
    for (const [key, variants] of Object.entries(kojoIndex.variants)) {
      const owner = Number(key);
      if (!names[owner]) continue;
      for (const variant of variants) {
        if (!variant.diaryExist) continue;
        const label = key + "/" + variant.variantCode;
        const state = stateFor(owner, names);
        state.homeLocation = state.master.homeLocation;
        for (const id of [1, 14, 30, 49, 60, 70, 80, 160]) {
          state.charas[id] ??= stateFor(id, names).charas[id]!;
        }
        state.selectedKojoVariants = { [owner]: variant.variantCode };
        state.charas[30]!.state.TALENT[TALENT_ID.キス未経験] = 1;
        state.charas[14]!.state.CFLAG[CFLAG_ID.认识] = 1;
        const inspect = (router: DialogueRouter) => {
          const check = router.resolveDiaryHook!(owner, "before-check", state, rng());
          expect(check.status, label + JSON.stringify(check.diagnostics)).not.toBe("unsupported");
          const before = runCharaDiaryBeforeCheck(state, router, rng(), [owner]);
          const { state: after, events } = runCharaDiaryAfterTrain(before, router, rng(), [owner], () => 0);
          const pages = readableDiaryPages(after, owner).map(({ page, slot }) => {
            const result = router.resolveDiaryKojoInteractive!(owner, page, after, rng(), [page, slot], [], "指令");
            expect(result.status, label + "/" + page + JSON.stringify(result.diagnostics)).not.toBe("unsupported");
            return { page, slot, result };
          });
          return { check, events, pages, flags: after.diaryFlags, slots: after.diaryPageSet };
        };
        const result = inspect(browser);
        expect(inspect(cache), label + " cache").toEqual(result);
        expect(inspect(tauri), label + " tauri").toEqual(result);
        expect(state.diaryFlags).toBeUndefined();
        if (owner === 70) {
          expect(result.pages.find(p => p.page === 1)?.result.lines.map(line => line.text))
            .toContain("今天阿求给了我一本手记。");
        }
        if (owner === 14) {
          expect(Object.keys(variant.diaryHappens ?? {})).toHaveLength(33);
          expect(result.events.length).toBeGreaterThan(2);
          expect(state.charas[14]!.state.CFLAG[CFLAG_ID.K14_初遇记录]).toBeUndefined();
        }
        chapters += result.pages.length;
        diaries++;
      }
    }
    console.log("DIARY_READER", { diaries, chapters });
    expect(diaries).toBeGreaterThanOrEqual(23);
    expect(chapters).toBeGreaterThanOrEqual(40);
  }, 90_000);

  it.each([false, true])("stores K30's first meeting and later 思慕 diary without duplicate gameplay writes (AI %s)", async ai => {
    const { browser, cache, tauri, names } = await loadRouters();
    const state = stateFor(30, names);
    state.homeLocation = state.master.homeLocation;
    state.aiPresentationActive = ai;
    state.time.dayIndex = 13;
    state.charas[30]!.state.TALENT[TALENT_ID.キス未経験] = 1;
    for (const router of [browser, cache, tauri]) {
      const meeting = router.resolveEncounterKojoInteractive!(30, state, rng(), []);
      expect(meeting.status).toBe("resolved");
      const after = applyKojoEffects(state, meeting.effects);
      expect(after.diaryFlags?.[30]?.[50]).toBe(3);
      expect(after.diaryPageSet?.[30]).toEqual({ 1: 50 });
      expect(after.charas[30]!.state.CFLAG[CFLAG_ID.K30_初遇家主]).toBe(ai ? undefined : 1);
      const repeat = applyKojoEffects(after, meeting.effects);
      expect(repeat.diaryPageSet).toEqual(after.diaryPageSet);
      expect(repeat.kojoStrings).toEqual(after.kojoStrings);
      after.time.dayIndex = 20;
      after.master.callName = "新名字";
      after.charas[30]!.state.TALENT[TALENT_ID.思慕] = 1;
      const check = runCharaDiaryBeforeCheck(after, router, rng(), [30]);
      expect(check.diaryFlags?.[30]?.[20]).toBe(2);
      const finished = runCharaDiaryAfterTrain(check, router, rng(), [30], () => 0);
      expect(finished.state.diaryFlags?.[30]?.[20]).toBe(1);
      expect(finished.state.diaryPageSet?.[30]).toEqual({ 1: 50, 2: 20 });
      const rerun = runCharaDiaryBeforeCheck(finished.state, router, rng(), [30]);
      expect(rerun.diaryFlags).toEqual(finished.state.diaryFlags);
      expect(rerun.kojoStrings).toEqual(finished.state.kojoStrings);
      const page = router.resolveDiaryKojoInteractive!(30, 50, rerun, rng(), [50, 1], [], "指令");
      expect(page.status).toBe("resolved");
      // Page 50 uses CALLNAME:MASTER for its current address. The old
      // name remains available to lines using DIARY_DATA(..., 3).
      expect(page.lines.some(line => line.text.includes("新名字"))).toBe(true);
      expect(eikiDiaryField(rerun, 50, 3)).toBe("MatrixMaster桑");
      expect(eikiDiaryField(rerun, 20, 3)).toBe("新名字");
    }
  });

  it("replays every selected SUIKA and MUSHI_BATTLE variant with the same registers on all adapters", async () => {
    const { browser, cache, tauri, names, kojoIndex } = await loadRouters();
    const totals = { SUIKA: 0, MUSHI_BATTLE: 0 };
    const voiced = { SUIKA: 0, MUSHI_BATTLE: 0 };
    for (const [key, variants] of Object.entries(kojoIndex.variants)) {
      const id = Number(key);
      for (const variant of variants) {
        for (const category of ["SUIKA", "MUSHI_BATTLE"] as const) {
          if (!variant.minigames?.[category]) continue;
          totals[category]++;
          const state = stateFor(id, names);
          state.selectedKojoVariants = { [id]: variant.variantCode };
          const original = structuredClone(state);
          const stages = category === "SUIKA" ? ["近い","前","そこだ！","衝突","結果"] :
            ["試合前","戦場に出した","攻撃時","倒れた時","敗退時","タイマン：勝ち",
             "タイマン：負け","チーム戦：勝ち","チーム戦：負け","バトルロイヤル：優勝","バトルロイヤル：２位以下"];
          for (const stage of stages) {
            const arg = /負け|２位以下/.test(stage) ? 2 : 1;
            const speaker = (router: DialogueRouter) => router.resolveMinigameKojoDetailed!(
              id, category, stage, state, rng(), arg, category === "MUSHI_BATTLE" ? "独角仙" : undefined);
            const label = [id, variant.variantCode, category, stage].join("/");
            const bundle = speaker(browser);
            expect(speaker(cache), label).toEqual(bundle);
            expect(speaker(tauri), label).toEqual(bundle);
            expect(bundle.status, label + JSON.stringify(bundle.diagnostics)).not.toBe("unsupported");
            if (bundle.lines.length > 0) voiced[category]++;
          }
          expect(state).toEqual(original);
          state.disabledKojo = { [id]: true };
          for (const router of [browser, cache, tauri]) {
            expect(router.resolveMinigameKojoDetailed!(id, category, stages[0]!, state, rng()))
              .toMatchObject({ status: "gated", effects: [], lines: [] });
          }
        }
      }
    }
    expect(totals.SUIKA).toBeGreaterThanOrEqual(50);
    expect(totals.MUSHI_BATTLE).toBeGreaterThanOrEqual(65);
    expect(voiced.SUIKA).toBeGreaterThan(0);
    expect(voiced.MUSHI_BATTLE).toBeGreaterThan(0);
  }, 120_000);

  it("agrees for every routable character's deterministic default sample", async () => {
    const samples = KOJO_ROSTER_MATRIX.filter((entry) => entry.sample);
    expect(samples).toHaveLength(124);
    const { browser, cache, names, tauri } = await loadRouters();

    for (const entry of samples) {
      const sample = entry.sample!;
      expect(["COMMAND", "EVENT"]).toContain(sample.category);
      const state = stateFor(entry.charaNum, names);
      const browserResult = resolveSample(
        browser,
        entry.charaNum,
        sample.category as "COMMAND" | "EVENT",
        sample.key,
        state,
      );
      const cacheResult = resolveSample(
        cache,
        entry.charaNum,
        sample.category as "COMMAND" | "EVENT",
        sample.key,
        state,
      );
      const tauriResult = resolveSample(
        tauri,
        entry.charaNum,
        sample.category as "COMMAND" | "EVENT",
        sample.key,
        state,
      );
      expect(cacheResult).toEqual(browserResult);
      expect(tauriResult).toEqual(browserResult);
    }
  }, 30_000);

  it("reports every no-content roster entry as not-authored across adapters", async () => {
    const noContent = KOJO_ROSTER_MATRIX.filter((entry) => entry.availability !== "routable");
    expect(noContent).toHaveLength(21);
    const { browser, cache, names, tauri } = await loadRouters();

    for (const entry of noContent) {
      const state = stateFor(entry.charaNum, names);
      const browserResult = browser.collectDetailed!(entry.charaNum, 0, state, rng());
      const cacheResult = cache.collectDetailed!(entry.charaNum, 0, state, rng());
      const tauriResult = tauri.collectDetailed!(entry.charaNum, 0, state, rng());
      expect(browserResult).toMatchObject({ status: "not-authored", lines: [], effects: [] });
      expect(cacheResult).toEqual(browserResult);
      expect(tauriResult).toEqual(browserResult);
    }
  }, 30_000);

  it("reports every routable sample as gated without text or effects when KOJO is disabled", async () => {
    const samples = KOJO_ROSTER_MATRIX.filter((entry) => entry.sample);
    const { browser, cache, names, tauri } = await loadRouters();

    for (const entry of samples) {
      const sample = entry.sample!;
      const state = stateFor(entry.charaNum, names);
      state.disabledKojo = { [entry.charaNum]: true };
      const browserResult = resolveSample(
        browser,
        entry.charaNum,
        sample.category as "COMMAND" | "EVENT",
        sample.key,
        state,
      );
      const cacheResult = resolveSample(
        cache,
        entry.charaNum,
        sample.category as "COMMAND" | "EVENT",
        sample.key,
        state,
      );
      const tauriResult = resolveSample(
        tauri,
        entry.charaNum,
        sample.category as "COMMAND" | "EVENT",
        sample.key,
        state,
      );
      expect(browserResult).toMatchObject({ status: "gated", lines: [], effects: [] });
      expect(cacheResult).toEqual(browserResult);
      expect(tauriResult).toEqual(browserResult);
    }
  });

  it("matches every representative route across all 182 routable variants", async () => {
    const { browser, cache, names, tauri } = await loadRouters();
    let checked = 0;
    for (const entry of KOJO_ROSTER_MATRIX) {
      for (const variant of entry.variants) {
        if (variant.availability !== "routable") continue;
        const state = stateFor(entry.charaNum, names);
        state.selectedKojoVariants = {
          [entry.charaNum]: variant.variantId ?? variant.variantCode,
        };
        for (const sample of variant.samples) {
          applyRouteSampleContext(state, sample);
          const label =
            `chara=${entry.charaNum} variant=${variant.variantCode || "(default)"} ` +
            `sample=${JSON.stringify(sample)}`;
          const browserResult = resolveRouteSample(
            browser,
            entry.charaNum,
            sample,
            state,
          );
          expect(
            resolveRouteSample(cache, entry.charaNum, sample, state),
            `cache parity: ${label}`,
          ).toEqual(browserResult);
          expect(
            resolveRouteSample(tauri, entry.charaNum, sample, state),
            `tauri parity: ${label}`,
          ).toEqual(browserResult);
          checked += 1;
        }
      }
    }
    expect(checked).toBe(1587);
  }, 120_000);

  it("classifies and verifies every authored interactive route across adapters", async () => {
    const { browser, cache, names, tauri } = await loadRouters();
    let reachable = 0;
    let strictUnsupported = 0;
    let deferredInteractive = 0;
    const unsupportedRoutes: string[] = [];

    for (const entry of KOJO_ROSTER_MATRIX) {
      for (const variant of entry.variants) {
        for (const sample of variant.choiceRoutes) {
          const state = stateFor(entry.charaNum, names);
          state.selectedKojoVariants = {
            [entry.charaNum]: variant.variantId ?? variant.variantCode,
          };
          applyRouteSampleContext(state, sample);
          const target = state.charas[entry.charaNum]!;
          target.state.CFLAG[30] = 1;
          target.state.TALENT[185] = 1;
          state.master.state.TALENT[2] = 1;

          const label =
            `chara=${entry.charaNum} variant=${variant.variantCode || "(default)"} ` +
            `sample=${JSON.stringify(sample)}`;
          // Same priority as the former flatMap().find(): stop at the first
          // reachable menu, retaining the first unsupported/first terminal
          // route only when every candidate misses.
          const terminalAttempt = (() => {
            const run = (state: GameState, sequence: number[]) => ({ state, sequence,
              result: resolveInteractiveSample(browser, entry.charaNum, sample, state, [], sequence) });
            let first: ReturnType<typeof run> | undefined;
            let unsupported: ReturnType<typeof run> | undefined;
            const sequences = candidateRngSequences();
            for (const candidate of candidateInteractiveStates(state)) {
              for (const sequence of sequences) {
                const attempt = run(candidate, sequence);
                if (attempt.result.pending) return attempt;
                if (attempt.result.status === "unsupported") unsupported ??= attempt;
                first ??= attempt;
              }
            }
            return unsupported ?? first!;
          })();
          const rngSequence = terminalAttempt.sequence;
          const routeState = terminalAttempt.state;
          const browserPaused = terminalAttempt.result;
          expect(
            resolveInteractiveSample(
              cache,
              entry.charaNum,
              sample,
              routeState,
              [],
              rngSequence,
            ),
            `cache pause parity: ${label}`,
          ).toEqual(browserPaused);
          expect(
            resolveInteractiveSample(
              tauri,
              entry.charaNum,
              sample,
              routeState,
              [],
              rngSequence,
            ),
            `tauri pause parity: ${label}`,
          ).toEqual(browserPaused);

          if (!browserPaused.pending) {
            // A route may contain an authored choice in another selector arm
            // while the sampled, valid SELECTCASE path resolves ordinary
            // dialogue. Selector-aware VM execution must not classify that
            // terminal resolved path as unsupported merely because no choice
            // was reached on this replay.
            if (
              browserPaused.status === "resolved" &&
              (browserPaused.lines.length > 0 || browserPaused.effects.length > 0) &&
              browserPaused.unsupportedPredicates.length === 0 &&
              browserPaused.unsupportedEffects.length === 0
            ) {
              reachable += 1;
              continue;
            }
            if (browserPaused.status === "gated") {
              expect(browserPaused).toMatchObject({
                lines: [],
                effects: [],
                pending: null,
              });
              continue;
            }
            if (
              browserPaused.status === "unsupported" &&
              browserPaused.lines.length === 0 &&
              browserPaused.effects.length === 0 &&
              browserPaused.diagnostics.length > 0
            ) {
              // The route is authored and indexed, but its selected branch
              // depends on an unported upstream helper/predicate. This is a
              // safe, observable fail-closed result, not adapter divergence.
              deferredInteractive += 1;
              continue;
            }
            expect(browserPaused, `strict unsupported route: ${label}`).toMatchObject({
              status: "unsupported",
              lines: [],
              effects: [],
              pending: null,
            });
            strictUnsupported += 1;
            unsupportedRoutes.push(
              `${label} diagnostics=${browserPaused.diagnostics.map((entry) => JSON.stringify(entry)).join(" | ")}`,
            );
            continue;
          }

          expect(browserPaused.status, `reachable route: ${label}`).toBe("resolved");
          const pendingBranches = browserPaused.pending.options.map((_, option) => ({
            picks: [option], visited: [browserPaused.pending!.line],
          }));
          let completedBranches = 0;
          let deferredBranches = 0;
          let traversalCount = 0;
          while (pendingBranches.length > 0) {
            const { picks: choices, visited } = pendingBranches.shift()!;
            traversalCount += 1;
            expect(traversalCount, `bounded choice traversal: ${label}`).toBeLessThanOrEqual(256);
            const browserCompleted = resolveInteractiveSample(
              browser,
              entry.charaNum,
              sample,
              routeState,
              choices,
              rngSequence,
            );
            expect(
              resolveInteractiveSample(
                cache,
                entry.charaNum,
                sample,
                routeState,
                choices,
                rngSequence,
              ),
              `cache completion parity: ${label} choices=${choices.join(",")}`,
            ).toEqual(browserCompleted);
            expect(
              resolveInteractiveSample(
                tauri,
                entry.charaNum,
                sample,
                routeState,
                choices,
                rngSequence,
              ),
              `tauri completion parity: ${label} choices=${choices.join(",")}`,
            ).toEqual(browserCompleted);
            if (!browserCompleted.pending && browserCompleted.status === "unsupported") {
              expect(browserCompleted, `deferred choice branch: ${label}`).toMatchObject({
                lines: [],
                effects: [],
                pending: null,
              });
              expect(browserCompleted.diagnostics.length).toBeGreaterThan(0);
              deferredBranches += 1;
              continue;
            }
            expect(
              browserCompleted.lines.slice(0, browserPaused.lines.length),
              `choice prefix: ${label} choices=${choices.join(",")}`,
            )
              .toEqual(browserPaused.lines);
            if (browserCompleted.pending) {
              const line = browserCompleted.pending.line;
              // K109's encounter calls KOJO_OPTION_K109_RESULT_2. This is a
              // DO/LOOP menu with two toggles and an explicit exit. Verify the
              // toggles return to the same prompt, then take the real exit.
              if (entry.charaNum === 109 && sample.category === "ENCOUNTER" && visited.includes(line)) {
                expect(browserCompleted.pending.options.map((item) => item.label).at(-1)).toBe("结束更改");
                expect(visited.filter((value) => value === line)).toHaveLength(1);
                pendingBranches.push({ picks: [...choices, 2], visited: [...visited, line] });
                continue;
              }
              expect(choices.length, `choice depth: ${label}`).toBeLessThan(sample.choiceNodes);
              for (let option = 0; option < browserCompleted.pending.options.length; option += 1) {
                pendingBranches.push({ picks: [...choices, option], visited: [...visited, line] });
              }
            } else {
              completedBranches += 1;
            }
          }
          expect(
            completedBranches + deferredBranches,
            `terminal choice branches: ${label}`,
          ).toBeGreaterThan(0);
          reachable += 1;
        }
      }
    }

    expect(reachable).toBeGreaterThan(0);
    expect(deferredInteractive).toBe(0);
    expect(
      strictUnsupported,
      `unsupported interactive routes:\n${unsupportedRoutes.join("\n")}`,
    ).toBe(0);
  }, 300_000);
});
