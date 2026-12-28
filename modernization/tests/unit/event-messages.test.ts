import { describe, it, expect } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEventMessages } from "../../importer/kojo/event-messages.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const kojoDir = path.resolve(
  __dirname,
  "../../fixtures/inputs/erb-project/ERB/口上・メッセージ関連",
);

describe("kojo/event-messages (K2)", () => {
  it("finds all 4 known top-level generic handler fixtures", async () => {
    const m = await parseEventMessages(kojoDir);
    // Fixture has KOJO_MESSAGE.ERB + COMMON_KOJO.ERB + EVENT_MESSAGE.ERB +
    // STAND_COM_IMAGE.ERB + EVENT_MESSAGE_挿入系COM/EVENT_MESSAGE_正常位.ERB
    // = 5 entries.
    expect(m.fileCount).toBe(5);
    const names = m.entries.map((e) => e.fileName).sort();
    expect(names).toContain("KOJO_MESSAGE.ERB");
    expect(names).toContain("COMMON_KOJO.ERB");
    expect(names).toContain("EVENT_MESSAGE.ERB");
    expect(names).toContain("STAND_COM_IMAGE.ERB");
  });

  it("classifies KOJO_MESSAGE.ERB as DISPATCH and lists its atFuncs", async () => {
    const m = await parseEventMessages(kojoDir);
    const dispatch = m.entries.find((e) => e.fileName === "KOJO_MESSAGE.ERB")!;
    expect(dispatch.category).toBe("DISPATCH");
    expect(dispatch.atFuncCount).toBe(1);
    expect(dispatch.atFuncs[0].name).toBe("KOJO_MESSAGE_SEND");
    expect(dispatch.atFuncs[0].line).toBe(4);
  });

  it("classifies COMMON_KOJO.ERB as COMMON", async () => {
    const m = await parseEventMessages(kojoDir);
    const common = m.entries.find((e) => e.fileName === "COMMON_KOJO.ERB")!;
    expect(common.category).toBe("COMMON");
    // Fixture has @KOJO_ACTIVE_INFO and @SET_KOJO_COLOR (2 funcs).
    expect(common.atFuncCount).toBe(2);
    expect(common.atFuncs.map((f) => f.name).sort()).toEqual([
      "KOJO_ACTIVE_INFO",
      "SET_KOJO_COLOR",
    ]);
  });

  it("classifies EVENT_MESSAGE_挿入系COM/* as EVENT_MESSAGE_POSITION", async () => {
    const m = await parseEventMessages(kojoDir);
    const pos = m.entries.find((e) =>
      e.relPath.startsWith("EVENT_MESSAGE_挿入系COM/"),
    )!;
    expect(pos).toBeDefined();
    expect(pos.category).toBe("EVENT_MESSAGE_POSITION");
    expect(pos.fileName).toBe("EVENT_MESSAGE_正常位.ERB");
    expect(pos.atFuncCount).toBe(1);
  });

  it("sorts entries by (category, fileName) for stable display", async () => {
    const m = await parseEventMessages(kojoDir);
    // The parser sorts by category first, then by fileName within a
    // category. We replicate that contract here so the assertion is
    // correct regardless of how localeCompare treats `/` vs `_` in
    // the composed key.
    const sortedEntries = [...m.entries].sort(
      (a, b) =>
        a.category.localeCompare(b.category) ||
        a.fileName.localeCompare(b.fileName),
    );
    expect(m.entries).toEqual(sortedEntries);
    // Sanity: the categories are in alphabetical order.
    const cats = m.entries.map((e) => e.category);
    expect(cats).toEqual([...cats].sort((a, b) => a.localeCompare(b)));
  });

  it("tolerates a missing kojoDir (returns empty manifest, doesn't throw)", async () => {
    const m = await parseEventMessages(
      path.join(kojoDir, "..", "..", "definitely-does-not-exist"),
    );
    expect(m.fileCount).toBe(0);
    expect(m.entries).toEqual([]);
  });
});
