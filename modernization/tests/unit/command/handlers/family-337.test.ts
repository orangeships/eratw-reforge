import { describe, expect, it, vi } from "vitest";
import { CommandCatalog, resolveCommand, type CommandContext } from "../../../../runtime/command/index.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import { resolveCommandDisplayName } from "../../../../runtime/command/display-name.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { family337HandlerEntry as entry } from "../../../../runtime/command/handlers/family-337.js";
import { createRng } from "../../../../runtime/command/rng.js";
import { createGameStateKojoHostRegistry } from "../../../../runtime/kojo/host-registry.js";
import { type ChildAction, familyMemberKey, setFamilyDisplay } from "../../../../runtime/state/child-activity.js";
import { emptyCharaSlotState, type GameState } from "../../../../runtime/state/game-state.js";
import { migrateGameState } from "../../../../runtime/state/game-state-migration.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from "../../../../runtime/state/settlement.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { advanceChildActivities, INDEPENDENT_CHILD_ROOMS, interactableChildren } from "../../../../runtime/world/child-activity.js";
import { locationToRoomId, roomIdToLocation } from "../../../../runtime/world/room-id-location.js";
import { roomCatalogEntryForId } from "../../../../runtime/world/room-catalog.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

const catalog = new CommandCatalog();
registerDailyHandlers(catalog);
function setup(action?: ChildAction, age = 70, parent = 36) {
  const s = buildSeededGameState();
  s.time = { tickValue: 106 * 1440 + 540, dayIndex: 106, hourOfDay: 9, season: 2, date: 9 };
  s.master.location = "神社:居間";
  s.charas = {};
  for (const id of [parent, 8]) {
    const slot = { charaNum: id, state: emptyCharaSlotState(), callName: "来客" + id, location: s.master.location };
    s.charas[id] = slot;
    slot.state.CFLAG[CFLAG_ID.自宅位置] = locationToRoomId(s.master.location)!;
    slot.state.CFLAG[CFLAG_ID.起床時間] = 360;
    slot.state.CFLAG[CFLAG_ID.就寝時間] = 1320;
  }
  for (const slot of [s.master, ...Object.values(s.charas)]) {
    for (const stat of [BASE_ID.気力, BASE_ID.体力]) {
      slot.state.BASE[stat] = 700;
      slot.state.MAXBASE[stat] = 1000;
    }
  }
  s.charas[parent]!.state.TALENT[TALENT_ID.育児中] = 1;
  s.charas[parent]!.state.ABL[ABL_ID.親密] = 2;
  s.children = { [parent]: [{ id: 1, mother: parent, father: 0, sex: 1, name: "小月",
    birthdayDay: 107 - age, love: 199, independent: false,
    ...(action && { activity: { action, hunger: 80, tick: s.time.tickValue } }) }] };
  setFamilyDisplay(s, true);
  s.selectedKojoVariants = { [parent]: parent === 36 ? "1" : "0" };
  return s;
}
const ctx = (state: GameState): CommandContext => ({
  state, actor: 0, target: 8, commandNo: 337, now: () => 0, rng: createRng(1),
});
const run = (s: GameState, pick?: number) => resolveCommand({
  type: "issue_command", commandNo: 337, target: 8,
  ...(pick === undefined ? {} : { promptAnswer: { kind: "pick_one" as const, value: pick } }),
}, s, { catalog, now: () => 0, rng: createRng(2) });

describe("COM337 family visits", () => {
  it("gates the option, time stop, training, co-sleep and exhaustion; reads never advance activities", () => {
    const s = setup("玩具");
    const snapshot = structuredClone(s);
    expect(availableCommands(catalog, s, 0, () => 1).find(c => c.commandNo === 337)?.usable).toBe(true);
    expect(resolveCommandDisplayName(337, s, 8)).toContain("小月");
    expect(entry.prompt!(ctx(s))).toBeNull();
    expect(s).toEqual(snapshot);
    for (const change of [
      () => setFamilyDisplay(s, false),
      () => s.flagStore[FLAG_ID.時間停止] = 1,
      () => s.master.state.CFLAG[CFLAG_ID.诶嘿嘿] = 1,
      () => s.master.state.CFLAG[CFLAG_ID.陪睡中] = 1,
      () => s.master.state.BASE[BASE_ID.気力] = 0,
      () => s.children = {},
    ]) {
      Object.assign(s, structuredClone(snapshot));
      change();
      expect(entry.execCheck(ctx(s)).ok).toBe(false);
      expect(run(s).outcome).toBe("blocked");
    }
  });

  it("replays a sibling pick against the current scene, with no stale default or focus spillover", () => {
    const s = setup("玩具");
    const list = s.children![36]!;
    list.push({ ...list[0]!, id: 2, name: "小雪", love: 300 });
    const before = structuredClone(s);
    expect(entry.prompt!(ctx(s))?.options.map(o => o.id)).toEqual([1036, 2036]);
    expect(run(s).outcome).toBe("blocked");
    expect(run(s, 1037).outcome).toBe("blocked");
    expect(s).toEqual(before);
    const result = run(s, familyMemberKey(list[1]!));
    expect(result.outcome).toBe("ok");
    const n = result.state;
    expect(n.children![36]!.map(c => c.love)).toEqual([199, 301]);
    expect(n.time.tickValue).toBe(s.time.tickValue + 10);
    expect(n.turnContext?.frame?.target).toBe(0);
    expect(getTflag(n, TFLAG_ID.描写中の兒童)).toBe(2036);
    expect(getTflag(n, TFLAG_ID.SELECTCOM的分岐)).toBe(3);
    expect(getTflag(n, TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐)).toBe(2);
    expect(n.charas[8]!.state.PALAM).toEqual(s.charas[8]!.state.PALAM);
    expect(n.charas[36]!.state.PALAM).not.toEqual(s.charas[36]!.state.PALAM);
    expect(s).toEqual(before);
  });

  it.each([[-1, -1], [199, 1], [200, 2], [299, 2], [300, 3], [399, 3], [400, 4]])(
    "uses pre-increment love %i for tier %i", (love, expected) => {
      const s = setup("玩具");
      s.children![36]![0]!.love = love;
      const next = run(s).state;
      expect(getTflag(next, TFLAG_ID.SELECTCOM的分岐)).toBe(expected);
      expect(next.children![36]![0]!.love).toBe(love + 1);
    });

  it.each([true, false])("school visits never grant distant parents credit and retain their authored line with AI %s", ai => {
    const s = setup();
    if (ai) s.aiPresentationActive = true;
    expect(interactableChildren(s)).toHaveLength(0);
    s.master.location = roomIdToLocation(222)!;
    const collect = vi.fn(() => [{ text: "上课时间到了。", form: "PRINTFORMW" as const, line: 1 }]);
    expect(interactableChildren(s)[0]?.activity.action).toBe("授業");
    const result = resolveCommand({ type: "issue_command", target: 8, commandNo: 337 }, s, {
      catalog, rng: createRng(2), now: () => 0, dialogueRouter: { collect },
    });
    expect(result.outcome).toBe("ok");
    expect(collect).toHaveBeenCalledTimes(1);
    expect(collect).toHaveBeenCalledWith(36, 337, expect.anything(), expect.anything());
    expect(result.events.filter(e => e.kind === "DIALOGUE_LINE")).toHaveLength(1);
    expect(result.state.turnContext?.familyVisit).toBeUndefined();
    expect(result.state.children![36]![0]!.love).toBe(ai ? 199 : 200);
    expect(result.state.charas[36]!.state.PALAM).toEqual(s.charas[36]!.state.PALAM);
    const host = createGameStateKojoHostRegistry({ state: result.state });
    expect(host.readStringArray!({ name: "CHILD_ACT", indices: [36, 1] }).status).toBe("unsupported");
  });

  it.each([true, false])("keeps the ten-minute action and separates offline food, XP, love and parent SOURCE with AI %s", ai => {
    const s = setup("吃飯");
    if (ai) s.aiPresentationActive = true;
    const n = run(s).state;
    expect(n.time.tickValue).toBe(s.time.tickValue + 10);
    expect(n.master.state.BASE[BASE_ID.気力]).toBe(ai ? 700 : 730);
    expect(n.master.state.BASE[BASE_ID.体力]).toBe(ai ? 700 : 730);
    expect(n.master.state.TCVAR[TCVAR_ID.空腹時刻] ?? 0).toBe(ai ? 0 : s.time.tickValue + 20);
    expect(n.children![36]![0]!.love).toBe(ai ? 199 : 200);
    if (ai) expect(n.charas[36]!.state.PALAM).toEqual(s.charas[36]!.state.PALAM);
    const s2 = setup("勉強", 95);
    if (ai) s2.aiPresentationActive = true;
    const next = run(s2).state;
    expect((next.master.state.EXP[EXP_ID.学習経験] ?? 0) - (s2.master.state.EXP[EXP_ID.学習経験] ?? 0)).toBe(ai ? 0 : 1);
    const infant = setup("吃飯", 24);
    expect(run(infant).state.master.state.BASE[BASE_ID.気力]).toBe(700);
    expect(run(setup("吃飯", 25)).state.master.state.BASE[BASE_ID.気力]).toBe(730);
  });

  it("never sends an unreviewed variant or a birth-record write to the generic dialogue router", () => {
    for (const parent of [15, 42, 139]) {
      const s = setup("玩具", 56, parent);
      const collect = vi.fn(() => []);
      const result = resolveCommand({ type: "issue_command", target: parent, commandNo: 337 }, s, {
        catalog, rng: createRng(2), now: () => 1, dialogueRouter: { collect },
      });
      expect(result.outcome).toBe("ok");
      expect(collect).not.toHaveBeenCalled();
      expect(result.state.children![parent]![0]!.sex).toBe(1);
    }
  });
});

describe("CHILD_MOVEMENT", () => {
  it("keeps hunger and actions distinct per child; idempotent ticks and save round trips", () => {
    const s = setup("玩具", 30);
    const child = s.children![36]![0]!;
    child.activity!.hunger = 170;
    s.children![36]!.push({ ...child, id: 2, activity: { ...child.activity!, hunger: 15 } });
    s.time.tickValue += 20;
    advanceChildActivities(s);
    expect(s.children![36]!.map(c => c.activity!.hunger)).toEqual([180, 35]);
    const saved = structuredClone(s.children);
    advanceChildActivities(s);
    expect(s.children).toEqual(saved);
    const restored = migrateGameState(JSON.parse(JSON.stringify(s)), setup()).state;
    expect(restored.children).toEqual(saved);
    s.time.tickValue += 10;
    advanceChildActivities(s);
    expect(child.activity!.action).toBe("吃飯");
    s.aiPresentationActive = true;
    const snapshot = structuredClone(s.children);
    s.time.tickValue += 30;
    advanceChildActivities(s);
    expect(s.children).toEqual(snapshot);
    const corrupted = structuredClone(s);
    Object.assign(corrupted.children![36]![0]!.activity!, { action: "unknown" });
    expect(migrateGameState(corrupted, setup()).state.children![36]![0]!.activity).toBeUndefined();
  });

  it("handles preparation, arrival, classes and the trip home without duplicating a transition", () => {
    const s = setup();
    const c = s.children![36]![0]!;
    for (const [minute, expected] of [[410, "吃飯"], [430, "支度"], [470, "登校"], [480, "授業"], [842, "帰宅"]] as const) {
      s.time.tickValue = s.time.dayIndex * 1440 + minute;
      advanceChildActivities(s);
      expect(c.activity?.action).toBe(expected);
      advanceChildActivities(s);
      expect(c.activity?.action).toBe(expected);
    }
  });

  it("remaps every legacy home area to a built room and only visits independent children on eligible days", () => {
    expect(new Set(INDEPENDENT_CHILD_ROOMS).size).toBe(32);
    for (const id of INDEPENDENT_CHILD_ROOMS) {
      expect(roomCatalogEntryForId(id)?.status).toBe("built");
      expect(locationToRoomId(roomIdToLocation(id)!)).toBe(id);
    }
    const s = setup("散歩", 122);
    const child = s.children![36]![0]!;
    child.independent = true;
    child.activity!.area = 7;
    s.master.location = roomIdToLocation(INDEPENDENT_CHILD_ROOMS[7])!;
    s.flagStore[FLAG_ID.每日变更事件] = 30;
    expect(interactableChildren(s)).toHaveLength(0);
    s.flagStore[FLAG_ID.每日变更事件] = 805;
    expect(interactableChildren(s)).toHaveLength(1);
    const result = run(s);
    expect(result.outcome).toBe("ok");
    expect(result.state.children![36]![0]!.love).toBe(199);
    expect(result.state.charas[36]!.state.PALAM).toEqual(s.charas[36]!.state.PALAM);
  });
});
