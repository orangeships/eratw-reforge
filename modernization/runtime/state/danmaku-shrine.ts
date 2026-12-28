import type { DanmakuBattleConfig, DanmakuBattleState, DanmakuBullet, DanmakuBulletShape, DanmakuPhaseDefinition } from "./danmaku-game.js";

type Palette = readonly [string, string, string];
type Four<T> = readonly [T, T, T, T];
type Accent = "fan" | "rain" | "crossfire" | "helix" | "echo" | "wings";

function opponent<T extends string>(
  id: T, target: number, bossHp: number, colors: Palette, titles: Four<string>, accents: Four<Accent>,
) {
  const phases: DanmakuPhaseDefinition[] = titles.map((label) => ({
    label, emitters: ["shrine"], clearOnEnter: true, resetClockOnEnter: true, bossInvulnerability: 45,
  }));
  return { id, target, bossHp, colors, phases, accents };
}

// Each card combines the opponent's signature motion with a second shooting rhythm.
export const SHRINE_PATTERNS = {
  reimu: opponent("reimu", 1, 9200, ["#ff475e", "#fff6da", "#ffd766"],
    ["朱白双仪", "八方封门", "灵符回廊", "博丽大结界"], ["fan", "rain", "helix", "crossfire"]),
  ruukoto: opponent("ruukoto", 2, 7200, ["#58f5bc", "#eaffef", "#ffcf71"],
    ["扫除指令", "平行回路", "齿轮反转", "过载清扫"], ["wings", "echo", "fan", "helix"]),
  kana: opponent("kana", 3, 7600, ["#ff94ce", "#90dbff", "#fff0b7"],
    ["半夜敲窗", "走廊回声", "失拍圆舞曲", "无眠钟楼"], ["echo", "helix", "wings", "rain"]),
  mima: opponent("mima", 4, 8400, ["#63ffbd", "#c991ff", "#ff8db8"],
    ["幽焰", "怨灵潮汐", "蚀月魔阵", "夜空葬仪"], ["helix", "wings", "crossfire", "echo"]),
  sunny: opponent("sunny", 5, 6800, ["#ffcb42", "#ff833b", "#fff8ac"],
    ["晨光折射", "日珥飞溅", "炽热光栅", "正午幻日"], ["rain", "fan", "echo", "wings"]),
  luna: opponent("luna", 6, 6800, ["#b7e1ff", "#8a9dff", "#ffe79d"],
    ["弦月静海", "消音涟漪", "双月相食", "月影万华镜"], ["fan", "wings", "rain", "helix"]),
  star: opponent("star", 7, 6800, ["#7ebeff", "#c699ff", "#fff49d"],
    ["五芒星图", "流星定位", "群星公转", "坠落的天球仪"], ["echo", "fan", "crossfire", "rain"]),
  chiyuri: opponent("chiyuri", 8, 8000, ["#76ceff", "#fafbff", "#ff727a"],
    ["时针校准", "逆行秒摆", "平行世界线", "时空乱流"], ["crossfire", "rain", "wings", "fan"]),
  yumemi: opponent("yumemi", 9, 8800, ["#ff5476", "#d596ff", "#fff4fe"],
    ["十字观测", "概率分岔", "次元干涉", "梦幻方程式"], ["fan", "helix", "echo", "crossfire"]),
  kokoro: opponent("kokoro", 57, 8000, ["#ff84b3", "#ffe08b", "#b9faff"],
    ["喜面开场", "怒面飞散", "哀面长袖", "千面神乐"], ["wings", "fan", "rain", "echo"]),
  shinmyoumaru: opponent("shinmyoumaru", 71, 6800, ["#ffd45e", "#ff5865", "#fff0be"],
    ["缝隙引线", "针舟穿梭", "万宝槌落", "小人百针阵"], ["fan", "crossfire", "helix", "wings"]),
  mizuchi: opponent("mizuchi", 158, 8000, ["#cb83ff", "#70ffbe", "#ff96e5"],
    ["游魂渡桥", "借影移形", "附身锁链", "狱底回廊"], ["helix", "rain", "echo", "crossfire"]),
  sendai: opponent("sendai", 159, 9600, ["#ff5657", "#ffcb58", "#fff5e1"],
    ["破阵拳", "震地金环", "连击封路", "镇守神域"], ["echo", "crossfire", "wings", "helix"]),
  nina: opponent("nina", 166, 8000, ["#69f1ec", "#679fff", "#fff4c7"],
    ["浅滩贝光", "潮汐交错", "漩涡之眼", "沧海归潮"], ["rain", "helix", "fan", "echo"]),
};

const TAU = Math.PI * 2;
const DOWN = Math.PI / 2;
const legacy = {
  aunn: { colors: ["#ffd85d", "#ff76aa", "#afffed"], accents: ["wings", "rain", "echo", "fan"] },
  suika: { colors: ["#ff695f", "#cf7cff", "#ffef8f"], accents: ["fan", "echo", "rain", "wings"] },
} as const;

type BulletFactory = (
  id: number, x: number, y: number, angle: number, speed: number, color: string, radius: number,
  shape: DanmakuBulletShape, behavior: "linear" | "spiral", turn: number,
) => DanmakuBullet;

export function spawnShrinePattern(state: DanmakuBattleState, config: DanmakuBattleConfig, makeBullet: BulletFactory): DanmakuBullet[] {
  const { pattern } = config;
  if (pattern === "training") return [];
  const profile = pattern === "aunn" || pattern === "suika" ? legacy[pattern] : SHRINE_PATTERNS[pattern];
  const { phase: p, phaseFrame: t, bossX: x, bossY: y, playerX, playerY } = state;
  const out: DanmakuBullet[] = [];
  const aim = Math.atan2(playerY - y, playerX - x);
  const speed = 2.2 + p * .23;
  const fire = (angle: number, v: number, tone: 0 | 1 | 2, shape: DanmakuBulletShape, ox = x, oy = y, turn = 0, r = 4.6) => {
    out.push(makeBullet(state.frame * 1000 + 500 + out.length, ox, oy, angle, v, profile.colors[tone], r, shape, turn ? "spiral" : "linear", turn));
  };
  const sides = [-1, 1] as const;
  switch (pattern) {
    case "reimu": {
      // Two counter-rotating seals with alternating red and white arcs.
      if (t % (10 - p) !== 0) break;
      for (const side of sides) {
        const angle = t * .025 + side * DOWN;
        const ox = x + Math.cos(angle) * 65;
        const oy = y + Math.sin(angle) * 65;
        for (let i = 0; i < 6; i++) fire(side * angle + TAU * i / 6, speed, side > 0 ? 0 : 1, "diamond", ox, oy, side * .003);
      }
      break;
    }
    case "ruukoto": {
      // Linear rails sweeping in opposite directions, with gaps between the teeth.
      if (t % (20 - 2 * p) !== 0) break;
      const sweep = Math.sin(t / 52);
      for (let i = 0; i < 18; i++) {
        const side = i % 2 ? 1 : -1;
        fire(DOWN + side * sweep * .27, speed + (i % 3) * .18, i % 2 ? 1 : 0, "needle", 12 + i * 27, -8);
      }
      break;
    }
    case "kana": {
      // Paired pendulums meet on the downbeat.
      if (t % 6 !== 0 || t % 144 > 96) break;
      const swing = Math.sin(t / 23);
      for (const side of sides) for (let i = -p - 1; i <= p + 1; i++) {
        fire(DOWN + side * swing * .69 + i * .15, speed, side > 0 ? 1 : 0, "petal", x + side * 96, y + 28 * swing, -side * .0015);
      }
      break;
    }
    case "mima": {
      if (t % 5 !== 0) break;
      const arms = p + 5;
      for (let i = 0; i < arms; i++) {
        const a = TAU * i / arms + t * .023;
        fire(a, speed + .45 * Math.sin(t / 17), i % 2 ? 0 : 1, "petal", x, y, i % 2 ? .006 : -.005);
      }
      break;
    }
    case "sunny": {
      if (t % (46 - 4 * p) !== 0) break;
      for (let ray = 0; ray < 14; ray++) for (let j = -2; j <= 2; j++) {
        fire(ray * TAU / 14 + Math.sin(t / 63) * .32 + j * .038, speed + .74 - Math.abs(j) * .43, j === 0 ? 1 : 0, "needle");
      }
      break;
    }
    case "luna": {
      // A crescent of pearls curls inwards from alternating sides.
      const interval = 36 - 3 * p;
      if (t % interval !== 0) break;
      const side = t / interval % 2 ? 1 : -1;
      for (let i = -18; i <= 18; i++) {
        const a = i * .085;
        fire(DOWN + a - side * .45, speed + Math.cos(a) * .55, side > 0 ? 0 : 1, "orb",
          x + side * (150 - 68 * Math.cos(a)), y + 68 * Math.sin(a), side * .004);
      }
      break;
    }
    case "star": {
      // Interpolate along a pentagram rather than emitting a circular ring.
      if (t % (52 - 4 * p) !== 0) break;
      for (let i = 0; i < 5; i++) for (let j = 0; j < 13; j++) {
        const a = i * TAU / 5 + t * .006;
        const b = a + 2 * TAU / 5;
        const dx = ((13 - j) * Math.cos(a) + j * Math.cos(b)) / 13;
        const dy = ((13 - j) * Math.sin(a) + j * Math.sin(b)) / 13;
        fire(Math.atan2(dy, dx), (speed + 1.2) * Math.hypot(dx, dy), j ? 0 : 1, "diamond");
      }
      break;
    }
    case "chiyuri": {
      if (t % 6 !== 0) break;
      for (const side of sides) {
        const hand = side * t * (side > 0 ? .045 : .012);
        for (let i = 0; i < 3 + p; i++) fire(hand + i * TAU / (3 + p), speed + side * .46, side > 0 ? 0 : 1, "needle");
      }
      break;
    }
    case "yumemi": {
      if (t % (42 - 4 * p) !== 0) break;
      for (let i = 0; i < 6; i++) {
        const a = i * TAU / 6 + t * .009;
        for (let j = -3; j <= 3; j++) {
          fire(a, speed + j * .27, 0, "diamond");
          if (j) fire(a + j * .09, speed, 1, "orb");
        }
      }
      break;
    }
    case "kokoro": {
      if (t % (24 - 2 * p) !== 0) break;
      for (const side of sides) {
        const smile = Math.sin(t / 60);
        for (let i = -7; i <= 7; i++) {
          fire(DOWN + .085 * i - .18 * side, speed + .024 * smile * i * i, side > 0 ? 0 : 1, "petal", x + 95 * side + 7 * i, y);
        }
      }
      break;
    }
    case "shinmyoumaru": {
      if (t % 4 !== 0 || t % 108 >= 60) break;
      const needle = Math.sin(t / 22) * 150;
      for (let i = -p - 1; i <= p + 1; i++) {
        fire(DOWN + i * .16 - needle / 360, speed + 1.18, i % 2 ? 0 : 1, "needle", x + needle, y, 0, 3.6);
      }
      break;
    }
    case "mizuchi": {
      if (t % 7 !== 0) break;
      const echo = Math.sin(t / 50);
      for (let i = 0; i < 8 + p; i++) {
        const a = i * TAU / (8 + p) + t * .03;
        fire(a, speed, echo > 0 ? 1 : 0, "orb", x + echo * 137, y + Math.cos(t / 50) * 68, .006 * echo);
      }
      break;
    }
    case "sendai": {
      if (t % 8 !== 0 || t % 96 >= 32) break;
      const count = 32 + p * 4;
      for (let i = 0; i < count; i++) {
        fire(i * TAU / count + Math.floor(t / 96) * .15, speed + (t % 96) * .042, t % 96 ? 0 : 1, "orb", x, y, 0, i % 4 ? 4 : 7);
      }
      break;
    }
    case "nina": {
      if (t % (22 - p * 2) !== 0) break;
      for (const side of sides) for (let i = 0; i < 12; i++) {
        fire(DOWN + side * (.22 + .35 * Math.sin(i / 3 + t / 36)), speed + i * .071, side > 0 ? 1 : 0, "petal",
          240 + side * (8 + i * 20), -6, -side * .002);
      }
      break;
    }
  }

  // The secondary rhythm starts after a short read of the signature volley.
  if (t < 60) return out;
  switch (profile.accents[p - 1]) {
    case "fan":
      if (t % (56 - p * 5) === 0) for (let i = -p - 1; i <= p + 1; i++) fire(aim + i * .135, speed + 1.22, 2, "needle");
      break;
    case "rain":
      if (t % (54 - p * 4) === 0) for (let i = 0; i < 14; i++) fire(DOWN, speed + .8, 2, "diamond", i * 35 + (t % 33), -8);
      break;
    case "crossfire":
      if (t % 48 === 0) for (const side of sides) for (let i = 0; i < p + 4; i++) {
        fire(DOWN + side * (.14 + i * .11), speed + .45, 2, "orb", 240 + side * 247, y + 70);
      }
      break;
    case "helix":
      if (t % 8 === 0) for (let i = 0; i < 4; i++) fire(t * .022 + i * DOWN, speed + .69, 2, "needle", x, y, -.006);
      break;
    case "echo":
      if (t % 92 < 15 && t % 7 === 0) for (let i = 0; i < 16; i++) fire(aim + i * TAU / 16, speed + .64, 2, "orb");
      break;
    case "wings":
      if (t % (46 - p * 4) === 0) for (const side of sides) for (let i = -2; i <= 2; i++) {
        fire(Math.atan2(playerY - y, playerX - x - side * 110) + i * .16, speed + .58, 2, "petal", x + side * 110);
      }
      break;
  }
  return out;
}
