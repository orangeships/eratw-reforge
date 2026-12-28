import { cloneGameState, type GameState } from "../state/game-state.js";
import { BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID } from "../state/settlement.js";
import { isBugSeason, mushitoriSpot, netWindow, NET_SPOTS, storeNpcCaughtBug, type NpcNetReplay } from "../state/bug-catching.js";
import { canHandleNpcItems, canUseNpcItemOnPlayer, npcPossessions, useNpcItemOnPlayer } from "../command/handlers/item-use.js";
import { storeNpcItem, transferNpcItem } from "../state/npc-items.js";
import { gatherFirstFind, gatheringSpot } from "../state/gathering.js";
import { rollNpcCatch, settleNpcCatchCost } from "../command/handlers/bug-catching.js";
import { comf480HandlerEntry } from "../command/handlers/danmaku.js";
import { comf411HandlerEntry } from "../command/comf/defs/comf411.js";
import { comf368HandlerEntry } from "../command/handlers/family7.js";
import { mushiBattle483HandlerEntry } from "../command/handlers/mushi-battle-483.js";
import { roomProps } from "../command/comable/room-props.js";
import { createRng } from "../command/rng.js";
import { isHMode } from "../command/h-mode.js";
import type { HandlerEntry } from "../command/types.js";
import { addKiss } from "../state/kiss.js";
import { fishingSpot } from "../state/fishing.js";
import { recordAgentDailyActivity } from "../agent/daily-ledger.js";
import { canStartFreeActionType, startNpcFishing } from "../world/free-action.js";
import { canOfferNpcDate, datePlanScheduleLabel, offerNpcDate } from "../world/date-appointments.js";
import { canOfferDialogueAccompany, clearDialogueAccompanyPermit, hasDialogueAccompanyDecision, offerNpcAccompany } from "./dialogue-action.js";

interface Turn {
  state: GameState;
  actor: number;
  name: string;
  requestId: string;
}
type Available = (state: Readonly<GameState>, actor: number) => boolean;
export type NpcJointCommand = 368 | 411 | 480 | 483;
interface Receipt {
  fact: string;
  reply: string;
  invitation?: NpcJointCommand | "accompany" | "date";
  netReplay?: NpcNetReplay;
}
interface Action {
  label: string;
  criterion: string | ((state: Readonly<GameState>, actor: number) => string);
  available?: Available;
  perform: (turn: Turn) => Receipt | null;
}

function fieldRng(state: GameState, actor: number) {
  return createRng(state.time.tickValue * 1009 + actor * 97 + (state.charas[actor]!.state.EXP[EXP_ID.採集経験] ?? 0));
}

export function canJudgePersonalTurn(state: Readonly<GameState>, actor: number) {
  const slot = state.charas[actor];
  if (!slot || actor <= 0 || actor === state.master.charaNum || slot.location !== state.master.location
    || state.sleepSession || state.danmakuBattle || state.fishingGame
    || state.stoneContestSession || state.flagStore[FLAG_ID.時間停止] || isHMode(state, actor)
    || state.master.state.CFLAG[CFLAG_ID.睡眠] || slot.state.CFLAG[CFLAG_ID.睡眠]) return false;
  return true;
}

const jointHandlers = {
  368: comf368HandlerEntry,
  411: comf411HandlerEntry,
  480: comf480HandlerEntry,
  483: mushiBattle483HandlerEntry,
} satisfies Record<NpcJointCommand, HandlerEntry>;

/** These activities retain the venue, participant and equipment rules of the
 * real command. The original player entry runs only after the player accepts. */
export function canJoinNpcCommand(state: Readonly<GameState>, actor: number, commandNo: NpcJointCommand): boolean {
  if (!canJudgePersonalTurn(state, actor) || (commandNo === 411 && !roomProps(state.master.location).training)) return false;
  return jointHandlers[commandNo].execCheck?.({
    state, commandNo, actor: state.master.charaNum, target: actor, now: () => 0, rng: createRng(0),
  }).ok === true;
}

function sceneAction(label: string, criterion: string, fact: string, reply: string): Action {
  return { label, criterion, perform: ({ name }) => ({ fact: name + fact, reply }) };
}

function jointAction(commandNo: NpcJointCommand, label: string, criterion: string, fact: string, reply: string): Action {
  return {
    label, criterion, available: (state, actor) => canJoinNpcCommand(state, actor, commandNo),
    perform: ({ name }) => ({ fact: name + fact, reply, invitation: commandNo }),
  };
}

const following = (state: Readonly<GameState>, actor: number) =>
  (state.charas[actor]?.state.CFLAG[CFLAG_ID.同行] ?? 0) > 0;

const canFish = (state: Readonly<GameState>, actor: number) => {
  const slot = state.charas[actor];
  return !!slot && !!fishingSpot(slot.location) && !state.freeActions?.[actor]?.remainingMinutes
    && (slot.state.CFLAG[CFLAG_ID.行动] ?? 0) !== 5 && canStartFreeActionType(state, slot, 10);
};

// Player COM identity supplies the vocabulary. Directional NPC settlements
// never promote the NPC to MASTER or inherit the player's relationship gates.
const actions = {
  COM300: sceneAction("会话／交流", "角色主动开启一轮会话，有眼下具体想聊的主题。", "主动和你攀谈。", "你今天遇上什么有意思的事了吗？"),
  COM302: sceneAction("身体接触", "角色有明确的日常身体接触意图，例如亲近地挨过来；双方没有拒绝或不适。", "挨到你的身旁，轻轻碰了碰你。", "我就坐这儿啦。"),
  COM305: sceneAction("索求膝枕", "角色向主角请求让自己枕在主角膝上。选中只代表开口请求。", "问你能不能让她枕一会儿膝。", "能借你的膝盖靠一会儿吗？"),
  COM306: sceneAction("抚摸肚子", "角色有当下抚摸主角肚子的明确意图与合适语境，双方没有拒绝或不适。", "轻轻揉了揉你的肚子。", "这样舒服一点吗？"),
  COM307: sceneAction("捏脸蛋", "角色想当场轻捏主角脸蛋，双方正在互相逗弄。", "轻轻捏了捏你的脸。", "哎，别摆那张脸嘛。"),
  COM308: sceneAction("戳脸颊", "角色想当场轻戳主角脸颊，双方正在互相逗弄。", "用指尖轻轻戳了戳你的脸颊。", "回神啦。"),
  COM309: sceneAction("摸头", "角色正在安慰或鼓励主角，并有当下要摸主角头的具体迹象。", "抬手轻轻揉了揉你的头发。", "好啦，好啦。"),
  COM311: sceneAction("拥抱", "角色明确想抱住主角，本轮也体现主角愿意接受。", "轻轻抱了你一下。", "嗯，就这样待一会儿。"),
  COM312: {
    label: "接吻", criterion: "角色明确想现在亲吻主角，而且主角在本轮明确表示愿意。单方意图、玩笑、犹豫或拒绝都不成立。",
    perform: ({ state, actor, name }) => {
      addKiss(state, state.charas[actor]!);
      return { fact: name + "吻了你一下。", reply: "嗯……" };
    },
  },
  COM335: sceneAction("照料", "主角当下需要照顾，角色明确要在这里照看主角。", "靠过来查看你的状况，留在身旁照看。", "先歇一歇，我就在这儿。"),
  COM336: sceneAction("给膝枕", "角色想让主角枕在自己的膝上，主角在本轮明确表示愿意。", "让你把头枕在她的膝上。", "就这样歇一会儿吧。"),
  COM351: {
    label: "带出去／解除同行",
    criterion: (state, actor) => following(state, actor)
      ? "已经同行，角色明确表示此刻想结束同行、各自行动。"
      : "角色现在想和主角同行，主动发出邀请，等待主角答复。",
    available: (state, actor) => following(state, actor)
      || (canOfferDialogueAccompany(state, actor) && !hasDialogueAccompanyDecision(state, actor)),
    perform: ({ state, actor, name, requestId }) => {
      if (following(state, actor)) {
        state.charas[actor]!.state.CFLAG[CFLAG_ID.同行] = 0;
        if (!Object.values(state.charas).some(slot => (slot.state.CFLAG[CFLAG_ID.同行] ?? 0) > 0))
          state.master.state.CFLAG[CFLAG_ID.同行] = 0;
        clearDialogueAccompanyPermit(state, actor);
        return { fact: name + "结束了与你的同行。", reply: "那就先各忙各的吧。" };
      }
      return offerNpcAccompany(state, actor, requestId)
        ? { fact: name + "邀你一起走。", reply: "要一起走吗？", invitation: "accompany" } : null;
    },
  },
  COM368: jointAction(368, "陪同行动", "角色正在进行可供玩家加入的自由行动，明确邀请玩家参加。", "邀你加入她正在做的事。", "要一起来吗？"),
  COM411: jointAction(411, "战斗训练", "角色在可训练场所主动邀请主角现在一起练习，等待主角答复。", "邀请你一起进行战斗训练。", "要一起练一会儿吗？"),
  COM445: {
    label: "采集", criterion: "角色现在就要在附近搜寻素材或演示怎么找。",
    available: state => !!gatheringSpot(state.master.location),
    perform: ({ state, actor, name }) => {
      const slot = state.charas[actor]!;
      const found = gatherFirstFind(state, fieldRng(state, actor), slot);
      slot.state.EXP[EXP_ID.採集経験] = (slot.state.EXP[EXP_ID.採集経験] ?? 0) + (found.id ? 1 : 3);
      const kept = storeNpcItem(state, actor, found.id, found.qty);
      return found.id
        ? { fact: name + "俯身拨开草丛，找到了" + found.name + " ×" + found.qty
          + (kept ? "，收下了 " + kept + " 份。" : "，已经带不下了。"), reply: "看，就藏在这里。" }
        : { fact: name + "找了一圈，没有发现可采的素材。", reply: "看来得换个地方找了。" };
    },
  },
  COM449: {
    label: "捕虫", criterion: "角色本人现在要抓虫，包括看到玩家失手后打算当场示范。单纯谈论虫子或让玩家去抓不算。",
    available: state => isBugSeason(state.time.season ?? 1) && !!mushitoriSpot(state.master.location),
    perform: ({ state, actor, name }) => {
      const slot = state.charas[actor]!;
      const rng = fieldRng(state, actor);
      const { draw, power, luck, cast } = rollNpcCatch(state, slot, rng.next, "active");
      const netReplay: NpcNetReplay = { name, cast: cast! };
      const attempt = name + "朝" + NET_SPOTS[netReplay.cast.spot] + "挥网，";
      settleNpcCatchCost(slot);
      for (const id of [BASE_ID.体力, BASE_ID.気力]) slot.state.BASE[id] = Math.max(0, slot.state.BASE[id]!);
      if (!draw) return { netReplay, fact: attempt + (netWindow(netReplay.cast).hit ? "网住了虫影，却没能留住虫子。" : "抓了个空。"),
        reply: "咦？刚刚明明还在这儿的……" };
      const kept = storeNpcCaughtBug(state, actor, draw, power, luck, rng.next);
      netReplay.catch = { bugNum: draw.bug.num, kept: !!kept, rank: kept?.rank };
      return { netReplay, fact: attempt + "抓到了一只" + draw.bug.name
        + (kept ? "，自己收下了。" : "，但自己的虫笼已经满了，只好放生。"), reply: "看，抓到了！" };
    },
  },
  COM480: jointAction(480, "弹幕胜负", "角色现在要向主角发出弹幕挑战，等待主角接受。比较实力、谈及过去或未来的比赛不算。",
    "向你发起了弹幕胜负的挑战。", "来，跟我比一场怎么样？"),
  COM483: jointAction(483, "斗虫", "角色现在要向主角发出斗虫邀请，等待主角接受。",
    "向你发出了斗虫邀请。", "要来比一场斗虫吗？"),
  COM603: sceneAction("牵手", "角色明确要现在牵主角的手，且本轮体现双方都愿意。同行和移动另判。",
    "伸手牵住了你的手。", "这样就好。"),
  COM621: {
    label: "钓鱼", criterion: "角色要在此处马上开始钓鱼，可以招呼主角在旁边看。",
    available: canFish,
    perform: ({ state, actor, name }) => startNpcFishing(state, state.charas[actor]!, fieldRng(state, actor))
      ? { fact: name + "在这里拿出鱼竿，开始钓鱼。", reply: "我先看看这里有没有鱼上钩。" } : null,
  },
  COM992: {
    label: "邀请约会", criterion: "角色明确向主角提出约会，等待主角接受；时间与地点由系统确定。",
    available: canOfferNpcDate,
    perform: ({ state, actor, name }) => {
      const event = offerNpcDate(state, actor);
      return event ? { fact: name + "向你提出约会邀请（" + datePlanScheduleLabel(event) + "）。",
        reply: "到时候你愿意来吗？", invitation: "date" } : null;
    },
  },
} satisfies Record<string, Action>;

type PocketAction = `COM490:${"use" | "give"}:${number}`;
export type ContinuationId = keyof typeof actions | PocketAction;

export function continuationOptions(state: Readonly<GameState>, actor: number): Partial<Record<ContinuationId, string>> {
  if (!canJudgePersonalTurn(state, actor) || state.storyProgram?.status === "active") return {};
  const options: Partial<Record<ContinuationId, string>> = {};
  for (const id of Object.keys(actions) as (keyof typeof actions)[]) {
    const action: Action = actions[id];
    if (action.available && !action.available(state, actor)) continue;
    options[id] = action.label + "。" + (typeof action.criterion === "string" ? action.criterion : action.criterion(state, actor));
  }
  if (canHandleNpcItems(state, actor)) {
    for (const item of npcPossessions(state, actor)) {
      if (canUseNpcItemOnPlayer(state, actor, item.id))
        options[`COM490:use:${item.id}`] = `角色要现在给主角使用自己携带的一份${item.name}，主角在本轮明确同意使用。`;
      if ((state.items?.[item.id] ?? 0) < 999)
        options[`COM490:give:${item.id}`] = `角色明确要将自己的一份${item.name}交给主角。`;
    }
  }
  return options;
}

function performPocketAction(id: PocketAction, { state, actor, name }: Turn): Receipt | null {
  const itemId = Number(id.split(":").at(-1));
  const item = npcPossessions(state, actor).find(entry => entry.id === itemId);
  if (!item) return null;
  if (id.startsWith("COM490:use:")) {
    const text = useNpcItemOnPlayer(state, actor, itemId);
    return text ? { fact: name + "用自己带的" + item.name + "照料了你。" + text, reply: "现在感觉怎么样？" } : null;
  }
  return transferNpcItem(state, actor, itemId, false)
    ? { fact: name + "把" + item.name + " ×1 递给了你。", reply: "给，拿好啦。" } : null;
}

export function settleContinuation(state: GameState, actor: number, selected: unknown, requestId?: string) {
  if (typeof selected !== "string" || !Object.hasOwn(continuationOptions(state, actor), selected)) return null;
  const id = selected as ContinuationId;
  const next = cloneGameState(state);
  const turn = { state: next, actor, name: next.charas[actor]!.callName ?? "对方",
    requestId: requestId ?? "npc-command-" + next.time.tickValue + "-" + actor };
  const action: Action | undefined = Object.hasOwn(actions, id) ? actions[id as keyof typeof actions] : undefined;
  const result = action ? action.perform(turn) : performPocketAction(id as PocketAction, turn);
  if (!result) return null;
  if (next.agentRuntime?.settings.masterEnabled) {
    recordAgentDailyActivity(next, actor, { kind: "player-command-dialogue", label: result.fact,
      startTick: next.time.tickValue, endTick: next.time.tickValue, location: next.master.location, participants: [0] });
  }
  return { state: next, id, commandNo: Number(id.slice(3, 6)), label: action?.label ?? "给对方使用道具或交付物品", ...result };
}
