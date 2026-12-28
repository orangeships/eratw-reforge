import { describe, expect, it } from "vitest";
import { lookHSceneProse } from "../../../runtime/world/h-scene-prose.js";
import { syncHInsertionChannel } from "../../../runtime/command/training-session.js";
import { buildHSettlementReceipt } from "../../../runtime/command/h-settlement-receipt.js";
import { settleHEjaculation } from "../../../runtime/command/h-v-a-settlement.js";
import { clothingIdByName } from "../../../runtime/state/clothing-catalog.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, EQUIP_SLOT, EX_ID, FLAG_ID, PALAM_ID, PALAMLV, TALENT_ID, TCVAR_ID, TEQUIP_ID } from "../../../runtime/state/settlement.js";

function hState() {
  const state = buildEmptyGameState();
  state.master.callName = "玩家";
  state.master.state.TALENT[TALENT_ID.性別] = 2;
  state.charas[900] = { charaNum: 900, location: state.master.location, state: emptyCharaSlotState() };
  state.charas[900].state.TALENT[TALENT_ID.性別] = 1;
  state.training = { target: 900, mode: "h", participants: [0, 900], startedAtTick: 0, startedDay: 0,
    lastTick: 0, lastCommandNo: 60, commandCount: 0, recentCommands: [] };
  return state;
}
type State = ReturnType<typeof hState>;
function text(state: State, id: string) { return lookHSceneProse(state, 900).find((section) => section.id === id)?.text; }

describe("upstream H LOOK_AT projection", () => {
  it("fails closed for absent, mismatched and out-of-room owners", () => {
    const state = hState();
    expect(lookHSceneProse(state, 901)).toEqual([]);
    state.charas[900]!.location = "elsewhere";
    expect(lookHSceneProse(state, 900)).toEqual([]);
    state.charas[900]!.location = state.master.location;
    state.training!.target = 901;
    expect(lookHSceneProse(state, 900)).toEqual([]);
    state.training = null;
    expect(lookHSceneProse(state, 900)).toEqual([]);
  });
  it("does not infer insertion from absent zero-default sparse fields", () => {
    const state = hState();
    expect(lookHSceneProse(state, 900).map((section) => section.id)).toEqual(["upper", "lower"]);
    state.charas[900]!.state.TCVAR[TCVAR_ID.V挿入管理] = 0;
    expect(text(state, "v")).toContain("玩家");
    expect(text(state, "belly")).toBeDefined();
    delete state.charas[900]!.state.TCVAR[TCVAR_ID.V挿入管理];
    expect(text(state, "v")).toBeUndefined();
  });
  it.each(["partner-led", "time-stop"] as const)("retains the current body layer in %s training", (mode) => {
    const state = hState();
    state.training!.mode = mode;
    expect(lookHSceneProse(state, 900).map((section) => section.id)).toEqual(["upper", "lower"]);
  });
  it.each(["v", "a"] as const)("does not describe reverse %s insertion as the player entering the target", (site) => {
    const state = hState();
    syncHInsertionChannel(state, 900, site, 900, { transferStain: false });
    expect(text(state, site)).toBeUndefined();
    expect(text(state, "belly")).toBeUndefined();
  });
  it.each([["v", TEQUIP_ID.振動棒], ["a", TEQUIP_ID.肛用振動棒], ["a", TEQUIP_ID.後庭拉珠]] as const)("projects %s toys without inventing a player insertion or belly motion", (site, id) => {
    const state = hState();
    state.charas[900]!.state.TEQUIP[id] = 1;
    expect(text(state, site)).toBeDefined();
    expect(text(state, site)).not.toContain("玩家");
    expect(text(state, "belly")).toBeUndefined();
  });
  it("tracks channel switches and removes stale cavity prose after withdrawal", () => {
    const state = hState();
    syncHInsertionChannel(state, 900, "v", 0, { transferStain: false });
    expect(text(state, "v")).toBeDefined();
    delete state.charas[900]!.state.TEQUIP[TEQUIP_ID.Ｖ性交];
    delete state.master.state.TEQUIP[TEQUIP_ID.Ｖ性交];
    state.charas[900]!.state.TCVAR[TCVAR_ID.V挿入管理] = -1;
    syncHInsertionChannel(state, 900, "a", 0, { transferStain: false });
    expect(text(state, "v")).toBeUndefined();
    expect(text(state, "a")).toBeDefined();
  });
  it("updates upper prose from desire, exposure and ongoing equipment", () => {
    const state = hState();
    const st = state.charas[900]!.state;
    expect(text(state, "upper")).toBe("赤裸的");
    st.PALAM[PALAM_ID.欲情] = PALAMLV[3]!;
    expect(text(state, "upper")).toContain("勃起着");
    st.TEQUIP[TEQUIP_ID.上半身着衣状況] = 1;
    st.TEQUIP[TEQUIP_ID.上半身裸露状態] = 1;
    st.TALENT[TALENT_ID.胸围] = 2;
    expect(text(state, "upper")).toContain("呼之欲出");
    st.TEQUIP[TEQUIP_ID.搾乳機] = 1;
    expect(text(state, "upper")).toContain("搾乳机");
    st.TEQUIP[TEQUIP_ID.乳頭夾] = 1;
    expect(text(state, "upper")).not.toContain("搾乳机");
    st.TEQUIP[TEQUIP_ID.揉胸] = 1;
    expect(text(state, "upper")).toContain("玩家");
  });
  it("uses the LOOK clothing order and blocks through-clothes erection with a bodysuit", () => {
    const state = hState();
    const st = state.charas[900]!.state;
    st.TEQUIP[TEQUIP_ID.上半身着衣状況] = 1;
    st.EQUIP[EQUIP_SLOT.上身衣服１] = 1;
    st.EQUIP[EQUIP_SLOT.上身衣服２] = 1;
    st.PALAM[PALAM_ID.欲情] = PALAMLV[15]!;
    expect(text(state, "upper")).toContain("即使隔着衣服");
    st.EQUIP[EQUIP_SLOT.ボディースーツ] = 1;
    expect(text(state, "upper")).not.toContain("勃起");
  });
  it.each([2, 3, 4])("refreshes naked lower lubrication at PALAMLV %i", (level) => {
    const state = hState();
    state.charas[900]!.state.PALAM[PALAM_ID.潤滑] = PALAMLV[level]!;
    expect(text(state, "lower")).not.toBe("赤裸着");
    syncHInsertionChannel(state, 900, "v", 0, { transferStain: false });
    expect(text(state, "lower")).toBe("赤裸着");
  });
  it("uses the last settled command for clothed/no-panties close observation", () => {
    const state = hState();
    const st = state.charas[900]!.state;
    st.CFLAG[CFLAG_ID.没穿内裤] = 1;
    st.TEQUIP[TEQUIP_ID.下半身着衣状況] = 1;
    st.EQUIP[EQUIP_SLOT.裙子] = 1;
    st.PALAM[PALAM_ID.潤滑] = PALAMLV[4]!;
    expect(text(state, "lower")).not.toContain("爱液沿腿流下");
    state.training!.lastCommandNo = 330;
    expect(text(state, "lower")).toContain("爱液沿腿流下");
  });
  it.each([["創口貼", "剥落"], ["貞操帯", "缝隙"], ["安全褲", "下坠"]])("preserves the source-specific %s underwear branch", (name, expected) => {
    const state = hState();
    const id = clothingIdByName(EQUIP_SLOT.下半身内衣１, name);
    expect(id).toBeDefined();
    state.charas[900]!.state.EQUIP[EQUIP_SLOT.下半身内衣１] = id!;
    state.charas[900]!.state.PALAM[PALAM_ID.潤滑] = PALAMLV[7]!;
    expect(text(state, "lower")).toContain(expected);
  });
  it.each([1, 2])("gates the source uterus-depth arm %i on the V cavity", (depth) => {
    const state = hState();
    state.charas[900]!.state.TEQUIP[TEQUIP_ID.子宮] = depth;
    expect(text(state, "v")).toBeUndefined();
    syncHInsertionChannel(state, 900, "v", 0, { transferStain: false });
    expect(text(state, "v")).toContain("下降着的子宫");
  });
  it.each([15, 35, 50, 75, 125, 250])("uses CURRENT combined residual fill at the %i percent boundary", (fill) => {
    const state = hState();
    // capacity(V+A)=2400, fill=300*S/(4800+S).
    const amount = Math.ceil(fill * 4800 / (300 - fill));
    const st = state.charas[900]!.state;
    st.EX[EX_ID.膣内精液] = 100000;
    expect(text(state, "belly")).toBeUndefined();
    st.EX[EX_ID.精液残量] = amount - 1;
    const below = text(state, "belly");
    st.EX[EX_ID.精液残量] = amount;
    expect(text(state, "belly")).toBeDefined();
    expect(text(state, "belly")).not.toBe(below);
    st.TALENT[TALENT_ID.妊娠] = 1;
    expect(text(state, "belly")).not.toBe(below);
  });
  it.each([30, 40, 60, 80])("uses pregnancy days %i without requiring an active insertion", (days) => {
    const state = hState();
    state.charas[900]!.state.CFLAG[CFLAG_ID.妊娠経過日数] = days;
    expect(lookHSceneProse(state, 900).find((section) => section.id === "belly")?.title).toBe("孕肚");
  });
  it("selects authored belly alternatives deterministically without state mutation", () => {
    const state = hState();
    syncHInsertionChannel(state, 900, "v", 0, { transferStain: false });
    const snapshot = structuredClone(state);
    const first = lookHSceneProse(state, 900);
    expect(lookHSceneProse(state, 900)).toEqual(first);
    expect(state).toEqual(snapshot);
    state.training!.commandCount = 1;
    expect(text(state, "belly")).not.toBe(first.find((section) => section.id === "belly")?.text);
    const ids = lookHSceneProse(state, 900).map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("never calls a stale or total volume a newly accepted deposit", () => {
    const state = hState();
    syncHInsertionChannel(state, 900, "v", 0, { transferStain: false });
    state.charas[900]!.state.TCVAR[TCVAR_ID.V被中出FLAG] = 1;
    state.charas[900]!.state.EX[EX_ID.膣内精液] = 9999;
    expect(text(state, "v")).not.toContain("mL");
  });
  it.each(["v", "a"] as const)("projects actual %s ejaculation through the receipt after the frame clears", (site) => {
    const before = hState();
    syncHInsertionChannel(before, 900, site, 0, { transferStain: false });
    before.master.state.BASE[BASE_ID.精力] = 5000;
    before.master.state.BASE[BASE_ID.射精] = 5000;
    before.master.state.MAXBASE[BASE_ID.射精] = 1000;
    const totalId = site === "v" ? EX_ID.膣内精液 : EX_ID.肛門内精液;
    before.charas[900]!.state.EX[totalId] = 9000;
    const after = structuredClone(before);
    after.turnContext = { frame: { actor: 0, target: 900, participants: [0, 900], commandNo: 60, sourceByChara: {}, nowExByChara: {}, args: [], results: [], roleAliases: {}, doubleMessageBlockedByChara: {} } };
    const settled = settleHEjaculation(after, { sender: 0, receiver: 900, channel: site, inside: true });
    after.lastHSettlement = buildHSettlementReceipt(before, after, { actor: 0, target: 900, commandNo: 60, frame: after.turnContext?.frame });
    const amount = after.charas[900]!.state.EX[totalId]! - 9000;
    expect(settled).toBeDefined();
    expect(amount).toBeGreaterThan(0);
    expect(after.lastHSettlement?.deposits).toContainEqual({ subject: 900, site, amount });
    delete after.turnContext;
    expect(text(after, site)).toContain(`${amount}mL`);
    after.charas[900]!.state.CFLAG[CFLAG_ID.生理周期] = 7;
    if (site === "v") expect(text(after, site)).toContain("危险日");
    after.time.tickValue += 1;
    expect(text(after, site)).not.toContain("mL");
  });
  it("does not select affectionate prose while asleep or time-stopped", () => {
    const state = hState();
    syncHInsertionChannel(state, 900, "v", 0, { transferStain: false });
    state.charas[900]!.state.TALENT[TALENT_ID.恋慕] = 1;
    expect(text(state, "v")).toContain("深情交合");
    state.flagStore[FLAG_ID.時間停止] = 1;
    expect(text(state, "v")).not.toContain("深情交合");
  });
});
