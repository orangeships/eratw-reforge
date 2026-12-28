/**
 * Phase 6.1 — substitute.test.ts.
 *
 * The substitute module is the **callee-side-only** parse-time pass.
 * The three caller-side `%CALLNAME:*%` tokens (`MASTER` / `PLAYER` / `0`)
 * are intentionally left verbatim here — the runtime
 * `runtime/kojo/text-renderer.ts::substituteKojoCallNames` resolves them
 * against live `state.master.callName`. This split lets the bundle be
 * built without bundling the player's per-save name.
 */

import { describe, it, expect } from "vitest";
import { substitute, DEFAULT_CONTEXT } from "../../../importer/kojo/substitute.js";

describe("substitute (callee-side)", () => {
  it("leaves %CALLNAME:MASTER% verbatim — runtime resolves caller", () => {
    expect(substitute("你好，%CALLNAME:MASTER%。", DEFAULT_CONTEXT)).toBe("你好，%CALLNAME:MASTER%。");
  });

  it("leaves %CALLNAME:PLAYER% verbatim — runtime resolves caller", () => {
    expect(substitute("你可算来了，%CALLNAME:PLAYER%。", DEFAULT_CONTEXT)).toBe(
      "你可算来了，%CALLNAME:PLAYER%。",
    );
  });

  it("leaves %CALLNAME:0% verbatim — runtime resolves caller", () => {
    expect(substitute("对着 %CALLNAME:0% 点了点头。", DEFAULT_CONTEXT)).toBe(
      "对着 %CALLNAME:0% 点了点头。",
    );
  });

  it("ignores callerName on the context (deprecated field, caller resolves at runtime)", () => {
    // The field is kept for type compatibility but the parse-time pass no
    // longer applies it. Callee-side tokens still resolve.
    const out = substitute(
      "%CALLNAME:MASTER% 看到 %CALLNAME:TARGET% 在笑。",
      { callerName: "魔理沙", calleeName: "咲夜", calleeCharaNum: 16 },
    );
    expect(out).toBe("%CALLNAME:MASTER% 看到 咲夜 在笑。");
  });

  it("replaces %CALLNAME:TARGET% with callee name", () => {
    expect(substitute("%CALLNAME:TARGET% 听见了。", DEFAULT_CONTEXT)).toBe("灵梦 听见了。");
  });

  it("replaces numeric %CALLNAME:NN% with callee name", () => {
    expect(substitute("嗯，%CALLNAME:1% 点头了。", DEFAULT_CONTEXT)).toBe("嗯，灵梦 点头了。");
  });

  it("substitutes multiple callee tokens in one line", () => {
    expect(
      substitute("看见 %CALLNAME:TARGET% 与 %CALLNAME:1% 在喝茶。", DEFAULT_CONTEXT),
    ).toBe("看见 灵梦 与 灵梦 在喝茶。");
  });

  it("wraps unknown %X% tokens in brackets rather than crashing", () => {
    expect(substitute("STR=%STR:3000%", DEFAULT_CONTEXT)).toBe("STR=[STR:3000]");
  });

  it("preserves state-backed anatomy formatters for the runtime renderer", () => {
    expect(substitute(
      "%TINKO(PLAYER)%/%SLIT(TARGET)%/%OPPAI_DESCRIPTION(TARGET)%/%NIPPLE_DESCRIPTION(TARGET)%",
      DEFAULT_CONTEXT,
    )).toBe("%TINKO(PLAYER)%/%SLIT(TARGET)%/%OPPAI_DESCRIPTION(TARGET)%/%NIPPLE_DESCRIPTION(TARGET)%");
  });

  it("returns input unchanged when no tokens present", () => {
    expect(substitute("普通的字符串", DEFAULT_CONTEXT)).toBe("普通的字符串");
  });
});
