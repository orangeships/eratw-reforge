import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  KojoRosterMatrixEntry,
  KojoRosterMatrixSummary,
  KojoRosterRouteSample,
  KojoRosterSampleCategory,
  KojoRosterVariantMatrixEntry,
} from "../runtime/kojo/roster-matrix.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(here, "../..");
const DEFAULT_OUTPUT = path.resolve(
  here,
  "../runtime/kojo/roster-matrix.generated.ts",
);
const DEFAULT_JSON_REPORT = path.resolve(
  here,
  "../docs/KOJO-ROSTER-ACCEPTANCE.json",
);
const DEFAULT_MARKDOWN_REPORT = path.resolve(
  here,
  "../docs/KOJO-ROSTER-ACCEPTANCE.md",
);

interface IndexVariant {
  variantCode?: string;
  commands?: Record<string, unknown>;
  events?: Record<string, unknown>;
  spEvents?: Record<string, unknown>;
  encounter?: unknown;
  mark?: unknown;
  counters?: Record<string, unknown>;
  palams?: Record<string, unknown>;
  irai?: Record<string, Record<string, Record<string, unknown>>>;
  diaryExist?: unknown;
  diaryText?: Record<string, unknown>;
  diaryHappens?: Record<string, unknown>;
}

interface BundleVariant {
  variantId?: string;
  variantCode?: string;
  byCommand?: Record<string, unknown>;
  byScom?: Record<string, unknown>;
  byEventArm?: Record<string, unknown>;
  bySpEvent?: Record<string, unknown>;
  byEncounter?: unknown;
  byMark?: unknown;
  byCounter?: Record<string, unknown>;
  byPalam?: Record<string, unknown>;
  byIrai?: Record<string, Record<string, Record<string, unknown>>>;
  byDiaryExist?: unknown;
  byDiaryText?: Record<string, unknown>;
  byDiaryHappens?: Record<string, unknown>;
}

interface BundleChara extends BundleVariant {
  variants?: Record<string, BundleVariant>;
}

function countRecord(value: Record<string, unknown> | undefined): number {
  return value ? Object.keys(value).length : 0;
}

function countIrai(
  value: Record<string, Record<string, Record<string, unknown>>> | undefined,
): number {
  if (!value) return 0;
  return Object.values(value).reduce(
    (total, byRole) => total + Object.values(byRole).reduce(
      (roleTotal, byScene) => roleTotal + Object.keys(byScene).length,
      0,
    ),
    0,
  );
}

function indexEntryCount(variant: IndexVariant): number {
  return (
    countRecord(variant.commands) +
    countRecord(variant.events) +
    countRecord(variant.spEvents) +
    Number(Boolean(variant.encounter)) +
    Number(Boolean(variant.mark)) +
    countRecord(variant.counters) +
    countRecord(variant.palams) +
    countIrai(variant.irai) +
    Number(Boolean(variant.diaryExist)) +
    countRecord(variant.diaryText) +
    countRecord(variant.diaryHappens)
  );
}

function bundleEntryCount(variant: BundleVariant): number {
  return (
    countRecord(variant.byCommand) +
    countRecord(variant.byScom) +
    countRecord(variant.byEventArm) +
    countRecord(variant.bySpEvent) +
    Number(Boolean(variant.byEncounter)) +
    Number(Boolean(variant.byMark)) +
    countRecord(variant.byCounter) +
    countRecord(variant.byPalam) +
    countIrai(variant.byIrai) +
    Number(Boolean(variant.byDiaryExist)) +
    countRecord(variant.byDiaryText) +
    countRecord(variant.byDiaryHappens)
  );
}

function firstKey(value: Record<string, unknown> | undefined): string | undefined {
  return value ? Object.keys(value).sort()[0] : undefined;
}

function sampleFor(variant: IndexVariant | undefined): KojoRosterMatrixEntry["sample"] {
  if (!variant) return undefined;
  const candidates: Array<[KojoRosterSampleCategory, string | undefined]> = [
    ["COMMAND", firstKey(variant.commands)],
    ["EVENT", firstKey(variant.events)],
    ["SP_EVENT", firstKey(variant.spEvents)],
    ["ENCOUNTER", variant.encounter ? "encounter" : undefined],
    ["MARK", variant.mark ? "mark" : undefined],
    ["COUNTER", firstKey(variant.counters)],
    ["PALAM", firstKey(variant.palams)],
    ["IRAI", firstKey(variant.irai)],
    ["DIARY", variant.diaryExist ? "exist" : firstKey(variant.diaryText) ?? firstKey(variant.diaryHappens)],
  ];
  const match = candidates.find((candidate) => candidate[1] !== undefined);
  return match ? { category: match[0], key: match[1]! } : undefined;
}

function defaultVariant<T extends { variantCode?: string }>(variants: readonly T[]): T | undefined {
  return variants.find((variant) => (variant.variantCode ?? "") === "") ?? variants[0];
}

function countChoiceNodes(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  const type = "type" in value ? (value as { type?: unknown }).type : undefined;
  let total = type === "choice" || type === "input" ? 1 : 0;
  for (const child of Object.values(value)) {
    if (Array.isArray(child)) {
      total += child.reduce((sum, entry) => sum + countChoiceNodes(entry), 0);
    } else {
      total += countChoiceNodes(child);
    }
  }
  return total;
}

function withChoices<T extends KojoRosterRouteSample>(
  sample: T,
  node: unknown,
): T {
  const choiceNodes = countChoiceNodes(node);
  return choiceNodes > 0 ? { ...sample, choiceNodes } : sample;
}

function numericKey(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function palamSample(
  key: string | undefined,
  node: unknown,
): KojoRosterRouteSample | undefined {
  if (!key) return undefined;
  const [kind, ...detailParts] = key.split(":");
  if (!["A", "A2", "B", "B2", "C", "D", "E", "F"].includes(kind)) {
    return undefined;
  }
  const detail = detailParts.length > 0 ? detailParts.join(":") : undefined;
  return withChoices(
    {
      category: "PALAM",
      kind: kind as Extract<KojoRosterRouteSample, { category: "PALAM" }>["kind"],
      ...(detail !== undefined ? { detail } : {}),
    },
    node,
  );
}

function iraiSample(
  value: BundleVariant["byIrai"],
): KojoRosterRouteSample | undefined {
  if (!value) return undefined;
  const selector =
    Object.keys(value).sort().find((key) => /^id:\d+$/.test(key));
  if (!selector) return undefined;
  const byRole = value[selector];
  const authoredRole = firstKey(byRole);
  if (!authoredRole) return undefined;
  const scene = firstKey(byRole?.[authoredRole]);
  if (!scene) return undefined;
  return {
    category: "IRAI",
    selector,
    role: authoredRole === "*" ? "CLIENT" : authoredRole,
    scene,
    iraiId: Number(selector.slice(3)),
  };
}

function routeSamplesFor(variant: BundleVariant | undefined): KojoRosterRouteSample[] {
  if (!variant) return [];
  const samples: KojoRosterRouteSample[] = [];
  const commandKey = firstKey(variant.byCommand);
  const commandNo = numericKey(commandKey);
  if (commandNo !== undefined) {
    samples.push(withChoices(
      { category: "COMMAND", commandNo, commandKind: "COM" },
      variant.byCommand?.[commandKey!],
    ));
  }
  const scomKey = firstKey(variant.byScom);
  const scomNo = numericKey(scomKey);
  if (scomNo !== undefined) {
    samples.push(withChoices(
      { category: "COMMAND", commandNo: scomNo, commandKind: "SCOM" },
      variant.byScom?.[scomKey!],
    ));
  }
  const eventKey = firstKey(variant.byEventArm);
  const arm = numericKey(eventKey);
  if (arm !== undefined) {
    samples.push(withChoices(
      { category: "EVENT", arm },
      variant.byEventArm?.[eventKey!],
    ));
  }
  const spEventKey = firstKey(variant.bySpEvent);
  const subid = numericKey(spEventKey);
  if (subid !== undefined) {
    samples.push(withChoices(
      { category: "SP_EVENT", subid },
      variant.bySpEvent?.[spEventKey!],
    ));
  }
  if (variant.byEncounter) {
    samples.push(withChoices(
      { category: "ENCOUNTER" },
      variant.byEncounter,
    ));
  }
  if (variant.byMark) {
    for (const level of [1, 2, 3] as const) {
      samples.push(withChoices(
        { category: "MARK", level },
        variant.byMark,
      ));
    }
  }
  const counterKey = firstKey(variant.byCounter);
  const action = numericKey(counterKey);
  if (action !== undefined) {
    samples.push(withChoices(
      { category: "COUNTER", action },
      variant.byCounter?.[counterKey!],
    ));
  }
  const palamKey = firstKey(variant.byPalam);
  const palam = palamSample(
    palamKey,
    palamKey ? variant.byPalam?.[palamKey] : undefined,
  );
  if (palam) samples.push(palam);
  const irai = iraiSample(variant.byIrai);
  if (irai) samples.push(irai);
  if (variant.byDiaryExist) {
    samples.push({ category: "DIARY", mode: "EXIST" });
  }
  const diaryTextKey = firstKey(variant.byDiaryText);
  const diaryPage = numericKey(diaryTextKey);
  if (diaryPage !== undefined) {
    samples.push(withChoices(
      { category: "DIARY", mode: "TEXT", page: diaryPage },
      variant.byDiaryText?.[diaryTextKey!],
    ));
  }
  const diaryHappenKey = firstKey(variant.byDiaryHappens);
  const happenPage = numericKey(diaryHappenKey);
  if (happenPage !== undefined) {
    samples.push({ category: "DIARY", mode: "HAPPEN", page: happenPage });
  }
  return samples;
}

function allChoiceRoutesFor(variant: BundleVariant | undefined): KojoRosterRouteSample[] {
  if (!variant) return [];
  const routes: KojoRosterRouteSample[] = [];
  const add = (sample: KojoRosterRouteSample, node: unknown) => {
    const choiceNodes = countChoiceNodes(node);
    if (choiceNodes > 0) routes.push({ ...sample, choiceNodes });
  };
  for (const [commandKind, table] of [
    ["COM", variant.byCommand],
    ["SCOM", variant.byScom],
  ] as const) {
    for (const [key, node] of Object.entries(table ?? {})) {
      const commandNo = numericKey(key);
      if (commandNo !== undefined) {
        add({ category: "COMMAND", commandNo, commandKind }, node);
      }
    }
  }
  for (const [key, node] of Object.entries(variant.byEventArm ?? {})) {
    const arm = numericKey(key);
    if (arm !== undefined) add({ category: "EVENT", arm }, node);
  }
  for (const [key, node] of Object.entries(variant.bySpEvent ?? {})) {
    const subid = numericKey(key);
    if (subid !== undefined) add({ category: "SP_EVENT", subid }, node);
  }
  if (variant.byEncounter) add({ category: "ENCOUNTER" }, variant.byEncounter);
  if (variant.byMark) add({ category: "MARK", level: 1 }, variant.byMark);
  for (const [key, node] of Object.entries(variant.byCounter ?? {})) {
    const action = numericKey(key);
    if (action !== undefined) add({ category: "COUNTER", action }, node);
  }
  for (const [key, node] of Object.entries(variant.byPalam ?? {})) {
    const sample = palamSample(key, node);
    if (sample?.choiceNodes) routes.push(sample);
  }
  for (const [key, node] of Object.entries(variant.byDiaryText ?? {})) {
    const page = numericKey(key);
    if (page !== undefined) add({ category: "DIARY", mode: "TEXT", page }, node);
  }
  return routes;
}

function variantMatrix(
  indexed: readonly IndexVariant[],
  bundled: readonly [string, BundleVariant][],
): KojoRosterVariantMatrixEntry[] {
  const indexedByCode = new Map(
    indexed.map((variant) => [variant.variantCode ?? "", variant]),
  );
  const bundledByCode = new Map(
    bundled.map(([variantId, variant]) => [
      variant.variantCode ?? "",
      { variantId, variant },
    ]),
  );
  const codes = new Set([...indexedByCode.keys(), ...bundledByCode.keys()]);
  return [...codes]
    .sort((left, right) =>
      left === "" ? -1 : right === "" ? 1 : left.localeCompare(right, "en"))
    .map((variantCode) => {
      const indexedVariant = indexedByCode.get(variantCode);
      const bundledVariant = bundledByCode.get(variantCode);
      const indexedEntries = indexedVariant ? indexEntryCount(indexedVariant) : 0;
      const bundledEntries = bundledVariant ? bundleEntryCount(bundledVariant.variant) : 0;
      return {
        ...(bundledVariant ? { variantId: bundledVariant.variantId } : {}),
        variantCode,
        availability:
          bundledEntries > 0
            ? "routable"
            : indexedVariant
              ? "indexed-no-content"
              : "not-authored",
        indexedEntries,
        bundledEntries,
        samples: routeSamplesFor(bundledVariant?.variant),
        choiceRoutes: allChoiceRoutesFor(bundledVariant?.variant),
      };
    });
}

export async function collectKojoRosterMatrix(
  repoRoot = DEFAULT_REPO_ROOT,
): Promise<{
  entries: KojoRosterMatrixEntry[];
  summary: KojoRosterMatrixSummary;
}> {
  const [charas, index, bundle] = await Promise.all([
    fs.readFile(path.join(repoRoot, "web/app/game/charas.bundle.json"), "utf8")
      .then((text) => JSON.parse(text) as Record<string, unknown>),
    fs.readFile(path.join(repoRoot, "web/app/game/kojo-index.json"), "utf8")
      .then((text) => JSON.parse(text) as { variants?: Record<string, IndexVariant[]> }),
    fs.readFile(path.join(repoRoot, "web/app/game/kojo.bundle.json"), "utf8")
      .then((text) => JSON.parse(text) as { byChara?: Record<string, BundleChara> }),
  ]);

  const entries = Object.keys(charas)
    .map(Number)
    .filter(Number.isFinite)
    .sort((left, right) => left - right)
    .map((charaNum): KojoRosterMatrixEntry => {
      const indexed = index.variants?.[String(charaNum)] ?? [];
      const chara = bundle.byChara?.[String(charaNum)];
      const bundled = chara?.variants
        ? Object.entries(chara.variants)
        : chara
          ? [[chara.variantId ?? "0", chara] as [string, BundleVariant]]
          : [];
      const indexedEntries = indexed.reduce((total, variant) => total + indexEntryCount(variant), 0);
      const bundledEntries = bundled.reduce(
        (total, [, variant]) => total + bundleEntryCount(variant),
        0,
      );
      const availability =
        bundledEntries > 0
          ? "routable"
          : indexed.length > 0
            ? "indexed-no-content"
            : "not-authored";
      return {
        charaNum,
        availability,
        indexedVariants: indexed.length,
        bundledVariants: bundled.length,
        indexedEntries,
        bundledEntries,
        ...(availability === "routable" ? { sample: sampleFor(defaultVariant(indexed)) } : {}),
        variants: variantMatrix(indexed, bundled),
      };
    });
  const variants = entries.flatMap((entry) => entry.variants);
  const summary: KojoRosterMatrixSummary = {
    configuredCharacters: entries.length,
    routable: entries.filter((entry) => entry.availability === "routable").length,
    indexedNoContent: entries.filter((entry) => entry.availability === "indexed-no-content").length,
    notAuthored: entries.filter((entry) => entry.availability === "not-authored").length,
    indexedVariants: entries.reduce((total, entry) => total + entry.indexedVariants, 0),
    bundledVariants: entries.reduce((total, entry) => total + entry.bundledVariants, 0),
    routableVariants: variants.filter((variant) => variant.availability === "routable").length,
    routeSamples: variants.reduce((total, variant) => total + variant.samples.length, 0),
    choiceRoutes: variants.reduce((total, variant) => total + variant.choiceRoutes.length, 0),
    choiceNodes: variants.reduce(
      (total, variant) =>
        total +
        variant.choiceRoutes.reduce(
          (variantTotal, route) => variantTotal + (route.choiceNodes ?? 0),
          0,
        ),
      0,
    ),
  };
  return { entries, summary };
}

function renderGenerated(
  matrix: Awaited<ReturnType<typeof collectKojoRosterMatrix>>,
): string {
  return `/** Generated by build-kojo-roster-matrix.ts. Do not edit manually. */\nimport type { KojoRosterMatrixEntry, KojoRosterMatrixSummary } from "./roster-matrix.js";\n\nexport const KOJO_ROSTER_MATRIX = ${JSON.stringify(matrix.entries, null, 2)} as const satisfies readonly KojoRosterMatrixEntry[];\n\nexport const KOJO_ROSTER_MATRIX_SUMMARY = ${JSON.stringify(matrix.summary, null, 2)} as const satisfies KojoRosterMatrixSummary;\n`;
}

function renderMarkdown(
  matrix: Awaited<ReturnType<typeof collectKojoRosterMatrix>>,
): string {
  const categoryCounts = new Map<KojoRosterSampleCategory, number>();
  for (const entry of matrix.entries) {
    for (const variant of entry.variants) {
      for (const sample of variant.samples) {
        categoryCounts.set(
          sample.category,
          (categoryCounts.get(sample.category) ?? 0) + 1,
        );
      }
    }
  }
  const choiceRows = matrix.entries.flatMap((entry) =>
    entry.variants.flatMap((variant) =>
      variant.choiceRoutes.map((route) => ({
        charaNum: entry.charaNum,
        variantCode: variant.variantCode || "(default)",
        route,
      })),
    ),
  );
  const routeLabel = (route: KojoRosterRouteSample): string => {
    switch (route.category) {
      case "COMMAND": return `${route.commandKind ?? "COM"}:${route.commandNo}`;
      case "EVENT": return `EVENT:${route.arm}`;
      case "SP_EVENT": return `SP_EVENT:${route.subid}`;
      case "ENCOUNTER": return "ENCOUNTER";
      case "MARK": return `MARK:${route.level}`;
      case "COUNTER": return `COUNTER:${route.action}`;
      case "PALAM": return `${route.kind}${route.detail === undefined ? "" : `:${route.detail}`}`;
      case "IRAI": return `${route.selector}/${route.role}/${route.scene}`;
      case "DIARY": return `${route.mode}${"page" in route ? `:${route.page}` : ""}`;
    }
  };
  const categories = [
    "COMMAND",
    "EVENT",
    "SP_EVENT",
    "ENCOUNTER",
    "MARK",
    "COUNTER",
    "PALAM",
    "IRAI",
    "DIARY",
  ] as const;
  return `# KOJO Roster Acceptance Snapshot

Generated by \`build-kojo-roster-matrix.ts\`. Do not edit manually.

## Summary

| Metric | Count |
| --- | ---: |
| Configured characters | ${matrix.summary.configuredCharacters} |
| Routable characters | ${matrix.summary.routable} |
| Indexed, no bundled content | ${matrix.summary.indexedNoContent} |
| Not authored | ${matrix.summary.notAuthored} |
| Indexed variants | ${matrix.summary.indexedVariants} |
| Bundled variants | ${matrix.summary.bundledVariants} |
| Routable variants | ${matrix.summary.routableVariants} |
| Representative route samples | ${matrix.summary.routeSamples} |
| Interactive routes | ${matrix.summary.choiceRoutes} |
| Choice nodes | ${matrix.summary.choiceNodes} |

## Representative Samples

| Category | Samples |
| --- | ---: |
${categories.map((category) => `| ${category} | ${categoryCounts.get(category) ?? 0} |`).join("\n")}

## Authored Interactive Routes

| Character | Variant | Route | Choice nodes |
| ---: | --- | --- | ---: |
${choiceRows.map(({ charaNum, variantCode, route }) =>
    `| ${charaNum} | ${variantCode} | ${routeLabel(route)} | ${route.choiceNodes ?? 0} |`,
  ).join("\n")}

## Executable Invariant Gates

| # | Invariant | Evidence |
| ---: | --- | --- |
| 1 | First meeting commits at most once | \`first-meeting.test.ts\`, \`roster-state-matrix.test.ts\` |
| 2 | Sleeping or working characters do not greet | \`roster-state-matrix.test.ts\` across all 145 characters |
| 3 | Dialogue owners do not replace one another | \`dialogue-session.test.ts\` |
| 4 | Choice replay preserves one pre-choice transcript | \`roster-parity.test.ts\`, \`game-state-store.test.ts\` |
| 5 | Effects commit only on completed resolved paths | \`static-router.test.ts\`, \`game-state-store.test.ts\` |
| 6 | Unsupported paths emit no text or effects | \`roster-parity.test.ts\`, \`static-router.test.ts\` |
| 7 | Final text has no unresolved macro syntax | \`text-renderer.test.ts\`, \`text-validation.ts\` |
| 8 | Incomplete command gates stay hidden | \`available.test.ts\`, \`parity-qa-gates.test.ts\` |
| 9 | Anger and rebellion use registered authority | \`attitude.test.ts\`, \`domain-transition.test.ts\` |
| 10 | Authored MARK acquisition dialogue is routed | \`domain-transition-dialogue.test.ts\` |
| 11 | No-content is always \`not-authored\` | \`roster-parity.test.ts\` across 22 characters |
| 12 | AI fallback is eligible only for \`not-authored\` | \`roster-matrix.test.ts\`, \`ai-fallback.ts\` |
| 13 | Browser, cache, and Tauri adapters agree | \`roster-parity.test.ts\`, \`roster-state-matrix.test.ts\` |
| 14 | Migrated saves contain every namespace | \`roster-save-matrix.test.ts\` |
| 15 | Command-local TFLAG resets and never aliases FLAG | \`turn-context.test.ts\`, \`tflag.test.ts\` |
| 16 | Generated constants match upstream symbols | \`canonical-field-ids.test.ts\`, \`state-field-registry.test.ts\` |
| 17 | Every routed category has an explicit contract | \`category-routes.test.ts\`, this snapshot |
`;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const explicitOutput = args.find((arg) => arg !== "--check" && !arg.startsWith("-"));
  const output = explicitOutput ? path.resolve(explicitOutput) : DEFAULT_OUTPUT;
  const matrix = await collectKojoRosterMatrix();
  const generated = renderGenerated(matrix);
  const jsonReport = `${JSON.stringify(matrix, null, 2)}\n`;
  const markdownReport = renderMarkdown(matrix);
  if (check) {
    const current = await fs.readFile(output, "utf8");
    if (current !== generated) {
      throw new Error("kojo roster matrix is stale; run build-kojo-roster-matrix.ts");
    }
    if (!explicitOutput) {
      const [currentJson, currentMarkdown] = await Promise.all([
        fs.readFile(DEFAULT_JSON_REPORT, "utf8"),
        fs.readFile(DEFAULT_MARKDOWN_REPORT, "utf8"),
      ]);
      if (currentJson !== jsonReport || currentMarkdown !== markdownReport) {
        throw new Error("kojo roster acceptance reports are stale; run build-kojo-roster-matrix.ts");
      }
    }
  } else {
    await fs.writeFile(output, generated, "utf8");
    if (!explicitOutput) {
      await Promise.all([
        fs.writeFile(DEFAULT_JSON_REPORT, jsonReport, "utf8"),
        fs.writeFile(DEFAULT_MARKDOWN_REPORT, markdownReport, "utf8"),
      ]);
    }
  }
  console.log(`build-kojo-roster-matrix: ${matrix.summary.configuredCharacters} configured / ${matrix.summary.routable} routable / ${matrix.summary.indexedNoContent} indexed-no-content / ${matrix.summary.notAuthored} not-authored${check ? " (checked)" : ""}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main();
}
