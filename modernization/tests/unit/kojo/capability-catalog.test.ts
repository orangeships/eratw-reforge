import { describe, expect, it } from "vitest";
import { catalogKojoSourceCapabilities } from "../../../importer/kojo/capability-catalog.js";

describe("kojo capability catalog", () => {
  it("classifies authored syntax, state, calls, formatters, and pauses", () => {
    const capabilities = catalogKojoSourceCapabilities([
      "IF STRCOUNT(CSTR:TARGET:履歴, \"x\") > 0",
      "  CALLFORM SHARED_{LOCAL}()",
      "  PRINTFORM %PANTSNAME(EQUIP:TARGET:下半身内衣２, TARGET, 描写有)%",
      "  CFLAG:TARGET:好感度 += 1",
      "  INPUTS",
      "ENDIF",
    ]);

    expect(capabilities).toEqual(expect.arrayContaining([
      { family: "syntax", name: "IF" },
      { family: "expression", name: "STRCOUNT" },
      { family: "state-read", name: "CFLAG" },
      { family: "state-write", name: "CFLAG" },
      { family: "call", name: "CALLFORM" },
      { family: "formatter", name: "PANTSNAME" },
      { family: "pause", name: "INPUTS" },
    ]));
  });

  it("excludes disabled SKIP blocks from the source inventory", () => {
    const capabilities = catalogKojoSourceCapabilities([
      "[SKIPSTART]",
      "CALLFORM DISABLED()",
      "WAIT",
      "[SKIPEND]",
      "IF TALENT:TARGET:恋慕",
    ]);

    expect(capabilities).not.toContainEqual({ family: "call", name: "CALLFORM" });
    expect(capabilities).not.toContainEqual({ family: "pause", name: "WAIT" });
    expect(capabilities).toContainEqual({ family: "syntax", name: "IF" });
  });
});
