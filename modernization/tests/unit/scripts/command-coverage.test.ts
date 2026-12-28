/**
 * Phase 7.5 — command coverage guard test.
 *
 * The anti-leak backstop. Re-derives the coverage from the real ERB +
 * modern trees (same logic as `scripts/command-coverage.ts`) and
 * asserts the three invariants that mean "nothing got dropped":
 *
 *   1. **No fabricated commands** — every modern commandNo maps to a
 *      real upstream COMF<NNN>.ERB. A typo or hallucinated id fails.
 *   2. **No unexpected duplicates** — only the documented
 *      ALLOWED_DUPS (305/306/311/312 bespoke-wins) may collide.
 *   3. **Coverage floor** — done count never drops below the floor.
 *      Raise the floor as commands get ported; a regression trips it.
 *
 * This test is why the coverage report can't silently drift: even if
 * someone forgets to regenerate `out/command-coverage.md`, CI / the
 * full suite still catches a fabricated id or a dropped command.
 *
 * Regenerate the report after porting a command:
 *   `COMMAND_COVERAGE_CLI=1 npx tsx scripts/command-coverage.ts`
 */

import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import * as path from "node:path";
import {
  extractUpstreamCommandNo,
  isSyntheticNav,
  extractCommandNosFromSource,
  extractCommandDeclarations,
  familyOf,
  collectUpstreamCommands,
  collectDoneCommands,
  computeCoverage,
  ALLOWED_DUPS,
} from "../../../scripts/command-coverage.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(here, "../../../..");
const COMF_ROOT = path.resolve(
  REPO,
  "eratw-sub-modding-main/ERB/コマンド関連/COMF",
);
const HANDLERS_DIR = path.resolve(
  REPO,
  "modernization/runtime/command/handlers",
);
const DEFS_DIR = path.resolve(REPO, "modernization/runtime/command/comf/defs");

/** Current coverage floor. Raise (never lower) as commands get ported.
 *  A drop below this = a command was lost or a regression.
 *  145 -> 147 (Phase 7.5 §3F): COMF414 食事を取る + COMF415 食事をふるまう.
 *  147 -> 148 (Phase 7.5 §3E follow-up): COMF332 お酒をふるまう.
 *  148 -> 150 (Phase 7.5 daily batch): COMF440 待つ + COMF495 空を眺める.
 *  150 -> 153 (Phase 7 Wave 0): COMF201/999/270 sentinels.
 *  153 -> 154 (Phase 7 Wave 1): COMF441 授業を受ける.
 *  154 -> 155 (Phase 7 Wave 1): COMF364 豆まき (multi-target bespoke).
 *  155 -> 168 (Phase 7 Wave 2a): 13 upstream-disabled stubs
 *    (423/424/426/425/490/429/430/446/352/498/366/367/365).
 *  168 -> 172 (Phase 7 Wave 2b): 4 casino MVP stubs (631/632/633/634).
 *  172 -> 175 (Phase 7 Wave 2c): COMF413 料理を作る (B9 picker) +
 *    COMF610 食事デート + COMF615 お弁当を食べる (deterministic date-meal).
 *  175 -> 179 (Phase 7 Wave 3a): COMF603 手を繋ぐ + COMF605 寄り道する
 *    (deterministic date-stroll) + COMF650 git (joke noop) + COMF613
 *    お金稼ぎする (disabled-stub, @COM_ABLE613 RETURN 0).
 *  179 -> 182 (Phase 7 Wave 3b): COMF614 食料品店 + COMF618 花屋 +
 *    COMF622 八百屋 (B9 picker village produce/food shops).
 *  182 -> 187 (Phase 7 Wave 4a): SM fist/anal ComfDef batch — COMF141
 *    フィストファック + 142 アナルフィスト + 146 浣腸器 + 147 拡張バルーン
 *    + 148 アナル電極.
 *  187 -> 191 (Phase 7 Wave 4b): SM oral/service/titfuck — COMF140
 *    イラマチオ + 143 両穴フィスト + 145 アナル奉仕 + 150 胸の谷間.
 *  191 -> 194 (Phase 7 Wave 4c): foreplay/positions — COMF9 自慰 +
 *    COMF22 誘い受ける + COMF79 小人オナホ.
 *  194 -> 197 (Phase 7 Wave 4d): H-mode toggles — COMF50 ゴム装着 +
 *    COMF51 避妊薬 + COMF24 攻守交替 (bespoke EQUIP/TCVAR/CFLAG toggles).
 *  197 -> 208 (Phase 7 Wave 4e): family 7 mode-machine cluster — COMF351
 *    連れ出す / 353 イタズラ / 354 添い寝 / 355 時間停止 / 356 物陰に誘う /
 *    357 セフレ契約 (blocked) / 358 他者変身 (noop) / 360 身を任せる /
 *    361 抵抗 / 368 自由行動 (blocked) / 850 抜け出す.
 *  208 -> 210 (Phase 7 Wave 4f): H-mode thrust — COMF317 腰を動かす (V) +
 *    COMF318 腰を動かす（Ａ） (Ｖ/Ａコンボ + 射精部位 + 快Ｃ/快Ｖ/快Ａ).
 *  210 -> 213 (Phase 7 Wave 4g): foreplay — COMF19 キス（継続） +
 *    COMF23 ピロートーク + COMF25 二穴愛撫.
 *  213 -> 214 (Phase 7 Wave 4i): COMF233 五重绝顶魔法 (DLC-gated magic).
 *  214 -> 220 (Phase 7 Wave 4h): Wave 4 H-mode remainder — COMF144 放尿
 *    (full faithful) + COMF71 二穴挿し / 122 助手を犯させる / 185 助手を犯す /
 *    511 二本フェラ / 26 抜く (faithful BLOCKED on TEQUIP/ASSI subsystem gap). */
// 4980: 255 registered COMF plus 337 (family), 484 (watermelon) and 497 (trainer).
const DONE_FLOOR = 258;

describe("command-coverage — pure helpers", () => {
  it("extractUpstreamCommandNo pulls the leading COMF<digits>", () => {
    expect(extractUpstreamCommandNo("COMF310 尻を撫でる.ERB")).toBe(310);
    expect(extractUpstreamCommandNo("COMF60 手淫.ERB")).toBe(60);
    expect(extractUpstreamCommandNo("COMF445 採集する.ERB")).toBe(445);
  });

  it("rejects non-command files", () => {
    expect(extractUpstreamCommandNo("COOKING_UI.ERB")).toBeNull();
    expect(extractUpstreamCommandNo("DISHDATA.ERB")).toBeNull();
    expect(extractUpstreamCommandNo("FISH.ERH")).toBeNull();
    expect(extractUpstreamCommandNo("侵入.ERB")).toBeNull();
    // KOJO range file — prefix digit 270 but defines no @COM270.
    expect(extractUpstreamCommandNo("COMF270-299KOJO.ERB")).toBe(270);
    // (the @COM-label check in collectUpstreamCommands filters this one)
  });

  it("isSyntheticNav flags modern-only nav ids (>= 10000)", () => {
    expect(isSyntheticNav(10701)).toBe(true);
    expect(isSyntheticNav(12130)).toBe(true);
    expect(isSyntheticNav(999)).toBe(false);
    expect(isSyntheticNav(445)).toBe(false);
  });

  it("extractCommandNosFromSource pulls every commandNo declaration", () => {
    const src = `
      export const a = { commandNo: 310, handler: () => {} };
      const b: HandlerEntry = { commandNo: 12001, handler: () => {} };
      // commandNo: 999 in a comment should still match (regex is dumb)
    `;
    expect(extractCommandNosFromSource(src).sort((a, b) => a - b)).toEqual([
      310, 999, 12001,
    ]);
  });

  it("counts real declarations twice but excludes private submodes and battle receipts", () => {
    const src = `
      // commandNo: 999
      const submode: HandlerEntry = { commandNo: 448, handler() {} };
      export const trap: HandlerEntry = { commandNo: 448, handler: submode.handler };
      export const battle = { commandNo: 483, handler() {
        const summary = { commandNo: 483 as const };
        return { commandResult: { commandNo: 483 }, summary };
      }};
      export const clash = makeSimpleComfHandler({ commandNo: 483, handler() {} });
      const movement = [{ commandNo: 12001 }, { commandNo: 12002 }];
      export const fallback = { commandNo: 497 } satisfies HandlerEntry;
    `;
    expect(extractCommandDeclarations(src)).toEqual([448, 483, 483, 12001, 12002, 497]);
  });

  it("familyOf buckets by range", () => {
    expect(familyOf(0)).toMatch(/H愛撫/);
    expect(familyOf(100)).toMatch(/SM系/);
    expect(familyOf(445)).toMatch(/日常 activity/);
    expect(familyOf(618)).toMatch(/外出系/);
  });

  it("computeCoverage flags fabricated + splits allowed/unexpected dups", () => {
    const upstream = new Set([300, 301, 310, 445]);
    const doneRaw = [300, 301, 445, 445, 999 /* fabricated */];
    const cov = computeCoverage(upstream, doneRaw, [445]);
    expect(cov.fabricated).toEqual([999]);
    expect(cov.notDone).toEqual([310]);
    // 445 dup is NOT in allowed set → unexpected.
    expect(cov.duplicates).toEqual([445]);
    expect(cov.allowedDups).toEqual([]);
  });

  it("ALLOWED_DUPS is the bespoke-wins set (touch + 演奏 orchestrator)", () => {
    expect([...ALLOWED_DUPS].sort((a, b) => a - b)).toEqual([305, 306, 311, 312, 416]);
  });
});

describe("command-coverage — real-tree invariants (the anti-leak guard)", () => {
  // The real-tree scan walks the full ERB COMF dir + handlers + defs. Under
  // the full suite (228 files, heavy jsdom env setup) it can exceed the 5s
  // default; give these I/O-bound guards headroom.
  const TREE_TIMEOUT = 30000;

  it("every done command maps to a real upstream COMF (no fabricated ids)", async () => {
    const { numbers: upstream } = await collectUpstreamCommands(COMF_ROOT);
    const { numbers: doneRaw, duplicates } = await collectDoneCommands(
      HANDLERS_DIR,
      DEFS_DIR,
    );
    const cov = computeCoverage(upstream, doneRaw, duplicates);
    expect(cov.fabricated, `fabricated command ids: ${cov.fabricated.join(", ")}`).toEqual([]);
  }, TREE_TIMEOUT);

  it("no UNEXPECTED duplicate commandNo (only ALLOWED_DUPS may collide)", async () => {
    const { numbers: upstream } = await collectUpstreamCommands(COMF_ROOT);
    const { numbers: doneRaw, duplicates } = await collectDoneCommands(
      HANDLERS_DIR,
      DEFS_DIR,
    );
    const cov = computeCoverage(upstream, doneRaw, duplicates);
    expect(cov.duplicates, `unexpected dups: ${cov.duplicates.join(", ")}`).toEqual([]);
  }, TREE_TIMEOUT);

  it("counts only the live catalog, including formerly orphaned 89/96", async () => {
    const { numbers } = await collectDoneCommands(HANDLERS_DIR, DEFS_DIR);
    expect(numbers).toContain(89);
    expect(numbers).toContain(96);
    expect(numbers).toContain(337);
    expect(numbers).toContain(484);
    expect(numbers).toContain(497);
    expect(new Set(numbers).size).toBe(numbers.length);
  }, TREE_TIMEOUT);

  it(`done count >= floor ${DONE_FLOOR} (regression backstop)`, async () => {
    const { numbers: upstream } = await collectUpstreamCommands(COMF_ROOT);
    const { numbers: doneRaw, duplicates } = await collectDoneCommands(
      HANDLERS_DIR,
      DEFS_DIR,
    );
    const cov = computeCoverage(upstream, doneRaw, duplicates);
    expect(cov.counts.done).toBeGreaterThanOrEqual(DONE_FLOOR);
  }, TREE_TIMEOUT);

  it("reports the current coverage snapshot (informational)", async () => {
    const { numbers: upstream } = await collectUpstreamCommands(COMF_ROOT);
    const { numbers: doneRaw, duplicates } = await collectDoneCommands(
      HANDLERS_DIR,
      DEFS_DIR,
    );
    const cov = computeCoverage(upstream, doneRaw, duplicates);
    // eslint-disable-next-line no-console
    console.log(
      `coverage: ${cov.counts.done}/${cov.counts.upstream} done, ${cov.counts.notDone} not done, ${cov.allowedDups.length} allowed dups`,
    );
    // Sanity: upstream is the known ~270 COMF command set.
    expect(cov.counts.upstream).toBeGreaterThan(250);
    expect(cov.counts.upstream).toBeLessThan(300);
  }, TREE_TIMEOUT);
});
