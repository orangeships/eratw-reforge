import type { GameState } from "../state/game-state.js";
import { BASE_ID } from "../state/settlement.js";
import { deriveCheckSeed, resolveAbilityCheck } from "../world/checks.js";
import { outRoof } from "../world/location-predicates.js";
import type { TableDie, TableTurn } from "./table-turn.js";

type Attempt = Pick<TableTurn, "action" | "die">;
// An action category describes the risk, not a character stat. A routine
// conversation or an unrecognised action is still a full scene turn.
export const tableCategories = {
  combat: { name: "战斗", action: /攻击|反击|迎击|挥拳|挥刀|出拳|格挡|招架|制服|缴械|扭住|击落|撞(?:开)?门|硬推|强推|硬闯|踹(?:开)?门|强行(?:推|撞|掰|夺|抢|破)|扑上去|夺下|飞身(?:抢|扑|挡)/u },
  perception: { name: "感知", action: /观察|搜查|搜索|侦察|察看|勘查|搜寻|寻找.{0,6}(?:痕迹|线索|破绽)|偷听|侧耳(?:细|倾)?听|倾听|听(?:一?听|清)?(?:门后|门内|墙后|墙内|.{0,5}动静)|贴.{0,5}(?:门|墙|窗).{0,4}听|辨(?:别|认|出)|识破|追查|查验|比对|确认.{0,6}(?:真假|真伪)|(?:检查|查看|细看).{0,6}(?:痕迹|脚印|机关|门锁|锁孔|印记|伤口)/u },
  stealth: { name: "潜行", action: /偷看|偷窥|偷溜|潜(?:入|行|进|伏)|尾随|跟踪|隐蔽|隐匿|藏身|躲藏|藏到|躲到|绕开.{0,5}(?:守卫|视线)|悄悄(?:跟|摸|绕|溜|靠近)|蹑手蹑脚|屏住呼吸|趁.{1,8}不注意.{0,5}(?:拿|换|藏|抽|取|溜)/u },
  social: { name: "社交", action: /套(?:出|取|她的|他的|个)?话|旁敲侧击|冒充|诈(?:她|他|出|一)|谎称|撒谎|骗过|虚张声势|声东击西|蒙混过关|说服|劝说|劝服|交涉|谈判|讨价还价|威胁|威吓|恐吓|挑拨|激将|诱导/u },
  movement: { name: "移动", action: /攀爬|攀上|爬上|翻墙|翻越|越过|跃过|跳(?:过|上|下|跃)|飞跃|闪避|躲闪|躲开|避开.{0,5}(?:弹幕|攻击|落石)|逃跑|逃脱|逃离|挣脱|追赶|追上|冲刺|飞奔|纵身|翻滚|游过/u },
  knowledge: { name: "知识", action: /回忆|推理|推断|推算|推测|破解|解读|破译|解谜|鉴定|鉴别|解开.{0,4}谜|撬(?:开)?(?:门|锁|窗)|挑开门闩|拨开锁舌|开锁|(?:挑|拨|夹|剔|钩|抽)(?:掉|出|开|走|松).{0,6}(?:梗|刺|线头|细丝|碎片|木屑|竹屑|碎屑|碎瓷)|(?:解开|解掉|松开).{0,4}(?:死结|绳结|线结)|(?:用|拿|捏着|握着).{0,4}(?:细针|竹签|镊子).{0,6}(?:挑|拨|夹|剔|钩)/u },
} as const;
export type TableMethod = keyof typeof tableCategories;
type Method = TableMethod;

// Conservative action hints for Chinese free input. Mentioning someone else's
// deed, asking a question or declining a risk does not undertake that deed.
function methodOf(action: string): Method | undefined {
  const text = action.replace(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*"/gu, "");
  if (/[?？]|^(?:如果|要是|假如|万一|能不能|可不可以|听说|记得|上次|昨天|别|不要)/u.test(text.trim())) return;
  for (const clause of text.split(/[，。；、,;]|然后|接着/u)) {
    if (/^(?:你|她|他|对方|有人)/u.test(clause.trim())) continue;
    let first: { method: Method; index: number } | undefined;
    for (const method of Object.keys(tableCategories) as Method[]) {
      const match = tableCategories[method].action.exec(clause);
      if (!match || (first && first.index <= match.index)) continue;
      // Scope negation to the lead-in. “劝说她别追” and “辨别笔迹”
      // are actions, whereas “劝她别追” must not trigger a chase.
      const lead = clause.slice(0, match.index);
      if (/不想|不去|不能|不会|放弃|拒绝|阻止|禁止|不敢|避免|劝|别|没|不打算|不再/u.test(lead)
        || /(?:不|未|无意|想起|说起|让她|让他|请她|请他|提到|打听|有人|谁)$/u.test(lead)) continue;
      first = { method, index: match.index };
    }
    if (first) return first.method;
  }
}

/** Only expose the technique and target before the player commits. */
export function previewTableAttempt(action: string) {
  const method = methodOf(action);
  if (!method) return;
  return { name: tableCategories[method].name, difficulty: 7 };
}

// Reuse only a demonstrated observation about the same object in the immediately
// preceding turn. A player's claim that they know a secret supplies no bonus.
function sharesSubject(before: string, now: string) {
  return [/门/u, /锁/u, /窗/u, /信/u, /纸/u, /脚印|足迹/u, /脚步/u, /字迹|笔迹/u,
    /印章/u, /钥匙/u, /机关/u, /声音/u, /账本/u, /封条/u, /杯|茶盏/u, /茶叶|茶汤/u, /书|页脚|折页/u,
    /菜肴|盘子|这道菜/u, /死结|线结|绳结/u, /茶梗/u, /虫网|网兜|网口/u]
    .some(subject => subject.test(before) && subject.test(now));
}

export interface TableCheck {
  text: string;
  method?: Method;
  label?: string;
  receipt: { roll: number; total: number; situation: number; difficulty: 7; grade: keyof typeof results };
}

const results = { catastrophe: "大失败", failure: "失败", success: "成功", triumph: "大成功", boon: "叙事恩赐" };
export function tableGrade(total: number): TableCheck["receipt"]["grade"] {
  return total <= 2 ? "catastrophe" : total <= 6 ? "failure" : total <= 15 ? "success" : total <= 19 ? "triumph" : "boon";
}

/** One roll per owner and ordinal regardless of wording or draft. Reading a
 * receipt never consumes RNG or grants movement, an item or a state change. */
function roll(owner: string, ordinal: number, mode: TableDie, method?: Method, situation = 0, reason = ""): TableCheck {
  // Independent category seeds are equivalent to pre-rolling a pool, without
  // sending unused dice to the model or consuming any gameplay RNG.
  const label = method && tableCategories[method].name;
  const face = (i: number) => resolveAbilityCheck(deriveCheckSeed(0, owner, ordinal, method ?? "manual", i), 0, 0, 7).roll;
  const first = face(0), second = mode === "普通" ? first : face(1);
  const value = mode === "劣势" ? Math.min(first, second) : Math.max(first, second);
  const total = Math.max(1, Math.min(20, value + situation));
  const grade = tableGrade(total);
  const faces = mode === "普通" ? String(value) : first + "、" + second + " 取 " + value;
  const modifier = reason ? " " + reason + (situation > 0 ? "+" : "") + situation + "=" + total : "";
  return { label, method, receipt: { roll: value, situation, total, grade, difficulty: 7 },
    text: (label ? label + " · " : "") + "D20 " + faces + modifier + " · " + results[grade] };
}

/** Legacy hand-rolled checks without an action or state. */
export function tableRoll(owner: string, ordinal: number, mode: TableDie) {
  return roll(owner, ordinal, mode).text;
}

/** Only a completed observation is useful on the very next attempt. */
export function observedClue(check: TableCheck | undefined, move: Attempt) {
  return check?.method === "perception" && check.receipt.total >= check.receipt.difficulty ? move.action : undefined;
}

export function tableCheck(state: Readonly<GameState> | undefined, owner: string, ordinal: number,
  move: Attempt, turns: readonly TableTurn[] = [], priorObservation?: string): TableCheck | undefined {
  const method = state && methodOf(move.action);
  if (!state || !method) return move.die ? roll(owner, ordinal, move.die) : undefined;
  return categoryCheck(state, owner, ordinal, method, move, turns, priorObservation);
}

/** Reserve independent outcomes before writing. The GM can reveal a category
 * at the point where the fiction needs it, even when the input never named it. */
export function sceneChecks(state: Readonly<GameState>, owner: string, action: string) {
  return (Object.keys(tableCategories) as Method[]).map(method =>
    categoryCheck(state, owner, 0, method, { action }, []));
}

function categoryCheck(state: Readonly<GameState>, owner: string, ordinal: number, method: Method,
  move: Attempt, turns: readonly TableTurn[], priorObservation?: string): TableCheck {
  const hour = state.time.hourOfDay;
  const dark = (hour < 6 || hour >= 19) && outRoof(state, state.master.location);
  const tired = (state.master.state.BASE[BASE_ID.体力] ?? 100) < 100;
  const previous = turns[ordinal - 1];
  const setup = ordinal === 0 ? priorObservation
    : previous && observedClue(tableCheck(state, owner, ordinal - 1, previous), previous);
  const clue = method !== "perception" && setup && sharesSubject(setup, move.action);
  const [situation, reason] = (method === "combat" || method === "movement") && tired ? [-2, "疲劳"] as const
    : clue ? [2, "线索"] as const
    : dark && method === "stealth" ? [2, "夜色"] as const
    : dark && (method === "perception" || method === "knowledge") && /看|辨|观察|查|字|锁|印|线头|搜/u.test(move.action) ? [-2, "昏暗"] as const
    : [0, ""] as const;
  return roll(owner, ordinal, move.die ?? "普通", method, situation, reason);
}
