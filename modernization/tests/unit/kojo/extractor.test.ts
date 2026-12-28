/**
 * Phase 6.1 — extractor.test.ts
 *
 * The extractor scans an ERB text for `^@FUNC` declarations and returns
 * a list of `{name, declLine, body: string[]}`. The body is the raw
 * pre-@function text (with leading `;` comments trimmed, blank lines
 * dropped).
 *
 * Pin: 霊夢's `M_KOJO_MESSAGE_COM_K1_309_1` body is verifiable against
 * a snapshot — we know it ends at `RETURN 1` / next `@` / EOF.
 */

import { describe, it, expect } from "vitest";
import { extractFuncs } from "../../../importer/kojo/extractor.js";

describe("extractFuncs", () => {
  it("returns empty array for text with no @-func", () => {
    expect(extractFuncs("")).toEqual([]);
    expect(extractFuncs("; just a comment\nPRINTFORML nothing\n")).toEqual([]);
  });

  it("extracts a single top-level @-func", () => {
    const erb = `; header
@M_KOJO_MESSAGE_COM_K1_309_1
PRINTFORML 「……」
RETURN 1
`;
    const out = extractFuncs(erb);
    expect(out).toHaveLength(1);
    expect(out[0]!.name).toBe("@M_KOJO_MESSAGE_COM_K1_309_1");
    expect(out[0]!.declLine).toBe(2);
    expect(out[0]!.body.length).toBeGreaterThan(0);
    expect(out[0]!.body.some((l) => l.includes("PRINTFORML"))).toBe(true);
  });

  it("extracts multiple @-funcs and stops at each next @", () => {
    const erb = `@FUNC_A
line1
@FUNC_B
line2
`;
    const out = extractFuncs(erb);
    expect(out).toHaveLength(2);
    expect(out[0]!.name).toBe("@FUNC_A");
    expect(out[0]!.body).toContain("line1");
    expect(out[1]!.name).toBe("@FUNC_B");
    expect(out[1]!.body).toContain("line2");
  });

  it("captures the real 霊夢 300_1 dispatch body shape", () => {
    // Snippet taken from 霊夢's M_KOJO_MESSAGE_COM_K1_300_1 (cmd 300 = 会話).
    const erb = `@M_KOJO_MESSAGE_COM_K1_300
;指令共通メッセージ(TRAIN_MESSAGE)
CALL M_KOJO_MESSAGE_COM_K1_300_1
RETURN RESULT

@M_KOJO_MESSAGE_COM_K1_300_1
;-------------------------------------------------
LOCAL = 1
IF LOCAL && !FLAG:時間停止
	IF TALENT:恋人
		PRINTFORMD 灵梦因为%CALLNAME:MASTER%的话
		RETURN 1
	ELSEIF TALENT:恋慕
		PRINTFORML 「呼呜～」
	ENDIF
ENDIF
`;
    const out = extractFuncs(erb);
    const inner = out.find((f) => f.name === "@M_KOJO_MESSAGE_COM_K1_300_1")!;
    expect(inner).toBeDefined();
    expect(inner.body.some((l) => /TALENT:恋人/.test(l))).toBe(true);
    expect(inner.body.some((l) => /PRINTFORMD/.test(l))).toBe(true);
  });
});
