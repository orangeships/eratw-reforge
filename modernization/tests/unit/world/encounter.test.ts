import { describe, expect, it } from "vitest";
import type { Rng } from "../../../runtime/command/types.js";
import {
  emptyCharaSlotState,
  type CharaSlot,
  type GameState,
} from "../../../runtime/state/index.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import {
  encounterBaseRate,
  encounterLocationForSpot,
  runEncounterMorning,
  runEncounterTimezoneMove,
} from "../../../runtime/world/encounter.js";
import { reprojectSchedules } from "../../../runtime/world/scheduler.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

const NOW = () => 1718467200000;

function seqRng(values: number[]): Rng {
  return {
    next: () => 0,
    int(max: number) {
      const v = values.shift() ?? 0;
      return Math.max(0, Math.min(max - 1, v));
    },
    pick<T>(arr: readonly T[]): T {
      return arr[this.int(arr.length)]!;
    },
  };
}

function chara(
  charaNum: number,
  opts: {
    location?: string;
    homeLocation?: string;
    initialRoom?: number;
    homeSpot?: number;
    favoriteMap?: number;
    visit?: number;
    ret?: number;
    encounterSpot?: number;
    previousRoom?: number;
  } = {},
): CharaSlot {
  const state = emptyCharaSlotState();
  state.CFLAG[CFLAG_ID.初期位置] = opts.initialRoom ?? 15;
  state.CFLAG[CFLAG_ID.自宅位置] = opts.homeSpot ?? 40;
  state.CFLAG[CFLAG_ID.よく行く地域] = opts.favoriteMap ?? 0;
  state.CFLAG[CFLAG_ID.来訪時間] = opts.visit ?? 480;
  state.CFLAG[CFLAG_ID.帰宅時間] = opts.ret ?? 1080;
  if (opts.encounterSpot !== undefined) state.CFLAG[CFLAG_ID.遭遇位置] = opts.encounterSpot;
  if (opts.previousRoom !== undefined) state.CFLAG[CFLAG_ID.前一次的位置] = opts.previousRoom;
  return {
    charaNum,
    callName: `#${charaNum}`,
    location: opts.location ?? "神社:霊夢私室",
    homeLocation: opts.homeLocation ?? "神社:霊夢私室",
    state,
  };
}

function game(slots: CharaSlot[], tickValue = 480): GameState {
  return {
    time: {
      tickValue,
      dayIndex: Math.floor(tickValue / 1440),
      hourOfDay: Math.floor((tickValue % 1440) / 60),
      date: 1,
      season: 1,
    },
    homeLocation: "神社:自室",
    master: { charaNum: 0, callName: "主人公", location: "神社:自室", state: emptyCharaSlotState() },
    charas: Object.fromEntries(slots.map((slot) => [slot.charaNum, slot])),
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("cross-map encounter refresh", () => {
  it("keeps the original banned-ratio encounter base rates", () => {
    expect(encounterBaseRate(0, 10)).toBe(33);
    expect(encounterBaseRate(1, 10)).toBe(35);
    expect(encounterBaseRate(2, 10)).toBe(38);
    expect(encounterBaseRate(3, 10)).toBe(40);
    expect(encounterBaseRate(5, 10)).toBe(42);
    expect(encounterBaseRate(6, 10)).toBe(45);
  });

  it("morning 遭遇判定 writes a spot-level CFLAG:遭遇位置 (now multi-map pool)", () => {
    const reimu = chara(1, { encounterSpot: 999 });
    const s = game([reimu], 3 * 1440 + 480);

    // resident hit (0 < 20), choose その他 (80), pick first non-map-0 spot.
    // After the multi-map expansion (2026-07-04), the sorted pool picks
    // 110 (命蓮寺:山門) before 210 (人間之里:中央広場).
    const events = runEncounterMorning(s, seqRng([0, 80, 0]), NOW);

    expect(events).toEqual([]);
    expect(reimu.state.CFLAG[CFLAG_ID.遭遇位置]).toBe(110);
    expect(encounterLocationForSpot(110)).toBe("命蓮寺:山門");
  });

  it("runs only once per morning so finishSleep + [100] 睁开眼睛 cannot double-reroll", () => {
    const reimu = chara(1);
    const s = game([reimu], 4 * 1440 + 480);

    runEncounterMorning(s, seqRng([0, 80, 0]), NOW);
    runEncounterMorning(s, seqRng([99]), NOW);

    expect(reimu.state.CFLAG[CFLAG_ID.遭遇位置]).toBe(110);
  });

  it("off-map characters now get encounter spots in built maps (generic pool)", () => {
    // Before 2026-07-04, chara 33 had CHARA_ENCOUNTER_SPOTS[33]=[] and never
    // appeared. With the generic pool, every bundled chara is eligible for any
    // built-map spot whose map differs from their home.
    const suwako = chara(33, {
      location: "守矢神社:諏訪子私室",
      homeLocation: "守矢神社:諏訪子私室",
      initialRoom: 818,
      homeSpot: 0,
    });
    const s = game([suwako], 480);

    runEncounterMorning(s, seqRng([0, 80, 0]), NOW);

    const spot = suwako.state.CFLAG[CFLAG_ID.遭遇位置];
    expect(typeof spot).toBe("number");
    expect(spot).toBeGreaterThan(0);
    expect(encounterLocationForSpot(spot)).toBeTruthy();
  });

  it("supports encounter destinations in the generated map range", () => {
    const forestResident = chara(12, {
      location: "魔法之森:露米娅的棲息処",
      homeLocation: "魔法之森:露米娅的棲息処",
      initialRoom: 501,
      homeSpot: 502,
    });
    const s = game([forestResident], 480);

    runEncounterMorning(s, seqRng([0, 0]), NOW);

    expect(forestResident.state.CFLAG[CFLAG_ID.遭遇位置]).toBe(502);
    expect(encounterLocationForSpot(502)).toBe("魔法之森:香霖堂");
  });

  it("scheduler consumes CFLAG:遭遇位置 during the character activity window", () => {
    const kosuzu = chara(70, {
      location: "人間之里:小鈴私室",
      homeLocation: "人間之里:小鈴私室",
      initialRoom: 226,
      homeSpot: 220,
      favoriteMap: 2,
      encounterSpot: 210,
      visit: 480,
      ret: 1080,
    });
    const s = game([kosuzu], 600);

    reprojectSchedules(s, 500, 600, NOW);

    expect(kosuzu.location).toBe("人間之里:中央広場");
  });

  it("TIMEZONE_MOVE can reroll an existing outside encounter at a band boundary", () => {
    const kosuzu = chara(70, {
      location: "人間之里:長屋前",
      homeLocation: "人間之里:小鈴私室",
      initialRoom: 226,
      homeSpot: 220,
      favoriteMap: 2,
      encounterSpot: 220,
      previousRoom: 226,
    });
    const s = game([kosuzu], 600);

    // unseen reroll hits, choose その他, first non-main-map spot in the
    // expanded multi-map pool (sorted: 110 命蓮寺 before 210 人里).
    runEncounterTimezoneMove(s, seqRng([0, 80, 0]));

    expect(kosuzu.state.CFLAG[CFLAG_ID.遭遇位置]).toBe(110);
  });
});
