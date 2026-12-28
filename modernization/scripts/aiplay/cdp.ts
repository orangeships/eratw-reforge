import { appendFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertLoopback, hashGuard, type Action, type Guard, type Port, type Target } from "./engine";
import type { IntentView } from "./intents";

interface DebugPage { id: string; type: string; title: string; webSocketDebuggerUrl?: string }
interface Reply { id?: number; result?: any; error?: { message: string }; method?: string; params?: any }
/** Deliberately private transport: callers cannot submit arbitrary Runtime.evaluate. */
class Cdp {
  private id = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  readonly errors: string[] = [];
  private constructor(private ws: WebSocket) {
    ws.addEventListener("message", event => {
      const message = JSON.parse(String(event.data)) as Reply;
      if (message.id !== undefined) {
        const call = this.pending.get(message.id);
        if (!call) return;
        clearTimeout(call.timer); this.pending.delete(message.id);
        if (message.error) call.reject(new Error(message.error.message)); else call.resolve(message.result);
      } else if (message.method === "Runtime.exceptionThrown") {
        this.errors.push(String(message.params?.exceptionDetails?.text ?? "Uncaught page exception").slice(0, 500));
      } else if (message.method === "Runtime.consoleAPICalled" && message.params?.type === "error") {
        // Do not persist arbitrary console arguments, which can include credentials.
        this.errors.push("console.error");
      }
    });
    ws.addEventListener("close", () => {
      for (const call of this.pending.values()) { clearTimeout(call.timer); call.reject(new Error("CDP disconnected")); }
      this.pending.clear();
    });
  }
  static async open(url: string): Promise<Cdp> {
    assertLoopback(url, true);
    const ws = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { ws.close(); reject(new Error("CDP websocket timeout")); }, 8000);
      ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("CDP websocket unavailable")); }, { once: true });
    });
    return new Cdp(ws);
  }
  async call(method: string, params: Record<string, unknown> = {}): Promise<any> {
    if (this.ws.readyState !== WebSocket.OPEN) throw new Error("CDP disconnected");
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 10000);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close(): void { this.ws.close(); }
}

/** Fixed, read-only DOM program. Input selects only predefined observations/targets. */
export function inspectPlayerDom(request: { full?: boolean; intent?: boolean; target?: Target; editable?: boolean; viewport?: boolean; scrollHint?: boolean }) {
  if (document.title !== "GensoEra" || !("__TAURI_INTERNALS__" in window)) throw new Error("Expected GensoEra Tauri page");
  if (request.viewport) return { x: innerWidth / 2, y: innerHeight / 2 };
  const visible = (e: Element): boolean => {
    if (!e.getClientRects().length) return false;
    for (let n: Element | null = e; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) === 0) return false;
    }
    return true;
  };
  const text = (e: Element): string => {
    const labelledBy = (e.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean).map(id => document.getElementById(id)?.textContent ?? "").join(" ");
    const labels = (e as HTMLInputElement).labels;
    const labelText = labels ? Array.from(labels).map(label => label.innerText || label.textContent || "").join(" ") : "";
    return (e.getAttribute("aria-label") || labelledBy || labelText || (e as HTMLElement).innerText || e.getAttribute("placeholder") || e.textContent || "").replace(/\s+/g, " ").trim();
  };
  const all = (selector: string): Element[] => Array.from(document.querySelectorAll(selector)).filter(visible);
  if (request.target) {
    const target = request.target;
    const candidates = target.testId ? all("[data-testid]").filter(e => e.getAttribute("data-testid") === target.testId) : all("button,input,textarea,select,[role='button'],[role='tab'],[role='option']");
    let matches = candidates.filter(e => (target.name === undefined || text(e) === target.name) && (target.title === undefined || e.getAttribute("title") === target.title) && Object.entries(target.data ?? {}).every(([k, v]) => e.getAttribute(`data-${k}`) === v));
    if (matches.length !== 1) throw new Error(matches.length ? "ambiguous-target" : "target-hidden-or-missing");
    let e = matches[0]!;
    if (request.editable && !e.matches("textarea,input")) {
      matches = Array.from(e.querySelectorAll("textarea,input")).filter(visible);
      if (matches.length !== 1) throw new Error("ambiguous-editable-target");
      e = matches[0]!;
    }
    if (e.matches(":disabled,[aria-disabled='true']") || e.closest("[inert],[aria-hidden='true']")) throw new Error("target-disabled");
    if (request.editable && (!e.matches("textarea,input[type='text'],input[type='number'],input:not([type])") || (e as HTMLInputElement).readOnly)) throw new Error("target-not-editable-text");
    const rect = e.getBoundingClientRect();
    if (request.scrollHint) {
      // Read geometry only. Actual scrolling is sent as a mouse wheel by CDP.
      let host = e.parentElement;
      while (host && !(host.scrollHeight > host.clientHeight && /auto|scroll/.test(getComputedStyle(host).overflowY))) host = host.parentElement;
      const box = host?.getBoundingClientRect();
      const top = Math.max(0, box?.top ?? 0), bottom = Math.min(innerHeight, box?.bottom ?? innerHeight);
      const left = Math.max(0, box?.left ?? 0), right = Math.min(innerWidth, box?.right ?? innerWidth);
      if (bottom <= top || right <= left) throw new Error("scroll-container-outside-viewport");
      return { x: (left + right) / 2, y: (top + bottom) / 2, deltaY: Math.max(-600, Math.min(600, (rect.top + rect.bottom - top - bottom) / 2)) };
    }
    const x = Math.max(0, rect.left) + (Math.min(innerWidth, rect.right) - Math.max(0, rect.left)) / 2;
    const y = Math.max(0, rect.top) + (Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top)) / 2;
    if (rect.bottom <= 0 || rect.top >= innerHeight || rect.right <= 0 || rect.left >= innerWidth) throw new Error("target-outside-viewport-use-scroll");
    const hit = document.elementFromPoint(x, y);
    if (!hit || !(e === hit || e.contains(hit))) throw new Error("target-obscured");
    return { x, y, tag: e.tagName, label: text(e), testId: e.getAttribute("data-testid") };
  }
  const screen = all("[data-testid^='screen-'],[data-testid$='-screen'],[data-testid='game-client'],[data-testid='world-map'],[data-testid='colored-map']").map(e => e.getAttribute("data-testid")).sort().join("|");
  const scene = all("[data-scene-id],[data-testid='status-bar-loc']").map(e => e.getAttribute("data-scene-id") ?? text(e)).join("|");
  const night = all("[data-testid='screen-night-settlement']").map(e => e.getAttribute("data-stage") || "night").join("|");
  const dialogs = all("[role='dialog'],[data-testid='prompt-menu'],[data-testid='outing-event-result'],[data-testid='walk-encounter'],[data-testid='locked-door-layer']")
    // Ordinary authored narration is expected after commands. Choices and
    // foreground waiting are guarded separately; this known surface is not a
    // reason to turn every ordinary command into a full screenshot checkpoint.
    .filter(e => !(e.getAttribute("role") === "dialog" && e.getAttribute("aria-label") === "动作交互"))
    .map(e => [e.getAttribute("data-testid"), e.getAttribute("aria-label")].join(":" )).sort();
  const choices = all("[data-testid^='interaction-choice-'],[data-testid^='interaction-ai-choice-'],[data-testid^='outing-event-option-'],[data-testid^='daily-event-'],[data-testid='prompt-menu'] button").filter(e => e.matches("button,input")).map(e => `${e.getAttribute("data-testid") ?? "prompt-option"}:${text(e)}:${e.matches(":disabled")}`).sort();
  // Background L2 work does not block player input. Only foreground surfaces do.
  const pending = all("[data-testid='interaction-ai-pending'],[data-testid='night-settling-hint'],[data-testid='interaction-box'] [aria-busy='true'],[data-testid='screen-night-settlement'] [aria-busy='true']").map(e => e.getAttribute("data-testid") || "aria-busy").sort();
  const errors = all("[role='alert']").map(e => text(e).slice(0, 500));
  // A visible acquisition line requests review; it never certifies a talent/state change.
  const signals = [...new Set(all("p,[data-event-kind],[data-testid='interaction-stream'],[data-testid='text-game-stream']").flatMap(e => ((e as HTMLElement).innerText || "").split("\n")).map(t => t.trim()).filter(t => t.length < 500 && /(?:取得|获得|獲得|获取).{0,12}思慕|思慕.{0,12}(?:取得|获得|獲得|获取)/u.test(t)))];
  const guard = { screen, scene, night, dialogs, choices, pending, errors, signals };
  if (!request.full && !request.intent) return guard;
  const controls = all("button,input,textarea,select,[role='button'],[role='tab'],[role='option']" + (request.intent ? ",[data-testid='colored-map'],[data-testid='excom-whereabouts-body'],[data-testid='prompt-menu'],[data-testid='interaction-stream'],[data-testid='interaction-ai-chat-input']" : "")).map(e => ({
    tag: e.tagName.toLowerCase(), testId: e.getAttribute("data-testid"), name: text(e).slice(0, 300),
    type: e.getAttribute("type"), title: e.getAttribute("title")?.slice(0, 300) ?? null,
    ...(e.matches("input[type='checkbox'],input[type='radio']") ? { checked: (e as HTMLInputElement).checked } : {}),
    disabled: e.matches(":disabled,[aria-disabled='true']"),
    ...(request.intent ? { pressed: e.getAttribute("aria-pressed") === "true", promptOption: !!e.closest("[data-testid='prompt-menu']"),
      characterName: e.getAttribute("data-testid") === "whereabouts-track" ? e.querySelector(".whereabouts__name")?.textContent?.trim() ?? "" : undefined } : {}),
    data: Object.fromEntries(e.getAttributeNames().filter(k => k.startsWith("data-") && k !== "data-testid").map(k => [k.slice(5), e.getAttribute(k)])),
  }));
  if (request.intent) return { guard, controls,
    location: all("[data-testid='status-bar-loc']").map(text).join("|"),
    clock: all("[data-testid='status-bar']").map(text).join(" ").slice(0, 100) || (document.body.innerText ?? document.body.textContent ?? "").slice(0, 100),
    dialogue: all("[data-testid='interaction-stream'],[data-testid='screen-night-settlement']").map(e => (e as HTMLElement).innerText || e.textContent || "").join("\n").slice(-8000),
    aiReply: all("[data-testid='interaction-stream'] [data-origin='ai'][data-stream-state='complete']").map(text).join("\n").slice(-8000),
    encounterName: all("[data-testid='walk-encounter'] .walk-encounter__name").map(text).join(""),
    encounterResult: all("[data-testid='walk-encounter'].walk-encounter--advance").length > 0,
  };
  return { guard, title: document.title, viewport: { width: innerWidth, height: innerHeight }, controls,
    text: (document.body.innerText ?? document.body.textContent ?? "").slice(-60000) };
}

export class PlayerPort implements Port {
  private checkpointId = 0;
  private latestSnapshot: any;
  private constructor(private cdp: Cdp, readonly runDir: string) {}
  static async connect(endpoint: string, runDir: string): Promise<PlayerPort> {
    const base = assertLoopback(endpoint);
    const response = await fetch(new URL("json/list", base), { redirect: "error", signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`CDP discovery HTTP ${response.status}`);
    const pages = await response.json() as DebugPage[];
    const matches = pages.filter(p => p.type === "page" && p.title === "GensoEra");
    if (matches.length !== 1 || !matches[0]?.webSocketDebuggerUrl) throw new Error("Expected exactly one page titled GensoEra");
    const cdp = await Cdp.open(matches[0].webSocketDebuggerUrl);
    const port = new PlayerPort(cdp, runDir);
    try {
      await port.read({});
      await cdp.call("Runtime.enable");
      await cdp.call("Page.enable");
      return port;
    } catch (error) { cdp.close(); throw error; }
  }
  private async read(request: { full?: boolean; intent?: boolean; target?: Target; editable?: boolean; viewport?: boolean; scrollHint?: boolean }): Promise<any> {
    const reply = await this.cdp.call("Runtime.evaluate", {
      // tsx may preserve function names with its local __name helper. Supply the
      // harmless identity helper here so this fixed DOM program stays standalone.
      expression: `(() => { const __name = (value) => value; return (${inspectPlayerDom.toString()})(${JSON.stringify(request)}); })()`, returnByValue: true,
    });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text ?? "DOM inspection failed");
    return reply.result.value;
  }
  async guard(): Promise<Guard> {
    const guard = await this.read({}) as Guard;
    guard.errors.push(...this.cdp.errors);
    return guard;
  }
  async inspect(): Promise<IntentView> {
    const view = await this.read({ intent: true }) as IntentView;
    view.guard.errors.push(...this.cdp.errors);
    return view;
  }
  /** Intent-only adapter: scroll known controls into view using ordinary wheel input. */
  async performIntentAction(action: Action): Promise<void> {
    const target = action.type === "command" ? { testId: "action-button", data: { "command-no": String(action.commandNo) } }
      : "target" in action ? action.target : undefined;
    if (target) {
      for (let attempt = 0; attempt < 8; attempt++) {
        try { await this.read({ target }); break; }
        catch (error) {
          const message = error instanceof Error ? error.message : "";
          if (!message.includes("target-outside-viewport-use-scroll")) throw error;
          const hint = await this.read({ target, scrollHint: true });
          await this.cdp.call("Input.dispatchMouseEvent", { type: "mouseWheel", ...hint, deltaX: 0 });
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      }
    }
    await this.perform(action);
  }
  async checkpoint(index: number, reason: string): Promise<string[]> {
    await mkdir(this.runDir, { recursive: true });
    const base = path.join(this.runDir, `${String(++this.checkpointId).padStart(3, "0")}-step-${String(index).padStart(3, "0")}`);
    const snapshot = await this.read({ full: true });
    snapshot.guard.errors.push(...this.cdp.errors);
    snapshot.guardToken = hashGuard(snapshot.guard);
    this.latestSnapshot = snapshot;
    const shot = await this.cdp.call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await writeFile(`${base}.json`, JSON.stringify({ capturedAt: new Date().toISOString(), index, reason, ...snapshot, pageErrors: this.cdp.errors }, null, 2), "utf8");
    await writeFile(`${base}.png`, Buffer.from(shot.data, "base64"));
    return [`${base}.json`, `${base}.png`];
  }
  summary(): Record<string, unknown> | undefined {
    const s = this.latestSnapshot;
    return s ? { guardToken: s.guardToken, guard: s.guard, controls: s.controls.slice(0, 80), textTail: s.text.slice(-4000) } : undefined;
  }
  async log(record: Record<string, unknown>): Promise<void> {
    await mkdir(this.runDir, { recursive: true });
    await appendFile(path.join(this.runDir, "actions.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...record }) + "\n", "utf8");
  }
  private async click(target: Target, editable = false): Promise<void> {
    const point = await this.read({ target, editable });
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
      await this.cdp.call("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, ...(type === "mouseMoved" ? {} : { button: "left", clickCount: 1 }) });
    }
  }
  async perform(action: Action): Promise<void> {
    await this.read({}); // Fail closed after navigation away from the approved page.
    switch (action.type) {
      case "command": await this.click({ testId: "action-button", data: { "command-no": String(action.commandNo) } }); break;
      case "click": await this.click(action.target); break;
      case "fill":
        await this.click(action.target, true);
        await this.cdp.call("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: process.platform === "darwin" ? 4 : 2 });
        await this.cdp.call("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: process.platform === "darwin" ? 4 : 2 });
        await this.cdp.call("Input.insertText", { text: action.value });
        break;
      case "key": {
        if (action.target) await this.click(action.target, true);
        const codes = { Enter: 13, Escape: 27, Tab: 9, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Space: 32 };
        const key = action.key === "Space" ? " " : action.key;
        await this.cdp.call("Input.dispatchKeyEvent", { type: "keyDown", key, code: action.key, windowsVirtualKeyCode: codes[action.key] });
        await this.cdp.call("Input.dispatchKeyEvent", { type: "keyUp", key, code: action.key, windowsVirtualKeyCode: codes[action.key] });
        break;
      }
      case "wait": await new Promise(resolve => setTimeout(resolve, action.ms)); break;
      case "scroll": {
        const point = await this.read(action.target ? { target: action.target } : { viewport: true });
        await this.cdp.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: point.x, y: point.y, deltaX: 0, deltaY: action.deltaY });
        break;
      }
    }
    // Allow React and browser paint to process real device input before the guard.
    if (action.type !== "wait") await new Promise(resolve => setTimeout(resolve, 150));
  }
  close(): void { this.cdp.close(); }
}
