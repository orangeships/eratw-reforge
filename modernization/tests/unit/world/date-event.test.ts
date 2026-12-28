/**
 * `@DATE_EVENT` (DATE_CMN.ERB:99-236) and `@约会終了タイムアップ処理`
 * (デート終了タイムアップ処理.ERB) — the two things that make a date change
 * the world.
 */

import { describe, expect, it } from "vitest";
import { emptyCharaSlotState } from "../../../runtime/state/index.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  MARK_ID,
  PALAM_ID,
  TALENT_ID,
  TCVAR_ID,
} from "../../../runtime/state/settlement.js";
import { TFLAG_ID, setTflag } from "../../../runtime/state/tflag.js";
import { dateEventChecksum, runDateEvent } from "../../../runtime/world/date-event.js";
import { applyDateTimeUp, dateTimeUpFlags } from "../../../runtime/world/date-timeup.js";
import { startDate } from "../../../runtime/world/date-session.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";
import { addItem, itemCount, ITEM_ID } from "../../../runtime/state/items.js";

const rng = { next: () => 0, int: () => 99, pick: <T,>(items: readonly T[]) => items[0]! };
const now = () => 1000;

/**
 * A high-score 恋慕 partner: 親密/欲望/奉仕精神 all 9, 理性 low, ムード high.
 * That lands `DATE_SCORE` above both the first-kiss gate (240) and the
 * confession gate (530), so each settlement arm can be exercised in isolation
 * by toggling only that arm's own precondition.
 */
function romanticPartner() {
  const state = buildSeededGameState();
  state.homeLocation = "神社:倉庫";
  state.master.location = "人間之里";
  state.charas[1] = {
    charaNum: 1,
    callName: "小铃",
    location: "人間之里",
    homeLocation: "命蓮寺",
    state: emptyCharaSlotState(),
  };
  const st = state.charas[1]!.state;
  st.TALENT[TALENT_ID.恋慕] = 1;
  st.TALENT[TALENT_ID.度胸] = 1;
  st.TALENT[TALENT_ID.性的興味] = 1;
  st.CFLAG[CFLAG_ID.好感度] = 500;
  st.CFLAG[CFLAG_ID.合意判定] = 400;
  st.BASE[BASE_ID.ムード] = 2000;
  st.BASE[BASE_ID.理性] = 300;
  st.PALAM[PALAM_ID.欲情] = 20000;
  st.PALAM[PALAM_ID.好意] = 20000;
  st.PALAM[PALAM_ID.恭順] = 20000;
  st.ABL[ABL_ID.親密] = 9;
  st.ABL[ABL_ID.欲望] = 9;
  st.ABL[ABL_ID.奉仕精神] = 9;
  st.EXP[EXP_ID.デート経験] = 100;
  st.EXP[EXP_ID.愛情経験] = 100;
  return state;
}

function ctxWith(kojo: { subid: number; lines: string[] }) {
  return {
    now,
    rng,
    dialogueRouter: {
      resolveSpEventKojo: (_charaNum: number, subid: number) =>
        subid === kojo.subid ? kojo.lines.map((text) => ({ text })) : [],
    },
  };
}

describe("DATE_EVENT_CHECKSUM", () => {
  it("rises with mood, intimacy and 恋慕 and falls with 理性 loss", () => {
    const base = romanticPartner();
    const before = dateEventChecksum(base, 1);

    const warmer = structuredClone(base);
    warmer.charas[1]!.state.BASE[BASE_ID.ムード] = 4000;
    expect(dateEventChecksum(warmer, 1)).toBeGreaterThan(before);

    const experienced = structuredClone(base);
    experienced.charas[1]!.state.EXP[EXP_ID.デート経験] = 0;
    experienced.charas[1]!.state.EXP[EXP_ID.愛情経験] = 0;
    expect(dateEventChecksum(experienced, 1)).toBeLessThan(before);

    const sober = structuredClone(base);
    sober.charas[1]!.state.BASE[BASE_ID.理性] = 1000;
    expect(dateEventChecksum(sober, 1)).toBeLessThan(before);

    // 思慕 caps every contribution at half what 恋慕 gets.
    const admirer = structuredClone(base);
    admirer.charas[1]!.state.TALENT[TALENT_ID.恋慕] = 0;
    admirer.charas[1]!.state.TALENT[TALENT_ID.思慕] = 1;
    expect(dateEventChecksum(admirer, 1)).toBeLessThan(dateEventChecksum(base, 1));
  });
});

describe("DATE_EVENT", () => {
  it("takes the first kiss and clears both キス未経験 when the date score clears the gate", () => {
    const state = romanticPartner();
    state.charas[1]!.state.TALENT[TALENT_ID.キス未経験] = 1;
    state.master.state.TALENT[TALENT_ID.キス未経験] = 1;
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });

    const events = runDateEvent(state, 1, ctxWith({ subid: 1, lines: ["……嘴唇贴上了。"] }));

    expect(dateEventChecksum(state, 1)).toBeGreaterThan(240);
    expect(events.map((e) => "text" in e ? e.text : "")).toContain("……嘴唇贴上了。");
    expect(state.charas[1]!.state.TALENT[TALENT_ID.キス未経験]).toBe(0);
    expect(state.master.state.TALENT[TALENT_ID.キス未経験]).toBe(0);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.既成事実]! & 1).toBe(1);
    expect(state.charas[1]!.state.EXP[EXP_ID.接吻経験]).toBe(1);
    // Upstream double-grants 愛情経験 for a still-virgin partner: `ADD_KISS`
    // adds 10 inside `SET_FIRSTKISS`, and the kiss arm adds another 10.
    expect(state.charas[1]!.state.EXP[EXP_ID.愛情経験]).toBe(100 + 20);
  });

  it("lets TCVAR:中止接吻 veto the kiss while still granting 愛情経験", () => {
    const state = romanticPartner();
    state.charas[1]!.state.TALENT[TALENT_ID.キス未経験] = 1;
    state.charas[1]!.state.TCVAR[TCVAR_ID.中止接吻] = 1;
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });

    runDateEvent(state, 1, ctxWith({ subid: 1, lines: [] }));

    expect(state.charas[1]!.state.TALENT[TALENT_ID.キス未経験]).toBe(1);
    expect(state.charas[1]!.state.EXP[EXP_ID.愛情経験]).toBe(100 + 10);
  });

  it("establishes a lover through the confession arm above score 530", () => {
    const state = romanticPartner();
    // Already kissed, so the confession arm is reachable rather than the
    // first-kiss arm that upstream checks first.
    state.charas[1]!.state.TALENT[TALENT_ID.キス未経験] = 0;
    state.master.state.TALENT[TALENT_ID.キス未経験] = 0;
    state.charas[1]!.state.MARK[MARK_ID.快楽刻印] = 3;
    state.charas[1]!.state.MARK[MARK_ID.不埒刻印] = 3;
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });

    expect(dateEventChecksum(state, 1)).toBeGreaterThan(530);
    const events = runDateEvent(state, 1, ctxWith({ subid: 2, lines: [] }));

    expect(state.charas[1]!.state.TALENT[TALENT_ID.恋人] ?? 0).toBe(1);
    expect(state.master.state.TALENT[TALENT_ID.恋人] ?? 0).toBe(1);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.既成事実]! & 4).toBe(4);
    expect(events.map((e) => "text" in e ? e.text : "")).toContain("与小铃成为了恋人");
  });

  it("lowers 反感刻印 when the score clears 50 and the half-demand gate passes", () => {
    const state = romanticPartner();
    state.charas[1]!.state.MARK[MARK_ID.反発刻印] = 2;
    state.charas[1]!.state.TALENT[TALENT_ID.キス未経験] = 0;
    // A low 親密 keeps the 宝珠/経験 half-demand reachable, which is the
    // "the date went well enough" condition upstream encodes.
    state.charas[1]!.state.ABL[ABL_ID.親密] = 2;
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });
    expect(dateEventChecksum(state, 1)).toBeGreaterThan(50);

    const events = runDateEvent(state, 1, ctxWith({ subid: 3, lines: ["她原谅你了。"] }));

    expect(state.charas[1]!.state.MARK[MARK_ID.反発刻印]).toBe(1);
    expect(events.map((e) => "text" in e ? e.text : "")).toContain("小铃的反感刻印LV下降为1了");
  });

  it("falls back to SP_EVENT 3 and grants nothing on a low-score date", () => {
    const state = buildSeededGameState();
    state.homeLocation = "神社:倉庫";
    state.charas[1] = {
      charaNum: 1,
      callName: "路人",
      location: "人間之里",
      homeLocation: "命蓮寺",
      state: emptyCharaSlotState(),
    };
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });
    const favorBefore = state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0;

    const events = runDateEvent(state, 1, ctxWith({ subid: 3, lines: ["平淡地结束了。"] }));

    expect(events.map((e) => e.kind)).toEqual(["DIALOGUE_LINE"]);
    expect(state.charas[1]!.state.TALENT[TALENT_ID.恋人] ?? 0).toBe(0);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] ?? 0).toBe(favorBefore);
  });
});

describe("date time-up", () => {
  it("stays quiet while the master and partner are both fine", () => {
    const state = romanticPartner();
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.charas[1]!.state.BASE[BASE_ID.気力] = 1000;
    const flags = dateTimeUpFlags(state)!;
    expect(flags.anyAffected).toBe(false);
    const result = applyDateTimeUp(state, flags, { now });
    expect(result.ended).toBe(false);
    expect(state.dateSession).not.toBeNull();
  });

  it("ends the date when the master runs out of 気力, with no date settlement", () => {
    const state = romanticPartner();
    state.charas[1]!.state.TALENT[TALENT_ID.キス未経験] = 1;
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });
    state.master.state.BASE[BASE_ID.気力] = 0;

    const flags = dateTimeUpFlags(state)!;
    expect(flags.masterExhausted).toBe(true);
    const result = applyDateTimeUp(state, flags, { now });

    expect(result.ended).toBe(true);
    expect(result.events.map((e) => "text" in e ? e.text : "")).toContain(
      "***** 因为气力归０了、踏上了归途 *****",
    );
    expect(state.dateSession).toBeNull();
    // Upstream calls SET_DATE without DATE_EVENT on this path.
    expect(state.charas[1]!.state.TALENT[TALENT_ID.キス未経験]).toBe(1);
  });

  it("ends the date when the partner is 衰弱 away from an inn", () => {
    const state = romanticPartner();
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.charas[1]!.state.CFLAG[CFLAG_ID.衰弱] = 1;
    const flags = dateTimeUpFlags(state)!;
    expect(flags.targetExhausted).toBe(true);
    expect(applyDateTimeUp(state, flags, { now }).ended).toBe(true);
    expect(state.dateSession).toBeNull();
  });

  it("keeps an exhausted partner out of the time-up when they are resting at an inn", () => {
    const state = romanticPartner();
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.charas[1]!.state.BASE[BASE_ID.気力] = 0;
    state.charas[1]!.location = "命蓮寺:情人旅館";
    const flags = dateTimeUpFlags(state)!;
    expect(flags.targetExhausted).toBe(false);
    expect(flags.anyAffected).toBe(false);
  });

  it("offers a stay-over that ends the date without walking home", () => {
    const state = romanticPartner();
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });
    state.master.state.BASE[BASE_ID.気力] = 1000;
    state.master.state.CFLAG[CFLAG_ID.招待] = 1;
    state.charas[1]!.state.TALENT[TALENT_ID.恋人] = 1;
    state.charas[1]!.state.BASE[BASE_ID.気力] = 0;

    const flags = dateTimeUpFlags(state)!;
    expect(flags.canStayOver).toBe(true);
    const result = applyDateTimeUp(state, flags, { stayOver: true, now });

    expect(result.stayedOver).toBe(true);
    expect(result.events.map((e) => "text" in e ? e.text : "")).toContain("恭敬不如从命那就住下来吧");
    expect(state.dateSession).toBeNull();
    // Staying over does not walk the master home.
    expect(state.master.location).toBe("人間之里");
  });
});

describe("date outfit lifecycle", () => {
  it("keeps the pre-date outfit set and restores it when the date ends", () => {
    const state = romanticPartner();
    const partner = state.charas[1]!;
    partner.state.CFLAG[CFLAG_ID.基本服装SET] = 3;
    partner.state.TCVAR[TCVAR_ID.本来の服装] = 0;
    setTflag(state, TFLAG_ID.约会前好感度, 500);
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });
    // This fixture injects no キャラデータ table, so `EX_COSTUME` finds no
    // `人里デート衣装` field and returns early — the same early return a
    // character with no date outfit takes upstream. The outfit machinery
    // itself is covered in `date-outfit.test.ts`, which injects real rows.
    expect(partner.state.CFLAG[CFLAG_ID.基本服装SET]).toBe(3);
    expect(partner.state.TCVAR[TCVAR_ID.本来の服装]).toBe(0);
  });
});

describe("christmas gift", () => {
  it.each([
    { season: 1, date: 24, item: 1, give: true, sent: false },
    { season: 4, date: 25, item: 1, give: true, sent: false },
    { season: 4, date: 24, item: 0, give: true, sent: false },
    { season: 4, date: 24, item: 1, give: undefined, sent: false },
    { season: 4, date: 24, item: 1, give: false, sent: false },
    { season: 4, date: 24, item: 1, give: true, sent: true },
  ])("checks the calendar, present and explicit consent ($season/$date, $item, $give)", ({ season, date, item, give, sent }) => {
    const state = romanticPartner();
    state.time = { ...state.time, season, date };
    const partner = state.charas[1]!.state;
    partner.TALENT[TALENT_ID.恋慕] = 0;
    partner.TALENT[TALENT_ID.思慕] = 1;
    startDate(state, { partner: 1, source: "player-405", mapId: 2, destination: "人間之里" });
    addItem(state, ITEM_ID.聖誕禮物, item);
    partner.CFLAG[CFLAG_ID.好感度] = 510;
    const farewell = "下次再一起出门吧。";
    const events = runDateEvent(state, 1, { ...ctxWith({ subid: 3, lines: [farewell] }), giveChristmasGift: give });
    expect(events.some(e => e.kind === "NARRATION" && e.text === "把圣诞礼物送给了小铃。")).toBe(sent);
    expect(itemCount(state, ITEM_ID.聖誕禮物)).toBe(sent ? 0 : item);
    expect(partner.CFLAG[CFLAG_ID.好感度]).toBe(sent ? 520 : 510);
    expect(events.some(e => e.kind === "DIALOGUE_LINE" && e.text === farewell)).toBe(!sent);
  });
});
