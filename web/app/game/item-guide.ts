import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { catalogEntry, KAPPA_SHOP_ITEM_IDS, VILLAGE_SHOPS } from "../../../modernization/runtime/state/shop.js";
import { MASTER_CONSUMABLES } from "../../../modernization/runtime/command/handlers/item-use.js";
import { SPECIAL_ITEM_USES } from "../../../modernization/runtime/command/handlers/special-item-use.js";
import { WHITE_DAY_GIFTS, WHITE_DAY_RECIPES } from "../../../modernization/runtime/command/handlers/white-day.js";
import { SEEDLINGS } from "../../../modernization/runtime/state/farm.js";
import { gatheringSourcesForItem } from "../../../modernization/runtime/state/gathering.js";
import { LETTER_MATERIAL_POOL } from "../../../modernization/runtime/state/commission-materials.js";
import { allDishes } from "../../../modernization/runtime/state/dish-menu.js";
import { alcoholName, isAlcohol } from "../../../modernization/runtime/state/alcohol.js";
import { allBrewNames, brewAdditions, brewEntry, brewIngredientItemId, BREW_ITEM_ID } from "../../../modernization/runtime/state/brewing.js";
import { itemSellable } from "../../../modernization/runtime/state/stall.js";
import { BUG_BAIT_CATALOG } from "../../../modernization/runtime/state/bug-catching.js";
import { itemExplanation, type ItemExplanationTable } from "../../../modernization/runtime/state/item-explanation.js";
import { COMPOUNDING_RECIPES, isAnimalEarRecipe } from "../../../modernization/runtime/state/compounding.js";
import { materialSellersForItem } from "../../../modernization/runtime/command/handlers/material-purchase.js";
import { huntingCritter, huntingSourcesForItem } from "../../../modernization/runtime/state/hunting.js";
import { COOP_MANURE_ITEM, COOP_SPECIES, COOP_FEED_TYPES, coopFeed } from "../../../modernization/runtime/state/chicken-coop.js";
import { poolUpgradeOptions } from "../../../modernization/runtime/state/pool.js";
import { danmakuAssist } from "../../../modernization/runtime/state/danmaku-loadout.js";
import { TUTORIAL_REWARDS } from "../../../modernization/runtime/state/tutorial.js";
import itemsBundle from "./items.bundle.json";
import explanations from "./item-explanations.bundle.json";
import notes from "./item-notes.json";

export interface ItemGuide {
  id: number;
  name: string;
  category: string;
  price?: number;
  purposes: string[];
  sources: string[];
  explanation: string;
}

// Uses with a dedicated command or automatic runtime effect. These entries
// describe the current player-facing path; data-only original features are
// explicitly described as pending instead of promising an unavailable action.
const SPECIAL_PURPOSES: Readonly<Record<number, string>> = {
  19: "使用「女子力测定」选择同场人物，查看身体、能力和素质的综合评价，消耗 3 分钟，可重复使用。",
  25: "捕虫和设置昆虫诱捕装置所需的工具，可反复使用。",
  28: "在「弹幕胜负」开战前选择 Easy、Normal、Hard 负荷，装备后攻击受到限制，获胜时额外增加战斗经验，不消耗外骨骼。",
  29: "在自室使用「调合」制作药品、饮料或其他配方道具，可反复使用。",
  30: "使用「演奏」指令，可反复使用。",
  31: "使用「演奏」，需要具有钢琴演奏条件的地点。",
  32: "使用「演奏」指令，可反复使用。",
  33: "使用「演奏」指令，可反复使用。",
  34: "使用「演奏」，需满足小提琴的能力条件。",
  35: "持有时，制作出的料理鲜度时限增加 50%。",
  36: "下雨移动时自动防护，随恶劣天气损耗耐久。",
  37: "开启「钓鱼」玩法，可在钓具店购置升级配件。",
  38: "可邀请若鹭姬外出，在据点宽敞的室外夏季使用「在泳池放松」。找河童道具屋改造可增加功能，不消耗泳池。",
  39: "料理时自动辅助搅拌；制作煎蛋卷、茶碗蒸、煎饼、果冻、雪糕或杏仁豆腐时品质 +20，受料理品质上限约束，不消耗。",
  40: "供对应道具指令消耗。",
  45: "供对应保护指令消耗。",
  47: "原版 COM425 会检查其持有状态；目前尚未核实完整的获得与消耗路径。",
  49: "供口服药品指令消耗。",
  71: "原版特殊身体变更配方的即时使用产物，当前使用效果待接入。",
  72: "原版特殊身体变更配方的即时使用产物，当前使用效果待接入。",
  74: "原版特殊身体变更配方的即时使用产物，当前使用效果待接入。",
  77: "调合成功后立即使用，给原本没有动物耳的角色选择兽耳、兔耳、犬耳或猫耳。",
  78: "调合成功后立即使用，使拥有动物耳的角色恢复原本的耳朵。",
  94: "冬月 24 日的约会中满足条件时送出，消耗 1 个。",
  95: "对反感刻印为 1 的角色道歉，成功时消耗 1 个并解除刻印。",
  101: "战斗训练有一半概率追加 1 点战斗经验；特训委托成功时双方各追加 1 点。不消耗。",
  102: "料理时有机会增加 1 点料理经验，不消耗。",
  103: "学习、授课有一半概率追加 1 点学习经验；解答疑问委托成功时双方各追加 1 点。不消耗。",
  104: "持有时解锁「读故事」指令，不消耗。",
  105: "演奏时有一半概率额外增加 2 点演奏经验，不消耗。",
  106: "借阅后可通过「读故事」表演纸芝居，与故事书共用讲述结算；归还前可反复使用，不消耗。",
  107: "钓鱼时有机会多获得 1 点钓鱼经验，不消耗。",
  108: "采集力 +10；采集时有一半概率额外增加 1 点采集经验，不消耗。",
  109: "调合时提高成功率和经验，可提前解锁 Lv2、Lv3 配方，不消耗。",
  110: "原版伐木相关借阅书籍，当前木材玩法暂缓。",
  130: "守矢神签使用现金或筹码单抽时可选择消耗 1 个，最多跳过 5 张七等奖或更差的签。",
  131: "在守矢神签中支付 5 张进行单抽，或支付 50 张进行十连抽。",
  132: "设置狩猎陷阱时消耗 1 个；耐久 25。捕获小型至中型猎物，可在陷阱完好时回收。",
  133: "设置狩猎陷阱时消耗 1 个；耐久 40。可捕获基础收获 2～6 的猎物，陷阱完好时可回收。",
  134: "设置狩猎陷阱时消耗 1 个；耐久 55。可捕获基础收获 4 以上的猎物，陷阱完好时可回收。",
  140: "可找小伞修理或购买新折叠伞时清理。",
  141: "原版内部收藏记录，用于保存最喜欢的礼物编号。现代版通过礼物记录保存收藏信息，无需购买或消耗。",
  150: "开启家庭菜园，可在菜地播种、浇水和收获。",
  191: "菜园施肥，消耗 1 个。",
  214: "学习时额外增加 1 点学习经验，完成后消耗 1 份作业。",
  251: "战斗训练后自动消耗 1 瓶，减轻体力和气力消耗；特训委托中两人各消耗 1 瓶。",
  400: "收纳随身的胖次收藏。",
  401: "在自己的房间使用，消耗 1 个；当天主角在该房间时，阻止非住户从外面进入。日结解除。",
  399: "艾伦的专属周年纪念垂饰；随她学习或练习个人魔法成功时，有 1/3 概率额外增加对应进度，不消耗。",
  402: "持有时改善菜园的成长与浇水效果，提高采集能力并增强弹幕灵击（骰子模式 B 威力 +10%，实时模式无敌时间 +10%）。不消耗。",
  403: "在「弹幕胜负」开战前可选 Easy、Normal、Hard、Lunatic 或更高的手动负荷。限制攻击，获胜时额外增加最多 15 点基础战斗经验（强敌时进一步提高），不消耗外骨骼。",
  404: "持有时，正常就寝后根据单独指导累计研读获得额外恢复，不消耗。",
  405: "前往月之世界或从月之世界返回时，将跨区旅程时间缩短至最多 40 分钟，不消耗。",
  406: "持有时可进入雾之湖湖底，无需水栖体质，不消耗。",
  407: "持有一册时，已知怀孕的角色生育后，孩子初始爱心额外增加 150。不消耗。",
  516: "调合或取得后，可在铃仙、因幡帝的药品商店回收，每次交付 1 个获得 17,500 円。原版特殊使用效果当前未开放。",
  517: "调合或取得后，可在铃仙、因幡帝的药品商店回收，每次交付 1 个获得 20,000 円。原版特殊使用效果当前未开放。",
  518: "制作料理时选择添加物，可以消耗 1 个提高成品恢复率。",
  520: "主角有未遮盖的吻痕时，通过「使用道具」消耗 1 个，避免其他角色注意到痕迹；每天结束时消失。留下痕迹的角色可能取下绷带。没有痕迹时不消耗。",
  531: "行动结束时体力降至 500 或以下自动消耗 1 根，恢复最大体力的 30% 与最大气力的 20%，本次免于强制就寝。",
  642: "酒虫换水时可以用作饲料，消耗 1 个加速发酵。",
  648: "酒虫换水时可以用作饲料，消耗 1 个加速发酵。",
  651: "原版魔法 DLC 的 Lv6 晋升魔药配方素材。",
  800: "在自己的房间通过「更换服装」穿上日常女仆服，也可以随时换回之前的衣服；可重复穿着，不消耗。",
  801: "在自己的房间通过「更换服装」穿上白色护士服，也可以随时换回之前的衣服；可重复穿着，不消耗。",
  802: "在自己的房间通过「更换服装」穿上完整的圣诞服，也可以随时换回之前的衣服；可重复穿着，不消耗。",
  900: "开启自室的祈愿相关指令。",
  903: "改善睡眠恢复。关闭 AI 后，在自己房间午睡也会按床的等级提高恢复量。",
  904: "制作料理时提高道具力，不消耗。",
  905: "在自己房间调合时有加成。关闭 AI 后，在家可学习并减少消耗，学习时还可能多获得经验。",
  906: "关闭 AI 后，在自己房间休息时按沙发等级提高体力和气力恢复量。",
  907: "帮忙做清扫工作时提高效率。关闭 AI 后，日常打扫和清扫委托也生效。",
  924: "原版扩展的特殊药品，当前使用效果待接入。",
  989: "与已经建立恋人、爱恋关系的角色独处时，通过「使用道具」求婚；对方接受时消耗 1 枚并订婚，之后可以选择「确认成婚」。",
  990: "在食品商店灌装牛奶，每次交付一个空瓶；喝完瓶装牛奶后归还空瓶。",
  992: "持有时在自己房间正常就寝，隔音带来额外安眠补正（最多 +30），改善恢复；不消耗。",
  993: "持有时每次钓鱼的行动时间由 20 分钟缩短到 15 分钟，不消耗。",
  994: "持有时，跨区域约会及月球旅程因雨雪、强风额外增加的时间减半，不消耗。",
  996: "原版分身药水的预留条目；使用代码已被注释，当前没有启用的效果。",
  997: "原版三重祝福的预留条目；目前仅找到物品定义，尚无已启用的获取或使用规则。",
  998: "持有时每经过 10 分钟恢复最大 TSP 的 0.1%，不足 1 点的恢复量累计至下次，达到上限后停止恢复，不消耗。",
};

const SPECIAL_SOURCES: Readonly<Record<number, string>> = {
  47: "未找到原版常规发放路径，现代版尚未开放取得途径。",
  71: "原版调合 Lv4 即时使用配方，当前配方未开放。",
  72: "原版调合 Lv4 即时使用配方，当前配方未开放。",
  74: "原版调合 Lv5 即时使用配方，当前配方未开放。",
  130: "与因幡帝同处时使用她的固有命令「买药」，初次 1,000 円，后续按购买次数计价。",
  990: "通过永远亭铃仙或因幡帝的固有命令「买药」购入，价格随当前持有数增加；饮用瓶装牛奶后返还。",
  991: "食品商店或晨间隙间商店支付 2,500 円并交付一个空瓶，获得一瓶牛奶。",
  131: "守矢神签、钓鱼的特殊捕获。",
  140: "折叠伞耐久耗尽后产生。",
  141: "礼物收藏操作记录的内部编号，不作为普通背包物品发放。",
  214: "在寺子屋完成慧音的授课时，如果尚未持有作业，会领取一份。",
  251: "守矢神签奖品、外出事件。",
  400: "每天清晨由收藏系统补充。",
  399: "与艾伦建立恋人及恋慕关系后，在初次相遇一周年的相同季节、日期和地点与她对话取得。",
  403: "首次战胜犬走椛后再次挑战时，由椛赠送试作型特训装置。",
  407: "积石竞技双人主题全部 30 项奖杯达成的通关奖励。",
  402: "与诹访子交谈，满足其个人口上的亲密程度或恋人条件后赠送。",
  405: "与月兔玲仙（100号角色）交谈，关系达到恋慕并完成初次交谈后赠送。",
  406: "若鹭姬赠送。人鱼01口上在取得思慕的事件中发放，其他口上包取得条件可能不同。",
  515: "外出时遇到因幡行商购买。",
  516: "外出时遇到因幡行商购买。",
  517: "外出时遇到因幡行商购买。",
  521: "清晨随同收藏隙间补充，有持有上限。",
  530: "日常事件奖励、满足条件时的因幡行商。",
  606: "高等级钓鱼的稀有捕获。",
  609: "冬季高等级钓鱼的稀有捕获。",
  610: "钓鱼有机会捞到木材。",
  625: "外出事件「兽的报恩」。",
  630: "外出事件「兽的报恩」。",
  639: "外出事件「兽的报恩」。",
  640: "外出事件「兽的报恩」。",
  643: "高等级钓鱼、外出事件「兽的报恩」。",
  646: "外出事件「兽的报恩」。",
  705: "特定角色的工作奖励。",
  706: "钓鱼的特殊捕获。",
  707: "钓鱼成功后获得普通鱼。",
  708: "钓鱼捕获美味种类，另有角色换鱼服务。",
  709: "捕虫后，在虫笼菜单将一般昆虫转成素材。",
  710: "捕虫后，在虫笼菜单将稀有昆虫转成素材。",
  900: "收藏进度奖励。",
  907: "原版可在家具店订制，当前版本尚未开放订制。",
  924: "原版扩展将其归为消耗品，未找到常规销售或发放定义。",
  989: "隙间商店以 1,000,000 円限购；持有戒指或已有婚姻承诺时不可再购买。",
  996: "原版扩展没有启用购买或发放定义。",
  997: "原版扩展没有启用购买或发放定义。",
};

const BASE_ITEMS = itemsBundle.byId as Record<string, { id: number; name: string; price: number; comment: string } | undefined>;
const labels: Record<string, { name?: string; icon: string }> = notes;
const defaults = explanations as unknown as ItemExplanationTable;

export function itemDisplayName(id: number): string {
  return labels[id]?.name ?? catalogEntry(id)?.name ?? BASE_ITEMS[id]?.name ??
    (isAlcohol(id) ? alcoholName(id) : `未命名道具 #${id}`);
}

const categoryNames: Record<string, string> = {
  お肉: "肉类", 回復薬: "恢复药", 園芸用品: "园艺用品", 野菜: "蔬菜", 果物: "水果", 素質: "素质",
};
export function itemCategoryName(category: string): string {
  return categoryNames[category] ?? category;
}

export function itemGuide(state: Readonly<GameState>, id: number): ItemGuide {
  const base = BASE_ITEMS[id];
  const catalog = catalogEntry(id);
  const direct = MASTER_CONSUMABLES[id];
  const special = SPECIAL_ITEM_USES[id];
  const danmaku = danmakuAssist(id);
  const seed = SEEDLINGS.find((entry) => entry.seedlingId === id);
  const crop = SEEDLINGS.find((entry) => entry.cropId === id);
  const brewName = Object.keys(BREW_ITEM_ID).find((name) => BREW_ITEM_ID[name] === id);
  const recipes = allDishes().filter((dish) => !dish.uncookable && dish.ingredients.some((ingredient) => ingredient.id === id));
  const brewRecipes = allBrewNames().filter((name) => brewAdditions(name).some((addition) =>
    addition.ingredients.some((ingredient) => brewIngredientItemId(ingredient.item) === id)));
  const bait = BUG_BAIT_CATALOG.some((entry) => entry.itemId === id);
  const gatheringSources = gatheringSourcesForItem(id);
  const huntingSources = huntingSourcesForItem(id);
  const feed = coopFeed(id);
  const eggSources = COOP_SPECIES.filter(species => species.eggItemId === id);
  const coopMeatSources = COOP_SPECIES.filter(species => huntingCritter(species.critterId)?.meat === id);
  const letter = LETTER_MATERIAL_POOL.some((entry) => entry.id === id);
  const compoundingUses = [...new Set(COMPOUNDING_RECIPES.filter(recipe => (!recipe.volatile || isAnimalEarRecipe(recipe.outputId)) && recipe.ingredients.some(ingredient => ingredient.id === id)).map(recipe => recipe.outputName))];
  const compoundingRecipes = COMPOUNDING_RECIPES.filter(recipe => recipe.outputId === id && (!recipe.volatile || isAnimalEarRecipe(id)));
  const whiteDayGift = WHITE_DAY_GIFTS.find(gift => gift.item === id);
  const whiteDayRecipe = WHITE_DAY_RECIPES.find(recipe => recipe.output === id);
  const whiteDayIngredient = WHITE_DAY_RECIPES.filter(recipe => recipe.ingredients.some(([item]) => item === id));

  const purposes: string[] = [];
  const sources: string[] = [];
  if (id >= 101 && id <= 110) sources.push("人间之里 / 铃奈庵借阅，费用 3,000 円；一次仅借一本，七天后归还，可续借。");
  if (direct) purposes.push(`直接使用，消耗 1 个。${direct.detail}`);
  if (special) purposes.push(`通过行动栏「使用道具」选择具体操作，成功时消耗 1 个。${special.detail}`);
  if (danmaku) purposes.push(`「弹幕胜负」开战前选择携带，消耗 1 个。${danmaku.detail}`);
  if (SPECIAL_PURPOSES[id]) purposes.push(SPECIAL_PURPOSES[id]);
  if (whiteDayGift) purposes.push(`春月 14 日通过「白色情人节」向曾赠送巧克力的角色回礼，消耗 1 个${id === 128 ? "（仅限收到本命巧克力的角色）" : ""}。`);
  if (whiteDayIngredient.length) {
    purposes.push(`白色情人节制作回礼时按配方消耗（${whiteDayIngredient.map(recipe => BASE_ITEMS[recipe.output]?.name ?? recipe.label).join("、")}）。`);
  }
  if (id === 38) {
    const upgrades = poolUpgradeOptions(state);
    for (const mod of upgrades.filter(option => option.id !== "all")) {
      purposes.push(`${mod.name}（${mod.installed ? "已安装" : "5000 円"}）：${mod.detail}`);
    }
    if (!upgrades.some(mod => mod.id === "bubble")) purposes.push("三个基础改造完成后可购买不可思议的泡，使若鹭姬能够自主来访。");
  }
  if (seed) purposes.push(`在家庭菜园播种，消耗 1 个，成熟后收获${seed.cropName}。`);
  if (recipes.length) {
    const examples = recipes.slice(0, 3).map((dish) => dish.name).join("、");
    purposes.push(`制作料理的食材，选用时消耗 1 个（${examples}${recipes.length > 3 ? `等 ${recipes.length} 道` : ""}）。`);
  }
  if (isAlcohol(id)) purposes.push("饮酒、招待角色或在酒屋出售，按实际数量消耗。");
  if (brewRecipes.length) purposes.push(`用于酒虫投料，按配方消耗。适用阶段包括${brewRecipes.slice(0, 3).join("、")}。`);
  if (brewName && brewRecipes.length && brewEntry(brewName)?.changesTo) {
    const brew = brewEntry(brewName)!;
    purposes.push(`作为酒虫发酵原料时，${brew.fermentDays ?? 0} 天后会变为${brew.changesTo}。`);
  }
  if (compoundingUses.length) purposes.push(`可在「调合」中作为素材，按配方消耗（${compoundingUses.slice(0, 5).join("、")}${compoundingUses.length > 5 ? `等 ${compoundingUses.length} 种成品` : ""}）。`);
  if (bait) purposes.push("设置昆虫诱捕装置时作为诱饵，消耗 1 个。");
  if (feed) purposes.push(`在「鸡小屋」中作为${COOP_FEED_TYPES[feed.type]}饲料，消耗 1 个供所有动物当日进食，促进产蛋与亲密度。`);
  if (itemSellable(id)) purposes.push("可在允许摆摊的地点出售。");
  if (catalog?.sales === "service") purposes.push("购买时直接改变能力或素质，无需再次使用。");
  if (catalog?.category === "调教道具" && purposes.length === 0) purposes.push("供对应装备指令使用，持有时可反复使用。");
  if (catalog?.category === "调教消耗" && purposes.length === 0) purposes.push("供对应道具指令消耗。");
  if (purposes.length === 0) purposes.push("当前尚未核实对应的使用或消耗指令。");

  if (catalog) sources.push(`晨间隙间商店（原价 ${catalog.price.toLocaleString()} 円${id === 124 || id === 125 ? "，仅春月 1～14 日出售" : ""}）。`);
  if (whiteDayRecipe) {
    const ingredients = whiteDayRecipe.ingredients.map(([item, count]) => `${BASE_ITEMS[item]?.name ?? `道具 #${item}`}×${count}`).join("、");
    sources.push(`春月 1～14 日，在厨房制作白色情人节回礼：${ingredients}${whiteDayRecipe.minSkill ? `，需料理技能 ${whiteDayRecipe.minSkill}` : ""}。`);
  }
  for (const reward of TUTORIAL_REWARDS.filter(entry => entry.itemId === id)) {
    sources.push(`晨间「单独指导」累计研读达到 ${reward.threshold} 时的奖励（${reward.quantity} 个）。`);
  }
  for (const shop of VILLAGE_SHOPS) {
    if (shop.itemIds.includes(id)) sources.push(`${shop.location.replace(":", " / ")}购买。`);
  }
  if (KAPPA_SHOP_ITEM_IDS.some((itemId) => itemId === id)) sources.push("河童道具屋购买。");
  if (crop) sources.push(`家庭菜园种植${crop.seedlingName}后收获。`);
  if (gatheringSources.length) sources.push(`野外采集（${gatheringSources.slice(0, 5).join("、")}${gatheringSources.length > 5 ? `等 ${gatheringSources.length} 处，完整地点见采集列表` : ""}），受季节与采集力影响。`);
  if (huntingSources.length) sources.push(`设置狩猎陷阱并收取猎物（${huntingSources.join("、")}），与猎种、季节和陷阱大小有关。`);
  if (eggSources.length) sources.push(`在鸡小屋饲养${eggSources.map(species => species.name).join("、")}，日结时产蛋，使用「收集鸡蛋」获得。`);
  if (coopMeatSources.length) sources.push(`在鸡小屋收取已饲养的${coopMeatSources.map(species => species.name).join("、")}。`);
  if (id === COOP_MANURE_ITEM) sources.push("在鸡小屋清理饲育动物积累的粪便，按清洁度获得 1～5 个。");
  const sellers = materialSellersForItem(state, id);
  if (sellers.length) sources.push(`向${sellers.join("、")}使用「素材购入」，每位角色每天可购买一次，随机获得素材。`);
  if (letter) sources.push("完成送信委托时可能作为素材报酬获得。");
  if (compoundingRecipes.length) {
    const example = compoundingRecipes[0]!;
    const ingredients = example.ingredients.map(ingredient => `${ingredient.name}×${ingredient.count}`).join("、");
    sources.push(`调合 Lv${example.rank} 配方：${ingredients}${example.water ? "、水" : ""} → ${example.volatile ? "制成后立即使用" : `${example.outputCount} 个`}${compoundingRecipes.length > 1 ? `，另有 ${compoundingRecipes.length - 1} 种配方` : ""}。`);
  }
  if (brewName && brewEntry(brewName)?.brewYield && id !== 560 && id !== 591) sources.push(`酒虫酿造${brewName}后取酒。`);
  if (allBrewNames().some((name) => brewAdditions(name).some((addition) =>
    addition.extra && brewIngredientItemId(addition.extra.item) === id))) sources.push("酒虫投料产生的副产物。");
  if (SPECIAL_SOURCES[id]) sources.push(SPECIAL_SOURCES[id]);
  if (sources.length === 0) sources.push("当前尚未核实常规获取途径，可能需要特殊事件或后续移植。");

  return {
    id,
    name: itemDisplayName(id),
    category: catalog ? itemCategoryName(catalog.category) : (id >= 101 && id <= 110 ? "借阅书籍" : isAlcohol(id) ? "酒" : seed ? "园艺用品" : crop ? "农产" : gatheringSources.length || letter ? "素材" : direct ? "消耗品" : "其他"),
    price: catalog?.price ?? base?.price,
    purposes,
    sources,
    explanation: itemExplanation(state, id, defaults) ?? notes.unknown.text,
  };
}
