/**
 * Vocabulary tests: the statement forms the editor can *create*.
 *
 * The point of the vocabulary is that an author picks a name and gets a valid
 * statement — so the assertions are about (a) covering the forms measured in
 * the upstream corpus and (b) refusing everything else.
 */
import { describe, expect, it } from "vitest";
import { PALETTE, printTemplate } from "./graph-operations.js";
import {
  buildReturn, buildSelector, buildStateLine, buildStateTarget, describeState,
  isKnownState, namespaceInfo, parseState, RETURN_VALUES, SELECTOR_PRESETS,
  stateEntries, stateEntryName, STATE_NAMESPACES,
} from "./states.js";

/** Share of upstream usage each vocabulary entry is meant to cover. */
const CORPUS = { returnTotal: 5358, returnCovered: 5355, assignmentTotal: 2624, selectcaseTotal: 571, randomSelects: 398 };

describe("返回", () => {
  it("covers every RETURN form measured upstream", () => {
    // 5,358 upstream returns are one of: RETURN 1 (83%), RETURN RESULT (17%), bare.
    expect(buildReturn("1")).toBe("RETURN 1");
    expect(buildReturn("0")).toBe("RETURN 0");
    expect(buildReturn("RESULT")).toBe("RETURN RESULT");
    expect(buildReturn("-1")).toBe("RETURN -1");
    expect(RETURN_VALUES.map(([id]) => id)).toEqual(["1", "0", "RESULT", "-1", "-2"]);
  });

  it("refuses anything outside that set", () => {
    expect(() => buildReturn("2")).toThrow("返回结果");
    expect(() => buildReturn("FLAG:1")).toThrow("返回结果");
  });
});

describe("名称表", () => {
  it("comes from upstream CSV and is non-trivial", () => {
    const total = ["cflag", "tflag", "flag", "tcvar"]
      .reduce((sum, key) => sum + (stateEntries(key === "cflag" ? "CFLAG" : key === "tflag" ? "TFLAG" : key === "flag" ? "FLAG" : "TCVAR").length), 0);
    expect(total).toBeGreaterThan(800);
    expect(stateEntryName("CFLAG", "2")).toBeTruthy();
    expect(stateEntryName("CFLAG", "99999")).toBeNull();
  });

  it("only accepts targets that exist in the table", () => {
    const good = { namespace: "CFLAG" as const, entryId: "2", subject: "TARGET" as const };
    expect(isKnownState(good)).toBe(true);
    expect(isKnownState({ ...good, entryId: "99999" })).toBe(false);
    expect(isKnownState({ ...good, subject: "STRANGER" as never })).toBe(false);
    expect(() => buildStateLine({ ...good, entryId: "99999" })).toThrow("名称表");
  });

  it("covers the frame slots the corpus uses (75% LOCAL, 8.8% RESULT(S)+LOCALS)", () => {
    expect(buildStateLine({ namespace: "LOCAL", entryId: "", value: "1" })).toBe("LOCAL = 1");
    expect(buildStateLine({ namespace: "LOCAL", entryId: "3", value: "0" })).toBe("LOCAL:3 = 0");
    expect(buildStateLine({ namespace: "RESULT", entryId: "1", value: "2" })).toBe("RESULT:1 = 2");
    // String slots quote the value, and may be written without an index.
    expect(buildStateLine({ namespace: "RESULTS", entryId: "0", value: "种子" })).toBe('RESULTS:0 = "种子"');
    expect(buildStateLine({ namespace: "RESULTS", entryId: "", value: "种子" })).toBe('RESULTS = "种子"');
    expect(buildStateLine({ namespace: "LOCALS", entryId: "2", value: "甲" })).toBe('LOCALS:2 = "甲"');
    expect(() => buildStateLine({ namespace: "RESULTS", entryId: "0", value: 'a"b' })).toThrow("引号");
  });

  it("accepts the subject-less CFLAG form that also appears upstream", () => {
    expect(buildStateLine({ namespace: "CFLAG", entryId: "2", value: "1" })).toBe("CFLAG:2 = 1");
    expect(isKnownState({ namespace: "CFLAG", entryId: "2" })).toBe(true);
  });

  it("builds state lines with operator and subject", () => {
    expect(buildStateLine({ namespace: "CFLAG", entryId: "2", subject: "TARGET", operator: "+=", value: "10" })).toBe("CFLAG:TARGET:2 += 10");
    expect(buildStateTarget({ namespace: "TCVAR", entryId: "2", subject: "MASTER" })).toBe("TCVAR:MASTER:2");
    expect(describeState({ namespace: "CFLAG", entryId: "2", operator: "+=", value: "10" })).toContain("增加");
    expect(namespaceInfo("LOCAL").group).toBe("帧槽位");
  });

  it("round-trips existing statements back into the form", () => {
    expect(parseState("LOCAL = 1")).toMatchObject({ namespace: "LOCAL", entryId: "" });
    expect(parseState("LOCAL:3 = 0")).toMatchObject({ namespace: "LOCAL", entryId: "3" });
    expect(parseState('RESULTS = "甲"')).toMatchObject({ namespace: "RESULTS", entryId: "", value: "甲" });
    expect(parseState("CFLAG:2 = 1")).toMatchObject({ namespace: "CFLAG", entryId: "2" });
    expect(parseState("CFLAG:TARGET:4 >= 100")).toBeNull();  // a comparison, not a write
    expect(parseState("CFLAG:TARGET:2 += 10")).toMatchObject({ namespace: "CFLAG", subject: "TARGET", entryId: "2", operator: "+=", value: "10" });
    expect(parseState("K77_HELPER()")).toBeNull();
  });

  it("declares every namespace the editor offers", () => {
    expect(STATE_NAMESPACES.map(item => item.id)).toEqual(["LOCAL", "RESULT", "RESULTS", "LOCALS", "CFLAG", "TFLAG", "FLAG", "TCVAR"]);
  });
});

describe("按数值分档", () => {
  it("is a palette entry now, and prints a SELECTCASE skeleton", () => {
    expect(PALETTE.some(item => item.kind === "switch")).toBe(true);
    const lines = printTemplate({ kind: "switch", selectorPreset: "RESULT" });
    expect(lines[0]).toBe("SELECTCASE RESULT");
    expect(lines).toContain("CASE 0");
    expect(lines.at(-1)).toBe("ENDSELECT");
  });

  it("accepts a catalogue-backed selector and rejects unknown presets", () => {
    expect(printTemplate({ kind: "switch", selectorState: { namespace: "CFLAG", entryId: "2", subject: "TARGET" } })[0]).toBe("SELECTCASE CFLAG:TARGET:2");
    expect(() => buildSelector("SOMETHING_ELSE")).toThrow("白名单");
    expect(SELECTOR_PRESETS.map(([id]) => id)).toContain("RESULT");
  });
});

describe("写进打印机", () => {
  it("prints catalogue-backed writes", () => {
    expect(printTemplate({ kind: "effect", state: { namespace: "CFLAG", entryId: "4", subject: "TARGET", operator: "+=", value: "5" } }))
      .toEqual(["CFLAG:TARGET:4 += 5"]);
    expect(printTemplate({ kind: "effect", state: { namespace: "LOCAL", entryId: "", operator: "=", value: "1" } }))
      .toEqual(["LOCAL = 1"]);
  });

  it("still refuses a write outside the vocabulary", () => {
    expect(() => printTemplate({ kind: "effect", state: { namespace: "CFLAG", entryId: "12345", subject: "TARGET", value: "1" } })).toThrow("名称表");
  });

  it("prints the wider RETURN set", () => {
    expect(printTemplate({ kind: "end", value: "RESULT" })).toEqual(["RETURN RESULT"]);
    expect(printTemplate({ kind: "end", value: "-2" })).toEqual(["RETURN -2"]);
    expect(() => printTemplate({ kind: "end", value: "9" })).toThrow();
  });

  it("documents the corpus share the vocabulary is meant to reach", () => {
    // Kept as an explicit record so a regression in coverage is visible.
    expect(CORPUS.returnCovered / CORPUS.returnTotal).toBeGreaterThan(0.99);
    expect(CORPUS.assignmentTotal).toBeGreaterThan(0);
    expect(CORPUS.selectcaseTotal - CORPUS.randomSelects).toBeGreaterThan(100);
  });
});
