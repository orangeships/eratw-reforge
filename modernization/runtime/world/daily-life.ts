/** Adapted DAILY_EV8/10/12/13/22. Replay builds exactly one candidate from
 * the sleep seed. Consequences belong exclusively to the final choice. */
import type { DailyEventDefinition, DailyEventEffectOutcome } from "./daily-event.js";
import type { CharaSlot, GameState } from "../state/game-state.js";
import { BASE_ID, CFLAG_ID, FLAG_ID } from "../state/settlement.js";
import { addItem } from "../state/items.js";
import { FARM_ITEM } from "../state/farm.js";
import { buffBase } from "../state/buff.js";
import { mapIdOfLocation } from "./location-predicates.js";
import { rememberLife, type LifeOutcome } from "./life-history.js";
import { finishDuel, readDuel } from "./road-duel.js";

type LifeId = 8 | 10 | 12 | 13 | 22;
export const lifeTitles: Readonly<Record<number, string>> = { 8: "菜园的回礼", 10: "远方来信", 12: "灯下特训", 13: "夜半脚步", 22: "寺子屋的纸条" } as const;
const fieldGoal = 60;

function residents(state: Readonly<GameState>, id: 12 | 13) {
  const home = state.homeLocation ?? state.master.homeLocation;
  const area = home ? mapIdOfLocation(home) : null;
  return Object.values(state.charas).filter((s) => {
    const c = s.state.CFLAG;
    const local = home && s.homeLocation && (s.homeLocation === home || (area != null && area === mapIdOfLocation(s.homeLocation)));
    return s.charaNum > 0 && (local || ((!home || area === 0) && (c[CFLAG_ID.神社在住] ?? 0) > 0))
      && (id === 12 ? (c[CFLAG_ID.信頼度] ?? 0) >= 100 : (c[CFLAG_ID.溜まってる度] ?? 0) > 700);
  }).sort((a, b) => a.charaNum - b.charaNum);
}
function children(state: Readonly<GameState>, id: 10 | 22) {
  return Object.values(state.children ?? {}).flat().filter((c) =>
    (c.father === 0 || c.mother === 0) && (id === 10 ? c.independent
      : !c.independent && state.time.dayIndex - c.birthdayDay + 1 >= 60));
}
function ready(state: Readonly<GameState>, id: LifeId): boolean {
  if (id === 8) return (state.flagStore[FLAG_ID.田地工作的成果] ?? 0) >= fieldGoal;
  if (id === 12 || id === 13) return residents(state, id).length > 0;
  return children(state, id).length > 0;
}

function life(id: LifeId, chance: number): DailyEventDefinition {
  return {
    id, label: lifeTitles[id]!,
    condition: (state, rng) => ready(state, id) && rng.int(chance) === 0,
    effect(state, rng, ctx) {
      const active = ctx.session;
      const answer = ctx.answer?.kind === "pick_one" ? ctx.answer.value : undefined;
      const invalid = (): DailyEventEffectOutcome => ({ kind: "unsupported", reason: "daily-life choice expired" });
      if (active && (active.kind !== "daily-life" || active.eventId !== id || active.sleepSeed !== ctx.sleepSeed)) return invalid();
      if (active && answer !== undefined && !active.prompt?.options.some(o => o.id === answer && !o.disabled)) return invalid();
      const narration = (text: string) => ({ kind: "NARRATION" as const, timestamp: ctx.now(), text });
      function ask(opening: string[], question: string, options: { id: string | number; label: string; detail?: string; disabled?: boolean }[],
        data: Record<string, string | number> = {}): DailyEventEffectOutcome {
        return { kind: "needs-input", prompt: { kind: "pick_one", question, options },
          events: opening.map(narration), session: { kind: "daily-life", eventId: id, phase: "life-choice",
            eventDay: state.time.dayIndex, sleepSeed: ctx.sleepSeed, data } };
      }
      function done(lines: string[], companion?: CharaSlot, trust = 0, outcome?: LifeOutcome): DailyEventEffectOutcome {
        rememberLife(state, outcome ?? answer as LifeOutcome, companion?.charaNum);
        if (companion && trust) {
          const flags = companion.state.CFLAG;
          flags[CFLAG_ID.信頼度] = (flags[CFLAG_ID.信頼度] ?? 0) + trust;
          lines.push(`${companion.callName ?? "同伴"}　信赖 +${trust}`);
        }
        (state.dailyEventFlags ??= {})[id] = (state.dailyEventFlags?.[id] ?? 0) + 1;
        return { kind: "applied", events: [narration(`【${lifeTitles[id]!}】`), ...lines.map(narration)] };
      }

      if (id === 8) {
        const count = state.flagStore[FLAG_ID.田地工作的成果]!;
        if (answer === undefined) return ask([
          (state.dailyEventFlags?.[8] ?? 0) ? "熟悉的草帽又从篱笆后面冒了出来。这回，帽檐上缀着一圈新鲜的豆花。"
            : "菜畦里响起细碎的敲门声。一个戴草帽的小个子踮着脚，把一只沾满泥点的包裹递到你手里。",
          `「这是大家凑的谢礼。要是还想往地里种，就把包裹留给我吧。」　已收获 ${count} 份`,
        ], "用 60 份收获积累换一份回礼", [
          { id: "soil", label: "给菜畦添肥", detail: "肥料 ×3" },
          { id: "market", label: "托她去赶集", detail: "带回 1,200 円" },
        ]);
        if (answer !== "soil" && answer !== "market") return invalid();
        state.flagStore[FLAG_ID.田地工作的成果] = count - fieldGoal;
        if (answer === "soil") addItem(state, FARM_ITEM.肥料, 3);
        else state.money += 1200;
        return done([answer === "soil" ? "天一亮，三袋松软的腐叶土已经码在水井旁。肥料 ×3"
          : "包裹换成了一串铜钱，还夹着张歪歪扭扭的收据。钱 +1,200 円", `下一份回礼　收获积累 ${count - fieldGoal} / 60`]);
      }

      if (id === 10 || id === 22) {
        const pool = children(state, id);
        const child = pool[rng.int(pool.length)]!;
        const name = child.name;
        const key = `${child.mother}/${child.id}`;
        if (active && active.data?.child !== key) return invalid();
        if (id === 10) {
          const enclosed = child.love >= 50;
          if (answer === undefined) return ask([
            `封口贴着一片干枫叶，是已经独立的${name}寄来的。`,
            enclosed ? "「今年终于领到工钱了！这份给家里添些好吃的，别再寄回来啦。」"
              : "「我租的屋子也有个小院子。下雨的时候，瓦片响起来跟家里一模一样。」",
          ], "信纸背面还留着一大块空白。", [
            { id: "write", label: "写满家里的近况", detail: `亲情 +8${enclosed ? "　收下 10,000 円" : ""}` },
            { id: "parcel", label: "寄一包家乡点心", detail: "花费 1,000 円　亲情 +15", disabled: state.money < 1000 },
          ], { child: key });
          const parcel = answer === "parcel";
          if ((!parcel && answer !== "write") || (parcel && state.money < 1000)) return invalid();
          const delta = parcel ? -1000 : enclosed ? 10000 : 0;
          state.money += delta;
          child.love += parcel ? 15 : 8;
          return done([parcel ? `你把${name}爱吃的点心包了两层，${enclosed ? "连同汇来的钱一并寄回。" : "夹上了回信。"}`
            : `从屋檐下新筑的巢写到院子里的花，给${name}的回信足足写了三页。`,
            `亲情 +${parcel ? 15 : 8}（现为 ${child.love}）${delta ? `　钱 ${delta > 0 ? "+" : ""}${delta} 円` : ""}`]);
        }

        const accident = rng.int(4) === 0;
        const fee = accident ? Math.max(0, Math.min(state.money, 10000)) : 0;
        if (answer === undefined) return ask([
          `寺子屋捎来一张纸条，落款旁是${name}小小的手印。`,
          accident ? `课间练习时没收住力，弄伤了同窗。要一同去道歉，支付医药费 ${fee} 円。`
            : "老师说，放学后别人都走了，只有这个孩子留下来陪新同学练习写名字。",
        ], "回家路上，孩子一声不响地牵着你的手。", [
          { id: "hear", label: "先听孩子自己说", detail: "亲情 +10" },
          { id: "practice", label: accident ? "一起练习控制力道" : "一起给同学做字帖", detail: "亲情 +5　另一位家长在场时信赖 +3" },
        ], { child: key });
        if (answer !== "hear" && answer !== "practice") return invalid();
        state.money -= fee;
        child.love += answer === "hear" ? 10 : 5;
        const other = state.charas[child.mother || child.father];
        return done([accident ? `${name}低头道了歉，约好明天把落下的笔记送过去。医药费 −${fee} 円`
          : `${name}从书包底下摸出一张纸，两个人的名字并排写在上面。`,
          `亲情 +${answer === "hear" ? 10 : 5}（现为 ${child.love}）`], other, answer === "practice" ? 3 : 0);
      }

      const pool = residents(state, id);
      const partner = pool[rng.int(pool.length)]!;
      const name = partner.callName ?? "同伴";
      const target = partner.charaNum;
      if (active && active.data?.target !== target) return invalid();
      if (id === 12) {
        const encoded = String(active?.data?.moves ?? "");
        if (!/^(?:[123],){0,4}$/.test(encoded)) return invalid();
        const moves = encoded.split(",").slice(0, -1).map((x, i) => Number(x) + i * 10);
        if (answer === "decline") return done([`${name}摘下纸灯。「那就约好，下次换你出题。」`], partner);
        if (answer !== undefined) {
          if (typeof answer !== "number") return invalid();
          moves.push(answer);
        }
        const duel = readDuel(state, ctx.sleepSeed, moves, target);
        if (duel.result) return done(finishDuel(state, duel), partner, duel.result === "win" ? 5 : 2, duel.result);
        return ask(duel.prompt.opening!.map(line => line.text), duel.prompt.question, duel.prompt.options,
          { target, moves: moves.map(move => `${move % 10},`).join("") });
      }

      const walked = active?.data?.walked === 1;
      if (!walked && answer === undefined) return ask([
        "窗纸上掠过一道影子。翻了几次身，走廊里的木板又轻轻响了一声。",
      ], "夜还长，要出门看看吗？", [
        { id: "walk", label: "披衣散步", detail: "沿着脚步声去廊下" },
        { id: "stay", label: "留在房里", detail: "安静休息，气力暂时 +100" },
      ], { target });
      if (!walked && answer === "stay") {
        buffBase(state.master, BASE_ID.気力, 100);
        return done(["你数着檐下滴落的雨露，不知不觉又睡着了。气力暂时 +100"]);
      }
      if (!walked && answer === "walk") return ask([
        `转过墙角，你正撞见${name}慌忙掩上房门。门内沉默了好一会儿，才传来一声「……还在吗？」`,
      ], "门缝里透着一线暖光。", [
        { id: "tea", label: "隔着门约她喝杯茶", detail: "信赖 +4" },
        { id: "quiet", label: "道声晚安，替她留灯", detail: "好感 +15" },
      ], { target, walked: 1 });
      if (!walked) return invalid();
      if (answer === "tea") return done([`${name}端着两只茶杯来了。你们谁也没提刚才的事，一直聊到茶凉。`], partner, 4);
      if (answer !== "quiet") return invalid();
      const flags = partner.state.CFLAG;
      flags[CFLAG_ID.好感度] = (flags[CFLAG_ID.好感度] ?? 0) + 15;
      return done([`身后的门又开了一条缝。「晚安。」${name}的声音轻得像灯芯爆开的那一声响。好感 +15`], partner);
    },
  };
}

export const dailyLifeEvents = [life(8, 5), life(10, 20), life(12, 15), life(13, 10), life(22, 5)];

export function lifeClues(state: Readonly<GameState>) {
  const duelists = residents(state, 12);
  const harvest = state.flagStore[FLAG_ID.田地工作的成果] ?? 0;
  const school = children(state, 22), grown = children(state, 10);
  const hints = [
    `菜园已收获 ${harvest} / 60 份${harvest >= fieldGoal ? "，留意夜里的敲门声" : "，采收作物可积累回礼"}`,
    duelists.length ? `${duelists.slice(0, 3).map(s => s.callName ?? "同伴").join("、")}可能邀你切磋` : "与同住伙伴的信赖达到 100，有机会受邀特训",
    "独自外出或返家，路上可能有人邀战。针雨宜擦弹，环流宜迎击",
  ];
  if (state.animalVisit) hints.unshift(`门前有两行小爪印。留意明早来访的${state.animalVisit.species}。`);
  if (school.length) hints.push(`${school.map(c => c.name).join("、")}已入学，留意寺子屋的消息`);
  if (grown.length) hints.push(`${grown.map(c => c.name).join("、")}已独立，偶尔会寄信回家`);
  return hints;
}
