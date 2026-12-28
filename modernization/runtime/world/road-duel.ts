import type { GameState, OutingChoicePromptSpec } from "../state/game-state.js";
import { ABL_ID, BASE_ID, EXP_ID, advanceTimeTicks } from "../state/settlement.js";
import { createRng } from "../command/rng.js";

// A short, replayable spell duel. Only the seed and player inputs survive a
// save. Health, energy, the telegraph and the outcome are never trusted inputs.
const patterns = [
  { name: "针雨", sky: "╲  ↓  ╱", hint: "直线齐射，擦弹可还击。", damage: 2 },
  { name: "环流", sky: "◎  ◎  ◎", hint: "弹环向内收紧，迎击可打散。", damage: 1 },
  { name: "蓄势", sky: "·  ✧  ·", hint: "本轮不会攻击，下一轮必出针雨。", damage: 0 },
] as const;
const travelers = ["背着竹篓的山童", "叼着草叶的妖狸", "赶路的白狼天狗", "提着纸灯的妖狐"];
const LIMIT = 5;
export type Duel = ReturnType<typeof readDuel>;

export function readDuel(state: Readonly<GameState>, seed: number, moves: readonly number[], partner?: number) {
  const rng = createRng(seed);
  const training = partner !== undefined;
  const target = training ? state.charas[partner] : undefined;
  const name = training ? target?.callName ?? "同伴" : travelers[rng.int(travelers.length)]!;
  const lv = state.master.state.ABL[ABL_ID.战斗能力] ?? 0;
  const rival = training ? target?.state.ABL[ABL_ID.战斗能力] ?? 0 : Math.max(0, lv + rng.int(4) - 1);
  const tired = (state.master.state.BASE[BASE_ID.体力] ?? 0) < 500;
  const maxHp = 4 + Number(lv > rival) - Number(tired);
  const armor = 5 + Math.min(2, Math.max(0, rival - lv));
  let hp = maxHp, enemy = armor, power = 1, pattern = rng.int(3);
  let result: "win" | "loss" | "draw" | undefined;
  const log: string[] = [];
  for (const [turn, move] of moves.entries()) {
    const moveIndex = move - turn * 10;
    if (result || ![1, 2, 3].includes(moveIndex) || (moveIndex === 3 && power < 2)) {
      throw new Error("invalid duel input");
    }
    const incoming = patterns[pattern]!;
    const graze = moveIndex === 1, burst = moveIndex === 3;
    const taken = burst || (graze ? pattern === 0 : pattern === 1) ? 0 : incoming.damage;
    const dealt = burst ? 4 : graze ? Number(pattern === 0) : 2;
    hp = Math.max(0, hp - taken);
    enemy = Math.max(0, enemy - dealt);
    power = burst ? power - 2 : Math.min(2, power + Number(graze));
    const action = burst ? "灵击" : graze ? "擦弹" : "迎击";
    log.push(`第${turn + 1}轮　${incoming.name} → ${action}　击破 ${dealt} · 受击 ${taken}`);
    pattern = pattern === 2 ? 0 : rng.int(3);
    if (!hp || !enemy) result = !hp && !enemy ? "draw" : enemy ? "loss" : "win";
    else if (turn + 1 === LIMIT) result = "draw";
  }
  const bar = (n: number, max: number) => "◆".repeat(n) + "◇".repeat(max - n);
  const next = patterns[pattern]!;
  const status = `我方 Lv.${lv} ${bar(hp, maxHp)}　灵力 ${bar(power, 2)}　对方 Lv.${rival} ${bar(enemy, armor)}`;
  const index = moves.length * 10;
  const prompt: OutingChoicePromptSpec = {
    kind: "pick_one",
    opening: [
      ...(!log.length ? [{ kind: "narration" as const, text: training
        ? `${name}把两盏纸灯挂在廊下。「灯灭就算输。看仔细，别只盯着我的手。」`
        : `一枚光弹擦过耳畔。${name}在路中央画了一条线。「过路？先接我几招！」` }] : []),
      { kind: "narration", text: status },
      { kind: "narration", text: log.at(-1) ?? `五轮内击破对方，双方同时耗尽算平手。${tired ? "体力不足 500，护盾少一格。" : ""}${training ? "切磋不耗时。" : "交手耗时 15 分钟。"}` },
    ],
    question: `第 ${moves.length + 1} / ${LIMIT} 轮　${next.sky}　${next.name} · ${next.hint}`,
    options: [
      { id: index + 1, label: "擦弹", detail: "灵力 +1　避开针雨并反击 1 点" },
      { id: index + 2, label: "迎击", detail: "击破 2 点　打散环流" },
      { id: index + 3, label: "灵击", detail: "消耗 2 灵力　无伤击破 4 点", disabled: power < 2 },
      { id: "decline", label: training ? "收手" : "绕路离开", detail: training ? "结束切磋，不计成绩" : "耗时 5 分钟，不获经验" },
    ],
  };
  return { result, prompt, log, name, status, rival, lv, training };
}

export function finishDuel(state: GameState, duel: Duel): string[] {
  if (!duel.result) throw new Error("unfinished duel");
  const won = duel.result === "win", tied = duel.result === "draw";
  const xp = won ? 5 + Math.min(10, duel.rival) : tied ? 3 : 1;
  const exp = state.master.state.EXP;
  exp[EXP_ID.戦闘経験] = (exp[EXP_ID.戦闘経験] ?? 0) + xp;
  const cost = Math.max(0, Math.min(won ? 40 : 100, state.master.state.BASE[BASE_ID.体力] ?? 0));
  if (!duel.training) {
    advanceTimeTicks(state, 15);
    const base = state.master.state.BASE;
    base[BASE_ID.体力] = (base[BASE_ID.体力] ?? 0) - cost;
  }
  const line = won ? "最后一圈光点碎成细雨。「漂亮！刚才那招，我得记下来。」"
    : tied ? "纸灯摇了两下，谁也没能分出胜负。「留到下次吧。」"
    : "眼前的光点一齐熄灭。「别急着抢攻。针雨落下时，贴着边走。」";
  return [`${duel.name} · ${won ? "胜利" : tied ? "平局" : "落败"}　${duel.status}`, ...duel.log, line,
    `战斗经验 +${xp}${duel.training ? "" : `　体力 −${cost}　耗时 15 分钟`}`];
}
