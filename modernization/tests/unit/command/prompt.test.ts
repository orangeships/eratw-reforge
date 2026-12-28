/**
 * Phase 7 (Wave 2c) — `prompt.ts` B9 abstraction unit tests.
 *
 * Pins the pure validators (the only real logic): kind-mismatch rejection,
 * disabled/absent-option rejection, ask_yn / pick_one / pick_many happy
 * paths, and the handler-side readers. The spec builders + answer
 * builders are exercised in passing. No ERB dependency — this is runtime
 * infrastructure; the command ports (413/610/615) exercise it end-to-end.
 */
import { describe, it, expect } from "vitest";
import {
  askYn,
  pickOne,
  pickMany,
  yesNoAnswer,
  pickOneAnswer,
  pickManyAnswer,
  resolveAnswer,
  requirePickOne,
  requireYesNo,
  findOption,
} from "../../../runtime/command/prompt.js";

describe("prompt — spec builders", () => {
  it("askYn builds a 2-option yes/no spec (ids 1=yes/0=no, display-only)", () => {
    const spec = askYn("告白する？");
    expect(spec.kind).toBe("ask_yn");
    expect(spec.options).toEqual([
      { id: 1, label: "はい" },
      { id: 0, label: "いいえ" },
    ]);
  });

  it("pickOne / pickMany carry the given options verbatim", () => {
    const opts = [{ id: 1, label: "A" }, { id: 2, label: "B", disabled: true }];
    expect(pickOne("pick", opts).kind).toBe("pick_one");
    expect(pickMany("pick", opts).kind).toBe("pick_many");
    expect(pickOne("pick", opts).options).toBe(opts);
  });
});

describe("prompt — resolveAnswer validation", () => {
  it("ask_yn: yes/no resolve to the boolean", () => {
    const spec = askYn("q");
    expect(resolveAnswer(spec, yesNoAnswer(true))).toEqual({ ok: true, value: true });
    expect(resolveAnswer(spec, yesNoAnswer(false))).toEqual({ ok: true, value: false });
  });

  it("ask_yn: missing answer → not ok", () => {
    expect(resolveAnswer(askYn("q"), undefined)).toEqual({ ok: false });
  });

  it("kind mismatch (pick_one answer to an ask_yn spec) → not ok", () => {
    expect(resolveAnswer(askYn("q"), pickOneAnswer(1))).toEqual({ ok: false });
  });

  it("pick_one: a valid enabled id resolves", () => {
    const spec = pickOne("q", [{ id: 10, label: "x" }, { id: 20, label: "y" }]);
    expect(resolveAnswer(spec, pickOneAnswer(20))).toEqual({ ok: true, value: 20 });
  });

  it("pick_one: a disabled id → not ok", () => {
    const spec = pickOne("q", [{ id: 10, label: "x" }, { id: 20, label: "y", disabled: true }]);
    expect(resolveAnswer(spec, pickOneAnswer(20))).toEqual({ ok: false });
  });

  it("pick_one: an absent id → not ok", () => {
    const spec = pickOne("q", [{ id: 10, label: "x" }]);
    expect(resolveAnswer(spec, pickOneAnswer(99))).toEqual({ ok: false });
  });

  it("pick_one: string ids resolve too", () => {
    const spec = pickOne("q", [{ id: "dish_A", label: "A" }]);
    expect(resolveAnswer(spec, pickOneAnswer("dish_A"))).toEqual({ ok: true, value: "dish_A" });
  });

  it("pick_many: all-valid ids resolve (order preserved, dedup not applied)", () => {
    const spec = pickMany("q", [{ id: 1, label: "a" }, { id: 2, label: "b" }, { id: 3, label: "c" }]);
    expect(resolveAnswer(spec, pickManyAnswer([3, 1]))).toEqual({ ok: true, value: [3, 1] });
  });

  it("pick_many: one disabled id in the batch → whole answer not ok", () => {
    const spec = pickMany("q", [{ id: 1, label: "a" }, { id: 2, label: "b", disabled: true }]);
    expect(resolveAnswer(spec, pickManyAnswer([1, 2]))).toEqual({ ok: false });
  });

  it("pick_many: empty selection resolves to []", () => {
    const spec = pickMany("q", [{ id: 1, label: "a" }]);
    expect(resolveAnswer(spec, pickManyAnswer([]))).toEqual({ ok: true, value: [] });
  });
});

describe("prompt — handler-side readers", () => {
  it("requirePickOne returns the id or null", () => {
    const spec = pickOne("q", [{ id: 7, label: "x" }]);
    expect(requirePickOne(spec, pickOneAnswer(7))).toBe(7);
    expect(requirePickOne(spec, pickOneAnswer(8))).toBeNull();
    expect(requirePickOne(spec, undefined)).toBeNull();
  });

  it("requireYesNo returns the boolean or null", () => {
    expect(requireYesNo(yesNoAnswer(true))).toBe(true);
    expect(requireYesNo(yesNoAnswer(false))).toBe(false);
    expect(requireYesNo(pickOneAnswer(1))).toBeNull();
    expect(requireYesNo(undefined)).toBeNull();
  });

  it("findOption skips disabled options", () => {
    const spec = pickOne("q", [{ id: 1, label: "a" }, { id: 2, label: "b", disabled: true }]);
    expect(findOption(spec, 1)?.label).toBe("a");
    expect(findOption(spec, 2)).toBeUndefined();
    expect(findOption(spec, 9)).toBeUndefined();
  });
});
