/** Bounded K17 personal helpers. Random draws come only from the current
 * dialogue walk. No write access to actor stats or the world scheduler. */
import type { Rng } from "../command/rng.js";
import type { CharaSlot, GameState } from "../state/game-state.js";
import { ITEM_ID, itemCount } from "../state/items.js";
import { ABL_ID, BASE_ID, CFLAG_ID, FLAG_ID, MARK_ID, TCVAR_ID } from "../state/settlement.js";
import { getTflag, TFLAG_ID } from "../state/tflag.js";
import { locationToRoomId } from "../world/room-id-location.js";
import { transitCount } from "./authored-conditions.js";

// M_KOJO_K17 header:35–41. Match the author's order, not numeric roster order.
const FRIENDS: readonly number[] = [102, 11, 103, 1, 4, 15, 48, 54, 68, 75];

export function aliceCondition(
  name: string, values: readonly number[], state: Readonly<GameState>, rng: Rng,
  rank: (subject: number) => number | null,
): number | null {
  if (values.some(v => !Number.isSafeInteger(v))) return null;
  const slot = (id = 0) => id === 0 ? state.master : state.charas[id];
  const occupants = (who: CharaSlot) => Object.values(state.charas).filter(s => s.location === who.location);
  const [first = 0, second = 0, third = 1] = values;
  const chance = (percent: number) => Number(percent > rng.int(100));
  const range = (min: number, max: number) => {
    const n = max - min + 1;
    return Number.isSafeInteger(n) && n > 0 && n <= 0x7fffffff ? min + rng.int(n) : null;
  };
  // 追加ライブラリ:570–631. The upper bounds in these three helpers
  // deliberately differ, including the overshoot on MAX_LIMIT_RAND.
  switch (name) {
    case "k17_percent": return chance(first);
    case "k17_range_rand": return range(first - Math.max(0, values[1] ?? 1), first + Math.max(0, third));
    case "k17_lower_rand": case "k17_max_rand": {
      if (first <= second) return first;
      if (third < second) return null;
      if (name === "k17_lower_rand") return range(second, Math.min(first, 2 * third - second));
      if (first >= third) return range(first - (third - second), first + (first - second));
      return range(second, first);
    }
    case "k17_friend": {
      if (first !== -1) return FRIENDS.includes(first) ? first : 0;
      const choices = FRIENDS.filter(id => id !== state.flagStore[FLAG_ID.扮演]);
      return choices[rng.int(choices.length)]!;
    }
    case "k17_posnum": {
      const subject = slot(first);
      return subject ? occupants(subject).length : null;
    }
    case "k17_friend_here": case "k17_friend_room": case "k17_targets_id": {
      const target = slot(first);
      if (!target) return null;
      const room = locationToRoomId(target.location);
      if (!room && name === "k17_friend_room") return null;
      const friend = FRIENDS.find(id => {
        const actor = slot(id);
        if (!actor) return false;
        if (name !== "k17_friend_room") return actor.location === target.location;
        return (actor.state.CFLAG[CFLAG_ID.初期位置] ?? locationToRoomId(actor.homeLocation ?? "")) === room;
      });
      if (friend) return friend;
      return name === "k17_targets_id" ? occupants(target).find(s => s.charaNum !== 17)?.charaNum ?? 0 : 0;
    }
    case "k17_abl_rank": {
      const who = slot(values[2] ?? 17);
      if (!who) return null;
      const { ABL, MARK } = who.state;
      const ability = ABL[second > 0 ? second : ABL_ID.欲望] ?? 0;
      const roll = range(ability - (MARK[MARK_ID.反発刻印] ?? 0) - (MARK[MARK_ID.苦痛刻印] ?? 0),
        ability + (MARK[MARK_ID.不埒刻印] ?? 0) + (MARK[MARK_ID.快楽刻印] ?? 0));
      if (roll === null) return null;
      const n = roll + (first >= 6 ? rng.int(2) : 0);
      return first >= 2 ? (n < 1 ? -1 : n) : Math.min(4, Math.max(0, n));
    }
    case "k17_check_stop": {
      if ((values[0] ?? 17) !== 17) return 0;
      const alice = slot(17);
      if (!alice) return null;
      const flags = alice.state.CFLAG;
      if (flags[CFLAG_ID.時間停止バレ] === 1) return 0;
      if (state.flagStore[FLAG_ID.扮演] === 15) return 1;
      const doubt = flags[CFLAG_ID.K17_怀疑] ?? 0;
      if (flags[CFLAG_ID.没穿内裤] === 2 || doubt < (values[2] ?? 0) || !transitCount(state, 17)) return 0;
      return chance((values[1] ?? 20) + doubt);
    }
    case "k17_random_event": case "k17_lucky": {
      const lucky = name === "k17_lucky";
      const actor = slot((lucky ? values[2] : values[0]) ?? 17);
      if (!actor) return null;
      const { CFLAG, TCVAR, BASE } = actor.state;
      const master = state.master.state.CFLAG;
      if (master[CFLAG_ID.隠密中] && master[CFLAG_ID.恶作剧] && state.flagStore[FLAG_ID.時間停止] && CFLAG[CFLAG_ID.勃然大怒]) return 0;
      if (!lucky && (values[1] ?? -1) !== -1 && second !== locationToRoomId(actor.location)) return 0;
      if ((lucky ? (values[1] ?? 1) !== 0 : third === 1) && occupants(actor).length > 1) return 0;
      if ((BASE[BASE_ID.体力] ?? 0) < 1000 || CFLAG[CFLAG_ID.睡眠] || TCVAR[TCVAR_ID.休憩中] || CFLAG[CFLAG_ID.衰弱]) return 0;
      const luck = getTflag(state, TFLAG_ID.幸運補正) * 10;
      if (lucky) {
        const mood = rank(actor.charaNum);
        return mood === null ? null : chance((values[0] ?? 50) + luck + mood * 3);
      }
      const level = CFLAG[CFLAG_ID.溜まってる度] ?? 0;
      if (level <= 300) return 0;
      if (level + luck <= 0) return null;
      if (rng.int(level + luck) >= rng.int(500)) return 1;
      return values[3] === 1 && itemCount(state, ITEM_ID.開運大紋) ? 2 : 0;
    }
    default: return null;
  }
}
