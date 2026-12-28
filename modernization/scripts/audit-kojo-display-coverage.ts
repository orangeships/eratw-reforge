import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createBrowserKojoRouter,
  type BrowserKojoBundle,
} from "../../web/app/game/kojo-router.js";
import type {
  KojoResolution,
  KojoResolutionStatus,
} from "../runtime/kojo/types.js";
import {
  emptyCharaSlotState,
  type CharaSlotState,
  type GameState,
} from "../runtime/state/game-state.js";
import type { Rng } from "../runtime/command/types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const webGameDir = path.join(repoRoot, "web/app/game");
const jsonOutput = path.join(
  repoRoot,
  "modernization/docs/KOJO-DISPLAY-COVERAGE.json",
);
const markdownOutput = path.join(
  repoRoot,
  "modernization/docs/KOJO-DISPLAY-COVERAGE.md",
);

const COMMANDS = [300, 301, 302, 305, 309, 310, 311, 312] as const;
const TFLAG_193_VALUES = [0, -1, 1, 2, 3, 4] as const;
const RNG_SEEDS = [0, 1, 2, 3] as const;

interface CharaData {
  id: number;
  name?: string;
  callName?: string;
  BASE?: Record<string, number>;
  ABL?: Record<string, number>;
  TALENT?: Record<string, number>;
  CFLAG?: Record<string, number>;
  EXP?: Record<string, number>;
}

interface RouteSpec {
  key: string;
  label: string;
  commandNo?: number;
}

interface AuditEntry {
  charaNum: number;
  name: string;
  route: string;
  status: KojoResolutionStatus;
  lineCount: number;
  unsupportedPredicates: string[];
  unsupportedEffects: string[];
  diagnostics: string[];
}

interface RouteSummary {
  route: string;
  label: string;
  total: number;
  authored: number;
  withText: number;
  resolved: number;
  partial: number;
  gated: number;
  unsupported: number;
  notAuthored: number;
  authoredCoveragePercent: number;
}

interface UnsupportedSummary {
  kind: string;
  detail: string;
  affectedRoutes: number;
}

interface AuditReport {
  generatedAt: string;
  configuredCharacters: number;
  routes: RouteSummary[];
  topUnsupported: UnsupportedSummary[];
  entries: AuditEntry[];
}

interface AttemptProfile {
  name: string;
  apply(state: GameState, charaNum: number): void;
}

const PROFILES: readonly AttemptProfile[] = [
  {
    name: "source-default",
    apply: () => undefined,
  },
  {
    name: "affection",
    apply: (state, charaNum) => {
      const slot = state.charas[charaNum]!;
      slot.state.TALENT[8] = 1;
      slot.state.ABL[9] = Math.max(slot.state.ABL[9] ?? 0, 8);
      slot.state.CFLAG[2] = Math.max(slot.state.CFLAG[2] ?? 0, 10_000);
    },
  },
  {
    name: "lover",
    apply: (state, charaNum) => {
      const slot = state.charas[charaNum]!;
      slot.state.TALENT[3] = 1;
      slot.state.TALENT[7] = 1;
      slot.state.TALENT[8] = 1;
      slot.state.ABL[9] = Math.max(slot.state.ABL[9] ?? 0, 10);
      slot.state.CFLAG[2] = Math.max(slot.state.CFLAG[2] ?? 0, 50_000);
    },
  },
];

const ROUTES: readonly RouteSpec[] = [
  { key: "ENCOUNTER", label: "First meeting" },
  ...COMMANDS.map((commandNo) => ({
    key: `COM:${commandNo}`,
    label: `Command ${commandNo}`,
    commandNo,
  })),
];

function numericRecord(source: Record<string, number> | undefined): Record<number, number> {
  return Object.fromEntries(
    Object.entries(source ?? {}).map(([key, value]) => [Number(key), value]),
  );
}

function charaState(data: CharaData): CharaSlotState {
  const state = emptyCharaSlotState();
  state.BASE = numericRecord(data.BASE);
  state.MAXBASE = { ...state.BASE };
  state.ABL = numericRecord(data.ABL);
  state.TALENT = numericRecord(data.TALENT);
  state.CFLAG = numericRecord(data.CFLAG);
  state.EXP = numericRecord(data.EXP);
  return state;
}

function stateFor(data: CharaData, route: RouteSpec): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8, season: 1, date: 1 },
    master: {
      charaNum: 0,
      callName: "DisplayAuditMaster",
      location: "神社:居間",
      state: emptyCharaSlotState(),
    },
    charas: {
      [data.id]: {
        charaNum: data.id,
        callName: data.callName ?? data.name ?? `chara-${data.id}`,
        location: "神社:居間",
        state: charaState(data),
      },
    },
    flagStore: {},
    tflagStore: {},
    turnContext: {
      tflags: {},
      selectCom: route.commandNo,
      prevCom: 0,
      result: [],
      locals: [],
    },
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

function seededRng(seed: number): Rng {
  return {
    next: () => 0,
    int: (max) => (max > 0 ? seed % max : 0),
    pick: <T>(values: readonly T[]) => values[0]!,
  };
}

function resolutionScore(resolution: KojoResolution): number {
  if (resolution.status === "resolved" && resolution.lines.length > 0) return 6;
  if (resolution.status === "partial" && resolution.lines.length > 0) return 5;
  if (resolution.status === "gated") return 3;
  if (resolution.status === "unsupported") return 2;
  if (resolution.status === "not-authored") return 1;
  return 0;
}

function resolveRoute(
  router: ReturnType<typeof createBrowserKojoRouter>,
  data: CharaData,
  route: RouteSpec,
): AuditEntry {
  let best: KojoResolution | undefined;
  const unsupportedPredicates = new Set<string>();
  const unsupportedEffects = new Set<string>();
  const diagnostics = new Set<string>();

  for (const profile of PROFILES) {
    for (const tflag193 of TFLAG_193_VALUES) {
      for (const seed of RNG_SEEDS) {
        const state = stateFor(data, route);
        profile.apply(state, data.id);
        state.tflagStore![193] = tflag193;
        state.turnContext!.tflags[193] = tflag193;
        const resolution = route.commandNo === undefined
          ? router.resolveEncounterKojoDetailed!(
              data.id,
              state,
              seededRng(seed),
            )
          : router.collectDetailed!(
              data.id,
              route.commandNo,
              state,
              seededRng(seed),
            );

        for (const value of resolution.unsupportedPredicates) {
          unsupportedPredicates.add(value);
        }
        for (const value of resolution.unsupportedEffects) {
          unsupportedEffects.add(value);
        }
        for (const value of resolution.diagnostics) {
          diagnostics.add(`${value.code}: ${value.detail}`);
        }
        if (!best || resolutionScore(resolution) > resolutionScore(best)) {
          best = resolution;
        }
        if (resolution.status === "not-authored") {
          return auditEntry(data, route, resolution, [], [], []);
        }
        if (resolution.status === "resolved" && resolution.lines.length > 0) {
          return auditEntry(
            data,
            route,
            resolution,
            [...unsupportedPredicates],
            [...unsupportedEffects],
            [...diagnostics],
          );
        }
      }
    }
  }

  const fallback = best ?? {
    status: "not-authored",
    lines: [],
    effects: [],
    unsupportedPredicates: [],
    unsupportedEffects: [],
    diagnostics: [],
  };
  return auditEntry(
    data,
    route,
    fallback,
    [...unsupportedPredicates],
    [...unsupportedEffects],
    [...diagnostics],
  );
}

function auditEntry(
  data: CharaData,
  route: RouteSpec,
  resolution: KojoResolution,
  unsupportedPredicates: string[],
  unsupportedEffects: string[],
  diagnostics: string[],
): AuditEntry {
  return {
    charaNum: data.id,
    name: data.callName ?? data.name ?? `chara-${data.id}`,
    route: route.key,
    status: resolution.status,
    lineCount: resolution.lines.length,
    unsupportedPredicates: unsupportedPredicates.length > 0
      ? unsupportedPredicates.sort()
      : [...resolution.unsupportedPredicates].sort(),
    unsupportedEffects: unsupportedEffects.length > 0
      ? unsupportedEffects.sort()
      : [...resolution.unsupportedEffects].sort(),
    diagnostics: diagnostics.length > 0
      ? diagnostics.sort()
      : resolution.diagnostics
          .map((value) => `${value.code}: ${value.detail}`)
          .sort(),
  };
}

function summarizeRoutes(entries: readonly AuditEntry[]): RouteSummary[] {
  return ROUTES.map((route) => {
    const selected = entries.filter((entry) => entry.route === route.key);
    const notAuthored = selected.filter((entry) => entry.status === "not-authored").length;
    const authored = selected.length - notAuthored;
    const withText = selected.filter((entry) => entry.lineCount > 0).length;
    return {
      route: route.key,
      label: route.label,
      total: selected.length,
      authored,
      withText,
      resolved: selected.filter((entry) => entry.status === "resolved").length,
      partial: selected.filter((entry) => entry.status === "partial").length,
      gated: selected.filter((entry) => entry.status === "gated").length,
      unsupported: selected.filter((entry) => entry.status === "unsupported").length,
      notAuthored,
      authoredCoveragePercent: authored > 0
        ? Number(((withText / authored) * 100).toFixed(2))
        : 0,
    };
  });
}

function summarizeUnsupported(entries: readonly AuditEntry[]): UnsupportedSummary[] {
  const affected = new Map<string, Set<string>>();
  for (const entry of entries) {
    const routeKey = `${entry.charaNum}:${entry.route}`;
    for (const detail of entry.unsupportedPredicates) {
      const key = `predicate\u0000${detail}`;
      const routes = affected.get(key) ?? new Set<string>();
      routes.add(routeKey);
      affected.set(key, routes);
    }
    for (const detail of entry.unsupportedEffects) {
      const key = `effect\u0000${detail}`;
      const routes = affected.get(key) ?? new Set<string>();
      routes.add(routeKey);
      affected.set(key, routes);
    }
  }
  return [...affected.entries()]
    .map(([key, routes]) => {
      const [kind, detail] = key.split("\u0000");
      return {
        kind: kind!,
        detail: detail!,
        affectedRoutes: routes.size,
      };
    })
    .sort((a, b) =>
      b.affectedRoutes - a.affectedRoutes ||
      a.kind.localeCompare(b.kind) ||
      a.detail.localeCompare(b.detail)
    )
    .slice(0, 40);
}

function markdown(report: AuditReport): string {
  const routeRows = report.routes.map((route) =>
    `| ${route.route} | ${route.authored} | ${route.withText} | ` +
    `${route.resolved} | ${route.partial} | ${route.gated} | ` +
    `${route.unsupported} | ${route.notAuthored} | ` +
    `${route.authoredCoveragePercent.toFixed(2)}% |`
  );
  const unsupportedRows = report.topUnsupported.map((entry) =>
    `| ${entry.kind} | ${entry.affectedRoutes} | ${entry.detail.replace(/\|/g, "\\|")} |`
  );
  return `# KOJO Display Coverage

Generated by \`audit-kojo-display-coverage.ts\`. Do not edit manually.

The audit searches source-default, affection, and lover profiles, TFLAG:193
values 0/-1/1/2/3/4, and deterministic RNG seeds 0-3. "With text" means at
least one searched state produced trustworthy dialogue text.

## Summary

| Route | Authored | With text | Resolved | Partial | Gated | Unsupported | Not authored | Authored coverage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${routeRows.join("\n")}

## Highest-impact unsupported items

| Kind | Affected character-routes | Detail |
| --- | ---: | --- |
${unsupportedRows.join("\n")}
`;
}

async function main(): Promise<void> {
  const [bundle, charas] = await Promise.all([
    fs.readFile(path.join(webGameDir, "kojo.bundle.json"), "utf8")
      .then((value) => JSON.parse(value) as BrowserKojoBundle),
    fs.readFile(path.join(webGameDir, "charas.bundle.json"), "utf8")
      .then((value) => JSON.parse(value) as Record<string, CharaData>),
  ]);
  const router = createBrowserKojoRouter(bundle);
  const entries: AuditEntry[] = [];
  const configured = Object.values(charas).sort((a, b) => a.id - b.id);

  for (const data of configured) {
    for (const route of ROUTES) {
      entries.push(resolveRoute(router, data, route));
    }
  }

  const report: AuditReport = {
    generatedAt: new Date().toISOString(),
    configuredCharacters: configured.length,
    routes: summarizeRoutes(entries),
    topUnsupported: summarizeUnsupported(entries),
    entries,
  };
  await fs.writeFile(jsonOutput, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await fs.writeFile(markdownOutput, markdown(report), "utf8");
  console.log(
    `audit-kojo-display-coverage: ${configured.length} characters x ` +
    `${ROUTES.length} routes -> ${path.relative(process.cwd(), markdownOutput)}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
