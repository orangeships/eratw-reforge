/**
 * Encounter spot whitelist — pins `runtime/world/encounter.ts::canAppearAtSpot`
 * against the parsed CHARAMOVE_DATA bundle so the upstream spot-table filter
 * ("心 in 竹林" bug) can't silently regress.
 */
import { describe, expect, it, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import {
  runEncounterMorning,
  encounterLocationForSpot,
} from "../../../runtime/world/encounter.js";
import { setCharaMoveSpotTable } from "../../../runtime/world/chara-move-spots.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";
import { createRng } from "../../../runtime/command/rng.js";
import type { CharaSlot, GameState } from "../../../runtime/state/index.js";

/** Path-resolved so Windows path-with-spaces still finds the bundle. */
function bundlePath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return resolvePath(
    here,
    "..", "..", "..", "..",
    "web", "app", "game", "chara-move-spots.bundle.json",
  );
}

function loadBundle(): unknown {
  try {
    return JSON.parse(readFileSync(bundlePath(), "utf-8"));
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn("[encounter-chara-move-spots] load failed:", (e as Error).message);
    return null;
  }
}

let hasBundle = false;
beforeAll(() => {
  try {
    const b = loadBundle();
    if (!b) {
      throw new Error(`bundle missing at ${bundlePath()}`);
    }
    setCharaMoveSpotTable(b as Parameters<typeof setCharaMoveSpotTable>[0]);
    hasBundle = true;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn("[encounter-chara-move-spots] init failed:", (e as Error).message);
    hasBundle = false;
  }
});

function makeState(charaNum: number, initialRoomId: number): GameState {
  const slot: CharaSlot = {
    charaNum,
    callName: `#${charaNum}`,
    location: "神社:テスト室",
    homeLocation: "神社:テスト室",
    state: emptyCharaSlotState(),
  } as CharaSlot;
  slot.state.CFLAG[CFLAG_ID.初期位置] = initialRoomId;
  slot.state.CFLAG[CFLAG_ID.自宅位置] = initialRoomId;
  slot.state.CFLAG[CFLAG_ID.よく行く地域] = 0;
  slot.state.CFLAG[CFLAG_ID.来訪時間] = 480;
  slot.state.CFLAG[CFLAG_ID.帰宅時間] = 1440; // never closes
  return {
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, date: 1, season: 1 },
    homeLocation: "神社:自室",
    master: {
      charaNum: 0,
      callName: "主人公",
      location: "神社:自室",
      state: emptyCharaSlotState(),
    },
    charas: { [charaNum]: slot } as unknown as Record<number, CharaSlot>,
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  } as unknown as GameState;
}

/** Run N mornings with the given RNG seed and return the spot assigned each
 *  day (0 = no spot). */
function runProbe(charaNum: number, initialRoomId: number, days: number, seed: number): number[] {
  const spots: number[] = [];
  for (let i = 0; i < days; i++) {
    const state = makeState(charaNum, initialRoomId);
    const rng = createRng(seed + i);
    runEncounterMorning(state, rng);
    const cflag = state.charas[charaNum]!.state.CFLAG as Record<number, number>;
    spots.push(cflag[CFLAG_ID.遭遇位置] ?? 0);
  }
  return spots;
}

describe("encounter.ts chara-move-spot whitelist", () => {
  it("心 (chara 57, home 神社:和室) never lands on 竹林 spots 420 or 440 in 200 simulated mornings", () => {
    const spots = runProbe(57, 55, 200, 1);
    // Real upstream allowance per Chara_data_57_こころ.ERB:
    //   10 (鳥居) / 20 (境内) / 40 (走廊) / 110-170 (6 命蓮寺/霊廟)
    //   210 / 220 / 230 (人里 3 zones). Total 12 spots.
    const allowed = [10, 20, 40, 110, 120, 130, 140, 150, 160, 170, 210, 220, 230];
    for (const s of spots) {
      if (s === 0) continue;
      expect(allowed, `assigned ${s}=${encounterLocationForSpot(s)}`).toContain(s);
      // Explicit anti-regression for the bug the user reported.
      expect(s, `心 assigned to ${encounterLocationForSpot(s)} (spot ${s})`).not.toBe(420);
      expect(s, `心 assigned to ${encounterLocationForSpot(s)} (spot ${s})`).not.toBe(440);
    }
  });

  it("ルナサ (chara 22, home 廃洋館) only spawns at her non-bamboo whitelist", () => {
    // Chara_data_22_ルナサ lists CASE 7: 広場 / 商家町 / 呑屋小道 / 霧之湖 /
    // 廃洋館 / 正門 / 中有之道 / 三途之川 / 白玉楼庭 / 白玉楼. None of those
    // include 竹林 (420/440) — `should not be 420/440` is the same gate.
    const spots = runProbe(22, 335, 200, 5);
    const allowed = [210, 220, 230, 310, 330, 340, 610, 620, 630, 650, 660];
    for (const s of spots) {
      if (s === 0) continue;
      expect(allowed, `assigned ${s}=${encounterLocationForSpot(s)}`).toContain(s);
    }
  });

  it("chara without a CASE 7 entry (no whitelist) gets the global table — null returned", async () => {
    // Build-time check: the only chara in `ERB/キャラデータ/` without a
    // CHARAMOVE_DATA bundle entry is #149 (script-side skip — typically a mob
    // generator with no `@CHARAMOVE_DATA_149(...)` definition at all). That
    // chara is the canonical "no whitelist" case.
    const SPOTS: any = JSON.parse(
      readFileSync(bundlePath(), "utf-8"),
    );
    const inBundle = new Set(Object.keys(SPOTS.byChara));
    // 1 chara only is missing (verified against the script's stats output);
    // we'll fall back to any chara id absent from the bundle if the count
    // changes after a future rebuild.
    const knownMissing = [...new Set([149])].find((id) => !inBundle.has(String(id)));
    if (knownMissing === undefined) return; // bundle now covers everyone — skip
    const { canAppearAtSpot } = await import(
      "../../../runtime/world/chara-move-spots.js"
    );
    expect(canAppearAtSpot(knownMissing, 420)).toBeNull();
    expect(canAppearAtSpot(knownMissing, 210)).toBeNull();
  });

  it("chara with wildcard CASEELSE returns true (can spawn anywhere)", async () => {
    const { canAppearAtSpot } = await import(
      "../../../runtime/world/chara-move-spots.js"
    );
    // The build script reports 2 wildcard chara — pin one of them. If the
    // specific id changes across rebuilds, this still picks "any wildcard"
    // by checking the bundle directly.
    const SPOTS: any = JSON.parse(
      readFileSync(
        new URL("../../../../web/app/game/chara-move-spots.bundle.json", import.meta.url),
        "utf-8",
      ),
    );
    const wildcardId = Object.entries(SPOTS.byChara).find(
      ([, v]: any) => v && "wildcard" in v && v.wildcard === true,
    )?.[0];
    if (!wildcardId) return; // No wildcard chara — skip (rebuild changed set)
    expect(canAppearAtSpot(+wildcardId, 420)).toBe(true);
    expect(canAppearAtSpot(+wildcardId, 9999)).toBe(true);
  });
});
