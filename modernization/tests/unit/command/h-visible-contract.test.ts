import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { BASE_ID, TALENT_ID } from "../../../runtime/state/settlement.js";
import { enterHMode } from "../../../runtime/command/h-mode.js";
import { CommandCatalog } from "../../../runtime/command/catalog.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { availableCommands } from "../../../runtime/command/available.js";
import { resolveCommand } from "../../../runtime/command/resolver.js";
import { mockIssueCommandIntent } from "../../../schemas/mock.js";

describe("visible H command feedback", () => {
  it("each usable H button produces a visible result or a failure explanation", () => {
    const state = buildEmptyGameState();
    state.charas[1] = { charaNum: 1, location: state.master.location, state: emptyCharaSlotState() };
    for (const slot of [state.master, state.charas[1]!]) {
      slot.state.BASE[BASE_ID.体力] = 10000;
      slot.state.BASE[BASE_ID.気力] = 10000;
      slot.state.MAXBASE[BASE_ID.体力] = 10000;
      slot.state.MAXBASE[BASE_ID.気力] = 10000;
    }
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    state.charas[1]!.state.TALENT[TALENT_ID.性別] = 1;
    enterHMode(state, 1);
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    // The H page is upstream's single Act_COM grid: every command whose
    // `@COM_ABLE` passes, filtered by the QUICKFILTER toggles — not by a
    // family whitelist.
    const usable = availableCommands(catalog, state, 1).filter((entry) => entry.usable);
    expect(usable.length).toBeGreaterThan(20);
    expect(usable.map((entry) => entry.commandNo)).toEqual(expect.arrayContaining([11, 12]));
    const silent: number[] = [];
    let accepted = 0;
    for (const entry of usable) {
      const result = resolveCommand(
        mockIssueCommandIntent(0, entry.commandNo, undefined, 1),
        state,
        { catalog, now: () => 1 },
      );
      const visible = result.events.some((event) =>
        event.kind === "NARRATION" || event.kind === "DIALOGUE_LINE" ||
        (event.kind === "STATUS_MESSAGE" && event.presentation === "command-feedback"),
      );
      if (result.outcome === "ok" || result.outcome === "noop") accepted += 1;
      if (!visible) silent.push(entry.commandNo);
    }
    expect(accepted).toBeGreaterThan(10);
    expect(silent).toEqual([]);
  });
});
