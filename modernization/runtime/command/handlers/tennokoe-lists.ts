/** Read-only COM422 reference menus. Keep these separate from the commands
 * that actually train, move, gather or fish. */
import { buildAbilityGrid } from "../../state/chara-info-state.js";
import { FISH_CATALOG, fishingSpotName } from "../../state/fishing.js";
import type { CharaSlot, GameState } from "../../state/game-state.js";
import { gatheringItemInSeason, gatheringLocations } from "../../state/gathering.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, TALENT_ID } from "../../state/settlement.js";
import { currentRegionWeather } from "../../weather/region-override.js";
import { isNoSunLocation } from "../../weather/region-system.js";
import { dateOf, monthName, seasonOf } from "../../world/calendar.js";
import { canAppearAtSpot } from "../../world/chara-move-spots.js";
import { mapIdOfLocation, outRoof, placeFlagsOf } from "../../world/location-predicates.js";
import { ODEKAKE_DESTINATIONS } from "../../world/odekake.js";
import { hasPlace, PLACE_MOON } from "../../world/place-flags.js";
import { roomIdToLocation } from "../../world/room-id-location.js";
import { timeZoneOf } from "../../world/time-of-day.js";
import { pickOne, type PromptOption, type PromptSpec } from "../prompt.js";

export function heavenName(slot: CharaSlot): string {
  return slot.callName || (slot.charaNum === 0 ? "你" : `#${slot.charaNum}`);
}

// COMF422 @ランキング表示. Menu option 4 differs from the title
// printed for the same cumulative CFLAG in the original.
const rankings = [
  { label: "子女数量", source: "CFLAG", id: CFLAG_ID.兒童人数 },
  { label: "累计膣内精液", source: "CFLAG", id: CFLAG_ID.累計膣内精液 },
  { label: "累计肛门精液", source: "CFLAG", id: CFLAG_ID.累計肛門精液 },
  { label: "累计精饮", source: "CFLAG", id: CFLAG_ID.累計精飲 },
  { label: "累计颜射", source: "CFLAG", id: CFLAG_ID.累計精浴 },
  { label: "高潮经验", source: "EXP", id: EXP_ID.絶頂経験 },
  { label: "喷乳经验", source: "EXP", id: EXP_ID.噴乳経験 },
  { label: "自慰经验", source: "EXP", id: EXP_ID.自慰経験 },
  { label: "约会经验", source: "EXP", id: EXP_ID.約會経験 },
  { label: "接吻经验", source: "EXP", id: EXP_ID.接吻経験 },
] as const;

export function rankingPrompt(original: boolean): PromptSpec {
  return pickOne("想看哪一项排行榜？", [
    ...rankings.map(({ label }, id) => ({ id, label })),
    { id: 100, label: "返回", detail: original ? "结束查询也会经过 3 分钟" : undefined },
  ]);
}

export function rankingLines(state: Readonly<GameState>, index: number): string[] {
  const category = rankings[index]!;
  const lines = [`【${index === 4 ? "累计精浴" : category.label}排行榜】`];
  if (index === 0) lines.push(`${heavenName(state.master)}：${state.master.state.CFLAG[CFLAG_ID.兒童人数] ?? 0}个孩子`);
  const rows = Object.values(state.charas)
    .filter(slot => slot.charaNum > 0)
    .map(slot => ({ slot, value: slot.state[category.source][category.id] ?? 0 }))
    .sort((a, b) => b.value - a.value || a.slot.charaNum - b.slot.charaNum);
  const unit = index === 0 ? "人" : category.source === "EXP" ? "回" : "";
  const firstRow = lines.length;
  // Rank is 1 + the number strictly ahead. Upstream 出禁 starts at 100,
  // so those names remain hidden but their scores still count in comparisons.
  for (let i = 0; i < rows.length && i < 20;) {
    const rank = i + 1;
    const value = rows[i]!.value;
    if (value <= 0) break;
    const names: string[] = [];
    while (rows[i]?.value === value) {
      const { slot } = rows[i++]!;
      if (!slot.state.CFLAG[CFLAG_ID.出禁]) names.push(heavenName(slot));
    }
    if (names.length) lines.push(`第${rank}位　${value}${unit}　${names.join("、")}`);
  }
  if (lines.length === firstRow) lines.push("暂无上榜记录。");
  return lines;
}

function vitality(slot: CharaSlot): string {
  const base = slot.state.BASE;
  return `体力 ${base[BASE_ID.体力] ?? 0}　气力 ${base[BASE_ID.気力] ?? 0}`;
}

// 遭遇判定.ERB @SHOW_APPEAR_LIST. Use the same whitelist as the scheduler.
// A missing per-character table is not evidence that every area is forbidden.
function appearance(slot: CharaSlot): string[] {
  const flags = slot.state.CFLAG;
  const homeId = flags[CFLAG_ID.自宅位置];
  const home = slot.homeLocation || (homeId && homeId !== 99 ? roomIdToLocation(homeId) : null);
  const homeMap = home ? mapIdOfLocation(home) : null;
  const favorite = flags[CFLAG_ID.よく行く地域] ?? 0;
  const zones: string[] = [];
  let known = false;
  for (const { mapId, label } of ODEKAKE_DESTINATIONS) {
    if (mapId === homeMap) zones.push("☆" + label);
    else if (mapId === favorite) zones.push("◎" + label);
    else {
      for (let offset = 10; offset <= 90; offset += 10) {
        const available = canAppearAtSpot(slot.charaNum, mapId * 100 + offset);
        if (available === null) break;
        known = true;
        if (available) {
          zones.push("○" + label);
          break;
        }
      }
    }
  }
  return [
    `自宅 ${home || "不明"}　移率 ${flags[CFLAG_ID.移動率補正] ?? 0}　分寸 ${flags[CFLAG_ID.移動節度] ?? 0}`,
    zones.join("　") || "尚无出现场所记录。",
    known ? "☆ 自宅区域　◎ 常去区域　○ 出现区域" : "☆ 自宅区域　◎ 常去区域　其他出现区域暂无资料。",
  ];
}

function materialLines(state: Readonly<GameState>, spot: number): string[] {
  const group = gatheringLocations().find(entry => entry.spot === spot)!;
  const education = state.master.state.ABL[ABL_ID.教養] ?? 0;
  const lines = [`【${group.locations.join("、")}】${monthName(state.gatheringSeason ?? seasonOf(state.time))}`];
  const grades = ["普通", "中级", "高级", "最高级"];
  const byGrade: string[][] = grades.map(() => []);
  for (const item of group.items) {
    if (item.id < 600 || item.id >= 710) continue;
    const grade = item.price >= 10000 ? 3 : item.price >= 3000 ? 2 : item.price >= 1000 ? 1 : 0;
    const name = education < grade ? "？？？" : item.name;
    byGrade[grade]!.push(name + (gatheringItemInSeason(state, spot, item.id) ? "" : "（非当季）"));
  }
  byGrade.forEach((names, i) => {
    if (names.length) lines.push(`${grades[i]}素材　${names.join("、")}`);
  });
  return lines;
}

// fromEN/QOL/QoL_FishSpotList.ERB @FishingPlaceName / @FISHING_PRODUCT.
// These are the list's authored entries, not the COM621 catch probability
// table. The original intentionally skips 21 and offers only spots 1…8.
const fishingGuide = [
  { id: 1, room: 347, fish: [5, 7, 10, 12, 16, 18, 20, 25, 31] },
  { id: 2, room: 602, fish: [6, 7, 16, 17, 19, 22, 23, 26] },
  { id: 3, room: 703, fish: [1, 2, 3, 4, 11, 13, 14, 15] },
  { id: 4, room: 708, fish: [5, 12, 18, 22, 27] },
  { id: 5, room: 806, fish: [1, 2, 3, 4, 11, 13, 14, 28] },
  { id: 6, room: 814, fish: [1, 7, 10, 12, 16, 18, 22, 29] },
  { id: 7, room: 945, fish: [6, 8, 9, 17, 19, 24, 30] },
  { id: 8, room: 1068, fish: [6, 8, 17, 19, 22, 32] },
].map(({ id, room, fish }) => ({ id, label: roomIdToLocation(room) ?? fishingSpotName(id), fish }));

function fishingRate(id: number): number {
  if ([1, 5, 6].includes(id)) return 1;
  if ([2, 7, 8].includes(id)) return 2;
  if ([3, 4, 9, 10, 16, 17].includes(id)) return 3;
  if (id === 31) return 6;
  return id === 15 || id === 23 || id >= 25 ? 5 : 4;
}

function fishingSeason(state: Readonly<GameState>, id: number): string {
  const season = seasonOf(state.time);
  const location = state.master.location;
  let inSeason: boolean;
  switch (id) {
    case 6: inSeason = season >= 3; break;
    case 11: inSeason = season === 3; break;
    case 12: inSeason = season === 4; break;
    case 13: case 17: inSeason = season < 3; break;
    case 18: inSeason = season !== 4; break;
    case 31: // MOON_WATCH(DAY:3) == 1, i.e. a visible new moon.
      inSeason = [1, 31].includes(dateOf(state.time)) && timeZoneOf(state.time.tickValue) >= 5
        && currentRegionWeather(state).weatherIndex < 2 && !isNoSunLocation(location)
        && mapIdOfLocation(location) !== 10 && (hasPlace(placeFlagsOf(location), PLACE_MOON) || !!outRoof(state, location));
      break;
    default: return "";
  }
  return inSeason ? "（本季可钓）" : "（非当季）";
}

function fishingLines(state: Readonly<GameState>, spot: number): string[] {
  const guide = fishingGuide.find(entry => entry.id === spot)!;
  const education = state.master.state.ABL[ABL_ID.教養] ?? 0;
  const season = seasonOf(state.time);
  const lines = [`【${guide.label}】${monthName(season)}`];
  for (const fish of FISH_CATALOG) {
    if (!guide.fish.includes(fish.id)) continue;
    const rate = fishingRate(fish.id);
    const rarity = rate === 6 ? "Ex!" : "★".repeat(rate);
    const label = education + 2 < rate ? "？？？" : `${fish.name}　${rarity}`;
    lines.push(label + fishingSeason(state, fish.id));
  }
  if (education >= 3) {
    const extras: string[] = [];
    if (spot !== 4) extras.push(season === 4 ? "冰之鳞" : [1, 6, 8].includes(spot) ? "龙涎香" : "龙之爪");
    if (spot === 4 || spot === 8) extras.push("青蛙");
    lines.push("其他收获　" + extras.join("、"));
  }
  return lines;
}

export function referencePrompt(state: Readonly<GameState>, action: number): PromptSpec {
  const back: PromptOption = { id: "back", label: "返回" };
  const people = Object.values(state.charas);
  switch (action) {
    case 10:
      return pickOne("现有的角色列表 · 选择角色查看能力", [
        ...[state.master, ...people].filter(slot => !slot.state.CFLAG[CFLAG_ID.出禁])
          .map(slot => ({ id: slot.charaNum, label: heavenName(slot), rosterName: heavenName(slot), detail: vitality(slot) })),
        back,
      ]);
    case 11:
      return pickOne("采集场所一览", [
        ...gatheringLocations().map(({ spot, locations }) => ({ id: spot, label: locations.join("、") })),
        back,
      ]);
    case 12:
      return pickOne(`钓鱼地点列表 · ${monthName(seasonOf(state.time))}`, [
        ...fishingGuide.map(({ id, label }) => ({ id, label })), back,
      ]);
    default:
      return pickOne("出现场所列表 · 选择角色查看活动区域", [
        ...people.filter(slot => !slot.state.TALENT[TALENT_ID.路人])
          .map(slot => ({ id: slot.charaNum, label: heavenName(slot), rosterName: heavenName(slot), detail: slot.homeLocation })),
        back,
      ]);
  }
}

export function referenceLines(state: Readonly<GameState>, action: number, id: number): string[] {
  switch (action) {
    case 10: {
      const slot = id === 0 ? state.master : state.charas[id]!;
      const abilities = buildAbilityGrid(state, id)
        .map(row => row.filter(cell => cell.value !== null).map(cell => `${cell.name} ${cell.value}`).join("　"));
      return [`【${heavenName(slot)}】${vitality(slot)}`, ...abilities.filter(Boolean)];
    }
    case 11: return materialLines(state, id);
    case 12: return fishingLines(state, id);
    default: {
      const slot = state.charas[id]!;
      return [`【${heavenName(slot)}的出现场所】`, ...appearance(slot)];
    }
  }
}
