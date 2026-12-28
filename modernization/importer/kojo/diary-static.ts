import { parseKojoValue, type ScopedKojoSymbols } from "./parser.js";
import type { KojoNode } from "./parser-types.js";
import { extractFuncs, type ExtractedFunc } from "./extractor.js";

/**
 * The compact DIARY template has two dispatches. AFTERTRAIN already runs
 * the numbered HAPPEN checks, so keep its page bound and leave that one
 * exact loop to the runtime. Lower the TEXT dispatch to a closed list of
 * same-file page bodies. Some translated templates omit their own infix at
 * the call site, e.g. K1. Never borrow a page from a different variant.
 */
export function prepareDiaryFunction(
  fn: ExtractedFunc, source: string, symbols: ScopedKojoSymbols,
): ExtractedFunc {
  if (fn.name === "@DIARY_BEFORE_CHECK_K30") {
    // Two local forward jumps each skip exactly one IF block when
    // a chapter has already been written or explicitly suppressed.
    const body = fn.body.slice();
    for (const label of ["THROUGH_K", "THROUGH_V"]) {
      const i = body.indexOf("GOTO " + label);
      const end = body.indexOf("$" + label);
      if (i <= 0 || !body[i - 1]?.startsWith("SIF ") || end <= i || body[end - 1] !== "ENDIF") continue;
      body[i - 1] = "IF !(" + body[i - 1]!.slice(4) + ")";
      body[end] = "ENDIF";
      body.splice(i, 1);
    }
    return { ...fn, body };
  }
  if (/^@DIARY(?:_ORTHODOX)?_(?:BEFORE_CHECK|AFTER_CHECK|TEXT)_K49$/.test(fn.name)) {
    // These are declared inside their respective functions. Never bind
    // the signature's PAGENUM/MODE/PAGECOUNT or an unrelated global.
    return { ...fn, body: fn.body.map(line =>
      /^#DIM\s+(?:SATORI_PANTSFLAG|SATORI_FIRSTDAY|LAST_LOVEPOINT|NOTOUCH_DAY|DFLAG|自慰发生阈值)$/.test(line)
        ? line + " = 0" : line) };
  }
  const match = /^@DIARY(.*?)_(BEFORE_CHECK|TEXT)_K(\d+)$/i.exec(fn.name);
  if (!match) return fn;
  const [, infix, kind, subject] = match;
  const owner = Number(subject);
  if (kind === "BEFORE_CHECK") {
    const compact = fn.body.map(s => s.replace(/\s/g, ""));
    const bound = /^MAX_DIARY_PAGE:CHARA:0=(\d+)$/.exec(compact[2] ?? "");
    const chara = /^CHARA=(.+)$/.exec(compact[1] ?? "");
    if (compact[0] !== "#DIMCHARA" || !chara || !bound) return fn;
    const id = parseKojoValue(chara[1]!, symbols);
    if (id?.kind !== "number" || id.value !== owner) return fn;
    const call = compact[5]?.replace("DIARY" + infix + "_K", "DIARY_K");
    if (call !== "TRYCALLFORMDIARY_K{CHARA}_{LOCAL}_HAPPEN") return fn;
    const loop = [
      "FORLOCAL,1,MAX_DIARY_PAGE:CHARA:0+1", "RESULT=0", compact[5], "IFRESULT",
      "IF!DIARY:CHARA:LOCAL||RESULT:2", "DIARY:CHARA:LOCAL=RESULT:1", "SIFRESULT:1==3",
      "CALLCHARA_DIARY_PAGESETTING(CHARA,LOCAL)", "ENDIF", "ENDIF", "NEXT",
    ];
    if (compact.length !== loop.length + 3 || loop.some((s, i) => s !== compact[i + 3])) return fn;
    return { ...fn, body: [`MAX_DIARY_PAGE:${owner}:0 = ${bound[1]}`] };
  }
  if (owner === 83) return { ...fn, body: fn.body.map(line =>
    line.replace(/%M_KOJO_K83_漢数字変換\(PAGECOUNT\)%/g, "%DIARY_KANJI(PAGECOUNT)%")
      .replace(/^CALL M_KOJO_K83_適当日期設定\(PAGECOUNT\)$/, "PRINTFORML %DIARY_SYMBOL_DATE(PAGECOUNT)%")) };
  const call = /^CALLFORM\s+DIARY(.*?)_K(\d+)_\{PAGENUM\}$/i.exec(fn.body.at(-1) ?? "");
  if (!call || call[2] !== subject || (call[1] && call[1] !== infix)) return fn;
  const prefix = `@DIARY${infix}_K${subject}_`;
  const pages = new Map<number, string[]>();
  const functions = extractFuncs(source);
  const exact = functions.some(f => f.name.startsWith(prefix) && /^\d+$/.test(f.name.slice(prefix.length)));
  const names = exact ? prefix : `@DIARY${call[1]}_K${subject}_`;
  for (const page of functions) {
    if (!page.name.startsWith(names)) continue;
    const suffix = page.name.slice(names.length);
    if (!/^\d{1,3}$/.test(suffix)) continue;
    const number = Number(suffix);
    // Several template pages contain only an empty PRINTFORML.
    // Do not turn their decorative heading into a readable chapter.
    if (number < 1 || number > 100 || pages.has(number) ||
        !page.body.some(line => !/^PRINT(?:FORM)?[DLW]*\s*$/.test(line))) continue;
    pages.set(number, page.body);
  }
  if (!pages.size) return { ...fn, body: [] };
  const header = fn.body.slice(0, -1).map(line => {
    if (/^CALL M_KOJO_(?:破空自制_K14|K70)_適当日期設定\(PAGECOUNT\)$/.test(line)) {
      return "PRINTFORML %DIARY_SYMBOL_DATE(PAGECOUNT)%";
    }
    return line.replace(/%M_KOJO_(?:破空自制_K14|K70)_漢数字変換\(PAGECOUNT\)%/g, "%DIARY_KANJI(PAGECOUNT)%");
  });
  const body = header.filter(s => s.startsWith("#"));
  body.push(`IF GROUPMATCH(PAGENUM, ${[...pages.keys()].join(", ")})`,
    ...header.filter(s => !s.startsWith("#")), "SELECTCASE PAGENUM");
  for (const [n, lines] of pages) body.push(`CASE ${n}`, ...lines);
  body.push("ENDSELECT", "ENDIF");
  return { ...fn, body };
}

/**
 * Source-backed static lowering for the one diary helper that lives outside
 * personal kojo files.  The helper's upstream loop is implemented by the
 * deterministic runtime's `pickPageSetting`; no VM or arbitrary CALL bridge
 * is involved.
 */
export function resolveDiaryStaticCall(
  functionName: string,
  args: readonly string[],
  line: number,
  symbols: ScopedKojoSymbols,
): KojoNode | null {
  if (functionName.toUpperCase() !== "CHARA_DIARY_PAGESETTING") return null;
  if (args.length !== 2) return null;
  const chara = parseKojoValue(args[0]!, symbols);
  const page = parseKojoValue(args[1]!, symbols);
  if (!chara || !page) return null;
  return { type: "diary-page-setting", chara, page, line };
}
