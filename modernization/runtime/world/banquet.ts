import type {
  BanquetBeat,
  BanquetEventInstance,
  BanquetProgram,
  GameState,
} from "../state/game-state.js";
import type { ObservationEvent } from "../../schemas/types.js";
import type { Rng } from "../command/types.js";
import { cloneGameState } from "../state/game-state.js";
import { ROOM_CATALOG_BY_ID, ROOM_CATALOG_BY_LOCATION } from "./room-catalog.js";
import { mapIdOfLocation } from "./location-predicates.js";
import { ABL_ID, CFLAG_ID, FLAG_ID, TALENT_ID, TCVAR_ID } from "../state/settlement-ids.js";
import { allowOriginalEffects } from "../state/original-effects.js";
import { clearBanquetWeather } from "../weather/region-override.js";
import { createRng } from "../command/rng.js";
import { applyRelationshipDelta } from "../state/relationship.js";
import { getWeatherState } from "../state/weather-state.js";
import { regionIdOfLocation } from "../weather/region-system.js";
import { compileEventOpportunitySet, consumeEventRanking, type EventOpportunitySet } from "./event-ranking.js";
import { recordDateBanquetSignal } from "../agent/recorder.js";
import { recordAgentDailyLocationVisit } from "../agent/daily-ledger.js";

// Keep the world-event module dependency-light: settlement.ts imports the
// clock, which projects banquets. These are the canonical ids used by the
// settlement layer and match the upstream AutoConst headers.
// Keep these local to avoid settlement/work-manifest import cycles when
// migration/day-end imports the banquet module. They mirror the canonical
// AutoConst ids (BASE:仕事量=13; CFLAG action/workplace/job/location/banquet
// =325/326/350/300/20).
const BASE_WORK = 13;
const CFLAG_ACTION = 325;
const CFLAG_WORKPLACE = 326;
const CFLAG_JOB = 350;
const CFLAG_LOCATION = 300;
const CFLAG_BANQUET = 20;
const JOB_PREPARE = 48;
const JOB_PARTICIPATE = 49;
const JOB_CLEANUP = 50;
const JOB_PASSED_OUT = 51;

// FLAG 30/31/32/33/34/35/36 are upstream banquet mirrors. 38/39 are reserved
// by the modern runtime for the persisted absolute end date/time; upstream
// does not expose these two convenience values in AutoConst_FLAG.ERH.
const FLAG_BANQUET_ENABLED = 3;
const FLAG_BANQUET_TEMPLATE = 30;
const FLAG_BANQUET_SCALE = 31;
const FLAG_BANQUET_VENUE = 32;
const FLAG_BANQUET_START_TIME = 33;
const FLAG_BANQUET_START_DAY = 34;
const FLAG_BANQUET_COUNT = 35;
const FLAG_BANQUET_BAD_WEATHER = 36;
const FLAG_BANQUET_END_DAY = 38;
const FLAG_BANQUET_END_TIME = 39;

const BANQUET_MIRROR_FLAGS = [
  FLAG_BANQUET_TEMPLATE,
  FLAG_BANQUET_SCALE,
  FLAG_BANQUET_VENUE,
  FLAG_BANQUET_START_TIME,
  FLAG_BANQUET_START_DAY,
  FLAG_BANQUET_COUNT,
  FLAG_BANQUET_BAD_WEATHER,
  FLAG_BANQUET_END_DAY,
  FLAG_BANQUET_END_TIME,
] as const;

export function venueRoomId(venue: string): number {
  const room = ROOM_CATALOG_BY_LOCATION[venue];
  if (room) return room.roomId;
  // Legacy venue spellings in existing saves.
  if (venue.includes("中央広場")) return 202;
  if (venue.includes("小料理屋")) return 218;
  if (venue.includes("走廊")) return 409;
  if (venue.includes("庭")) return 11;
  if (venue.includes("境内")) return 2;
  if (venue.includes("本殿の裏")) return 20;
  if (venue.includes("分社")) return 21;
  if (venue.includes("居間")) return 9;
  return 0;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

export interface BanquetTemplate {
  id: number;
  name: string;
  weight: number;
  venue: string;
  scale: number | ((rng: Rng) => number);
  startHour: number;
  forced: boolean;
  requiresSunny?: boolean;
  season?: number;
  dateRange?: readonly [number, number];
  hostIds?: readonly number[];
  guestIds?: readonly number[];
  requiredHostNames?: readonly string[];
  requiredGuestNames?: readonly string[];
  /** Upstream ENKAI_ENTRY_CHARALIST rates for non-listed characters. */
  residentRate?: number;
  visitorRate?: number;
}

const shrineHosts = [1, 2, 11] as const;
const room = (id: number): string => ROOM_CATALOG_BY_ID[id]!.location;

export const BANQUET_TEMPLATES: readonly BanquetTemplate[] = Object.freeze([
  { id: 1, name: "灵梦的随兴酒宴", weight: 100, venue: "神社:境内", scale: (rng) => 1000 + rng.int(1500), startHour: 0, forced: false, requiresSunny: true, hostIds: shrineHosts, guestIds: [10], residentRate: 7, visitorRate: 7 },
  { id: 2, name: "幻想乡年忘会", weight: 0, venue: room(9), scale: 6000, startHour: 15, forced: true, season: 4, dateRange: [25, 30], hostIds: shrineHosts, guestIds: [10], residentRate: 20, visitorRate: 20 },
  { id: 3, name: "月见酒", weight: 0, venue: "永遠亭:走廊", scale: (rng) => 2000 + rng.int(1000), startHour: 19, forced: true, season: 3, dateRange: [1, 14], hostIds: [52, 53, 72, 75], guestIds: [62], requiresSunny: true, residentRate: 33, visitorRate: 9 },
  { id: 4, name: "收获祭", weight: 0, venue: "人間之里:中央広場", scale: (rng) => 2000 + rng.int(3000), startHour: 9, forced: true, season: 3, dateRange: [16, 26], requiredGuestNames: ["静叶", "穰子"], residentRate: 0, visitorRate: 8 },
  { id: 6, name: "蕾米莉亚一时兴起的派对", weight: 100, venue: room(324), scale: (rng) => 1500 + rng.int(2500), startHour: 19, forced: false, requiresSunny: true, hostIds: [15, 58, 59], guestIds: [16, 50], residentRate: 33, visitorRate: 9 },
  { id: 7, name: "畜生界的和平亲睦会", weight: 50, venue: room(653), scale: 1200, startHour: 18, forced: false, season: 1, dateRange: [4, 4], requiredGuestNames: ["八千慧", "早鬼", "尤魔", "ちやり", "美天", "慧ノ子"], residentRate: 0, visitorRate: 0 },
  { id: 8, name: "住所不定者的集会", weight: 50, venue: room(708), scale: (rng) => 1001 + rng.int(500), startHour: 19, forced: false, dateRange: [10, 10], requiresSunny: true, residentRate: 3, visitorRate: 3 },
  { id: 9, name: "自机聚会", weight: 50, venue: room(11), scale: (rng) => 1501 + rng.int(500), startHour: 19, forced: false, requiresSunny: true, dateRange: [20, 20], hostIds: [1, 11], guestIds: [26, 14, 15, 16, 17, 23, 66, 29, 31, 42], residentRate: 5, visitorRate: 3 },
  { id: 10, name: "姐姐聚会", weight: 100, venue: "人間之里:小料理屋", scale: (rng) => 1201 + rng.int(500), startHour: 19, forced: false, season: 2, dateRange: [3, 3], requiredGuestNames: ["蕾米莉亚", "露娜萨", "觉", "静叶", "丰姬", "白莲", "幻月", "紫苑"], residentRate: 0, visitorRate: 0 },
  { id: 11, name: "正邪的一人宴会", weight: 100, venue: room(703), scale: (rng) => 1000 + rng.int(200), startHour: 21, forced: false, season: 1, dateRange: [8, 8], requiredHostNames: ["正邪"], residentRate: 0, visitorRate: 0 },
]);

export function banquetOpportunitySet(state: Readonly<GameState>): EventOpportunitySet {
  return compileEventOpportunitySet({
    channel: "banquet",
    dayIndex: state.time.dayIndex,
    contextKey: `${state.time.season ?? 1}:${state.time.date ?? 1}`,
    candidates: BANQUET_TEMPLATES.map((template) => ({
      id: template.id,
      name: template.name,
      source: "upstream" as const,
      weight: template.weight,
      probability: template.forced ? "forced" : "weighted",
      locationIds: [template.venue],
      safety: ["deterministic", "fail-closed"] as const,
    })),
  });
}

export interface BanquetResult {
  state: GameState;
  events: ObservationEvent[];
  diagnostics: string[];
  instance?: BanquetEventInstance;
  /** Weather authority projection, only present on the one tick she intervenes. */
  clearedVenue?: string;
}

const narration = (state: GameState, text: string): ObservationEvent => ({ kind: "NARRATION", timestamp: state.time.tickValue, text });

function allowed(state: Readonly<GameState>, id: number): boolean {
  const slot = state.charas[id];
  return !!slot && !slot.state.CFLAG[CFLAG_ID.出禁] && !slot.state.TALENT[TALENT_ID.路人];
}

function homelessGuests(state: Readonly<GameState>): number[] {
  return Object.values(state.charas)
    .filter((slot) => slot.charaNum > 0 && allowed(state, slot.charaNum)
      && (slot.state.CFLAG[CFLAG_ID.自宅位置] ?? (slot.homeLocation ? 1 : 0)) === 0)
    .map((slot) => slot.charaNum);
}

function authoredEligible(state: Readonly<GameState>, template: BanquetTemplate): boolean {
  const season = state.time.season ?? 1;
  const date = state.time.date ?? 1;
  if (template.id === 1 || template.id === 6) {
    if (state.time.dayIndex % 7 !== 5) return false;
    if (template.id === 1) return !state.charas[1]?.state.CFLAG[CFLAG_ID.出禁];
    return allowed(state, 16) && mapIdOfLocation(state.homeLocation ?? state.master.homeLocation ?? "") === 3;
  }
  if (!template.dateRange || date < template.dateRange[0]! || date > template.dateRange[1]!) return false;
  if (template.forced) return template.season === season;
  if (template.id === 9) return (season === 1 || season === 2) && allowed(state, 1) && allowed(state, 11);
  if (template.id === 7 && season === 4) return false;
  if (template.id === 10 && season !== 2 && season !== 4) return false;
  if (template.id === 11 && season !== 1 && season !== 2) return false;
  if (template.id === 8) return homelessGuests(state).length >= 8;
  if (template.id === 10) {
    const attendants = ["咲夜", "お燐", "お空", "レイセン"];
    if (!attendants.every((name) => { const id = findNamed(state, name); return id !== undefined && allowed(state, id); })) return false;
  }
  if (template.id === 11) {
    const seija = state.charas[findNamed(state, "正邪") ?? -1];
    return !!seija && allowed(state, seija.charaNum) && (seija.state.ABL[ABL_ID.親密] ?? 0) >= 8;
  }
  return (template.requiredGuestNames ?? []).every((name) => { const id = findNamed(state, name); return id !== undefined && allowed(state, id); });
}

export function chooseBanquetTemplate(state: Readonly<GameState>, rng: Rng): BanquetTemplate | undefined {
  if ((state.flagStore[FLAG_BANQUET_ENABLED] ?? 1) === 0) return undefined;
  const eligible = BANQUET_TEMPLATES.filter((template) => authoredEligible(state, template));
  const forced = eligible.find((template) => template.forced);
  if (forced || eligible.length <= 1) return forced ?? eligible[0];
  const opportunity = banquetOpportunitySet(state);
  const ranking = state.acceptedEventRankings?.find((entry) => entry.setId === opportunity.setId && entry.contextHash === opportunity.contextHash && entry.dayIndex === opportunity.dayIndex)?.candidateIds;
  for (const id of ranking ?? []) {
    const ranked = eligible.find((candidate) => candidate.id === id);
    if (ranked) return ranked;
  }
  let roll = rng.int(eligible.reduce((sum, template) => sum + template.weight, 0));
  return eligible.find((template) => (roll -= template.weight) < 0);
}

// CSV/Chara identity is stable across localized call names. Keep the name
// fallback for imported rosters that lack the corresponding numbered slot.
const CAST: Record<string, number> = {
  静叶: 77, 穰子: 78, 八千慧: 130, 早鬼: 133, 尤魔: 143, ちやり: 155, 美天: 153, 慧ノ子: 154,
  蕾米莉亚: 16, 露娜萨: 22, 觉: 49, 丰姬: 99, 白莲: 55, 幻月: 117, 紫苑: 126,
  咲夜: 15, お燐: 36, お空: 37, レイセン: 100, 正邪: 97, 针妙丸: 71, 天子: 34, 菫子: 106,
};

function findNamed(state: Readonly<GameState>, name: string): number | undefined {
  const id = CAST[name];
  if (id && state.charas[id]) return id;
  const aliases = name === "穰子" ? ["穰子", "穣子"]
    : name === "静叶" ? ["静叶", "静葉"]
      : name === "ちやり" ? ["ちやり", "血枪"]
        : name === "慧ノ子" ? ["慧ノ子", "慧之子"]
          : name === "お燐" ? ["お燐", "阿燐", "燐"]
            : name === "お空" ? ["お空", "阿空", "空"]
              : [name];
  return Object.values(state.charas).find((slot) => aliases.some((alias) => slot.callName?.includes(alias)))?.charaNum;
}

function rotation(state: Readonly<GameState>, id: number): number {
  // ENKAI_SETTING increments the count before choosing the host.
  return (1 + (state.worldEvents ?? []).filter((event) => event.kind === "banquet" && event.templateId === id).length) % 3;
}

function venueFor(state: Readonly<GameState>, template: BanquetTemplate, rng: Rng): string {
  if (template.id === 7) return room([647, 653, 650][rotation(state, 7)]!);
  if (template.id === 11 && state.charas[findNamed(state, "正邪") ?? -1]?.state.TALENT[TALENT_ID.恋慕]) return room(733);
  if (template.id !== 1) return template.venue;
  // ENKAI_1's intentionally non-uniform continuous RAND branches.
  if (rng.int(5) <= 3) return "神社:庭";
  if (rng.int(4) === 0) return "神社:境内";
  if (rng.int(4) === 0) return "神社:本殿の裏";
  if (rng.int(4) === 0) return room(21);
  return "人間之里:小料理屋";
}

/** GET_MAPID(自宅位置) compares the numeric region, not a town name or
 * current room. Keep the previous selector when AI controls event ranking. */
function residentAt(state: Readonly<GameState>, slot: GameState["master"], venue: string): boolean {
  if (allowOriginalEffects(state)) {
    const roomId = slot.state.CFLAG[CFLAG_ID.自宅位置];
    const home = roomId ? Math.trunc(roomId / 100) : mapIdOfLocation(slot.homeLocation ?? "");
    const dest = mapIdOfLocation(venue);
    if (home !== null && dest !== null) return home === dest;
  }
  return (slot.homeLocation ?? "").startsWith(venue.split(":")[0]!);
}

function participantsFor(state: GameState, template: BanquetTemplate, venue: string, scale: number, rng: Rng): { participants: number[]; hosts: number[]; guests: number[]; excluded: number[]; diagnostics: string[]; additionalInvitees?: number[] } {
  const diagnostics: string[] = [];
  const excluded = Object.values(state.charas).filter((slot) => !allowed(state, slot.charaNum)
    || (template.id !== 11 && (slot.charaNum === 97 || slot.callName?.includes("正邪")))
    || (template.id === 7 && [145, 132, 131].includes(slot.charaNum))).map((slot) => slot.charaNum);
  let guests = (template.requiredGuestNames ?? []).flatMap((name) => { const id = findNamed(state, name); if (id === undefined) diagnostics.push(`required guest ${name} is missing`); return id === undefined ? [] : [id]; });
  let hosts = template.id === 4
    ? Object.values(state.charas)
      .filter((slot) => !excluded.includes(slot.charaNum) && !guests.includes(slot.charaNum) && residentAt(state, slot, venue))
      .map((slot) => slot.charaNum)
    : (template.requiredHostNames ?? []).flatMap((name) => { const id = findNamed(state, name); if (id === undefined) diagnostics.push(`required host ${name} is missing`); return id === undefined ? [] : [id]; });
  hosts.push(...(template.hostIds ?? []).filter((id) => allowed(state, id)));
  guests.push(...(template.guestIds ?? []).filter((id) => allowed(state, id)));
  if (template.id === 7) {
    hosts = guests.slice(3);
    guests = guests.slice(0, 3);
  }
  if (template.id === 8) {
    guests = homelessGuests(state).filter((id) => !excluded.includes(id));
    const preferred = findNamed(state, "菫子");
    const host = preferred && guests.includes(preferred) ? preferred : guests[rng.int(guests.length)]!;
    hosts = [host];
    guests = guests.filter((id) => id !== host);
  }
  if (template.id === 10 && guests.length >= 8) {
    const rotations = [["蕾米莉亚", "咲夜"], ["觉", "お燐", "お空"], ["丰姬", "レイセン"]] as const;
    hosts = rotations[rotation(state, 10)]!.flatMap((name) => {
      const id = findNamed(state, name);
      if (id === undefined) diagnostics.push(`required host ${name} is missing`);
      return id === undefined ? [] : [id];
    });
    guests = guests.filter((id) => !hosts.includes(id));
  }
  if (template.id === 11 && allowOriginalEffects(state)) {
    const visitor = findNamed(state, "针妙丸");
    if (visitor && !excluded.includes(visitor) && !hosts.includes(visitor) && rng.int(4) === 0) guests.push(visitor);
  }
  if (diagnostics.length > 0) return { participants: [], hosts, guests, excluded, diagnostics };
  const selected = new Set([...hosts, ...guests]);
  const largeShrine = template.id === 1 && scale >= 2500 && allowOriginalEffects(state);
  const residentRate = largeShrine ? 12 : template.residentRate ?? 0;
  const visitorRate = largeShrine ? 12 : template.id === 6 && scale >= 2500 ? 14 : template.visitorRate ?? 8;
  const additionalInvitees: number[] = [];
  // ENKAI_ENTRY_CHARALIST classifies by fixed 自宅位置, not wherever a
  // character happened to be when the future event was scheduled. This is
  // important for nocturnal residents such as Remilia.
  const candidates = Object.values(state.charas).filter((slot) => !excluded.includes(slot.charaNum) && !selected.has(slot.charaNum));
  for (const slot of candidates.sort((a, b) => a.charaNum - b.charaNum)) {
    const resident = residentAt(state, slot, venue);
    const draw = rng.int(100);
    if (draw < (resident ? residentRate : visitorRate)) selected.add(slot.charaNum);
    else if (template.id === 1 && draw < 12) additionalInvitees.push(slot.charaNum);
  }
  return { participants: [...selected].sort((a, b) => a - b), hosts, guests, excluded, diagnostics,
    ...(additionalInvitees.length > 0 && { additionalInvitees }) };
}

function orderedFocus(participants: number[], hosts: number[], guests: number[]): number[] {
  return [...new Set([...hosts, ...guests, ...participants])].sort((a, b) => a - b).slice(0, 3);
}

/** Build the deterministic fallback story used until an AI proposal exists. */
/** Short programme captions for the existing performance and feature slots. */
const programmeTitles: Record<number, [string, string]> = {
  1: ["席间行令", "神社酒宴"], 2: ["岁末余兴", "辞岁举杯"], 3: ["廊下赏月", "月下对饮"],
  4: ["庆丰收", "新谷尝鲜"], 6: ["露台舞曲", "红魔馆舞会"], 7: ["三家叙旧", "亲睦之约"],
  8: ["旅途见闻", "围坐夜话"], 9: ["旧事重提", "异变回忆"], 10: ["长姐闲谈", "长女会议"],
  11: ["独酌", "一人的酒席"],
};

export function buildBanquetProgram(template: BanquetTemplate, participants: number[], hosts: number[], guests: number[], scale: number): BanquetProgram {
  const activeDurationMinutes = clampInt(Math.ceil(scale / 10), 30, 720);
  const focus = orderedFocus(participants, hosts, guests);
  const definitions: readonly [BanquetBeat["kind"], string, number][] = [
    ["arrival", "到场", -15],
    ["toast", "开场与祝酒", 0],
    ["social", "自由交流", Math.round(activeDurationMinutes * 0.22)],
    ["performance", programmeTitles[template.id]?.[0] ?? "席间余兴", Math.round(activeDurationMinutes * 0.45)],
    ["incident", "席间小插曲", Math.round(activeDurationMinutes * 0.62)],
    ["feature", programmeTitles[template.id]?.[1] ?? "宴会主节目", Math.round(activeDurationMinutes * 0.8)],
    ["closing", "收束", activeDurationMinutes],
  ];
  let previous = -16;
  const beats = definitions.map(([kind, title, proposedOffset], index) => {
    const offsetMinutes = Math.max(previous + 1, Math.min(activeDurationMinutes, proposedOffset));
    previous = offsetMinutes;
    return {
      id: `banquet-${template.id}-beat-${index + 1}`,
      kind,
      title,
      offsetMinutes,
      participants: focus,
      status: "pending" as const,
    } satisfies BanquetBeat;
  });
  return { version: 1, activeDurationMinutes, beats, cursor: 0, momentum: 0 };
}

function templateForInstance(instance: BanquetEventInstance): BanquetTemplate {
  return BANQUET_TEMPLATES.find((template) => template.id === instance.templateId) ?? BANQUET_TEMPLATES[0]!;
}

function ensureProgram(instance: BanquetEventInstance): BanquetProgram {
  if (instance.program) return instance.program;
  instance.program = buildBanquetProgram(templateForInstance(instance), instance.participants, instance.hosts, instance.guests, instance.initialScale);
  return instance.program;
}

function namesFor(state: GameState, ids: readonly number[]): string {
  const names = ids.map((id) => state.charas[id]?.callName ?? state.charas[id]?.name ?? `#${id}`);
  return names.length > 0 ? names.join("、") : "宾客们";
}

function attendingParticipants(state: GameState, instance: BanquetEventInstance, ids: readonly number[]): number[] {
  return ids.filter((id) => {
    const slot = state.charas[id];
    return !!slot &&
      (slot.state.CFLAG[CFLAG_ID.睡眠] ?? 0) === 0 &&
      !slot.state.CFLAG[CFLAG_ID.同行] &&
      slot.state.CFLAG[CFLAG_JOB] === JOB_PARTICIPATE &&
      slot.state.CFLAG[CFLAG_ACTION] === 5 &&
      slot.location === instance.venue;
  });
}

const AUTHORED_PROSE: Record<number, Partial<Record<BanquetBeat["kind"], string>>> = {
  7: { arrival: "剑拔弩张的气氛中，畜生界三大组织的和平酒会正式开始了。", toast: "三方首领举杯时仍互相盯着彼此，和平二字显得格外可疑。", social: "部下们围着熟人落座，争抢邻座的眼神几乎擦出火花。", performance: "宴席热闹到高潮，组织间的较劲暂时变成了拼酒。", incident: "三方都想把酒杯摆在上座，添酒的人一时犯了难。", feature: "席间又提起了和平的约定，这一次，三方都举起了酒杯。", closing: "会场渐渐空无一人，只剩空酒瓶和脏碗碟；三大组织的酒会结束了。" },
  8: { arrival: "没有固定住处的人们在大蛤蟆之池边陆续聚齐。", toast: "平时难得见到的面孔举杯互认，这场临时集会正式开始。", social: "没有住所可谈，众人便聊起各自最近落脚的地方。", performance: "有人从随身行李里翻出乐器和零食，池边很快热闹起来。", incident: "风吹乱了临时铺开的席子，大家七手八脚把东西抢救回来。", feature: "短暂相聚让这些漂泊者交换了下一次见面的约定。", closing: "人们各自带走行囊，池边恢复了原来的安静。" },
  10: { arrival: "“长女大人万岁！”赞美姐姐的喧嚣中，姐姐聚会宣告开幕。", toast: "酒瓶被高高举起，议题是如何守护姐姐的声誉与魅力。", social: "长女们互诉妹妹带来的辛劳，话题很快偏向彼此攀比。", performance: "众人拿弹幕、家务和威严举例，试图证明谁才是最优秀的姐姐。", incident: "一句“那弹幕怎么看都像妹妹的”让会场陷入短暂而危险的沉默。", feature: "醉意最终得出结论：长女只有一人，正因稀有所以无比崇高。", closing: "会议在醉鬼的胡言乱语中结束，只留下堆积如山的空酒瓶。" },
  11: { arrival: "正邪的信只写着她要一个人开心地开宴会，却又故意留下地点和时间。", toast: "正邪装作完全没有邀请任何人，自顾自地举杯开席。", social: "她一边说独饮最自在，一边不时确认有没有人真的来了。", performance: "天邪鬼把普通下酒菜说得一文不值，却一口也没剩下。", incident: "有人靠近时，正邪立刻强调这绝不是在等谁。", feature: "这场所谓的一人宴会，终于在别扭的陪伴中有了宴会的样子。", closing: "正邪嘴上赶人，收拾酒杯时却明显心情很好。" },
};

/** Each ENKAI_n_開催決定メッセージ has exactly one owner: the scheduling
 * result. A separate deterministic draw keeps prose out of the weather RNG. */
function invitation(state: GameState, event: BanquetEventInstance): string {
  const template = templateForInstance(event);
  const nameOf = (id: number, fallback: string) => state.charas[id]?.callName || state.charas[id]?.name || fallback;
  let lead = "";
  switch (template.id) {
    case 1: lead = nameOf(1, "灵梦") + "一时兴起，要办一场酒宴。"; break;
    case 2: lead = "又到办年会的日子了。"; break;
    case 3: {
      // ENKAI_3_勧誘キャラ抽選 prefers 恋慕 to 思慕, then falls back to 永琳.
      const draw = createRng(event.seed + event.scheduledStartTick + 3003);
      let sender = 72;
      for (const trait of [TALENT_ID.恋慕, TALENT_ID.思慕]) {
        const candidates = [53, 52, 72, 62].filter(id => event.participants.includes(id) && state.charas[id]?.state.TALENT[trait]);
        if (candidates.length) {
          sender = candidates[draw.int(candidates.length)]!;
          break;
        }
      }
      const local = mapIdOfLocation(state.homeLocation ?? state.master.homeLocation ?? "") === 4;
      lead = nameOf(sender, "永琳") + (local ? "请你喝赏月酒。" : "请你去永远亭喝赏月酒。");
      break;
    }
    case 4: lead = "新谷入仓，又到了收获祭的季节。"; break;
    case 6: lead = nameOf(16, "蕾米莉亚") + "忽然决定要开派对。"; break;
    case 7: {
      const host = event.hosts[({ 653: 0, 647: 1, 650: 2 } as Record<number, number>)[venueRoomId(event.venue)] ?? 0];
      lead = "水獭灵、野狼灵和大鹫灵争着递来邀请函。" + (host ? "这次由" + nameOf(host, "三方代表") + "主持。" : "");
      break;
    }
    case 8: lead = "没有固定住处的人们要办聚会了，听说下雨就取消。"; break;
    case 9: lead = "解决过异变的少女们要聚一聚，遇雨取消。"; break;
    case 10: lead = "据说姐姐们要开会讨论如何维护长女的声誉。" +
      (event.hosts.length ? "这次轮到" + namesFor(state, event.hosts) + "招待大家。" : ""); break;
    case 11: lead = "正邪的信上写着要独自开宴会。没写请你来，倒把时间地点都列得清清楚楚。"; break;
  }
  return lead + template.name + "已安排在" + event.venue + "。";
}

/** Names in an in-progress scene must come from *present* seats, never
 * from the future guest list. The programme owns all pre-existing payoffs. */
function banquetBeatProse(state: GameState, event: BanquetEventInstance, beat: BanquetBeat): string | undefined {
  const base = AUTHORED_PROSE[event.templateId]?.[beat.kind];
  if (beat.kind !== "toast" && beat.kind !== "incident") return base;
  const here = (ids: number[]) => attendingParticipants(state, event, ids);
  const hosts = here(event.hosts);
  const guests = here(event.guests);
  if (beat.kind === "toast") {
    if (event.templateId === 7) {
      // ENKAI_7_懇意キャラ: the shipped || 1 admits all candidates. The
      // leader arm takes precedence if leaders and aides are both seated.
      if (guests.length >= 3) return namesFor(state, guests) + "为了抢你旁边的座位，互相瞪得火花四溅。";
      if (guests.length) return namesFor(state, guests) + "理所当然地坐到了你旁边。";
      if (hosts.length) return namesFor(state, hosts) + (hosts.length >= 3 ? "围着你坐了下来。" : "坐到了你身边。");
    }
    if (event.templateId === 11 && guests.length && hosts.length)
      return namesFor(state, guests) + "也带了杯子来。正邪看了她一眼，仍坚持说这是一人宴会。";
    if (event.templateId === 8 && hosts.length) return namesFor(state, hosts) + "举杯，向平日难得一见的面孔问好。";
    if (base) return base;
    const count = here(event.participants).length;
    const mood = count < 2 ? "恬静" : count >= 8 ? "热闹" : "祥和";
    return (hosts.length ? namesFor(state, hosts) + "举杯致意，" : "") +
      templateForInstance(event).name + "在" + mood + "的气氛中开始了。";
  }
  if (event.templateId === 7 && guests.length && hosts.length)
    return namesFor(state, hosts) + "刚摆好酒盏，" + namesFor(state, guests) + "又为座次争了起来。";
  return base;
}

function applyBeat(state: GameState, instance: BanquetEventInstance, program: BanquetProgram, beat: BanquetBeat, events: ObservationEvent[]): void {
  const template = templateForInstance(instance);
  const attendees = state.master.location === instance.venue ? attendingParticipants(state, instance, beat.participants) : [];
  const names = namesFor(state, attendees);
  const authored = banquetBeatProse(state, instance, beat);
  if (authored) {
    beat.outcome = beat.kind === "incident" ? "tension" : beat.kind === "performance" || beat.kind === "feature" ? "applause" : "warmth";
    program.momentum += beat.kind === "incident" ? -3 : 8;
    if (beat.kind === "social") for (const id of attendees) applyRelationshipDelta(state, id, 10, 5);
    if (beat.kind === "closing") instance.finalScale = Math.max(0, instance.initialScale + program.momentum * 10);
    events.push(narration(state, authored));
    return;
  }
  switch (beat.kind) {
    case "arrival":
      beat.outcome = "warmth";
      program.momentum += 5;
      events.push(narration(state, `${template.name}的宾客陆续到场，席间渐渐热闹起来。`));
      return;
    case "toast":
      beat.outcome = "warmth";
      program.momentum += 8;
      events.push(narration(state, `主持人举杯致意，${template.name}正式开场。`));
      return;
    case "social":
      beat.outcome = "warmth";
      program.momentum += 10;
      for (const id of attendees) applyRelationshipDelta(state, id, 10, 5);
      events.push(narration(state, `${names}围坐交谈，彼此的距离明显拉近了。`));
      return;
    case "performance":
      beat.outcome = "applause";
      program.momentum += 12;
      events.push(narration(state, `${beat.title}赢得一阵掌声，宴会的气氛更加高涨。`));
      return;
    case "incident": {
      const mishap = ((instance.seed + beat.offsetMinutes + instance.templateId) & 1) === 0;
      if (mishap) {
        beat.outcome = "tension";
        program.momentum -= 8;
        for (const id of attendees.slice(0, 2)) applyRelationshipDelta(state, id, -2, -1);
        events.push(narration(state, "席间发生了一个小插曲，短暂的尴尬让谈话停了一拍。"));
      } else {
        beat.outcome = "recovery";
        program.momentum += 3;
        events.push(narration(state, "席间出了点小状况，但众人很快把气氛拉了回来。"));
      }
      return;
    }
    case "feature":
      beat.outcome = "applause";
      program.momentum += 15;
      for (const id of attendees.slice(0, 1)) applyRelationshipDelta(state, id, 8, 3);
      events.push(narration(state, `${beat.title}成为今晚的焦点，宾客们留下了深刻印象。`));
      return;
    case "closing":
      beat.outcome = program.momentum >= 0 ? "warmth" : "recovery";
      instance.finalScale = Math.max(0, instance.initialScale + program.momentum * 10);
      events.push(narration(state, program.momentum >= 0 ? "宴会在一片笑声中收束。" : "宴会带着些许疲惫收束，但总算平稳落幕。"));
      return;
  }
}

function advanceProgram(state: GameState, instance: BanquetEventInstance, events: ObservationEvent[]): void {
  const program = ensureProgram(instance);
  const relative = state.time.tickValue - instance.scheduledStartTick;
  while (program.cursor < program.beats.length) {
    const beat = program.beats[program.cursor]!;
    if (beat.status !== "pending") {
      program.cursor += 1;
      continue;
    }
    if (relative < beat.offsetMinutes || (instance.phase === "preparing" && beat.kind !== "arrival")) break;
    applyBeat(state, instance, program, beat, state.master.location === instance.venue ? events : []);
    beat.status = "completed";
    program.cursor += 1;
  }
}

function skipProgram(instance: BanquetEventInstance): void {
  const program = ensureProgram(instance);
  for (const beat of program.beats) if (beat.status === "pending") beat.status = "skipped";
  program.cursor = program.beats.length;
}

function moveToVenue(slot: GameState["master"], venue: string): void {
  slot.location = venue;
  const roomId = venueRoomId(venue);
  if (roomId > 0) slot.state.CFLAG[CFLAG_LOCATION] = roomId;
}

function restoreOrigin(slot: GameState["master"], instance: BanquetEventInstance): void {
  // Only restore a snapshot when this character actually entered the banquet.
  // A scheduled invitee can be asleep, excluded, or missing when the event is
  // resolved; falling back to home in that case silently teleports them.
  const originLocations = instance.originLocations;
  if (originLocations && Object.prototype.hasOwnProperty.call(originLocations, slot.charaNum)) {
    const origin = originLocations[slot.charaNum];
    if (origin) slot.location = origin;
  }
  const originRoomIds = instance.originRoomIds;
  if (originRoomIds && Object.prototype.hasOwnProperty.call(originRoomIds, slot.charaNum)) {
    const originRoomId = originRoomIds[slot.charaNum];
    if (originRoomId !== undefined) slot.state.CFLAG[CFLAG_LOCATION] = originRoomId;
  }
}

function captureOrigin(instance: BanquetEventInstance, slot: GameState["master"]): void {
  instance.originLocations ??= {};
  instance.originRoomIds ??= {};
  if (!(slot.charaNum in instance.originLocations)) instance.originLocations[slot.charaNum] = slot.location;
  if (!(slot.charaNum in instance.originRoomIds)) instance.originRoomIds[slot.charaNum] = slot.state.CFLAG[CFLAG_LOCATION] ?? 0;
}

function clearBanquetFlags(state: GameState): void {
  if (state.flagStore[FLAG_BANQUET_TEMPLATE] === 1) state.flagStore[FLAG_ID.宴会差し入れ] = 0;
  for (const id of BANQUET_MIRROR_FLAGS) state.flagStore[id] = 0;
}

function releaseWorker(state: GameState, event: BanquetEventInstance, id: number): void {
  const slot = state.charas[id];
  if (!slot) return;
  const f = slot.state.CFLAG;
  if (![JOB_PREPARE, JOB_PARTICIPATE, JOB_CLEANUP, JOB_PASSED_OUT].includes(f[CFLAG_JOB] ?? 0)) return;
  f[CFLAG_JOB] = f[CFLAG_WORKPLACE] = f[CFLAG_ACTION] = 0;
  slot.state.BASE[BASE_WORK] = slot.state.MAXBASE[BASE_WORK] = 0;
  if (!f[CFLAG_ID.睡眠] && !f[CFLAG_ID.同行] && slot.location === event.venue) {
    restoreOrigin(slot, event);
    recordAgentDailyLocationVisit(state, id, slot.location);
  }
}

function clearParticipantState(state: GameState, event: BanquetEventInstance): void {
  for (const id of new Set([...event.participants, ...event.hosts])) {
    const slot = state.charas[id];
    if (!slot || !(id in (event.originLocations ?? {}))) continue;
    releaseWorker(state, event, id);
    slot.state.CFLAG[CFLAG_BANQUET] = 0;
  }
}

export function abstainsAtBanquet(slot: GameState["master"]): boolean {
  return slot.state.TALENT[TALENT_ID.酒耐性] === -2 || slot.state.CFLAG[CFLAG_ID.妊娠自覚状態] === 1;
}

/** ENKAI_SANKA. One stable RAND:500 per guest, even after a load or a late arrival. */
function guestWork(event: BanquetEventInstance, slot: GameState["master"]): number {
  const tolerance = slot.state.TALENT[TALENT_ID.酒耐性] ?? 0;
  const base = tolerance === 3 ? event.initialScale : Math.min(7200, event.initialScale);
  const extra = (Math.imul(event.seed ^ event.scheduledStartTick ^ slot.charaNum, 2654435761) >>> 0) % 500;
  const factor = tolerance === -1 ? .75 : tolerance === 1 ? 1.25 : tolerance === 2 ? 1.5 : tolerance === 3 ? 2 : 1;
  return Math.floor((base + extra) * factor);
}

function assignWorker(state: GameState, event: BanquetEventInstance, id: number, job: number, work: number, max: number): void {
  const slot = state.charas[id]!;
  const f = slot.state.CFLAG;
  captureOrigin(event, slot);
  f[CFLAG_WORKPLACE] = venueRoomId(event.venue);
  f[CFLAG_JOB] = job;
  f[CFLAG_ACTION] = 5;
  slot.state.BASE[BASE_WORK] = work;
  slot.state.MAXBASE[BASE_WORK] = max;
  f[CFLAG_BANQUET] = 0;
  if (f[CFLAG_ID.睡眠]) return;
  moveToVenue(slot, event.venue);
  recordAgentDailyLocationVisit(state, id, slot.location);
  f[CFLAG_BANQUET] = event.hosts.includes(id) ? 2 : 1;
}

function hostWork(state: GameState, event: BanquetEventInstance, minutes: number): void {
  const prep = event.phase === "preparing";
  const job = prep ? JOB_PREPARE : JOB_CLEANUP;
  const max = prep ? Math.min(Math.floor(event.initialScale / 3), 2400) : Math.min(Math.floor(event.initialScale / 6), 1200);
  for (const id of event.hosts) {
    const slot = state.charas[id];
    if (!slot || slot.state.CFLAG[CFLAG_ID.同行]) {
      if (slot) releaseWorker(state, event, id);
      if (!prep) event.cleanupRemaining[id] = 0;
      continue;
    }
    if (slot.state.CFLAG[CFLAG_JOB] === JOB_PASSED_OUT) continue;
    // COM304 writes the worker's actual gauge. Never reset that progress
    // when a later clock pass refreshes the host assignment.
    const assigned = slot.state.CFLAG[CFLAG_JOB] === job;
    let work = prep ? max : event.cleanupRemaining[id] ?? 0;
    if (assigned) work = Math.min(work, slot.state.BASE[BASE_WORK] ?? work);
    if (!slot.state.CFLAG[CFLAG_ID.睡眠]) work = Math.max(0, work - minutes * 10);
    if (!prep) event.cleanupRemaining[id] = work;
    if (!assigned || slot.state.CFLAG[CFLAG_ID.睡眠] || !slot.state.CFLAG[CFLAG_BANQUET]) {
      assignWorker(state, event, id, job, work, max);
    } else slot.state.BASE[BASE_WORK] = work;
  }
}

function startParticipants(state: GameState, event: BanquetEventInstance): void {
  for (const id of event.participants) {
    const slot = state.charas[id];
    if (!slot || slot.state.CFLAG[CFLAG_ID.同行]) {
      event.workRemaining[id] = 0;
      continue;
    }
    const work = event.workRemaining[id] === event.initialScale ? guestWork(event, slot) : event.workRemaining[id] ?? 0;
    event.workRemaining[id] = work;
    assignWorker(state, event, id, JOB_PARTICIPATE, work, work);
    if (!slot.state.CFLAG[CFLAG_ID.睡眠]) recordDateBanquetSignal(state, id, `宴会开始 #${event.templateId}`);
  }
}

/** Called after the normal alcohol authority updates TCVAR, and on clock
 * jumps that start with a guest already drunk. Do not consume another roll. */
export function markBanquetPassOut(state: GameState, id: number): boolean {
  const slot = state.charas[id];
  if (!slot || slot.state.CFLAG[CFLAG_JOB] !== JOB_PARTICIPATE || !slot.state.TCVAR[TCVAR_ID.泥酔]) return false;
  const event = state.worldEvents?.find(e => e.kind === "banquet" && e.phase === "active" && e.participants.includes(id));
  if (event?.kind !== "banquet" || slot.location !== event.venue || slot.state.CFLAG[CFLAG_ID.睡眠]) return false;
  event.workRemaining[id] = 0;
  slot.state.CFLAG[CFLAG_JOB] = JOB_PASSED_OUT;
  slot.state.CFLAG[CFLAG_BANQUET] = 3;
  slot.state.BASE[BASE_WORK] = 0;
  state.flagStore[FLAG_BANQUET_COUNT] = attendingParticipants(state, event, event.participants).length;
  return true;
}

export function recoverBanquetGuest(state: GameState, id: number): void {
  const slot = state.charas[id];
  if (slot?.state.CFLAG[CFLAG_JOB] !== JOB_PASSED_OUT || slot.state.TCVAR[TCVAR_ID.泥酔]) return;
  const event = state.worldEvents?.find(e => e.kind === "banquet" &&
    (e.phase === "active" || e.phase === "cleanup") && e.participants.includes(id));
  if (event?.kind !== "banquet") return;
  releaseWorker(state, event, id);
  if (event.phase === "cleanup" && event.hosts.includes(id)) hostWork(state, event, 0);
}

export function weatherSensitive(instance: BanquetEventInstance): boolean {
  if (instance.templateId === 11) return instance.venue !== room(733);
  return !!templateForInstance(instance).requiresSunny;
}

export function scheduleFlags(state: GameState, instance: BanquetEventInstance): void {
  state.flagStore[FLAG_BANQUET_TEMPLATE] = instance.templateId;
  state.flagStore[FLAG_BANQUET_SCALE] = instance.initialScale;
  state.flagStore[FLAG_BANQUET_VENUE] = venueRoomId(instance.venue);
  state.flagStore[FLAG_BANQUET_START_TIME] = instance.scheduledStartTick % 1440;
  state.flagStore[FLAG_BANQUET_START_DAY] = Math.floor(instance.scheduledStartTick / 1440);
  state.flagStore[FLAG_BANQUET_COUNT] = instance.phase === "active"
    ? attendingParticipants(state, instance, instance.participants).length
    : instance.phase === "cleanup" || instance.phase === "closing" ? 0 : instance.participants.length;
  state.flagStore[FLAG_BANQUET_BAD_WEATHER] = Number(weatherSensitive(instance));
  state.flagStore[FLAG_BANQUET_END_DAY] = Math.floor(instance.forcedEndTick / 1440);
  state.flagStore[FLAG_BANQUET_END_TIME] = instance.forcedEndTick % 1440;
}

/** Only the upcoming ENKAI_1 can receive Reimu's ten-bottle delivery. */
export function pendingShrineBanquet(state: Readonly<GameState>): BanquetEventInstance | undefined {
  if (state.flagStore[FLAG_ID.宴会差し入れ]) return undefined;
  return state.worldEvents?.find((event): event is BanquetEventInstance =>
    event.kind === "banquet" && event.templateId === 1 &&
    (event.phase === "scheduled" || event.phase === "preparing") &&
    state.time.tickValue < event.scheduledStartTick);
}

function cleanupMinutes(work: number): number {
  return clampInt(Math.ceil(work / 10), 15, 240);
}

/** ENKAI_1_パラメータ補正. Materialize at handover so saving or replaying
 * the preparation phase cannot roll again. The advertised start stays fixed. */
export function supplyShrineBanquet(
  state: GameState, alcohol: number, rng: Pick<Rng, "int">,
): number | undefined {
  const event = pendingShrineBanquet(state);
  if (!event) return undefined;
  const bonus = rng.int([51, 56, 59].includes(alcohol) ? 1000 : 2000);
  const scale = event.initialScale + bonus;
  const cleanup = Math.min(Math.floor(scale / 6), 1200);
  const previous = ensureProgram(event);
  // ENKAI_ENTRY first adjusts the scale, then tests each invitee once.
  // Older saves lack the original draws: preserve their advertised roster.
  if (allowOriginalEffects(state) && event.initialScale < 2500 && scale >= 2500 && event.additionalInvitees) {
    const extra = event.additionalInvitees.filter(id => allowed(state, id) && !event.excluded.includes(id)
      && id !== 97 && !state.charas[id]?.callName?.includes("正邪"));
    event.participants = [...new Set([...event.participants, ...extra])].sort((a, b) => a - b);
  }
  delete event.additionalInvitees;
  const program = buildBanquetProgram(templateForInstance(event), event.participants, event.hosts, event.guests, scale);
  // Arrival may already have fired before the player handed over the wine.
  program.cursor = previous.cursor;
  program.momentum = previous.momentum;
  for (let i = 0; i < previous.cursor; i++) program.beats[i] = previous.beats[i]!;
  event.program = program;
  event.initialScale = event.finalScale = scale;
  event.forcedEndTick = event.scheduledStartTick + program.activeDurationMinutes + cleanupMinutes(cleanup);
  for (const id of event.participants) event.workRemaining[id] = scale;
  for (const id of event.hosts) event.cleanupRemaining[id] = cleanup;
  state.flagStore[FLAG_ID.宴会差し入れ] = alcohol;
  scheduleFlags(state, event);
  return bonus;
}

// ENKAI_*_開始日 returns either a countdown to a festival or a relative delay.
function banquetDelay(id: number, date: number): number {
  switch (id) {
    case 2: return 31 - date;
    case 3: return 15 - date;
    case 4: return 27 - date;
    case 7: return 4;
    case 8:
    case 9:
    case 10: return 3;
    case 11: return 2;
    default: return 1;
  }
}

export function scheduleBanquet(state: GameState, rng: Rng): BanquetResult {
  const next = cloneGameState(state);
  // Upstream only evaluates a new banquet while the global event flag is
  // clear. Keep already scheduled/active instances instead of replacing a
  // long event when a day-end hook happens to run again.
  if ((next.worldEvents ?? []).some((event) => event.kind === "banquet" && !["resolved", "cancelled"].includes(event.phase))) {
    return { state: next, events: [], diagnostics: [] };
  }
  const template = chooseBanquetTemplate(next, rng);
  if (!template) return { state: next, events: [], diagnostics: [] };
  const venue = venueFor(next, template, rng);
  const scale = typeof template.scale === "function" ? template.scale(rng) : template.scale;
  const selection = participantsFor(next, template, venue, scale, rng);
  if (selection.diagnostics.length > 0) return { state: next, events: [], diagnostics: selection.diagnostics };
  const date = next.time.date ?? 1;
  const dayOffset = banquetDelay(template.id, date);
  // `tickValue` is the canonical elapsed-time source.  `dayIndex` can lag
  // after imported saves, which would schedule a banquet in the past and
  // make its first command phase visible too early.
  const currentDay = Math.floor(next.time.tickValue / 1440);
  const startDay = currentDay + Math.max(0, dayOffset);
  const startMinute = template.id === 1 ? 1360 - Math.floor(scale / 10) : template.id === 7 ? 1100 + rng.int(41) : template.startHour * 60;
  const startTick = startDay * 1440 + startMinute;
  const program = buildBanquetProgram(template, selection.participants, selection.hosts, selection.guests, scale);
  const cleanupWork = Math.min(Math.floor(scale / 6), 1200);
  const cleanupDuration = cleanupMinutes(cleanupWork);
  const instance: BanquetEventInstance = {
    kind: "banquet", id: `banquet-${startDay}-${template.id}`, templateId: template.id,
    seed: next.time.tickValue, venue, scheduledStartTick: startTick,
    forcedEndTick: startTick + program.activeDurationMinutes + cleanupDuration,
    phase: "scheduled", participants: selection.participants,
    hosts: selection.hosts, guests: selection.guests, excluded: selection.excluded,
    ...(selection.additionalInvitees && { additionalInvitees: selection.additionalInvitees }),
    workRemaining: Object.fromEntries(selection.participants.map((id) => [id, Math.max(0, scale)])),
    cleanupRemaining: Object.fromEntries(selection.hosts.map((id) => [id, cleanupWork])),
    initialScale: scale, finalScale: scale, program,
    // Capture lazily immediately before a character first enters a banquet.
    // The event is often scheduled days ahead, so a schedule-time snapshot
    // can restore a stale location after ordinary movement in the meantime.
    originLocations: {},
    originRoomIds: {},
  };
  if (template.id === 1) next.flagStore[FLAG_ID.宴会差し入れ] = 0;
  scheduleFlags(next, instance);
  next.worldEvents = [...(next.worldEvents ?? []).filter((event) => event.kind !== "banquet" || event.phase === "resolved" || event.phase === "cancelled"), instance];
  consumeEventRanking(next, banquetOpportunitySet(next));
  return { state: next, events: [narration(next, invitation(next, instance))], diagnostics: [], instance };
}

export function advanceBanquets(state: GameState, elapsedMinutes = 1): BanquetResult {
  const next = cloneGameState(state);
  const events: ObservationEvent[] = [];
  const elapsed = Math.max(0, Math.trunc(elapsedMinutes));
  let clearedVenue: string | undefined;
  for (const instance of next.worldEvents ?? []) {
    if (instance.kind !== "banquet" || ["resolved", "cancelled"].includes(instance.phase)) continue;
    const tick = next.time.tickValue;
    const previous = tick - elapsed;
    const venueWeather = getWeatherState(next).gensokyoWeatherSystem[regionIdOfLocation(instance.venue)] ?? 0;
    const starting = (instance.phase === "scheduled" || instance.phase === "preparing") && tick >= instance.scheduledStartTick;
    if ((instance.phase === "active" || starting) && weatherSensitive(instance) && venueWeather >= 4) {
      const tenshi = findNamed(next, "天子");
      const slot = tenshi && next.charas[tenshi];
      const attending = slot && !slot.state.CFLAG[CFLAG_ID.睡眠] && !slot.state.CFLAG[CFLAG_ID.同行]
        && allowed(next, slot.charaNum) && instance.participants.includes(slot.charaNum)
        && (starting || attendingParticipants(next, instance, [slot.charaNum]).length > 0);
      if (attending && allowOriginalEffects(next) && clearBanquetWeather(next, instance.venue)) {
        clearedVenue = instance.venue;
        events.push(narration(next, "眼看宴会就要被坏天气搅散，天子让会场上空放晴了。"));
      } else {
        instance.phase = "cancelled";
        skipProgram(instance);
        clearBanquetFlags(next);
        clearParticipantState(next, instance);
        events.push(narration(next, "恶劣天气使宴会中止了。"));
        continue;
      }
    }
    const program = ensureProgram(instance);
    const preparationStart = instance.scheduledStartTick - Math.floor(instance.initialScale / 30) - 15;
    if (instance.phase === "scheduled" && tick >= preparationStart) {
      instance.phase = "preparing";
    }
    if (instance.phase === "preparing") {
      hostWork(next, instance, Math.max(0, Math.min(tick, instance.scheduledStartTick) - Math.max(previous, preparationStart)));
      advanceProgram(next, instance, events);
      if (tick < instance.scheduledStartTick) continue;
      instance.phase = "active";
      startParticipants(next, instance);
    }
    const closingTick = instance.scheduledStartTick + program.activeDurationMinutes;
    let cleanupMinutes = elapsed;
    if (instance.phase === "active") {
      const minutes = Math.max(0, Math.min(tick, closingTick) - Math.max(previous, instance.scheduledStartTick));
      for (const id of instance.participants) {
        const slot = next.charas[id];
        if (!slot) continue;
        const f = slot.state.CFLAG;
        if (f[CFLAG_ID.同行]) {
          releaseWorker(next, instance, id);
          instance.workRemaining[id] = 0;
          continue;
        }
        if (f[CFLAG_ID.睡眠] || f[CFLAG_JOB] !== JOB_PARTICIPATE || f[CFLAG_ACTION] !== 5) continue;
        if (!f[CFLAG_BANQUET]) {
          f[CFLAG_BANQUET] = instance.hosts.includes(id) ? 2 : 1;
          recordDateBanquetSignal(next, id, `宴会开始 #${instance.templateId}`);
        }
        if (slot.location !== instance.venue || markBanquetPassOut(next, id)) continue;
        const remaining = Math.max(0, (instance.workRemaining[id] ?? 0) - minutes * 10);
        instance.workRemaining[id] = slot.state.BASE[BASE_WORK] = remaining;
        if (!remaining && !instance.hosts.includes(id)) {
          f[CFLAG_BANQUET] = abstainsAtBanquet(slot) ? 4 : 3;
          releaseWorker(next, instance, id);
          if (next.master.location === instance.venue) events.push(narration(next, `${slot.callName ?? "宾客"}玩得尽兴，先行离席了。`));
        }
      }
      advanceProgram(next, instance, events);
      next.flagStore[FLAG_BANQUET_COUNT] = attendingParticipants(next, instance, instance.participants).length;
      if (tick >= closingTick || (instance.participants.length > 0 && Object.values(instance.workRemaining).every(work => work <= 0))) {
        if (tick < closingTick) skipProgram(instance);
        next.flagStore[FLAG_BANQUET_COUNT] = 0;
        instance.phase = "cleanup";
        cleanupMinutes = Math.max(0, tick - Math.max(previous, closingTick));
        for (const id of instance.participants) {
          const guest = next.charas[id];
          if (!instance.hosts.includes(id) && guest?.state.CFLAG[CFLAG_JOB] === JOB_PARTICIPATE) {
            releaseWorker(next, instance, id);
            guest.state.CFLAG[CFLAG_BANQUET] = 0;
          }
        }
      }
    }
    if (instance.phase === "cleanup") {
      hostWork(next, instance, cleanupMinutes);
      if (Object.values(instance.cleanupRemaining).every(work => work <= 0) || tick >= instance.forcedEndTick) instance.phase = "closing";
    }
    if (instance.phase === "closing") {
      advanceProgram(next, instance, events);
      const cleanupDone = Object.values(instance.cleanupRemaining).every((work) => work <= 0);
      if (tick >= instance.forcedEndTick || cleanupDone) {
        instance.phase = "resolved";
        clearBanquetFlags(next);
        const dirt = next.yogore?.[instance.venue] ?? 0;
        if (dirt < 300) {
          next.yogore ??= {};
          next.yogore[instance.venue] = dirt + 1000;
        }
        clearParticipantState(next, instance);
        if (next.master.location === instance.venue) events.push(narration(next, cleanupDone ? "宴会结束了，场地也收拾妥当。" : "夜已深，宴会散场了。"));
      }
    }
  }
  return { state: next, events, diagnostics: [], ...(clearedVenue && { clearedVenue }) };
}

function replaceNumericRecord(target: Record<number, number>, source: Record<number, number>): void {
  for (const key of Object.keys(target)) delete target[Number(key)];
  Object.assign(target, source);
}

/**
 * Commit the banquet-owned part of a cloned result while preserving the
 * caller's GameState and time object.  This is shared by day-end scheduling
 * and the clock path; copying only the owned mirrors prevents stale clones
 * from silently dropping unrelated state changes.
 */
export function applyBanquetStateProjection(target: GameState, source: GameState): void {
  target.worldEvents = source.worldEvents;
  // Scheduling consumes the accepted event ranking in the clone as well as
  // creating the world event; commit that owner-side mutation at day end.
  target.acceptedEventRankings = source.acceptedEventRankings;
  for (const id of [...BANQUET_MIRROR_FLAGS, FLAG_ID.宴会差し入れ]) {
    const value = source.flagStore[id];
    if (value === undefined) delete target.flagStore[id];
    else target.flagStore[id] = value;
  }
  if (source.yogore) {
    target.yogore ??= {};
    for (const key of Object.keys(target.yogore)) delete target.yogore[key];
    Object.assign(target.yogore, source.yogore);
  }
  const ids = new Set<number>();
  for (const event of source.worldEvents ?? []) {
    if (event.kind === "banquet") for (const id of [...event.participants, ...event.hosts]) ids.add(id);
  }
  for (const id of ids) {
    const projected = source.charas[id];
    const current = target.charas[id];
    if (!projected || !current) continue;
    current.location = projected.location;
    replaceNumericRecord(current.state.CFLAG, projected.state.CFLAG);
    replaceNumericRecord(current.state.BASE, projected.state.BASE);
    replaceNumericRecord(current.state.MAXBASE, projected.state.MAXBASE);
  }
}

/** Apply banquet changes without replacing the caller's GameState object. */
export function advanceBanquetsInPlace(state: GameState, elapsedMinutes = 1): BanquetResult {
  // Ordinary commands also advance this hook. With no live banquet there is
  // nothing to project, so avoid copying the complete save and event history.
  if (!(state.worldEvents ?? []).some((event) =>
    event.kind === "banquet" && event.phase !== "resolved" && event.phase !== "cancelled",
  )) {
    return { state, events: [], diagnostics: [] };
  }
  const result = advanceBanquets(state, elapsedMinutes);
  applyBanquetStateProjection(state, result.state);
  if (result.clearedVenue) clearBanquetWeather(state, result.clearedVenue);
  return { ...result, state };
}
