import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { sceneChecks, type TableCheck } from "../../../modernization/runtime/story/table-checks.js";
import type { AiGeneratedLine } from "./types.js";
import { speechHints } from "./dialogue-performance.js";

/** Player contributions are always GM scenes. Command presentation has its
 * own opt-in. Dice never authorize a resource change on their own. */
export interface SceneTurn {
  source: "input" | "choice";
  check?: TableCheck;
  owner?: string;
}

export interface GmScene {
  source: SceneTurn["source"] | "command";
  checks: readonly TableCheck[];
  first?: TableCheck;
}

export const MAX_GM_TEXT = 1000;

// The standalone story table keeps its original grade names.
function gmReceipt(check: TableCheck): TableCheck {
  const text = check.text.replace(/大失败$/u, "大崩坏").replace(/叙事恩赐$/u, "叙事大成功");
  return text === check.text ? check : { ...check, text };
}

export function prepareGmScene(state: Readonly<GameState>, owner: string, action: string, turn?: SceneTurn): GmScene {
  const checks = sceneChecks(state, turn?.owner ?? owner, action);
  // A first attempt with a known situation uses the same reserved outcome as
  // its preview. The remaining categories are independent of the wording.
  const first = turn?.check && gmReceipt(turn.check);
  return { source: turn?.source ?? "command", first,
    checks: checks.map(check => first?.method && first.method === check.method ? first : gmReceipt(check)) };
}

export const commandSceneGuidance = [
  "【指令演绎】从上一个看得见的动作接着写。把这次指令的实际过程或结果落到现场，写清它让谁手里的事发生了什么变化。有人开口时，让话从这件事里长出来。",
  "公共地文已经交代的部分直接接下去。平常的小事写到眼前有了回应就停，可以安静结束。不要重开场景、发任务、问玩家接下来怎么办，也不要为已结算的动作检定。",
].join("\n");

export function checkGuidance(check: TableCheck, gm = false) {
  const outcome = {
    catastrophe: (gm ? "大崩坏" : "大失败") + "。写出眼前具体的失手和由此暴露的麻烦。留一个挽回的机会，不捏造永久损失。",
    failure: "失败。让人看清这招为什么没成，留下能换个办法利用的细节。别泄露没查到的答案。",
    success: "成功。具体兑现这一手能取得的结果，不改口、打岔或再考一次。",
    triumph: "大成功。兑现所求，再从在场人物或已有物件中给出一条有用的捷径。",
    boon: (gm ? "叙事大成功" : "叙事恩赐") + "。这一手成功，还让先前不利的一点反过来帮了忙，给玩家一个原先没有的机会。不能凭空发奖。",
  }[check.receipt.grade];
  const focus = check.method && {
    combat: "写位置、攻防和破绽，胜负和伤害以游戏结算为准。",
    perception: "用玩家当场能看见或听见的细节，说明能证实或排除什么。不读心。",
    stealth: "让对方的视线、距离或停顿体现是否暴露。",
    social: "写清对方信了什么、仍坚持什么。尊重对方的意愿，不能强制同意。",
    movement: "写落脚点、距离、阻碍和余地，不擅自切换房间。",
    knowledge: "把依据和能推到哪一步写清，实际物品、门锁与通行状态仍按游戏记录。",
  }[check.method];
  return [outcome, focus, "不报骰点、不重复检定，不代玩家执行下一步。"].filter(Boolean).join("");
}

export function gmGuidance(scene: GmScene) {
  return [
    "【主持续写】把这一回合写成有头有尾的一幕。你负责整场叙事、眼前的环境和在场的人物。用第二人称写玩家能看见、听到和亲历的事。",
    scene.source === "command"
      ? "本幕从刚执行的指令展开。保留游戏给出的过程和结果，演出人物各自的做法和造成的余波。已结算的指令本身不复判。"
      : "玩家" + (scene.source === "choice" ? "刚选定" : "亲自输入") + "的这一步就是本幕起点。接住原意，写到这一手带来的局面显现。答话先回应刚才的问题，行动可以展开必要的中间步骤。不要把玩笑默认成示爱。",
    "让一件事带出下一件事。具体写出最初的动作、阻力或意外、人物如何应对、因此发现了什么或失去了什么机会。让后段用上前段的发现，少做抽象总结。人物不必句句插话，安静的日常也有过程和结果。不要每次都引出谜案。",
    "检定跟着情节走。即使起手只有几个字，过程中也可能需要数次不同检定。先看这一步想解决什么、有什么不确定性，再按 runtime.gm_checks 中该项已有的结果写出后果。不要挑好骰，失败也要推进。平常能自然做到的事不用硬掷。",
    ...(scene.first ? ["起手已确定要检定「" + scene.first.label + "」。在这一步的结果段标出该项，写出相符的后果。"] : []),
    "战斗看攻防，感知看现场线索，潜行看是否暴露，社交看说服与误解，移动看路径与阻碍，知识看推断与解释。每类一幕至多一次，可以交错。检定只影响演出，不自行改游戏位置、时间、关系、物品、胜负或任务。",
    "按 runtime.relationship.meaning 把握分寸。角色有自己的事情和边界。只展开玩家已经表达的意图，不替玩家作新的决定、说额外的台词或许诺。写到这一手有明确落点就收住，让下一次操作留给玩家。不要索取回答、列新选项或另开一轮。",
  ].join("\n");
}

export const gmFormat = [
  "# 单幕输出",
  "只输出中文 JSON。先写顶层 lines 数组，按发生次序逐段写，每段先写 form 再写 text，其他顶层字段放在数组之后。建议 6–16 段、450–850 字，正文、插话和检定合计不超过 1000 字。按现场材料调整，不重复凑字。不要标题、Markdown、骰点文字、说话人前缀、choice 或选项 effects。",
  '地文写成 {"form":"PRINTFORMDL","text":"一段叙述"}。主角色开口另起一项 {"form":"PRINTFORML","text":"不加引号的原话"}。动作、表情、声音和环境都放在地文里。不同人物的台词不能混在一行。',
  '在每次检定所影响的段落开头加 check，例如 {"lines":[{"form":"PRINTFORMDL","text":"行动和起因"},{"check":"感知","form":"PRINTFORMDL","text":"这一步的具体发现或失手"},{"form":"PRINTFORML","text":"人物当场说的话"}]}。示例只说明字段。check 只写类别，真实结果由游戏在这一段之前显示。普通段落省略 check。',
].join("\n");

/** The provider selects a category, never the dice or result. */
export function issuedGmCheck(scene: GmScene | undefined, key: unknown) {
  if (!scene || typeof key !== "string") return undefined;
  return scene.checks.find(check => check.method === key || check.label === key);
}

function clippedText(text: string, room: number, partial: boolean) {
  const prefix = Array.from(text).slice(0, room).join("");
  if (partial) return prefix;
  const closing = prefix.match(/^.*[。！？…][”」』）]?/su)?.[0];
  return closing ?? (room > 1 ? Array.from(prefix).slice(0, -1).join("") + "…" : "");
}

/** Bound the transcript before either rendering or publishing. Check rows
 * count toward the budget, even on stream updates. A truncated response can
 * never carry proposals or evidence from text beyond the visible cut. */
export function boundGmScene(input: readonly AiGeneratedLine[], partial = false, first?: TableCheck) {
  const lines: AiGeneratedLine[] = [];
  let room = MAX_GM_TEXT;
  let truncated = false;
  const used = new Set<string>();
  for (const { gmCheck, aiChoice: _menu, replies, ...row } of input) {
    // If the writer omitted all tags, still honour the check shown on the
    // selected action. Never add a new roll for an unmarked routine scene.
    const issued = gmCheck ?? (!partial && !lines.length && first && !input.some(line => line.gmCheck) ? first : undefined);
    const check = issued?.method && !used.has(issued.method) ? issued : undefined;
    if (check?.method) used.add(check.method);
    const receiptSize = check ? Array.from(check.text).length + 2 : 0;
    const size = Array.from(row.text).length;
    if (size + receiptSize > room) {
      const text = clippedText(row.text, Math.max(0, room - receiptSize), partial);
      if (text && (partial || !lines.length || /[。！？…][”」』）]?$/u.test(text)))
        lines.push({ text, form: row.form, ...speechHints(row, text, row.form), ...(check && { gmCheck: check }) });
      truncated = true;
      break;
    }
    room -= size + receiptSize;
    const line: AiGeneratedLine = { ...row, ...(check && { gmCheck: check }) };
    lines.push(line);
    for (const reply of replies ?? []) {
      const cost = Array.from(reply.text).length;
      if (cost > room) { truncated = true; break; }
      (line.replies ??= []).push(reply);
      room -= cost;
    }
    if (truncated) break;
  }
  return { lines, truncated };
}
