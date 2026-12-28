import type { ExtractedFunc } from "./extractor.js";

/** 4.980 K68 南风天's local character-art dispatcher changes the native
 * console's font and redraw state around one TRYCCALLFORM. The reader owns
 * those presentation details. Only specialize the unchanged dispatcher for
 * a literal suffix owned by the same file, never execute dynamic ERB. */
const dispatcher = [
  "SIF CFLAG:68:1341!=1", "RETURN", "LOCAL:0 = CURRENTREDRAW()",
  "LOCALS:0 = %GETFONT()%", "LOCAL:1 = GETBGCOLOR()", 'SETFONT "Saitamaar"',
  "REDRAW 0", "TRYCCALLFORM yuka_%ARGS%", "CATCH", "PRINTFORMDL 未找到 yuka_%ARGS%",
  "ENDCATCH", "SIF ARG", "WAIT", "SETBGCOLOR LOCAL:1", "SETFONT LOCALS:0", "REDRAW LOCAL:0",
];

export function specializeYuukaArt(
  fn: ExtractedFunc,
  args: readonly string[],
  find: (name: string) => readonly ExtractedFunc[] | null,
): ExtractedFunc | null {
  const suffix = /^"([\p{L}\p{N}_]{1,64})"$/u.exec(args[0]?.trim() ?? "")?.[1];
  if (!suffix || args.length > 2 || fn.signature !== "@yuka_AA(ARGS,ARG = 1)" ||
      fn.body.length !== dispatcher.length || !fn.body.every((line, i) => line === dispatcher[i])) return null;
  const key = "yuka_" + suffix;
  const matches = find(key);
  if (!matches || matches.length > 1) return null;
  const art = matches[0];
  // A replacement function that tries to run game logic needs review.
  if (art && (!art.body.length || !art.body.every(line => /^(?:PRINTD?L\s.*|RETURN 1)$/u.test(line)))) return null;
  // Preserve the original CATCH when a literal has no definition, e.g.
  // 玩闹. The only similarly named entry in 4.980 is 玩闹1.
  const target = art ? "CALL " + key : dispatcher[9]!;
  return {
    ...fn, body: [dispatcher[0]!, dispatcher[1]!, target],
    sourceLines: fn.sourceLines && [fn.sourceLines[0]!, fn.sourceLines[1]!, fn.sourceLines[art ? 7 : 9]!],
  };
}
