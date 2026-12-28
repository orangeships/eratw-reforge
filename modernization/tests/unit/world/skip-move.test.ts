import { describe, it, expect } from "vitest";
import {
  planSkipMoveEncounters,
  skipMoveSteps,
  startSkipMove,
  resolveWalkEncounter,
  walkMinutes,
} from "../../../runtime/world/skip-move.js";
import {
  CFLAG_ID,
  BASE_ID,
  FLAG_ID,
  TALENT_ID,
} from "../../../runtime/state/settlement.js";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../runtime/state/index.js";
import type { DialogueRouter, KojoLine } from "../../../runtime/kojo/types.js";
import type { Rng } from "../../../runtime/command/types.js";
import { mockEmptyWorldSnapshot } from "../../../schemas/mock.js";

function chara(charaNum: number, location: string, callName?: string): CharaSlot {
  return { charaNum, location, callName, state: emptyCharaSlotState() };
}
function makeState(masterLoc: string, npcs: CharaSlot[]): GameState {
  const charaMap: Record<number, CharaSlot> = {};
  for (const c of npcs) charaMap[c.charaNum] = c;
  return {
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8, date: 1, season: 1 },
    master: chara(0, masterLoc),
    charas: charaMap,
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}
const texts = (evs: { kind: string; text?: string }[]) =>
  evs.filter((e) => e.kind === "NARRATION").map((e) => (e as { text: string }).text);
const dialogueTexts = (evs: { kind: string; text?: string }[]) =>
  evs.filter((e) => e.kind === "DIALOGUE_LINE").map((e) => (e as { text: string }).text);

const zeroRng: Rng = { next: () => 0, int: () => 0, pick: <T>(arr: readonly T[]) => arr[0]! };

const event4Router: DialogueRouter = {
  collect: () => [],
  resolveSpEventKojo: () => [],
  resolveEventKojo(charaNum, arm, _state, _rng, args): KojoLine[] {
    return [{ text: `K${charaNum}:EVENT${arm}:${args?.join(",") ?? ""}`, form: "PRINTFORMW", line: 1 }];
  },
};

describe("skipMoveSteps / planSkipMoveEncounters", () => {
  it("estimates and charges the same extra path time when carrying Wakasagihime's pool", () => {
    const build = () => {
      const mermaid = chara(93, "神社:本堂", "若鹭姬");
      mermaid.state.CFLAG[CFLAG_ID.同行] = 60;
      const state = makeState("神社:本堂", [mermaid]);
      state.master.state.BASE[BASE_ID.体力] = 700;
      state.items = { 38: 1 };
      return state;
    };
    const route = ["神社:土間", "神社:厨房"];
    const loaded = build();
    expect(walkMinutes(2, loaded)).toBe(8);
    expect(startSkipMove(loaded, route, () => 0).done).toBe(true);
    expect(loaded.time.tickValue).toBe(488);
    expect(loaded.master.state.BASE[BASE_ID.体力]).toBe(690);
    const motorized = build();
    motorized.flagStore[FLAG_ID.泳池] = 1;
    expect(walkMinutes(2, motorized)).toBe(4);
    expect(startSkipMove(motorized, route, () => 0).done).toBe(true);
    expect(motorized.time.tickValue).toBe(484);
    expect(motorized.master.state.BASE[BASE_ID.体力]).toBe(700);
  });
  it("経過時間 = 中継回数 + 1", () => {
    expect(skipMoveSteps([])).toBe(1);
    expect(skipMoveSteps(["a", "b"])).toBe(3);
  });
  it("reports first NPC + activity per intermediate room", () => {
    const w = chara(7, "神社:居間", "留琴");
    w.state.CFLAG[CFLAG_ID.行动] = 5;
    const s = makeState("神社:本堂", [chara(3, "神社:土間", "魅魔"), w]);
    expect(planSkipMoveEncounters(s, ["神社:土間", "神社:居間", "神社:走廊"])).toEqual([
      { location: "神社:土間", charaNum: 3, name: "魅魔", kehai: 1 },
      { location: "神社:居間", charaNum: 7, name: "留琴", kehai: 2 },
      { location: "神社:走廊", charaNum: null, name: null, kehai: 0 },
    ]);
  });
});

describe("startSkipMove", () => {
  it("settles automatic passages without legacy walk kojo and ends an accepted interaction at the relay", () => {
    const s = makeState("神社:本堂", [
      chara(3, "神社:土間", "魅魔"),
      chara(7, "神社:居間", "留琴"),
    ]);
    const kojo = { dialogueRouter: event4Router, rng: zeroRng, automaticEncounters: true };
    const started = startSkipMove(s, ["神社:土間", "神社:居間", "神社:走廊"], () => 0, 0, kojo);
    expect(started.events).toEqual([]);
    expect(s.walkSession?.encounter?.charaNum).toBe(3);
    const passed = resolveWalkEncounter(s, "pass-indoor", () => 0, 0, kojo);
    expect(texts(passed.events)).toEqual(["与魅魔擦肩而过。"]);
    expect(dialogueTexts(passed.events)).toEqual([]);
    expect(s.walkSession?.encounter?.charaNum).toBe(7);
    expect(s.time.tickValue).toBe(480);
    const stopped = resolveWalkEncounter(s, "engage", () => 0, 0, kojo);
    expect(stopped.done).toBe(true);
    expect(dialogueTexts(stopped.events)).toEqual([]);
    expect(s.walkSession).toBeNull();
    expect(s.master.location).toBe("神社:居間");
    expect(s.time.tickValue).toBe(484);
  });

  it("an empty path is a no-op", () => {
    const s = makeState("神社:本堂", []);
    const r = startSkipMove(s, [], () => 0);
    expect(r).toEqual({ events: [], done: true });
    expect(s.master.location).toBe("神社:本堂");
  });

  it("refuses to walk into a room barred by @MAP_CAN_MOVE_0 (虫籠 needs 小人体型)", () => {
    // The colored-map walk must honor the same entry gate the SceneView exit
    // handler does: a normal master (体型 0 > -5) cannot enter 針妙丸's 虫籠.
    const s = makeState("神社:本堂", []);
    const r = startSkipMove(s, ["神社:走廊", "神社:小人的虫籠"], () => 0);
    expect(r.done).toBe(true);
    expect(texts(r.events)).toEqual(["无论如何也进不去"]);
    // No move, no time spent.
    expect(s.master.location).toBe("神社:本堂");
    expect(s.time.tickValue).toBe(480);
    expect(s.walkSession).toBeFalsy();
  });

  it("PAUSES at a 私室 locked by its sleeping resident for the 潜入/算了 choice", () => {
    // 灵梦 asleep in her own 私室 → walking in there from the corridor PAUSES at
    // the locked door; the master waits at 直前位置 (走廊).
    const reimu = chara(1, "神社:霊夢私室", "灵梦");
    reimu.homeLocation = "神社:霊夢私室";
    reimu.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const s = makeState("神社:本堂", [reimu]);
    const r = startSkipMove(s, ["神社:走廊", "神社:霊夢私室"], () => 0);
    expect(r.done).toBe(false); // paused, awaiting 潜入/算了
    expect(texts(r.events)).toContain("好像灵梦正在睡觉的样子");
    expect(s.master.location).toBe("神社:走廊"); // waiting at the door
    expect(s.walkSession?.lockedDoor).toMatchObject({
      location: "神社:霊夢私室",
      ownerCharaNum: 1,
      ownerName: "灵梦",
    });
  });

  it("算了 (giveup) at a locked door stays at 直前位置", () => {
    const reimu = chara(1, "神社:霊夢私室", "灵梦");
    reimu.homeLocation = "神社:霊夢私室";
    reimu.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const s = makeState("神社:本堂", [reimu]);
    startSkipMove(s, ["神社:走廊", "神社:霊夢私室"], () => 0);
    const r = resolveWalkEncounter(s, "giveup", () => 0);
    expect(r.done).toBe(true);
    expect(s.master.location).toBe("神社:走廊");
    expect(s.walkSession).toBeNull();
  });

  it("潜入 (sneak) at a locked door runs @潜入房間 — fresh owner kicks the master back", () => {
    const reimu = chara(1, "神社:霊夢私室", "灵梦");
    reimu.homeLocation = "神社:霊夢私室";
    reimu.state.CFLAG[CFLAG_ID.睡眠] = 1; // fresh, low-affinity → woke roll kicks out
    const s = makeState("神社:本堂", [reimu]);
    startSkipMove(s, ["神社:走廊", "神社:霊夢私室"], () => 0);
    // rng.int=()=>0 → RAND:3==0 wakes her; fresh 寝室許可 → kicked back to 走廊.
    const r = resolveWalkEncounter(s, "sneak", () => 0, 0, { rng: zeroRng });
    expect(r.done).toBe(true);
    expect(s.master.location).toBe("神社:走廊");
    expect(s.walkSession).toBeNull();
  });

  it("with no one on the way, walks straight through to the destination", () => {
    const s = makeState("神社:本堂", []);
    const r = startSkipMove(s, ["神社:土間", "神社:居間", "神社:霊夢私室"], () => 0);
    expect(r.done).toBe(true);
    expect(texts(r.events)).toEqual([
      "经过土間，谁也不在",
      "经过居間，谁也不在",
      "移动到了霊夢私室。",
    ]);
    expect(s.master.location).toBe("神社:霊夢私室");
    expect(s.time.tickValue).toBe(486); // 経過時間 = 3 → +6
    expect(s.walkSession).toBeNull();
  });

  it("emits destination encounter narration + EVENT 4 greet kojo when the final room is occupied", () => {
    const s = makeState("神社:本堂", [chara(1, "神社:居間", "霊夢")]);
    const r = startSkipMove(s, ["神社:居間"], () => 0, 0, { dialogueRouter: event4Router, rng: zeroRng });
    expect(r.done).toBe(true);
    expect(texts(r.events)).toEqual([
      "到达居間时遇到了霊夢",
      "移动到了居間。",
    ]);
    expect(dialogueTexts(r.events)).toEqual(["K1:EVENT4:3,0"]);
    expect(s.master.location).toBe("神社:居間");
    expect(s.time.tickValue).toBe(482);
    expect(s.walkSession).toBeNull();
  });

  it("PAUSES at the first occupied room and records the encounter", () => {
    const s = makeState("神社:本堂", [chara(3, "神社:土間", "魅魔")]);
    const r = startSkipMove(s, ["神社:土間", "神社:居間", "神社:霊夢私室"], () => 0);
    expect(r.done).toBe(false);
    expect(texts(r.events)).toEqual(["经过土間时遇上了魅魔"]);
    // Not moved / no time spent yet — waiting for the player's choice.
    expect(s.master.location).toBe("神社:本堂");
    expect(s.time.tickValue).toBe(480);
    expect(s.walkSession).toMatchObject({
      remaining: ["神社:居間"], // dest (霊夢私室) is tracked separately, not a relay
      dest: "神社:霊夢私室",
      stepsTaken: 1,
      encounter: { location: "神社:土間", charaNum: 3, name: "魅魔", kehai: 1, canGreet: true },
    });
  });

  it("mode 2 (never stop) walks through occupied rooms without pausing", () => {
    const s = makeState("神社:本堂", [chara(3, "神社:土間", "魅魔")]);
    // rooms = [土間, 居間] → 土間 is the only intermediate; 居間 is the dest
    // (arrival, not a pass-through). mode 2 passes 土間 without pausing.
    const r = startSkipMove(s, ["神社:土間", "神社:居間"], () => 0, 2);
    expect(r.done).toBe(true);
    expect(texts(r.events)).toEqual([
      "经过土間时遇上了魅魔",
      "移动到了居間。",
    ]);
    expect(s.walkSession).toBeNull();
  });

  it("canGreet is false during 時間停止 (FLAG:70)", () => {
    const s = makeState("神社:本堂", [chara(3, "神社:土間", "魅魔")]);
    s.flagStore[70] = 1;
    startSkipMove(s, ["神社:土間", "神社:居間"], () => 0);
    expect(s.walkSession!.encounter.canGreet).toBe(false);
  });
});

describe("resolveWalkEncounter", () => {
  function pausedState(): GameState {
    const s = makeState("神社:本堂", [
      chara(3, "神社:土間", "魅魔"),
      chara(7, "神社:走廊", "留琴"),
    ]);
    startSkipMove(s, ["神社:土間", "神社:居間", "神社:霊夢私室"], () => 0);
    return s; // paused at 土間 (魅魔), remaining = [居間, 霊夢私室]
  }

  it("stop — ends the walk AT the encounter room, 経過時間 = relays so far", () => {
    const s = pausedState();
    const r = resolveWalkEncounter(s, "stop", () => 0);
    expect(r.done).toBe(true);
    expect(texts(r.events)).toEqual(["停下脚步，陪在了魅魔身边。", "移动到了土間。"]);
    expect(s.master.location).toBe("神社:土間");
    expect(s.time.tickValue).toBe(482); // 経過時間 = 1 → +2
    expect(s.walkSession).toBeNull();
  });

  it("greet — narrates and keeps walking to the destination", () => {
    const s = pausedState();
    const r = resolveWalkEncounter(s, "greet", () => 0);
    expect(r.done).toBe(true);
    expect(texts(r.events)).toEqual([
      "向魅魔打了声招呼，继续赶路。",
      "经过居間，谁也不在",
      "移动到了霊夢私室。",
    ]);
    expect(s.master.location).toBe("神社:霊夢私室");
    expect(s.time.tickValue).toBe(486); // 経過時間 = 3 → +6
  });

  it("ignore — narrates and keeps walking", () => {
    const s = pausedState();
    const r = resolveWalkEncounter(s, "ignore", () => 0);
    expect(texts(r.events)[0]).toBe("没有理会魅魔，径直走了过去。");
    expect(s.master.location).toBe("神社:霊夢私室");
  });

  it("fires EVENT 4 kojo for stop / ignore / greet choices", () => {
    const cases = [
      ["stop", 1],
      ["ignore", 3],
      ["greet", 2],
    ] as const;
    for (const [choice, subCode] of cases) {
      const s = pausedState();
      const r = resolveWalkEncounter(s, choice, () => 0, 0, { dialogueRouter: event4Router, rng: zeroRng });
      expect(dialogueTexts(r.events)).toEqual([`K3:EVENT4:${subCode},0`]);
    }
  });

  it("keeps the kojo router while resuming, so occupied destination greetings are not lost", () => {
    const s = makeState("神社:本堂", [
      chara(3, "神社:土間", "魅魔"),
      chara(1, "神社:居間", "霊夢"),
    ]);
    startSkipMove(s, ["神社:土間", "神社:居間"], () => 0);
    const r = resolveWalkEncounter(s, "greet", () => 0, 0, { dialogueRouter: event4Router, rng: zeroRng });
    expect(r.done).toBe(true);
    expect(texts(r.events)).toEqual([
      "向魅魔打了声招呼，继续赶路。",
      "到达居間时遇到了霊夢",
      "移动到了居間。",
    ]);
    expect(dialogueTexts(r.events)).toEqual(["K3:EVENT4:2,0", "K1:EVENT4:3,0"]);
    expect(s.master.location).toBe("神社:居間");
  });

  it("can PAUSE AGAIN at a later occupied room", () => {
    // 留琴 sits at 走廊; route passes 土間(魅魔) then 走廊(留琴).
    const s = makeState("神社:本堂", [
      chara(3, "神社:土間", "魅魔"),
      chara(7, "神社:走廊", "留琴"),
    ]);
    startSkipMove(s, ["神社:土間", "神社:走廊", "神社:居間"], () => 0); // pause at 土間
    const r = resolveWalkEncounter(s, "greet", () => 0); // continue → pause at 走廊
    expect(r.done).toBe(false);
    expect(s.walkSession!.encounter).toMatchObject({ location: "神社:走廊", name: "留琴" });
    expect(s.master.location).toBe("神社:本堂"); // still not arrived
  });

  it("no pending session — no-op", () => {
    const s = makeState("神社:本堂", []);
    expect(resolveWalkEncounter(s, "greet", () => 0)).toEqual({ events: [], done: true });
  });
});

describe("destination events ($STOP, slice 3)", () => {
  // --- 廁所 (人間之里:公用廁所 has PLACE_TOILET) ---
  it("toilet empty → enters normally", () => {
    const s = makeState("人間之里:長屋街", []);
    const r = startSkipMove(s, ["人間之里:公用廁所"], () => 0);
    expect(r.done).toBe(true);
    expect(texts(r.events)).toEqual(["移动到了公用廁所。"]);
    expect(s.master.location).toBe("人間之里:公用廁所");
  });

  it("toilet occupied → bounced back to 直前位置", () => {
    const s = makeState("人間之里:長屋街", [chara(3, "人間之里:公用廁所", "魅魔")]);
    // route 長屋街 → 広場 → 公用廁所; 直前位置 = 広場.
    const r = startSkipMove(s, ["人間之里:広場", "人間之里:公用廁所"], () => 0, 2);
    expect(r.done).toBe(true);
    expect(texts(r.events)).toEqual([
      "经过広場，谁也不在",
      "魅魔好像在里面。",
      "移动到了広場。",
    ]);
    expect(s.master.location).toBe("人間之里:広場"); // bounced to 直前位置
  });

  // --- 浴場 (神社:風呂 has PLACE_BATH) ---
  it("bath empty → master bathes", () => {
    const s = makeState("神社:本堂", []);
    s.master.callName = "主人";
    const r = startSkipMove(s, ["神社:風呂"], () => 0);
    expect(texts(r.events)).toEqual(["进入浴场的主人泡在了浴池里。", "移动到了風呂。"]);
    expect(s.master.location).toBe("神社:風呂");
  });

  it("bath occupied + 低態度 (default) → kicked out, bounced to 直前位置", () => {
    const s = makeState("神社:本堂", [chara(3, "神社:風呂", "魅魔")]);
    const r = startSkipMove(s, ["神社:走廊", "神社:風呂"], () => 0, 2);
    expect(texts(r.events)).toEqual([
      "经过走廊，谁也不在",
      "被在浴场里的魅魔赶了出来…",
      "移动到了走廊。",
    ]);
    expect(s.master.location).toBe("神社:走廊"); // 直前位置
  });

  it("bath ejection also dispatches the authored EVENT 11 reaction", () => {
    const s = makeState("神社:本堂", [chara(3, "神社:風呂", "魅魔")]);
    const r = startSkipMove(s, ["神社:走廊", "神社:風呂"], () => 0, 2, {
      dialogueRouter: event4Router,
      rng: zeroRng,
    });
    expect(dialogueTexts(r.events)).toEqual(["K3:EVENT11:1,0"]);
  });

  it("bath access ignores stale persisted 態度 even when consent is recorded", () => {
    const reimu = chara(3, "神社:風呂", "霊夢");
    reimu.state.CFLAG[CFLAG_ID.態度] = 3;
    reimu.state.CFLAG[CFLAG_ID.既成事実] = 1 << 1;
    const s = makeState("神社:本堂", [reimu]);
    const r = startSkipMove(s, ["神社:走廊", "神社:風呂"], () => 0, 2);
    expect(texts(r.events)).toContain("被在浴场里的霊夢赶了出来…");
    expect(s.master.location).toBe("神社:走廊");
  });

  it("bath occupied + 既成事実(合意) → eye-contact, stays", () => {
    const reimu = chara(3, "神社:風呂", "霊夢");
    reimu.state.CFLAG[CFLAG_ID.好感度] = 40000;
    reimu.state.CFLAG[CFLAG_ID.信頼度] = 400;
    reimu.state.TALENT[TALENT_ID.恋慕] = 1;
    reimu.state.CFLAG[CFLAG_ID.既成事実] = 1 << 1; // 合意_うふふ bit
    const s = makeState("神社:本堂", [reimu]);
    const r = startSkipMove(s, ["神社:風呂"], () => 0);
    expect(texts(r.events)).toEqual(["与在浴场里的霊夢对上了视线…", "移动到了風呂。"]);
    expect(s.master.location).toBe("神社:風呂"); // stays
  });

  it("bath eye-contact also dispatches the authored EVENT 11 reaction", () => {
    const reimu = chara(3, "神社:風呂", "霊夢");
    reimu.state.CFLAG[CFLAG_ID.好感度] = 40000;
    reimu.state.CFLAG[CFLAG_ID.信頼度] = 400;
    reimu.state.TALENT[TALENT_ID.恋慕] = 1;
    reimu.state.CFLAG[CFLAG_ID.既成事実] = 1 << 1;
    const s = makeState("神社:本堂", [reimu]);
    const r = startSkipMove(s, ["神社:風呂"], () => 0, 0, {
      dialogueRouter: event4Router,
      rng: zeroRng,
    });
    expect(dialogueTexts(r.events)).toEqual(["K3:EVENT11:2,0"]);
  });

  it("bath occupied + 時間停止 → peeks (not kicked), stays", () => {
    const s = makeState("神社:本堂", [chara(3, "神社:風呂", "魅魔")]);
    s.flagStore[70] = 1;
    const r = startSkipMove(s, ["神社:風呂"], () => 0);
    expect(texts(r.events)).toEqual(["魅魔正在入浴中的样子…", "移动到了風呂。"]);
    expect(s.master.location).toBe("神社:風呂");
  });

  it("同行 companion enters the bath, follows the master, and receives EVENT 23", () => {
    const reimu = chara(1, "神社:本堂", "霊夢");
    reimu.state.CFLAG[CFLAG_ID.同行] = 60;
    reimu.state.CFLAG[CFLAG_ID.好感度] = 40000;
    reimu.state.CFLAG[CFLAG_ID.信頼度] = 400;
    reimu.state.TALENT[TALENT_ID.恋慕] = 1;
    reimu.state.CFLAG[CFLAG_ID.既成事実] = 1 << 1;
    const s = makeState("神社:本堂", [reimu]);
    const r = startSkipMove(s, ["神社:風呂"], () => 0, 0, {
      dialogueRouter: event4Router,
      rng: zeroRng,
    });
    expect(texts(r.events)).toContain("霊夢好像想一起进入浴场的样子。");
    expect(dialogueTexts(r.events)).toEqual(["K1:EVENT23:2,0"]);
    expect(s.master.location).toBe("神社:風呂");
    expect(s.charas[1]!.location).toBe("神社:風呂");
  });

  it("同行 companion refusal bounces the master and receives EVENT 23", () => {
    const marisa = chara(3, "神社:本堂", "魔理沙");
    marisa.state.CFLAG[CFLAG_ID.同行] = 60;
    const s = makeState("神社:本堂", [marisa]);
    const r = startSkipMove(s, ["神社:走廊", "神社:風呂"], () => 0, 2, {
      dialogueRouter: event4Router,
      rng: zeroRng,
    });
    expect(texts(r.events)).toContain("共同入浴的邀请被魔理沙拒绝了。");
    expect(dialogueTexts(r.events)).toEqual(["K3:EVENT23:1,0"]);
    expect(s.master.location).toBe("神社:走廊");
    expect(s.charas[3]!.location).toBe("神社:走廊");
  });

  it("mid-walk 停下来 fires NO destination event (ends at the relay)", () => {
    // dest is the bath, but the player stops at an occupied earlier relay.
    const s = makeState("神社:本堂", [chara(3, "神社:土間", "魅魔")]);
    startSkipMove(s, ["神社:土間", "神社:風呂"], () => 0); // pause at 土間
    const r = resolveWalkEncounter(s, "stop", () => 0);
    expect(r.done).toBe(true);
    expect(texts(r.events)).toEqual(["停下脚步，陪在了魅魔身边。", "移动到了土間。"]);
    expect(s.master.location).toBe("神社:土間"); // no bath event ran
  });
});
