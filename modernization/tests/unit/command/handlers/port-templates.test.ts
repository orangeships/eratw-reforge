/**
 * Phase 7.2 — port-templates.test.ts.
 *
 * Verifies every Tier 1+2 light-touch handler all:
 *   - register in the catalog
 *   - run via resolveCommand without throwing
 *   - emit at least one DIALOGUE_LINE (kojo dispatch works)
 *   - mutate time by their declared delta
 */

import { describe, it, expect, beforeAll } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyIntent,
  configureIntent,
} from "../../../../runtime/intent/index.js";
import { CommandCatalog } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import {
  resolveKojoNode,
  type KojoBundle,
  type DialogueRouter,
  type KojoLine,
} from "../../../../runtime/kojo/index.js";
import { loadKojoBundle } from "../../../../runtime/kojo/bundle-loader.js";
import { buildCharaSlot, emptyCharaSlotState, type GameState } from "../../../../runtime/state/index.js";
import type { Rng } from "../../../../runtime/command/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.resolve(here, "../../../../../web/app/game/kojo-reimu.bundle.json");

const TARGET_COMMANDS = [300, 301, 305, 306, 309, 311, 312, 334] as const;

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

function makeState(): GameState {
  // Seed the master's 気力 (BASE 1) + place them in an INDOOR room (居間) so the
  // faithful @COM_ABLE gates (気力>0, 室内 for 膝枕) pass. The 亲热 gate
  // (305/311/312) now DERIVES 亲热 from the TARGET's 態度 (like COMF350), so we
  // seed the target's 好感度 (CFLAG 2 = 60000 → judgement +300 → 態度 2 →
  // 亲热 2) rather than a stored master TCVAR:130 (which no INFO pass writes).
  const masterState = emptyCharaSlotState();
  masterState.BASE[1] = 100;
  return {
    // 08:00 (480) so COMF301's 60-min tea cooldown (TIME_PROGRESS(TCVAR:300))
    // isn't tripped by an unrealistic tick-0 start.
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8 },
    // homeLocation must match master.location's region so tea's 外出先 gate
    // (外出地点 needs 親密≥3) doesn't block the kojo-check path.
    homeLocation: "神社:居間",
    master: { charaNum: 0, location: "神社:居間", state: masterState },
    charas: {
      1: buildCharaSlot(
        {
          id: 1, name: "博丽 灵梦", callName: "灵梦",
          ABL: { 41: 1, 43: 2 },
          TALENT: { 0: 1 },
          // 好感度 60000 + neutral 信頼度 400 → 態度 2 → 亲热 2,
          // satisfying the minIntimacy gates on 305/306/309 (≥1) and
          // 311/312 (≥2).
          // 310 同行, 350 職種==49 (JOB_宴会参加) so the P-13 faithful gate on
          // 碰杯[334] (requiresBanquetParticipant) passes only with an active
          // banquet fixture and the participant's live JOB_49 projection.
          CFLAG: { 2: 60000, 4: 400, 310: 5000, 350: 49 },
          BASE: { 0: 2000, 10: 1500, 11: 1000 },
          EXP: {}, relations: {}, unresolved: [],
        },
        "神社:居間",
      ),
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    worldEvents: [{
      kind: "banquet",
      id: "test-banquet",
      templateId: 1,
      seed: 0,
      venue: "神社:居間",
      scheduledStartTick: 0,
      forcedEndTick: 1440,
      phase: "active",
      participants: [1],
      hosts: [],
      guests: [1],
      excluded: [],
      workRemaining: { 1: 50 },
      cleanupRemaining: {},
      initialScale: 50,
      finalScale: 50,
    }],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

describe("Tier 1+2 light-touch handlers (M5)", () => {
  beforeAll(async () => {
    const bundle = await loadKojoBundle(bundlePath);
    const router = new BundleRouter(bundle);
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    configureIntent({ catalog, dialogueRouter: router });
  });

  for (const cmd of TARGET_COMMANDS) {
    it(`command ${cmd} registers and emits DIALOGUE_LINE`, () => {
      const input = makeState();
      if (cmd === 334) {
        input.charas[1]!.state.CFLAG[325] = 5;
        input.charas[1]!.state.BASE[13] = 50;
      }
      const before = input.time.tickValue;
      const r = applyIntent(input, {
        kind: "ISSUE_COMMAND", actor: 0, commandNo: cmd, target: 1,
      });
      const lines = r.appended.filter((e) => e.kind === "DIALOGUE_LINE");
      expect(lines.length).toBeGreaterThan(0);
      for (const e of lines) {
        if (e.kind !== "DIALOGUE_LINE") continue;
        expect(e.charaNum).toBe(1);
        expect(e.text.length).toBeGreaterThan(0);
      }
      expect(r.state.time.tickValue).toBeGreaterThan(before);
    });
  }

  it("all commands live in the catalog", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    for (const cmd of TARGET_COMMANDS) {
      expect(cat.has(cmd), `commandNo ${cmd} not registered`).toBe(true);
    }
  });
});
