import type { GameState } from "./game-state.js";
import { FLAG_ID } from "./settlement.js";
import { addItem, itemCount } from "./items.js";

/** The original TUTORIAL_MAIN topic ids and credited line counts. The advice
 * describes the current player interface and implemented runtime. */
export const TUTORIAL_TOPICS = [
  { id: 100, title: "可以做些什么", credit: 9, text: "没有必须完成的主线任务。可以选择经营生活、探索地图、练习技能、完成委托，或与喜欢的人物逐步建立友情。先熟悉住所附近的几个地点。" },
  { id: 101, title: "时间停止", credit: 12, text: "时间停止消耗 TSP，部分指令会改用 TSP 结算。注意资源余量和仍然可用的行动，解除后才会正常推进世界时间。" },
  { id: 102, title: "赚钱的方法", credit: 13, text: "采集、钓鱼、家庭菜园和狩猎能够提供出售的材料；可以接取委托获得报酬。查看持有道具的获取途径和出售说明，并在允许的地点摆摊。" },
  { id: 103, title: "一天的基本流程", credit: 15, text: "晨间先检查天气、库存和当天安排。睁开眼睛后行动会推进游戏时间，也会推进 NPC 的工作、移动和休息。夜晚可以回住所就寝并进入次日。" },
  { id: 104, title: "起床与就寝", credit: 11, text: "自室的就寝指令需要达到清醒时间条件；体力和气力不足时可以先休息。晨间的居住环境设定可调整起床时间，睡眠恢复随睡眠情况和持有的道具变化。" },
  { id: 105, title: "关于许愿", credit: 11, text: "持有祭坛后可以在自室使用祈愿相关指令。注意每种愿望的实际消耗和是否满足前置条件。" },
  { id: 106, title: "特殊许愿", credit: 14, text: "不同祈愿可能有不同的条件；在指令选项内查看要求。特殊选项会随着游戏状态开放，已经领取的奖励可在收集页面查看。" },
  { id: 107, title: "实绩与收藏", credit: 6, text: "晨间情报可以检查已有的收藏、捕虫、采集、钓鱼等记录。符合收藏里程碑时可以领取奖励。" },
  { id: 108, title: "角色关系", credit: 9, text: "熟悉程度、好感、信赖与态度会影响对方是否愿意交流。每天观察人物的当前活动，交流能帮助建立关系，但并非每次都会获得同样结果。" },
  { id: 109, title: "怎么处好关系", credit: 12, text: "首先认识对方，选择合适的地点与空闲时间聊天，也可以共同进行料理、演奏、钓鱼、委托等活动。尊重对方的拒绝和工作安排。" },
  { id: 110, title: "相处的时机", credit: 11, text: "观察目标的状态、当前关系和行动列表。不同活动要求不同的关系与资源条件，先通过日常相处建立信任。" },
  { id: 111, title: "情绪与需求", credit: 8, text: "角色有体力、气力、情绪等状态。疲惫或正在忙碌时，部分活动可能不适合。根据当前信息调整自己的行动。" },
  { id: 112, title: "角色主动行动", credit: 12, text: "角色会工作、休息、移动和发起交流。留意场景中的主动口上和行动反馈，按自己的意愿回应。" },
  { id: 113, title: "被拒绝怎么办", credit: 13, text: "请先暂停重复请求，给对方一些空间。道歉、普通聊天和合适的共同活动有助于逐步改善关系；一些负面标记需要满足专门条件才能解除。" },
  { id: 114, title: "关于路人角色", credit: 14, text: "在据点和野外会遇到不同人物。移动后可以查看同场角色，选择当前目标，再检查可以执行的普通行动。" },
  { id: 115, title: "外出中的遭遇", credit: 12, text: "跨区外出可能发生路上事件。根据事件给出的真实选项选择应对，不需要在等待页面重复点击移动。" },
  { id: 116, title: "关于筹码", credit: 10, text: "赌场筹码和普通金钱分别结算。部分角色服务及奖励会使用筹码，购买或交换前检查价格，避免把两种资源混淆。" },
  { id: 117, title: "想见到某个人", credit: 9, text: "地图和角色查询可以帮助找到目标。人物会随时间改变地点，工作或睡眠时不一定可以打扰；如果找不到，可以过一段时间再次查看。" },
  { id: 118, title: "关于运势", credit: 7, text: "神签和易书可以影响当天运势。易书还可寻找委托线索，部分占卜每天只能进行一次。" },
  { id: 119, title: "关于乐谱", credit: 10, text: "乐谱通过演奏、弹幕胜负、关系进展和委托获得。首次取得一个系列的乐谱、集齐系列随机乐谱、集齐系列其余乐谱时可获得纪念乐谱。在晨间菜单 [106] 入手的乐谱中查看各系列进度及取得条件。" },
  { id: 200, title: "关于清扫", credit: 9, text: "在需要清洁的地点使用打扫指令。房间会随着日常生活积累污秽，特制竹箒能提高打扫效果。" },
  { id: 201, title: "关于话术", credit: 7, text: "多进行合适的日常交流。话术能力和角色性格共同影响交谈成败，注意当前反馈而非连续消耗时间。" },
  { id: 202, title: "关于战斗技能", credit: 8, text: "战斗训练与弹幕胜负可以积累战斗经验。注意双方体力和气力，适当选择对手与训练难度。" },
  { id: 203, title: "关于教养", credit: 9, text: "读书是提升教养及相关知识的途径。需要时可以购买入门书籍，并在满足阅读条件的地点阅读。" },
  { id: 204, title: "关于料理", credit: 10, text: "在厨房选菜谱、材料和帮厨。制作时会消耗食材，料理可以自用、招待或完成相关委托。" },
  { id: 205, title: "更多料理技巧", credit: 22, text: "菜谱、料理技能、器具、食材及助手都会影响结果。查看预计效果后选择制作方式；保温壶可延长料理鲜度。新材料能够解锁不同菜谱。" },
  { id: 206, title: "音乐技能与演奏", credit: 12, text: "购入乐器可以使用演奏指令。钢琴需要对应地点，小提琴需要一定音乐技能，同场角色可能伴奏或欣赏。" },
  { id: 207, title: "关于钓鱼", credit: 10, text: "购入钓竿，在水边选择钓鱼。选择钓具与鱼线，注意拉力、耐久和收竿时机；捕获鱼类可做料理、调合或出售。" },
  { id: 208, title: "关于采集", credit: 12, text: "野外采集地点、时间、季节和技能会影响材料来源。晨间采集列表和道具详情可以查询材料出现地点。" },
  { id: 209, title: "关于调合", credit: 11, text: "持有调合用品一式，在自室或合适工坊选择配方。调合会消耗材料与时间，部分配方需要水和更高技能。" },
  { id: 210, title: "关于酿酒", credit: 15, text: "通过酒虫进行酿造，按阶段投放适合的食材。发酵需要游戏时间，成品可饮用、招待或交易。" },
  { id: 211, title: "更多酿酒技巧", credit: 18, text: "不同投料、发酵阶段和管理方式会影响酒的品种。留意酒虫目前状态，换水时可以使用适合的饲料，避免错过收获。" },
  { id: 212, title: "家庭菜园", credit: 13, text: "购入园艺用品，在菜地种苗、补水和施肥。季节、天气和成长状况影响收获。改装简易泳池的喷淋装置可以一次浇灌多块菜地。" },
  { id: 213, title: "关于委托", credit: 11, text: "与有需求的角色交流并查看委托内容。接取后在期限内准备物品或完成目标，再返回报告领取酬劳。" },
  { id: 214, title: "弹幕胜负", credit: 11, text: "在允许对战的地点邀请有战斗能力的角色。普通与实时弹幕共用结果结算；战前可选择持有的训练外骨骼和一件辅助道具。" },
  { id: 215, title: "怎样提升弹幕实力", credit: 6, text: "通过战斗训练积累经验，先熟悉对手的弹幕。辅助道具可以增加攻击、初始残机或减轻伤害；特训外骨骼会提高难度，胜利后可获额外经验。" },
  { id: 216, title: "特殊区域移动", credit: 15, text: "地图中的跨区外出有可达条件，有些地点还要求特定道具或关系。获得简易泳池及其改造后可以改善与若鹭姬同行的出行条件。" },
  { id: 217, title: "关于采伐", credit: 12, text: "原版木材用于部分设施和制作。当前采伐相关系统仍待完善，可以优先使用已经开放的采集和其他经营玩法。" },
  { id: 218, title: "关于狩猎", credit: 14, text: "购买陷阱后到可布置地点设置。不同陷阱对应不同猎物大小；隔天查看捕获情况，完好的陷阱可以回收。部分捕获动物还能饲育。" },
  { id: 219, title: "关于礼物", credit: 10, text: "部分礼物有特定送出场合。赠送前查看道具用途和对方条件；成功送出会消耗对应物品。" },
  { id: 220, title: "关于捕虫", credit: 13, text: "持有昆虫采集套装才能捕虫。选择地点与捕捉方式，昆虫可以留养、用于斗虫，也可在虫笼列表转成材料。" },
  { id: 221, title: "关于斗虫", credit: 9, text: "在满足条件的地点挑战对手，选择先发昆虫。虫的属性、体力、攻击与速度影响结果；对局结束后可查看战报。" },
  { id: 222, title: "更多斗虫技巧", credit: 33, text: "不同虫种、等级、变异和技能组合各有特点。选择合适的先发，观察对手的属性与技能，利用防御和出招的时机。稀有昆虫不一定在每一场对局都占优势。" },
] as const;

/** TB_TOTALLINES / TB_ITEM / TUTORIAL_BONUS. */
export const TUTORIAL_REWARDS = [
  { threshold: 150, itemId: 252, name: "睡眠药", quantity: 3 },
  { threshold: 200, itemId: 59, name: "药酒", quantity: 3 },
  { threshold: 250, itemId: 639, name: "暗黑物质", quantity: 3 },
  { threshold: 300, itemId: 404, name: "甜蜜安眠枕", quantity: 1 },
  { threshold: 600, itemId: 54, name: "红酒", quantity: 3 },
  { threshold: 1200, itemId: 639, name: "暗黑物质", quantity: 5 },
  { threshold: 2400, itemId: 569, name: "陈酿红酒", quantity: 5 },
  { threshold: 4800, itemId: 570, name: "优质陈酿红酒", quantity: 5 },
  { threshold: 9600, itemId: 639, name: "暗黑物质", quantity: 8 },
] as const;

export function tutorialProgress(state: Readonly<GameState>) {
  const count = Math.max(0, Math.trunc(state.flagStore[FLAG_ID.チュート文累計] ?? 0));
  const tier = Math.min(TUTORIAL_REWARDS.length, Math.max(0, Math.trunc(state.flagStore[FLAG_ID.チュートBONUS進行] ?? 0)));
  return { count, tier, next: TUTORIAL_REWARDS[tier] };
}

export interface TutorialReadResult {
  count: number;
  reward?: { name: string; itemId: number; quantity: number };
}

/** Complete one reading, repeating a topic is permitted by the original. */
export function readTutorialTopic(state: GameState, topicId: number): TutorialReadResult | null {
  const topic = TUTORIAL_TOPICS.find(entry => entry.id === topicId);
  if (!topic) return null;
  const progress = tutorialProgress(state);
  const count = progress.count + topic.credit;
  state.flagStore[FLAG_ID.チュート文累計] = count;
  const next = progress.next;
  if (!next || count < next.threshold) return { count };
  state.flagStore[FLAG_ID.チュートBONUS進行] = progress.tier + 1;
  const quantity = Math.min(next.quantity, Math.max(0, 99 - itemCount(state, next.itemId)));
  addItem(state, next.itemId, quantity, 99);
  return { count, reward: { name: next.name, itemId: next.itemId, quantity } };
}
