/** COMF484:406–884. The board is private to the deterministic prompt
 * replay. Never publish the hidden position or the liars to player UI. */
import type { Rng } from "../command/types.js";

export const watermelonWeapons = ["扫帚", "驱魔棒", "木刀", "万宝槌", "控制棒"] as const;
export type WatermelonWeapon = typeof watermelonWeapons[number];
export const watermelonMoves = [8, 4, 6, 2, 5] as const;
type Direction = 8 | 4 | 6 | 2;
type Move = Direction | 5;
export type WatermelonScore = -1 | 0 | 1 | 2;
export interface WatermelonBoard {
  player: number;
  melon: number;
  facing: Direction;
  weapon: WatermelonWeapon;
  spare: boolean;
  /** Actual misleading speakers. Seija can lie even without a drawn role. */
  liars: number[];
  /** COM484 passes the drawn role alone to the result kojo. */
  assignedLiars?: readonly number[];
}
export const watermelonLiarCount = (count: number) => Math.max(0, Math.floor((count - 1) / 2));
const axis: Record<Direction, number> = { 8: 1, 6: 10, 2: -1, 4: -10 };
const directions: Direction[] = [8, 6, 2, 4];
const x = (cell: number) => Math.floor(cell / 10);
const y = (cell: number) => cell % 10;
export function watermelonDistance(a: number, b: number): number {
  return Math.abs(x(a) - x(b)) + Math.abs(y(a) - y(b));
}
const cells = Array.from({ length: 81 }, (_, i) => 11 + Math.floor(i / 9) * 10 + i % 9);
function radar(player: number, melon: number, rng: Rng): Direction {
  const bearings: Direction[] = [];
  if (x(player) !== x(melon)) bearings.push(x(player) > x(melon) ? 4 : 6);
  if (y(player) !== y(melon)) bearings.push(y(player) > y(melon) ? 2 : 8);
  return bearings.length === 1 ? bearings[0]! : rng.pick(bearings);
}

export function setupWatermelon(weapon: WatermelonWeapon, guests: readonly number[], rng: Rng): WatermelonBoard {
  const melon = rng.pick(cells);
  // Uniform valid cells, equivalent to repeated draws without an unbounded
  // rejection loop on a fixed RNG (including corners and the centre).
  const player = rng.pick(cells.filter(point => {
    const distance = watermelonDistance(point, melon);
    return distance >= 6 && distance <= (weapon === "控制棒" ? 8 : 16);
  }));
  const facing = weapon === "驱魔棒" ? radar(player, melon, rng) : rng.pick(directions);
  const shuffled = [...guests];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  const assignedLiars = shuffled.slice(0, watermelonLiarCount(guests.length));
  const liars = guests.includes(97) && !assignedLiars.includes(97) ? [...assignedLiars, 97] : assignedLiars;
  return { player, melon, weapon, facing, spare: weapon === "扫帚", liars, assignedLiars };
}

export function stepWatermelon(board: WatermelonBoard, move: Move): {
  score?: WatermelonScore; feedback: string; collision?: boolean;
} {
  const { player, facing, melon, weapon } = board;
  const aim = player + axis[facing];
  if (move === 5) {
    const distance = watermelonDistance(aim, melon);
    if (distance === 0) return weapon === "木刀"
      ? { score: 2, feedback: "木刀正中瓜心，西瓜整齐地分成了两半！" }
      : { score: 1, feedback: "一击正中，西瓜应声裂开！" };
    if (distance === 1) return weapon === "万宝槌"
      ? { score: 1, feedback: "万宝槌擦过瓜皮，西瓜竟也漂亮地裂开了！" }
      : { score: 0, feedback: "擦到了！西瓜裂开了一道口子。" };
    if (!board.spare) return { score: -1, feedback: "打偏了，武器重重地落在地上。" };
    board.spare = false;
    return { feedback: "打偏了！扫帚还能再挥一次。" };
  }
  if (move === 4 || move === 6) {
    board.facing = directions[(directions.indexOf(facing) + (move === 4 ? 3 : 1)) % 4]!;
    return { feedback: move === 4 ? "你转向左边。" : "你转向右边。" };
  }
  const destination = move === 8 ? aim : player - axis[facing];
  if (!cells.includes(destination)) return { collision: true, feedback: "咕咚！撞到场边了。" };
  board.player = destination;
  return { feedback: move === 8 ? "你向前迈了一步。" : "你向后退了一步。" };
}

const relative = ["前", "右", "後ろ", "左"] as const;
const plainHints = {
  "そこだ！": "就是那里，敲下去！", "近い": "很近了！", "遠い": "还远着呢。", "かなり遠い": "还远得很！",
  "前": "往前走！", "後ろ": "在后面！", "左": "往左边！", "右": "往右边！",
  "少し前": "再往前一点！", "少し後ろ": "稍微退一步！", "少し左": "再往左一点！", "少し右": "再往右一点！",
} as const;
type Hint = keyof typeof plainHints;
function honestHint(board: WatermelonBoard, rng: Rng): Hint {
  const { player, melon, facing } = board;
  const d = watermelonDistance(player + axis[facing], melon);
  if (d === 0 || (d === 1 && !rng.int(2))) return "そこだ！";
  if (player === melon) return "少し後ろ";
  const distanceHint = rng.int(d <= 2 ? 2 : d === 3 ? 3 : 4) === 0;
  const close = d === 1 || (d === 2 && !rng.int(2)) || (d === 3 && !rng.int(4));
  if (distanceHint) return d <= 3 ? "近い" : d >= 8 ? "かなり遠い" : "遠い";
  const dir = radar(player, melon, rng);
  const bearing = relative[(directions.indexOf(dir) - directions.indexOf(facing) + 4) % 4]!;
  return close ? `少し${bearing}` : bearing;
}

const opposite = { "前": "後ろ", "後ろ": "前", "左": "右", "右": "左" } as const;
function lie(hint: Hint, rng: Rng): Hint {
  if (hint === "そこだ！") return rng.pick(["少し後ろ", "少し前", "少し右", "少し左"] as const);
  if (hint === "近い" || hint === "かなり遠い") return "遠い";
  if (hint === "遠い") return "近い";
  if (hint === "前" || hint === "後ろ" || hint === "左" || hint === "右") return opposite[hint];
  return rng.int(2) ? "そこだ！" : `少し${opposite[hint.slice(2) as keyof typeof opposite]}`;
}

export function watermelonHint(board: WatermelonBoard, speaker: number, rng: Rng) {
  const honest = honestHint(board, rng);
  const stage = board.liars.includes(speaker) ? lie(honest, rng) : honest;
  return { stage, text: plainHints[stage] };
}
