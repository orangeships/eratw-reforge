/**
 * COMF480 弾幕勝負 — realtime and dice duels share one settlement.
 *
 * Realtime play replaces only the non-DLC DANMAKU_BATTLE roll. The original
 * Non-DLC training gear and battle items use the common staged command menu.
 */

import type { ObservationEvent } from "../../../schemas/types.js";
import { collectBattleScore, musicScoreMessage } from "../../state/music-scores.js";
import type { CommandContext, FailReason, HandlerEntry } from "../types.js";
import { roomProps } from "../comable/room-props.js";
import { applySourceCheck } from "../source-check.js";
import { collectDanmakuKojo, type CommandKojoCollection } from "../command-kojo.js";
import { cloneGameState } from "../../state/game-state.js";
import { replayDanmakuBattle, settleDanmakuBattle, settleDanmakuBattleCore, type DanmakuBattleResult } from "../../state/danmaku.js";
import { DANMAKU_PATTERNS, isRealtimeDanmakuTarget, patternForTarget } from "../../state/danmaku-game.js";
import { recordDanmakuPhase } from "../../state/danmaku-progress.js";
import { danmakuAfter, danmakuSpeechEnabled } from "../../kojo/danmaku-after.js";
import { applyKojoEffectsInPlace } from "../../kojo/effects.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  FLAG_ID,
  SOURCE_ID,
  TCVAR_ID,
  advanceTimeTicks,
} from "../../state/settlement.js";
import { TFLAG_ID, setTflag } from "../../state/tflag.js";
import { addItem, hasItem, itemCount, ITEM_ID } from "../../state/items.js";
import { availableDanmakuAssists, danmakuAssist, gipsLevels, isGipsLevel, MAX_GIPS_LEVEL, validDanmakuLoadout, type DanmakuLoadout } from "../../state/danmaku-loadout.js";
import { pickOne, findOption, freeText, type PromptAnswer, type PromptSpec } from "../prompt.js";

type CheckResult = { ok: true } | { ok: false; reason: FailReason };

function block(message: string): CheckResult {
  return { ok: false, reason: { kind: "precondition", message } };
}

function reasonMessage(reason: FailReason): string {
  if ("message" in reason) return reason.message;
  return `命令 ${reason.commandNo} 不存在。`;
}

function callName(ctx: CommandContext, charaNum: number): string {
  if (charaNum === 0) return ctx.state.master.callName ?? "主人公";
  return ctx.state.charas[charaNum]?.callName ?? `角色${charaNum}`;
}

type LoadoutChoice = { kind: "ready"; loadout: DanmakuLoadout } | { kind: "prompt"; spec: PromptSpec } | { kind: "cancel" | "invalid" };

/** Single decoder for the normal command and the realtime entry adapter. */
export function danmakuLoadoutChoice(state: CommandContext["state"], answer?: PromptAnswer): LoadoutChoice {
  const values = answer?.kind === "pick_sequence" ? answer.values : answer?.kind === "pick_one" ? [answer.value] : [];
  if (answer && answer.kind !== "pick_sequence" && answer.kind !== "pick_one") return { kind: "invalid" };
  const levels = gipsLevels(state);
  const assists = availableDanmakuAssists(state);
  const loadout: DanmakuLoadout = { gipsLevel: 0 };
  let index = 0;
  const cancel = { id: "cancel", label: "还是算了" };
  if (levels.length > 1) {
    const labels: Record<number, string> = { 0: "不装备", 1: "Easy", 3: "Normal", 5: "Hard", 10: "Lunatic" };
    const custom = hasItem(state, ITEM_ID.大角虫养成外骨骼);
    const spec = pickOne("要装备特训装置吗？", [
      ...levels.map(level => ({ id: `gips:${level}`, label: `${labels[level] ?? "手动模式"}${level ? ` · 负荷 ${level}` : ""}`,
        detail: level ? "限制弹幕能力，战胜对手后获得额外战斗经验。" : undefined })),
      ...(custom ? [{ id: "gips:manual", label: "手动设定负荷" }] : []),
      cancel,
    ]);
    if (values[index] === undefined) return { kind: "prompt", spec };
    if (!findOption(spec, values[index]!)) return { kind: "invalid" };
    if (values[index] === "cancel") return { kind: "cancel" };
    if (values[index++] === "gips:manual") {
      if (values[index] === undefined) return { kind: "prompt", spec: freeText(`请输入负荷等级（0–${MAX_GIPS_LEVEL}）。`, { placeholder: "例如 15" }) };
      const raw = String(values[index++]);
      if (!/^\d+$/.test(raw) || !isGipsLevel(Number(raw))) return { kind: "invalid" };
      loadout.gipsLevel = Number(raw);
    } else {
      loadout.gipsLevel = Number(String(values[index - 1]).slice(5));
    }
  }
  if (assists.length > 0) {
    const spec = pickOne("要携带弹幕胜负辅助道具吗？", [
      { id: "assist:none", label: "不使用" },
      ...assists.map(item => ({ id: `assist:${item.id}`, label: `${item.name} ×${itemCount(state, item.id)}`, detail: `${item.detail} 开战消耗 1 个。` })),
      cancel,
    ]);
    if (values[index] === undefined) return { kind: "prompt", spec };
    if (!findOption(spec, values[index]!)) return { kind: "invalid" };
    if (values[index] === "cancel") return { kind: "cancel" };
    if (values[index] !== "assist:none") loadout.assistItem = Number(String(values[index]).slice(7));
    index++;
  }
  return index === values.length && validDanmakuLoadout(state, loadout) ? { kind: "ready", loadout } : { kind: "invalid" };
}

// Momiji's personal DANMAKU pack awards the prototype at the next challenge
// after the first victory, stopping that challenge before any battle cost.
const MOMIJI_ID = 65;
const MOMIJI_DANMAKU_PROGRESS = 1800;
function prototypeGiftDue(ctx: CommandContext): boolean {
  if (ctx.target !== MOMIJI_ID || !danmakuSpeechEnabled(ctx.state, ctx.target) || hasItem(ctx.state, ITEM_ID.大角虫养成外骨骼)) return false;
  const flags = ctx.state.charas[MOMIJI_ID]?.state.CFLAG;
  return Boolean(flags && ((flags[MOMIJI_DANMAKU_PROGRESS] ?? 0) >= 2 || flags[CFLAG_ID.弾幕勝負勝利]));
}

/** Both the fullscreen entry and final command must pass the same gate. */
function eligible(ctx: CommandContext): CheckResult {
  if ((ctx.state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) {
    return block("时间停止中无法进行弹幕胜负。");
  }
  if (ctx.target <= 0) return block("没有可挑战的对象。");

  const target = ctx.state.charas[ctx.target];
  if (!target) return block("没有可挑战的对象。");
  const session = ctx.state.danmakuBattle;
  if (session && (
    session.commandNo !== 480 || session.config.mode !== "duel" ||
    session.config.target !== ctx.target || session.startedAtTick !== ctx.state.time.tickValue ||
    !isRealtimeDanmakuTarget(ctx.target) || session.config.pattern !== patternForTarget(ctx.target, "duel")
  )) {
    return block("当前弹幕对战与本次挑战不符。");
  }

  if ((target.state.TCVAR[TCVAR_ID.弾幕勝負不能] ?? 0) !== 0) {
    return block(`${callName(ctx, ctx.target)}已经很累了。明天再说吧`);
  }
  if ((target.state.CFLAG[CFLAG_ID.睡眠] ?? 0) !== 0) {
    return block("睡眠中的对象无法进行弹幕胜负。");
  }
  if ((target.state.TCVAR[TCVAR_ID.泥酔] ?? 0) !== 0) {
    return block("烂醉中的对象无法进行弹幕胜负。");
  }
  if ((target.state.CFLAG[CFLAG_ID.诶嘿嘿] ?? 0) !== 0) {
    return block("当前状态下无法进行弹幕胜负。");
  }
  if ((target.state.CFLAG[CFLAG_ID.行动] ?? 0) === 5) {
    return block("对方正在工作，无法进行弹幕胜负。");
  }
  // Shrine roster exception: Shinmyoumaru starts at zero battle skill.
  if (ctx.target !== DANMAKU_PATTERNS.shinmyoumaru.target && (target.state.ABL[ABL_ID.战斗能力] ?? 0) === 0) {
    return block(`${callName(ctx, ctx.target)}不会弹幕胜负。`);
  }
  if (!roomProps(ctx.state.master.location).training) {
    return block("这里无法进行弹幕胜负。");
  }

  const masterBase = ctx.state.master.state.BASE;
  const targetBase = target.state.BASE;
  if ((masterBase[BASE_ID.気力] ?? 0) < 500 || (masterBase[BASE_ID.体力] ?? 0) < 500) {
    return block(`${callName(ctx, 0)}的体力或气力不足。`);
  }
  if ((targetBase[BASE_ID.気力] ?? 0) < 500 || (targetBase[BASE_ID.体力] ?? 0) < 500) {
    return block(`${callName(ctx, ctx.target)}的体力或气力不足。`);
  }

  return { ok: true };
}

export const comf480HandlerEntry: HandlerEntry = {
  commandNo: 480,
  execCheck: eligible,
  stagedPrompt: true,
  prompt: (ctx) => {
    if (ctx.state.danmakuBattle || !eligible(ctx).ok || prototypeGiftDue(ctx)) return null;
    const choice = danmakuLoadoutChoice(ctx.state, ctx.promptAnswer);
    return choice.kind === "prompt" ? choice.spec : null;
  },
  handler: (ctx) => {
    const check = eligible(ctx);
    if (!check.ok) {
      return {
        state: cloneGameState(ctx.state),
        events: [{ kind: "NARRATION", timestamp: ctx.now(), text: reasonMessage(check.reason) }],
        outcome: "blocked",
        failReason: check.reason,
      };
    }

    const session = ctx.state.danmakuBattle;
    const next = cloneGameState(session ? { ...ctx.state, danmakuBattle: null } : ctx.state);
    const targetName = callName(ctx, ctx.target);
    const masterName = callName(ctx, 0);
    const events: ObservationEvent[] = [];

    if (!session && prototypeGiftDue(ctx)) {
      const flags = next.charas[MOMIJI_ID]!.state.CFLAG;
      addItem(next, ITEM_ID.大角虫养成外骨骼, 1);
      flags[MOMIJI_DANMAKU_PROGRESS] = 3;
      flags[CFLAG_ID.弾幕特能] = (flags[CFLAG_ID.弾幕特能] ?? 0) | (1 << 7);
      return { state: next, outcome: "ok", kojoHandled: true, events: [
        { kind: "NARRATION", timestamp: ctx.now(), text: "椛把河童制造的试作型特训装置送给了你。获得大角虫养成外骨骼，可以在下次弹幕对决装备使用。" },
      ] };
    }
    const choice = session ? undefined : danmakuLoadoutChoice(ctx.state, ctx.promptAnswer);
    if (choice && choice.kind !== "ready") return { state: next, events: [], outcome: "noop" };
    const loadout = session?.config.loadout ?? (choice?.kind === "ready" ? choice.loadout : undefined);

    let result: DanmakuBattleResult;
    let after: ReturnType<typeof danmakuAfter>;
    let scripted: CommandKojoCollection | undefined;
    let cardsLeft: number | undefined;
    let finalCard = "";
    if (session) {
      const battle = replayDanmakuBattle(session);
      recordDanmakuPhase(next, ctx.target, battle.phase);
      // Leaving an unfinished duel is a concession. Only a replayed win pays.
      const won = battle.status === "victory";
      finalCard = `第${battle.phase}阶段「${DANMAKU_PATTERNS[session.config.pattern].phases[battle.phase - 1]!.label}」`;
      cardsLeft = won ? 0 : 5 - battle.phase;
      if (ctx.dialogueRouter) after = danmakuAfter(next, ctx.target, won, battle.phase);
      result = settleDanmakuBattleCore(next, ctx.target, {
        won,
        opponentRemaining: won ? 0 : 1,
        masterRemaining: won ? Math.max(1, battle.playerLives) : 0,
        turns: battle.frame,
        log: [],
        tspSpent: battle.tspSpent,
      }, loadout);
    } else {
      events.push({ kind: "NARRATION", timestamp: ctx.now(), text: "胜负开始！！" });
      result = settleDanmakuBattle(next, ctx.target, ctx.rng, loadout);
    }
    // The compiled post-duel hook reads the pre-reward snapshot like
    // COMF480:62. Its dialogue RNG must not advance the combat/loot stream.
    if (!after && danmakuSpeechEnabled(next, ctx.target)) {
      scripted = collectDanmakuKojo(ctx, cardsLeft ?? result.opponentRemaining, result.masterRemaining);
      if (scripted.resolution && scripted.resolution.status !== "not-authored") after = scripted.resolution;
    }
    if (ctx.target === MOMIJI_ID && danmakuSpeechEnabled(next, ctx.target)) {
      const flags = next.charas[ctx.target]!.state.CFLAG;
      if ((flags[MOMIJI_DANMAKU_PROGRESS] ?? 0) < 2) flags[MOMIJI_DANMAKU_PROGRESS] = result.won ? 2 : 1;
    }
    if (loadout?.assistItem !== undefined) events.push({ kind: "NARRATION", timestamp: ctx.now(), text: `本次弹幕对决消耗了 1 个${danmakuAssist(loadout.assistItem)?.name ?? "辅助道具"}。` });
    if (result.favorBonus !== 0) {
      setTflag(next, TFLAG_ID.好感度BONUS, result.favorBonus);
    }

    events.push({
      kind: "NARRATION", timestamp: ctx.now(),
      commandResult: { commandNo: 480, playerWon: result.won, opponentId: ctx.target },
      text: result.won
        ? finalCard ? `${masterName}击破了${targetName}的${finalCard}，赢得了弹幕胜负！` : `${masterName}赢得了和${targetName}的胜负！`
        : finalCard ? `${masterName}在${finalCard}输掉了与${targetName}的弹幕胜负。` : `${masterName}输掉了……`,
    });

    if (after && !scripted?.pendingKojoChoice) {
      applyKojoEffectsInPlace(next, after.effects);
      if (scripted) events.push(...scripted.events);
      else for (const line of after.lines) {
        events.push({ kind: "DIALOGUE_LINE", charaNum: ctx.target, text: line.text, form: line.form, timestamp: ctx.now() });
      }
    }
    if (result.firstWin) {
      events.push({
        kind: "NARRATION",
        timestamp: ctx.now(),
        text: `【第一次战胜${targetName}】`,
      });
    }
    if (result.strongEnemyBonus) {
      events.push({
        kind: "NARRATION",
        timestamp: ctx.now(),
        text: "【强敌BONUS！所获经验提高】",
      });
    }
    if (result.gipsExperience > 0) events.push({ kind: "NARRATION", timestamp: ctx.now(), text: `【特训装置 · 战斗经验 +${result.gipsExperience}】` });
    if (result.tspSpent) events.push({ kind: "NARRATION", timestamp: ctx.now(), text: `【弹幕辅助道具 · TSP 消耗 ${result.tspSpent}】` });
    for (const score of collectBattleScore(next, ctx.target, ctx.rng)) {
      events.push({ kind: "NARRATION", timestamp: ctx.now(), text: musicScoreMessage(score) });
    }

    const sourceResult = applySourceCheck(
      next,
      ctx.target,
      { [SOURCE_ID.歓楽]: result.sourcePleasure },
      0,
      result.trustSeed,
    );
    events.push(
      ...sourceResult.events.map((event) => ({
        ...event,
        timestamp: ctx.now(),
      })),
    );

    events.push(
      ...advanceTimeTicks(next, 60).map((event) => ({
        ...event,
        timestamp: ctx.now(),
      })),
    );

    // Keep all earned rewards before the replayable prefix. Replaying
    // a nested prompt must never replace or re-award the battle settlement.
    if (scripted?.pendingKojoChoice) events.push(...scripted.events);
    return {
      state: next,
      events,
      outcome: "ok",
      ...(scripted?.pendingKojoChoice && { pendingKojoChoice: scripted.pendingKojoChoice }),
      ...(after ? { kojoHandled: true, commandKojoResolution: after } : {}),
    };
  },
};
