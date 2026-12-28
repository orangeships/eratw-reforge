import { describe, it, expect } from "vitest";
import { everydayCommandGroups, familyIdOf, familyRequiresHMode, visibleOnCommandGrid, COMMAND_FAMILIES } from "./command-families";
import { commandLabel } from "./command-label.js";
import { buildEmptyGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/game-state.js";
import { TEQUIP_ID } from "../../../modernization/runtime/state/settlement.js";

describe("H command labels", () => {
  it("uses the original Train.csv names, not a hand-written direction prefix", () => {
    expect(commandLabel(2)).toBe("给对方口交");
    expect(commandLabel(6)).toBe("胸爱抚");
    expect(commandLabel(10)).toBe("吸吮乳头");
    expect(commandLabel(11)).toBe("吸乳头");
    expect(commandLabel(12)).toBe("揉胸");
    expect(commandLabel(90)).toBe("被爱抚肛门");
  });
  it("labels an active sustained action as a stop button", () => {
    const state = buildEmptyGameState();
    state.charas[1] = { charaNum: 1, location: "", state: emptyCharaSlotState() };
    state.charas[1]!.state.TEQUIP[TEQUIP_ID.吸乳头] = 1;
    state.charas[1]!.state.TEQUIP[TEQUIP_ID.揉胸] = 1;
    expect(commandLabel(11, state, 1)).toBe("停止持续吸乳头");
    expect(commandLabel(12, state, 1)).toBe("停止持续揉胸");
  });
});

describe("command-families — faithful COM_TAGS taxonomy", () => {
  it("tagged sex acts map to their filter class (from command-tags.bundle.json)", () => {
    expect(familyIdOf(60)).toBe("v"); // 正常位 — BIT_V使用コマンド
    expect(familyIdOf(80)).toBe("service"); // 手淫 — BIT_奉仕コマンド
    expect(familyIdOf(100)).toBe("sm"); // 打屁股 — BIT_SMコマンド
    expect(familyIdOf(144)).toBe("sm"); // 放尿
    expect(familyIdOf(310)).toBe("sekuhara"); // 尻を撫でる — BIT_セクハラ only
    expect(familyIdOf(314)).toBe("a"); // 肛門愛撫 — A+SEKUHARA, A wins (filter class)
    expect(familyIdOf(316)).toBe("v"); // 手指挿入 — V filter class
  });

  it("everyday commands map to core families", () => {
    expect(familyIdOf(300)).toBe("comm"); // 会話
    expect(familyIdOf(304)).toBe("daily"); // 仕事を手伝う
    expect(familyIdOf(280)).toBe("kojo"); // 个人口上 custom range (剧本)
  });

  it("untagged intimate ranges fall back correctly", () => {
    expect(familyIdOf(0)).toBe("foreplay"); // 愛撫 (收藏, no filter tag)
    expect(familyIdOf(40)).toBe("toy"); // ローター
    expect(familyIdOf(88)).toBe("service"); // 真空口交 — 80番台奉仕系, tag omitted upstream
    for (const commandNo of [90, 91, 92, 93, 94, 95]) {
      expect(familyIdOf(commandNo)).toBe("hmode"); // 被〜/疑似挿入, untagged 調教-only
    }
    expect(familyIdOf(317)).toBe("hmode"); // 腰を動かす (partner-led)
    expect(familyIdOf(700)).toBe("solo"); // 自慰系
  });
});

describe("command-families free-action companion", () => {
  it("does not hide COMF368 behind H-mode", () => {
    expect(familyRequiresHMode(368)).toBe(false);
  });

  it("groups COMF368 as an everyday 日常 command, not H・特殊", () => {
    // 自由行動に付き合う is 日常系 upstream even though it sits in the 350-368
    // H-cluster号段. Neighbours in that range stay hmode.
    expect(familyIdOf(368)).toBe("daily");
    expect(familyIdOf(356)).toBe("hmode"); // 物陰に誘う — still an H entry
  });
});

describe("command-families — H-mode gating", () => {
  it("sex acts require H-mode", () => {
    expect(familyRequiresHMode(60)).toBe(true); // 正常位
    expect(familyRequiresHMode(80)).toBe(true); // 手淫 (侍奉)
    for (const commandNo of [88, 90, 91, 92, 93, 94, 95]) {
      expect(familyRequiresHMode(commandNo)).toBe(true);
    }
    expect(familyRequiresHMode(144)).toBe(true); // 放尿 (SM)
    expect(familyRequiresHMode(314)).toBe(true); // 肛門愛撫
    expect(familyRequiresHMode(317)).toBe(true); // 腰を動かす
    expect(familyRequiresHMode(320)).toBe(true); // 对方主导正常位
    expect(familyRequiresHMode(700)).toBe(true); // 自慰
    expect(familyRequiresHMode(40)).toBe(true); // 玩具
    // Partner-led positions (130-133 被〜) + special H equipment/play (180-199:
    // 润滑/媚药/视频拍摄/野外PLAY/羞恥PLAY) must NOT leak onto the everyday page.
    expect(familyRequiresHMode(130)).toBe(true); // 被正常位
    expect(familyRequiresHMode(180)).toBe(true); // 润滑液
    expect(familyRequiresHMode(184)).toBe(true); // 野外PLAY
    expect(familyRequiresHMode(192)).toBe(true); // 排卵诱发剂
    expect(familyRequiresHMode(100)).toBe(true); // 打屁股 (SM range)
  });

  it("everyday commands do NOT require H-mode", () => {
    expect(familyRequiresHMode(300)).toBe(false); // 会話
    expect(familyRequiresHMode(304)).toBe(false); // 仕事
    expect(familyRequiresHMode(310)).toBe(false); // 尻を撫でる (性骚扰 — everyday)
    expect(familyRequiresHMode(316)).toBe(false); // 手指挿入
    expect(familyRequiresHMode(311)).toBe(false); // 抱き付く (性骚扰 — everyday)
  });

  it("H-mode ENTRY commands stay visible outside H-mode (so うふふ is reachable)", () => {
    expect(familyRequiresHMode(350)).toBe(false); // 押し倒す
    expect(familyRequiresHMode(356)).toBe(false); // 物陰に誘う
    expect(familyRequiresHMode(354)).toBe(false); // 添い寝
  });
});

describe("command-families — taxonomy shape", () => {
  it("has the upstream filter classes (V/A/SM/侍奉/性骚扰/家务) + core/extra split", () => {
    const ids = COMMAND_FAMILIES.map((f) => f.id);
    for (const id of ["v", "a", "sm", "service", "sekuhara", "kaji"]) {
      expect(ids).toContain(id);
    }
    // 交流/日常/家务/性骚扰 are core (everyday page).
    const core = COMMAND_FAMILIES.filter((f) => f.core).map((f) => f.id);
    expect(core).toEqual(expect.arrayContaining(["comm", "daily", "kaji", "sekuhara"]));
    // V/A/SM/侍奉 are extra (behind Ex_COM).
    const extra = COMMAND_FAMILIES.filter((f) => !f.core).map((f) => f.id);
    expect(extra).toEqual(expect.arrayContaining(["v", "a", "sm", "service"]));
  });
});

describe("visibleOnCommandGrid — upstream's single Act_COM grid", () => {
  it("keeps everyday commands on the H page instead of filtering by family", () => {
    // 302 スキンシップ / 300 会話 / 402 就寝 are everyday commands. Upstream's
    // grid only asks `@COM_ABLE`, so the H state must not hide them.
    expect(visibleOnCommandGrid(302, true)).toBe(true);
    expect(visibleOnCommandGrid(300, true)).toBe(true);
    expect(visibleOnCommandGrid(402, true)).toBe(true);
    // Commands the H page previously whitelisted stay visible.
    expect(visibleOnCommandGrid(60, true)).toBe(true);
    expect(visibleOnCommandGrid(700, true)).toBe(true);
  });

  it("still hides うふふ-only acts on the everyday page", () => {
    expect(visibleOnCommandGrid(60, false)).toBe(false);
    expect(visibleOnCommandGrid(700, false)).toBe(false);
    expect(visibleOnCommandGrid(302, false)).toBe(true);
    // 350 押し倒す is how you ENTER うふふ, so it stays available.
    expect(visibleOnCommandGrid(350, false)).toBe(true);
  });
});


it("partitions every available action exactly once without changing its identity", () => {
  const actions = [300, 301, 304, 351, 366, 410, 420, 443, 495, 12345].map(commandNo => ({ commandNo }));
  const groups = everydayCommandGroups(actions, true);
  expect(groups.map(g => [g.label, g.items.map(item => item.commandNo)])).toEqual([
    ["人物", [300, 304, 351, 366, 420, 443]],
    ["日常", [301, 410, 495, 12345]],
  ]);
  expect(everydayCommandGroups(actions, false)).toEqual([{ id: "daily", label: "日常", items: actions }]);
});
