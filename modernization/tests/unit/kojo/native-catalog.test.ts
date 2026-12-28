import { describe, expect, it } from "vitest";
import { catalogNativeDialogueRoutes } from "../../../importer/kojo/native-catalog.js";

describe("native dialogue catalog", () => {
  it("collects branch structure, helper calls, and print forms without evaluating ERB", () => {
    const catalog = catalogNativeDialogueRoutes(`
@M_KOJO_MESSAGE_COM_K5_300_1
IF TALENT:恋慕
  CALL K5_SHARED_TOPIC
  PRINTFORML 「hello」
ELSE
  SELECTCASE RAND:2
    CASE 0
      PRINTFORMW 「ordinary」
  CASEELSE
      PRINTFORMDW narration
  ENDSELECT
ENDIF
`, [{ family: "COMMAND", key: "COM:300", functionName: "@M_KOJO_MESSAGE_COM_K5_300_1" }]);

    expect(catalog).toEqual([expect.objectContaining({
      family: "COMMAND",
      key: "COM:300",
      declarationLine: 2,
      helperCalls: ["K5_SHARED_TOPIC"],
      printLineCount: 3,
      printForms: { PRINTFORML: 1, PRINTFORMW: 1, PRINTFORMDW: 1 },
    })]);
    expect(catalog[0]?.branchHeaders).toContain("IF TALENT:恋慕");
    expect(catalog[0]?.branchHeaders).toContain("SELECTCASE RAND:2");
  });
});
