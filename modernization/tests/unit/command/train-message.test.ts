import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  CommandCatalog,
  resolveCommand,
  type CommandHandler,
  type Rng,
} from "../../../runtime/command/index.js";
import {
  createTrainMessageRouter,
  type TrainMessageBundle,
} from "../../../runtime/command/train-message.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { enterHMode } from "../../../runtime/command/h-mode.js";

function state(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, callName: "玩家", location: "神社", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, callName: "灵梦", location: "神社", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

const rng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: <T,>(arr: readonly T[]) => arr[0]!,
};

describe("TRAIN_MESSAGE / MESSAGE_COM common prose", () => {
  it("never feeds SCOM60 ear-cleaning prose to the real COM60 path", () => {
    const bundle = JSON.parse(readFileSync(new URL("../../../../web/app/game/train-message.bundle.json", import.meta.url), "utf8")) as TrainMessageBundle;
    expect(Object.keys(bundle.byCommand).length).toBeGreaterThan(100);
    expect(bundle.byCommand[60]).toBeDefined();
    const serialized = JSON.stringify(bundle.byCommand[60]);
    expect(serialized).not.toMatch(/掏耳|耳朵|MESSAGE_SCOM60/);
    const router = createTrainMessageRouter(bundle);
    expect(router.collect(60, 1, state(), rng).map((line) => line.text).join("\n")).not.toMatch(/掏耳|耳朵/);
    const catalog = new CommandCatalog();
    catalog.register({ commandNo: 60, hModeMenuCheck: () => ({ ok: true }), handler: (ctx) => ({
      state: ctx.state as GameState, outcome: "ok",
      events: [{ kind: "NARRATION", timestamp: 1, origin: "comf-fallback", text: "玩家与灵梦 — 正常位。" }],
    }) });
    const hState = state();
    enterHMode(hState, 1);
    const result = resolveCommand({ kind: "ISSUE_COMMAND", actor: 0, target: 1, commandNo: 60 },
      hState, { catalog, rng, now: () => 99, trainMessageRouter: router });
    expect(result.outcome).toBe("ok");
    const visible = result.events.filter((event) => event.kind === "NARRATION").map((event) => event.text).join("\n");
    expect(visible).toContain("正常位");
    expect(visible).not.toMatch(/掏耳|耳朵/);
  });
  it("substitutes runtime names and joins PRINTFORM fragments", () => {
    const bundle: TrainMessageBundle = {
      byCommand: {
        "300": {
          type: "seq",
          children: [
            {
              type: "lines",
              lines: [
                { form: "PRINTFORM", line: 1, text: "%CALLNAME:PLAYER%" },
                { form: "PRINTFORML", line: 2, text: "向%CALLNAME:TARGET%搭话。" },
              ],
            },
          ],
        },
      },
    };
    const router = createTrainMessageRouter(bundle);
    expect(router.collect(300, 1, state(), rng).map((line) => line.text)).toEqual([
      "玩家向灵梦搭话。",
    ]);
  });

  it("expands TEXTR random text macros instead of leaking raw formatter syntax", () => {
    const router = createTrainMessageRouter({
      byCommand: {
        "403": {
          type: "lines",
          lines: [
            {
              form: "PRINTFORML",
              line: 1,
              text: '%CALLNAME:PLAYER%%TEXTR("舒了一口气/决定稍微休息一下")%',
            },
          ],
        },
      },
    });

    expect(router.collect(403, 0, state(), rng).map((line) => line.text)).toEqual([
      "玩家舒了一口气",
    ]);
  });

  it("supports verbatim, adjacent, and nested CALLNAME TEXTR text", () => {
    const calls: number[] = [];
    const textRng: Rng = {
      next: () => 0,
      int: (max) => {
        calls.push(max);
        return calls.length === 1 ? 1 : 0;
      },
      pick: <T,>(arr: readonly T[]) => arr[0]!,
    };
    const router = createTrainMessageRouter({
      byCommand: {
        "403": {
          type: "lines",
          lines: [{
            form: "PRINTFORML",
            line: 1,
            text: '%TEXTR(@"未选/%CALLNAME:PLAYER%牵着")%%TEXTR("手/袖口")%%CALLNAME:TARGET%',
          }],
        },
      },
    });

    expect(router.collect(403, 1, state(), textRng).map((line) => line.text)).toEqual([
      "玩家牵着手灵梦",
    ]);
    expect(calls).toEqual([2, 2]);
  });

  it("consumes TEXTR RNG only inside the selected KOJO branch", () => {
    const calls: number[] = [];
    const branchRng: Rng = {
      next: () => 0,
      int: (max) => {
        calls.push(max);
        return calls.length === 1 ? 1 : 0;
      },
      pick: <T,>(arr: readonly T[]) => arr[0]!,
    };
    const router = createTrainMessageRouter({
      byCommand: {
        "403": {
          type: "rand",
          cases: [
            {
              type: "lines",
              lines: [{ form: "PRINTFORML", line: 1, text: '%TEXTR("未选A/未选B")%' }],
            },
            {
              type: "lines",
              lines: [{ form: "PRINTFORML", line: 2, text: '%TEXTR("已选A/已选B")%' }],
            },
          ],
        },
      },
    });

    expect(router.collect(403, 0, state(), branchRng).map((line) => line.text)).toEqual([
      "已选A",
    ]);
    expect(calls).toEqual([2, 2]);
  });

  it("fails closed instead of stripping an unsupported formatter", () => {
    const router = createTrainMessageRouter({
      byCommand: {
        "403": {
          type: "lines",
          lines: [{
            form: "PRINTFORML",
            line: 1,
            text: "%COND_STR(@\"hidden\", 1)%",
          }],
        },
      },
    });

    expect(router.collect(403, 1, state(), rng)).toEqual([]);
  });

  it("fails closed when an inline conditional cannot read authoritative state", () => {
    const router = createTrainMessageRouter({
      byCommand: {
        "403": {
          type: "lines",
          lines: [{
            form: "PRINTFORML",
            line: 1,
            text: "\\@UNSUPPORTED:TARGET:99 ? 已还原 # 不可猜测\\@",
          }],
        },
      },
    });

    expect(router.collect(403, 1, state(), rng)).toEqual([]);
  });

  it("keeps COM310 action prose while resolving its anatomy formatter", () => {
    const bundle = JSON.parse(
      readFileSync(
        new URL("../../../../web/app/game/train-message.bundle.json", import.meta.url),
        "utf8",
      ),
    ) as TrainMessageBundle;
    const source = state();
    source.charas[57] = {
      charaNum: 57,
      callName: "心",
      location: "神社",
      state: emptyCharaSlotState(),
    };
    source.charas[63] = {
      charaNum: 63,
      callName: "影狼",
      location: "神社",
      state: emptyCharaSlotState(),
    };
    source.tflagStore = { 193: 2 };
    const caseTwoRng: Rng = {
      next: () => 0,
      int: (max) => Math.min(1, Math.max(0, max - 1)),
      pick: <T,>(arr: readonly T[]) => arr[0]!,
    };
    const router = createTrainMessageRouter(bundle, {
      callNames: { 57: "心", 63: "影狼" },
      masterName: "主人公",
    });

    const kokoro = router.collect(310, 57, source, caseTwoRng)
      .map((line) => line.text)
      .join("");
    const kagerou = router.collect(310, 63, source, caseTwoRng)
      .map((line) => line.text)
      .join("");

    expect(kokoro).toContain("从背后把手伸向了");
    expect(kokoro).not.toContain("%HIP");
    expect(kagerou).toContain("从背后把手伸向了");
  });

  it("renders HIP(TARGET) with a deterministic approximate description", () => {
    const bundle = JSON.parse(
      readFileSync(
        new URL("../../../../web/app/game/train-message.bundle.json", import.meta.url),
        "utf8",
      ),
    ) as TrainMessageBundle;
    const source = state();
    source.charas[52] = {
      charaNum: 52,
      callName: "铃仙",
      location: "神社",
      state: emptyCharaSlotState(),
    };
    // `OTOKOGIRAI(TARGET)` = 1 for a male player, selecting the frightened
    // TFLAG:193=2/3 prose from EVENT_MESSAGE_COM_セクハラ.ERB.
    source.charas[52]!.state.TALENT[81] = 1;
    source.tflagStore = { 193: 2 };
    const router = createTrainMessageRouter(bundle, {
      callNames: { 52: "铃仙" },
      masterName: "主人公",
    });

    const lines = router.collect(310, 52, source, rng);
    // int()=0 → both ELSEIF prefix rolls miss (no 欲情/出産経験/乳品质),
    // the TALENT:108=0 tier picks adjective arm 13 and noun index 0 from
    // the verbatim @HIP port (EVENT_MESSAGE.ERB:516).
    expect(lines.map((line) => line.text).join(" ")).toContain("洋溢着少女气息的紧致屁股");
    expect(router.collectDetailed!(310, 52, source, rng).diagnostics.some((d) => d.formatter === "HIP")).toBe(false);
  });

  it("emits both COM311 hug lines — the fork's LOCAL-subject date gate resolves as TARGET", () => {
    const bundle = JSON.parse(
      readFileSync(
        new URL("../../../../web/app/game/train-message.bundle.json", import.meta.url),
        "utf8",
      ),
    ) as TrainMessageBundle;
    const source = state();
    source.charas[52] = {
      charaNum: 52,
      callName: "铃仙",
      location: "神社:居間",
      state: emptyCharaSlotState(),
    };
    source.charas[52]!.state.TALENT[3] = 1; // 恋慕 → "开心的回抱过来…" arm
    const router = createTrainMessageRouter(bundle, {
      callNames: { 52: "铃仙" },
      masterName: "主人公",
    });

    // EVENT_MESSAGE_COM_セクハラ:91 gates the date-道中 branch behind
    // `CHK_DATENOW(CFLAG:LOCAL:约会中)` — a fork transcription slip for the
    // upstream TARGET subject. Before the date_now LOCAL→TARGET fallback the
    // whole route suppressed, leaving only the handler's fallback narration.
    const lines = router.collect(311, 52, source, rng).map((l) => l.text);
    expect(lines).toContain("主人公紧紧抱住了铃仙");
    expect(lines).toContain("铃仙开心的回抱过来…");
  });

  it("resolver prepends transcript-visible common prose and removes synthetic English narration", () => {
    const catalog = new CommandCatalog();
    const handler: CommandHandler = (ctx) => ({
      state: ctx.state as GameState,
      outcome: "ok",
      events: [
        { kind: "NARRATION", timestamp: 1, text: "玩家 chatted with 灵梦 (ordinary)" },
        { kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "「嗯？」", form: "PRINTFORMW" },
      ],
    });
    catalog.register({ commandNo: 300, handler });
    const router = createTrainMessageRouter({
      byCommand: {
        "300": {
          type: "lines",
          lines: [{ form: "PRINTFORML", line: 1, text: "%CALLNAME:PLAYER%向%CALLNAME:TARGET%搭话。" }],
        },
      },
    });

    const result = resolveCommand(
      { kind: "ISSUE_COMMAND", actor: 0, commandNo: 300, target: 1 },
      state(),
      { catalog, rng, now: () => 99, trainMessageRouter: router },
    );

    expect(result.events.map((event) => event.kind)).toEqual(["NARRATION", "DIALOGUE_LINE"]);
    expect(result.events[0]).toMatchObject({
      kind: "NARRATION",
      text: "玩家向灵梦搭话。",
      presentation: "inline",
      origin: "train-message",
    });
    expect(result.events.some((event) => event.kind === "NARRATION" && /chatted/i.test(event.text))).toBe(false);
  });

  it("replaces the old COM411 English training placeholder with upstream common prose", () => {
    const catalog = new CommandCatalog();
    const handler: CommandHandler = (ctx) => ({
      state: ctx.state as GameState,
      outcome: "ok",
      events: [{ kind: "NARRATION", timestamp: 1, text: "玩家 trained with 灵梦." }],
    });
    catalog.register({ commandNo: 411, handler });
    const router = createTrainMessageRouter({
      byCommand: {
        "411": {
          type: "lines",
          lines: [{ form: "PRINTFORML", line: 1, text: "%CALLNAME:MASTER%和%CALLNAME:TARGET%进行弹幕训练。" }],
        },
      },
    });

    const result = resolveCommand(
      { kind: "ISSUE_COMMAND", actor: 0, commandNo: 411, target: 1 },
      state(),
      { catalog, rng, now: () => 99, trainMessageRouter: router },
    );

    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ kind: "NARRATION", text: "玩家和灵梦进行弹幕训练。" });
  });

  it("resolver removes the old temporary COM300 Chinese summary when TRAIN_MESSAGE exists", () => {
    const catalog = new CommandCatalog();
    const handler: CommandHandler = (ctx) => ({
      state: ctx.state as GameState,
      outcome: "ok",
      events: [
        { kind: "NARRATION", timestamp: 1, text: "%CALLNAME:MASTER%和%CALLNAME:TARGET%简短地说着话。" },
        { kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "「嗯？」", form: "PRINTFORMW" },
      ],
    });
    catalog.register({ commandNo: 300, handler });
    const router = createTrainMessageRouter({
      byCommand: {
        "300": {
          type: "lines",
          lines: [{ form: "PRINTFORML", line: 1, text: "%CALLNAME:PLAYER%简短地说着话" }],
        },
      },
    });

    const result = resolveCommand(
      { kind: "ISSUE_COMMAND", actor: 0, commandNo: 300, target: 1 },
      state(),
      { catalog, rng, now: () => 99, trainMessageRouter: router },
    );

    expect(result.events.map((event) => event.kind)).toEqual(["NARRATION", "DIALOGUE_LINE"]);
    expect(result.events[0]).toMatchObject({ kind: "NARRATION", text: "玩家简短地说着话" });
    expect(result.events.some((event) => event.kind === "NARRATION" && event.text.includes("和%CALLNAME:TARGET%"))).toBe(false);
  });

  it("keeps COM303 authored result without a contradictory handler fallback", () => {
    const catalog = new CommandCatalog();
    catalog.register({
      commandNo: 303,
      handler: (ctx) => ({
        state: ctx.state as GameState,
        outcome: "ok",
        events: [{
          kind: "NARRATION",
          timestamp: 1,
          text: "%CALLNAME:MASTER% 勉强地向 %CALLNAME:TARGET% 道歉；但对方并没有原谅。",
        }],
      }),
    });
    const router = createTrainMessageRouter({
      byCommand: {
        "303": {
          type: "lines",
          lines: [{ form: "PRINTFORML", line: 1, text: "%CALLNAME:TARGET%无可奈何地原谅了%CALLNAME:PLAYER%。" }],
        },
      },
    });

    const result = resolveCommand(
      { kind: "ISSUE_COMMAND", actor: 0, commandNo: 303, target: 1 },
      state(),
      { catalog, rng, now: () => 99, trainMessageRouter: router },
    );

    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ kind: "NARRATION", text: "灵梦无可奈何地原谅了玩家。" });
  });

  it("does not prepend TRAIN_MESSAGE for COM445 gathering, whose handler owns item/EXP prose", () => {
    const catalog = new CommandCatalog();
    const handler: CommandHandler = (ctx) => ({
      state: ctx.state as GameState,
      outcome: "ok",
      events: [
        { kind: "NARRATION", timestamp: 1, text: "%CALLNAME:MASTER% 采集了一番，但什么也没找到。\n采集经验增加了。" },
      ],
    });
    catalog.register({ commandNo: 445, handler });
    const router = createTrainMessageRouter({
      byCommand: {
        "445": {
          type: "lines",
          lines: [
            { form: "PRINTFORML", line: 1, text: "什么也没有找到……" },
            { form: "PRINTFORML", line: 2, text: "共{TFLAG:194}个找到了！" },
          ],
        },
      },
    });

    const result = resolveCommand(
      { kind: "ISSUE_COMMAND", actor: 0, commandNo: 445 },
      state(),
      { catalog, rng, now: () => 99, trainMessageRouter: router },
    );

    const text = result.events.map((event) => ("text" in event ? event.text : "")).join("\n");
    expect(text).toContain("采集经验增加了");
    expect(text).not.toContain("{TFLAG");
    expect(text).not.toContain("什么也没有找到……");
  });
});
