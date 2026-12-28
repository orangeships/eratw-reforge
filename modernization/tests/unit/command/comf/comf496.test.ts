/**
 * COMF496 ラジオをいじる
 *
 * Pins the faithful frame: TIME += 5 + the ABL:教養 < 2 "听不懂" narration gate.
 * ERB: `ERB/コマンド関連/COMF/日常系/COMF496 ラジオをいじる.ERB`.
 */
import { describe, it, expect } from "vitest";
import { comf496Def, comf496HandlerEntry } from "../../../../runtime/command/comf/defs/comf496.js";
import { ABL_ID, FLAG_ID } from "../../../../runtime/state/settlement.js";
import { makeComfCtx } from "./_ctx.js";
import { buildEmptyGameState } from "../../_helpers/build-game-state.js";
import type { CommandContext } from "../../../../runtime/command/index.js";
import { radioEdition } from "../../../../runtime/world/radio.js";
import { locationToRoomId } from "../../../../runtime/world/room-id-location.js";
import { scheduleTanabataFixture } from "../../../../runtime/story/fixtures-v2.js";

const zeroRng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function run(kyo: number, minute = 600) {
  const state = buildEmptyGameState();
  state.time.tickValue = minute;
  state.master.state.ABL[ABL_ID.教養] = kyo;
  const ctx: CommandContext = {
    state, actor: 0, target: 0, commandNo: 496, rng: zeroRng, now: () => 0,
  };
  return comf496HandlerEntry.handler(ctx);
}

describe("COMF496 ラジオをいじる — ComfDef params", () => {
  it("master-centric, TIME 5, no SOURCE, no downbase", () => {
    expect(comf496Def.commandNo).toBe(496);
    expect(comf496Def.requiresTarget).toBe(false);
    expect(comf496Def.timeCost).toBe(5);
    expect(comf496Def.downbase).toBeUndefined();
    expect(comf496Def.buildSources(makeComfCtx({}))).toEqual({});
  });
});

describe("COMF496 ラジオをいじる — handler", () => {
  it("advances TIME by 5 with one NARRATION", () => {
    const result = run(3);
    expect(result.outcome).toBe("ok");
    expect(result.state.time.tickValue).toBe(605); // 600 + 5
    expect(result.events).toHaveLength(1);
    expect(result.events[0]?.kind).toBe("NARRATION");
  });

  it("教養 < 2 → 听不懂 narration (要提升教养)", () => {
    const result = run(1);
    const text = result.events[0]?.kind === "NARRATION" ? result.events[0].text : "";
    expect(text).toContain("教养");
    expect(result.events[0]).toMatchObject({ radio: null });
  });

  it("教養 >= 2 → generic broadcast narration", () => {
    const result = run(2);
    const text = result.events[0]?.kind === "NARRATION" ? result.events[0].text : "";
    expect(text).toContain("播报");
    expect(text).not.toContain("听不懂");
    expect(result.events[0]).toMatchObject({ radio: { airDate: "春之月1日 10:00" } });
    expect(text).not.toContain("迟到的回声");
  });
});

describe("COM496 station copy", () => {
  it.each([
    [119, ["letters"]], [120, []], [359, []], [360, ["news"]], [510, []],
    [540, ["notice"]], [690, []], [720, ["news"]], [780, []],
    [900, ["notice"]], [1080, ["news", "notice"]], [1110, ["news"]],
    [1200, []], [1259, []], [1260, ["letters"]], [1439, ["letters"]], [1440, ["letters"]],
  ] as const)("only prepares stations on shift at minute %i", (tick, channels) => {
    const s = buildEmptyGameState();
    s.time.tickValue = tick;
    const edition = radioEdition(s);
    expect(edition.programs.map(p => p.channel)).toEqual(channels);
    expect(edition.weatherIntro).toBeTruthy();
    if (!channels.length) expect(JSON.stringify(edition)).not.toMatch(/回声|书架|节庆|特刊/);
  });

  it("uses switch-on time even when the five-minute cost reaches the next shift", () => {
    const event = run(2, 1259).events[0]!;
    if (event.kind !== "NARRATION" || !event.radio) throw new Error("No radio");
    expect(event.radio.programs).toHaveLength(0);
    expect(event.radio.schedule?.map(s => s.nextStart)).toEqual(["明天 06:00", "明天 09:00", "今天 21:00"]);
  });

  it("follows the festival calendar across seasons and prioritizes a live banquet", () => {
    const s = buildEmptyGameState();
    Object.assign(s.time, { season: 3, date: 31, tickValue: 740 });
    const before = structuredClone(s);
    const news = () => radioEdition(s).programs.find(p => p.channel === "news")!;
    expect(news().title).toContain("節分");
    expect(news().lead).toContain("冬之月3日");
    expect(s).toEqual(before);
    s.worldEvents = [{
      id: "test", kind: "banquet", templateId: 1, seed: 1, venue: "神社:境内",
      phase: "active", scheduledStartTick: 720, forcedEndTick: 880, participants: [], hosts: [],
      guests: [], excluded: [], workRemaining: {}, cleanupRemaining: {}, initialScale: 1000, finalScale: 1000,
    }];
    expect(news().lead).toContain("神社 · 境内 正在开席");
    s.worldEvents[0]!.phase = "cancelled";
    expect(news().title).toContain("節分");
  });

  it("relays only live player leads, never graph content, and respects the actual shelf", () => {
    const s = buildEmptyGameState();
    s.master.location = "神社:境内";
    s.charas[1] = { ...structuredClone(s.master), charaNum: 1, callName: "灵梦" };
    Object.assign(s.time, { season: 2, date: 7, tickValue: 600, dayIndex: 0 });
    const scheduled = scheduleTanabataFixture(s);
    expect(scheduled.accepted).toBe(true);
    const state = scheduled.state;
    const event = state.narrativeEvents![0]!;
    event.objectiveText = "去找短笺";
    const notice = () => radioEdition(state).programs.find(p => p.channel === "notice")!;
    expect(notice().lead).toContain("去找短笺");
    expect(notice().brief).not.toContain("去找短笺");
    expect(notice().brief).toContain("神社:境内");
    expect(notice().brief).not.toContain(event.title);
    expect(notice().lead).toContain("今天 18:00 至 今天 23:00");
    expect(JSON.stringify(notice())).not.toContain("一起写下短笺");
    state.time.tickValue = 1440 + 600;
    expect(notice().title).toContain("鈴奈庵");
    state.time.tickValue = 601;
    event.status = "resolved";
    state.flagStore[FLAG_ID.借书借出] = 2;
    expect(notice().script).toContain("調理指南書");
    state.flagStore[FLAG_ID.借书借出] = 2046;
    expect(notice().script).toContain("空架子");
  });

  it("keeps all three recordings at real destinations across days", () => {
    const s = buildEmptyGameState();
    for (const [room, next] of [
      ["神社:鳥居", "鈴奈庵"], ["人間之里:鈴奈庵", "香霖堂"], ["魔法之森:香霖堂", "完。"],
    ] as const) {
      expect(locationToRoomId(room)).not.toBeNull();
      s.master.location = room;
      s.time.dayIndex++;
      const program = radioEdition(s).programs.find(p => p.channel === "letters")!;
      expect(program.highlight).toBe("当地录音");
      expect(program.lead).toContain(next);
    }
  });
});
