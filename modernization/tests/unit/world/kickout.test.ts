import { describe, it, expect } from "vitest";
import {
  kickOutOfBedroom,
  evaluateKickoutGate,
  findKickoutDestination,
  kickoutSuppressedByPermission,
} from "../../../runtime/world/kick-out.js";
import {
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import { emptyCharaSlotState, type GameState, type CharaSlot } from "../../../runtime/state/index.js";
import { type DialogueRouter, type KojoLine } from "../../../runtime/kojo/types.js";
import type { Rng } from "../../../runtime/command/types.js";

const NOW = () => 1_000_000;

function masterSleeping(): GameState {
  return {
    time: { tickValue: 60 * 23, dayIndex: 0, hourOfDay: 23, date: 1, season: 1 },
    master: {
      charaNum: 0,
      location: "神社:霊夢私室",
      state: (() => { const s = emptyCharaSlotState(); s.CFLAG[CFLAG_ID.睡眠] = 1; return s; })(),
    },
    charas: {},
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: { mock: true } as GameState["readOnlyMetadata"],
  };
}

function makeOwner(charaNum: number, home = "神社:霊夢私室"): CharaSlot {
  return {
    charaNum,
    callName: `角色${charaNum}`,
    location: home,
    homeLocation: home,
    state: emptyCharaSlotState(),
  };
}

function stubDialogueRouter(): DialogueRouter {
  return {
    collect() { return []; },
    resolveEventKojo(charaNum: number, arm: number, _state: GameState, _rng: Rng, args: readonly number[]): KojoLine[] {
      return [{ form: "PRINTFORMW", line: 0, text: `[KOJO ch=${charaNum} arm=${arm} args=${args.join(",")}]` }];
    },
    resolveSpEventKojo() { return []; },
  };
}

function stubRng(): Rng {
  return { next: () => 0.5, int: (m: number) => Math.min(0, m - 1), pick: <T>(a: readonly T[]) => a[0]! };
}

describe("evaluateKickoutGate", () => {
  it("suppresses kick when owner location != master location", () => {
    const state = masterSleeping();
    state.master.location = "神社:霊夢私室";
    const owner = makeOwner(1, "神社:庫房");
    owner.location = "神社:庫房";
    const gate = evaluateKickoutGate(state, owner);
    expect(gate.kick).toBe(false);
    expect(gate.reason).toBe("location mismatch");
  });

  it("suppresses kick when owner is not at their initial position", () => {
    const state = masterSleeping();
    // Master shares the owner's CURRENT room (庫房) so the location-match
    // gate (step 3) passes and the "not at initial position" gate (step 4)
    // is the one that fires — the owner is at 庫房, not their 私室.
    state.master.location = "神社:庫房";
    const owner = makeOwner(1, "神社:霊夢私室");
    owner.location = "神社:庫房";
    const gate = evaluateKickoutGate(state, owner);
    expect(gate.kick).toBe(false);
    expect(gate.reason).toBe("owner not at initial position");
  });

  it("suppresses kick when owner is in deep sleep", () => {
    const state = masterSleeping();
    state.master.location = "神社:霊夢私室";
    const owner = makeOwner(1, "神社:霊夢私室");
    owner.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const gate = evaluateKickoutGate(state, owner);
    expect(gate.kick).toBe(false);
    expect(gate.reason).toBe("!SHIRAHU(ARG)");
  });

  it("suppresses kick when owner is 同行", () => {
    const state = masterSleeping();
    state.master.location = "神社:霊夢私室";
    const owner = makeOwner(1, "神社:霊夢私室");
    owner.state.CFLAG[CFLAG_ID.同行] = 1;
    const gate = evaluateKickoutGate(state, owner);
    expect(gate.kick).toBe(false);
    expect(gate.reason).toBe("同行");
  });

  it("suppresses kick when owner is 出禁", () => {
    const state = masterSleeping();
    state.master.location = "神社:霊夢私室";
    const owner = makeOwner(1, "神社:霊夢私室");
    owner.state.CFLAG[CFLAG_ID.出禁] = 1;
    const gate = evaluateKickoutGate(state, owner);
    expect(gate.kick).toBe(false);
    expect(gate.reason).toBe("出禁");
  });

  it("fires kick when owner is awake at home with sleeping master", () => {
    const state = masterSleeping();
    state.master.location = "神社:霊夢私室";
    const owner = makeOwner(1, "神社:霊夢私室");
    const gate = evaluateKickoutGate(state, owner);
    // Debug aid: surface the reason if it accidentally fails.
    if (!gate.kick) console.error("UNEXPECTED reason:", gate.reason);
    expect(gate.kick).toBe(true);
  });
});

describe("kickoutSuppressedByPermission", () => {
  it("suppresses kick when owner is 恋人 (恋慕)", () => {
    const state = masterSleeping();
    const owner = makeOwner(1);
    owner.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(kickoutSuppressedByPermission(state, owner)).toBe(true);
  });

  it("suppresses kick when owner is 恋人 (愛欲)", () => {
    const state = masterSleeping();
    const owner = makeOwner(1);
    owner.state.TALENT[TALENT_ID.愛欲] = 1;
    expect(kickoutSuppressedByPermission(state, owner)).toBe(true);
  });

  it("suppresses kick when global hypnosis > 50", () => {
    const state = masterSleeping();
    state.flagStore[FLAG_ID.催眠強度] = 80;
    const owner = makeOwner(1);
    expect(kickoutSuppressedByPermission(state, owner)).toBe(true);
  });

  it("suppresses kick when 睡眠姦経験 > 300", () => {
    const state = masterSleeping();
    const owner = makeOwner(1);
    owner.state.EXP[EXP_ID.睡眠姦経験] = 350;
    expect(kickoutSuppressedByPermission(state, owner)).toBe(true);
  });

  it("suppresses kick when 勃然大怒 flag is set", () => {
    const state = masterSleeping();
    const owner = makeOwner(1);
    owner.state.CFLAG[CFLAG_ID.勃然大怒] = 1;
    expect(kickoutSuppressedByPermission(state, owner)).toBe(true);
  });

  it("suppresses kick when owner is mid-诶嘿嘿", () => {
    const state = masterSleeping();
    const owner = makeOwner(1);
    owner.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(kickoutSuppressedByPermission(state, owner)).toBe(true);
  });

  it("suppresses kick when 夜這い bit 8 is set", () => {
    const state = masterSleeping();
    const owner = makeOwner(1);
    owner.state.CFLAG[CFLAG_ID.夜這い] = 1 << 8;
    expect(kickoutSuppressedByPermission(state, owner)).toBe(true);
  });

  it("does NOT suppress for a low-affinity NPC", () => {
    const state = masterSleeping();
    const owner = makeOwner(1);
    expect(kickoutSuppressedByPermission(state, owner)).toBe(false);
  });
});

describe("findKickoutDestination", () => {
  it("returns a same-map reachable room", () => {
    const state = masterSleeping();
    state.master.location = "神社:霊夢私室";
    state.homeLocation = "神社:居間";
    const dest = findKickoutDestination(state);
    expect(dest).not.toBe("神社:霊夢私室");
    expect(dest.startsWith("神社:")).toBe(true);
  });
});

describe("kickOutOfBedroom (integration)", () => {
  it("returns kicked=false when gates fail", () => {
    const state = masterSleeping();
    state.master.location = "神社:霊夢私室";
    const owner = makeOwner(1, "神社:霊夢私室");
    owner.state.CFLAG[CFLAG_ID.同行] = 1;
    const out = kickOutOfBedroom(state, owner, NOW);
    expect(out.kicked).toBe(false);
    expect(out.events).toEqual([]);
    expect(out.finalMasterLocation).toBe("神社:霊夢私室");
  });

  it("fires NARRATION + EVENT-3-7-1 KOJO + moves master out", () => {
    const state = masterSleeping();
    state.master.location = "神社:霊夢私室";
    const owner = makeOwner(1, "神社:霊夢私室");
    // NOTE: 诶嘿嘿==1 would SUPPRESS the kick (寝室許可 追い出されない arm,
    // SLEEP.ERB:472) — so it is intentionally left 0 here. The kick body's
    // ENDUFUFU_ALL only runs once the gate passes (owner 诶嘿嘿 already 0).
    const out = kickOutOfBedroom(state, owner, NOW, {
      dialogueRouter: stubDialogueRouter(),
      rng: stubRng(),
    });
    expect(out.kicked).toBe(true);
    const narr = out.events.find((e) => e.kind === "NARRATION");
    expect(narr).toBeDefined();
    if (narr && narr.kind === "NARRATION") expect(narr.text).toContain("赶出来了");
    const dialogue = out.events.find((e) => e.kind === "DIALOGUE_LINE");
    expect(dialogue).toBeDefined();
    if (dialogue && dialogue.kind === "DIALOGUE_LINE") {
      expect(dialogue.text).toContain("arm=3");
      expect(dialogue.text).toContain("7,1");
    }
    expect(owner.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0).toBe(0);
    expect(out.finalMasterLocation).not.toBe("神社:霊夢私室");
    expect(state.master.state.CFLAG[CFLAG_ID.睡眠]).toBe(1);
  });

  it("records TCVAR:追い出され地点", () => {
    const state = masterSleeping();
    state.master.location = "神社:霊夢私室";
    const owner = makeOwner(1, "神社:霊夢私室");
    kickOutOfBedroom(state, owner, NOW);
    expect(state.master.state.TCVAR[TCVAR_ID.追い出され地点]).toBe(1);
  });

  it("does NOT kick (and preserves 夜這い) when the sneak-success bit is set", () => {
    // 夜這い bit 8 = "侵入成功" → 寝室許可(ARG,1) grants a stay
    // (SLEEP.ERB:478 `SIF GETBIT(CFLAG:ARG:夜這い, 8) RETURNF 1`), so the
    // kick is suppressed. The clear (CLEARBIT 夜這い,8) in the kick body is
    // therefore unreachable for the owner in this arm — faithful to upstream.
    const state = masterSleeping();
    state.master.location = "神社:霊夢私室";
    const owner = makeOwner(1, "神社:霊夢私室");
    owner.state.CFLAG[CFLAG_ID.夜這い] = (1 << 8) | 0x01;
    const out = kickOutOfBedroom(state, owner, NOW);
    expect(out.kicked).toBe(false);
    expect(state.master.location).toBe("神社:霊夢私室");
    // Bit 8 (and everything else) preserved — no kick, no clear.
    expect((owner.state.CFLAG[CFLAG_ID.夜這い] ?? 0) & (1 << 8)).toBe(1 << 8);
    expect((owner.state.CFLAG[CFLAG_ID.夜這い] ?? 0) & 0x01).toBe(1);
  });

  it("does NOT fire when owner is 恋人", () => {
    const state = masterSleeping();
    state.master.location = "神社:霊夢私室";
    const owner = makeOwner(1, "神社:霊夢私室");
    owner.state.TALENT[TALENT_ID.恋慕] = 1;
    const out = kickOutOfBedroom(state, owner, NOW);
    expect(out.kicked).toBe(false);
    expect(state.master.location).toBe("神社:霊夢私室");
  });
});
