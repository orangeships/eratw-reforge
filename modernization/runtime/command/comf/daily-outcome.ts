import type { GameState, CharaSlot } from "../../state/game-state.js";
import { allowOriginalEffects } from "../../state/original-effects.js";
import { getSuccessRate } from "../../state/sekuhara.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from "../../state/settlement.js";
import { getTflag, setTflag, TFLAG_ID } from "../../state/tflag.js";
import type { CommandContext } from "../types.js";
import type { ComfOutcomeResolution } from "./comf-def.js";

type Tier = -1 | 0 | 1;

export function datingPlayer(state: Readonly<GameState>, target: number): boolean {
  return target > 0 && (state.dateSession?.partner ?? state.flagStore[FLAG_ID.デート相手]) === target;
}

/** COMFs 300..363 share the rate and the special author decision but have
 * different roll bounds, counter exceptions, trust seeds and extra EXP. */
export function dailyRoll(ctx: CommandContext, next: GameState, slot: CharaSlot, forced: number): Tier {
  const no = ctx.commandNo;
  if (forced < 0) return -1;
  const large = no === 309 || no === 311 || (!forced && (no === 305 || no === 307 || no === 308));
  const size = large ? 110 : 100;
  let roll = ctx.rng.int(size);
  if (!forced && no === 300 && slot.state.TCVAR[TCVAR_ID.烂醉]) roll = 50;
  const great = no === 300 ? (forced ? 8 : 5) : 10;
  if (roll < great) return 1;
  if (forced) return 0;
  const fail = Math.min(size - 1, 90 + Math.trunc(getSuccessRate(slot, next.master, next) / 5));
  return roll >= fail ? -1 : 0;
}

/** COM336 draws twice only when the first (great) check fails and the
 * author hasn't already guaranteed a success. */
function lapPillow(ctx: CommandContext, slot: CharaSlot, forced: number): Tier {
  if (forced < 0) return -1;
  const { ABL, TALENT, BASE, MAXBASE } = slot.state;
  const stamina = BASE[BASE_ID.体力] ?? 0;
  const max = MAXBASE[BASE_ID.体力] ?? 0;
  const limit = Math.max(10, (ABL[ABL_ID.親密] ?? 0) * 10 + (TALENT[TALENT_ID.恋慕] ?? 0) * 50
    + (TALENT[TALENT_ID.幼稚] ?? 0) * 30 - (TALENT[TALENT_ID.羞恥心] ?? 0) * 20
    - (TALENT[TALENT_ID.自尊心] ?? 0) * 20
    + (stamina > Math.trunc(max * 4 / 5) ? -30 : stamina < Math.trunc(max * 2 / 5) ? 30 : 0));
  if (ctx.rng.int(limit) > 120) return 1;
  return !forced && ctx.rng.int(limit) < 30 ? -1 : 0;
}

function seed(no: number, raw: Tier, forced: number): number | undefined {
  switch (no) {
    case 300: return raw;
    case 302: return raw === -1 ? (forced ? -1 : -2) : raw === 1 ? 1 : undefined;
    case 305: return raw === -1 ? -2 : raw === 0 ? 3 : 5;
    case 307: return raw * 2;
    case 309: return raw * 2 + 1;
    case 335: return 10 + (raw === 1 ? 2 : raw);
    case 363: return 3 + raw * 2;
    default: return undefined;
  }
}

export function originalDailyOutcome(ctx: CommandContext, next: GameState): ComfOutcomeResolution | undefined {
  const slot = next.charas[ctx.target];
  if (!slot || !allowOriginalEffects(next)) return;
  const no = ctx.commandNo;
  const forced = getTflag(next, TFLAG_ID.口上によるCOM成否判定);
  if (forced === -2) return { outcome: -1, returnEarly: "noop" };
  if (no === 336) {
    const outcome = lapPillow(ctx, slot, forced);
    setTflag(next, TFLAG_ID.情緒BONUS, outcome === 1 ? 50 : outcome === 0 ? 30 : 0);
    return { outcome };
  }
  const raw = dailyRoll(ctx, next, slot, forced);
  const trust = seed(no, raw, forced);
  let outcome = raw;
  if (no === 302 && !forced && raw === -1 && ctx.rng.int(100) <= 9 && slot.state.CFLAG[CFLAG_ID.职种] === 49)
    outcome = 0;
  if (raw === -1 && ((no === 300 || no === 302) ? !!slot.state.TCVAR[TCVAR_ID.Counter行動]
    : no >= 305 && no <= 311 && forced !== -1 && getTflag(next, TFLAG_ID.COMABLE管理) === 3)) outcome = 0;

  if (no === 300 && raw === 1) {
    const exp = next.master.state.EXP;
    exp[EXP_ID.会話経験] = (exp[EXP_ID.会話経験] ?? 0) + 1;
  }
  if (no === 300 || no === 302 || no === 309 || no === 311) {
    const dating = datingPlayer(next, ctx.target);
    const greatOnDate = raw === 1 && (no === 300 && !forced ? !!slot.state.CFLAG[CFLAG_ID.约会中] : dating);
    const delta = Number(dating) + Number(greatOnDate);
    if (delta) for (const who of [slot, next.master]) {
      const exp = who.state.EXP;
      exp[EXP_ID.約會経験] = (exp[EXP_ID.約會経験] ?? 0) + delta;
    }
  }
  const mismatch = no === 300 && (slot.state.ABL[ABL_ID.教養] ?? 0) > (next.master.state.ABL[ABL_ID.教養] ?? 0) + 3
    && (next.flagStore[FLAG_ID.催眠強度] ?? 0) <= 50;
  if (trust !== undefined) setTflag(next, TFLAG_ID.信頼度管理, trust);
  if (no === 311) setTflag(next, TFLAG_ID.理性削り, 1);
  if (outcome >= 0 && (no === 302 || no === 305 || no === 311))
    setTflag(next, TFLAG_ID.情緒BONUS, no === 302 ? (outcome ? 30 : 20) : (outcome ? 50 : 30));
  if (no === 335) {
    // COM335:61-66. The optional conversation bonus and sobering rolls
    // are independent of the skill roll. Do this before the clock tick.
    const m = next.master.state;
    if (ctx.rng.int(2)) m.EXP[EXP_ID.会話経験] = (m.EXP[EXP_ID.会話経験] ?? 0) + 1;
    const { BASE, MAXBASE } = slot.state;
    const percent = Math.max(0, ctx.rng.int(3) + (outcome === 1 ? 6 : outcome === 0 ? 2 : -1));
    BASE[BASE_ID.酒気] = Math.max(0, (BASE[BASE_ID.酒気] ?? 0) - Math.trunc((MAXBASE[BASE_ID.酒気] ?? 0) * percent / 100));
  }
  return {
    outcome: mismatch ? -1 : outcome,
    ...(mismatch ? { outcomeFlag: -2, frameOutcome: -2 } : {}),
  };
}
