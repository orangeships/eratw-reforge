import { createRng } from "../command/rng.js";
import { deriveCheckSeed } from "../world/checks.js";

export type SceneLane = "surprise" | "encounter" | "world" | "agency";
export type ScenePressure = Record<SceneLane, number>;

// Narrative Engine's three event clocks and independent NPC heartbeat.
// Each has a separate random stream, unrelated to command/settlement RNG.
const clocks = {
  surprise:  { sides: 100, initial: 95,  reduction: 3, floor: 5 },
  encounter: { sides: 200, initial: 198, reduction: 2, floor: 5 },
  world:     { sides: 500, initial: 498, reduction: 2, floor: 5 },
  agency:    { sides: 100, initial: 20,  reduction: 5, floor: 0 },
} as const;
const lanes = Object.keys(clocks) as SceneLane[];

function difficulty(lane: SceneLane, previous?: ScenePressure) {
  const { initial, floor } = clocks[lane];
  const dc = previous?.[lane];
  return dc !== undefined && Number.isInteger(dc) && dc >= floor && dc <= initial ? dc : initial;
}

export function rollScene(seed: string, previous?: ScenePressure) {
  const hits: SceneLane[] = [];
  const rolls = {} as ScenePressure;
  const next = {} as ScenePressure;
  for (const lane of lanes) {
    const { sides, initial, reduction, floor } = clocks[lane];
    const dc = difficulty(lane, previous);
    const roll = createRng(deriveCheckSeed(0, "scene", seed, lane)).int(sides) + 1;
    rolls[lane] = roll;
    if (roll >= dc) {
      hits.push(lane);
      next[lane] = initial;
    } else {
      next[lane] = Math.max(floor, dc - reduction);
    }
  }
  return { hits, next, rolls };
}

/** A displaced beat or rejected response does not spend the opportunity.
 * Unrelated misses still advance their own clocks. */
export function settleScene(previous: ScenePressure | undefined, result: ReturnType<typeof rollScene>,
  published: readonly SceneLane[]): ScenePressure {
  const next = { ...result.next };
  for (const lane of result.hits) {
    if (!published.includes(lane)) next[lane] = difficulty(lane, previous);
  }
  return next;
}

/** Genre and tone only. The scene supplies actual people, needs and stakes. */
export function scenePalette(seed: string) {
  const surprise = createRng(deriveCheckSeed(0, "scene-palette", seed, "surprise"));
  const encounter = createRng(deriveCheckSeed(0, "scene-palette", seed, "encounter"));
  return {
    surprise: {
      type: surprise.pick(["天色有变", "异响", "个人习惯", "器具故障", "景物变化", "动物举动", "偶闻传言", "异样感受", "小意外", "意外善意"]),
      tone: surprise.pick(["好奇", "不安", "诙谐", "幽异", "寻常", "温馨", "不祥", "离奇"]),
    },
    encounter: {
      type: encounter.pick(["突袭", "对手现身", "资源告急", "两难取舍", "意外援手", "误入圈套", "势力对峙", "追捕者", "物资短缺", "背信迹象"]),
      tone: encounter.pick(["紧张", "情急", "神秘", "咄咄逼人", "混乱", "蓄谋", "怪诞", "壮阔"]),
    },
  };
}
