/** The two numeric SUCCESS helpers shared by several 4.980 COMFs.
 * Emit ordinary staged effects, so unsupported paths discard the entire
 * result and the same AI commit filter also applies to these calls. */
import type { GameState } from "../state/game-state.js";
import { CFLAG_ID as C, TALENT_ID, TCVAR_ID, TEQUIP_ID } from "../state/settlement.js";
import { TFLAG_ID as T } from "../state/tflag.js";
import { currentRegionWeather } from "../weather/region-override.js";
import { outRoof } from "../world/location-predicates.js";
import { locationToRoomId } from "../world/room-id-location.js";
import { timeZoneOf } from "../world/time-of-day.js";
import type { Rng } from "../command/types.js";
import type { KojoEffect, KojoStagedEffect } from "./types.js";

type SuccessCall = Extract<KojoEffect, { kind: "personal-success" }>;

// @M_KOJO_K38_SUCCESS, columns COM300 / COM301 / COM363.
const RANGES = [
  [60,120,100], [80,160,140], [180,200,180], [60,160,210], [120,200,150],
  [300,300,150], [500,500,300], [1000,1000,500], [60,40,80], [20,10,40],
] as const;
const MILESTONES = [C.K38_第一阶段事件, C.K38_第二阶段事件, C.K38_第三阶段事件] as const;

function grades(roll: number, limit: number): [number, number] {
  if (roll === 99) return [5, 0];
  if (roll > 95) return [4, 0];
  if (Math.trunc(roll / 5) > limit) return [3, 0];
  if (Math.trunc(roll / 2) > limit) return [2, 0];
  if (roll > limit) return [1, 0];
  if (roll === 1) return [0, 5];
  if (roll < 5) return [0, 4];
  if (roll < Math.trunc(limit / 5)) return [0, 3];
  if (roll < Math.trunc(limit / 2)) return [0, 2];
  return [0, 1];
}

/** @M_KOJO_K38_STAGING_AREA_BEAT_IN_B encodes scene digits, not flags.
 * The source deliberately has holes and maps 960 to the same cue as 950. */
function sceneCode(state: GameState, phase: number, rng: Rng, write: (id: number, value: number) => void): number {
  const slot = state.charas[38]!;
  const room = locationToRoomId(slot.location) ?? slot.state.CFLAG[C.現在位置] ?? 0;
  const group = (phase < 4 && phase !== 1) || phase === 5 ? 1
    : phase === 4 || phase === 6 ? 2 : phase === 7 || phase === 8 ? 3 : 0;
  const { season = 1, date = 1 } = state.time;
  const special = season === 1 && date === 1 ? 3 : season === 3 && date === 30 ? 1 : season === 4 && date === 31 ? 2 : 0;
  const { weatherIndex: weather, rainbowIndex: rainbow } = currentRegionWeather(state);
  const sky = rainbow >= 1 && rainbow <= 4 ? 50 + rainbow : weather >= 0 && weather <= 13 ? Math.max(1, weather) : 0;
  const rainy = weather === 4 || weather === 5;
  const shelter = outRoof(state, slot.location) === 0 ? 3
    : rainy && slot.state.TEQUIP[TEQUIP_ID.相合伞] === 1 ? 2 : 1;
  const time = timeZoneOf(state.time.tickValue);
  const rooms = [6, 6, 7, 8, 8, 7, 3, 6, 5, 7, 1];
  const digit = (room % 100) / 10;
  const known = Number.isInteger(digit) && digit >= 1 && (digit <= (rooms[Math.trunc(room / 100)] ?? 0)
    || [670,680,690,890,1050,1060,1070,1080,1090].includes(room));
  let code = group * 1e14 + season * 1e13 + sky * 1e11 + shelter * 1e10 + special * 1e8
    + time * 1e7 + (known ? (room === 960 ? 950 : room) * 1000 : 0);
  if (room === 340) {
    const roll = rng.int(100);
    write(C.K38_判定骰, roll);
    if (roll < 20 && time === 2 && rainy) code++;
  }
  return code;
}

export function stagePersonalSuccess(
  effect: SuccessCall, owner: number, state: GameState, rng: Rng,
): KojoStagedEffect[] | null {
  const slot = state.charas[owner];
  if (!slot || owner !== (effect.helper === "mokou" ? 61 : 38)) return null;
  const changes: KojoStagedEffect[] = [];
  const flags = slot.state.CFLAG;
  const write = (id: number, value: number, kind: "add" | "set" = "set") =>
    changes.push({ kind, target: { ns: "CFLAG", scope: owner, id }, value, line: effect.line });
  const set = (id: number, value: number) =>
    changes.push({ kind: "set", target: { ns: "TFLAG", scope: "GLOBAL", id }, value, line: effect.line });

  if (effect.helper === "mokou") {
    // @妹紅SUC_FAIL. A victory against K62 unlocks five uses. One check
    // may advance only the next bit, even if several bits are still free.
    let mask = flags[C.K61_胜负后判定] ?? 0;
    if (!mask && state.charas[62]?.state.TCVAR[TCVAR_ID.弾幕勝負結果] === 1) mask = 3;
    for (let bit = 2; bit < 7; bit++) {
      if ((mask & (1 << (bit - 1))) && !(mask & (1 << bit))) {
        write(C.K61_胜负后判定, mask | (1 << bit));
        set(T.信頼度管理, 1);
        set(T.口上によるCOM成否判定, 1);
        return changes;
      }
    }
    set(T.口上によるCOM成否判定, 0);
    return changes;
  }

  const col = [300, 301, 363].indexOf(flags[C.K38_指令] ?? 0);
  if (col < 0) return null;
  // Old saves may predate the author's phase marker. Project only the
  // ordinary relationship arm of HEART, without advancing any story.
  const phase = flags[C.K38_剧本阶段] || (slot.state.TALENT[TALENT_ID.恋慕]
    || slot.state.TALENT[TALENT_ID.恋人] ? 3 : slot.state.TALENT[TALENT_ID.思慕] ? 2 : 1);
  if (effect.helper === "koishi-scene") {
    write(C.K38_场景, sceneCode(state, phase, rng, write));
    return changes;
  }
  if (flags[C.K38_判定停止] === 2) return changes;
  const roll = rng.int(100);
  const range = RANGES[phase - 1]?.[col];
  let limit = range ? rng.int(range) : flags[C.K38_成功上限] ?? 0;
  if (phase === 1 && flags[C.K38_第一阶段事件] === 1514) limit += 40;
  if (phase === 2 && flags[C.K38_第二阶段事件] === 1514) limit += 20;
  if (phase === 3) {
    if (flags[C.K38_第二阶段事件] === 1514) limit += 40;
    if (flags[C.K38_第三阶段事件] === 1514) limit += 10;
  }
  const [fail, pass] = grades(roll, limit);
  write(C.K38_失败等级, fail);
  write(C.K38_成功等级, pass);
  write(C.K38_判定骰, roll);
  write(C.K38_成功上限, limit);
  write(fail ? C.好感度 : C.信頼度, fail ? -1 : 1, "add");
  set(T.口上によるCOM成否判定, fail ? -1 : 1);
  set(T.SELECTCOM的分岐, fail ? fail > 3 ? -2 : -1 : pass > 3 ? 1 : 0);
  if (pass === 5 && rng.int(100) >= 50) {
    const marker = MILESTONES[phase - 1];
    if (marker) {
      rng.int(100); // EVENT's first draw always satisfies ROLL < 100.
      const before = phase === 1 ? 1 : 0;
      if ((flags[marker] ?? 0) === before) write(marker, before + 1);
      else rng.int(100); // PASS_* permits one final retry.
    }
  }
  return changes;
}
