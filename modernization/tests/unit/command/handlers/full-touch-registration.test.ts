import { describe, expect, it } from "vitest";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { comf311HandlerEntry } from "../../../../runtime/command/comf/defs/comf311.js";
import { comf312HandlerEntry } from "../../../../runtime/command/comf/defs/comf312.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";

describe("full touch handler registration", () => {
  it("uses the settlement-complete COMF311 and COMF312 handlers", () => {
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);

    expect(catalog.get(311)).toBe(comf311HandlerEntry);
    expect(catalog.get(312)).toBe(comf312HandlerEntry);
  });
});
