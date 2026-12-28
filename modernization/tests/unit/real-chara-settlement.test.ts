/**
 * Phase 5.5 — THE real-data fidelity proof.
 *
 * Loads the REAL 霊夢 (parsed from CSV/Chara/Chara1 霊夢.csv) and runs the
 * ported commands through `resolveCommand`. Unlike the clean-chara unit
 * tests (which verify the formula on an all-zero fixture), this verifies
 * that real upstream stats actually flow through settlement and change the
 * result:
 *
 *   - 地位=5000 > master(0) → 征服/受動 take the **高位 branch** (writes
 *     target 屈服 + master 恭順 — a low-affinity clean chara never does this).
 *   - BASE 情緒=1500 / 理性=1000 → MOOD/REASON pre-scalers boost the sources
 *     (情愛 330→455, 歓楽 300→414, …).
 *
 * Numbers are pinned from the real settlement run (cross-checked by hand
 * against the ERB). They DIFFER from the clean-chara tests — that's the point.
 */

import { describe, it, expect, beforeAll } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveProjectPaths } from "./_helpers/manifest-coverage.js";
import { parseCharaStatsDir } from "../../importer/csv/index.js";
import { buildCharaSlot, emptyCharaSlotState, type GameState } from "../../runtime/state/index.js";
import { CommandCatalog, resolveCommand, type Rng } from "../../runtime/command/index.js";
import { registerDailyHandlers } from "../../runtime/command/handlers/index.js";
import { TALENT_ID } from "../../runtime/state/settlement.js";
import { mockEmptyWorldSnapshot } from "../../schemas/mock.js";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const { projectRoot } = resolveProjectPaths(testDir);

/** roll = 50 → normal-success arm for both 会話 (RAND:100) and 頭撫 (RAND:110). */
const normalRng: Rng = { next: () => 0, int: () => 50, pick: <T>(a: readonly T[]) => a[0]! };

let buildState: () => GameState;
beforeAll(async () => {
  const manifest = await parseCharaStatsDir(path.join(projectRoot, "CSV"));
  const reimu = manifest.entries.find((e) => e.id === 1)!;
  // Master 気力 is the player-side gate input for 300/309.
  const makeMaster = () => {
    const s = emptyCharaSlotState();
    s.BASE[1] = 88;
    return s;
  };
  buildState = () => {
    // `@RESET_CHARA` zeroes 情緒 (ムード) at new-game, so the loader leaves it
    // at 0. This proof deliberately exercises the 情緒-pre-scaler path, so we
    // explicitly raise 情緒 to its cap (1500) — the agitated state a real
    // playthrough reaches — to keep the pinned 情緒-boosted numbers meaningful.
    // 理性 (1000) is loaded at its cap by default (not a reset gauge).
    const reimuSlot = buildCharaSlot(reimu, "神社");
    reimuSlot.state.BASE[10] = 1500; // 情緒 (ムード)
    // Preserve the real relationship counters used by settlement while
    // satisfying COMF309's derived-亲热 gate.
    reimuSlot.state.TALENT[TALENT_ID.合意誤認] = 1;
    return {
      time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
      master: { charaNum: 0, location: "神社", state: makeMaster() },
      charas: { 1: reimuSlot },
      flagStore: {},
      money: 99999,
      eventLog: [],
      readOnlyMetadata: mockEmptyWorldSnapshot(),
    };
  };
});

function run(commandNo: number, ai = false, counterEnabled = false) {
  const cat = new CommandCatalog();
  registerDailyHandlers(cat);
  return resolveCommand(
    { kind: "ISSUE_COMMAND", actor: 0, commandNo, target: 1 },
    { ...buildState(), aiPresentationActive: ai },
    // Pin the base formulas independently of the separate counter draw.
    { catalog: cat, rng: normalRng, now: () => 0, counterEnabled },
  );
}

describe("real 霊夢 settlement (Phase 5.5 fidelity proof)", () => {
  it.each([false, true])("adds the counter PALAM but not another relationship award (AI %s)", ai => {
    const talk = run(300, ai, true);
    const touch = run(309, ai, true);
    expect(talk.state.charas[1]!.state.PALAM[20]).toBe(58);
    expect(talk.state.charas[1]!.state.CFLAG[2]).toBe(4);
    expect(touch.state.charas[1]!.state.PALAM[10]).toBe(46);
    expect(touch.state.charas[1]!.state.CFLAG[2]).toBe(0);
  });

  it("頭撫 (COMF309) on real 霊夢", () => {
    const r = run(309);
    expect(r.outcome).toBe("ok");
    const t = r.state.charas[1]!.state;
    expect(t.PALAM[20]).toBe(303); // 好意  (情緒-boosted + 高位 受動)
    expect(t.PALAM[10]).toBe(45); //  恭順  (情愛)
    expect(t.PALAM[11]).toBe(104); // 欲情  (情愛+欲情, 情緒-boosted)
    expect(t.PALAM[12]).toBe(13); //  屈服  ← 高位 branch (地位5000); clean never wrote this
    expect(t.PALAM[30]).toBe(222); // 反感
    expect(t.CFLAG[2]).toBe(0); //    好感度 (gain == 親密/好感 penalty)
    expect(t.TCVAR[304]).toBe(10); // 摸頭時刻
    // master gets the 高位-branch spillover (clean low-branch never did)
    expect(r.state.master.state.PALAM[10]).toBe(13); // 恭順
    expect(r.state.master.state.PALAM[11]).toBe(20); // 欲情
  });

  it("会話 (COMF300) on real 霊夢 (話術技能=1, 地位 高位)", () => {
    const r = run(300);
    expect(r.outcome).toBe("ok");
    const t = r.state.charas[1]!.state;
    expect(t.PALAM[20]).toBe(45); // 好意 (vs clean 34 — 話術技能=1 → ×0.40)
    expect(t.PALAM[21]).toBe(18); // 優越
    expect(t.PALAM[12]).toBe(2); //  屈服 ← 高位 branch signature (clean had 恭順, no 屈服)
    expect(t.CFLAG[2]).toBe(4); //   好感度
    expect(t.TCVAR[301]).toBe(65); // 会話累計 +75, then 10 elapsed minutes
    expect(run(300, true).state.charas[1]!.state.TCVAR[301]).toBe(75);
    expect(r.state.master.state.EXP[71]).toBe(1); // 会話経験
    expect(r.state.master.state.PALAM[10]).toBe(2); // 恭順 (高位 spillover)
  });
});
