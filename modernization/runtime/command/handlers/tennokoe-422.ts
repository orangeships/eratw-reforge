/**
 * COMF422 天の声を聞く — listen to the voice of heaven (御仏の声 at a temple).
 * A Lv1 daily QoL/info command, faithful to
 * `ERB/コマンド関連/COMF/日常系/COMF422 天の声を聞く.ERB`.
 *
 * Upstream @COM422 is a superset of 420 る～こと's menu:
 *   [0 想找人 / 1 想做扫除 / 2 想找住在外面的人(广域) / 3 排行榜 / 4 追踪对象 /
 *    10 能力显示 / 11 采集列表 / 12 钓鱼列表 / 13 出现场所 / 100 返回].
 * Local queries keep the modern map as the sole owner of navigation.
 * STALKER_CHANGE selects an id only. It never invokes COM482 or stealth.
 * Only BROAD_HITOSAGASI and RANKING return 1 and charge three minutes.
 */
import type { CommandContext, HandlerEntry } from "../types.js";
import { COMMISSION_PROGRESS, commissionObjective, commissionStatus } from "../../state/commission.js";
import { cloneGameState, type CharaSlot, type GameState } from "../../state/game-state.js";
import { itemCount } from "../../state/items.js";
import { allowOriginalEffects } from "../../state/original-effects.js";
import { advanceTimeTicks, CFLAG_ID, FLAG_ID, SAVEDATA_KEY, TALENT_ID, TCVAR_ID } from "../../state/settlement.js";
import { getTflag, isCommandActionPhase, TFLAG_ID } from "../../state/tflag.js";
import { findOption, pickOne, type PromptSpec } from "../prompt.js";
import { canHearHeaven, mapKeyOf } from "../../world/location-predicates.js";
import { locationToRoomId } from "../../world/room-id-location.js";
import { findPeopleLines, cleanlinessLines } from "./rukoto-420.js";
import { heavenName, rankingLines, rankingPrompt, referenceLines, referencePrompt } from "./tennokoe-lists.js";

function voice(state: Readonly<GameState>): string {
  return locationToRoomId(state.master.location) === 103 ? "佛声" : "天之声";
}

function unavailable({ state, target }: CommandContext): string | undefined {
  if (state.flagStore[FLAG_ID.時間停止]) return "时间停止中，听不到天之声。";
  // @COM_ABLE422 calls GLOBAL_COMABLE(421), the ordinary daily-action branch.
  if (!isCommandActionPhase(state) || getTflag(state, TFLAG_ID.COMABLE管理) === 2 ||
      state.flagStore[FLAG_ID.潜伏] || state.training ||
      state.master.state.CFLAG[CFLAG_ID.诶嘿嘿] === 2 || state.charas[target]?.state.CFLAG[CFLAG_ID.诶嘿嘿] === 2)
    return "现在没有心思倾听。";
  if (!canHearHeaven(state)) return "这里听不到天之声（需在能通天的地方，或拥有祭坛时回到自室）。";
}

function trackable(slot: CharaSlot | undefined): slot is CharaSlot {
  return !!slot && slot.charaNum > 0 && !slot.state.TALENT[TALENT_ID.路人] && !slot.state.CFLAG[CFLAG_ID.出禁];
}

function currentTrack(state: Readonly<GameState>): CharaSlot | undefined {
  const id = state.dlcSavedata?.[SAVEDATA_KEY.STALKED] ?? 0;
  const slot = state.charas[id];
  return Number.isSafeInteger(id) && trackable(slot) ? slot : undefined;
}

function menuPrompt(state: Readonly<GameState>): PromptSpec {
  const tracked = currentTrack(state);
  const original = allowOriginalEffects(state);
  const cost = original ? "（3 分钟）" : "";
  return pickOne(`你静下心来，倾听${voice(state)}…`, [
    { id: 0, label: "想找人", detail: "此地都有谁、在哪个房间" },
    { id: 1, label: "想做扫除", detail: "各房间的清洁度" },
    { id: 2, label: "想找住在外面的人", detail: "广域探查：其它据点都有谁" + cost },
    { id: 3, label: "排行榜", detail: "按项目查看前 20 名" + cost },
    { id: 4, label: original ? "改变【追踪】对象" : "查询【追踪】对象的位置",
      detail: tracked ? `现在：${heavenName(tracked)} · ${tracked.location || "位置不明"}` : "尚未选择追踪对象" },
    { id: 10, label: "能力显示菜单" },
    { id: 11, label: "采集列表" },
    { id: 12, label: "钓鱼列表" },
    { id: 13, label: "出现场所列表" },
    { id: 100, label: "结束倾听" },
  ]);
}

/** QoL_Roster-Stalker.ERB. A normal selection is only committed on 999.
 * AI queries end immediately and can never be replayed as a confirmed write. */
function trackingPrompt(state: Readonly<GameState>, selected?: number): PromptSpec {
  if (selected !== undefined) {
    const question = selected === 888 ? "取消当前的追踪对象？" : `将追踪对象改为${heavenName(state.charas[selected]!)}？`;
    return pickOne(question, [{ id: 999, label: "确认" }, { id: "back", label: "重新选择" }]);
  }
  const current = currentTrack(state);
  const original = allowOriginalEffects(state);
  return pickOne(original ? "选择追踪对象" : "选择要查询的人。AI 开启时只查看位置，不更改追踪对象。", [
    ...Object.values(state.charas).filter(trackable).map(slot => ({
      id: slot.charaNum, label: heavenName(slot), rosterName: heavenName(slot), detail: slot === current ? "当前追踪对象" : undefined,
    })),
    ...(original ? [{ id: 888, label: "取消追踪" }] : []),
    { id: "back", label: "返回" },
  ]);
}

type Selection = number | string;

function nextPrompt(state: Readonly<GameState>, path: Selection[]): PromptSpec | null {
  if (!path.length) return menuPrompt(state);
  if (path.length === 1) {
    switch (path[0]) {
      case 3: return rankingPrompt(allowOriginalEffects(state));
      case 4: return trackingPrompt(state);
      case 10: case 11: case 12: case 13: return referencePrompt(state, path[0]);
    }
  }
  if (path.length === 2 && path[0] === 4 && allowOriginalEffects(state)) return trackingPrompt(state, Number(path[1]));
  return null;
}

/** Recheck every step against the current roster and AI mode. Nothing is
 * written while browsing a submenu, going back, or cancelling. */
function replay({ state, promptAnswer: answer }: CommandContext) {
  const values = answer?.kind === "pick_sequence" ? answer.values : answer?.kind === "pick_one" ? [answer.value] : [];
  const path: Selection[] = [];
  let prompt: PromptSpec | null = menuPrompt(state);
  for (const value of values) {
    if (!prompt || !findOption(prompt, value)) return null;
    if (value === "back") path.pop();
    else path.push(value);
    prompt = nextPrompt(state, path);
  }
  return { path, prompt };
}

/** QoL_IsRequestProgressable is a remote hint, not an execution check.
 * A dowsing target must not be exposed by the highlight. */
function commissionContacts(state: GameState): Set<number> {
  const contacts = new Set<number>();
  for (const slot of state.commissions?.slots ?? []) {
    if (commissionStatus(state, slot.clientId) !== COMMISSION_PROGRESS.Active) continue;
    const objective = commissionObjective(state, slot);
    if (!objective || objective.search) continue;
    if (objective.person) contacts.add(objective.person);
    else if (slot.itemId && slot.itemQty && itemCount(state, slot.itemId) >= slot.itemQty) contacts.add(slot.clientId);
  }
  return contacts;
}

/** BROAD_HITOSAGASI (essence): everyone grouped by their current base map,
 *  excluding the master's own map (that's the local 找人 branch). */
function broadFindLines(state: GameState): string[] {
  const masterMap = mapKeyOf(state.master.location);
  const contacts = commissionContacts(state);
  const byMap = new Map<string, string[]>();
  for (const slot of Object.values(state.charas)) {
    if (!slot.location) continue;
    const map = mapKeyOf(slot.location);
    if (map === masterMap) continue;
    // QOL_WHEREABOUTS_OUTSIDE_PRINT_CHARA's color priority in plain text.
    const tag = contacts.has(slot.charaNum) || commissionStatus(state, slot.charaNum) === COMMISSION_PROGRESS.Completed
      ? "【可推进委托】" : slot.state.CFLAG[CFLAG_ID.行动] ? "【有工作】" : slot.state.TCVAR[TCVAR_ID.発情] ? "【发情】" : "";
    if (!byMap.has(map)) byMap.set(map, []);
    byMap.get(map)!.push(`${heavenName(slot)}：${slot.location}${tag}`);
  }
  if (byMap.size === 0) return ["其它地方没有找到人。"];
  const lines: string[] = [];
  for (const map of [...byMap.keys()].sort()) {
    lines.push(`【${map}】`);
    for (const l of byMap.get(map)!.sort()) lines.push(`  ${l}`);
  }
  return lines;
}

export const tennokoe422HandlerEntry: HandlerEntry = {
  commandNo: 422,
  stagedPrompt: true,
  gateStatus: "complete",
  prompt: ctx => unavailable(ctx) ? null : replay(ctx)?.prompt ?? null,
  execCheck: (ctx) => {
    const message = unavailable(ctx);
    return message ? { ok: false, reason: { kind: "precondition", message } } : { ok: true };
  },
  handler: (ctx) => {
    const next = cloneGameState(ctx.state);
    const reason = unavailable(ctx);
    const result = reason ? null : replay(ctx);
    if (!result || result.prompt) {
      const message = reason ?? "选择无效或情况已变化，请重新倾听。";
      return { state: next, outcome: "blocked", failReason: { kind: "precondition", message },
        events: [{ kind: "NARRATION", timestamp: ctx.now(), text: message }] };
    }
    const [picked, selection] = result.path;
    const id = Number(selection);
    const original = allowOriginalEffects(next);
    let lines: string[];
    switch (picked) {
      case 0:
        lines = [voice(next) + "告知了此地各人的所在：", ...findPeopleLines(next)];
        break;
      case 1:
        lines = [voice(next) + "道出了各处的清洁情况：", ...cleanlinessLines(next)];
        break;
      case 2:
        lines = [voice(next) + "传来了远方各据点的动静：", ...broadFindLines(next)];
        break;
      case 3:
        lines = id === 100 ? ["你结束了排行榜的查询。"] : rankingLines(next, id);
        break;
      case 4: {
        if (original) (next.dlcSavedata ??= {})[SAVEDATA_KEY.STALKED] = id === 888 ? 0 : id;
        if (id === 888) lines = ["已取消追踪。"];
        else {
          const slot = next.charas[id]!;
          lines = [`${original ? "追踪对象已设为" : ""}${heavenName(slot)}：${slot.location || "位置不明"}`];
        }
        break;
      }
      case 10: case 11: case 12: case 13:
        lines = referenceLines(next, picked, id);
        break;
      default:
        lines = ["你停止了倾听。"];
    }
    // @COM422 charges even when returning from @RANKING with 100.
    const timed = original && (picked === 2 || picked === 3);
    const clock = timed ? advanceTimeTicks(next, 3) : [];
    return {
      state: next,
      events: [...lines.map(text => ({ kind: "NARRATION" as const, timestamp: ctx.now(), text })), ...clock],
      outcome: timed ? "ok" : "noop",
    };
  },
};
