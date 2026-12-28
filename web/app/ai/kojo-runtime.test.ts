// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { DialogueRouter, KojoResolutionStatus } from "../../../modernization/runtime/kojo/types.js";
import { CFLAG_ID, TALENT_ID, TEQUIP_ID } from "../../../modernization/runtime/state/settlement.js";
import { buildInitialState } from "../state/game-state-store.js";
import {
  cachedAuthoredVoiceSamples,
  collectAuthoredVoiceSamples,
  configureAiProviderForTests,
  generateRealtimeAiKojo,
  AI_CHAT_COMMAND_NO,
  inspectAiKojoEligibility,
  prepareRealtimeAiChat,
  prepareRealtimeAiCounterKojo,
  prepareRealtimeAiDateInvitation,
  prepareRealtimeAiKojo,
  recordAiCommand,
  resetAiKojoRuntimeForTests,
} from "./kojo-runtime.js";
import { useAiStore } from "./store.js";

function routerWithStatus(
  status: KojoResolutionStatus,
  overrides: Partial<ReturnType<NonNullable<DialogueRouter["collectDetailed"]>>> = {},
): DialogueRouter {
  return {
    collect: () => [],
    collectDetailed: () => ({
      status,
      lines: [],
      effects: [],
      unsupportedPredicates: [],
      unsupportedEffects: [],
      diagnostics: [],
      ...overrides,
    }),
  } as unknown as DialogueRouter;
}

describe("realtime AI kojo eligibility", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetAiKojoRuntimeForTests();
    useAiStore.getState().updateSettings({
      enabled: true,
      kojoEnabled: true,
      fullAiKojoEnabled: false,
      allowUnsupportedAuthored: false,
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "test-model",
    });
  });

  it("retains H-family and everyday text in the shared interaction history", () => {
    const state = buildInitialState(1);
    recordAiCommand({
      target: 1,
      commandNo: 60,
      outcome: "ok",
      state,
      events: [{ kind: "NARRATION", timestamp: 1, text: "H 会话文本。" }],
    });
    expect(useAiStore.getState().interactionHistory).toHaveLength(1);
    recordAiCommand({
      target: 1,
      commandNo: 300,
      outcome: "ok",
      state,
      events: [{ kind: "NARRATION", timestamp: 2, text: "日常文本。" }],
    });
    expect(useAiStore.getState().interactionHistory).toHaveLength(2);
  });

  it("records the selected H toggle label rather than the next action", () => {
    const before = buildInitialState(1);
    before.charas[1]!.state.TEQUIP[TEQUIP_ID.挑逗モード] = 1;
    const after = structuredClone(before);
    after.charas[1]!.state.TEQUIP[TEQUIP_ID.挑逗モード] = 0;
    const entry = recordAiCommand({ target: 1, commandNo: 826, outcome: "ok",
      beforeState: before, state: after, events: [] });
    expect(entry.commandLabel).toBe("结束挑逗");
  });

  it("only assigns full public history to awake witnesses present at both boundaries of an ordinary exchange", () => {
    const before = buildInitialState(1);
    before.master.location = "神社:境内";
    for (const slot of Object.values(before.charas)) slot.location = "神社:倉庫";
    for (const id of [1, 2, 3, 4, 5]) {
      before.charas[id]!.location = before.master.location;
      before.charas[id]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    }
    before.charas[3]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    before.charas[5]!.location = "神社:倉庫";
    const after = structuredClone(before);
    after.charas[3]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    after.charas[4]!.location = "神社:倉庫";
    after.charas[5]!.location = after.master.location;
    const record = (commandNo: number, previous = before, current = after) => recordAiCommand({
      target: 1, commandNo, outcome: "ok", beforeState: previous, state: current,
      events: [{ kind: "DIALOGUE_LINE", charaNum: 1, timestamp: 1, text: "一起聊了会儿。" }],
    });
    expect(record(300).witnessIds).toEqual([2]);
    expect(record(60).witnessIds).toEqual([]);
    before.charas[1]!.homeLocation = before.master.location;
    after.charas[1]!.homeLocation = after.master.location;
    expect(record(AI_CHAT_COMMAND_NO).witnessIds).toEqual([]);
  });

  it("keeps two typed DeepSeek assistant turns across twenty chat replies per speaker without replaying proposals", async () => {
    const state = buildInitialState(1);
    useAiStore.getState().updateSettings({ model: "deepseek-flash" });
    const router = routerWithStatus("not-authored");
    const reply = (target: number, i: number) => [
      { text: "她看了一眼。", form: "PRINTFORMDL" },
      { text: `第${i}回，${target}。`, form: "PRINTFORML" },
    ];
    try {
      for (const target of [1, 11, 17, 120]) {
        state.charas[target]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
        for (let i = 0; i < 20; i++) {
          const prepared = prepareRealtimeAiChat({ target, state, router, seed: i, semantic: "再给你看一下。" })!;
          const replies = prepared.completion.contextMessages!.filter(message => message.role === "assistant");
          expect(replies.map(message => JSON.parse(message.content))).toEqual(
            [i - 2, i - 1].filter(index => index >= 0).map(index => ({ lines: reply(target, index) })));
          configureAiProviderForTests({ complete: async () => JSON.stringify({
            lines: reply(target, i), choice: { options: ["甲", "乙"].map(label => ({
              label, lines: [{ text: "尚未选择" + label, form: "PRINTFORML" }],
            })) },
          }) });
          await generateRealtimeAiKojo(prepared);
        }
      }
    } finally { resetAiKojoRuntimeForTests(); }
  }, 30000);

  it("binds each triple to the prompted diagonal, discarding incomplete menus but keeping dialogue", async () => {
    const state = buildInitialState(1);
    state.charas[1]!.location = state.master.location;
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 0;
    const seen = new Set<number>();
    const router = routerWithStatus("not-authored");
    for (let i = 0; i < 30 && seen.size < 2; i++) {
      state.time.tickValue += 5;
      const prepared = prepareRealtimeAiKojo({ target: 1, beforeState: state, afterState: state, router, seed: i,
        outcome: "ok", commandNo: 300, events: [], historyEntryId: "command-menu:" + i })!;
      const d = prepared.completion.choiceDiagonal!;
      if (seen.has(d)) continue;
      seen.add(d);
      expect(prepared.completion.system).toMatch(d === 0 ? /守序善良.*绝对中立.*混乱邪恶/ : /守序邪恶.*绝对中立.*混乱善良/);
      for (const count of [2, 3]) {
        configureAiProviderForTests({ complete: async () => JSON.stringify({ lines: [{ text: "随你。" }],
          choice: { diagonal: 1 - d, options: ["出发", "问路", "回家"].slice(0, count).map(label => ({
            label, favor: 99999, effects: label === "出发" ? { 信赖: 2 } : { 好感: 1, money: 99 }, lines: [{ text: "嗯。" }],
          })) } }) });
        const [line] = await generateRealtimeAiKojo(prepared);
        expect(line?.text).toBe("随你。");
        if (count === 2) expect(line?.aiChoice).toBeUndefined();
        else {
          expect(prepared.completion.system).toContain("effects");
          expect(line?.aiChoice?.diagonal).toBe(d);
          expect(line?.aiChoice?.options[0]?.effects).toEqual({ 信赖: 2 });
          expect(line?.aiChoice?.options[1]?.effects).toBeUndefined();
        }
      }
    }
    expect(seen.size).toBe(2);
  });

  it("passes explicit AI chat text verbatim as semantics without a gameplay settlement", () => {
    const state = buildInitialState(1);
    const semantic = "我想问你：今晚愿意一起看看星星吗？\n也可以只聊聊今天发生的事。";
    const prepared = prepareRealtimeAiChat({
      target: 1,
      state,
      semantic,
      router: routerWithStatus("not-authored"),
      seed: 77,
    });
    expect(prepared).toMatchObject({
      commandNo: AI_CHAT_COMMAND_NO,
      feature: "ai-chat",
      target: 1,
    });
    expect(prepared?.playerEvent.text).toBe(semantic);
    expect(prepared?.completion.user).toContain(`"player_semantic": ${JSON.stringify(semantic)}`);
    // Free chat carries no `command` block at all: there is nothing to settle,
    // so the payload claims no settlement and no elapsed time instead of
    // announcing a machine-readable "none".
    expect(prepared?.completion.user).not.toContain('"settlement"');
    expect(prepared?.completion.user).not.toContain('"elapsed_minutes"');
  });

  it("allows a genuinely not-authored everyday route", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    const base = {
      target: 1,
      commandNo: 300,
      outcome: "ok" as const,
      beforeState: before,
      afterState: after,
      events: [{ kind: "NARRATION" as const, timestamp: 1, text: "进行了交谈。" }],
      historyEntryId: "history:1",
      seed: 123,
    };
    expect(inspectAiKojoEligibility({ ...base, router: routerWithStatus("not-authored") })).toMatchObject({
      eligible: true,
      kojoStatus: "not-authored",
    });
    expect(inspectAiKojoEligibility({ ...base, router: routerWithStatus("not-authored"), events: [...base.events,
      { kind: "DIALOGUE_LINE", charaNum: 63, text: "正在卖药。", timestamp: 2, presentation: "ambient" },
    ] })).toMatchObject({ eligible: true, kojoStatus: "not-authored" });
    for (const status of ["gated", "unsupported", "partial"] as const) {
      expect(inspectAiKojoEligibility({ ...base, router: routerWithStatus(status) }).eligible).toBe(false);
    }
  });

  it("allows a completed no-state-change commission scene when its dedicated route is genuinely absent", () => {
    const state = buildInitialState(1);
    const authoredResolution = {
      status: "not-authored" as const,
      lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
    };
    expect(inspectAiKojoEligibility({
      target: 1,
      commandNo: 366,
      outcome: "noop",
      beforeState: state,
      afterState: state,
      events: [{ kind: "NARRATION", timestamp: 1, text: "确认了委托内容。" }],
      router: routerWithStatus("gated"),
      historyEntryId: "history:commission",
      seed: 366,
      authoredResolution,
    })).toMatchObject({ eligible: true, kojoStatus: "not-authored" });
  });

  it("reuses the settle-phase authored resolution instead of re-resolving (C 切片)", () => {
    const before = buildInitialState(1);
    const after = structuredClone(before);
    let detailedCalls = 0;
    const router = {
      collect: () => [],
      collectDetailed: () => {
        detailedCalls += 1;
        return {
          status: "gated" as const,
          lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
        };
      },
    } as unknown as DialogueRouter;
    const base = {
      target: 1,
      commandNo: 300,
      outcome: "ok" as const,
      beforeState: before,
      afterState: after,
      events: [{ kind: "NARRATION" as const, timestamp: 1, text: "进行了交谈。" }],
      historyEntryId: "history:1",
      seed: 123,
    };
    // 缺 authoredResolution：回退重算（bespoke handler 自采口上的命令）。
    expect(inspectAiKojoEligibility({ ...base, router })).toMatchObject({
      eligible: false,
      kojoStatus: "gated",
    });
    expect(detailedCalls).toBe(1);
    // settle 段实际 resolved 的结果直接复用，不再触发 collectDetailed。
    const authored = {
      status: "not-authored" as const,
      lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
    };
    expect(inspectAiKojoEligibility({ ...base, router, authoredResolution: authored })).toMatchObject({
      eligible: true,
      kojoStatus: "not-authored",
    });
    expect(detailedCalls).toBe(1);
  });

  it("uses AI for an invitation only when EVENT 27 is genuinely not authored", () => {
    const state = buildInitialState(1);
    const eventRouter = (status: KojoResolutionStatus) => ({
      collect: () => [],
      collectDetailed: () => ({
        status: "not-authored" as const,
        lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      }),
      resolveEventKojoDetailed: () => ({
        status,
        lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      }),
    }) as unknown as DialogueRouter;
    const base = {
      target: 1,
      beforeState: state,
      afterState: state,
      events: [{ kind: "NARRATION" as const, timestamp: 1, text: "灵梦想邀请你约会。" }],
      seed: 27,
    };
    state.worldEvents = [{
      kind: "date-plan",
      id: "date:test",
      partner: 1,
      seed: 27,
      phase: "offered",
      createdAtTick: state.time.tickValue,
      scheduledStartTick: 2000,
      location: "人間之里",
    }];
    const prepared = prepareRealtimeAiDateInvitation({ ...base, router: eventRouter("not-authored") });
    expect(prepared?.commandNo).toBe(19987);
    expect(prepared?.completion.user).toContain('"label": "主动提出约会邀请"');
    expect(prepared?.completion.user).toContain('"date_invitation"');
    expect(prepared?.completion.user).toContain('"location": "人間之里"');
    for (const status of ["gated", "unsupported", "partial", "resolved"] as const) {
      expect(prepareRealtimeAiDateInvitation({ ...base, router: eventRouter(status) })).toBeNull();
    }
  });

  it("supplements a silent counter route and exposes only the settled action to the prompt", () => {
    const state = buildInitialState(1);
    const router = {
      ...routerWithStatus("not-authored"),
      resolveCounterKojoDetailed: () => ({
        status: "not-authored" as const,
        lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      }),
    } as unknown as DialogueRouter;
    const prepared = prepareRealtimeAiCounterKojo({
      target: 1,
      action: 1,
      commandNo: 300,
      beforeState: state,
      afterState: state,
      events: [{ kind: "NARRATION", timestamp: 1, text: "灵梦靠近了主角。", origin: "counter" }],
      router,
      historyEntryId: "history:counter",
      seed: 10,
    });
    expect(prepared).toMatchObject({
      feature: "counter-kojo",
      presentationMode: "supplement",
      recordHistory: false,
    });
    expect(prepared?.completion.user).toContain('"counter_action"');
    expect(prepared?.completion.user).toContain('"interaction": "counter-initiative"');
    expect(prepared?.completion.user).toContain('"preceding_player_command"');
    expect(prepared?.completion.user).toContain('"settlement": "already_applied"');
    expect(prepared?.completion.system).toContain("本轮由 character_card 指定的角色主动发起");
  });

  it("replaces authored counter dialogue only in full-AI mode and keeps unsafe routes closed", () => {
    const state = buildInitialState(1);
    const counterRouter = (status: KojoResolutionStatus) => ({
      ...routerWithStatus("not-authored"),
      resolveCounterKojoDetailed: () => ({
        status,
        lines: status === "resolved" ? [{ text: "作者主动口上。", form: "PRINTFORML" as const }] : [],
        effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      }),
    }) as unknown as DialogueRouter;
    const input = {
      target: 1,
      action: 1,
      commandNo: 300,
      beforeState: state,
      afterState: state,
      events: [
        { kind: "NARRATION" as const, timestamp: 1, text: "灵梦靠近了主角。", origin: "counter" as const },
        { kind: "DIALOGUE_LINE" as const, timestamp: 1, charaNum: 1, text: "作者主动口上。", origin: "counter" as const },
      ],
      historyEntryId: "history:counter-authored",
      seed: 11,
    };
    expect(prepareRealtimeAiCounterKojo({ ...input, router: counterRouter("resolved") })).toBeNull();
    useAiStore.getState().updateSettings({ fullAiKojoEnabled: true });
    expect(prepareRealtimeAiCounterKojo({ ...input, router: counterRouter("resolved") })).toMatchObject({
      presentationMode: "replace-authored",
      routeStatus: "authored-reference",
    });
    expect(prepareRealtimeAiCounterKojo({ ...input, events: input.events.slice(0, 1), router: counterRouter("gated") })).toBeNull();
    expect(prepareRealtimeAiCounterKojo({ ...input, events: input.events.slice(0, 1), router: counterRouter("unsupported") })).toBeNull();
  });

  it("allows only a proven authored-empty template", () => {
    const state = buildInitialState(1);
    const base = {
      target: 1,
      commandNo: 300,
      outcome: "ok" as const,
      beforeState: state,
      afterState: state,
      events: [] as const,
      historyEntryId: "history:empty",
      seed: 456,
    };
    const empty = routerWithStatus("resolved");
    expect(inspectAiKojoEligibility({ ...base, router: empty })).toMatchObject({
      eligible: true,
      kojoStatus: "authored-empty",
    });
    const prepared = prepareRealtimeAiKojo({ ...base, router: empty });
    expect(prepared?.routeStatus).toBe("authored-empty");
    expect(prepared?.completion.user).not.toContain('"route_status"');
    expect(prepared?.completion.system).not.toContain("# route_status 枚举表");

    expect(inspectAiKojoEligibility({
      ...base,
      router: routerWithStatus("resolved", { effects: [{}] as never }),
    }).eligible).toBe(false);
    expect(inspectAiKojoEligibility({
      ...base,
      router: routerWithStatus("resolved", { unsupportedPredicates: ["UNKNOWN()"] }),
    }).eligible).toBe(false);
    expect(inspectAiKojoEligibility({
      ...base,
      router: routerWithStatus("resolved", { unsupportedEffects: ["CALL UNKNOWN"] }),
    }).eligible).toBe(false);
    expect(inspectAiKojoEligibility({
      ...base,
      router: routerWithStatus("resolved", { diagnostics: [{ code: "unresolved-text", detail: "bad" }] }),
    }).eligible).toBe(false);
  });

  it("keeps command failures and authored output closed while admitting H commands", () => {
    const state = buildInitialState(1);
    const base = {
      target: 1,
      commandNo: 300,
      outcome: "ok" as const,
      beforeState: state,
      afterState: state,
      events: [] as const,
      historyEntryId: "history:1",
      seed: 123,
      router: routerWithStatus("not-authored"),
    };
    expect(inspectAiKojoEligibility({ ...base, outcome: "blocked" }).eligible).toBe(false);
    expect(inspectAiKojoEligibility({
      ...base,
      events: [{ kind: "DIALOGUE_LINE", timestamp: 1, charaNum: 1, text: "原文" }],
    }).eligible).toBe(false);
    expect(inspectAiKojoEligibility({ ...base, commandNo: 60 }).eligible).toBe(true);
    const prepared = prepareRealtimeAiKojo({ ...base, commandNo: 60 });
    // 这条内容强度对齐的约束在 2026-09-11 的 prompt 重写里被用户有意去掉，
    // 不再断言；亲密命令仍靠 runtime 的 intimate 标记与关系数据约束。
    expect(prepared?.completion.user).toContain('"intimate": true');
  });

  it("replaces eligible authored command dialogue only in explicit full-AI mode without copying it into the scene", () => {
    const state = buildInitialState(1);
    const base = {
      target: 1,
      commandNo: 300,
      outcome: "ok" as const,
      beforeState: state,
      afterState: state,
      events: [
        { kind: "NARRATION" as const, timestamp: 1, text: "规则结算旁白。" },
        { kind: "DIALOGUE_LINE" as const, timestamp: 2, charaNum: 1, text: "原作者这次写下的回应。" },
      ],
      historyEntryId: "history:full-ai",
      seed: 321,
      router: routerWithStatus("resolved", {
        lines: [{ text: "原作者这次写下的回应。", form: "PRINTFORML", line: 1 }],
      }),
    };
    expect(inspectAiKojoEligibility(base).eligible).toBe(false);

    useAiStore.getState().updateSettings({ fullAiKojoEnabled: true });
    expect(inspectAiKojoEligibility(base)).toMatchObject({
      eligible: true,
      kojoStatus: "authored-reference",
    });
    const prepared = prepareRealtimeAiKojo(base);
    expect(prepared).toMatchObject({
      routeStatus: "authored-reference",
      presentationMode: "replace-authored",
      visibleEventsOnSuccess: ["旁白：规则结算旁白。"],
    });
    expect(prepared?.completion.user).not.toContain('"route_status"');
    expect(prepared?.completion.user).not.toContain('"purpose": "interaction_shape"');
    expect(prepared?.completion.user).toContain('"interaction": "open-conversation"');
    expect(prepared?.completion.user).not.toContain("原作者这次写下的回应。");
    expect(prepared?.completion.user).not.toContain('"purpose": "voice"');
    expect(prepared?.completion.system).toContain("【指令演绎】");
    const document = JSON.parse(
      prepared!.completion.user.slice(prepared!.completion.user.indexOf("{")),
    ) as { runtime: { visible_events: { kind: string; text: string }[] } };
    expect(document.runtime.visible_events).toContainEqual({ kind: "narration", text: "规则结算旁白。" });
    expect(document.runtime.visible_events.some((event) => event.text.includes("原作者这次写下的回应"))).toBe(false);

    expect(inspectAiKojoEligibility({ ...base, commandNo: 60 }).eligible).toBe(true);
    expect(inspectAiKojoEligibility({
      ...base,
      router: routerWithStatus("partial", {
        lines: [{ text: "只有部分可解析。", form: "PRINTFORML", line: 1 }],
      }),
    }).eligible).toBe(false);
  });

  it("M3 admits only a silent unsupported authored route when explicitly enabled", () => {
    const state = buildInitialState(1);
    const base = {
      target: 1,
      commandNo: 300,
      outcome: "ok" as const,
      beforeState: state,
      afterState: state,
      events: [] as const,
      historyEntryId: "history:m3",
      seed: 321,
    };
    expect(inspectAiKojoEligibility({ ...base, router: routerWithStatus("unsupported") }).eligible).toBe(false);
    useAiStore.getState().updateSettings({ allowUnsupportedAuthored: true });
    expect(inspectAiKojoEligibility({ ...base, router: routerWithStatus("unsupported") })).toMatchObject({
      eligible: true,
      kojoStatus: "unsupported",
    });
    expect(inspectAiKojoEligibility({ ...base, router: routerWithStatus("gated") }).eligible).toBe(false);
    expect(inspectAiKojoEligibility({ ...base, router: routerWithStatus("partial") }).eligible).toBe(false);
    const prepared = prepareRealtimeAiKojo({ ...base, router: routerWithStatus("unsupported") });
    expect(prepared?.routeStatus).toBe("unsupported");
    expect(prepared?.playerEffects).toBeUndefined();
    expect(prepared?.completion.system).not.toContain("player_effects");
    expect(prepared?.completion.user).not.toContain('"route_status"');
    expect(prepared?.completion.system).not.toContain("# route_status 枚举表");
  });

  it.each([
    { sourceRevision: "compiled-revision", unsupportedEffects: ["CALL otherOwner"] },
    { unsupportedEffects: ["KOJO_SOURCE changed while awaiting a choice"] },
  ])("keeps failed linked commands and counters out of M3 and full AI (%j)", failure => {
    useAiStore.getState().updateSettings({ allowUnsupportedAuthored: true, fullAiKojoEnabled: true });
    const state = buildInitialState(1);
    const router = routerWithStatus("unsupported", failure);
    const input = {
      target: 1, commandNo: 300, outcome: "ok" as const, beforeState: state, afterState: state,
      events: [] as const, historyEntryId: "closed-transaction", seed: 11,
      router: { ...router, resolveCounterKojoDetailed: router.collectDetailed },
    };
    expect(inspectAiKojoEligibility(input).eligible).toBe(false);
    expect(prepareRealtimeAiKojo(input)).toBeNull();
    expect(prepareRealtimeAiCounterKojo({ ...input, action: 1 })).toBeNull();
  });

  it("extracts examples through the live selected-variant router without committing effects", () => {
    const state = buildInitialState(1);
    state.selectedKojoVariants = { 1: "2" };
    const flagsBefore = structuredClone(state.flagStore);
    const router = {
      collect: () => [],
      collectDetailed: (_chara: number, commandNo: number, current: typeof state) => ({
        status: commandNo === 301 && current.selectedKojoVariants?.[1] === "2" ? "resolved" as const : "not-authored" as const,
        lines: commandNo === 301 ? [{ text: "当前变体的说话方式。", form: "PRINTFORML" }] : [],
        effects: [{ kind: "set-flag", namespace: "TFLAG", index: 1, value: 1 }],
        unsupportedPredicates: [],
        unsupportedEffects: [],
        diagnostics: [],
      }),
    } as unknown as DialogueRouter;
    expect(collectAuthoredVoiceSamples({ router, state, target: 1, seed: 1 })).toEqual([
      "灵梦（作者互动口上样例 [301]泡茶）：当前变体的说话方式。",
    ]);
    expect(state.flagStore).toEqual(flagsBefore);
  });

  it("uses authored examples from the live H command family", () => {
    const state = buildInitialState(1);
    const router = {
      collect: () => [],
      collectDetailed: (_chara: number, commandNo: number) => ({
        status: commandNo === 61 ? "resolved" as const : "not-authored" as const,
        lines: commandNo === 61
          ? [{ text: "同一 H 命令族的作者口吻。", form: "PRINTFORML" as const }]
          : [],
        effects: [],
        unsupportedPredicates: [],
        unsupportedEffects: [],
        diagnostics: [],
      }),
    } as unknown as DialogueRouter;

    expect(collectAuthoredVoiceSamples({
      router,
      state,
      target: 1,
      seed: 61,
      excludeCommandNo: 60,
      preferredFamilyId: "v",
    })).toEqual([
      expect.stringContaining("[61]"),
    ]);
  });

  it("keeps each authored interaction intact, prioritizes relationship routes, and caps groups at 10", () => {
    const state = buildInitialState(1);
    state.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
    const commands: number[] = [];
    const router = {
      collect: () => [],
      collectDetailed: (_chara: number, commandNo: number) => {
        commands.push(commandNo);
        return {
          status: "resolved" as const,
          lines: [
            { text: `动作 ${commandNo}`, form: "PRINTFORMDL" as const },
            { text: `台词 ${commandNo}`, form: "PRINTFORML" as const },
          ],
          effects: [],
          unsupportedPredicates: [],
          unsupportedEffects: [],
          diagnostics: [],
        };
      },
    } as unknown as DialogueRouter;

    const samples = collectAuthoredVoiceSamples({ router, state, target: 1, seed: 77 });
    expect(samples).toHaveLength(10);
    expect(commands).toHaveLength(10);
    expect(commands.every((commandNo) => commandNo >= 302 && commandNo <= 361)).toBe(true);
    expect(samples.every((sample) => /动作 \d+ \/ 台词 \d+/.test(sample))).toBe(true);
  });
});

describe("cached authored voice samples (B 切片)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetAiKojoRuntimeForTests();
  });

  function countingRouter(): { router: DialogueRouter; calls: number[] } {
    const calls: number[] = [];
    const router = {
      collect: () => [],
      collectDetailed: (_chara: number, commandNo: number) => {
        calls.push(commandNo);
        return {
          status: "resolved" as const,
          lines: [{ text: `样例 ${commandNo}`, form: "PRINTFORML" as const }],
          effects: [],
          unsupportedPredicates: [],
          unsupportedEffects: [],
          diagnostics: [],
        };
      },
    } as unknown as DialogueRouter;
    return { router, calls };
  }

  it("hits the cache for the same character/family/relationship/day key", () => {
    const state = buildInitialState(1);
    const { router, calls } = countingRouter();
    const first = cachedAuthoredVoiceSamples({ router, state, target: 1, seed: 7, preferredFamilyId: "v" });
    expect(calls.length).toBeGreaterThan(0);
    const scannedAfterFirst = calls.length;
    const second = cachedAuthoredVoiceSamples({ router, state, target: 1, seed: 99, preferredFamilyId: "v" });
    expect(calls).toHaveLength(scannedAfterFirst); // 命中：不再触发 collectDetailed
    expect(second).toEqual(first);
  });

  it("resamples when the relationship talents, kojoMemory, or day changes", () => {
    const state = buildInitialState(1);
    const { router, calls } = countingRouter();
    cachedAuthoredVoiceSamples({ router, state, target: 1, seed: 7 });
    const baseline = calls.length;

    state.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 1;
    cachedAuthoredVoiceSamples({ router, state, target: 1, seed: 7 });
    expect(calls.length).toBeGreaterThan(baseline);
    const afterTalent = calls.length;

    state.kojoMemory = { 1: { firstTime: { "新事件": true }, once: {} } };
    cachedAuthoredVoiceSamples({ router, state, target: 1, seed: 7 });
    expect(calls.length).toBeGreaterThan(afterTalent);
    const afterMemory = calls.length;

    state.time = { ...state.time, dayIndex: state.time.dayIndex + 1 };
    cachedAuthoredVoiceSamples({ router, state, target: 1, seed: 7 });
    expect(calls.length).toBeGreaterThan(afterMemory);
  });

  it("does not reuse another author's samples or resurrect disabled kojo from cache", () => {
    const state = buildInitialState(1);
    const { router, calls } = countingRouter();
    const sample = () => cachedAuthoredVoiceSamples({ router, state, target: 1, seed: 7 });
    state.selectedKojoVariants = { 1: "0" };
    expect(sample().length).toBeGreaterThan(0);
    const before = calls.length;
    state.selectedKojoVariants = { 1: "2" };
    sample();
    expect(calls.length).toBeGreaterThan(before);
    state.disabledKojo = { 1: true };
    expect(sample()).toEqual([]);
  });

  it("filters the excluded command after a cache hit", () => {
    const state = buildInitialState(1);
    const { router } = countingRouter();
    const all = cachedAuthoredVoiceSamples({ router, state, target: 1, seed: 7 });
    expect(all.length).toBeGreaterThan(0);
    const excludedNo = Number(all[0]!.match(/\[(\d+)\]/)?.[1]);
    expect(Number.isFinite(excludedNo)).toBe(true);
    const filtered = cachedAuthoredVoiceSamples({ router, state, target: 1, seed: 7, excludeCommandNo: excludedNo });
    expect(filtered).toHaveLength(all.length - 1);
    expect(filtered.every((sample) => !sample.includes(`[${excludedNo}]`))).toBe(true);
  });

  it("rescans after resetAiKojoRuntimeForTests clears the cache", () => {
    const state = buildInitialState(1);
    const { router, calls } = countingRouter();
    cachedAuthoredVoiceSamples({ router, state, target: 1, seed: 7 });
    const beforeReset = calls.length;
    resetAiKojoRuntimeForTests();
    cachedAuthoredVoiceSamples({ router, state, target: 1, seed: 7 });
    expect(calls.length).toBeGreaterThan(beforeReset);
  });
});
