import { describe, expect, it } from "vitest";
import { dailyWindow, handoff, lowReserves, repetitionCue } from "./daily-attention.js";
import { dailyExchangeFocus } from "./kojo-writing.js";
import type { AiCommandHistoryEntry } from "./types.js";

function guidance(input: Parameters<typeof dailyExchangeFocus>[0]) {
  const focus = dailyExchangeFocus(input);
  return focus.motive + (focus.correction ?? "");
}

function turn(i: number, target = 1, text = "今天也一块儿去吗？"): AiCommandHistoryEntry {
  return { id: String(i), target, targetName: "某人", source: "command", commandNo: 19986, commandLabel: "交流",
    outcome: "ok", gameTick: i, location: "廊下", sceneEpoch: 5, participantIds: [target], witnessIds: [],
    timestamp: i, visibleEvents: [], visibleLines: ["玩家：别担心", text], aiLines: [text] };
}

const base = { card: { interaction_habits: [], core_traits: [], self_image: "", intro: [] },
  hasExchange: true, working: false, tense: false, hasBackground: false, seed: 42 };

const dailyTurns = (...args: Parameters<typeof dailyWindow>) => dailyWindow(...args).nearbyTurns;

describe("session-local daily attention", () => {
  it("only varies a repeated visible layout when no stronger conversational cue applies", () => {
    const lines = ["借我看看。", "她合起书。", "就一会儿。"];
    const mixed = (i: number): AiCommandHistoryEntry => ({ ...turn(i), visibleLines: lines, aiLines: lines,
      visibleForms: ["PRINTFORML", "PRINTFORMDL", "PRINTFORML"] });
    const speech = (i: number): AiCommandHistoryEntry => ({ ...turn(i, 1, "我还记得。"), visibleForms: [undefined, "PRINTFORML"] });
    const read = (...log: AiCommandHistoryEntry[]) => dailyWindow([...log, turn(3)], "3", 1, "廊下", 3);
    expect(guidance({ ...base, ...read(mixed(1), mixed(2)) })).toContain("话连着说");
    const plain = read(speech(1), speech(2));
    expect(guidance({ ...base, ...plain })).toContain("第三人称地文");
    expect(guidance({ ...base, ...plain, playerSpeech: "不用你帮我。" })).not.toContain("第三人称地文");
    expect(read(speech(1), mixed(2)).formCue).toBeUndefined();
    expect(read(turn(1), turn(2)).formCue).toBeUndefined();
    expect(read({ ...mixed(1), sceneEpoch: 4 }, mixed(2)).formCue).toBeUndefined();
  });
  it("uses the same physical and conversational boundaries without a character rule", () => {
    const say = (playerSpeech: string, lastReply?: string) =>
      guidance({ ...base, playerSpeech, lastReply, attentionTarget: 200 });
    expect(say("叶子掉了。")).toContain("未展示");
    expect(say("我第一次就缝成了！")).toContain("报喜");
    expect(say("如果第一次就缝成了。")).not.toContain("报喜");
    expect(say("别帮我拆，线头要留吗？")).toMatch(/答案.*别抢着接手/);
    expect(say("别帮我出主意，我就想在你旁边待一会儿。")).toContain("安静");
    expect(say("她说「你能帮我吗？」")).not.toContain("答案");
    expect(say("没带来。", "给我看看。")).toContain("东西不在场");
    expect(say("只能看，别碰。", "让我看看。")).toContain("没有允许");
    expect(say("递给你了。", "让我看看。")).toContain("别再索要");
    expect(handoff("明天给你看看。")).toBeUndefined();
    expect(handoff("不给你看。")).toBe("withheld");
  });

  it("ignores absent, unbounded and out-of-scope gauges", () => {
    const fact = { id: "5:energy", subject: 5, value: { value: 1, max: 100 }, tick: 0,
      label: "", visibility: "self" as const, status: "known" as const };
    expect(lowReserves([fact], 5)).toBe(true);
    expect(lowReserves([fact], 1)).toBe(false);
    expect(lowReserves([{ ...fact, status: "unknown" }, { ...fact, id: "5:alcohol" },
      { ...fact, value: { value: 0, max: null } }, { ...fact, value: null }], 5)).toBe(false);
  });
  it("does not convert witnessed, failed, future, expired or hidden lines into a cue", () => {
    const history = [turn(1), { ...turn(199, 2), witnessIds: [1] }, turn(205),
      { ...turn(198), aiLines: [] }, { ...turn(197), visibleLines: [] },
      { ...turn(196), outcome: "blocked" as const }, turn(200), turn(201)];
    expect(dailyTurns(history, "200", 1, "廊下", 200)).toEqual([]);
    expect(dailyTurns(history, "unknown", 1, "廊下", 200)).toEqual([]);
    expect(dailyTurns([turn(1), turn(2), { ...turn(3), sceneEpoch: 6 }], "3", 1, "廊下", 3)).toEqual([]);
    expect(dailyTurns([turn(1), { ...turn(2), location: "庭院" }, turn(3)], "3", 1, "廊下", 3)).toEqual([]);
  });

  it("treats paraphrases across separate turns as repetition, not a requested callback", () => {
    for (const [a, b, cue] of [
      ["腾出一个位置", "挪了半步", "挪位置"], ["别灰心", "没事的", "安慰"],
      ["跟我来", "一起去", "刚邀"], ["「想去吗？」", "今天如何？", "反问"],
      ["偏了偏头", "歪着脑袋", "歪头"], ["天气还行", "下雨了", "天气"],
    ] as const) {
      expect(repetitionCue([a, b])).toContain(cue);
      expect(repetitionCue([a + b])).toBe("");
      expect(repetitionCue([a, b], "继续刚才那个。")).toBe("");
    }
  });

  it("replays twenty turns per speaker without extra prompt history, counters or cross-talk", () => {
    const log: AiCommandHistoryEntry[] = [];
    for (let i = 0; i < 20; i++) {
      const directions = new Set<string>();
      for (const target of [1, 11, 17, 120]) {
        const entry = turn(log.length, target, target === 1 ? "私有内容，一起去。" : "私有内容。");
        log.push(entry);
        const nearbyTurns = dailyTurns(log, entry.id, target, "廊下", entry.gameTick);
        expect(nearbyTurns).toHaveLength(Math.min(i, 4));
        const input = { ...base, attentionTarget: target, nearbyTurns, playerSpeech: "我又弄坏了。" };
        const cue = guidance(input);
        expect(cue).toBe(guidance(input));
        expect(cue).not.toContain("私有内容");
        expect(cue.includes("刚邀")).toBe(target === 1 && i >= 2);
        directions.add(cue);
      }
      expect(directions.size).toBe(4);
    }
    expect(dailyTurns([], "0", 1, "廊下", 0)).toEqual([]);
  });

  it("does not turn a description into possession or a diagnosis", () => {
    const args = { ...base, attentionTarget: 17 };
    expect(guidance({ ...args, playerSpeech: "是我自己折的纸风车，刚才一转，叶子就掉了。" }))
      .toContain("未展示的部位不能碰");
    for (const playerSpeech of ["叶片掉了，递给你看看。", "我把东西弄坏了，怎么修？", "人群散了。"]) {
      expect(guidance({ ...args, playerSpeech })).not.toContain("只听到了描述");
    }
    expect(guidance({ ...args, playerSpeech: "我好像什么事情都做不好。" })).toContain("感受");
  });

  it("keeps questions, work, tension and pending inspection ahead of novelty", () => {
    const input = { ...base, attentionTarget: 17, nearbyTurns: ["没事的", "别急"], playerSpeech: "又弄坏了。" };
    expect(guidance({ ...input, lastReply: "给我瞧瞧。" })).toContain("角度");
    for (const patch of [{ playerSpeech: "我弄坏了，怎么修？" }, { tense: true }, { working: true }]) {
      expect(guidance({ ...input, ...patch })).not.toMatch(/动手的机会|安慰已经/);
    }
  });

  it("continues a small visible bit once on ordinary chat, without handing it to another speaker", () => {
    const lastReply = "那我把右耳捂好了！";
    const args = { ...base, lastReply, attentionTarget: 120, nearbyTurns: [lastReply] };
    expect(guidance(args)).toContain("保密的规矩");
    expect(guidance({ ...args, attentionTarget: 1 })).not.toContain("保密的规矩");
    expect(guidance({ ...args, nearbyTurns: [lastReply, "左耳也听见了。"] })).not.toContain("保密的规矩");
    expect(guidance({ ...args, nearbyTurns: [] })).not.toContain("保密的规矩");
    expect(repetitionCue(["下雨了", "天气不错"], "今天天气不错。")).toBe("");
    expect(repetitionCue(["「又」……", "又坏了？"])).toContain("字眼");
  });

  it("varies repeated staging without dropping a direct question", () => {
    const nearbyTurns = ["她往廊柱上靠了靠。", "把胳膊往栏杆上一搭。"];
    const cue = guidance({ ...base, nearbyTurns, playerSpeech: "几点了？" });
    expect(cue).toContain("答案");
    expect(cue).toContain("留在原处");
    expect(cue).not.toContain("廊柱");
    expect(repetitionCue(nearbyTurns, "靠在廊柱上能看清吗？")).toBe("");
  });

  it("does not assign a gesture to every reply or turn a guessing game into a technical question", () => {
    expect(guidance({ ...base, playerSpeech: "你猜我缝了多久？" })).toContain("猜错");
    expect(guidance({ ...base, playerSpeech: "没什么。" })).not.toContain("答案");
    expect(repetitionCue(["她顿了顿。", "视线落在窗外。"])).toContain("直接接话");
    expect(repetitionCue(["像是怕被人听见。", "仿佛早就知道。"])).toContain("少解释");
    expect(guidance({ ...base, playerSpeech: "我今天就不去了。" })).not.toMatch(/停顿|手势|神情|地文只取/);
  });
});
