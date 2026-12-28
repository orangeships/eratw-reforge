import { describe, expect, it } from "vitest";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";

const PREVIOUSLY_ORPHANED_COMF = [
  2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 15, 20, 21,
  81, 82, 83, 84, 85, 88, 89, 90, 91, 92, 93, 94, 95, 96,
  120, 121, 123, 124, 125, 126,
] as const;

describe("COMF canonical registration", () => {
  it("registers every implemented H-family definition in the live catalog", () => {
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    expect(PREVIOUSLY_ORPHANED_COMF.filter((commandNo) => !catalog.has(commandNo))).toEqual([]);
  });
});
