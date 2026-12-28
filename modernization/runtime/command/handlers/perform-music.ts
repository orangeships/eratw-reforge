/**
 * Phase A (实玩反馈 #2) — `COMF416 演奏する` (perform music) ORCHESTRATOR.
 *
 * The single-target settlement math (`@COM416_1`: SOURCE 歓楽/征服 build,
 * outcome/skill/talent scaling, per-target BASE drain + TCVAR:演奏参加 + EXP)
 * already lives in `comf/defs/comf416.ts` as `comf416Def` and is pinned by
 * `comf416.test.ts`. This handler is the MULTI-TARGET orchestrator the
 * `makeComfHandler` factory can't express (the factory settles one
 * `ctx.target`), plus the instrument picker and the cross-target band bonus.
 *
 * Faithful to `@COM416` (`ERB/コマンド関連/COMF/日常系/COMF416 演奏する.ERB`):
 *
 *   1. Instrument selection (`MUSIC_ABLE(30-34)` gate, ERB 32-58). Modeled
 *      as a B9 `pickOne` prompt; when no answer is attached (the web UI does
 *      not yet render B9 pickers) the handler AUTO-PICKS the first usable
 *      instrument — the upstream 随心演奏 / `COM_ALTER_416` random path
 *      (ERB 35-44), made deterministic.
 *   2. Outcome roll ONCE for the whole performance (ERB 106-128 → TFLAG:193),
 *      shared across every listener (NOT re-rolled per target).
 *   3. master DOWNBASE 体力300/気力300 (ERB 155-156).
 *   4. Per-listener `@COM416_1` (reusing `comf416Def.buildSources` +
 *      `applyComfScaling` + `comf416Def.body`), accumulating each
 *      accompanist's 演奏参加 type (TCVAR set by the body).
 *   5. Band/dance bonus (ERB 168-213): `MUSIC_BONUS`/`DANCE_BONUS`/
 *      `BAND_BONUS` and the success/fail post-loop SOURCE adjustment — see
 *      {@link applyBandBonus}.
 *   6. One `applySourceCheck` per listener (SOURCE_CHECK settles each
 *      co-located chara's own SOURCE array — same as 豆まき 364).
 *   7. `TFLAG:好感度BONUS = BAND_BONUS*50` (ERB 215; consumer deferred in
 *      source-check.ts, recorded for parity) + `TIME += 30` (ERB 218).
 *
 * 4.980 adds personal SUCCESS, skill-based outcomes and the working
 * audience's tips or interruption. Existing AI settlement is unchanged.
 * The standalone 演奏集合 helper has no caller in the active COM416 path.
 */

import type { CommandContext, HandlerEntry } from "../types.js";
import type { ObservationEvent } from "../../../schemas/types.js";
import { collectPerformanceScore, musicScoreMessage } from "../../state/music-scores.js";
import type { GameState } from "../../state/game-state.js";
import type { ComfOutcome } from "../comf/comf-def.js";
import { cloneGameState } from "../../state/game-state.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  EXP_ID,
  FLAG_ID,
  SOURCE_ID,
  TALENT_ID,
  TCVAR_ID,
  advanceTimeTicks,
  getMasterBase,
  setMasterBase,
} from "../../state/settlement.js";
import { applySourceCheck, settleSourcePalam } from "../source-check.js";
import { presentNpcs } from "../../scene/presence.js";
import { addItem, hasItem, ITEM_ID } from "../../state/items.js";
import { ITEM_NAMES } from "../../state/item-names.generated.js";
import { allowOriginalEffects } from "../../state/original-effects.js";
import { getSuccessRate } from "../../state/sekuhara.js";
import { declineDecision, resolvePersonalDecision } from "../personal-success.js";
import { INSTRUMENTS, musicAble, usableInstruments } from "../../state/music-ability.js";
import { pickOne, requirePickOne, type PromptSpec } from "../prompt.js";
import { comf416Def } from "../comf/defs/comf416.js";
import { buildComfCtx, applyComfBody, applyComfScaling } from "../comf/make-comf-handler.js";
import { TFLAG_ID, setTflag } from "../../state/tflag.js";

type Blocked = { ok: false; reason: { kind: "precondition"; message: string } };

export { INSTRUMENTS, musicAble, usableInstruments } from "../../state/music-ability.js";

/** The instrument picker (`pickOne`, the collapse of ERB's ASK_M, 47-56). */
export function instrumentPrompt(state: GameState): PromptSpec {
  return pickOne(
    "要使用什么乐器呢……",
    INSTRUMENTS.map((i) => ({
      id: i.item,
      label: i.name,
      disabled: !musicAble(state, i.item),
    })),
  );
}

/** One listener's post-`@COM416_1` snapshot fed to {@link applyBandBonus}. */
export interface MusicTarget {
  charaNum: number;
  /** SOURCE map after buildSources + scaling (歓楽/征服). Mutated in place. */
  sources: Record<number, number>;
  /** TCVAR:演奏参加 — 0 none, 1 楽器, 2 歌唱, 3 舞踏. */
  sanka: number;
  /** This listener's ABL:音楽技能 (drives MUSIC_BONUS + 反感). */
  musicSkill: number;
  /** This listener's TALENT:音感 (drives MUSIC_BONUS). */
  onkan: number;
}

/**
 * Cross-target band/dance bonus (ERB 168-213). Pure so the band math is
 * pinned without driving the full settlement.
 *
 *   MUSIC_BONUS = Σ (音楽技能 + 2*音感) over 楽器/歌唱 accompanists (sanka 1|2)
 *   DANCE_BONUS = Σ 音楽技能 over 舞踏 accompanists (sanka 3)
 *   BAND_BONUS  = #(sanka==1) + #(sanka==2)         (ERB CMATCH, 181)
 *
 * Success (outcome >= 0, ERB 198-213):
 *   BAND_BONUS += outcome(1 on 大成功) + MAX(⌊√MUSIC_BONUS⌋ - 1, 0)
 *   per target: 歓楽 += MUSIC_BONUS*15, 征服 += MUSIC_BONUS*10,
 *               then ×(2+BAND+DANCE)/2  (era trunc, floored at 0)
 * Fail (outcome < 0, ERB 182-197):
 *   per target: 反感 += MUSIC_BONUS*音楽技能; if accompanying, 鬱屈 += 3*MUSIC_BONUS*音楽技能;
 *               反感/鬱屈 ×(2+BAND+DANCE)/2; 歓楽/征服 ×2/(2+BAND+DANCE) (damped).
 *
 * @returns the same target list with `sources` adjusted in place + the
 *          final `bandBonus` (for TFLAG:好感度BONUS).
 */
export function applyBandBonus(
  targets: MusicTarget[],
  outcome: ComfOutcome,
): { targets: MusicTarget[]; bandBonus: number } {
  let musicBonus = 0;
  let danceBonus = 0;
  let bandBonus = 0;
  for (const t of targets) {
    if (t.sanka === 1 || t.sanka === 2) {
      musicBonus += t.musicSkill + 2 * t.onkan;
      bandBonus += 1;
    } else if (t.sanka === 3) {
      danceBonus += t.musicSkill;
    }
  }

  if (outcome < 0) {
    // 失敗 branch (ERB 182-197).
    const denom = 2 + bandBonus + danceBonus;
    for (const t of targets) {
      let hanken = (t.sources[SOURCE_ID.反感] ?? 0) + musicBonus * t.musicSkill;
      let utsu = t.sources[SOURCE_ID.鬱屈] ?? 0;
      if (t.sanka !== 0) utsu += 3 * musicBonus * t.musicSkill;
      hanken = Math.trunc((hanken * denom) / 2);
      utsu = Math.trunc((utsu * denom) / 2);
      const kanraku = Math.trunc(((t.sources[SOURCE_ID.歓楽] ?? 0) * 2) / denom);
      const seifuku = Math.trunc(((t.sources[SOURCE_ID.征服] ?? 0) * 2) / denom);
      t.sources[SOURCE_ID.反感] = hanken;
      t.sources[SOURCE_ID.鬱屈] = utsu;
      t.sources[SOURCE_ID.歓楽] = kanraku;
      t.sources[SOURCE_ID.征服] = seifuku;
    }
  } else {
    // 成功 / 大成功 branch (ERB 198-213).
    bandBonus += outcome; // TFLAG:193 (1 on 大成功, 0 通常)
    bandBonus += Math.max(Math.floor(Math.sqrt(musicBonus)) - 1, 0);
    const factor = 2 + bandBonus + danceBonus;
    for (const t of targets) {
      const kanraku = (t.sources[SOURCE_ID.歓楽] ?? 0) + musicBonus * 15;
      const seifuku = (t.sources[SOURCE_ID.征服] ?? 0) + musicBonus * 10;
      t.sources[SOURCE_ID.歓楽] = Math.max(0, Math.trunc((kanraku * factor) / 2));
      t.sources[SOURCE_ID.征服] = Math.max(0, Math.trunc((seifuku * factor) / 2));
    }
  }
  return { targets, bandBonus };
}

/** `@COM_ABLE416` (ERB 332-370) — modelable guards only. */
// DIM.ERH:52-58 and COM416:63-104. These guests are already in the
// scheduler's room. The command never reassigns a job or summons an NPC.
const BANQUET_JOB = 49;
const MUSIC_JOBS = new Set([45, 46, BANQUET_JOB, 51]);
const TIP_ITEMS = [40, 120, 195, 212, 213, 214, 215, 216, 500, 510, 520, 521, 600, 601, 610, 611, 612, 636, 642, 706];

function performanceAudience(ctx: CommandContext, next: GameState, events: ObservationEvent[]): boolean {
  let interrupted = false;
  const m = next.master.state;
  const report = (text: string) => events.push({ kind: "NARRATION", timestamp: ctx.now(), text });
  for (const listener of presentNpcs(next, next.master.location)) {
    const { CFLAG, ABL, TALENT } = listener.state;
    if (CFLAG[CFLAG_ID.行动] !== 5) continue;
    const job = CFLAG[CFLAG_ID.职种] ?? 0;
    const name = listener.callName ?? "听众";
    if (job === BANQUET_JOB) {
      const education = ABL[ABL_ID.教養] ?? 0;
      m.EXP[EXP_ID.演奏経験] = (m.EXP[EXP_ID.演奏経験] ?? 0) + (education >= 4 ? 2 : 1);
      if ((m.ABL[ABL_ID.音楽技能] ?? 0) + (TALENT[TALENT_ID.心情] ?? 0) >= education) {
        const chips = Math.max(1, ctx.rng.int(education + 1));
        next.casinoChips = (next.casinoChips ?? 0) + chips;
        report(`${name}听得入了迷，向你抛来 ${chips} 枚筹码。`);
        if (!ctx.rng.int(7)) {
          const id = !ctx.rng.int(2) ? 131 : TIP_ITEMS[ctx.rng.int(TIP_ITEMS.length)]!;
          addItem(next, id, 1);
          report(`${name}还送来了${ITEM_NAMES[id] ?? "一份小礼物"}。`);
        }
        continue;
      }
    } else if (MUSIC_JOBS.has(job)) continue;

    const combat = ABL[ABL_ID.戦闘能力] ?? 0;
    const dodge = (m.ABL[ABL_ID.戦闘能力] ?? 0) * (2 + (CFLAG[CFLAG_ID.弾幕勝負勝利] ?? 0));
    if (ctx.rng.int(dodge + 1) > combat) {
      report(`${name}嫌吵，向你丢来一块石头。你闪身躲开了。`);
    } else {
      const hp = getMasterBase(next, BASE_ID.体力);
      setMasterBase(next, BASE_ID.体力, Math.max(0, hp - (combat + 1) * 150));
      report(`${name}嫌吵，丢来的石头砸中了你。`);
      interrupted = true;
    }
  }
  if (interrupted) report("演奏只好中断了。");
  return interrupted;
}

function checkPerformEligible(ctx: CommandContext): { ok: true } | Blocked {
  const s = ctx.state;
  // ERB 368: FLAG:70 時間停止.
  if ((s.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) {
    return { ok: false, reason: { kind: "precondition", message: "时间停止中无法演奏。" } };
  }
  // ERB 343-349: いずれの楽器（30-34）も使えない → no usable instrument blocks.
  if (usableInstruments(s).length === 0) {
    return { ok: false, reason: { kind: "precondition", message: "没有可以演奏的乐器。" } };
  }
  // ERB 356: BASE:MASTER:気力 <= 0.
  if (getMasterBase(s, BASE_ID.気力) <= 0) {
    return { ok: false, reason: { kind: "precondition", message: "精力不足。" } };
  }
  if (allowOriginalEffects(s) && (s.master.state.ABL[ABL_ID.音楽技能] ?? 0) < 3 &&
      s.worldEvents?.some(e => e.kind === "banquet" && e.phase === "active" && e.venue === s.master.location)) {
    return { ok: false, reason: { kind: "precondition", message: "在宴会上演奏需要音乐技能达到 3 级。" } };
  }
  const t = s.charas[ctx.target];
  if (!t) {
    return { ok: false, reason: { kind: "precondition", message: "没有愿意聆听的对象。" } };
  }
  // ERB 358: CFLAG:诶嘿嘿 == 2 (partner-led H).
  if ((t.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0) === 2) {
    return { ok: false, reason: { kind: "precondition", message: "现在的气氛不适合演奏。" } };
  }
  // ERB 362: 睡眠中 / 陪睡中.
  if ((t.state.CFLAG[CFLAG_ID.睡眠] ?? 0) !== 0 || (t.state.CFLAG[CFLAG_ID.陪睡中] ?? 0) !== 0) {
    return { ok: false, reason: { kind: "precondition", message: "对方正在睡觉。" } };
  }
  if (t.state.CFLAG[CFLAG_ID.行动] === 5 &&
      (!allowOriginalEffects(s) || t.state.CFLAG[CFLAG_ID.职种] !== BANQUET_JOB)) {
    return { ok: false, reason: { kind: "precondition", message: "对方正在工作。" } };
  }
  // ERB 353: BATHCHECK/IN_TOILET && AT_HOME — room props deferred (no consumer here).
  return { ok: true };
}

export const performMusicHandlerEntry: HandlerEntry = {
  commandNo: 416,
  prompt: (ctx) => instrumentPrompt(ctx.state),
  execCheck: (ctx) => {
    const r = checkPerformEligible(ctx);
    return r.ok ? { ok: true } : { ok: false, reason: r.reason };
  },
  handler: (ctx: CommandContext) => {
    const next = cloneGameState(ctx.state);

    // 1. Instrument selection: a UI pick (promptAnswer) OR auto-pick the first
    //    usable instrument (随心演奏 / COM_ALTER_416, ERB 35-44).
    const usable = usableInstruments(next);
    const spec = instrumentPrompt(next);
    const picked = requirePickOne(spec, ctx.promptAnswer);
    const instrument =
      typeof picked === "number" && usable.includes(picked) ? picked : usable[0];
    if (instrument === undefined) {
      return {
        state: next,
        events: [
          { kind: "NARRATION" as const, timestamp: ctx.now(), text: "没有可以演奏的乐器。" },
        ],
        outcome: "noop" as const,
      };
    }
    const instrumentIndex = INSTRUMENTS.findIndex(i => i.item === instrument);
    const instrName = INSTRUMENTS[instrumentIndex]!.name;
    const original = allowOriginalEffects(next);
    setTflag(next, TFLAG_ID.使用楽器, instrumentIndex + 1);
    const decision = resolvePersonalDecision(ctx, ctx.target, next);
    if (decision?.code === -2) return declineDecision(ctx, decision);
    const prelude = decision?.events ?? [];
    if (hasItem(next, ITEM_ID.演奏指南書) && ctx.rng.int(2) === 0) {
      next.master.state.EXP[EXP_ID.演奏経験] = (next.master.state.EXP[EXP_ID.演奏経験] ?? 0) + 2;
    }
    if (original && performanceAudience(ctx, next, prelude)) {
      return { state: next, events: prelude, outcome: "noop" as const, kojoHandled: true };
    }

    // One roll per performance, even when several listeners join the band.
    const forced = decision?.code ?? 0;
    const target = next.charas[ctx.target];
    const great = (comf416Def.greatThreshold ?? 10) + (original ? (next.master.state.ABL[ABL_ID.音楽技能] ?? 0) : 0);
    const fail = original && target
      ? Math.min(99, 90 + Math.trunc(getSuccessRate(target, next.master, next) / 5))
      : comf416Def.failThreshold ?? 90;
    const roll = forced === -1 ? -1 : ctx.rng.int(comf416Def.maxRoll ?? 100);
    const outcome: ComfOutcome = forced === -1 ? -1 : roll < great ? 1 : !forced && roll >= fail ? -1 : 0;
    if (original && outcome >= 0) {
      const exp = next.master.state.EXP;
      exp[EXP_ID.演奏経験] = (exp[EXP_ID.演奏経験] ?? 0) + (outcome === 1 ? 6 : 1);
    }
    setTflag(next, TFLAG_ID.SELECTCOM的分岐, outcome);

    // 3. master DOWNBASE 体力300/気力300 (ERB 155-156).
    setMasterBase(next, BASE_ID.体力, getMasterBase(next, BASE_ID.体力) - 300);
    setMasterBase(next, BASE_ID.気力, getMasterBase(next, BASE_ID.気力) - 300);

    const audience = presentNpcs(next, next.master.location).filter(({ state: st }) =>
      !st.CFLAG[CFLAG_ID.睡眠] && (!original || (!st.CFLAG[CFLAG_ID.陪睡中] &&
        !st.CFLAG[CFLAG_ID.衰弱] && !st.TCVAR[TCVAR_ID.烂醉])),
    );
    const targets: MusicTarget[] = [];
    const listenerCosts = new Map<number, Readonly<Record<number, number>>>();
    let accompanists = 0;
    // CVARSET before assigning this performance's parts, including listeners
    // who accompanied last time and have since left the room.
    for (const npc of Object.values(next.charas)) delete npc.state.TCVAR[TCVAR_ID.演奏参加];
    for (const npc of audience) {
      const c = buildComfCtx(ctx, next, npc.charaNum, outcome);
      const sources = comf416Def.buildSources(c);
      applyComfScaling(comf416Def, c, sources);
      const { target: paid } = applyComfBody(comf416Def, c);
      if (paid) listenerCosts.set(npc.charaNum, paid);
      const sanka = npc.state.TCVAR[TCVAR_ID.演奏参加] ?? 0;
      if (sanka !== 0) accompanists++;
      targets.push({
        charaNum: npc.charaNum,
        sources,
        sanka,
        musicSkill: npc.state.ABL[ABL_ID.音楽技能] ?? 0,
        onkan: npc.state.TALENT[TALENT_ID.音感] ?? 0,
      });
    }

    // 5. Band/dance bonus + post-loop SOURCE adjust (pure).
    const plan = applyBandBonus(targets, outcome);

    // COM416:216 restores the selected listener before FAVOR_CALC.
    // AI retains its existing group settlement.
    setTflag(next, TFLAG_ID.好感度BONUS, plan.bandBonus * 50);
    const settleEvents: ObservationEvent[] = [];
    for (const t of plan.targets) {
      const targetCosts = listenerCosts.get(t.charaNum);
      if (original && t.charaNum !== ctx.target) {
        settleSourcePalam(next, next.charas[t.charaNum]!, next.master, t.sources,
          { secondary: true, prepaid: { target: targetCosts } });
        continue;
      }
      const r = applySourceCheck(next, t.charaNum, t.sources, 0, 0, {
        master: { [BASE_ID.体力]: 300, [BASE_ID.気力]: 300 }, target: targetCosts,
      });
      settleEvents.push(...r.events);
    }

    // COM416:218.
    const timeCost = typeof comf416Def.timeCost === "number" ? comf416Def.timeCost : 30;
    const dayEndEvents = advanceTimeTicks(next, timeCost);

    // 8. Narration.
    const tone =
      outcome === 1 ? "演奏大成功！" : outcome === -1 ? "这次演奏有些不尽如人意……" : "完成了演奏。";
    const ensemble = accompanists > 0 ? `（${accompanists}人加入演奏）` : "";
    const head: ObservationEvent = {
      kind: "NARRATION",
      timestamp: ctx.now(),
      commandResult: { commandNo: 416, listenerId: ctx.target, instrument: instrName, grade: outcome,
        part: targets.find(t => t.charaNum === ctx.target)?.sanka ?? 0 },
      text: `演奏了${instrName}。${tone}${ensemble}（听众 ${targets.length}人）`,
    };
    const scores = collectPerformanceScore(next, ctx.target, outcome, ctx.rng);

    return {
      state: next,
      events: [
        head,
        ...prelude,
        ...settleEvents.map((e) => ({ ...e, timestamp: ctx.now() })),
        ...scores.map((score): ObservationEvent => ({ kind: "NARRATION", timestamp: ctx.now(), text: musicScoreMessage(score) })),
        ...(dayEndEvents ?? []).map((e) => ({ ...e, timestamp: ctx.now() })),
      ],
      outcome: "ok" as const,
    };
  },
};
