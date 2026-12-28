/**
 * build-item-explanations — extract the `@ITEM_EXPLANATION_<id>` 道具说明文
 * family into `web/app/game/item-explanations.bundle.json`.
 *
 * Why: eraTW prints an item's 地文 introduction every time the player *gets*
 * one — `@MESSAGE_COM445` (`EVENT_MESSAGE_COM400.ERB:1174`) calls
 * `ITEM_DESCRIPTION(TFLAG:193)` after a 採集 find, COMF446 調合 does the same
 * for the compounded item, and the COM490 道具 menu lists them all. Without
 * this table the modern runtime can only say "找到了 3 个薬草" with no flavor.
 *
 * Upstream shape (`ERB/アイテム解説.ERB:10-18`):
 *
 *     @ITEM_EXPLANATION(ARG)
 *     SIF EXISTMETH(@"ITEM_EXPLANATION_{ARG}") && STRLENS(GETMETHS(…))
 *         RETURNF GETMETHS(@"ITEM_EXPLANATION_{ARG}")
 *     SIF STRLENS(追加说明文:ARG)
 *         RETURNF 追加说明文:ARG
 *     RETURNF "??????"
 *
 * i.e. a per-id `@ITEM_EXPLANATION_<id>` function wins, then the
 * `追加说明文:<id>` string array, else the literal `"??????"`. The per-id
 * functions all live in `ERB/魔改内容/qol/qol_info.ERB` (186 of them).
 * For the player bundle, fill gaps with translated Item.csv comments, then
 * original Chinese copy in glossary/item-explanations.zh.json.
 *
 * Two body shapes exist there, both transcribed:
 *   1. **plain** — a single `RETURNF "<text>"`.
 *   2. **conditional** — `IF <pred> / RETURNF "<a>" / ELSE / RETURNF "<b>" /
 *      ENDIF` (15 items). The predicate is always one of:
 *        - `ABL:[[<chara>]]:親密 < 5`  → the item is a mystery until you're
 *          close enough to that character to have been told about it.
 *        - `ABL:MASTER:教養 >= 3`     → 666 发霉葡萄 (only an educated player
 *          recognizes 贵腐 grapes).
 *      Both are emitted as a small typed `condition` the runtime evaluates,
 *      NOT flattened — flattening would silently pick one arm and lose the
 *      "learn about it by getting close" reveal that upstream intends.
 *
 * `[[<chara>]]` tokens are resolved through the same CHARA symbol table the
 * kojo pipeline uses (`runtime/kojo/kojo-symbols.json`), so `[[帕秋莉]]` →
 * 54 exactly as an authored 口上 reference would. An unresolvable token is a
 * hard error rather than a silent drop (a wrong id would attribute the
 * reveal to the wrong character).
 *
 * Run via `pnpm build-item-explanations -- --project-root "<eraTW root>"`.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { readXmlText as readErbText } from "../importer/encoding/read-text.js";
import kojoSymbols from "../runtime/kojo/kojo-symbols.json" with { type: "json" };
import localized from "../glossary/item-explanations.zh.json" with { type: "json" };

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, "../../web/app/game/item-explanations.bundle.json");

/** Source of the per-id functions, relative to the project root. */
const QOL_INFO = "ERB/魔改内容/qol/qol_info.ERB";

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

/**
 * The two predicate forms found upstream. `intimacy-below` mirrors
 * `ABL:[[X]]:親密 < N`; `education-at-least` mirrors `ABL:MASTER:教養 >= N`.
 */
type ExplanationCondition =
  | { kind: "intimacy-below"; charaNum: number; threshold: number }
  | { kind: "education-at-least"; threshold: number };

interface ExplanationEntry {
  id: number;
  /** Shown when there is no condition, or when the condition is FALSE. */
  text: string;
  /** Shown when `condition` holds (the upstream `IF` arm). */
  conditionalText?: string;
  condition?: ExplanationCondition;
}

const FUNC_RE = /^@ITEM_EXPLANATION_(\d+)\s*$/;
const RETURNF_RE = /^RETURNF\s+"(.*)"\s*$/;
const INTIMACY_RE = /^IF\s+ABL:\[\[(.+?)\]\]:親密\s*<\s*(\d+)\s*$/;
const EDUCATION_RE = /^IF\s+ABL:MASTER:教養\s*>=\s*(\d+)\s*$/;

const CHARA_SYMBOLS = (kojoSymbols as { namespaces: { CHARA?: Record<string, number> } })
  .namespaces.CHARA ?? {};

function parseCondition(line: string): ExplanationCondition {
  const intimacy = INTIMACY_RE.exec(line);
  if (intimacy) {
    const name = intimacy[1]!;
    const charaNum = CHARA_SYMBOLS[name];
    if (charaNum === undefined) {
      throw new Error(
        `build-item-explanations: unresolved chara token [[${name}]] — ` +
          `not in kojo-symbols CHARA namespace. Rebuild kojo symbols first.`,
      );
    }
    return { kind: "intimacy-below", charaNum, threshold: Number(intimacy[2]) };
  }
  const education = EDUCATION_RE.exec(line);
  if (education) {
    return { kind: "education-at-least", threshold: Number(education[1]) };
  }
  throw new Error(`build-item-explanations: unsupported predicate: ${line}`);
}

/**
 * Parse the `@ITEM_EXPLANATION_<id>` blocks out of `qol_info.ERB`. Each block
 * runs until the next `@`-prefixed function. `#`-directives and `;` comments
 * are skipped; anything else unexpected inside a block is a hard error so a
 * future upstream body shape can't be silently half-transcribed.
 */
export function parseItemExplanations(text: string): ExplanationEntry[] {
  const out: ExplanationEntry[] = [];
  let id: number | null = null;
  let body: string[] = [];

  const flush = (): void => {
    if (id === null) return;
    const entry = buildEntry(id, body);
    if (entry) out.push(entry);
    id = null;
    body = [];
  };

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const func = FUNC_RE.exec(line);
    if (func) {
      flush();
      id = Number(func[1]);
      continue;
    }
    // Any other function boundary closes the current block.
    if (line.startsWith("@")) {
      flush();
      continue;
    }
    if (id === null) continue;
    if (line === "" || line.startsWith(";") || line.startsWith("#")) continue;
    body.push(line);
  }
  flush();
  return out;
}

function buildEntry(id: number, body: readonly string[]): ExplanationEntry | null {
  const returns = body.filter((l) => l.startsWith("RETURNF"));
  if (returns.length === 0) return null;

  // Shape 1: single `RETURNF "<text>"`.
  if (returns.length === 1 && body.length === 1) {
    const m = RETURNF_RE.exec(returns[0]!);
    if (!m) throw new Error(`build-item-explanations: id ${id}: unparsable RETURNF: ${returns[0]}`);
    return { id, text: m[1]! };
  }

  // Shape 2: IF <pred> / RETURNF a / ELSE / RETURNF b / ENDIF.
  if (
    body.length === 5 &&
    body[0]!.startsWith("IF ") &&
    body[2] === "ELSE" &&
    body[4] === "ENDIF"
  ) {
    const ifArm = RETURNF_RE.exec(body[1]!);
    const elseArm = RETURNF_RE.exec(body[3]!);
    if (!ifArm || !elseArm) {
      throw new Error(`build-item-explanations: id ${id}: unparsable conditional arms`);
    }
    return {
      id,
      // The ELSE arm is the unconditional default; the IF arm is gated.
      text: elseArm[1]!,
      conditionalText: ifArm[1]!,
      condition: parseCondition(body[0]!),
    };
  }

  throw new Error(
    `build-item-explanations: id ${id}: unsupported body shape (${body.length} lines):\n  ` +
      body.join("\n  "),
  );
}

type PlayerExplanation = ExplanationEntry & { origin: "erb" | "csv" | "supplement" };

export function playerExplanations(entries: readonly ExplanationEntry[]): Record<string, PlayerExplanation> {
  const byId: Record<string, PlayerExplanation> = {};
  for (const e of entries) {
    // Item.csv / AutoConst_Item: 0 = ローター, 21 = 大鏡. Only move the known
    // misplaced line, never a real mirror description in a different edition.
    const id = e.id === 21 && e.text === "会震动的东西　既是一种虫，也是一种鱼，也是一种农作物，还是一种成人用品" ? 0 : e.id;
    if (byId[id]) throw new Error(`Duplicate item explanation for ${id}`);
    // The doll (497) is defined in Item.als, despite being absent in Item.csv.
    byId[id] = { ...e, id, origin: "erb", text: e.text.replaceAll("\\n", "\n") };
  }
  for (const origin of ["csv", "supplement"] as const) {
    for (const [id, text] of Object.entries(localized[origin])) {
      byId[id] ??= { id: Number(id), text, origin };
    }
  }
  return byId;
}

interface ExplanationBundle {
  generatedAt: string;
  source: string;
  count: number;
  /** id → entry, keyed as string for JSON safety. */
  byId: Record<string, PlayerExplanation>;
}

async function main(): Promise<void> {
  const root = resolveProjectRoot();
  const text = await readErbText(path.join(root, QOL_INFO));
  const entries = parseItemExplanations(text);

  const byId = playerExplanations(entries);

  const bundle: ExplanationBundle = {
    generatedAt: new Date().toISOString(),
    source: QOL_INFO,
    count: Object.keys(byId).length,
    byId,
  };
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(bundle) + "\n", "utf-8");
  const conditional = entries.filter((e) => e.condition !== undefined).length;
  // eslint-disable-next-line no-console
  console.log(
    `build-item-explanations: ${bundle.count} explanations, ${entries.length} from ERB ` +
      `(${conditional} conditional) -> ${outFile}`,
  );
}

// Only run when invoked as a script (the parser is imported by tests).
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exit(1);
  });
}
