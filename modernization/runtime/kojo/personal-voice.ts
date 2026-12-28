/** Read-only, seeded rendering of personal text functions. None of these
 * functions writes actors, flags, timing or rewards. The weighted tables
 * come from the original ERB, including duplicate and default CASE arms. */
import type { Rng } from "../command/types.js";
import type { CharaSlotState, GameState } from "../state/game-state.js";
import { ABL_ID, CFLAG_ID, PALAM_ID, TALENT_ID, TCVAR_ID } from "../state/settlement.js";
import {
  CLOWNPIECE_VOICE, HECATIA_WORDS, KISUME_VOICE, KOSUZU_VOICE, MINORIKO_COLORS, MINORIKO_HAIR,
  MOMIJI_VOICE, PERSONAL_DESCRIPTIONS,
} from "./formatter-data.generated.js";

function draw(table: readonly string[] | undefined, rng: Rng): string | null {
  return Array.isArray(table) && table.length ? table[rng.int(table.length)] ?? null : null;
}

/** K65_自動喘ぎ.ERB:46–126,297–309. Preserve the original counts: MATCH
 * excludes empty entries but draws from the uncompressed array, and the
 * 恋慕 ending pair advances its counter by just one. */
function momiji(slot: CharaSlotState, rng: Rng, key: string, length: number): string | null {
  const mood = slot.PALAM[PALAM_ID.欲情] ?? 0;
  const count = length || 2 + rng.int(3) + [500, 3000, 30000].filter(n => mood >= n).length;
  const mouth = (slot.CUP[PALAM_ID.快Ｍ] ?? 0) > 0;
  const skilled = (slot.ABL[ABL_ID.技巧] ?? 0) > 4;
  let pool: string[], joins: string[], endings: string[];
  if (key === "控えめ") {
    pool = mouth ? ["吐息", "接吻軽め", "接吻軽め", "接吻軽め"] : ["吐息", "控えめ", "控えめ"];
    joins = ["、", "、", "嗯、", "唔…", "…", "…"];
    endings = ["", "", "唔…", "…", "…", "呜…"];
  } else if (key === "口交音") {
    pool = ["吐息", "接吻", "ディープ接吻", "ディープ接吻"];
    joins = ["、", "嗯、", "…", "唔…", "呜、"];
    endings = ["", "…"];
    if (skilled) {
      pool.push("ディープ口交", "ディープ口交");
      joins.push("唔…！", "…唔！");
      endings.push("", "唔…！", "…唔！");
      if ((slot.ABL[ABL_ID.精液中毒] ?? 0) > 4) {
        joins.push("HPH", "唔HPH");
        endings.push("HPH", "唔HPH");
      }
    }
  } else {
    pool = mouth ? ["吐息", "接吻", "接吻", "接吻軽め"] : ["吐息", "控えめ"];
    if (mouth && skilled) pool.push("吐息", "ディープ接吻", "ディープ接吻");
    joins = ["、", "…", "嗯、", "呜、"];
    endings = mouth ? ["", "…唔", "…"] : ["", "唔…", "…"];
  }
  let finish = endings.filter(Boolean).length;
  if (slot.TALENT[TALENT_ID.恋慕]) {
    if (joins.length <= 9) joins.push("HPH");
    if (finish <= 8) {
      endings[finish++] = "HPH";
      endings[finish] = "唔HPH";
    }
  }
  if (slot.TCVAR[TCVAR_ID.発情]) {
    if (joins.length <= 8) joins.push("HPH", "唔HPH");
    if (finish <= 8) {
      endings[finish++] = "HPH";
      endings[finish++] = "唔HPH";
    }
  }
  let text = "";
  for (let i = 0; i < count; i++) {
    const value = draw(MOMIJI_VOICE[pool[rng.int(pool.length)]!], rng);
    if (value === null) return null;
    text += value;
    if (i + 1 < count) text += joins[rng.int(joins.length)];
  }
  return (text + endings[rng.int(finish)]).replaceAll("HPH", "❤");
}

/** K78_独自関数:134–150 and CHILD_離乳/CHILD_語彙 in DIM.ERH. */
export function minorikoChange(slot: CharaSlotState): number {
  const mode = slot.CFLAG[CFLAG_ID.K78_身体变化] ?? 0;
  if (!mode) return 0;
  const pregnant = slot.CFLAG[CFLAG_ID.妊娠経過日数] ?? 0;
  const sinceDelivery = slot.CFLAG[CFLAG_ID.出産経過日] ?? 0;
  if ((mode === 2 && (slot.TALENT[TALENT_ID.母乳体質] ?? 0) > 0) ||
      pregnant > 60 || (sinceDelivery > 0 && sinceDelivery < 25)) return 2;
  return pregnant > 40 || (sinceDelivery > 0 && sinceDelivery < 45) ? 1 : 0;
}

export function personalVoice(
  name: string, args: readonly string[], owner: number, state: Readonly<GameState>, rng?: Rng,
): string | null {
  const speaker = state.charas[owner]?.state;
  if (!speaker) return null;
  if (name === "ONEDARI_MASTER_TINKO" || name === "M_KOJO_K70_MASTER_TINKO") {
    if (args.length) return null;
    const talents = state.master.state.TALENT;
    const index = [1, 2, 4, 5, 6].indexOf(talents[TALENT_ID.形状] ?? 0);
    return PERSONAL_DESCRIPTIONS[name]?.[index >= 0 ? index : talents[TALENT_ID.濃厚精液] ? 5 : 6] ?? null;
  }
  if (!rng) return null;
  if (name === "K78_ARMPIT_HAIR_MODIFIER" || name === "K78_NIPPLE_MODIFIER") {
    if (args.length > 1 || !/^(?:TARGET|0|78)?$/.test(args[0] ?? "")) return null;
    const slot = args[0] === "78" ? state.charas[78]?.state : speaker;
    if (!slot) return null;
    return draw(name === "K78_NIPPLE_MODIFIER" ? MINORIKO_COLORS[minorikoChange(slot)]
      : MINORIKO_HAIR[slot.CFLAG[CFLAG_ID.K78_腋毛] ?? 0], rng);
  }
  const literal = /^@?"([^"]*)"$/.exec(args[0] ?? "")?.[1];
  if (literal === undefined) return null;
  if (name === "M_KOJO_K111_AUTO") {
    const suffix = /^@?"([^"]*)"$/.exec(args[1] ?? '""')?.[1];
    const table = CLOWNPIECE_VOICE[literal];
    if (owner !== 111 || args.length > 2 || suffix === undefined || !Array.isArray(table)) return null;
    return draw(table, rng)! + suffix;
  }
  if (name === "SEXWORDS_K113") {
    return owner === 113 && args.length === 1 && /^[A-Z]+$/.test(literal)
      ? draw(HECATIA_WORDS[literal], rng) : null;
  }
  if (name === "M_KOJO_K83_AUTO") {
    return args.length === 1 ? draw(KISUME_VOICE[literal], rng) : null;
  }
  const times = name === "K65_AEGI" ? args[1] : args[2];
  if (times !== undefined && !/^\d+$/.test(times)) return null;
  const repeat = Number(times ?? 0);
  if (repeat > 64) return null;
  if (name === "K65_AEGI") return args.length <= 2 ? momiji(speaker, rng, literal, repeat) : null;
  const suffix = /^@?"([^"]*)"$/.exec(args[1] ?? '""')?.[1];
  if (name !== "M_KOJO_K70_AUTO" || args.length > 3 || suffix === undefined) return null;
  let text = "";
  for (let i = 0; i <= repeat; i++) {
    const value = draw(KOSUZU_VOICE[literal], rng);
    if (value === null) return null;
    text += value;
    if (literal === "おくち：中" && !rng.int(8)) text += "…";
    text += suffix;
  }
  return text;
}
