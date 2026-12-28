/** 一般依頼16_お悩みデータベース. These questions belong to the original
 * rules only. Preparing one never purchases a gift or writes character state. */
import type { Rng } from "../command/types.js";
import { relationOf } from "../world/relation.js";
import { charaDataOf } from "./chara-data.js";
import type { GameState } from "./game-state.js";
import { createGift, giftCatalogLoaded, reviewGift } from "./gifts.js";
import { ABL_ID, CFLAG_ID, TALENT_ID } from "./settlement.js";

export type AdviceTopic = { question: string; options: string[]; preferred: number; fixed: boolean; branch?: number };

// CSVABL checks the original value, even after combat training. IRAI16
// distinguishes only these three bands. Checked against CSV/Chara in tests.
export function adviceCombatBand(id: number): 0 | 1 | 5 {
  if (id < 1 || id > 166 || [70, 71, 80, 81, 82].includes(id)) return 0;
  return [1, 9, 10, 11, 16, 25, 26, 30, 32, 33, 37, 50, 64, 68, 98, 99, 112, 113, 124,
    133, 142, 143, 144, 147, 150, 157, 159, 165].includes(id) ? 5 : 1;
}

/** CASE 14 excludes shrine/temple residents and the listed lunar/aquatic characters. */
export function canAskAboutPrayer(id: number): boolean {
  return ![1, 2, 3, 4, 10, 57, 71, 120, 39, 40, 41, 55, 69, 85, 86, 87, 88, 125,
    31, 32, 33, 98, 99, 100, 110, 93].includes(id);
}

function ending(personality: number): string {
  return personality === 2 ? "啊？" : personality === 4 ? "呢？" : "呐？";
}

/** CASEELSE of RAND:26 has four tickets (0, 23, 24, 25). A uniform pick
 * among eligible friends is equivalent to taking the first in a shuffle.
 * Only try the bounded CREATE_GIFT_FROM_CHARA search on a winning ticket. */
export function drawGiftAdvice(
  state: Readonly<GameState>, client: number, rng: Rng, ordinaryCount: number, excluded: readonly number[],
): { friend: number; topic: AdviceTopic } | undefined {
  const tickets = [0, 23, 24, 25].filter(id => !excluded.includes(id)).length;
  if (!tickets || !giftCatalogLoaded()) return;
  const friends = Object.values(state.charas).filter(({ charaNum: id, callName }) =>
    id > 0 && id !== client && callName?.trim() && !/[%{}\r\n]/u.test(callName) && relationOf(client, id, state) > 100);
  if (!friends.length || rng.int(ordinaryCount + tickets) < ordinaryCount) return;
  const friend = rng.pick(friends);
  const preferred = 1 + rng.int(3);
  const options: string[] = [];
  // A partial or modded catalog can have no suitable gift. Do not loop
  // forever, show placeholder names, or leave the player without a choice.
  for (let attempt = 0; attempt < 512 && options.length < 3; attempt++) {
    const gift = createGift(rng.next, null);
    if (!gift) return;
    if (!gift.name.trim() || /[%{}\r\n]/u.test(gift.name) || options.includes(gift.name)) continue;
    const { score } = reviewGift(state, friend.charaNum, gift.adjectId, gift.mainId);
    if (options.length === 0 ? score >= 700 : score <= 699) options.push(gift.name);
  }
  if (options.length !== 3) return;
  options.splice(preferred - 1, 0, options.shift()!);
  const personality = state.charas[client]!.state.CFLAG[CFLAG_ID.性格傾向] ?? 0;
  const question = `送给${friend.callName}的礼物哪个更好${ending(personality)}`;
  return { friend: friend.charaNum, topic: { question, options, preferred, fixed: false } };
}

/** Apply the client's original taste, tribe and individual answer overrides
 * to one freshly built generic prompt. Keep the seeded answer when no
 * preference matches. The order of the overlapping tag checks matters. */
export function personalizeAdvice(
  state: Readonly<GameState>, id: number, topicNo: number, topic: AdviceTopic, rng: Rng,
): void {
  const client = state.charas[id]!;
  const { TALENT, ABL, CFLAG } = client.state;
  const trait = (key: number) => TALENT[key] ?? 0;
  const personality = CFLAG[CFLAG_ID.性格傾向] ?? 0;
  const word = (normal: string, strong: string, formal: string) =>
    personality === 2 ? strong : personality === 4 ? formal : normal;
  const data = charaDataOf(id);
  const likes = data?.senseLike ?? "";
  const choice = (...rules: [RegExp, number][]) => rules.find(([pattern]) => pattern.test(likes))?.[1] ?? topic.preferred;
  if ([1, 2, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 18].includes(topicNo)) {
    topic.question = topic.question.replace(/呢？$/u, ending(personality));
  }
  switch (topicNo) {
    case 3:
      topic.question = "今天的晚酌" + word("怎么办？", "该怎么做啊？", "做些什么？");
      break;
    case 4: {
      topic.question = "今天的晚酌喝什么好呢？你" + word("认为呢？", "觉得呢？", "怎么看？");
      const food = data?.foodLike ?? "";
      if (food.includes("和食")) topic.preferred = 3;
      else if (food.includes("洋食")) topic.preferred = 2;
      break;
    }
    case 5:
      topic.preferred = choice([/マニアック|知的|奇妙/, 3], [/威厳|懷舊|別緻/, 2], [/かわいい|ポップ|ロリータ/, 1]);
      break;
    case 6:
      topic.preferred = choice([/壮大|不思議|マニアック|未来/, 3], [/威厳|知的|繊細|奇妙|懷舊/, 2], [/かわいい|ポップ|ロリータ/, 1]);
      break;
    case 7: {
      const youkai = trait(TALENT_ID.妖怪);
      if (client.callName) topic.options[2] = `${client.callName}的气味就很好`;
      if (trait(TALENT_ID.汚臭耐性) < 0) topic.preferred = 1;
      else if ([2, 6, 7, 8].includes(youkai)) topic.preferred = 3;
      else if ([3, 9].includes(youkai) || [3, 4].includes(trait(TALENT_ID.人間)) || trait(TALENT_ID.魔界人)) topic.preferred = 2;
      break;
    }
    case 8:
      topic.preferred = choice([/妖術|不思議|威厳/, 2], [/芸術的|時尚|繊細/, 3], [/自然|シンプル/, 1]);
      break;
    case 9:
      if ([4, 47, 46, 44, 3, 45, 8, 9, 2, 114, 115, 116, 117, 48, 104, 105, 103, 102,
        80, 68, 81, 82, 99, 98, 100, 101, 70, 139].includes(id)) topic.preferred = 3;
      else if ([13, 59, 18, 19, 53, 77, 65, 83, 91].includes(id)) topic.preferred = 2;
      else if (adviceCombatBand(id) >= 5) topic.preferred = 1;
      else topic.preferred = rng.int(2) + 1;
      break;
    case 10:
      topic.preferred = choice([/かっこいい|ポップ|時尚|不思議/, 1], [/可怕的|時尚|パワフル|派手/, 2], [/美的|芸術的|知的|威厳|壮大/, 3]);
      break;
    case 11:
      topic.preferred = choice([/芸術的|ポップ|時尚|派手/, 1], [/シンプル|別緻|繊細|知的/, 2]);
      break;
    case 12:
      topic.preferred = choice([/かわいい/, 1], [/かっこいい/, 2]);
      break;
    case 13: {
      topic.options[1] = [76, 51, 5, 83, 42, 70, 8].includes(id) ? "单马尾" : "双马尾";
      topic.options[2] = [4, 46, 44, 45, 114, 115, 102, 58, 59, 54, 18, 19, 26, 10, 67, 52, 72, 62, 61, 31, 34,
        64, 37, 55, 92, 57, 63, 94, 111, 112, 126, 119, 120, 121, 124, 7, 99, 98].includes(id) ? "短发" : "长发";
      const interest = trait(TALENT_ID.性的兴趣);
      const shame = trait(TALENT_ID.羞恥心);
      const mood = trait(TALENT_ID["开朗／阴郁"]);
      if (interest < 0 || trait(TALENT_ID.胆量) < 0 || trait(TALENT_ID.自尊心) > 0 || shame > 0 || mood < 0) {
        topic.preferred = 1;
      } else if (interest > 0 || mood > 0 || shame < 0 || trait(TALENT_ID.応答) || trait(TALENT_ID.態度) < 0) {
        topic.preferred = 2;
      } else if (trait(TALENT_ID.自己愛) > 0) topic.preferred = 3;
      break;
    }
    case 14:
      if ([89, 90, 91, 92, 56, 36, 37, 60, 83, 84].includes(id) || trait(TALENT_ID.妖精)) topic.preferred = rng.int(2) + 1;
      break;
    case 15:
      if (trait(TALENT_ID.大胃王)) topic.preferred = 1;
      else if (!adviceCombatBand(id)) topic.preferred = 2;
      else if (trait(TALENT_ID.調合知識)) topic.preferred = 3;
      else if ((ABL[ABL_ID.料理技能] ?? 0) >= 3) topic.preferred = 1;
      else if ((ABL[ABL_ID.战斗能力] ?? 0) <= 3) topic.preferred = 2;
      else if (trait(TALENT_ID.調合Lv) >= 3) topic.preferred = 3;
      break;
    case 20:
      topic.question = "最近打不起精神" + word("了啊", "了哇", "了呢") + "……";
      break;
    case 21:
      topic.question = "最初的伙伴" + word("该选哪一个？", "究竟选哪一个啊？", "选哪一个？");
      topic.preferred = choice([/土|植物|緑|虫/, 1], [/火|日|赤|朱/, 2], [/水|氷|青|魚/, 3],
        [/自然/, 1], [/パワフル/, 2], [/知的/, 3]);
      break;
    case 22:
      topic.question = word("让它", "应该让它", "将它") + "进化成哪个属性呢？";
      topic.preferred = choice([/水|氷|青|魚/, 1], [/雷|星|黄/, 2], [/火|日|赤|朱/, 3],
        [/美的|知的/, 1], [/かっこいい|派手/, 2], [/かわいい|パワフル/, 3]);
      break;
  }
}
