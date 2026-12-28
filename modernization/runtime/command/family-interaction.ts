import type { GameState } from "../state/game-state.js";
import { usableInstruments } from "../state/music-ability.js";
import { CHILD_AGE, type FamilyVisit } from "../world/child-activity.js";

/** COMF337 @兒童ふれあい名称, shared by the palette and sibling picker. */
export function familyVisitLabel(state: Readonly<GameState>, visit: FamilyVisit): string {
  const name = visit.child.name;
  const talk = "和" + name + "聊天";
  const play = "和" + name + "玩游戏";
  const keepCompany = "陪陪" + name;
  switch (visit.activity.action) {
    case "睡眠": return "照看熟睡的" + name;
    case "起床": return visit.age < CHILD_AGE.words ? "哄哄" + name : talk;
    case "入浴": return "帮" + name + "准备换洗衣物";
    case "吃飯": return visit.age < CHILD_AGE.weaning ? keepCompany : "和" + name + "一起吃饭";
    case "玩具": return visit.age < CHILD_AGE.older ? play : talk;
    case "お絵かき": case "玩耍": return play;
    case "勉強": return "辅导" + name + "做功课";
    case "料理": return "陪" + name + "做饭";
    case "掃除": return "和" + name + "一起打扫";
    case "歌唱": return usableInstruments(state).length ? "为" + name + "伴奏" : play;
    case "授業": return "旁听" + name + "的课";
    default: return talk;
  }
}
