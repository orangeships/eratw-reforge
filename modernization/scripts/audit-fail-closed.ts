/**
 * fail-closed 覆盖面巡检:对 kojo.bundle.json 全角色全通道逐路由求值,
 * 统计 status 分布与 unsupported 原因聚合,回答「fail-closed 影响了多少环节」。
 * 用法: cd web && NODE_OPTIONS=--max-old-space-size=10240 pnpm exec tsx ../modernization/scripts/audit-fail-closed.ts
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { resolveKojoNodeDetailed } from "../runtime/kojo/static-router.js";
import { emptyCharaSlotState } from "../runtime/state/index.js";
import type { Rng } from "../runtime/command/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const bundle = JSON.parse(readFileSync(path.join(root, "web/app/game/kojo.bundle.json"), "utf8"));

const rng: Rng = { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! };
// Probe under a "everyone recruited" roster: routes reference the route owner
// (scope TARGET) and cross-reference other charas by number (FIRSTTIME(...,,N),
// SHIRAHU(N), K2/K17/K30 helpers). All of those are present in-game once the
// referenced chara is recruited, so an empty/partial roster here produces
// false fail-closed positives that hide the *structural* gaps this audit
// exists to measure.
const ROSTER_SIZE = Number(process.env.AUDIT_ROSTER ?? 160);
const roster: Record<number, unknown> = {};
for (let n = 1; n <= ROSTER_SIZE; n++) {
  roster[n] = { charaNum: n, callName: `角色${n}`, location: "神社", state: emptyCharaSlotState() };
}
const state = {
  time: { tickValue: 0, dayIndex: 0, hourOfDay: 12 },
  master: { charaNum: 0, callName: "主人公", location: "神社:居間", state: emptyCharaSlotState() },
  charas: roster,
  flagStore: {},
  money: 0,
  eventLog: [],
  readOnlyMetadata: {},
  // resolveCommand sets turnContext per command; SELECTCOM-backed predicates
  // (FIRSTTIME(SELECTCOM) etc.) read it — mirror that here per route.
  turnContext: { tflags: {}, result: [], locals: [], selectCom: 0 },
} as never;

const CHANNELS = ["byCommand", "byScom", "byCounter", "byMark", "byPalam", "byEventArm", "bySpEvent", "byEncounter"] as const;

const statusCount: Record<string, number> = {};
const channelStatus: Record<string, Record<string, number>> = {};
const reasonCount = new Map<string, number>();
const reasonCommands = new Map<string, Set<string>>();
const affectedCharas = new Set<string>();
let totalRoutes = 0;
let unsupportedRoutes = 0;

function normalize(reason: string): string {
  return reason
    .replace(/LOCAL:\d+/g, "LOCAL:N")
    .replace(/ARG:\d+/g, "ARG:N")
    .replace(/CCOM:\d+/g, "CCOM:N")
    .replace(/CFLAG:\d+/g, "CFLAG:N")
    .replace(/TCVAR:\d+/g, "TCVAR:N")
    .replace(/:\d+$/, ":N");
}

const perCharaLimit = process.env.AUDIT_CHARAS ? Number(process.env.AUDIT_CHARAS) : Infinity;
let charaDone = 0;

for (const [charaKey, chara] of Object.entries(bundle.byChara) as Array<[string, Record<string, unknown>]>) {
  if (charaDone >= perCharaLimit) break;
  charaDone++;
  const charaNum = Number(charaKey);
  let charaUnsupported = false;
  for (const channel of CHANNELS) {
    const table = chara[channel] as Record<string, unknown> | undefined;
    if (!table) continue;
    for (const [key, node] of Object.entries(table)) {
      if (!node || typeof node !== "object") continue;
      totalRoutes++;
      let status = "unknown";
      let reasons: string[] = [];
      try {
        const commandNo = /^\d+$/.test(key) ? Number(key) : undefined;
        (state as { turnContext: { selectCom: number } }).turnContext.selectCom = commandNo ?? 0;
        const resolved = resolveKojoNodeDetailed(node as never, charaNum, state, rng, [], {
          commandNo,
          targetName: (chara as { callName?: string }).callName,
          masterName: "主人公",
        });
        status = resolved.status;
        reasons = [...(resolved.unsupportedPredicates ?? []), ...(resolved.unsupportedEffects ?? [])];
      } catch {
        status = "crash";
        reasons = ["<crash>"];
      }
      statusCount[status] = (statusCount[status] ?? 0) + 1;
      channelStatus[channel] ??= {};
      channelStatus[channel][status] = (channelStatus[channel][status] ?? 0) + 1;
      if (status === "unsupported" || status === "crash") {
        unsupportedRoutes++;
        charaUnsupported = true;
        for (const raw of reasons.length ? reasons : ["<no-reason>"]) {
          const reason = normalize(String(raw));
          reasonCount.set(reason, (reasonCount.get(reason) ?? 0) + 1);
          const cmdTag = channel === "byCommand" || channel === "byScom" ? `${channel}:${key}` : channel;
          reasonCommands.set(reason, (reasonCommands.get(reason) ?? new Set()).add(cmdTag));
        }
      }
    }
  }
  if (charaUnsupported) affectedCharas.add(charaKey);
}

console.log(`角色数: ${charaDone}  路由总数: ${totalRoutes}`);
console.log("\n== status 分布 ==");
for (const [status, n] of Object.entries(statusCount).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${status}: ${n} (${((n / totalRoutes) * 100).toFixed(1)}%)`);
}
console.log("\n== 各通道 status ==");
for (const [channel, counts] of Object.entries(channelStatus)) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const bad = (counts.unsupported ?? 0) + (counts.crash ?? 0);
  console.log(`  ${channel}: total=${total} unsupported/crash=${bad}`);
}
console.log(`\n受影响角色数(至少一条 unsupported): ${affectedCharas.size}`);
console.log("\n== unsupported 原因 top 15 ==");
for (const [reason, n] of [...reasonCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
  const cmds = reasonCommands.get(reason)!;
  const sample = [...cmds].slice(0, 5).join(",");
  console.log(`  ${n}× ${reason}   [${cmds.size} 通道键; 如 ${sample}]`);
}
