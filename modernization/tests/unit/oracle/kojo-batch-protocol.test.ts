import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { generateKojoBatchErb } from "../../../oracle/kojo-batch-erb.js";
import { assertKojoOracleProjectRoot } from "../../../oracle/run-kojo-batch-oracle.js";
import {
  assertKojoOracleCases,
  parseKojoBatchResults,
  type KojoOracleCase,
} from "../../../oracle/kojo-batch-protocol.js";

const fixture: KojoOracleCase = {
  id: "k10-com300-base",
  targetCharaNum: 10,
  variantCode: "1",
  category: "COMMAND",
  timing: 300,
  args: [],
  rngSeed: 123,
  state: [{ scope: "TARGET", namespace: "TALENT", id: 3, value: 1 }],
  watch: [{ scope: "TARGET", namespace: "BASE", id: 10 }],
};

describe("kojo batch oracle protocol", () => {
  it("parses provenance, glyph-separated text, and watched effects", () => {
    const raw = [
      "KOJO_BATCH|1",
      "CASE|k10-com300-base|completed|1|123|10|1|COMMAND|300",
      "TEXT|萃<P>香<P>说<P>话<H>1<NL>第<P>二<P>行",
      "WATCH|TARGET|BASE|10|0|500",
      "ENDCASE",
      "KOJO_BATCH_END",
      "",
    ].join("#");

    expect(parseKojoBatchResults(raw)).toEqual([{
      id: "k10-com300-base",
      status: "completed",
      dispatcherReturn: 1,
      rngSeed: 123,
      targetCharaNum: 10,
      variantCode: "1",
      category: "COMMAND",
      timing: 300,
      lines: ["萃香说话#1", "第二行"],
      watches: [{ scope: "TARGET", namespace: "BASE", id: 10, before: 0, after: 500 }],
    }]);
  });

  it("generates an autonomous real-dispatch runner", () => {
    const erb = generateKojoBatchErb([fixture]);
    expect(erb).toContain("@SYSTEM_TITLE");
    expect(erb).toContain('CALL KOJO_MESSAGE_SEND("COMMAND", 300, TARGET');
    expect(erb).toContain("DOUBLE_MESSAGE_BLOCKED:TARGET = 1");
    expect(erb).toContain("FLOWINPUT 0, 0, 1, 1");
    expect(erb).toContain("ORACLE_FORCED_INPUT = 0");
    expect(erb).toContain("ORACLE_FORCED_INPUTS '= \"0\"");
    expect(erb).toContain("SAVETEXT ORACLE_BATCH_BUF, 9988, 1, 1");
    expect(erb).toContain('SAVETEXT "k10-com300-base", 9987, 1, 1');
    expect(erb).toContain("FORCE_QUIT");
  });

  it("renders only explicitly declared CSTR fixture state", () => {
    const erb = generateKojoBatchErb([{
      ...fixture,
      stringState: [{ scope: "TARGET", namespace: "CSTR", key: "history", value: "vibrator" }],
    }]);
    expect(erb).toContain('CSTR:TARGET:history \'= "vibrator"');
    expect(() => assertKojoOracleCases([{
      ...fixture,
      stringState: [{ scope: "GLOBAL", namespace: "CSTR", key: "history", value: "" }],
    } as unknown as KojoOracleCase])).toThrow(/MASTER or TARGET/);
  });

  it("initializes characters once and resets mutable state between batch cases", () => {
    const erb = generateKojoBatchErb([
      fixture,
      { ...fixture, id: "k10-com300-second", rngSeed: 456 },
    ]);
    expect(erb.match(/^RESETDATA$/gm)).toHaveLength(1);
    expect(erb.match(/^ADDCHARA 10$/gm)).toHaveLength(1);
    expect(erb.match(/^ADDCHARA /gm)).toHaveLength(11);
    expect(erb).toContain("TARGET = 10");
    expect(erb.match(/^VARSET FLAG, 0$/gm)).toHaveLength(2);
    expect(erb.match(/^CSTR:TARGET:0 '= ""$/gm)).toHaveLength(2);
    expect(erb.match(/^CSTR:TARGET:1 '= ""$/gm)).toHaveLength(2);
    expect(erb.match(/^CLEARLINE LINECOUNT$/gm)).toHaveLength(2);
    expect(erb.match(/^RANDOMIZE /gm)).toHaveLength(2);
  });

  it("rejects a truncated result without the batch terminator", () => {
    const raw = [
      "KOJO_BATCH|1",
      "CASE|k10-com300-base|completed|1|123|10|1|COMMAND|300",
      "TEXT|萃香说话",
      "WATCH|TARGET|BASE|10|0|500",
      "ENDCASE",
      "",
    ].join("#");
    expect(() => parseKojoBatchResults(raw)).toThrow(/missing KOJO_BATCH_END/);
  });

  it("confines destructive project synchronization to the repository temp root", () => {
    const repoRoot = resolve("oracle-test-repo");
    expect(() => assertKojoOracleProjectRoot(
      repoRoot,
      resolve(repoRoot, ".tmp-tools", "oracle-project"),
    )).not.toThrow();
    expect(() => assertKojoOracleProjectRoot(repoRoot, resolve(repoRoot, "unsafe-project")))
      .toThrow(/must be inside/);
  });

  it("rejects unsafe fixture identifiers and scope/namespace mismatches", () => {
    expect(() => assertKojoOracleCases([{ ...fixture, id: "bad#id" }])).toThrow(/protocol delimiters/);
    expect(() => assertKojoOracleCases([{
      ...fixture,
      state: [{ scope: "GLOBAL", namespace: "BASE", id: 0, value: 1 }],
    }])).toThrow(/GLOBAL only supports/);
  });
});
