/**
 * TEQUIP per-chara equipment modeling — regression suite.
 *
 * Pins the namespace fix: toy/PLAY/condom/kiss equipment lives in
 * `state.TEQUIP` (per-chara, like worn clothes in `state.EQUIP`), NOT in
 * `state.EQUIP` whose slots 11-22 are clothing pieces (裤子/下身衣服/連衣裙/…).
 * Before the fix, COMF42 etc. wrote toy ids into EQUIP — colliding with the
 * outfit and silently wiping a pants-wearing chara's clothes.
 *
 * Covers:
 *   1. equipping a toy never touches clothing slots (independent namespaces)
 *   2. toggle on/off
 *   3. continuous toy SOURCE reads TEQUIP: a pants-wearing chara gets no
 *      bonus; a toy-equipped one gets exactly +100 快Ｃ (settleSourcePalam)
 *   4. COMF50's condom lands in master TEQUIP where the live static-router
 *      `妊娠可否` gate reads it — closing the former read/write mismatch
 *      (handler wrote EQUIP[35], gate read TEQUIP[35]).
 */

import { describe, it, expect } from "vitest";
import type { GameState } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import {
  EQUIP_SLOT,
  SOURCE_ID,
  TEQUIP_ID,
} from "../../../runtime/state/settlement.js";
import {
  isEquipped,
  readTequip,
  setEquipped,
  toggleEquipped,
  writeTequip,
  EQUIPMENT_IDS,
} from "../../../runtime/state/tequip.js";
import { recomputeExposure } from "../../../runtime/state/clothing-write.js";
import { settleSourcePalam } from "../../../runtime/command/source-check.js";
import { condom50HandlerEntry } from "../../../runtime/command/handlers/h-toggles.js";
import { addItem } from "../../../runtime/state/items.js";
import { resolveKojoNode, type KojoNode } from "../../../runtime/kojo/index.js";
import type { CommandContext } from "../../../runtime/command/types.js";

const ITEM_CONDOM = 45;

/** Deterministic RNG (mirrors static-router.test.ts). */
const rng = { next: () => 0.5, int: (max: number) => 0, pick: <T>(a: readonly T[]) => a[0]! };

function withChara1(): GameState {
  const s = buildEmptyGameState();
  s.charas[1] = { charaNum: 1, location: "0", state: emptyCharaSlotState() };
  return s;
}

function comfCtx(state: GameState, commandNo: number, target = 1): CommandContext {
  return { state, actor: 0, target, commandNo, rng, now: () => 0 };
}

describe("state/tequip — per-chara equipment namespace", () => {
  it("treats an omitted TEQUIP bag as empty and creates it on write", () => {
    const s = withChara1();
    const state = s.charas[1]!.state as unknown as { TEQUIP?: Record<number, number> };
    delete state.TEQUIP;

    expect(readTequip(s.charas[1]!, TEQUIP_ID.避孕套)).toBe(0);
    writeTequip(s.charas[1]!, TEQUIP_ID.避孕套, 1);
    expect(s.charas[1]!.state.TEQUIP[TEQUIP_ID.避孕套]).toBe(1);
  });

  it("source settlement remains safe for a partial chara without TEQUIP", () => {
    const s = withChara1();
    const state = s.charas[1]!.state as unknown as { TEQUIP?: Record<number, number> };
    delete state.TEQUIP;

    expect(() => settleSourcePalam(s, s.charas[1]!, s.master, { [SOURCE_ID.快Ｃ]: 100 })).not.toThrow();
  });

  it("equipping a toy never touches the clothing slots (independent namespaces)", () => {
    const s = withChara1();
    s.charas[1]!.state.EQUIP[EQUIP_SLOT.裤子] = 5; // wearing pants (piece 5)
    const next = toggleEquipped(s, 1, TEQUIP_ID.陰蒂夾);

    const c = next.charas[1]!;
    expect(c.state.TEQUIP[TEQUIP_ID.陰蒂夾]).toBe(1); // toy equipped
    expect(c.state.EQUIP[EQUIP_SLOT.裤子]).toBe(5); // pants untouched
    // recomputeExposure still registers the pants (not the toy) on TEQUIP:0.
    recomputeExposure(c);
    // PANTS_NG bit (0b1000) + ずらし不可 (0b0100) — pants, not a toy.
    expect(c.state.TEQUIP[TEQUIP_ID.下半身着衣状況] & 0b1000).toBe(0b1000);
  });

  it("toggleEquipped flips on then off, leaving the input untouched", () => {
    const s = withChara1();
    const on = toggleEquipped(s, 1, TEQUIP_ID.拘束);
    expect(on.charas[1]!.state.TEQUIP[TEQUIP_ID.拘束]).toBe(1);
    expect(isEquipped(on.charas[1]!, TEQUIP_ID.拘束)).toBe(true);

    const off = toggleEquipped(on, 1, TEQUIP_ID.拘束);
    expect(off.charas[1]!.state.TEQUIP[TEQUIP_ID.拘束]).toBe(0);
    expect(isEquipped(off.charas[1]!, TEQUIP_ID.拘束)).toBe(false);
    // The original input state was never mutated.
    expect(s.charas[1]!.state.TEQUIP[TEQUIP_ID.拘束] ?? 0).toBe(0);
  });

  it("setEquipped writes explicitly to TEQUIP (never EQUIP)", () => {
    const s = withChara1();
    setEquipped(s.charas[1]!, TEQUIP_ID.口球, true);
    expect(s.charas[1]!.state.TEQUIP[TEQUIP_ID.口球]).toBe(1);
    expect(s.charas[1]!.state.EQUIP[EQUIP_SLOT.裤子]).toBe(undefined);
    setEquipped(s.charas[1]!, TEQUIP_ID.口球, false);
    expect(s.charas[1]!.state.TEQUIP[TEQUIP_ID.口球]).toBe(0);
  });

  it("EQUIPMENT_IDS covers only the toggleable equipment range (not exposure flags)", () => {
    // The toy ids (11-20/25/29-35/45) numerically overlap EQUIP clothing slots
    // (裤子=11 …) BY DESIGN — the two live in different per-chara namespaces.
    // The real invariant: EQUIPMENT_IDS never includes the exposure/undress
    // flags (0/1/3/5) that clothing-write.ts manages, and covers the toys.
    for (const id of EQUIPMENT_IDS) {
      expect(id).toBeGreaterThan(5);
    }
    expect(EQUIPMENT_IDS).toContain(TEQUIP_ID.陰蒂夾);
    expect(EQUIPMENT_IDS).toContain(TEQUIP_ID.拘束);
    expect(EQUIPMENT_IDS).toContain(TEQUIP_ID.野外PLAY);
    expect(EQUIPMENT_IDS).toContain(TEQUIP_ID.避孕套);
    expect(EQUIPMENT_IDS).toContain(TEQUIP_ID.継続接吻);
  });
});

describe("state/tequip — continuous toy SOURCE reads TEQUIP (source-check)", () => {
  it("a pants piece alone contributes no toy continuous SOURCE; a toy adds exactly 快Ｃ +100", () => {
    const { s, t } = (() => {
      const st = withChara1();
      return { s: st, t: st.charas[1]! };
    })();
    t.state.EQUIP[EQUIP_SLOT.裤子] = 5; // dressed — must NOT read as 陰蒂夾.
    const p = s.master;

    const dressed = settleSourcePalam(s, t, p, { [SOURCE_ID.快Ｃ]: 200 });
    t.state.TEQUIP[TEQUIP_ID.陰蒂夾] = 1; // equip the toy on top.
    const equipped = settleSourcePalam(s, t, p, { [SOURCE_ID.快Ｃ]: 200 });

    // Continuous source is added after the pre-scaling loop, so the delta is
    // exactly +100 快Ｃ regardless of FAVOR/TECH scaling.
    expect(equipped[SOURCE_ID.快Ｃ]).toBe((dressed[SOURCE_ID.快Ｃ] ?? 0) + 100);
  });
});

describe("state/tequip — condom write/read parity with the live KOJO gate", () => {
  it("COMF50 writes master TEQUIP[35], and the static-router 妊娠可否 gate sees it", () => {
    // COMF50 on: consumes a condom + sets TEQUIP:避孕套.
    const on = withChara1();
    addItem(on, ITEM_CONDOM, 3);
    const after = condom50HandlerEntry.handler(comfCtx(on, 50));
    expect(after.state.master.state.TEQUIP[TEQUIP_ID.避孕套]).toBe(1);

    // The live gate (`pregnancy_possible` in static-router.ts) reads the SAME
    // slot: condom ON → chara 1 not pregnant-eligible → the IF arm stays silent.
    const node: KojoNode = {
      type: "if",
      arms: [
        {
          predicate: {
            kind: "truthy",
            value: { kind: "pregnancy_possible", subject: { kind: "number", value: 1 } },
          },
          body: { type: "lines", lines: [{ text: "PREGNANT", form: "PRINT", line: 1 }] },
        },
      ],
    };
    const onLines = resolveKojoNode(node, 1, after.state, rng);
    expect(onLines).toHaveLength(0);

    // Condom OFF → eligible → the arm fires.
    const off = withChara1();
    const offLines = resolveKojoNode(node, 1, off, rng);
    expect(offLines.map((l) => l.text)).toContain("PREGNANT");
  });
});
