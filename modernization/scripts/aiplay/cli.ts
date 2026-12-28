import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertLoopback, runBatch, validatePlan } from "./engine";
import { PlayerPort } from "./cdp";
import { commandCatalog, hashIntentView, runIntent, validateIntent } from "./intents";

const HELP = `GensoEra player-side CDP tool (Node 22+, no extra dependencies)
Run from web/: pnpm.cmd exec tsx ../modernization/scripts/aiplay/cli.ts <command>

Commands:
  help                              Show help; no network or game access
  doctor [--cdp URL]                 Verify one GensoEra Tauri page; no actions
  observe [--cdp URL] [--run-dir DIR] Save visible DOM snapshot and viewport PNG
  batch --plan FILE [options]        Execute visible UI input with boundary guards
  intent --plan FILE [options]       One intention; local find/move/select/execute/wait
  validate-intent --plan FILE        Validate intention JSON offline; no game access

Options:
  --cdp URL      Default http://127.0.0.1:9223 (loopback only)
  --run-dir DIR  Artifact parent; default <repo>/.tmp-tools/aiplay

Plan JSON: {"observedGuard":"<latest summary.guardToken>","checkpointEvery":5,"actions":[...]}
  {"type":"command","commandNo":300} (command grid only; exit/map use click)
  {"type":"click","target":{"testId":"colored-map-roomlabel","data":{"room":"..."}}}
  {"type":"click","target":{"name":"EXACT button text"}}
  {"type":"fill","target":{"testId":"interaction-ai-chat-input"},"value":"..."}
  {"type":"key","key":"Enter"} (optional editable target)
  {"type":"wait","ms":500} (0..10000)
  {"type":"scroll","deltaY":600} (+/-2000; optional target, otherwise viewport center)
Keys: Enter Escape Tab ArrowUp ArrowDown ArrowLeft ArrowRight Space
Targets: testId and/or exact name; optional data-* suffix/value filters.
Optional action.expectAfter: {"screen":"exact guard.screen","scene":"exact guard.scene"}
allows only the named expected transition; other boundaries still stop the plan.
Only visible, enabled, unambiguous, unobscured targets inside viewport are used.
Scroll first for controls below the viewport. No arbitrary selector/eval command.
New choice/dialog/night stage/scene/screen/pending/error/acquisition signal stops
the remaining plan. Guarded starts require a single explicit step; AI pending
allows only one wait. Checkpoints every 1..5 steps and on stop; no duplicate final
checkpoint. Use observe separately when an initial full snapshot is needed.
No startup, save access, backup, state mutation, automatic skip or provider setup.

Intention JSON: {"observedGuard":"<latest intentGuardToken>","intent":{...}}
  {"kind":"report-commission","characterId":1}
  {"kind":"visit","characterId":1}
  {"kind":"move","location":"<exact data-room from observed map>"}
  {"kind":"command","characterId":1,"commandNo":301}
  {"kind":"command","commandNo":400,"answers":["<exact known menu label>"]}
  {"kind":"ai-chat","characterId":1,"message":"<one natural player message>"}
  {"kind":"read-night-report"} (known report pages only; never enters morning)
Optional timeoutMs 1000..180000 (default120000), maxInputs 1..200 (default80).
No automatic unknown choices, overnight, cross-region travel, rest loops or retries.
Known route encounters greet others and stop at the requested person. Known narration
is revealed normally; foreground AI is waited for locally, never skipped or re-sent.
Returns compact results per intention; full review every 5 completed intentions or
immediately on failure/event. Session cadence lives under --run-dir, not game saves.
`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const command = args.shift() ?? "help";
  if (["help", "--help", "-h"].includes(command)) { process.stdout.write(HELP); return; }
  if (!["doctor", "observe", "batch", "intent", "validate-intent"].includes(command)) throw new Error("Unknown command; use help");
  const options = new Map<string, string>();
  while (args.length) {
    const key = args.shift()!;
    if (!["--cdp", "--run-dir", "--plan"].includes(key) || options.has(key)) throw new Error("Unknown or repeated option");
    const value = args.shift();
    if (!value || value.startsWith("--")) throw new Error(`Missing value for ${key}`);
    options.set(key, value);
  }
  const endpoint = options.get("--cdp") ?? "http://127.0.0.1:9223";
  assertLoopback(endpoint);
  const needsPlan = ["batch", "intent", "validate-intent"].includes(command);
  if (needsPlan && !options.has("--plan")) throw new Error(`${command} requires --plan FILE`);
  if (!needsPlan && options.has("--plan")) throw new Error("--plan is only valid for batch/intent/validate-intent");
  // Validate before contacting any WebView. A malformed plan never causes input.
  const document = needsPlan ? JSON.parse((await readFile(path.resolve(options.get("--plan")!), "utf8")).replace(/^\uFEFF/, "")) : undefined;
  const plan = command === "batch" ? validatePlan(document) : undefined;
  const intent = ["intent", "validate-intent"].includes(command) ? validateIntent(document) : undefined;
  if (command === "validate-intent") { process.stdout.write(JSON.stringify({ status: "valid", intent }) + "\n"); return; }
  const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const parent = path.resolve(options.get("--run-dir") ?? path.join(repoRoot, ".tmp-tools", "aiplay"));
  const runDir = path.join(parent, `${new Date().toISOString().replace(/[:.]/g, "-")}-${process.pid}`);
  const port = await PlayerPort.connect(endpoint, runDir);
  try {
    if (command === "doctor") {
      await port.guard();
      process.stdout.write(JSON.stringify({ status: "ready", title: "GensoEra", tauri: true, cdp: endpoint }) + "\n");
    } else if (command === "observe") {
      const paths = await port.checkpoint(0, "observe");
      const intentView = await port.inspect();
      process.stdout.write(JSON.stringify({ status: "observed", completed: 0, remaining: 0, paths, summary: port.summary(), intentGuardToken: hashIntentView(intentView) }) + "\n");
    } else if (command === "intent") {
      const sessionFile = path.join(parent, "intent-session.json");
      let completed = 0;
      try {
        const session = JSON.parse(await readFile(sessionFile, "utf8"));
        if (session.version !== 1 || !Number.isSafeInteger(session.completed) || session.completed < 0) throw new Error("Invalid intent-session.json");
        completed = session.completed;
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      const before = commandCatalog(await port.inspect());
      const result = await runIntent(intent, {
        inspect: () => port.inspect(), perform: action => port.performIntentAction(action),
        checkpoint: (index, reason) => port.checkpoint(index, reason), log: record => port.log(record),
      });
      if (result.status === "executed") completed++;
      const reviewDue = result.status === "review" || completed % 5 === 0;
      if (reviewDue && !result.paths.length) result.paths.push(...await port.checkpoint(result.inputs, "intention-interval"));
      await port.log({ result });
      await mkdir(parent, { recursive: true });
      const temp = `${sessionFile}.${process.pid}.tmp`;
      await writeFile(temp, JSON.stringify({ version: 1, completed }), "utf8");
      await rename(temp, sessionFile);
      const after = commandCatalog(result.view);
      process.stdout.write(JSON.stringify({ status: result.status, reason: result.reason, inputs: result.inputs,
        commandIssued: result.commandIssued, completedIntentions: completed, reviewDue,
        intentGuardToken: hashIntentView(result.view), location: result.view.location, clock: result.view.clock,
        newCommands: after.filter(c => !before.includes(c)), unavailableCommands: before.filter(c => !after.includes(c)),
        resultText: result.transcript.at(-1)?.slice(-2000) ?? "", paths: [...result.paths, path.join(runDir, "actions.jsonl")],
        ...(reviewDue ? { summary: port.summary(), availableCommands: after } : {}),
      }) + "\n");
      if (result.status === "review") process.exitCode = 2;
    } else {
      const result = await runBatch(plan, port);
      await port.log({ result });
      process.stdout.write(JSON.stringify({ ...result, paths: [...result.paths, path.join(runDir, "actions.jsonl")], summary: port.summary() }) + "\n");
      if (result.status === "stopped") process.exitCode = 2;
    }
  } finally { port.close(); }
}
main().catch(error => {
  process.stderr.write(JSON.stringify({ status: "error", reason: error instanceof Error ? error.message : "unknown-error" }) + "\n");
  process.exitCode = 1;
});
