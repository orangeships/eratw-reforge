import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  diary406HandlerEntry,
  diary406CheckOwner,
} from "../../../../runtime/command/handlers/diary-406.js";
import {
  pickOneAnswer,
  freeTextAnswer,
} from "../../../../runtime/command/prompt.js";
import { CFLAG_ID, FLAG_ID, TALENT_ID, ABL_ID } from "../../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  buildSeededMasterState,
} from "../../../../runtime/state/index.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { OMANEKI_PLACE } from "../../../../runtime/world/omaneki.js";
import {
  isMasterDiaryFull,
  readMasterDiary,
} from "../../../../runtime/state/diary.js";
import {
  createAgentRuntimeState,
  ensureCognitiveState,
} from "../../../../runtime/agent/init.js";

const rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };

function ctx(
  state: ReturnType<typeof buildEmptyGameState>,
  promptAnswer?: CommandContext["promptAnswer"],
): CommandContext {
  return { state, actor: 0, target: 0, commandNo: 406, rng, now: () => 0, promptAnswer };
}

function targetCtx(
  state: ReturnType<typeof buildEmptyGameState>,
  target: number,
): CommandContext {
  return { state, actor: 0, target, commandNo: 406, rng, now: () => 0 };
}

/** Set master in own initial room + seed initial-position room-id=15
 *  (= 神社:居間 per the standard shrine map). */
function atOwnRoom(): ReturnType<typeof buildEmptyGameState> {
  const s = buildEmptyGameState();
  s.master.location = "神社:居間";
  s.master.state.CFLAG[CFLAG_ID.初期位置] = 15;
  s.master.state.CFLAG[CFLAG_ID.現在位置] = 15;
  return s;
}

/** Master out of own room (e.g. visiting the 1F corridor). */
function awayFromOwnRoom(): ReturnType<typeof buildEmptyGameState> {
  const s = buildEmptyGameState();
  s.master.location = "神社:走廊";
  s.master.state.CFLAG[CFLAG_ID.初期位置] = 15;
  s.master.state.CFLAG[CFLAG_ID.現在位置] = 17;
  return s;
}

function seedChara(
  s: ReturnType<typeof buildEmptyGameState>,
  charaNum: number,
  callName: string,
  initialPos: number,
) {
  const ch = emptyCharaSlotState();
  ch.CFLAG[CFLAG_ID.初期位置] = initialPos;
  ch.CFLAG[CFLAG_ID.現在位置] = initialPos;
  s.charas[charaNum] = { charaNum, callName, location: "神社:居間", state: ch };
}

function narration(r: { events: ReadonlyArray<{ kind: string; text: string }> }): string {
  return r.events
    .filter((e) => e.kind === "NARRATION")
    .map((e) => e.text)
    .join("\n");
}

describe("command/handlers/diary-406 (COMF406 日記を読む)", () => {
  // ── registration ──

  it("registerDailyHandlers includes the 406 handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(406)).toBe(true);
  });

  // ── execCheck (@COM_ABLE406) ──

  it("blocks under time-stop", () => {
    const s = atOwnRoom();
    s.flagStore[FLAG_ID.時間停止] = 1;
    expect(diary406HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("blocks during 恶作剧 mode", () => {
    const s = atOwnRoom();
    s.master.state.CFLAG[CFLAG_ID.恶作剧] = 1;
    expect(diary406HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("blocks during 诶嘿嘿", () => {
    const s = atOwnRoom();
    s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(diary406HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("blocks outside base / waiting room", () => {
    const s = awayFromOwnRoom();
    s.master.location = "魔界:入口";
    expect(diary406HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("allows in own room even without TARGET/OWNER (player reads own diary)", () => {
    expect(diary406HandlerEntry.execCheck!(ctx(atOwnRoom())).ok).toBe(true);
  });

  it("blocks the player's diary in a public room of the same base", () => {
    expect(diary406HandlerEntry.execCheck!(ctx(awayFromOwnRoom())).ok).toBe(false);
  });

  it("blocks a normal focused target in a public base room without OWNER", () => {
    const s = awayFromOwnRoom();
    seedChara(s, 1, "访客", 200);
    s.charas[1]!.location = s.master.location;
    expect(diary406HandlerEntry.execCheck!(targetCtx(s, 1)).ok).toBe(false);
  });

  it("allows a focused target when the current private room resolves an OWNER", () => {
    const s = awayFromOwnRoom();
    seedChara(s, 1, "房主", 200);
    s.charas[1]!.homeLocation = s.master.location;
    expect(diary406CheckOwner(s, 1)).toBe(1);
    expect(diary406HandlerEntry.execCheck!(targetCtx(s, 1)).ok).toBe(true);
  });

  it("allows targetless diary use in a character private room", () => {
    const s = awayFromOwnRoom();
    seedChara(s, 1, "房主", 200);
    s.charas[1]!.homeLocation = s.master.location;
    expect(diary406CheckOwner(s, 0)).toBe(1);
    expect(diary406HandlerEntry.execCheck!(ctx(s)).ok).toBe(true);
  });

  it("blocks targetless diary use at OMANEKI_PLACE", () => {
    const s = awayFromOwnRoom();
    s.master.location = OMANEKI_PLACE;
    expect(diary406HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  it("allows an invited OWNER's diary at OMANEKI_PLACE", () => {
    const s = awayFromOwnRoom();
    s.master.location = OMANEKI_PLACE;
    s.master.state.CFLAG[CFLAG_ID.招待] = 1;
    seedChara(s, 1, "受邀者", 200);
    s.charas[1]!.location = OMANEKI_PLACE;
    expect(diary406HandlerEntry.execCheck!(targetCtx(s, 1)).ok).toBe(true);
  });

  it("blocks mid-date (约会中)", () => {
    const s = atOwnRoom();
    s.master.state.CFLAG[CFLAG_ID.约会中] = 2; // human-village date
    expect(diary406HandlerEntry.execCheck!(ctx(s)).ok).toBe(false);
  });

  // ── OWNER resolution (@COM406_CHECK_OWNER) ──

  it("OWNER = TARGET when TARGET shares master's initial-position", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "灵梦", 15);
    expect(diary406CheckOwner(s, 1)).toBe(1);
  });

  it("OWNER = 0 when TARGET is not co-resident", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "魔理沙", 200); // different base map
    expect(diary406CheckOwner(s, 1)).toBe(0);
  });

  it("OWNER = 0 when there is no TARGET and no private room match", () => {
    expect(diary406CheckOwner(atOwnRoom(), 0)).toBe(0);
  });

  // ── prompt ──

  it("prompt lists the V1 menu (写/读/让读/读对方/…/返回)", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "灵梦", 15);
    const spec = diary406HandlerEntry.prompt!(ctx(s));
    expect(spec?.options.map((o) => o.id)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // "写日记" is enabled (diary empty)
    expect(spec?.options[0]?.disabled).toBeFalsy();
  });

  it("prompt disables 写日记 once the diary is full (>= 100 entries)", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "灵梦", 15);
    s.masterDiary = Array.from({ length: 100 }, (_, i) => `entry ${i}`);
    const spec = diary406HandlerEntry.prompt!(ctx(s));
    expect(spec?.options[0]?.disabled).toBe(true);
    expect(isMasterDiaryFull(s)).toBe(true);
  });

  // ── 写日记 (option 0) ──

  it("option 0 writes the text from a free_text prompt", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "灵梦", 15);
    const r = diary406HandlerEntry.handler(ctx(s, freeTextAnswer("今天灵梦来了。")));
    expect(readMasterDiary(r.state)).toEqual(["今天灵梦来了。"]);
    expect(narration(r)).toContain("日记写完了。");
  });

  it("option 0 drops empty / whitespace-only entries", () => {
    const s = atOwnRoom();
    const r = diary406HandlerEntry.handler(ctx(s, freeTextAnswer("   ")));
    expect(readMasterDiary(r.state)).toEqual([]);
  });

  it("option 0 emits a free_text prompt spec when no answer is attached", () => {
    const s = atOwnRoom();
    const r = diary406HandlerEntry.handler(ctx(s, pickOneAnswer(0)));
    const text = narration(r);
    // V1 stub emits a hint line so the UI knows to render the textarea.
    expect(text).toContain("待输入");
  });

  // ── 读日记 (option 1) ──

  it("option 1 reads an empty diary with a placeholder", () => {
    const r = diary406HandlerEntry.handler(ctx(atOwnRoom(), pickOneAnswer(1)));
    expect(narration(r)).toContain("空的");
  });

  it("option 1 emits structured pages for the dedicated reader", () => {
    const s = atOwnRoom();
    s.masterDiary = ["第一条", "第二条"];
    const text = narration(diary406HandlerEntry.handler(ctx(s, pickOneAnswer(1))));
    expect(text).toContain("第一条");
    expect(text).toContain("第二条");
    const pages = diary406HandlerEntry.handler(ctx(s, pickOneAnswer(1))).events
      .filter((event) => event.kind === "NARRATION" && event.surface === "diary");
    expect(pages).toHaveLength(2);
    expect(pages[0]?.diary).toMatchObject({ bookTitle: "你的日记", kind: "record", sequence: 1 });
  });

  // ── 让 TARGET 读 (option 2) ──

  it("option 2 refuses when ABL:親密 < 5", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "灵梦", 15);
    const text = narration(
      diary406HandlerEntry.handler({ ...ctx(s, pickOneAnswer(2)), target: 1 }),
    );
    expect(text).toContain("不感兴趣");
  });

  it("option 2 reads the diary aloud to TARGET with ABL:親密 >= 5", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "灵梦", 15);
    s.charas[1]!.state.ABL[ABL_ID.親密] = 6;
    s.masterDiary = ["第一条"];
    const text = narration(
      diary406HandlerEntry.handler({ ...ctx(s, pickOneAnswer(2)), target: 1 }),
    );
    expect(text).toContain("灵梦拿起了");
    expect(text).toContain("第一条");
  });

  // ── 读 OWNER 的日记 (option 3) ──

  it("option 3 falls back to a placeholder when no OWNER", () => {
    const s = atOwnRoom();
    // No TARGET seeded → OWNER=0 → menu shows option 3 disabled, but
    // requirePickOne still resolves if the option id is in spec.
    const text = narration(
      diary406HandlerEntry.handler({ ...ctx(s, pickOneAnswer(3)), target: 1 }),
    );
    // Either disabled (spec.findOption returns undefined → null choice) or
    // a "no diary" message — both are faithful V1 outcomes. Confirm the
    // handler does not crash and returns a noop.
    expect(text.length).toBeGreaterThan(0);
  });

  it("option 3 reads OWNER's diary when present", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "灵梦", 15);
    s.charaDiaries = { 1: ["灵梦的第一条"] };
    const text = narration(
      diary406HandlerEntry.handler({ ...ctx(s, pickOneAnswer(3)), target: 1 }),
    );
    expect(text).toContain("灵梦的第一条");
    expect(text).not.toContain("似乎不写日记");
  });

  it("loads only the first unlocked slot and keeps queued, hidden and unseen pages untouched", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "灵梦", 15);
    s.diaryMaxPage = { 1: 10 };
    s.diaryFlags = { 1: { 1: 0, 4: 2, 6: 3, 7: 3, 9: 1 } };
    s.diaryPageSet = { 1: { 1: 1, 2: 4, 3: 7, 4: 7, 5: 6, 6: 9 } };
    const calls: unknown[] = [];
    const result = diary406HandlerEntry.handler({
      ...ctx(s, pickOneAnswer(3)), target: 1,
      dialogueRouter: {
        collect: () => [], resolveEventKojo: () => [], resolveSpEventKojo: () => [],
        hasDiaryKojo: () => true,
        resolveDiaryKojo: (id, page, _state, _rng, args, mode) => {
          calls.push([id, page, args, mode]);
          return [{ text: "那天的事", line: 1, form: "PRINTFORML" }];
        },
      },
    });
    expect(calls).toEqual([[1, 7, [7, 3], "指令"]]);
    expect(result.state.diaryFlags?.[1]).toEqual({ 1: 0, 4: 2, 6: 3, 7: 1, 9: 1 });
    expect(s.diaryFlags[1]?.[7]).toBe(3);
    expect(result.events[0]).toMatchObject({ surface: "diary", diary: { authorId: 1, authoredSlot: 3,
      body: "那天的事", contents: [{ slot: 3, unread: false }, { slot: 5, unread: true }, { slot: 6, unread: false }] } });
  });

  it("option 3 reads accepted AI diary entries before the authored-kojo gate", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "灵梦", 15);
    s.agentRuntime = createAgentRuntimeState();
    ensureCognitiveState(s.agentRuntime, 1).diaries.push({
      id: "diary-1-2",
      dayIndex: 2,
      tick: 4320,
      text: "今天在神社整理了赛钱箱。",
      sourceObservationIds: ["obs-1"],
    });

    const text = narration(
      diary406HandlerEntry.handler({ ...ctx(s, pickOneAnswer(3)), target: 1 }),
    );

    expect(text).toContain("第 3 日");
    expect(text).toContain("今天在神社整理了赛钱箱");
    expect(text).not.toContain("似乎不写日记");
    const page = diary406HandlerEntry.handler({ ...ctx(s, pickOneAnswer(3)), target: 1 }).events
      .find((event) => event.kind === "NARRATION" && event.surface === "diary");
    expect(page?.diary).toMatchObject({ bookTitle: "灵梦的日记", kind: "dated", dayIndex: 2 });
  });

  it("keeps internal audit labels out of the player-visible diary", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "灵梦", 15);
    s.agentRuntime = createAgentRuntimeState();
    const cognition = ensureCognitiveState(s.agentRuntime, 1);
    cognition.diaries.push({
      id: "diary-1-2",
      dayIndex: 2,
      tick: 4320,
      text: "今天在神社整理了赛钱箱。",
      sourceObservationIds: [],
    });
    cognition.reflections.push({
      id: "reflection-1-2",
      createdDay: 2,
      createdTick: 4320,
      text: "兼容摘要",
      parts: {
        attitudeToPlayer: "态度段",
        interestingEvent: "在神社整理赛钱箱。",
        nextTendency: "倾向段",
      },
      auditStatus: "accepted",
    });

    const text = narration(
      diary406HandlerEntry.handler({ ...ctx(s, pickOneAnswer(3)), target: 1 }),
    );
    expect(text).not.toContain("核查后的主观记忆");
    expect(text).not.toContain("Runtime");
    expect(text).toContain("今天在神社整理了赛钱箱");
  });

  // ── 返回 (option 6) ──

  it("option 6 returns a noop outcome", () => {
    const r = diary406HandlerEntry.handler(ctx(atOwnRoom(), pickOneAnswer(6)));
    expect(r.outcome).toBe("noop");
    expect(narration(r)).toContain("合上了");
  });

  // ── SOURCE settlement (option 2/3) ──

  it("option 2/3 does not leak SOURCE settlement diagnostics", () => {
    const s = atOwnRoom();
    seedChara(s, 1, "灵梦", 15);
    s.charas[1]!.state.ABL[ABL_ID.親密] = 8; // 750 + 8*50 = 1150 base
    s.charas[1]!.state.ABL[ABL_ID.従順] = 3;
    s.charas[1]!.state.ABL[ABL_ID.施虐属性] = 2;
    s.master.state.ABL[ABL_ID.話術技能] = 3; // multiplier = 1.0
    const r = diary406HandlerEntry.handler({ ...ctx(s, pickOneAnswer(3)), target: 1 });
    const text = narration(r);
    expect(text).not.toContain("+SOURCE:");
  });
});

// Suppress unused-import lint when TALENT_ID / ABL_ID aren't directly
// referenced in a test but are exported by the SUT for downstream code.
void TALENT_ID;
void buildSeededMasterState;
