import { describe, expect, it } from "vitest";
import { CommandCatalog } from "../../../../runtime/command/catalog.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import { resolveCommand } from "../../../../runtime/command/resolver.js";
import type { CommandContext } from "../../../../runtime/command/types.js";
import { gropeButtHandlerEntry } from "../../../../runtime/command/handlers/grope-butt.js";
import { oshitaoshiHandlerEntry } from "../../../../runtime/command/handlers/oshitaoshi.js";
import { comf330HandlerEntry } from "../../../../runtime/command/comf/defs/comf330.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, EQUIP_SLOT, FLAG_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { setTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { ROOM_CATALOG_BY_ID } from "../../../../runtime/world/room-catalog.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";

const entries = [gropeButtHandlerEntry, comf330HandlerEntry, oshitaoshiHandlerEntry];
function fixture(target = 1) {
  const state = buildEmptyGameState();
  state.homeLocation = state.master.location = "神社:居間";
  state.charas[target] = { charaNum: target, location: state.master.location, state: emptyCharaSlotState() };
  state.charas[target]!.state.EQUIP[EQUIP_SLOT.裙子] = 1;
  const catalog = new CommandCatalog();
  for (const entry of entries) catalog.register(entry);
  const ctx = (commandNo: number): CommandContext => ({
    state, actor: 0, target, commandNo, now: () => 0,
    rng: { next: () => 0, int: () => 0, pick: <T,>(a: readonly T[]) => a[0]! },
  });
  const usable = (commandNo: number) => availableCommands(catalog, state, target).find(a => a.commandNo === commandNo)?.usable;
  const gate = (commandNo: number) => entries.find(e => e.commandNo === commandNo)!.execCheck!(ctx(commandNo));
  return { state, catalog, ctx, usable, gate };
}

describe("upstream daily-touch and H-entry gates", () => {
  it("shows butt touch and skirt flip in normal play without an intimacy threshold", () => {
    const { usable } = fixture();
    expect(usable(310)).toBe(true);
    expect(usable(330)).toBe(true);
  });
  it("preserves butt touch in player-led H, but hides skirt flip and repeated H entry", () => {
    const { state, usable } = fixture();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1;
    expect(usable(310)).toBe(true);
    expect(usable(330)).toBe(false);
    expect(usable(350)).toBe(false);
  });
  it("retains partner-led reactions and blocks only the excluded touch bit", () => {
    const { state, usable } = fixture();
    state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    state.charas[1]!.state.CFLAG[CFLAG_ID.诶嘿嘿] = 2;
    expect(usable(310)).toBe(true);
    expect(usable(330)).toBe(true);
    state.charas[1]!.state.TCVAR[TCVAR_ID.MASTER_COUNTER制御] = 1;
    expect(usable(310)).toBe(false);
    expect(usable(330)).toBe(true);
    state.charas[1]!.state.TCVAR[TCVAR_ID.MASTER_COUNTER制御] = 1 << 7;
    expect(usable(330)).toBe(false);
  });
  it("allows Miyoi's skirt-flip working exception, without opening other working targets", () => {
    const normal = fixture();
    normal.state.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5;
    expect(normal.usable(310)).toBe(false);
    expect(normal.usable(330)).toBe(false);
    const miyoi = fixture(134);
    miyoi.state.charas[134]!.state.CFLAG[CFLAG_ID.行动] = 5;
    expect(miyoi.usable(310)).toBe(true);
    expect(miyoi.usable(330)).toBe(true);
  });
  it("requires an actual flippable garment", () => {
    const { state, usable } = fixture();
    for (const slot of [EQUIP_SLOT.裙子, EQUIP_SLOT.連衣裙, EQUIP_SLOT.和服, EQUIP_SLOT.裤子]) state.charas[1]!.state.EQUIP[slot] = 0;
    expect(usable(330)).toBe(false);
    expect(usable(310)).toBe(true);
  });
  it("honors the prank exception for a sleeping butt-touch target", () => {
    const { state, usable } = fixture();
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(usable(310)).toBe(false);
    state.charas[1]!.state.CFLAG[CFLAG_ID.恶作剧] = 1;
    expect(usable(310)).toBe(true);
    expect(usable(330)).toBe(false);
  });
  it("does not allow touch when the master's hands are occupied", () => {
    const { state, usable } = fixture();
    setTflag(state, TFLAG_ID.手使用中, 1);
    expect(usable(310)).toBe(false);
  });
  it.each(["working", "co-sleeping", "cowardice", "struggling", "other-kiss", "sleeping", "exhausted", "absent"])(
    "blocks H entry for %s in both the menu and direct resolution",
    (condition) => {
      const { state, catalog, usable } = fixture();
      const target = state.charas[1]!;
      if (condition === "working") target.state.CFLAG[CFLAG_ID.行动] = 5;
      if (condition === "co-sleeping") target.state.CFLAG[CFLAG_ID.陪睡中] = 1;
      if (condition === "cowardice") state.flagStore[FLAG_ID.甲斐性無] = 1;
      if (condition === "struggling") target.state.TCVAR[TCVAR_ID.随便] = 1;
      if (condition === "other-kiss") setTflag(state, TFLAG_ID.接吻マーク, 2);
      if (condition === "sleeping") target.state.CFLAG[CFLAG_ID.睡眠] = 1;
      if (condition === "exhausted") state.master.state.BASE[BASE_ID.気力] = 0;
      if (condition === "absent") target.location = "神社:境内";
      expect(usable(350)).toBe(false);
      const before = structuredClone(state);
      const result = resolveCommand({ ...mockIssueCommandIntent(0, 350), target: 1 }, state, { catalog, now: () => 0 });
      expect(result.outcome).toBe("blocked");
      expect(state).toEqual(before);
      expect(result.state.master.state.CFLAG[CFLAG_ID.诶嘿嘿]).toBeUndefined();
    },
  );
  it("blocks ordinary outings and permits both upstream love hotels and special events", () => {
    const { state, gate } = fixture();
    state.master.location = state.charas[1]!.location = "人間之里:寺子屋";
    expect(gate(350).ok).toBe(false);
    for (const roomId of [225, 935]) {
      state.master.location = state.charas[1]!.location = ROOM_CATALOG_BY_ID[roomId]!.location;
      expect(gate(350).ok).toBe(true);
    }
    state.master.location = state.charas[1]!.location = "人間之里:寺子屋";
    state.charas[1]!.state.TCVAR[TCVAR_ID.特殊事件] = 1;
    expect(gate(350).ok).toBe(true);
  });
  it("frozen targets bypass normal work gates, but H entry still requires sleep/stamina/courage", () => {
    const { state, usable } = fixture();
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.charas[1]!.state.CFLAG[CFLAG_ID.行动] = 5;
    expect(usable(310)).toBe(true);
    expect(usable(330)).toBe(true);
    expect(usable(350)).toBe(true);
    state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 1;
    expect(usable(350)).toBe(false);
    state.charas[1]!.state.CFLAG[CFLAG_ID.時間停止行動] = 0;
    state.flagStore[FLAG_ID.甲斐性無] = 1;
    expect(usable(350)).toBe(false);
  });
  it("settles a frozen skirt flip as TSP only, without ordinary effects or clock advancement", () => {
    const { state, ctx } = fixture();
    state.flagStore[FLAG_ID.時間停止] = 1;
    state.master.state.BASE[BASE_ID.TSP] = 100;
    const before = structuredClone(state);
    const result = comf330HandlerEntry.handler(ctx(330));
    expect(result.outcome).toBe("ok");
    expect(result.state.master.state.BASE[BASE_ID.TSP]).toBe(90);
    expect(result.state.charas).toEqual(before.charas);
    expect(result.state.time).toEqual(before.time);
    expect(result.state.master.state.PALAM).toEqual(before.master.state.PALAM);
    expect(state).toEqual(before);
  });
});
