/**
 * `sceneForPresentation` — static `intro` stays authored; `ambientProse` is
 * the `@LOOK_AT` dynamic layer (`scene-prose.ts`). 寺子屋 keeps its existing
 * intro projection; time-stop leaves the ambient prose empty (user decision).
 */
import { describe, it, expect } from "vitest";
import { sceneForPresentation, sceneTimeProse } from "./scene-intro.js";
import { TIME_ZONE_NARRATION } from "../../../modernization/runtime/world/time-of-day.js";
import type { SceneAsset } from "../../../modernization/runtime/scene/index.js";
import type { CharaSlot, GameState } from "../../../modernization/runtime/state/index.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/index.js";
import { CFLAG_ID, EX_ID, FLAG_ID, TALENT_ID } from "../../../modernization/runtime/state/settlement.js";
import { buildEmptyGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";

const scene = (location: string): SceneAsset => ({
  id: "x",
  location,
  displayName: location,
  intro: "静态intro",
  exits: [],
});

function chara(num: number, location: string, opts: { working?: boolean; fillPct?: number } = {}): CharaSlot {
  const slot: CharaSlot = { charaNum: num, location, callName: `#${num}`, state: emptyCharaSlotState() };
  if (opts.working) slot.state.CFLAG[CFLAG_ID.行动] = 5;
  if (opts.fillPct !== undefined) {
    slot.state.TALENT[TALENT_ID.体型] = 0; // capacity 2400 → semen≥2400 → fill≥100
    slot.state.EX[EX_ID.精液残量] = 2400;
  }
  return slot;
}

describe("sceneForPresentation", () => {
  it.each([
    [0, 7], [3, 1], [6, 2], [9, 2], [12, 4], [15, 5], [18, 6], [21, 7],
  ] as const)("uses the status bar period at %i:00 (prose %i)", (hour, zone) => {
    const s = buildEmptyGameState();
    s.time = { ...s.time, hourOfDay: hour, tickValue: hour * 60 };
    expect(sceneTimeProse(s)).toBe(TIME_ZONE_NARRATION[zone]);
  });

  it("fills ambientProse from MAP_UNIQUEMESSAGE while keeping the static intro", () => {
    const s: GameState = buildEmptyGameState();
    const out = sceneForPresentation(scene("人間之里:鈴奈庵"), s, []);
    expect(out!.intro).toBe("静态intro");
    expect(out!.ambientProse).toBe("店内排列着很多书架");
  });

  it("leaves ambientProse unset when no position prose matches", () => {
    const s: GameState = buildEmptyGameState();
    const out = sceneForPresentation(scene("神社:自室"), s, []);
    expect(out!.ambientProse).toBeUndefined();
  });

  it("寺子屋 time-stop → ambient empty (时停描写留空), intro still projected", () => {
    const s: GameState = buildEmptyGameState();
    s.flagStore[FLAG_ID.時間停止] = 1;
    const out = sceneForPresentation(scene("人間之里:寺子屋"), s, []);
    expect(out!.ambientProse).toBeUndefined();
    expect(out!.intro).toBe("教室里摆着整齐的课桌，墙上还留着孩子们的习字。");
  });

  it("寺子屋 class time + 慧音 fill → intro 授课 + ambient 充填率句", () => {
    const s: GameState = buildEmptyGameState();
    s.time.tickValue = 600; // 08:00+2h → class window
    const keine = chara(67, "人間之里:寺子屋", { working: true, fillPct: 100 });
    keine.state.CFLAG[CFLAG_ID.职场] = 222; // working at 寺子屋
    s.charas[keine.charaNum] = keine;
    const out = sceneForPresentation(scene("人間之里:寺子屋"), s, [keine]);
    expect(out!.intro).toBe("慧音先生正在授课，教室里传来朗朗的读书声。");
    expect(out!.ambientProse).toContain("寺子屋的孩子们在上课…");
    expect(out!.ambientProse).toContain("讲课的声音娇媚…走路晃晃悠悠…");
  });
});
