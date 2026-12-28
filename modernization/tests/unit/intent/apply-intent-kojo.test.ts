/**
 * Phase 6A — apply-intent-kojo.test.ts.
 *
 * End-to-end smoke for the kojo wiring:
 *   1. Build a state with 霊夢 (charaNum 1) present at 神社.
 *   2. Configure `applyIntent` with a `BundleRouter` (backed by `resolveKojoNode`).
 *   3. Issue ISSUE_COMMAND 300 (会話) / 309 (頭撫) targeting 霊夢.
 *   4. Assert: the resulting eventLog contains DIALOGUE_LINE events.
 *
 * Uses the small checked-in fixture so CI runs without a local eraTW tree.
 */

import { describe, it, expect, beforeAll } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyIntent,
  configureIntent,
} from "../../../runtime/intent/index.js";
import {
  resolveKojoNode,
  type KojoBundle,
  type DialogueRouter,
  type KojoLine,
} from "../../../runtime/kojo/index.js";
import { loadKojoBundle } from "../../../runtime/kojo/bundle-loader.js";
import { CommandCatalog } from "../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../runtime/command/handlers/index.js";
import { buildCharaSlot, emptyCharaSlotState, type GameState } from "../../../runtime/state/index.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import type { Rng } from "../../../runtime/command/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.resolve(here, "../../../../web/app/game/kojo-reimu.bundle.json");

/** Thin adapter: implements `DialogueRouter` using `resolveKojoNode`. */
class BundleRouter implements DialogueRouter {
  constructor(private readonly bundle: KojoBundle) {}
  collect(charaNum: number, commandNo: number, state: Readonly<GameState>, rng: Rng): KojoLine[] {
    const entry = this.bundle.byCommand[commandNo];
    if (!entry?.body) return [];
    return resolveKojoNode(entry.body.body, charaNum, state, rng);
  }
  resolveEventKojo(): KojoLine[] { return []; }
  resolveSpEventKojo(): KojoLine[] { return []; }
}

function makeStateWithReimu(): GameState {
  // Master 気力 + target relationship seeded so 300/309 @COM_ABLE gates pass.
  const masterState = emptyCharaSlotState();
  masterState.BASE[1] = 88;
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, location: "神社", state: masterState },
    charas: {
      1: buildCharaSlot(
        {
          id: 1, name: "博丽 灵梦", callName: "灵梦",
          BASE: { 0: 2000, 10: 1500, 11: 1000 },
          ABL: { 41: 1, 43: 2 },
          TALENT: { 0: 1 },
          CFLAG: { [CFLAG_ID.好感度]: 60000 },
          EXP: {}, relations: {}, unresolved: [],
        },
        "神社",
      ),
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

describe("applyIntent + resolveKojoNode (M4)", () => {
  beforeAll(async () => {
    const bundle = await loadKojoBundle(bundlePath);
    const router = new BundleRouter(bundle);
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    configureIntent({ catalog, dialogueRouter: router });
  });

  it("会話 (300) emits at least one DIALOGUE_LINE for 霊夢", () => {
    const r = applyIntent(makeStateWithReimu(), {
      kind: "ISSUE_COMMAND", actor: 0, commandNo: 300, target: 1,
    });
    const lines = r.appended.filter((e) => e.kind === "DIALOGUE_LINE");
    expect(lines.length).toBeGreaterThan(0);
    for (const e of lines) {
      if (e.kind !== "DIALOGUE_LINE") continue;
      expect(e.charaNum).toBe(1);
      expect(e.text.length).toBeGreaterThan(0);
      expect(e.text).not.toContain("%CALLNAME");
    }
  });

  it("頭を撫でる (309) emits a DIALOGUE_LINE", () => {
    const r = applyIntent(makeStateWithReimu(), {
      kind: "ISSUE_COMMAND", actor: 0, commandNo: 309, target: 1,
    });
    const lines = r.appended.filter((e) => e.kind === "DIALOGUE_LINE");
    expect(lines.length).toBeGreaterThan(0);
  });
});
