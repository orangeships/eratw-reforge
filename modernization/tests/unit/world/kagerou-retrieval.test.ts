import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractFuncs } from "../../../importer/kojo/extractor.js";
import { parseFunc } from "../../../importer/kojo/parser.js";
import { createRng } from "../../../runtime/command/rng.js";
import { applyKojoEffectsInPlace } from "../../../runtime/kojo/effects.js";
import { resolveKojoNodeWithChoices } from "../../../runtime/kojo/static-router.js";
import { runDayEnd } from "../../../runtime/state/day-end.js";
import { emptyCharaSlotState, type GameState } from "../../../runtime/state/game-state.js";
import { huntingAreaName, huntingCritter, huntingRewardQuantity, HUNTING_CRITTERS, type HuntingTrap } from "../../../runtime/state/hunting.js";
import { readKojoProgress } from "../../../runtime/state/kojo-progress.js";
import { ABL_ID, CFLAG_ID, TALENT_ID, TCVAR_ID } from "../../../runtime/state/settlement.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";

const file = new URL("../../../../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/063 Kagerou [影狼]/影狼/M_KOJO_K63_会話.ERB", import.meta.url);
const body = parseFunc(extractFuncs(readFileSync(file, "utf8")).find(f => f.name === "@M_KOJO_MESSAGE_COM_K63_300_1")!).body;
const talk = (s: GameState, cmd = 300) => resolveKojoNodeWithChoices(body, 63, s, createRng(31), [], [], { commandNo: cmd });
function trap(spot: number, caughtId?: number, durability = 25): HuntingTrap {
  return { location: huntingAreaName(spot), type: 134, placedDay: 1, progressedDay: 3, density: 8, alertness: 22,
    durability, ...(caughtId === undefined ? {} : { caughtId, caughtDay: 2 }) };
}

function setup(...traps: HuntingTrap[]) {
  const s = buildEmptyGameState();
  s.time.dayIndex = 3;
  const state = emptyCharaSlotState();
  s.charas[63] = { charaNum: 63, state, location: "神社:境内" };
  state.TALENT[TALENT_ID.思慕] = 1;
  state.CFLAG[CFLAG_ID.认识] = 1;
  state.TCVAR[TCVAR_ID.K63_天气话题] = 1;
  s.huntingTraps = traps;
  return s;
}

const large = HUNTING_CRITTERS.find(c => c.quantity >= 10)!;
const medium = HUNTING_CRITTERS.find(c => c.quantity >= 5 && c.quantity < 10 && c.id !== 11 && c.id !== 29)!;

describe("K63_RETRIEVE from the actual COM300 conversation", () => {
  it.each([[large, 2, 4], [large, 1, 3], [medium, 2, 2], [medium, 1, 1], [huntingCritter(1)!, 4, 0]] as const)(
    "uses COM448 meat, the original size bracket and K63 cooking bonus for %o, skill %i", (prey, skill, points) => {
      const s = setup(trap(1, undefined, 8), trap(6, large.id), trap(2, prey.id));
      s.charas[63]!.state.ABL[ABL_ID.料理技能] = skill;
      const draft = talk(s);
      expect(draft.diagnostics).toEqual([]);
      expect(draft.lines.some(l => l.text.includes("竹林"))).toBe(true);
      expect(draft.lines.some(l => l.text.includes(prey.name))).toBe(true);
      expect(s.huntingTraps).toHaveLength(3);
      expect(s.huntingCaptures?.[prey.id]).toBeUndefined();
      expect(readKojoProgress(s, 63, "K63_KNACKER")).toBe(0);
      applyKojoEffectsInPlace(s, draft.effects);
      applyKojoEffectsInPlace(s, draft.effects);
      expect(s.huntingTraps).toHaveLength(2);
      expect(s.huntingCaptures?.[prey.id]).toBe(1);
      expect(s.items?.[134]).toBe(1);
      expect(s.items?.[prey.meat]).toBe(huntingRewardQuantity(s, prey));
      expect(readKojoProgress(s, 63, "K63_KNACKER")).toBe(points);
      expect(s.charas[63]!.state.TCVAR[TCVAR_ID.K63_回收陷阱]).toBe(1);
      expect(talk(s).effects.some(e => e.kind === "kagerou-retrieve")).toBe(false);
    });

  it("gives the first rooster to K63 without occupying a coop, and harvests a second normally", () => {
    const s = setup(trap(1, 50), trap(3, 50));
    const first = talk(s);
    expect(first.lines.at(-1)?.text).toContain("名字就叫");
    applyKojoEffectsInPlace(s, first.effects);
    const name = readKojoProgress(s, 63, "K63_CHICKENNAME");
    expect(name).toBeTruthy();
    expect(first.lines.at(-1)?.text).toContain(name);
    expect(s.huntingCaptures?.[50]).toBeUndefined();
    expect(s.items?.[134]).toBeUndefined();
    expect(s.chickenCoop).toBeUndefined();
    expect(s.huntingTraps).toHaveLength(1);
    runDayEnd(s);
    expect(s.charas[63]!.state.TCVAR[TCVAR_ID.K63_回收陷阱]).toBeUndefined();
    expect(s.kojoMemory?.[63]?.once['"K63_RETRIEVE_TODAY"']).toBeUndefined();
    s.time.dayIndex++;
    s.charas[63]!.state.TCVAR[TCVAR_ID.K63_天气话题] = 1;
    applyKojoEffectsInPlace(s, talk(s).effects);
    expect(s.huntingCaptures?.[50]).toBe(1);
    expect(s.items?.[134]).toBe(1);
    expect(readKojoProgress(s, 63, "K63_CHICKENNAME")).toBe(name);
  });

  it.each([[11, 5], [29, 20], [50, 0], [undefined, 0]] as const)("resets a lost trap without any reward, catch %s durability %s", (id, durability) => {
    const s = setup(trap(3, id, durability));
    const draft = talk(s);
    expect(draft.lines.at(-1)?.text).toContain("坏掉");
    applyKojoEffectsInPlace(s, draft.effects);
    expect(s.huntingTraps).toHaveLength(0);
    expect(s.items?.[134]).toBeUndefined();
    expect(readKojoProgress(s, 63, "K63_CHICKENNAME")).toBe("");
    expect(Object.keys(s.huntingCaptures ?? {})).toHaveLength(0);
  });

  it("only warns about worn traps, ignoring underground traps; a quiet check still uses the day", () => {
    const s = setup(trap(6, 50), trap(2, undefined, 20), trap(4, undefined, 9));
    const draft = talk(s);
    expect(draft.lines.some(l => l.text.includes("有点坏掉"))).toBe(true);
    applyKojoEffectsInPlace(s, draft.effects);
    expect(s.huntingTraps).toHaveLength(3);
    const none = setup(trap(6, 50));
    applyKojoEffectsInPlace(none, talk(none).effects);
    expect(none.huntingTraps).toHaveLength(1);
    expect(none.charas[63]!.state.TCVAR[TCVAR_ID.K63_回收陷阱]).toBe(1);
  });

  it("does not transfer a replacement trap or apply an invalid command", () => {
    const s = setup(trap(1, large.id));
    const draft = talk(s);
    s.huntingTraps = [trap(1, 50)];
    applyKojoEffectsInPlace(s, draft.effects);
    expect(s.huntingTraps).toHaveLength(1);
    expect(s.items?.[134]).toBeUndefined();
    const wrong = talk(setup(trap(2, 50)), 301);
    expect(wrong.status).toBe("unsupported");
    expect(wrong.effects).toEqual([]);
    expect(wrong.lines).toEqual([]);
  });

  it.each([[true, true], [true, false], [false, true]])("protects the trap and stock across AI mode changes %s -> %s", (start, end) => {
    const s = setup(trap(2, large.id));
    s.aiPresentationActive = start;
    const draft = talk(s);
    expect(draft.lines.some(l => l.text.includes("猎物"))).toBe(true);
    if (start) expect(draft.lines.some(l => l.text.includes("×"))).toBe(false);
    s.aiPresentationActive = end;
    applyKojoEffectsInPlace(s, draft.effects);
    expect(s.huntingTraps).toHaveLength(1);
    expect(s.items?.[134]).toBeUndefined();
    expect(s.charas[63]!.state.TCVAR[TCVAR_ID.K63_回收陷阱]).toBeUndefined();
    expect(s.kojoMemory?.[63]?.once['"K63_RETRIEVE_TODAY"']).toBe(true);
    expect(readKojoProgress(s, 63, "K63_KNACKER")).toBe(0);
  });
});
