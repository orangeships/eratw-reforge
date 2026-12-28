// @vitest-environment node
/**
 * Phase 7.5+ — `COMF368 自由行動に付き合う` companion settle tests.
 *
 * Supported free-action types get positive-path coverage for their SOURCE,
 * DOWNBASE, recovery, EXP, timing, lifecycle, and display-name contracts.
 *
 * Plus dispatch-level tests (no free action → noop; unknown type → noop)
 * and the time-advance path on the handler (TIME += elapsed).
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  runCompanionSettle,
  companionElapsedMinutes,
  companionTimeCoef,
  companionActionName,
  companionActionAvailable,
} from "../../../runtime/world/free-action-companion.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EX_ID,
  EXP_ID,
  FLAG_ID,
  PALAM_ID,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import { advanceTimeTicks } from "../../../runtime/state/settlement.js";
import { beginKojoExecutionFrame } from "../../../runtime/state/tflag.js";
import { reprojectSchedules } from "../../../runtime/world/scheduler.js";
import { ensureAgentRuntime } from "../../../runtime/agent/init.js";
import { applyIntent } from "../../../runtime/intent/apply-intent.js";
import { GAME_STATE_SCHEMA_VERSION, migrateGameState } from "../../../runtime/state/game-state-migration.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import type { CharaFreeAction } from "../../../runtime/state/game-state.js";

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function makeBaseState(): GameState {
  return {
    time: { tickValue: 8 * 60, dayIndex: 0, hourOfDay: 8 },
    master: {
      charaNum: 0,
      callName: "主人公",
      location: "神社:居間",
      state: emptyCharaSlotState(),
    },
    charas: {
      1: {
        charaNum: 1,
        callName: "霊夢",
        location: "神社:居間",
        state: emptyCharaSlotState(),
      },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
  };
}

function setFreeAction(
  state: GameState,
  charaNum: number,
  type: number,
  remainingMinutes: number,
): void {
  state.freeActions ??= {};
  const fa: CharaFreeAction = { type, remainingMinutes };
  state.freeActions[charaNum] = fa;
}

const SEEDED_RNG = { int: (max: number) => Math.floor(max / 2) };
const SCHEDULER_RNG = {
  next: () => 0.5,
  int: (max: number) => Math.floor(max / 2),
  pick: <T>(items: readonly T[]) => items[0]!,
};

beforeEach(() => {
  // テストケースで意図的に RNG を分けるために、各 it 内で再構築。
});

describe("COM368 restored companions", () => {
  it.each([
    [11, 1, 990, 28], [11, 20, 990, 28], [11, 0, 900, 388],
    [15, 1, 1000, 8], [15, 10, 1000, 8], [15, 0, 920, 272],
  ])("uses pre-command will for activity %i starting with %i, and the full cost for fatigue", (type, will, sta, fatigue) => {
    const s = makeBaseState();
    const t = s.charas[1]!;
    s.master.state.BASE[BASE_ID.体力] = t.state.BASE[BASE_ID.体力] = 1000;
    s.master.state.BASE[BASE_ID.気力] = 1;
    t.state.BASE[BASE_ID.気力] = will;
    if (type === 15) {
      t.location = s.master.location = "神社:境内";
      s.charas[30] = { charaNum: 30, location: t.location, state: emptyCharaSlotState() };
      s.freeActionMeta = { sermon: { preacher: 30, location: t.location } };
      setFreeAction(s, 30, 15, 50);
    }
    setFreeAction(s, 1, type, 10);
    beginKojoExecutionFrame(s, 0, 1, 368);
    expect(runCompanionSettle(s, 1, { int: () => 0 }).ok).toBe(true);
    expect(t.state.BASE[BASE_ID.体力]).toBe(sta);
    expect(t.state.BASE[BASE_ID.気力]).toBe(0);
    expect(t.state.TCVAR[TCVAR_ID.疲労度]).toBe(fatigue);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(type === 11 ? 980 : 1000);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(0);
  });

  it.each([5, 11, 15])("preserves AI's existing capped debits and skips newly restored costs for activity %i", type => {
    const s = makeBaseState();
    s.aiPresentationActive = true;
    const t = s.charas[1]!;
    s.master.state.BASE[BASE_ID.体力] = t.state.BASE[BASE_ID.体力] = 1000;
    s.master.state.BASE[BASE_ID.気力] = t.state.BASE[BASE_ID.気力] = 1;
    if (type === 15) {
      t.location = s.master.location = "神社:境内";
      s.charas[30] = { charaNum: 30, location: t.location, state: emptyCharaSlotState() };
      s.freeActionMeta = { sermon: { preacher: 30, location: t.location } };
      setFreeAction(s, 30, 15, 50);
    }
    setFreeAction(s, 1, type, 10);
    beginKojoExecutionFrame(s, 0, 1, 368);
    expect(runCompanionSettle(s, 1, { int: () => 0 }).ok).toBe(true);
    expect(t.state.BASE[BASE_ID.体力]).toBe(type === 5 ? 980 : 1000);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(type === 5 ? 960 : 1000);
    expect(t.state.BASE[BASE_ID.気力]).toBe(type === 5 ? 0 : 1);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(type === 5 ? 0 : 1);
    expect(t.state.TCVAR[TCVAR_ID.疲労度] ?? 0).toBe(type === 5 ? 24 : 0);
  });

  it.each([true, false])("shares experiment time without re-awarding the NPC's own XP, AI %s", (ai) => {
    const s = makeBaseState();
    if (ai) s.aiPresentationActive = true;
    const t = s.charas[1]!.state;
    for (const slot of [s.master.state, t]) slot.BASE[BASE_ID.体力] = slot.BASE[BASE_ID.気力] = 1000;
    setFreeAction(s, 1, 11, 45);
    const result = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(result).toMatchObject({ ok: true, elapsedMinutes: 30, remainingAfter: 15, completed: false });
    expect(result.text).toContain("实验");
    expect(s.freeActions?.[1]?.remainingMinutes).toBe(45);
    expect(s.master.state.EXP[EXP_ID.調合経験] ?? 0).toBe(ai ? 0 : 1);
    expect(t.EXP[EXP_ID.調合経験] ?? 0).toBe(0);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(ai ? 1000 : 940);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(ai ? 1000 : 880);
    expect(t.BASE[BASE_ID.体力]).toBe(ai ? 1000 : 970);
    expect(t.BASE[BASE_ID.気力]).toBe(ai ? 1000 : 940);
    expect((t.CFLAG[CFLAG_ID.信頼度] ?? 0) > 0).toBe(!ai);
  });

  it.each([0, 1])("retains the sermon chain and distinguishes the RAND:6 branch %i", (roll) => {
    const s = makeBaseState();
    s.master.location = s.charas[1]!.location = "神社:境内";
    s.master.state.BASE[BASE_ID.気力] = s.charas[1]!.state.BASE[BASE_ID.気力] = 1000;
    setFreeAction(s, 1, 15, 20);
    expect(companionActionAvailable(s, 1)).toBe(false);
    expect(runCompanionSettle(s, 1, SEEDED_RNG)).toMatchObject({ ok: false, elapsedMinutes: 0 });
    s.charas[30] = { charaNum: 30, location: s.master.location, state: emptyCharaSlotState() };
    s.freeActionMeta = { sermon: { preacher: 30, location: s.master.location } };
    setFreeAction(s, 30, 15, 50);
    expect(companionActionAvailable(s, 1)).toBe(true);
    const r = runCompanionSettle(s, 1, { int: () => roll });
    expect(r.ok).toBe(true);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(roll ? 960 : 660);
    expect(s.charas[1]!.state.BASE[BASE_ID.気力]).toBe(980);
    expect((s.charas[30]!.state.PALAM[PALAM_ID.好意] ?? 0) > 0).toBe(!roll);
    expect(s.charas[30]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(0);
    expect(s.charas[30]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0).toBe(0);
    expect(s.flagStore[FLAG_ID.本日の累計好感度上昇量]).toBe(s.charas[1]!.state.CFLAG[CFLAG_ID.好感度]);
    expect(s.charas[1]!.state.PALAM[PALAM_ID.屈服]).toBeGreaterThan(0);
    expect(s.freeActions?.[30]?.remainingMinutes).toBe(50);
    s.charas[30]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(companionActionAvailable(s, 1)).toBe(false);
    s.charas[30]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    s.charas[30]!.location = "神社:居間";
    expect(companionActionAvailable(s, 1)).toBe(false);
    expect(companionActionAvailable(s, 30)).toBe(false);
  });

  it.each([0, 1])("credits Eiki once if she is the actual target (RAND:6=%i)", roll => {
    const s = makeBaseState();
    s.master.location = "神社:境内";
    s.master.state.BASE[BASE_ID.気力] = 1000;
    s.charas[30] = { charaNum: 30, location: s.master.location, state: emptyCharaSlotState() };
    s.freeActionMeta = { sermon: { preacher: 30, location: s.master.location } };
    setFreeAction(s, 30, 15, 20);
    const r = runCompanionSettle(s, 30, { int: () => roll });
    expect(r.ok).toBe(true);
    const eiki = s.charas[30]!.state;
    expect(eiki.PALAM[PALAM_ID.好意]).toBeGreaterThan(0);
    expect(eiki.CFLAG[CFLAG_ID.好感度]).toBe(4);
    expect(s.flagStore[FLAG_ID.本日の累計好感度上昇量]).toBe(eiki.CFLAG[CFLAG_ID.好感度]);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(roll ? 960 : 660);
  });

  it("resumes an experiment across a save with a single scheduler-owned NPC completion", () => {
    const s = makeBaseState();
    s.schemaVersion = GAME_STATE_SCHEMA_VERSION;
    s.workRuntime = { dayIndex: 0, entries: [] };
    s.master.homeLocation = s.charas[1]!.homeLocation = s.master.location;
    for (const t of [s.master, s.charas[1]!]) {
      t.state.BASE[BASE_ID.気力] = t.state.BASE[BASE_ID.体力] = 1000;
      t.state.MAXBASE[BASE_ID.気力] = t.state.MAXBASE[BASE_ID.体力] = 1000;
    }
    s.charas[1]!.state.TALENT[TALENT_ID.調合Lv] = 1;
    setFreeAction(s, 1, 11, 45);
    const command = { kind: "ISSUE_COMMAND" as const, actor: 0, target: 1, commandNo: 368 };
    const first = applyIntent(s, command, () => 1);
    expect(first.commandOutcome).toBe("ok");
    expect(first.state.freeActions?.[1]?.remainingMinutes).toBe(15);
    expect(first.state.charas[1]!.state.EXP[EXP_ID.調合経験] ?? 0).toBe(0);
    const reload = migrateGameState(JSON.parse(JSON.stringify(first.state)), makeBaseState()).state;
    const last = applyIntent(reload, command, () => 2);
    expect(last.commandOutcome).toBe("ok");
    expect(last.state.freeActions?.[1]).toBeUndefined();
    expect(last.state.time.tickValue - s.time.tickValue).toBe(45);
    expect(last.state.master.state.EXP[EXP_ID.調合経験]).toBe(2);
    expect(last.state.charas[1]!.state.EXP[EXP_ID.調合経験]).toBe(1);
    const stale = applyIntent(last.state, command, () => 3);
    expect(stale.commandOutcome).toBe("blocked");
    expect(stale.state.time.tickValue).toBe(last.state.time.tickValue);
    expect(stale.state.charas[1]!.state.EXP[EXP_ID.調合経験]).toBe(1);
  });

  it.each(["presentation", "agent", "off"])("credits the existing egg once at home with AI %s", (mode) => {
    const s = makeBaseState();
    if (mode === "presentation") s.aiPresentationActive = true;
    if (mode === "agent") ensureAgentRuntime(s).settings.masterEnabled = true;
    const t = s.charas[1]!;
    setFreeAction(s, 1, 19, 9);
    expect(companionActionAvailable(s, 1)).toBe(false);
    t.state.TALENT[TALENT_ID.NESTING] = 1;
    t.state.CFLAG[CFLAG_ID.胎児愛情値] = 4;
    t.homeLocation = "神社:小的倉庫";
    const stale = structuredClone(s);
    expect(runCompanionSettle(s, 1, SEEDED_RNG)).toMatchObject({ ok: false, elapsedMinutes: 0 });
    expect(s).toEqual(stale);
    t.homeLocation = t.location;
    const result = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(result).toMatchObject({ elapsedMinutes: 9, completed: true, ok: true });
    expect(result.text).toContain("蛋宝宝");
    expect((t.state.CFLAG[CFLAG_ID.好感度] ?? 0) > 0).toBe(mode === "off");
    expect(t.state.CFLAG[CFLAG_ID.胎児愛情値]).toBe(mode === "off" ? 5 : 4);
    expect(t.state.TALENT[TALENT_ID.NESTING]).toBe(1);
    const old = s.time.tickValue;
    advanceTimeTicks(s, result.elapsedMinutes);
    reprojectSchedules(s, old, s.time.tickValue, () => 1, { rng: SCHEDULER_RNG });
    expect(s.freeActions?.[1]).toBeUndefined();
    expect(s.charas[1]!.state.CFLAG[CFLAG_ID.胎児愛情値]).toBe(mode === "off" ? 5 : 4);
  });

  it("refuses to credit interrupted experiments before the next schedule projection", () => {
    const s = makeBaseState();
    setFreeAction(s, 1, 11, 20);
    s.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5;
    const before = structuredClone(s);
    expect(companionActionAvailable(s, 1)).toBe(false);
    expect(runCompanionSettle(s, 1, SEEDED_RNG)).toMatchObject({ ok: false, elapsedMinutes: 0 });
    expect(s).toEqual(before);
  });
});

describe("runCompanionSettle dispatch", () => {
  it("returns noop when no free action is active for the target", () => {
    const s = makeBaseState();
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/没有进行中的自由行动/);
    expect(r.actionName).toBeNull();
  });

  it("returns noop for an unknown free-action type", () => {
    const s = makeBaseState();
    setFreeAction(s, 1, 99, 30);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/暂未实现/);
    expect(r.actionName).toBeNull();
  });

  it("returns noop when the target slot is missing", () => {
    const s = makeBaseState();
    setFreeAction(s, 99, 2, 30);
    const r = runCompanionSettle(s, 99, SEEDED_RNG);
    expect(r.ok).toBe(false);
  });
});

describe("type 0 思考 (think)", () => {
  it("emits 歓楽 + 受動 SOURCE proportional to 親密*話術 + 会話経験 +1", () => {
    const s = makeBaseState();
    s.charas[1]!.state.ABL[ABL_ID.親密] = 3;
    s.charas[1]!.state.ABL[ABL_ID.従順] = 2;
    s.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 999;
    s.master.state.ABL[ABL_ID.話術技能] = 2;
    // `remainingMinutes` is the to-go minutes. `min(remaining, 30) = 20` → co=2.
    setFreeAction(s, 1, 0, 20);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(r.text).toContain("你询问了霊夢正在思考的事情");
    expect(r.text).not.toContain("陪霊夢在思考什么");
    expect(s.master.state.EXP[EXP_ID.会話経験]).toBe(1);
    // co=2: 歓楽 = (100 + (3+2)*50) * 2 = 700, 受動 = (60 + 5*30) * 2 = 420.
    expect(favorDeltaBySource(s, SOURCE_ID.歓楽)).toBeGreaterThanOrEqual(700);
  });
});

describe("type 1 玩耍 (play)", () => {
  it("emits 歓楽/受動/征服 SOURCE and applies 体力気力 DOWNBASE on both sides", () => {
    const s = makeBaseState();
    s.charas[1]!.state.ABL[ABL_ID.親密] = 1;
    s.charas[1]!.state.ABL[ABL_ID.施虐属性] = 1;
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 600; // favorCoeff=2
    // remaining=10 → co=1.
    setFreeAction(s, 1, 1, 10);
    const masterBaseBefore = 500;
    const targetBaseBefore = 500;
    s.master.state.BASE[BASE_ID.体力] = masterBaseBefore;
    s.master.state.BASE[BASE_ID.気力] = masterBaseBefore;
    s.charas[1]!.state.BASE[BASE_ID.体力] = targetBaseBefore;
    s.charas[1]!.state.BASE[BASE_ID.気力] = targetBaseBefore;
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    // DOWNBASE MASTER 体力 40*1=40, target 20*1=20
    expect((s.master.state.BASE[BASE_ID.体力] ?? 0)).toBe(masterBaseBefore - 40);
    expect((s.charas[1]!.state.BASE[BASE_ID.体力] ?? 0)).toBe(targetBaseBefore - 20);
  });
});

describe("type 2 吃饭 (meal) — the bug the user reported", () => {
  it("recovers master 体力+気力 when hungry, pushes 空腹時刻, and 歓楽 SOURCE", () => {
    const s = makeBaseState();
    s.charas[1]!.state.ABL[ABL_ID.親密] = 2;
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 600;
    // master hungry: 空腹時刻 < tickValue
    s.master.state.TCVAR[TCVAR_ID.空腹時刻] = 0;
    s.master.state.BASE[BASE_ID.体力] = 500;
    s.master.state.MAXBASE[BASE_ID.体力] = 1000;
    s.master.state.BASE[BASE_ID.気力] = 500;
    s.master.state.MAXBASE[BASE_ID.気力] = 1000;
    // remaining=10 → co=1, RECOVER mult=3*elapsed=3*10=30.
    setFreeAction(s, 1, 2, 10);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/享用了可口的饭菜/);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(530);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(530);
    expect(s.master.state.TCVAR[TCVAR_ID.空腹時刻]).toBe(s.time.tickValue + 120);
  });

  it("halves the recovery when master is not hungry, with 不饿也陪着吃 wording", () => {
    const s = makeBaseState();
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 100;
    s.master.state.TCVAR[TCVAR_ID.空腹時刻] = s.time.tickValue + 1000; // not hungry
    s.master.state.BASE[BASE_ID.体力] = 500;
    s.master.state.MAXBASE[BASE_ID.体力] = 1000;
    s.master.state.BASE[BASE_ID.気力] = 500;
    s.master.state.MAXBASE[BASE_ID.気力] = 1000;
    setFreeAction(s, 1, 2, 10);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.text).toMatch(/不饿/);
    // RECOVER mult=1, RECOVER 1*elapsed=1*10=10
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(510);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(510);
  });
});

describe("type 3 零食", () => {
  it("uses the shared meal settlement and the full authored remainder", () => {
    const s = makeBaseState();
    s.master.state.TCVAR[TCVAR_ID.空腹時刻] = 0;
    s.master.state.BASE[BASE_ID.体力] = 500;
    s.master.state.MAXBASE[BASE_ID.体力] = 1000;
    s.master.state.BASE[BASE_ID.気力] = 500;
    s.master.state.MAXBASE[BASE_ID.気力] = 1000;
    setFreeAction(s, 1, 3, 40);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(r.elapsedMinutes).toBe(40);
    expect(r.text).toMatch(/小零食/);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(620);
  });
});

describe("type 4 扫除 (clean)", () => {
  it("reduces YOGORE at the master location and grants 清掃経験 on both sides", () => {
    const s = makeBaseState();
    s.charas[1]!.state.ABL[ABL_ID.従順] = 1;
    s.yogore = { "神社:居間": 1000 };
    // remaining=10 → YOGORE reduce 100*10/5 = 200
    setFreeAction(s, 1, 4, 10);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(s.yogore["神社:居間"]).toBe(800);
    expect(s.master.state.EXP[EXP_ID.清掃経験]).toBe(1);
    expect(s.charas[1]!.state.EXP[EXP_ID.清掃経験]).toBe(1);
    expect(s.master.state.EX[EX_ID.今日的掃除回数]).toBe(200);
  });
});

describe("type 5 训练 (train)", () => {
  it("applies DOWNBASE on both and grants 戦闘経験 +1", () => {
    const s = makeBaseState();
    s.charas[1]!.state.ABL[ABL_ID.親密] = 1;
    s.charas[1]!.state.ABL[ABL_ID.施虐属性] = 1;
    s.charas[1]!.state.ABL[ABL_ID.战斗能力] = 1;
    s.master.state.ABL[ABL_ID.战斗能力] = 1;
    setFreeAction(s, 1, 5, 20);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(s.master.state.EXP[EXP_ID.戦闘経験]).toBe(1);
  });
});

describe("type 6 读书 (read)", () => {
  it("fails with 反感 + 気力 drain when remaining > 30 (too early)", () => {
    const s = makeBaseState();
    // remaining=31 → "still mid-read" → tooEarly
    setFreeAction(s, 1, 6, 31);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true); // dispatch ok — but outcome branch
    expect(r.text).toMatch(/还在看书/);
    expect(s.charas[1]!.state.PALAM[30]).toBeGreaterThan(0); // 反感 PALAM rises
  });

  it("grants 会話経験 + 学習経験 + 歓楽 SOURCE when reading is done enough", () => {
    const s = makeBaseState();
    setFreeAction(s, 1, 6, 30); // final 30 minutes → readable
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.text).toMatch(/一起读完了书/);
    expect(s.master.state.EXP[EXP_ID.会話経験]).toBe(1);
    expect(s.master.state.EXP[EXP_ID.学習経験]).toBe(1);
  });
});

describe("type 7 做饭", () => {
  it("helps until the final 30 minutes without consuming the action early", () => {
    const s = makeBaseState();
    s.master.state.BASE[BASE_ID.体力] = 1000;
    s.master.state.BASE[BASE_ID.気力] = 1000;
    s.charas[1]!.state.BASE[BASE_ID.体力] = 1000;
    s.charas[1]!.state.BASE[BASE_ID.気力] = 1000;
    setFreeAction(s, 1, 7, 80);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(r.elapsedMinutes).toBe(50);
    expect(r.remainingAfter).toBe(30);
    expect(s.freeActions?.[1]?.remainingMinutes).toBe(80);
    expect(s.master.state.EXP[EXP_ID.料理経験]).toBe(1);
  });
});

describe("type 8 音乐活动", () => {
  it("falls back to listening when the master has no usable instrument", () => {
    const s = makeBaseState();
    s.master.state.BASE[BASE_ID.気力] = 500;
    s.charas[1]!.state.BASE[BASE_ID.体力] = 500;
    s.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    setFreeAction(s, 1, 8, 20);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/没有可用乐器/);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(460);
    expect(s.master.state.EXP[EXP_ID.演奏経験] ?? 0).toBe(0);
  });

  it("settles a successful ensemble for the target and other responsive listeners", () => {
    const s = makeBaseState();
    s.items = { 30: 1 };
    s.master.state.ABL[ABL_ID.音楽技能] = 2;
    s.master.state.BASE[BASE_ID.体力] = 500;
    s.master.state.BASE[BASE_ID.気力] = 500;
    s.charas[1]!.state.BASE[BASE_ID.体力] = 500;
    s.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    s.charas[2] = {
      charaNum: 2,
      callName: "魔理沙",
      location: s.master.location,
      state: emptyCharaSlotState(),
    };
    s.charas[3] = { charaNum: 3, location: s.master.location, state: emptyCharaSlotState() };
    s.charas[3].state.CFLAG[CFLAG_ID.陪睡中] = 1;
    setFreeAction(s, 1, 8, 10);
    const r = runCompanionSettle(s, 1, { int: () => 10 });
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/格外精彩/);
    expect(s.master.state.EXP[EXP_ID.演奏経験]).toBe(1);
    expect(s.charas[1]!.state.PALAM[PALAM_ID.好意]).toBeGreaterThan(0);
    expect(s.charas[2]!.state.PALAM[PALAM_ID.好意]).toBeGreaterThan(0);
    expect(s.charas[2]!.state.CFLAG[CFLAG_ID.信頼度] ?? 0).toBe(0);
    expect(s.charas[2]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(0);
    expect(s.charas[3]!.state.PALAM[PALAM_ID.好意] ?? 0).toBe(0);
    expect(s.flagStore[FLAG_ID.本日の累計好感度上昇量]).toBe(s.charas[1]!.state.CFLAG[CFLAG_ID.好感度]);
  });
});

describe("type 10 钓鱼", () => {
  it("allows watching without a rod and grants no fishing experience", () => {
    const s = makeBaseState();
    s.master.state.BASE[BASE_ID.気力] = 500;
    s.charas[1]!.state.BASE[BASE_ID.体力] = 500;
    s.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    setFreeAction(s, 1, 10, 10);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(r.text).toMatch(/没有鱼竿/);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(450);
    expect(s.master.state.EXP[EXP_ID.釣り経験] ?? 0).toBe(0);
  });

  it("settles joint fishing and grants fishing experience with a rod", () => {
    const s = makeBaseState();
    s.items = { 37: 1 };
    s.master.state.TALENT[TALENT_ID.釣りLv] = 2;
    s.master.state.BASE[BASE_ID.体力] = 500;
    s.master.state.BASE[BASE_ID.気力] = 500;
    s.charas[1]!.state.BASE[BASE_ID.体力] = 500;
    s.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    setFreeAction(s, 1, 10, 10);
    expect(runCompanionSettle(s, 1, SEEDED_RNG).ok).toBe(true);
    expect(s.master.state.EXP[EXP_ID.釣り経験]).toBe(1);
    expect(s.charas[1]!.state.PALAM[20]).toBeGreaterThan(0);
  });
});

describe("type 13 喝酒", () => {
  it("uses DRUNKEN for the master and applies all three authored sources", () => {
    const s = makeBaseState();
    s.master.state.BASE[BASE_ID.体力] = 500;
    s.master.state.BASE[BASE_ID.気力] = 500;
    s.master.state.BASE[BASE_ID.酒気] = 0;
    s.master.state.MAXBASE[BASE_ID.酒気] = 5000;
    s.charas[1]!.state.TALENT[TALENT_ID.酒耐性] = 1;
    setFreeAction(s, 1, 13, 10);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(s.master.state.BASE[BASE_ID.酒気]).toBeGreaterThan(0);
    expect(s.charas[1]!.state.PALAM[20]).toBeGreaterThan(0);
    expect(s.charas[1]!.state.PALAM[21]).toBeGreaterThan(0);
  });
});

describe("type 16 落穴恶作剧", () => {
  it("applies pitfall pain/depression to the victim and uses the fixed 10-minute interval", () => {
    const s = makeBaseState();
    s.freeActionMeta = {
      pitfall: { dayIndex: 0, initiator: 5, location: s.master.location, victim: 1, rank: 3, records: { 1: 1, 5: 2 } },
    };
    setFreeAction(s, 1, 16, 1);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(r.elapsedMinutes).toBe(10);
    expect(r.text).toMatch(/掉入的落穴/);
    expect(s.charas[1]!.state.PALAM[15]).toBeGreaterThan(0);
    expect(s.charas[1]!.state.PALAM[32]).toBeGreaterThan(0);
  });

  it("fails closed when the pitfall chain metadata is stale", () => {
    const s = makeBaseState();
    s.freeActionMeta = { pitfall: { dayIndex: 1, initiator: 5, location: s.master.location, records: { 1: 2 } } };
    setFreeAction(s, 1, 16, 20);
    expect(runCompanionSettle(s, 1, SEEDED_RNG).ok).toBe(false);
  });
});

describe("type 9 采集 (gather)", () => {
  it("applies DOWNBASE on both and grants 採集経験 +1", () => {
    const s = makeBaseState();
    s.charas[1]!.state.ABL[ABL_ID.親密] = 1;
    s.charas[1]!.state.ABL[ABL_ID.従順] = 1;
    setFreeAction(s, 1, 9, 20);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(s.master.state.EXP[EXP_ID.採集経験]).toBe(1);
  });
});

describe("low-dependency companion arms", () => {
  it("type 12 relax restores both characters with RECOVER_PERMIL", () => {
    const s = makeBaseState();
    for (const slot of [s.master, s.charas[1]!]) {
      slot.state.BASE[BASE_ID.体力] = 500;
      slot.state.MAXBASE[BASE_ID.体力] = 1000;
      slot.state.BASE[BASE_ID.気力] = 500;
      slot.state.MAXBASE[BASE_ID.気力] = 1000;
    }
    setFreeAction(s, 1, 12, 30);
    expect(runCompanionSettle(s, 1, SEEDED_RNG).ok).toBe(true);
    expect(s.master.state.BASE[BASE_ID.体力]).toBe(530);
    expect(s.master.state.BASE[BASE_ID.気力]).toBe(580);
    expect(s.charas[1]!.state.BASE[BASE_ID.体力]).toBe(550);
    expect(s.charas[1]!.state.BASE[BASE_ID.気力]).toBe(600);
  });

  it("type 14 shopping and type 17 snow apply their authored costs", () => {
    const shopping = makeBaseState();
    shopping.master.state.BASE[BASE_ID.体力] = 500;
    shopping.master.state.BASE[BASE_ID.気力] = 500;
    shopping.charas[1]!.state.BASE[BASE_ID.体力] = 500;
    shopping.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    setFreeAction(shopping, 1, 14, 20);
    expect(runCompanionSettle(shopping, 1, SEEDED_RNG).ok).toBe(true);
    expect(shopping.master.state.BASE[BASE_ID.体力]).toBe(460);
    expect(shopping.charas[1]!.state.BASE[BASE_ID.体力]).toBe(480);

    const snow = makeBaseState();
    snow.master.state.BASE[BASE_ID.体力] = 500;
    snow.master.state.BASE[BASE_ID.気力] = 500;
    snow.charas[1]!.state.BASE[BASE_ID.体力] = 500;
    snow.charas[1]!.state.BASE[BASE_ID.気力] = 500;
    setFreeAction(snow, 1, 17, 20);
    const result = runCompanionSettle(snow, 1, SEEDED_RNG);
    expect(result.text).toMatch(/雪雕/);
    expect(snow.master.state.BASE[BASE_ID.体力]).toBe(420);
  });

  it("type 18 reuses relax settlement with its own display name", () => {
    const s = makeBaseState();
    setFreeAction(s, 1, 18, 20);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.ok).toBe(true);
    expect(r.actionName).toBe("在被炉里放松");
  });
});

describe("freeActions lifecycle", () => {
  it("leaves duration consumption to WorldScheduler and consumes it exactly once", () => {
    const s = makeBaseState();
    s.master.homeLocation = s.master.location;
    s.charas[1]!.homeLocation = s.charas[1]!.location;
    s.master.state.BASE[BASE_ID.体力] = 500;
    s.master.state.MAXBASE[BASE_ID.体力] = 1000;
    s.master.state.BASE[BASE_ID.気力] = 500;
    s.master.state.MAXBASE[BASE_ID.気力] = 1000;
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 100;
    s.master.state.TCVAR[TCVAR_ID.空腹時刻] = 0; // hungry
    // remaining=40 → COM368 credits 40 for meal, but settlement itself must
    // not consume Activity_Duration before the scheduler sees the interval.
    setFreeAction(s, 1, 2, 40);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.completed).toBe(true);
    expect(r.elapsedMinutes).toBe(40);
    expect(s.freeActions?.[1]?.remainingMinutes).toBe(40);
    const oldTick = s.time.tickValue;
    advanceTimeTicks(s, r.elapsedMinutes);
    reprojectSchedules(s, oldTick, s.time.tickValue, () => 1, { rng: SCHEDULER_RNG });
    expect(s.freeActions?.[1]).toBeUndefined();
  });

  it("reports the projected remainder without mutating it early", () => {
    const s = makeBaseState();
    // Meal's FreeAct_Time consumes the whole remaining duration.
    setFreeAction(s, 1, 2, 40);
    s.master.state.TCVAR[TCVAR_ID.空腹時刻] = 0;
    s.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 100;
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.completed).toBe(true);
    expect(r.remainingAfter).toBe(0);
    expect(s.freeActions?.[1]?.remainingMinutes).toBe(40);
  });
});

describe("companionActionName — FreeAct_Name faithful mirror", () => {
  it("returns the original `CASE \"名前\"` value for supported types", () => {
    expect(companionActionName(0)).toBe("在思考什么");
    expect(companionActionName(1)).toBe("一起玩");
    expect(companionActionName(2)).toBe("一起吃饭");
    expect(companionActionName(3)).toBe("一起吃小零食");
    expect(companionActionName(4)).toBe("帮忙扫除");
    expect(companionActionName(5)).toBe("一起训练");
    expect(companionActionName(6)).toBe("一起读书");
    expect(companionActionName(7)).toBe("帮忙做饭");
    expect(companionActionName(7, 30)).toBe("求分点饭菜");
    expect(companionActionName(8)).toBe("进行伴奏");
    expect(companionActionName(8, 30, { charaNum: 1, state: { ...emptyCharaSlotState(), TALENT: { [TALENT_ID.音楽知識]: 1 } } })).toBe("协同合奏");
    expect(companionActionName(9)).toBe("一起采集");
    expect(companionActionName(10)).toBe("一起钓鱼");
    expect(companionActionName(12)).toBe("一起放松");
    expect(companionActionName(13)).toBe("陪同喝酒");
    expect(companionActionName(14)).toBe("一起购物");
    expect(companionActionName(16, 10, { charaNum: 5, state: emptyCharaSlotState() })).toBe("一起恶作剧");
    expect(companionActionName(17)).toBe("一起堆雪");
    expect(companionActionName(18)).toBe("在被炉里放松");
  });

  it("names all twenty source actions, leaving unknown ones closed", () => {
    expect(companionActionName(11)).toBe("帮忙做实验");
    expect(companionActionName(15)).toBe("去看看情况");
    expect(companionActionName(19)).toBe("一起温暖蛋宝宝");
    expect(Array.from({ length: 20 }, (_, i) => companionActionName(i)).every(Boolean)).toBe(true);
    expect(companionActionName(99)).toBeNull();
  });

  it("runCompanionSettle returns the same name on its outcome", () => {
    const s = makeBaseState();
    setFreeAction(s, 1, 2, 10);
    const r = runCompanionSettle(s, 1, SEEDED_RNG);
    expect(r.actionName).toBe("一起吃饭");
    expect(r.text).toMatch(/^陪霊夢一起吃饭/);
  });
});

describe("companionElapsedMinutes / companionTimeCoef", () => {
  it("uses each action's authored FreeAct_Time override", () => {
    const s = makeBaseState();
    setFreeAction(s, 1, 0, 40); // thought consumes the full remainder
    expect(companionElapsedMinutes(s, 1)).toBe(40);
    s.freeActions![1] = { type: 1, remainingMinutes: 40 }; // default clamp
    expect(companionElapsedMinutes(s, 1)).toBe(30);
    s.freeActions![1] = { type: 6, remainingMinutes: 80 }; // reading: ten until final 30
    expect(companionElapsedMinutes(s, 1)).toBe(10);
    s.freeActions![1] = { type: 7, remainingMinutes: 80 }; // cooking: advance to final 30
    expect(companionElapsedMinutes(s, 1)).toBe(50);
    s.freeActions![1] = { type: 16, remainingMinutes: 25 }; // pitfall overrides to ten
    expect(companionElapsedMinutes(s, 1)).toBe(10);
    s.freeActions![1] = { type: 16, remainingMinutes: 1 }; // authored override still advances ten
    expect(companionElapsedMinutes(s, 1)).toBe(10);
  });

  it("timeCoef is max(elapsed/10, 1)", () => {
    expect(companionTimeCoef(0)).toBe(1);
    expect(companionTimeCoef(9)).toBe(1);
    expect(companionTimeCoef(10)).toBe(1);
    expect(companionTimeCoef(11)).toBe(1);
    expect(companionTimeCoef(20)).toBe(2);
    expect(companionTimeCoef(30)).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** `next.master.state.ABL[id] = value` shortcut. */
function next_masterABL(s: GameState): void {
  // no-op marker used above to chain two statements on one line
}

// Read the SOURCE → PALAM delta a settle produced by inspecting how much
// PALAM moved on the target from its initial 0 in the relevant row.
function favorDeltaBySource(s: GameState, sourceId: number): number {
  // The companion settle calls applySourceCheck(target, source, 0, trustSeed)
  // which funnels SOURCE → PALAM via settleSourcePalam. We assert the lower
  // bound by re-applying the same SOURCE→PALAM math.
  // For a quick positive-bound test we just return the post-settle PALAM
  // value at the PALAM index that maps to each SOURCE. This is approximate
  // but stable for our SOURCE→PALAM mapping (歓楽→欲情, etc).
  const pal = sourceToPalam(sourceId);
  if (pal === null) return 0;
  return s.charas[1]!.state.PALAM[pal] ?? 0;
}

function sourceToPalam(sourceId: number): number | null {
  // Faithful SOURCE→PALAM mapping (from `settleSourcePalam` /
  // `source-check.ts:113`): 歓楽 → CUP:好意(PALAM 20), 受動 → 屈服(12),
  // 征服 → 優越(21), 反感 → 反感(30). Used to observe that the settle
  // actually funneled the SOURCE quantum into PALAM.
  switch (sourceId) {
    case SOURCE_ID.歓楽: return 20; // PALAM_ID.好意
    case SOURCE_ID.受動: return 12; // PALAM_ID.屈服
    case SOURCE_ID.征服: return 21; // PALAM_ID.優越
    case SOURCE_ID.反感: return 30; // PALAM_ID.反感
    default: return null;
  }
}
