/**
 * build-chara-data — extract the per-chara キャラデータ preference strings from
 * `ERB/キャラデータ/Chara_data_<N>_<名前>.ERB` into
 * `web/app/game/chara-data.bundle.json`, consumed by
 * `runtime/state/chara-data.ts` (PAGE 3 个人好恶 + REVIEW_GIFT 礼物评分).
 *
 * Upstream shape (per chara, inside `@キャラデータ<N>(ARG, O_DATA, V_NAME)`):
 *
 *   CASE "感性：好き"
 *       CALLF MAKE_STR(V_NAME, "赤/秩序/" + "神霊/巫術/" * 3 + "針/" * 5)
 *
 * The value is a slash-delimited tag string where `"…" * N` repeats the tags N
 * times — repetition IS the weight (`SHOW_TASTE`/`REVIEW_GIFT` count
 * duplicates). We evaluate the string expression (quoted literals, `+`, `* N`)
 * and store the EXPANDED string, so the runtime folds weights exactly like
 * upstream `CNT_SPLIT`.
 *
 * Conditional cases (a handful of charas branch on FLAG/season): we take the
 * FIRST unconditional `MAKE_STR` if the case opens with one, otherwise the
 * ELSE-branch value, and log the chara — behavior matches the upstream
 * "default day" value. (モブ子 167 is a mob generator — skipped entirely.)
 *
 * Run via `pnpm build-chara-data -- --project-root "<eraTW root>"`.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { readCsvText, splitLines } from "../importer/encoding/read-text.js";
import { outfitSetIdByName } from "../runtime/state/outfit-sets.generated.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, "../../web/app/game/chara-data.bundle.json");

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

/** The キャラデータ keys we extract (dashboard PAGE 3 + gift review). */
const TARGET_KEYS = [
  "感性：好き",
  "感性：嫌い",
  "料理：喜欢的味道",
  "料理：讨厌的味道",
  "料理：助手効果",
] as const;
type TargetKey = (typeof TARGET_KEYS)[number];

const KEY_TO_FIELD: Record<TargetKey, string> = {
  "感性：好き": "senseLike",
  "感性：嫌い": "senseDislike",
  "料理：喜欢的味道": "foodLike",
  "料理：讨厌的味道": "foodDislike",
  "料理：助手効果": "assistEffect",
};

// ---------------------------------------------------------------------------
// デート衣装 / 人里デート衣装 — date-outfit set ids
// ---------------------------------------------------------------------------

/** The キャラデータ keys `@EX_COSTUME` reads (衣服/CLOTHES.ERB:839).
 *
 *  `SET_DATE` calls `EX_COSTUME(C_ID, "人里デート")` on MAPID 2 and
 *  `EX_COSTUME(C_ID, "デート")` elsewhere (ERB/SET_CMN.ERB:302-312), so
 *  `EX_COSTUME` looks up the chara-data field `{TYPE}衣装` — i.e. exactly
 *  these two. `おうちデート衣装` belongs to the home-date command, which is
 *  not modelled, so it is deliberately NOT extracted here. */
const OUTFIT_KEYS = ["デート衣装", "人里デート衣装"] as const;
type OutfitKey = (typeof OUTFIT_KEYS)[number];

const OUTFIT_KEY_TO_FIELD: Record<OutfitKey, "dateOutfitSet" | "villageDateOutfitSet"> = {
  デート衣装: "dateOutfitSet",
  人里デート衣装: "villageDateOutfitSet",
};

/** Chara-data keys that read state or RNG at data-resolution time and so
 *  cannot be folded into a static id. They are resolved at runtime by
 *  `runtime/world/date-outfit-resolvers.ts` instead. Build output names them
 *  so the omission is never silent. */
const CONDITIONAL_OUTFIT_CHARAS = new Set([
  140, // 龍     — SELECTCASE DAY:2 (state-dependent, not random)
  79, // 雛     — SIF !RAND:(…)
  90, // 青娥   — SELECTCASE RAND:3
]);

export interface CharaDataEntry {
  senseLike?: string;
  senseDislike?: string;
  foodLike?: string;
  foodDislike?: string;
  assistEffect?: string;
  dateOutfitSet?: number;
  villageDateOutfitSet?: number;
}

/**
 * Evaluate a MAKE_STR string expression: quoted literals joined with `+`,
 * with optional `* N` repetition per term. Returns null when the expression
 * contains anything else (variables, function calls) — caller falls back.
 */
export function evalStringExpr(expr: string): string | null {
  let out = "";
  let rest = expr.trim();
  while (rest.length > 0) {
    const strM = /^"((?:[^"\\]|\\.)*)"\s*/.exec(rest);
    if (!strM) return null;
    let piece = strM[1]!;
    rest = rest.slice(strM[0].length);
    const mulM = /^\*\s*(\d+)\s*/.exec(rest);
    if (mulM) {
      piece = piece.repeat(Number(mulM[1]));
      rest = rest.slice(mulM[0].length);
    }
    out += piece;
    if (rest.startsWith("+")) {
      rest = rest.slice(1).trimStart();
      continue;
    }
    if (rest.length === 0) break;
    return null; // trailing junk we don't understand
  }
  return out;
}

const FILE_RE = /^Chara_data_(\d+)_.*\.ERB$/;
/** Extracts every quoted key from a `CASE` line (one key or several). */
const CASE_QUOTED_RE = /"([^"]+)"/g;
const CASE_BOUNDARY_RE = /^\s*(CASE\b|CASEELSE\b|ENDSELECT\b|@)/;
const MAKE_STR_RE = /CALLF\s+MAKE_STR\(\s*V_NAME\s*,\s*(.+)\)\s*$/;
const MAKE_INT_RE = /CALLF\s+MAKE_INT\(\s*V_NAME\s*,\s*(.+)\)\s*$/;
/** `[[浴衣穿搭]]` — this modpack's "the set/piece with this name" macro. */
const NAME_MACRO_RE = /^\[\[(.+)\]\]$/;

async function main(): Promise<void> {
  const root = resolveProjectRoot();
  const dataDir = path.join(root, "ERB", "キャラデータ");
  const files = (await fs.readdir(dataDir)).filter((n) => FILE_RE.test(n)).sort();

  const bundle: Record<string, CharaDataEntry> = {};
  const conditional: string[] = [];
  const deferredOutfits: string[] = [];
  const unknownOutfitRefs: string[] = [];
  let extracted = 0;
  let outfitsExtracted = 0;

  for (const file of files) {
    const charaNum = Number(FILE_RE.exec(file)![1]);
    if (charaNum === 167) continue; // モブ子 mob generator — values are runtime-random, not chara data.
    const text = await readCsvText(path.join(dataDir, file));
    const lines = splitLines(text);
    const entry: CharaDataEntry = {};

    for (let i = 0; i < lines.length; i++) {
      // A CASE line may name one key (`CASE "感性：好き"`) or several
      // (`CASE "デート衣装", "人里デート衣装", "おうちデート衣装"`), so always
      // collect the full quoted-key list rather than matching the line whole.
      const line = lines[i]!;
      if (!/^\s*CASE\b/.test(line)) continue;
      const keyList: string[] = [];
      let k: RegExpExecArray | null;
      CASE_QUOTED_RE.lastIndex = 0;
      while ((k = CASE_QUOTED_RE.exec(line)) !== null) keyList.push(k[1]!);
      if (keyList.length === 0) continue;

      const outfitKey = keyList.find((x): x is OutfitKey =>
        (OUTFIT_KEYS as readonly string[]).includes(x),
      );
      if (outfitKey) {
        // Collect the case body exactly like the string pass does.
        const body: string[] = [];
        for (let j = i + 1; j < lines.length; j++) {
          if (CASE_BOUNDARY_RE.test(lines[j]!)) break;
          const t = lines[j]!.trim();
          if (t && !t.startsWith(";")) body.push(t);
        }
        // A body that reads state or RNG is NOT a static id — never guess one.
        if (body.some((b) => /^(IF|SIF|ELSE|SELECTCASE|CASE|CASEELSE)\b/.test(b))) {
          deferredOutfits.push(`${file}:${outfitKey} → runtime resolver`);
          continue;
        }
        const intLine = body.find((b) => MAKE_INT_RE.test(b));
        if (!intLine) continue;
        const raw = MAKE_INT_RE.exec(intLine)![1]!.trim();
        const macro = NAME_MACRO_RE.exec(raw);
        let setId: number | undefined;
        if (macro) {
          setId = outfitSetIdByName(macro[1]!);
          if (setId === undefined) unknownOutfitRefs.push(`${file}:${outfitKey} [[${macro[1]}]]`);
        } else if (/^\d+$/.test(raw)) {
          // Bare literal set id (e.g. 雛's `23`).
          setId = Number(raw);
        } else {
          unknownOutfitRefs.push(`${file}:${outfitKey} ${raw}`);
        }
        if (setId !== undefined) {
          entry[OUTFIT_KEY_TO_FIELD[outfitKey]] = setId;
          outfitsExtracted++;
        }
        continue;
      }

      // Single-key CASE handled by the string preference pass below.
      if (keyList.length !== 1) continue;
      const key = keyList[0]!;
      if (!TARGET_KEYS.includes(key)) continue;
      // Collect the case body up to the next CASE/CASEELSE/ENDSELECT/@func.
      const body: string[] = [];
      for (let j = i + 1; j < lines.length; j++) {
        if (CASE_BOUNDARY_RE.test(lines[j]!)) break;
        const t = lines[j]!.trim();
        if (t && !t.startsWith(";")) body.push(t);
      }
      // Prefer the ELSE-branch MAKE_STR when the body branches; else first MAKE_STR.
      let exprLine: string | undefined;
      const hasBranch = body.some((b) => /^(IF|SIF|SELECTCASE)\b/.test(b));
      if (hasBranch) {
        const elseIdx = body.findIndex((b) => /^ELSE\b/.test(b));
        if (elseIdx >= 0) exprLine = body.slice(elseIdx + 1).find((b) => MAKE_STR_RE.test(b));
        exprLine ??= body.find((b) => MAKE_STR_RE.test(b));
        conditional.push(`${file}:${key}`);
      } else {
        exprLine = body.find((b) => MAKE_STR_RE.test(b));
      }
      if (!exprLine) continue;
      const expr = MAKE_STR_RE.exec(exprLine)![1]!;
      const value = evalStringExpr(expr);
      if (value === null) {
        conditional.push(`${file}:${key} (unevaluable: ${expr.slice(0, 60)})`);
        continue;
      }
      (entry as Record<string, string>)[KEY_TO_FIELD[key]] = value;
      extracted++;
    }

    if (Object.keys(entry).length > 0) bundle[String(charaNum)] = entry;
  }

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(bundle, null, 0) + "\n", "utf-8");
  // eslint-disable-next-line no-console
  console.log(
    `build-chara-data: ${extracted} fields / ${Object.keys(bundle).length} charas -> ${outFile}`,
  );
  // eslint-disable-next-line no-console
  console.log(
    `  デート衣装 fields: ${outfitsExtracted} ` +
      `(runtime-resolved: ${[...CONDITIONAL_OUTFIT_CHARAS].sort((a, b) => a - b).join(", ")})`,
  );
  if (conditional.length) {
    // eslint-disable-next-line no-console
    console.log(`  conditional/fallback cases (${conditional.length}):\n  ` + conditional.join("\n  "));
  }
  if (deferredOutfits.length) {
    // eslint-disable-next-line no-console
    console.log(`  conditional デート衣装 → runtime resolvers (${deferredOutfits.length}):\n  ` + deferredOutfits.join("\n  "));
  }
  if (unknownOutfitRefs.length) {
    // eslint-disable-next-line no-console
    console.error(`  ⚠ unresolvable デート衣装 values (${unknownOutfitRefs.length}):\n  ` + unknownOutfitRefs.join("\n  "));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
