import type { Rng } from "../command/types.js";
import type { GameState, CharaSlot } from "../state/game-state.js";
import { emotionSourceWeight, withMob } from "../command/source-relationship.js";
import { getTflag, TFLAG_ID } from "../state/tflag.js";
import { ITEM_ID, itemCount } from "../state/items.js";
import {
  ABL_ID, BASE_ID, CFLAG_ID, EQUIP_SLOT, EX_ID, FLAG_ID, MARK_ID, PALAM_ID, SOURCE_ID, TALENT_ID, TCVAR_ID, palamLevel,
} from "../state/settlement.js";
import { timeZoneOf } from "../world/time-of-day.js";
import { ALICE_VOICE } from "./formatter-data.generated.js";
import { SCOPED_KOJO_SYMBOLS } from "./symbol-table.js";
import type { KojoNameRenderOptions } from "./text-renderer.js";

const limit = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
const slotOf = (state: Readonly<GameState>, id: number) => id === 0 ? state.master : state.charas[id];

/** Shared static K17_GRT bands for gates, K17_GRT_EX and K17_CNAME. */
export function aliceRelationship(alice: CharaSlot, subject: CharaSlot) {
  let flags = 0;
  if ((alice.state.TALENT[TALENT_ID.恋人] ?? 0) !== 0 ||
      (subject.state.MARK[MARK_ID.快楽刻印] ?? 0) >= 3) flags |= 1 << 9;
  if ((alice.state.CFLAG[CFLAG_ID.K17_性癖取得] ?? 0) !== 0) flags |= 1 << 8;
  if ((alice.state.CFLAG[CFLAG_ID.K17_告白事件] ?? 0) !== 0) flags |= 1 << 6;
  if ((subject.state.CFLAG[CFLAG_ID.允许无套] ?? 0) >= 2) flags |= 1 << 7;
  if ((subject.state.TALENT[TALENT_ID.恋慕] ?? 0) !== 0 ||
      (subject.state.TALENT[TALENT_ID.愛欲] ?? 0) !== 0) flags |= 1 << 5;
  const firstEmbrace = subject.state.TCVAR[TCVAR_ID.初次拥抱] ?? 0;
  if (((subject.state.CFLAG[CFLAG_ID.既成事實] ?? 0) & 2) !== 0 ||
      (firstEmbrace < 6 && firstEmbrace !== 0)) flags |= 1 << 4;
  if ((alice.state.CFLAG[CFLAG_ID.K17_约会事件] ?? 0) !== 0) flags |= 1 << 3;
  if (((subject.state.CFLAG[CFLAG_ID.既成事實] ?? 0) & 1) !== 0 ||
      (alice.state.CFLAG[CFLAG_ID.K17_初吻] ?? 0) !== 0) flags |= 1 << 2;
  if ((subject.state.TALENT[TALENT_ID.思慕] ?? 0) !== 0 ||
      (subject.state.TALENT[TALENT_ID.恋慕] ?? 0) !== 0 ||
      (subject.state.TALENT[TALENT_ID.愛欲] ?? 0) !== 0 ||
      (subject.state.TALENT[TALENT_ID.炮友] ?? 0) !== 0) flags |= 1 << 1;
  if ((alice.state.CFLAG[CFLAG_ID.K17_友人事件] ?? 0) !== 0 ||
      (subject.state.ABL[ABL_ID.親密] ?? 0) >= 5) flags |= 1;
  const masks = [0, 1, 3, 7, 15, 23, 55, 127, 255, 511, 1023];
  for (let rank = masks.length - 1; rank > 0; rank--) {
    if ((masks[rank]! & flags) === masks[rank]) return { flags, rank, exact: flags === masks[rank] };
  }
  return { flags, rank: 0, exact: !flags };
}

/** K17_CNAME. Resolve the name from the same actor dictionary as CALLNAME,
 * then apply the personal form of address. No gameplay rank is persisted. */
export function aliceName(id: number, base: string, decorate: boolean, options: KojoNameRenderOptions): string | null {
  const { state, rng } = options;
  const alice = state.charas[17];
  if (!alice || options.charaNum !== 17) return base;
  if (id === 17) return "爱丽丝";
  if (id > 0) return base + ([102, 4, 30].includes(id) ? "大人" : [103, 48, 49].includes(id) ? "桑" : "");
  const master = state.master.state.TALENT;
  const t = alice.state.TALENT;
  let rank = master[TALENT_ID.恋人] === 17 ? 10 : aliceRelationship(alice, alice).rank;
  if (alice.state.CFLAG[CFLAG_ID.勃然大怒] === 1) rank--;
  if (alice.state.MARK[MARK_ID.反発刻印]) rank--;
  rank += t[TALENT_ID.心情] ?? 0;
  const age = master[TALENT_ID.年齢] ?? 0;
  const female = (master[TALENT_ID.性別] ?? 0) & 1;
  const pronoun = age === -1 ? female ? "小姐" : "先生" : "您";
  const suffix = base === "你" ? "" : age >= 1 ? "桑" : female ? "" : "君";
  if (rank < 1) return rank < 0 ? "你" : pronoun;
  if (!rng && (rank < 3 || rank >= 6 || decorate)) return null;
  if (rank >= 6) return (rng!.int(2) ? "你" : base) + (decorate ? ["❤", "♥", "///"][rng!.int(3)]! : "");
  if (rank >= 3) return base + (decorate ? ["///", "♥"][rng!.int(2)]! : "");
  return (rng!.int(2) ? pronoun : base + suffix) + (decorate ? "///" : "");
}

/** K17_GRT_EX:224–323 and K17_ROUND:554. The stable K17_GRT threshold
 * remains a separate read. Never persist a random mood as a relationship. */
export function aliceMoodRank(
  state: Readonly<GameState>, speaker: CharaSlot, subject: CharaSlot,
  rank: number, exact: boolean, rng: Rng,
): number {
  const round = (n: number, d: number) => d ? Math.trunc(n / d) + (Math.trunc(n * 10 / d) % 10 >= 5 ? 1 : 0) : 0;
  const s = subject.state;
  const m = s.TALENT[TALENT_ID.心情] ?? 0;
  const resistance = speaker.state.MARK[MARK_ID.反発刻印] ?? 0;
  if (exact) return limit(rank + m + resistance, 0, 11);
  let down = (m === -1 ? 1 : 0) + resistance;
  let up = (m === 1 ? 1 : 0) + round(Math.trunc((s.BASE[BASE_ID.情緒] ?? 0) / 100)
    + Math.trunc((1000 - (s.BASE[BASE_ID.理性] ?? 0)) / 100), 6);
  const ratio = (id: number) => round(round((speaker.state.BASE[id] ?? 0) * 10, speaker.state.MAXBASE[id] ?? 0), 3);
  if (s.BASE[BASE_ID.酒気]) up += ratio(BASE_ID.酒気);
  if (s.BASE[BASE_ID.憤怒]) down += ratio(BASE_ID.憤怒);
  if (state.flagStore[FLAG_ID.デート相手] === 17) down--;
  if (state.charas[17]?.state.TALENT[TALENT_ID.恋人]) up++;
  if (!s.CFLAG[CFLAG_ID.時間停止バレ]) down += round(s.CFLAG[CFLAG_ID.K17_怀疑] ?? 0, 30);
  const lo = Math.max(0, rank - limit(down, 0, 3));
  const hi = Math.min(10, rank + limit(up, 0, 2));
  const roll = rng.int(4);
  if (roll === 3) return rank;
  if (roll === 0 || (roll === 2 && down > up)) return lo === 0 ? 0 : lo + rng.int(rank - lo + 1);
  return rank + rng.int(hi - rank + 1);
}

/** K17_CHECK_ANGER_COM:340–479 is a prediction for choosing a line.
 * Only the scratch RESULT registers are observed by the caller. */
export function aliceAnger(
  state: Readonly<GameState>, speaker: CharaSlot, subject: CharaSlot,
): { value: number; result?: [number, number] } {
  const mode = getTflag(state, TFLAG_ID.COMABLE管理);
  if (mode >= 2 && state.flagStore[FLAG_ID.時間停止]) return { value: 0 };
  const s = subject.state;
  const src = state.turnContext?.frame?.sourceByChara[subject.charaNum] ?? {};
  const tc = speaker.state.TCVAR;
  const desire = (s.PALAM[PALAM_ID.欲情] ?? 0) + (s.CUP[PALAM_ID.欲情] ?? 0) - (s.CDOWN[PALAM_ID.欲情] ?? 0);
  const delta = Math.max(0, palamLevel(desire, 15) - (tc[TCVAR_ID.欲求不満度管理] ?? 0));
  const pressure = (s.CFLAG[CFLAG_ID.溜まってる度] ?? 0)
    + delta * (30 + (tc[TCVAR_ID.発情] ?? 0) * 20 + (tc[TCVAR_ID.媚薬] ?? 0) * 20);
  const local = emotionSourceWeight(subject, src, "alice-preview");
  let gain = Math.trunc(Math.min((s.ABL[ABL_ID.親密] ?? 0) + 1, 10) * local / 3);
  if (withMob(state)) gain = Math.trunc(gain / 2);
  const emotion = Math.min((s.BASE[BASE_ID.情緒] ?? 0) + Math.min(gain, 200), s.MAXBASE[BASE_ID.情緒] ?? 0);
  const reducer = (id: number) => 100 - Math.trunc(100000 / ((src[id] ?? 0) + 1000));
  const raw = reducer(SOURCE_ID.情愛) + reducer(SOURCE_ID.欲情);
  const loss = Math.trunc(Math.trunc(raw * (palamLevel(desire, 10) + 1) / 4) * (pressure + 1000) / 2000);
  const reason = Math.max(0, (s.BASE[BASE_ID.理性] ?? 0) - loss);
  const reaction = (s.CUP[PALAM_ID.反感] ?? 0) + (s.CUP[PALAM_ID.不快] ?? 0);
  const tier = reaction >= 2000 ? 3 : reaction >= 1000 ? 2 : reaction >= 500 ? 1 : 0;
  const mark = tier > (s.MARK[MARK_ID.反発刻印] ?? 0) ? tier : 0;
  const mood = mark ? -1 : s.TALENT[TALENT_ID.心情] ?? 0;
  const hostile = src[SOURCE_ID.反感] ?? 0;
  const gear = s.EQUIP[EQUIP_SLOT.下半身内衣２] ?? 0;
  let rise = 0;
  if (hostile > 0 && mode === 1 && ![28, 29, 30].includes(gear)) {
    rise = Math.trunc(hostile * 3 * (2000 - emotion) * (500 + reason) / ((2000 + emotion) * (500 + (s.MAXBASE[BASE_ID.理性] ?? 0))));
    if (gear === 27) rise = Math.trunc(rise * 4 / 3);
    if (mood === 1) rise = Math.trunc(rise * 7 / 10);
    if (mood === -1) rise = Math.trunc(rise * 3 / 2);
    if (s.CFLAG[CFLAG_ID.恶作剧]) {
      const drug = s.TCVAR[TCVAR_ID.睡眠薬強度];
      if (drug === 1 || drug === 2) rise = Math.trunc(rise / (drug === 1 ? 2 : 5));
      if (drug === 3) rise = 0;
    }
  }
  const end = (s.BASE[BASE_ID.憤怒] ?? 0) + rise;
  return {
    value: end > (s.MAXBASE[BASE_ID.憤怒] ?? 0) || mark ? mark + 1 : 0,
    result: [limit(end, 0, 1000), rise],
  };
}

export function aliceArgument(raw: string, options: KojoNameRenderOptions): number | undefined {
  if (options.charaNum !== 17) return undefined;
  const value = raw.trim();
  if (/^-?\d+$/.test(value)) return Number(value);
  if (value === "MASTER" || value === "PLAYER") return 0;
  if (value === "TARGET") return 17;
  if (value.startsWith("K17C_")) return SCOPED_KOJO_SYMBOLS["17"]?.CONST?.[value];
  const arg = /^(ARG|LOCAL)(?::(\d+))?$/.exec(value);
  if (arg) return (arg[1] === "ARG" ? options.numericArgs : options.numericLocals)?.[Number(arg[2] ?? 0)];
  return options.namedLocals?.[value] ?? options.namedLocals?.[value.toUpperCase()];
}

/** K17_SPLIT_SHUFFLE, forward Fisher-Yates. Preserve the empty element
 * in the middle when the partner has no authored reaction. */
export function aliceShuffle(parts: string[], rng: Rng): string {
  for (let i = 0; i < parts.length - 1; i++) {
    const j = i + rng.int(parts.length - i);
    [parts[i], parts[j]] = [parts[j]!, parts[i]!];
  }
  return parts.join("");
}

/** Personal text helpers from M_KOJO_K17. The tables contain only text.
 * The three parameters may have been staged earlier in this same walk. */
export function aliceVoice(
  name: string, raw: readonly string[], options: KojoNameRenderOptions,
): string | null {
  const { state, rng } = options;
  const speaker = state.charas[17];
  if (options.charaNum !== 17 || !speaker) return null;
  const numeric = name === "K17_娇喘_绝顶" ? raw.slice(0, 2) : raw;
  const args = numeric.map(value => value === "" ? undefined : aliceArgument(value, options));
  if (args.some((n, i) => raw[i] !== "" && !Number.isSafeInteger(n))) return null;
  if (name === "K17_GT" && args.length <= 1) {
    const zone = args[0] || timeZoneOf(state.time.tickValue);
    return zone < 1 || zone > 7 ? "" : zone <= 2 ? "早上好" : zone <= 4 ? "你好" : "晚上好";
  }
  if (["K17_HEART", "K17_HEART2", "K17_BLUSH"].includes(name)) {
    const blush = name === "K17_BLUSH";
    const count = blush ? (args[0] ?? 0) + 3 : args[0] ?? 1;
    if (args.length > 1 || count < 0 || count > 64) return null;
    return (blush ? "/" : name === "K17_HEART2" ? "♥" : "❤").repeat(count);
  }
  if (!rng) return null;
  const random = rng;
  const s = speaker.state;
  const rank = s.CFLAG[CFLAG_ID.K17_语气亲密度] ?? 0;
  const p = s.CFLAG[CFLAG_ID.K17_语气部位] ?? 0;
  const t = s.CFLAG[CFLAG_ID.K17_语气类型] ?? 0;
  const pick = (row: readonly string[]) => row[random.int(row.length)]!;
  const draw = (key: string, i: number) => pick(ALICE_VOICE[key + i]!);
  const now = (id: number, index: number) => state.turnContext?.frame?.nowExByChara[id]?.[index] ?? 0;
  const noun = (i: number) => draw("noun", i);
  const part = (i: number) => draw("part", i);
  function callG(id = 0, preferred = 0, decorate = 0): string | null {
    const slot = slotOf(state, id);
    if (!slot) return null;
    const ch = slot.state;
    const sex = ch.TALENT[TALENT_ID.性別] ?? 0;
    if (id === 0 && preferred >= 2 && sex === 1 && itemCount(state, ITEM_ID.ペニスバンド)) return "穿戴式假阴茎";
    if (sex < 1 || sex > 3 || preferred < 0 || preferred > 3) return null;
    const mode = !preferred || !(sex & (preferred >= 2 ? 2 : 1)) ? sex : preferred;
    let prefix = "";
    if (decorate && mode === 1) {
      const lv = palamLevel(ch.PALAM[PALAM_ID.潤滑] ?? 0, 5);
      prefix = noun(lv >= 5 ? 7 : lv >= 3 ? 8 : 9);
    } else if (decorate) {
      if ((ch.BASE[BASE_ID.勃起] ?? 0) >= 1000) prefix = noun(id === 0 ? 0 : 10);
      const shape = ch.TALENT[TALENT_ID.形状] ?? 0;
      prefix += noun(id === 0 ? [6, 1, 2, 6, 3, 4, 5][shape] ?? 6 : 11);
    }
    return prefix + (mode === 1 ? noun(15) : sex === 2 ? noun(12) : noun(13) + noun(14));
  }
  function callP(index: number, decorate = 0, id = 17): string | null {
    const ch = slotOf(state, id)?.state;
    if (!ch) return null;
    // Upstream ARG is the part index in two of the adjective checks.
    const other = slotOf(state, index)?.state;
    switch (index) {
      case 0:
        if ((ch.TALENT[TALENT_ID.性別] ?? 0) >= 2) return callG(id, 3, decorate);
        return (decorate && (state.master.state.BASE[BASE_ID.勃起] ?? 0) >= 1000 ? part(0) : "") + part(1);
      case 1: return callG(id, 1, decorate);
      case 2: return part(2);
      case 3: {
        if (!decorate || id === 17 || other?.TALENT[TALENT_ID.性別] === 2) return part(6);
        if (!other) return null;
        const diff = (state.master.state.TALENT[TALENT_ID.胸围] ?? 0) - (other.TALENT[TALENT_ID.胸围] ?? 0);
        return (diff > 0 ? part(3) + "的" : diff < 0 ? part(4) : part(5)) + part(6);
      }
      case 4: return part(7);
      case 5: {
        const n = (ch.EX[EX_ID.Ｂ絶頂] ?? 0) * 10000 + (ch.PALAM[PALAM_ID.快Ｂ] ?? 0) + (ch.PALAM[PALAM_ID.欲情] ?? 0);
        const prefix = !decorate ? "" : n >= 30000 ? "变的" + part(8) : n >= 10000 ? part(9) : n >= 3000 ? part(10) : "";
        return prefix + part(11);
      }
      case 6: return part(12);
      default: return "";
    }
  }

  function sensitivity(): number {
    const id = p === 5 ? 3 : p === 6 ? 4 : p;
    const down = (s.MARK[MARK_ID.反発刻印] ?? 0) + (s.MARK[MARK_ID.苦痛刻印] ?? 0);
    const up = (s.MARK[MARK_ID.不埒刻印] ?? 0) + (s.MARK[MARK_ID.快楽刻印] ?? 0);
    const level = (s.ABL[id > 0 ? id : ABL_ID.欲望] ?? 0) - down + random.int(up + down + 1)
      + (rank >= 6 ? random.int(2) : 0);
    return rank >= 2 ? level < 1 ? -1 : level : limit(level, 0, 4);
  }

  function join(style: number, level: number, end: boolean): string {
    const sep = style & 2
      ? pick(level >= 4 ? ["❤❤", "❤"] : level >= 2 || level === -1
        ? ["♥", "❤", "///"] : ["♥", "///", "///", "…唔", "……", "…"])
      : draw("join", level >= 4 ? 0 : level >= 2 ? 1 : 2);
    return sep + (end ? "" : "　");
  }

  function phrase(kind: "sense" | "kiss" | "service", style: number, level: number, count: number, end: number): string | null {
    if (style === -1) style = random.int(8);
    if (count === -1) count = 1 + random.int(5);
    if (count < 0 || count > 32 || style < 0 || style > 7 || level < -1) return null;
    const z = level >= 6 ? 0 : level >= 4 ? 1 : level >= 2 ? 2 : level >= 0 ? 3 : 4;
    let text = "";
    let prev = "";
    for (let i = 0; i < count; i++) {
      const last = !!end && i === count - 1;
      if (kind === "kiss") {
        const pair = (style & 4 ? 8 : 0) + 2 * Math.max(0, z - 1);
        text += draw(kind, pair) + join(style, level, last);
        if (!last) text += draw(kind, pair + 1);
        continue;
      }
      const bank = kind === "service"
        ? (style & 4) && !(style & 1) ? 4 + z : Math.min(z, 3)
        : (style & 1) ? 10 + Math.min(z, 3) : (style & 4) ? 5 + z : z;
      const row = ALICE_VOICE[kind + bank]!;
      let word = pick(row);
      // A constant test RNG cannot satisfy the original WHILE on its own.
      for (let n = 0; n < 16 && word === prev; n++) word = pick(row);
      if (word === prev) word = row.find(x => x !== prev) ?? word;
      text += word + join(style, level, last);
      prev = word;
    }
    return text;
  }

  function sequence(count = 1, end = 0): string | null {
    const level = p === -1 || p === -2 ? -1 : sensitivity();
    if (p === 4 || p === 6 || p === 51) return phrase("kiss", p === 51 ? t | 4 : t, level, count, end);
    return phrase(p >= 50 || p === -2 ? "service" : "sense", t, level, count, end);
  }

  function middle(id: number): string | null {
    const offset = (t & 4) && !(t & 1);
    if (p >= 50 || p === -2 || ((t & 1) && !(t & 4) && p !== -1) || p === 6) {
      const partner = slotOf(state, id)?.state;
      if (!partner) return null;
      if (partner.TALENT[TALENT_ID.性別] === 1) return "";
      const cap = partner.MAXBASE[BASE_ID.射精] || 10000;
      const n = now(id, EX_ID.射精) ? cap : partner.BASE[BASE_ID.射精] ?? 0;
      const g = callG(id);
      if (g === null || cap < 10) return null;
      const r = (i: number) => draw("reaction", i);
      const text = offset
        ? n >= 6000 ? r(6) + g + r(7) : n >= 3000 ? g + r(8) + r(9) : g + r(10)
        : n >= 10000 ? r(0) + g + r(1) : n >= 6000 ? r(2) + g + r(3) : g + r(n >= 3000 ? 4 : 5);
      return text + join(t, Math.trunc(n / Math.trunc(cap / 10)), false);
    }
    const n = p === -1 ? palamLevel(s.PALAM[PALAM_ID.欲情] ?? 0, 10) * 1000 : s.PALAM[p === 5 ? 3 : p] ?? 0;
    return joyText(t, n, p);
  }

  function joyText(style = 0, n = 0, index = 0): string | null {
    const offset = (style & 4) && !(style & 1);
    const value = index === -1 ? "" : callP(index);
    if (value === null) return null;
    const subject = index === -1 ? "" : value + "唔";
    const joy = (i: number) => draw("joy", (offset ? 4 : 0) + i);
    const text = n >= 6000 ? joy(0) + subject + joy(1) : subject + joy(n >= 3000 ? 2 : 3);
    return text + join(style, Math.trunc(n / 1000), false);
  }

  function finish(arg = 0): string | null {
    let index = -1;
    if (arg >= 0) {
      for (let i = 0; i < EX_ID.射精; i++) if (now(17, i)) { index = i; break; }
      if (index <= 0) return "";
    }
    return finishText(t, index, "");
  }

  function finishText(style = 0, index = -1, extra = ""): string | null {
    const pat = (style & 1 ? 2 : 0) + (style & 4 ? 1 : 0);
    const word = index < 0 ? "" : callP(index);
    if (word === null) return null;
    const prefix = ["要去……", "不要啊……", "咿呀……", "咕行……"][pat]!;
    const subject = index < 0 ? "" : word + (index > 1 ? draw("finish", 0) : "") + "唔";
    const n = index < 0 ? 3 : limit(Math.trunc(((s.ABL[index] ?? 0) + (style & 2 ? now(17, index) : 0)) / 2), 1, 5);
    return prefix + draw("finish", 1 + pat * 2) + "……" + extra + subject + draw("finish", 2 + pat * 2)
      + "～～～～" + (style & 2 ? "❤" : "！").repeat(n);
  }

  switch (name) {
    case "K17_CALL_G": return args.length <= 3 ? callG(...args) : null;
    case "K17_CALL_P": return args.length <= 3 && args[0] !== undefined ? callP(args[0], args[1], args[2]) : null;
    case "K17_AP_DEC": return args.length <= 1 ? join(t, sensitivity(), args[0] === 1) : null;
    case "K17_快乐_娇喘声": return raw.length <= 3 ? joyText(...args) : null;
    case "K17_娇喘_绝顶": {
      if (raw.length > 3) return null;
      const source = raw[2] ?? '""';
      const text = source === "LOCALS" ? options.stringLocals?.[0] : /^"([^"]*)"$/.exec(source)?.[1];
      if (text === undefined || /[%{}]/.test(text)) return null;
      return finishText(args[0], args[1], text);
    }
    case "K17_AP_FINISH": return args.length <= 1 ? finish(args[0]) : null;
    case "K17_AP_NUM": return args.length <= 2 ? sequence(...args) : null;
    case "K17_娇喘声": case "K17_侍奉声": case "K17_啾啪音": {
      if (args.length > 4) return null;
      const [style = -1, level = -1, count = 1, end = 0] = args;
      return phrase(name === "K17_娇喘声" ? "sense" : name === "K17_侍奉声" ? "service" : "kiss", style, level, count, end);
    }
    case "K17_AUTO_PVOICE": {
      if (args.length > 1) return null;
      const length = () => (rank >= 6 ? 2 : 1) + random.int(rank >= 2 ? 2 : 1);
      const a = sequence(length());
      const b = middle(args[0] ?? 0);
      const c = sequence(length());
      if (a === null || b === null || c === null) return null;
      const body = aliceShuffle([a, b, c], random);
      const tail = sequence(1, 1);
      return tail === null ? null : body + tail;
    }
    default: return null;
  }
}
