import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertLoopback, boundary, hashGuard, runBatch, validatePlan, type Action, type Guard, type Port } from "../../../scripts/aiplay/engine";
import { inspectPlayerDom } from "../../../scripts/aiplay/cdp";

const clean = (patch: Partial<Guard> = {}): Guard => ({ screen: "game-client", scene: "home", night: "", dialogs: [], choices: [], pending: [], errors: [], signals: [], ...patch });
const click: Action = { type: "click", target: { testId: "action-button", data: { "command-no": "300" } } };
const plan = (actions: unknown[], patch: Partial<Guard> = {}) => ({ observedGuard: hashGuard(clean(patch)), actions });
function fake(updates: Partial<Guard>[] = [], failure?: string) {
  let current = clean();
  const actions: Action[] = [];
  const checkpoints: { index: number; reason: string }[] = [];
  const records: Record<string, unknown>[] = [];
  const port: Port = {
    guard: async () => structuredClone(current),
    perform: async action => {
      if (failure) throw new Error(failure);
      current = clean(updates[actions.length] ?? current);
      actions.push(action);
    },
    checkpoint: async (index, reason) => { checkpoints.push({ index, reason }); return [`snapshot-${checkpoints.length}.json`, `snapshot-${checkpoints.length}.png`]; },
    log: async record => { records.push(record); },
  };
  return { port, actions, checkpoints, records, initial: (guard: Partial<Guard>) => { current = clean(guard); } };
}

describe("aiplay bounded batches (fake port; no game or network)", () => {
  it("captures every fifth action and the final remainder without per-step screenshots", async () => {
    const f = fake();
    const result = await runBatch(plan(Array(12).fill(click)), f.port);
    expect(result).toMatchObject({ status: "complete", completed: 12, remaining: 0 });
    expect(f.checkpoints.map(c => c.index)).toEqual([5, 10, 12]);
    expect(f.records).toHaveLength(12);
  });
  it.each([5, 10])("takes exactly %i / 5 checkpoints with no duplicate final screenshot", async count => {
    const f = fake();
    await runBatch(plan(Array(count).fill(click)), f.port);
    expect(f.checkpoints.map(c => c.index)).toEqual(count === 5 ? [5] : [5, 10]);
  });
  it.each([
    ["choice-changed", { choices: ["outing-event-option-1:帮助"] }],
    ["dialog-changed", { dialogs: ["outing-event-result:路上遭遇"] }],
    ["night-stage-changed", { night: "event" }],
    ["scene-changed", { scene: "forest" }],
    ["screen-changed", { screen: "screen-shop" }],
    ["pending", { pending: ["interaction-ai-pending"] }],
    ["page-error", { errors: ["console.error"] }],
    ["visible-acquisition-signal-review", { signals: ["取得了思慕"] }],
  ] as const)("stops at %s and leaves the remaining action unperformed", async (reason, patch) => {
    const f = fake([patch as Partial<Guard>]);
    const result = await runBatch(plan([click, click]), f.port);
    expect(result).toMatchObject({ status: "stopped", reason, completed: 1, remaining: 1 });
    expect(f.actions).toHaveLength(1);
    expect(f.checkpoints.at(-1)?.reason).toBe(reason);
  });
  it("does not treat an existing visible acquisition/history line as newly acquired", async () => {
    const f = fake(); f.initial({ signals: ["取得了思慕"] });
    const result = await runBatch(plan([click, click], { signals: ["取得了思慕"] }), f.port);
    expect(result.status).toBe("complete");
    expect(f.actions).toHaveLength(2);
  });
  it("refuses a multi-step plan starting in a choice, night or dialog", async () => {
    for (const patch of [{ choices: ["yes"] }, { night: "report" }, { dialogs: ["prompt"] }]) {
      const f = fake(); f.initial(patch);
      expect(await runBatch(plan([click, click], patch), f.port)).toMatchObject({ reason: "guarded-start-requires-single-step", completed: 0, remaining: 2 });
      expect(f.actions).toHaveLength(0);
    }
  });
  it("allows an explicit single choice action and does not auto-close anything", async () => {
    const f = fake([{ choices: [] }]); f.initial({ choices: ["yes"] });
    const result = await runBatch(plan([click], { choices: ["yes"] }), f.port);
    expect(result).toMatchObject({ completed: 1, reason: "choice-changed" });
    expect(f.actions).toEqual([click]);
  });
  it("only permits a single wait while an AI response is pending", async () => {
    const f = fake(); f.initial({ pending: ["AI"] });
    expect(await runBatch(plan([click], { pending: ["AI"] }), f.port)).toMatchObject({ reason: "pending-start-allows-wait-only", completed: 0 });
    const wait: Action = { type: "wait", ms: 50 };
    expect(await runBatch(plan([wait], { pending: ["AI"] }), f.port)).toMatchObject({ completed: 1 });
    expect(f.actions).toEqual([wait]);
  });
  it("refuses ambiguity and records failure without counting an input", async () => {
    const f = fake([], "ambiguous-target");
    expect(await runBatch(plan([click]), f.port)).toMatchObject({ status: "stopped", reason: "ambiguous-target", completed: 0, remaining: 1 });
    expect(f.actions).toHaveLength(0);
    expect(f.records[0]).toMatchObject({ error: "ambiguous-target" });
    expect(f.checkpoints).toHaveLength(1);
  });
  it("checks an asynchronous boundary immediately before the next input", async () => {
    const f = fake();
    let checks = 0;
    f.port.guard = async () => clean(++checks >= 2 ? { choices: ["new"] } : {});
    expect(await runBatch(plan([click, click]), f.port)).toMatchObject({ completed: 0, reason: "choice-changed" });
    expect(f.actions).toHaveLength(0);
  });
  it("fails invalid plans before touching the port", async () => {
    const f = fake();
    await expect(runBatch(plan([{ type: "eval", expression: "unsafe" }]), f.port)).rejects.toThrow("Unsupported action");
    expect(f.checkpoints).toHaveLength(0);
  });
  it("rejects a stale observed guard before even a single Enter can touch a newly opened event", async () => {
    const f = fake(); f.initial({ choices: ["new event choice"] });
    expect(await runBatch(plan([{ type: "key", key: "Enter" }]), f.port)).toMatchObject({ completed: 0, remaining: 1, reason: "observed-guard-mismatch" });
    expect(f.actions).toHaveLength(0);
    expect(f.checkpoints).toHaveLength(1);
    expect(() => validatePlan({ actions: [click] })).toThrow("observedGuard");
  });
  it("allows an exact expected movement transition to continue the batch", async () => {
    const f = fake([{ scene: "forest" }]);
    const move: Action = { ...click, expectAfter: { scene: "forest" } };
    expect(await runBatch(plan([move, click]), f.port)).toMatchObject({ status: "complete", completed: 2 });
    expect(f.checkpoints).toHaveLength(1);
  });
  it("stops on an unexpected destination even when another destination was declared", async () => {
    const f = fake([{ scene: "bamboo" }]);
    expect(await runBatch(plan([{ ...click, expectAfter: { scene: "forest" } }, click]), f.port)).toMatchObject({ completed: 1, remaining: 1, reason: "scene-changed" });
  });
  it("treats expected movement as a postcondition even if the page never changed", async () => {
    const f = fake();
    expect(await runBatch(plan([{ ...click, expectAfter: { scene: "forest" } }, click]), f.port)).toMatchObject({ completed: 1, remaining: 1, reason: "scene-changed" });
    const screen = fake();
    expect(await runBatch(plan([{ ...click, expectAfter: { screen: "world-map" } }, click]), screen.port)).toMatchObject({ completed: 1, remaining: 1, reason: "screen-changed" });
  });
  it("never lets expected movement suppress new event choices", async () => {
    const f = fake([{ scene: "forest", choices: ["new event"] }]);
    expect(await runBatch(plan([{ ...click, expectAfter: { scene: "forest" } }, click]), f.port)).toMatchObject({ completed: 1, remaining: 1, reason: "choice-changed" });
  });
});

describe("aiplay restricted input and endpoint contracts", () => {
  it.each(["http://127.0.0.1:9223", "http://localhost:9223", "http://[::1]:9223"])("accepts loopback %s", url => {
    expect(assertLoopback(url).port).toBe("9223");
  });
  it.each(["https://example.com", "http://127.0.0.1.example.com", "file:///tmp/x", "http://127.0.0.1:9223/evil", "http://user:secret@localhost:9223", "http://localhost:9223/?token=secret", "ws://example.com/devtools/page/1"])("rejects endpoint %s", url => {
    expect(() => assertLoopback(url, url.startsWith("ws:"))).toThrow();
  });
  it("validates advertised websockets too", () => {
    expect(assertLoopback("ws://127.0.0.1:9223/devtools/page/abc", true).hostname).toBe("127.0.0.1");
    expect(() => assertLoopback("ws://evil.invalid/devtools/page/abc", true)).toThrow();
  });
  it("supports only bounded keys, waits, checkpoints, and exact target attributes", () => {
    expect(validatePlan(plan([{ type: "click", target: { testId: "world-map-region-list", data: { region: "2" } } }])).checkpointEvery).toBe(5);
    expect(() => validatePlan({ ...plan([]), checkpointEvery: 6 })).toThrow();
    expect(() => validatePlan(plan([{ type: "key", key: "F12" }]))).toThrow();
    expect(() => validatePlan(plan([{ type: "wait", ms: 10001 }]))).toThrow();
    expect(() => validatePlan(plan([{ type: "click", target: { selector: "body" } }]))).toThrow();
    expect(() => validatePlan(plan([{ type: "click", target: { testId: "x", data: { "x] body": "z" } } }]))).toThrow();
  });
  it("does not stop merely because an old acquisition signal remains", () => {
    expect(boundary(clean({ signals: ["取得思慕"] }), clean({ signals: ["取得思慕"] }))).toBeUndefined();
  });
});

describe("aiplay fixed DOM observer (local jsdom only)", () => {
  // Keep this tools suite in Node: the repository's Windows Vite/jsdom test
  // runner cannot load a test outside web/ when its parent path contains spaces.
  const { JSDOM } = createRequire(new URL("../../../../web/package.json", import.meta.url))("jsdom");
  let fixture: { window: Window & { close(): void } } | undefined;
  afterEach(() => { vi.restoreAllMocks(); fixture?.window.close(); vi.unstubAllGlobals(); });
  function page(body: string): void {
    fixture?.window.close();
    fixture = new JSDOM("<!doctype html><html><body></body></html>");
    const win = fixture!.window as Window & typeof globalThis;
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", win.document);
    vi.stubGlobal("Element", win.Element);
    vi.stubGlobal("getComputedStyle", win.getComputedStyle.bind(win));
    vi.stubGlobal("innerWidth", 1024);
    vi.stubGlobal("innerHeight", 768);
    document.title = "GensoEra";
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    document.documentElement.style.opacity = "1";
    document.body.style.opacity = "1";
    document.body.innerHTML = `<style>*{opacity:1;visibility:visible}</style>${body}`;
    const rect = { x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 30, width: 100, height: 30, toJSON: () => ({}) };
    vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([rect] as unknown as DOMRectList);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(rect);
  }
  it("ignores normal authored narration and background L2 waiting but guards unknown dialogs", () => {
    page(`<div role="dialog" aria-label="动作交互">ordinary kojo</div><div data-testid="l2-pending" aria-busy="true">background</div>`);
    expect(inspectPlayerDom({})).toMatchObject({ dialogs: [], pending: [] });
    document.body.insertAdjacentHTML("beforeend", `<div role="dialog" aria-label="未知弹窗">unknown</div>`);
    expect((inspectPlayerDom({}) as Guard).dialogs).toEqual([":未知弹窗"]);
  });
  it("still guards authored choices and foreground AI waiting inside normal narration", () => {
    page(`<div data-testid="interaction-box" role="dialog" aria-label="动作交互"><button data-testid="interaction-choice-0">接受</button><p data-testid="interaction-ai-pending">waiting</p></div>`);
    expect(inspectPlayerDom({})).toMatchObject({ dialogs: [], choices: ["interaction-choice-0:接受:false"], pending: ["interaction-ai-pending"] });
  });
  it("does not classify night event choice wrapper as active background processing", () => {
    page(`<div data-testid="night-pending"><button data-testid="daily-event-yes">选择一</button></div>`);
    expect(inspectPlayerDom({})).toMatchObject({ choices: ["daily-event-yes:选择一:false"], pending: [] });
  });
  it("rejects ambiguous, disabled and obstructed targets; filters repeat map buttons by data", () => {
    page(`<button data-testid="room" data-room="A">A</button><button data-testid="room" data-room="B" disabled>B</button>`);
    expect(() => inspectPlayerDom({ target: { testId: "room" } })).toThrow("ambiguous-target");
    expect(() => inspectPlayerDom({ target: { testId: "room", data: { room: "B" } } })).toThrow("target-disabled");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => document.body });
    expect(() => inspectPlayerDom({ target: { testId: "room", data: { room: "A" } } })).toThrow("target-obscured");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => document.querySelector("button") });
    expect(inspectPlayerDom({ target: { testId: "room", data: { room: "A" } } })).toMatchObject({ testId: "room", label: "A" });
  });
  it("requires both exact document identity and the Tauri marker", () => {
    page("<button>test</button>");
    document.title = "another app";
    expect(() => inspectPlayerDom({})).toThrow("Expected GensoEra Tauri page");
    document.title = "GensoEra";
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
    expect(() => inspectPlayerDom({})).toThrow("Expected GensoEra Tauri page");
  });
  it("selects an exact save slot tooltip while preserving ambiguity and obstruction checks", () => {
    const selected = { testId: "save", title: "Save slot 3" };
    expect(validatePlan(plan([{ type: "click", target: selected }])).actions).toHaveLength(1);
    expect(() => validatePlan(plan([{ type: "click", target: { testId: "save", title: 3 } }]))).toThrow();
    page(`<button data-testid="save" title="Save slot 1">Save</button><button data-testid="save" title="Save slot 3">Save</button>`);
    const third = document.querySelectorAll("button")[1]!;
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => third });
    expect(() => inspectPlayerDom({ target: { testId: "save" } })).toThrow("ambiguous-target");
    expect(inspectPlayerDom({ target: selected })).toMatchObject({ label: "Save" });
    expect(() => inspectPlayerDom({ target: { testId: "save", title: "Save slot 2" } })).toThrow("target-hidden-or-missing");
    third.setAttribute("disabled", "");
    expect(() => inspectPlayerDom({ target: selected })).toThrow("target-disabled");
    third.removeAttribute("disabled");
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => document.body });
    expect(() => inspectPlayerDom({ target: selected })).toThrow("target-obscured");
  });
  it("resolves a form to its unique editable input; rejects ambiguity and secret inputs", () => {
    page(`<form data-testid="chat"><textarea></textarea></form>`);
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => document.querySelector("textarea") });
    expect(inspectPlayerDom({ target: { testId: "chat" }, editable: true })).toMatchObject({ tag: "TEXTAREA" });
    document.querySelector("form")!.insertAdjacentHTML("beforeend", "<input>");
    expect(() => inspectPlayerDom({ target: { testId: "chat" }, editable: true })).toThrow("ambiguous-editable-target");
    page(`<input data-testid="secret" type="password">`);
    expect(() => inspectPlayerDom({ target: { testId: "secret" }, editable: true })).toThrow("target-not-editable-text");
  });
  it("rejects hidden targets and targets outside the viewport", () => {
    page(`<button data-testid="hidden" style="display:none">hidden</button>`);
    expect(() => inspectPlayerDom({ target: { testId: "hidden" } })).toThrow("target-hidden-or-missing");
    page(`<button data-testid="below">below</button>`);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top: 10000, bottom: 10030, left: 0, right: 100 } as DOMRect);
    expect(() => inspectPlayerDom({ target: { testId: "below" } })).toThrow("target-outside-viewport-use-scroll");
  });
  it("can execute the serialized fixed browser program without its module closure", () => {
    page(`<div data-testid="game-client"></div>`);
    // Offline fixture only: verify the exact serialization strategy used by CDP.
    const isolated = new Function("document", "window", "getComputedStyle", "innerWidth", "innerHeight", `const __name = value => value; return (${inspectPlayerDom.toString()})({});`);
    expect(isolated(document, window, getComputedStyle, innerWidth, innerHeight)).toMatchObject({ screen: "game-client" });
  });
  it("extracts intention controls from visible UI, not internal game objects", () => {
    page(`<span data-testid="status-bar-loc">［博麗神社 · 本堂］</span>
      <button data-testid="scene-roster-name" data-chara="1" aria-pressed="true">灵梦</button>
      <div data-testid="excom-whereabouts-body"><button data-testid="whereabouts-track" data-chara="2"><span class="whereabouts__name">留琴</span>厨房</button></div>
      <div data-testid="prompt-menu"><button>确认</button></div><form data-testid="interaction-ai-chat-input"><textarea></textarea><button>[发送]</button></form>
      <div data-testid="interaction-stream"><p data-origin="ai" data-stream-state="complete">谢谢你</p><p data-origin="ai" data-stream-state="typing">不计完整</p></div>`);
    const s = inspectPlayerDom({ intent: true }) as any;
    expect(s.location).toBe("［博麗神社 · 本堂］");
    expect(s.controls.find((c: any) => c.testId === "scene-roster-name")).toMatchObject({ pressed: true, data: { chara: "1" } });
    expect(s.controls.find((c: any) => c.testId === "whereabouts-track")).toMatchObject({ characterName: "留琴" });
    expect(s.controls.find((c: any) => c.name === "确认")).toMatchObject({ promptOption: true });
    expect(s.aiReply).toBe("谢谢你");
    expect(s.controls.find((c: any) => c.testId === "interaction-ai-chat-input")).toMatchObject({ tag: "form" });
    // Intention metadata is not forged into target DOM data-* attributes.
    expect(s.controls.find((c: any) => c.testId === "whereabouts-track").data).toEqual({ chara: "2" });
    const isolated = new Function("document", "window", "getComputedStyle", "innerWidth", "innerHeight", `const __name = value => value; return (${inspectPlayerDom.toString()})({intent:true});`);
    expect(isolated(document, window, getComputedStyle, innerWidth, innerHeight).aiReply).toBe("谢谢你");
  });
  it("finds a checkbox by its real label and reports checked state without reading input values", () => {
    page(`<label><input type="checkbox" checked><span>夜间记忆、目标与日计划</span></label><input type="password" value="do-not-export">`);
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => document.querySelector("input") });
    expect(inspectPlayerDom({ target: { name: "夜间记忆、目标与日计划" } })).toMatchObject({ tag: "INPUT", label: "夜间记忆、目标与日计划" });
    const snapshot = inspectPlayerDom({ full: true }) as { controls: Record<string, unknown>[] };
    expect(snapshot.controls[0]).toMatchObject({ type: "checkbox", checked: true, name: "夜间记忆、目标与日计划" });
    expect(JSON.stringify(snapshot)).not.toContain("do-not-export");
  });
});
