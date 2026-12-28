/**
 * Phase 7 — `oshitaoshi` handler (`COMF350 押し倒す`) — the H-mode entry gate.
 *
 * Pins the faithful core (ERB `COMF350 押し倒す.ERB`, normal-branch path):
 *   1. execCheck: target present, target not sleeping, master 気力 > 0.
 *   2. Consent gate (既成事實 bit 1 || 合意誤認).
 *   3. Mood/atmosphere gate: 情緒 ≥ 300 AND 親热 ≥ 2.
 *   4. On success: target+master 诶嘿嘿 = 1, 情緒 floor 300, TIME += 1.
 *   5. On mood fail: master 気力 -= 50, target 情緒 /= 2, TFLAG:194 = 4.
 *      The command still settles `ok` — upstream returns 1 here and lets
 *      MESSAGE_COM350 supply the refusal text.
 *   6. Input not mutated (handler is a pure function).
 *
 * Uses the direct-entry-fabrication pattern from `sleep.test.ts` to bypass
 * the 5A resolver's `target = actor` default and feed `target=1`.
 */

import { describe, it, expect } from "vitest";
import {
  CommandCatalog,
  type CommandContext,
  type ResolverDeps,
  resolveCommand,
} from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { oshitaoshiHandlerEntry } from "../../../../runtime/command/handlers/oshitaoshi.js";
import {
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  TALENT_ID,
} from "../../../../runtime/state/settlement.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";

/** Seed target chara 1 in the typical high-favor 灵梦 state used by
 *  other Phase-7 tests. */
function seedHappyReimu(state: ReturnType<typeof buildEmptyGameState>) {
  state.master.location = "神社";
  state.master.state.BASE[BASE_ID.気力] = 1500;
  state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 0;
  state.master.state.CFLAG[CFLAG_ID.既成事実] = 1 << 1; // bit 1 (H-consent)
  state.charas[1] = {
    charaNum: 1,
    location: "神社",
    state: {
      ...emptyCharaSlotState(),
      CFLAG: {
        [CFLAG_ID.好感度]: 60000, // +300 base
        [CFLAG_ID.既成事実]: 1 << 1,
        [CFLAG_ID.诶嘿嘿]: 0,
        [CFLAG_ID.睡眠]: 0,
      },
      ABL: {
        9 /*親密*/: 15, // +150
      },
      BASE: {
        [BASE_ID.情緒]: 1000, // +40
        [BASE_ID.理性]: 0, // +40
      },
      TALENT: {},
    },
  };
}

describe("command/handlers/oshitaoshi (COMF350 — H-mode entry gate)", () => {
  it("registerDailyHandlers includes the 押し倒す handler", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(350)).toBe(true);
  });

  it("success: consent + 情緒 1000 + high 親密 → 诶嘿嘿=1 on both, 情緒 clamped, TIME+=1", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);
    state.time.tickValue = 120;
    const before = state.time.tickValue;

    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 1,
      commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
      now: () => 0,
    };
    const result = oshitaoshiHandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    // Target 诶嘿嘿 flipped.
    expect(result.state.charas[1]?.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    // Master 诶嘿嘿 flipped.
    expect(result.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    // 情緒 unchanged (already 1000 ≥ 300, no clamp needed).
    expect(result.state.charas[1]?.state.BASE[BASE_ID.情緒]).toBe(1000);
    // TIME += 1 (ERB line 297-298, !FLAG:70 branch).
    expect(result.state.time.tickValue).toBe(before + 1);
    // Input not mutated.
    expect(state.charas[1]?.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    expect(state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
  });

  it("success: 風騷 bypass → 情緒 < 300 ignored, clamped to 300 (ERB line 158 GOTO OK)", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);
    state.charas[1]!.state.BASE[BASE_ID.情緒] = 250; // below 300
    state.charas[1]!.state.TALENT[TALENT_ID.風騷] = 1; // bypass

    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 1,
      commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
      now: () => 0,
    };
    const result = oshitaoshiHandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]?.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(result.state.charas[1]?.state.BASE[BASE_ID.情緒]).toBe(300);
  });

  it("no pre-seeded consent but enough goodwill → 抱き寄せ obtains consent and enters H", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.既成事実] = 0;

    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 1,
      commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
      now: () => 0,
    };
    const result = oshitaoshiHandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]?.state.CFLAG[CFLAG_ID.既成事実] ?? 0).toBe(1 << 1);
    expect(result.state.charas[1]?.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(result.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(1500);
  });

  it("insufficient goodwill without consent → remains outside H", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.既成事実] = 0;
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 0;
    state.charas[1]!.state.ABL = {};
    state.charas[1]!.state.BASE[BASE_ID.情緒] = 0;
    state.charas[1]!.state.BASE[BASE_ID.理性] = 1000;

    let kojoCollectionCount = 0;
    const result = oshitaoshiHandlerEntry.handler({
      state, actor: 0, target: 1, commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! }, now: () => 0,
      dialogueRouter: {
        collect: () => {
          kojoCollectionCount += 1;
          return [{ text: "请随意吧", form: "PRINTFORML", line: 1 }];
        },
      },
    });

    expect(result.outcome).toBe("blocked");
    expect(kojoCollectionCount).toBe(0);
    expect(result.state.charas[1]?.state.CFLAG[CFLAG_ID.既成事実] ?? 0).toBe(0);
    expect(result.state.charas[1]?.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
  });

  it("合意誤認 TALENT → consent satisfied (hConsentAcquired bypass)", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.既成事実] = 0;
    state.charas[1]!.state.TALENT[TALENT_ID.合意誤認] = 1;

    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 1,
      commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
      now: () => 0,
    };
    const result = oshitaoshiHandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]?.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
  });

  it("mood fail returns ok, routes its refusal through TFLAG:194, and never collects success COM350 kojo", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.既成事実] = 1 << 1; // consent OK
    state.charas[1]!.state.BASE[BASE_ID.情緒] = 100; // far below 300
    state.charas[1]!.state.ABL = {}; // zero ABL → 親熱 0

    let kojoCollectionCount = 0;
    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 1,
      commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
      now: () => 0,
      dialogueRouter: {
        collect: () => {
          kojoCollectionCount += 1;
          return [{ text: "请随意吧", form: "PRINTFORML", line: 1 }];
        },
      },
    };
    const result = oshitaoshiHandlerEntry.handler(ctx);

    // Upstream takes this branch to RETURN 1 with the refusal text coming from
    // MESSAGE_COM350 selected by TFLAG:194 — so the command settles "ok" and
    // emits no events of its own, rather than blocking with its own narration.
    expect(result.outcome).toBe("ok");
    expect(getTflag(result.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(4);
    expect(result.events).toEqual([]);
    expect(kojoCollectionCount).toBe(0);
    expect(result.events.some((event) => event.kind === "DIALOGUE_LINE" && event.text.includes("请随意吧"))).toBe(false);
    // 诶嘿嘿 NOT flipped.
    expect(result.state.charas[1]?.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(0);
    // Master 気力 -= 50.
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(1500 - 50);
    // Target 情緒 /= 2 (truncating: 100 / 2 = 50).
    expect(result.state.charas[1]?.state.BASE[BASE_ID.情緒]).toBe(50);
  });

  it("mood fail: 情緒 OK but 親熱 < 2 → settles ok with TFLAG:194 = 4", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.既成事実] = 1 << 1;
    state.charas[1]!.state.BASE[BASE_ID.情緒] = 500; // OK
    state.charas[1]!.state.ABL = {}; // → 態度 0 → 親熱 0
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 0; // low favor
    state.charas[1]!.state.TALENT = {}; // no talents

    const ctx: CommandContext = {
      state,
      actor: 0,
      target: 1,
      commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
      now: () => 0,
    };
    const result = oshitaoshiHandlerEntry.handler(ctx);

    expect(result.outcome).toBe("ok");
    expect(getTflag(result.state, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(4);
    expect(result.state.master.state.BASE[BASE_ID.気力]).toBe(1500 - 50);
  });

  it("time-stop bypasses consent and mood, without advancing the frozen clock", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.charas[1]!.state.CFLAG[CFLAG_ID.既成事実] = 0;
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 0;
    state.charas[1]!.state.ABL = {};
    state.charas[1]!.state.BASE[BASE_ID.情緒] = 0;
    const before = state.time.tickValue;

    const result = oshitaoshiHandlerEntry.handler({
      state, actor: 0, target: 1, commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! }, now: () => 0,
    });

    expect(result.outcome).toBe("ok");
    expect(result.state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(result.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBe(1);
    expect(result.state.time.tickValue).toBe(before);
  });
});

describe("oshitaoshi execCheck (ERB @COM_ABLE350 core)", () => {
  it("rejects target=0", () => {
    const state = buildEmptyGameState();
    const result = oshitaoshiHandlerEntry.execCheck!({
      state,
      actor: 0,
      target: 0,
      commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
      now: () => 0,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects sleeping target (ERB line 424-425)", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const result = oshitaoshiHandlerEntry.execCheck!({
      state,
      actor: 0,
      target: 1,
      commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
      now: () => 0,
    });
    expect(result.ok).toBe(false);
  });

  it("rejects master 気力 ≤ 0 (ERB line 427-428)", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);
    state.master.state.BASE[BASE_ID.気力] = 0;
    const result = oshitaoshiHandlerEntry.execCheck!({
      state,
      actor: 0,
      target: 1,
      commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
      now: () => 0,
    });
    expect(result.ok).toBe(false);
  });

  it("accepts awake target + 気力 > 0", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);
    const result = oshitaoshiHandlerEntry.execCheck!({
      state,
      actor: 0,
      target: 1,
      commandNo: 350,
      rng: { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! },
      now: () => 0,
    });
    expect(result.ok).toBe(true);
  });
});

describe("oshitaoshi end-to-end via resolver", () => {
  it("resolveCommand(350, happy 霊夢) flips 诶嘿嘿", () => {
    const state = buildEmptyGameState();
    seedHappyReimu(state);

    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    const deps: ResolverDeps = { catalog: cat, now: () => 0 };
    const result = resolveCommand(
      // mockIssueCommandIntent signature is (actor, commandNo); the
      // resolver defaults `target = actor` (5A contract), but our
      // handler reads `ctx.target`. For the end-to-end path the
      // resolver would need to propagate a real target — at the time
      // of writing, the 5A default keeps target=0. The dedicated
      // handler-direct tests above cover the target=1 case.
      mockIssueCommandIntent(0, 350),
      state,
      deps,
    );
    // The 5A resolver default-target will cause execCheck to reject
    // (target=0 → "需要目标角色在场"). The success-path coverage
    // lives in the handler-direct tests. This is a smoke test that
    // the handler is registered and reachable.
    expect(result.outcome).toBe("blocked");
  });
});
