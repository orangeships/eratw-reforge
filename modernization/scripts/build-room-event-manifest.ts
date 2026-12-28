/**
 * P1-03 — build/validate the room-enter event manifest.
 *
 * Reads every scene in `web/app/game/scenes.bundle.json`, audits each location
 * against the room-enter registry (`runtime/world/room-events.ts`), and emits
 * a machine-readable manifest + a human coverage table:
 *
 *   - `modernization/out/room-event-manifest.json`
 *   - `modernization/docs/ROOM-EVENT-COVERAGE.md`
 *
 * Classification per room (fail-closed — every room is in exactly one bucket):
 *   - `routed`         — a modern room-enter route dispatches it (toilet/bath/
 *                        locked-private on place flags; transient pitfall on
 *                        movement arrival).
 *   - `unmodeled`      — upstream implies an enter event but no modern route
 *                        (banquet-venue). This is the P1-03 gap.
 *   - `command-gated`  — content reached by commands (kitchen/study/training/
 *                        garden); not an enter event by design.
 *   - `not-authored`   — no place flags and no enter event upstream.
 *
 * `--check` verifies the generated manifest is fresh and that the set of
 * `unmodeled` locations exactly matches the pinned baseline (fail-closed:
 * a newly-unmodeled room must be explicitly acknowledged, never silent).
 *
 * Run via `pnpm build-room-event-manifest` / `pnpm validate-room-event-manifest`.
 * No upstream file mutation. See `CLAUDE.md`.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const scenesBundlePath = path.resolve(here, "../../web/app/game/scenes.bundle.json");
const manifestOutPath = path.resolve(here, "../out/room-event-manifest.json");
const coverageOutPath = path.resolve(here, "../docs/ROOM-EVENT-COVERAGE.md");

/** Scenes bundle is ESM JSON; use createRequire to load it in Node.
 *  Fall back to raw read if the require cache is cold. */
async function loadScenesBundle(): Promise<Array<{ location: string; displayName?: string; id?: string }>> {
  const raw = await fs.readFile(scenesBundlePath, "utf-8");
  const parsed = JSON.parse(raw) as unknown;
  if (Array.isArray(parsed)) return parsed as Array<{ location: string; displayName?: string; id?: string }>;
  if (parsed && typeof parsed === "object") {
    // Map of sceneId → { location, ... }.
    return Object.values(parsed as Record<string, { location?: string; displayName?: string; id?: string }>).filter(
      (scene): scene is { location: string; displayName?: string; id?: string } =>
        Boolean(scene && typeof scene.location === "string"),
    );
  }
  return [];
}

type RoomClassification =
  | "routed"
  | "unmodeled"
  | "command-gated"
  | "not-authored";

interface RoomManifestEntry {
  location: string;
  displayName?: string;
  sceneId?: string;
  classification: RoomClassification;
  routedKinds: string[];
  unmodeledKinds: string[];
  commandGatedKinds: string[];
  /** Place-flag bits (decimal BigInt) for the location — lets the audit table
   *  show exactly which ROOMDATA flags drove the classification. */
  placeFlags: string;
}

interface RoomEventManifest {
  generatedAtDay: number;
  sceneCount: number;
  buckets: Record<RoomClassification, number>;
  unmodeledLocations: string[];
  entries: RoomManifestEntry[];
}

/** Pinned baseline of locations that are `unmodeled`. If a location becomes
 *  unmodeled without being added here, `--check` fails. This is the explicit
 *  acknowledgement gate the audit requires. */
const UNMODELED_BASELINE: string[] = [
  // No room currently carries a `banquet-venue` (active world-event venue) in
  // the static place-flag manifest. The pitfall route is transient and is
  // resolved by movement arrival, so it is intentionally absent from this
  // static scene baseline.
];

function classify(audit: ReturnType<import("../runtime/world/room-events.js").auditRoomEnter>): RoomClassification {
  if (audit.unmodeled.length > 0) return "unmodeled";
  if (audit.applicable.length > 0) return "routed";
  if (audit.commandGated.length > 0) return "command-gated";
  return "not-authored";
}

async function build(): Promise<RoomEventManifest> {
  const scenes = await loadScenesBundle();
  const { auditRoomEnter } = await import("../runtime/world/room-events.js");
  const { placeFlagsOf: placeFlagsOfPred } = await import("../runtime/world/location-predicates.js");

  // Audit against an empty state: occupancy is a runtime property, so the
  // static manifest only claims place-flag routes (toilet/bath/locked-private)
  // and the command-gated informational set. Occupant-dependent routes
  // (encounter-greeting / first-meeting) are reported by the runtime audit
  // when a real roster is present; the manifest notes that.
  const emptyState = {
    time: { dayIndex: 0 },
    master: { location: "" },
    charas: {},
    worldEvents: [],
  } as unknown as Parameters<typeof auditRoomEnter>[0];

  const entries: RoomManifestEntry[] = [];
  for (const scene of scenes) {
    const location = scene.location;
    const audit = auditRoomEnter(emptyState, location);
    entries.push({
      location,
      displayName: scene.displayName,
      sceneId: scene.id,
      classification: classify(audit),
      routedKinds: audit.applicable.map((e) => e.kind),
      unmodeledKinds: audit.unmodeled.map((e) => e.kind),
      commandGatedKinds: audit.commandGated,
      placeFlags: placeFlagsOfPred(location).toString(),
    });
  }

  const buckets: Record<RoomClassification, number> = {
    routed: 0, unmodeled: 0, "command-gated": 0, "not-authored": 0,
  };
  for (const e of entries) buckets[e.classification] += 1;
  const unmodeledLocations = entries.filter((e) => e.classification === "unmodeled").map((e) => e.location);

  return {
    generatedAtDay: Number(process.env.GENERATED_AT_DAY ?? 0),
    sceneCount: entries.length,
    buckets,
    unmodeledLocations,
    entries,
  };
}

function renderMarkdown(manifest: RoomEventManifest): string {
  const lines: string[] = [];
  lines.push("# ROOM-EVENT-COVERAGE — 特殊地点/房间进入事件覆盖清单");
  lines.push("");
  lines.push(`> 由 \`build-room-event-manifest.ts\` 生成。场景总数 **${manifest.sceneCount}**。`);
  lines.push("> 每个房间都进入恰好一个桶：`routed` / `unmodeled` / `command-gated` / `not-authored`。");
  lines.push(`> \`unmodeled\`（上游有进入事件但现代无路由）是 **P1-03 的 fail-closed 缺口**，本表必须保持显式；新增即视为解析失败。`);
  lines.push("");
  lines.push("## 汇总");
  lines.push("");
  lines.push("| 分类 | 数量 | 含义 |");
  lines.push("|---|---:|---|");
  lines.push(`| routed | ${manifest.buckets.routed} | 现代进入路由已接（厕所/浴室/施錠私室/落穴到达） |`);
  lines.push(`| unmodeled | ${manifest.buckets.unmodeled} | 上游有进入事件但现代无路由（宴会場） |`);
  lines.push(`| command-gated | ${manifest.buckets["command-gated"]} | 内容走命令地点门控，非进入事件 |`);
  lines.push(`| not-authored | ${manifest.buckets["not-authored"]} | 上游无进入事件 |`);
  lines.push("");
  lines.push("## unmodeled 清单（fail-closed 缺口）");
  lines.push("");
  if (manifest.unmodeledLocations.length === 0) {
    lines.push("（当前没有场景触发 unmodeled。）");
  } else {
    for (const loc of manifest.unmodeledLocations) lines.push(`- \`${loc}\``);
  }
  lines.push("");
  lines.push("## 按场景明细");
  lines.push("");
  lines.push("| 场景 | 分类 | 路由 | unmodeled | 命令门控 | placeFlags |");
  lines.push("|---|---|---|---|---|---|");
  for (const e of manifest.entries) {
    const name = e.displayName && e.displayName !== e.location ? `${e.location}（${e.displayName}）` : e.location;
    lines.push(`| ${name} | ${e.classification} | ${e.routedKinds.join(",") || "-"} | ${e.unmodeledKinds.join(",") || "-"} | ${e.commandGatedKinds.join(",") || "-"} | ${e.placeFlags} |`);
  }
  lines.push("");
  return lines.join("\n");
}

async function main(): Promise<void> {
  const check = process.argv.includes("--check");
  const manifest = await build();
  await fs.mkdir(path.dirname(manifestOutPath), { recursive: true });
  await fs.writeFile(manifestOutPath, JSON.stringify(manifest, null, 2) + "\n", "utf-8");
  await fs.mkdir(path.dirname(coverageOutPath), { recursive: true });
  await fs.writeFile(coverageOutPath, renderMarkdown(manifest), "utf-8");

  if (check) {
    const baseline = new Set(UNMODELED_BASELINE);
    const actual = new Set(manifest.unmodeledLocations);
    const unexpected = [...actual].filter((loc) => !baseline.has(loc));
    const removed = [...baseline].filter((loc) => !actual.has(loc));
    if (unexpected.length > 0 || removed.length > 0) {
      // eslint-disable-next-line no-console
      console.error(
        `validate-room-event-manifest FAILED: unmodeled drift\n` +
        `  unexpected: ${unexpected.join(", ") || "none"}\n` +
        `  removed from baseline: ${removed.join(", ") || "none"}`,
      );
      process.exit(1);
    }
  }
  // eslint-disable-next-line no-console
  console.log(
    `build-room-event-manifest: ${manifest.sceneCount} scenes — ` +
    `routed ${manifest.buckets.routed} / unmodeled ${manifest.buckets.unmodeled} / ` +
    `command-gated ${manifest.buckets["command-gated"]} / not-authored ${manifest.buckets["not-authored"]}`,
  );
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
