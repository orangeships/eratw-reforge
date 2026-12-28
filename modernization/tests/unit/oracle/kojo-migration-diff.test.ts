import { describe, expect, it } from "vitest";
import { diffKojoMigrationCase, stripKojoOracleChoiceButtons } from "../../../oracle/kojo-migration-diff.js";
import type { KojoOracleResult } from "../../../oracle/kojo-batch-protocol.js";

const oracle: KojoOracleResult = {
  id: "case-1",
  status: "completed",
  dispatcherReturn: 1,
  rngSeed: 1,
  targetCharaNum: 10,
  variantCode: "1",
  category: "COMMAND",
  timing: 300,
  lines: ["公共地文", "萃香说话", "第二行"],
  watches: [{ scope: "TARGET", namespace: "BASE", id: 10, before: 0, after: 500 }],
};

describe("kojo migration differential", () => {
  it("removes Emuera PRINTBUTTON controls from the dialogue stream", () => {
    expect(stripKojoOracleChoiceButtons([
      "[记得]",
      "[不记得]后续台词",
      "普通[正文]",
    ])).toEqual(["后续台词", "普通[正文]"]);
  });

  it("accepts a valid authored subsequence with exact effects", () => {
    const result = diffKojoMigrationCase(oracle, [{
      seed: 9,
      status: "resolved",
      dispatcherReturn: 1,
      lines: ["萃香说话", "第二行"],
      watches: [{ scope: "TARGET", namespace: "BASE", id: 10, before: 0, after: 500 }],
    }]);
    expect(result).toMatchObject({
      matched: true,
      textMatch: "ordered-subsequence",
      matchingModernSeed: 9,
      dispatcherReturnMatch: true,
    });
  });

  it("fails a text match when the committed effect differs", () => {
    const result = diffKojoMigrationCase(oracle, [{
      seed: 9,
      status: "resolved",
      dispatcherReturn: 1,
      lines: ["萃香说话", "第二行"],
      watches: [{ scope: "TARGET", namespace: "BASE", id: 10, before: 0, after: 499 }],
    }]);
    expect(result.matched).toBe(false);
    expect(result.watchMismatches[0]).toContain("oracle=0->500 modern=0->499");
  });

  it("fails matching text and effects when the dispatcher return differs", () => {
    const result = diffKojoMigrationCase(oracle, [{
      seed: 9,
      status: "resolved",
      dispatcherReturn: 0,
      lines: ["萃香说话", "第二行"],
      watches: [{ scope: "TARGET", namespace: "BASE", id: 10, before: 0, after: 500 }],
    }]);
    expect(result).toMatchObject({
      matched: false,
      dispatcherReturnMatch: false,
      oracleDispatcherReturn: 1,
      modernDispatcherReturn: 0,
    });
    expect(result.diagnostics).toContain("dispatcher return: oracle=1 modern=0");
  });

  it("does not accept missing modern dialogue as a subsequence of Oracle text", () => {
    const result = diffKojoMigrationCase(oracle, [{
      seed: 9,
      status: "resolved",
      dispatcherReturn: 1,
      lines: [],
      watches: [{ scope: "TARGET", namespace: "BASE", id: 10, before: 0, after: 500 }],
    }]);
    expect(result).toMatchObject({ matched: false, textMatch: "none" });
  });

  it("prefers a supported subsequence over an exact candidate with semantic errors", () => {
    const result = diffKojoMigrationCase(oracle, [
      {
        seed: 1,
        status: "resolved",
        dispatcherReturn: 0,
        lines: oracle.lines,
        watches: [{ scope: "TARGET", namespace: "BASE", id: 10, before: 0, after: 499 }],
      },
      {
        seed: 2,
        status: "resolved",
        dispatcherReturn: 1,
        lines: ["萃香说话", "第二行"],
        watches: [{ scope: "TARGET", namespace: "BASE", id: 10, before: 0, after: 500 }],
      },
    ]);
    expect(result).toMatchObject({
      matched: true,
      textMatch: "ordered-subsequence",
      matchingModernSeed: 2,
    });
  });
});
