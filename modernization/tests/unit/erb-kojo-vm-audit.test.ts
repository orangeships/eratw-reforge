import { describe, expect, it } from "vitest";
import { analyzeErbText } from "../../scripts/audit-erb-kojo-vm.js";

describe("ERB KojoVM dialect audit", () => {
  it("indexes direct, dynamic, and commented calls without treating the audit as an executor", () => {
    const audit = analyzeErbText("sample.ERB", `
@ROOT(ARG)
#LOCALSIZE 2
CALL HELPER
TRYCALLFORM M_KOJO_K{NO:ARG}_{CFLAG:ARG:口上セレクタ}
; CALL SKIPPED
COLORMESSAGE 色
@HELPER
RETURNF ARG
`);

    expect(audit.functions.map((entry) => entry.name)).toEqual(["ROOT", "HELPER"]);
    expect(audit.functions[0]?.calls).toEqual([
      expect.objectContaining({ operation: "CALL", target: "HELPER", dynamic: false, location: { file: "sample.ERB", line: 4 } }),
      expect.objectContaining({ operation: "TRYCALLFORM", target: "M_KOJO_K{NO:ARG}_{CFLAG:ARG:口上セレクタ}", dynamic: true, location: { file: "sample.ERB", line: 5 } }),
    ]);
    expect(audit.functions[0]?.variableNamespaces.get("ARG")).toBe(2);
    expect(audit.functions[0]?.variableNamespaces.get("CFLAG")).toBe(1);
    expect(audit.directives.get("LOCALSIZE")).toBe(1);
    expect(audit.hostCandidates.get("COLORMESSAGE")).toBe(1);
  });

  it("records dispatcher call sites even when they are nested in a normal call expression", () => {
    const audit = analyzeErbText("dispatcher.ERB", `
@EVENT_END
CALL KOJO_MESSAGE_SEND("EVENT", 0, TARGET)
`);
    expect(audit.dispatcherEntrypoints).toEqual([{ file: "dispatcher.ERB", line: 3 }]);
  });
});
