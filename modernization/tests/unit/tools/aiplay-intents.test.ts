import { describe, expect, it } from "vitest";
import type { Action } from "../../../scripts/aiplay/engine";
import { commandCatalog, hashIntentView, runIntent, validateIntent, type Control, type Intent, type IntentPort, type IntentView } from "../../../scripts/aiplay/intents";

const control = (testId: string, name = testId, data: Record<string, string> = {}, extra: Partial<Control> = {}): Control => ({ testId, name, data, disabled: false, ...extra });
const person = (id = 1, selected = true) => control("scene-roster-name", `person${id}`, { chara: String(id) }, { pressed: selected });
const cmd = (no: number, name = `command${no}`) => control("action-button", name, { "command-no": String(no) });
const send = { ...control("send", "[发送]"), testId: null };
const view = (controls: Control[] = [], patch: Partial<IntentView> = {}): IntentView => ({
  guard: { screen: "game-client", scene: "home", night: "", dialogs: [], choices: [], pending: [], errors: [], signals: [] },
  controls, clock: "day36 09:37", location: "home", dialogue: "", encounterName: "", encounterResult: false, ...patch,
});
function fixture(scenes: IntentView[]) {
  let index = 0, tick = 0;
  const actions: Action[] = [], checkpoints: string[] = [], records: unknown[] = [];
  const port: IntentPort = {
    inspect: async () => structuredClone(scenes[Math.min(index, scenes.length - 1)]!),
    perform: async a => { actions.push(a); tick += a.type === "wait" ? a.ms : 150; index++; },
    checkpoint: async (_, reason) => { checkpoints.push(reason); return ["review.json", "review.png"]; },
    log: async record => { records.push(record); },
  };
  return { port, actions, checkpoints, records, now: () => tick, start: scenes[0]! };
}
const request = (f: { start: IntentView }, intent: Intent, bounds = {}) => ({ observedGuard: hashIntentView(f.start), intent, ...bounds });

describe("AIPlay intentions (offline scripted UI, no player connection)", () => {
  it("finds, walks, greets, selects and reports a commission in one model intention", async () => {
    const search = control("excom-whereabouts");
    const tracked = view([control("excom-whereabouts-body"), control("whereabouts-track", "Reimu", { chara: "1" }, { characterName: "Reimu" })]);
    tracked.guard.dialogs = ["excom-panel:所在地察觉"];
    const encounter = view([control("walk-encounter"), control("walk-greet")], { encounterName: "other" });
    encounter.guard.dialogs = ["walk-encounter:移动中遭遇"];
    const resultCard = view([control("walk-encounter")], { encounterResult: true });
    resultCard.guard.dialogs = ["walk-encounter:移动中遭遇"];
    const report = cmd(366, "委托报告");
    const pending = view([person()], { dialogue: "report settling" }); pending.guard.pending = ["interaction-ai-pending"];
    const f = fixture([view([search]), tracked, encounter, resultCard, view([person(1, false), report]), view([person(), report]), pending,
      view([person(), control("interaction-show-all")], { dialogue: "获得了¥500" }), view([person(), cmd(300)], { dialogue: "获得了¥500" })]);
    const r = await runIntent(request(f, { kind: "report-commission", characterId: 1 }), f.port, f.now);
    expect(r).toMatchObject({ status: "executed", commandIssued: true, reason: "ui-flow-finished" });
    expect(f.actions.map(a => a.type === "click" ? a.target.testId : a.type)).toEqual(["excom-whereabouts", "whereabouts-track", "walk-greet", "walk-encounter", "scene-roster-name", "command", "wait", "interaction-show-all", "wait"]);
    expect(f.actions.filter(a => a.type === "command")).toHaveLength(1);
    expect(f.checkpoints).toEqual([]);
    expect(r.transcript).toContain("获得了¥500");
  });
  it("stops rather than reusing report intention to accept or abandon another commission", async () => {
    const f = fixture([view([person(), cmd(366, "听取委托")])]);
    expect(await runIntent(request(f, { kind: "report-commission", characterId: 1 }), f.port, f.now)).toMatchObject({ status: "review", reason: "commission-not-ready-to-report", commandIssued: false });
    expect(f.actions).toEqual([]);
  });
  it("consumes only explicitly supplied menu answers, then stops at any new choice", async () => {
    const menu = view([control("prompt-menu"), { ...control("option", "只招待对方"), testId: null, promptOption: true }]);
    menu.guard.dialogs = ["prompt-menu:"]; menu.guard.choices = ["prompt-option:只招待对方:false"];
    const unexpected = view([]); unexpected.guard.choices = ["interaction-choice-0:接受:false"];
    const f = fixture([view([cmd(415)]), menu, unexpected]);
    const r = await runIntent(request(f, { kind: "command", commandNo: 415, answers: ["只招待对方"] }), f.port, f.now);
    expect(r).toMatchObject({ status: "review", reason: "new-choice-review", commandIssued: true });
    expect(f.actions).toHaveLength(2);
    expect(f.checkpoints).toEqual(["new-choice-review"]);
  });
  it("does not automatically answer an initial choice even if a command has planned answers", async () => {
    const v = view([control("prompt-menu")]); v.guard.choices = ["prompt-option:接受:false"];
    const f = fixture([v]);
    expect(await runIntent(request(f, { kind: "command", commandNo: 366, answers: ["接受"] }), f.port, f.now)).toMatchObject({ reason: "new-choice-review" });
    expect(f.actions).toHaveLength(0);
  });
  it("stops at a night screen without blindly continuing night events", async () => {
    const night = view([]); night.guard.night = "event";
    const f = fixture([view([cmd(402)]), night]);
    expect(await runIntent(request(f, { kind: "command", commandNo: 402 }), f.port, f.now)).toMatchObject({ status: "review", reason: "night-or-non-game-review", commandIssued: true });
    expect(f.actions).toHaveLength(1);
  });
  it("reads known night report pages in one intention and leaves the morning button alone", async () => {
    const a = view([control("night-more")], { dialogue: "report1" }); a.guard.night = "settlement";
    const b = view([control("night-more")], { dialogue: "report2" }); b.guard.night = "settlement";
    const end = view([control("night-continue-menu")], { dialogue: "report3" }); end.guard.night = "settlement";
    const f = fixture([a, b, end]);
    expect(await runIntent(request(f, { kind: "read-night-report" }), f.port, f.now)).toMatchObject({ status: "executed", reason: "night-report-read", transcript: ["report1", "report2", "report3"] });
    expect(f.actions).toEqual([{ type: "click", target: { testId: "night-more", data: {} } }, { type: "click", target: { testId: "night-more", data: {} } }]);
  });
  it("interrupts night reading immediately on a new acquisition signal or event", async () => {
    for (const key of ["signals", "choices"] as const) {
      const a = view([control("night-more")]); a.guard.night = "settlement";
      const b = structuredClone(a); b.guard[key] = [key === "signals" ? "灵梦获得思慕" : "daily-event-yes:接受:false"];
      const f = fixture([a, b]);
      expect((await runIntent(request(f, { kind: "read-night-report" }), f.port, f.now)).status).toBe("review");
      expect(f.actions).toHaveLength(1);
    }
  });
  it.each(["errors", "signals"] as const)("interrupts immediately on new %s", async field => {
    const next = view([]); next.guard[field] = [field === "errors" ? "page error" : "获得思慕"];
    const f = fixture([view([cmd(300)]), next]);
    expect((await runIntent(request(f, { kind: "command", commandNo: 300 }), f.port, f.now)).status).toBe("review");
    expect(f.actions).toHaveLength(1);
  });
  it("stops on an unknown dialog and preserves evidence", async () => {
    const v = view([cmd(300)]); v.guard.dialogs = [":unknown"];
    const f = fixture([v]);
    expect(await runIntent(request(f, { kind: "command", commandNo: 300 }), f.port, f.now)).toMatchObject({ reason: "unknown-dialog-review", paths: ["review.json", "review.png"] });
    expect(f.actions).toHaveLength(0);
  });
  it("detects stale command/target/time despite unchanged low-level screen", async () => {
    const f = fixture([view([person(), cmd(300)])]);
    const stale = { ...request(f, { kind: "command", characterId: 1, commandNo: 300 }), observedGuard: hashIntentView(view([person(2), cmd(300)])) };
    expect((await runIntent(stale, f.port, f.now)).reason).toBe("observed-guard-mismatch");
    expect(f.actions).toHaveLength(0);
  });
  it("rechecks target just before input instead of dispatching to a replacement NPC", async () => {
    const f = fixture([view([person(), cmd(300)])]);
    let reads = 0;
    f.port.inspect = async () => ++reads > 1 ? view([person(2), cmd(300)]) : f.start;
    expect((await runIntent(request(f, { kind: "command", characterId: 1, commandNo: 300 }), f.port, f.now)).reason).toBe("whereabouts-unavailable");
    expect(f.actions.filter(a => a.type !== "wait")).toEqual([]);
  });
  it("locally resamples delayed ordinary arrival narration instead of waking the model", async () => {
    const arrival = view([person(), control("interaction-show-all")], { dialogue: "到达口上" });
    const f = fixture([view([person(), cmd(300)]), arrival, view([person(), cmd(300)]), view([person()], { dialogue: "会话结果" })]);
    const inspect = f.port.inspect;
    let reads = 0;
    f.port.inspect = async () => ++reads === 2 ? arrival : inspect();
    const r = await runIntent(request(f, { kind: "command", commandNo: 300, characterId: 1 }), f.port, f.now);
    expect(r.status).toBe("executed");
    expect(f.actions.filter(a => a.type === "command")).toHaveLength(1);
    expect(f.checkpoints).toEqual([]);
  });
  it("sends exactly one chat and locally waits to its bound without retries", async () => {
    const chat = control("interaction-ai-chat-input");
    const pending = view([person()]); pending.guard.pending = ["interaction-ai-pending"];
    const f = fixture([view([person(), control("ai-chat-button")]), view([person(), chat]), view([person(), chat, send]), pending]);
    const r = await runIntent(request(f, { kind: "ai-chat", characterId: 1, message: "关于刚才的浇水" }, { timeoutMs: 2000 }), f.port, f.now);
    expect(r).toMatchObject({ status: "review", reason: "intention-timeout", commandIssued: true });
    expect(f.actions.filter(a => a.type === "click" && a.target.name === "[发送]")).toHaveLength(1);
    expect(f.actions.filter(a => a.type === "fill")).toHaveLength(1);
    expect(f.checkpoints).toHaveLength(1);
  });
  it("requires a complete new AI reply, not merely a cleared spinner or old text", async () => {
    for (const aiReply of ["", "previous reply"]) {
      const chat = control("interaction-ai-chat-input");
      const f = fixture([view([person(), control("ai-chat-button")]), view([person(), chat]), view([person(), chat, send], { aiReply: "previous reply" }), view([person()], { aiReply })]);
      expect((await runIntent(request(f, { kind: "ai-chat", characterId: 1, message: "hello" }), f.port, f.now)).reason).toBe("ai-reply-unverified");
    }
  });
  it("accepts a new complete AI reply and returns its text", async () => {
    const chat = control("interaction-ai-chat-input", "[发送]");
    // The real InteractionBox also has a close button while the chat form is open.
    const f = fixture([view([person(), control("ai-chat-button")]), view([person(), chat, control("interaction-exit-button")]), view([person(), chat, send, control("interaction-exit-button")]), view([person()], { aiReply: "谢谢你浇水", dialogue: "谢谢你浇水" })]);
    expect(await runIntent(request(f, { kind: "ai-chat", characterId: 1, message: "浇水好了" }), f.port, f.now)).toMatchObject({ status: "executed", transcript: ["谢谢你浇水"] });
  });
  it("validates destination using the visible current-room map marker", async () => {
    const currentRoom = control("colored-map-roomlabel", "room（当前）", { room: "神社:本堂" }, { disabled: true, title: "当前所在" });
    const f = fixture([view([control("excom-move")]), view([control("colored-map"), currentRoom, control("map-close")]), view([])]);
    expect(await runIntent(request(f, { kind: "move", location: "神社:本堂" }), f.port, f.now)).toMatchObject({ status: "executed", reason: "arrived" });
    expect(f.actions).toHaveLength(2);
  });
  it("reports missing character on current map instead of guessing a different region", async () => {
    const f = fixture([view([control("excom-whereabouts")]), view([control("excom-whereabouts-body")])]);
    expect((await runIntent(request(f, { kind: "visit", characterId: 1 }), f.port, f.now)).reason).toBe("character-not-found-on-current-map");
  });
  it("bounds repeated moving-target searches", async () => {
    const search = view([control("excom-whereabouts")]);
    const track = view([control("excom-whereabouts-body"), control("whereabouts-track", "one", { chara: "1" })]);
    const f = fixture([search, track, search, track, search, track, search, track]);
    expect((await runIntent(request(f, { kind: "visit", characterId: 1 }), f.port, f.now)).reason).toBe("character-keeps-moving-review");
    expect(f.actions).toHaveLength(7);
  });
  it("discovers fresh command availability without a screenshot per input", () => {
    expect(commandCatalog(view([cmd(300), { ...cmd(301), disabled: true }, person()]))).toEqual(["300:command300:false", "301:command301:true"]);
  });
  it.each([
    { kind: "set-state", value: 1500 }, { kind: "visit", characterId: 0 },
    { kind: "move", location: "" }, { kind: "command", commandNo: 300, answers: ["yes"], eval: "anything" },
    { kind: "ai-chat", characterId: 1, message: "" },
  ])("rejects malformed/unbounded intentions before any UI access: %j", intent => {
    expect(() => validateIntent({ observedGuard: "a".repeat(64), intent })).toThrow();
  });
});
