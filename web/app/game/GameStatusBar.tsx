/**
 * The top band owns world information, time controls and the story badge.
 * TextGameInfoPanel owns character details in the left column.
 */

import { useState, type ReactNode } from "react";
import {
  getNamedStat,
  getRelationStat,
  getFortune,
  getPalamStat,
  getCleanlinessLabel,
  getBattleAbilityDisplay,
  getHudActionHints,
  getHudWorkInfo,
  getHBodyStats,
  isHMode,
  palamLvBar,
  NAMED_STAT_KEYS,
  PALAM_STAT_KEYS,
  weekdayLabelZh,
  seasonOf,
  dateOf,
  monthName,
  isTimeStopped,
} from "../../../modernization/runtime";
import { selectPresentCharas } from "../../../modernization/runtime/scene/presence.js";
import type { NarrativeDirectorView } from "../ai/narrative-status.js";
import { nemuke } from "../../../modernization/runtime/state/nemuke.js";
import { situationTags, type SituationTag } from "../../../modernization/runtime/state/situation.js";
import { alcoholFace } from "../../../modernization/runtime/state/alcohol.js";
import type { CharaSlot, GameState } from "../../../modernization/runtime/state/index.js";
import { describeClothing } from "../../../modernization/runtime/state/clothing.js";
import { isEquipped, readTequip } from "../../../modernization/runtime/state/tequip.js";
import { buildTalentCategories } from "../../../modernization/runtime/state/talent-categories.js";
import { TEQUIP_ID, TCVAR_ID, TALENT_ID } from "../../../modernization/runtime/state/settlement.js";
import {
  formatTemperature,
  temperatureColor,
  currentTimezone,
  timezoneName,
} from "../../../modernization/runtime/state/weather.js";
import { getCurrentTemperature } from "../../../modernization/runtime/weather/temperature.js";
import {
  currentRegionWeather,
  formatRegionRainbow,
  formatRegionWeather,
  formatRegionWind,
} from "../../../modernization/runtime/weather/region-override.js";
import { weatherStatusShow } from "../../../modernization/runtime/weather/display.js";
import { itemCount } from "../../../modernization/runtime/state/items.js";
import { FLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { ITEM_FOLDING_UMBRELLA } from "../../../modernization/runtime/weather/umbrella.js";
import CharacterFace from "./CharacterFace.js";
import PortraitVariantPicker from "./PortraitVariantPicker.js";
import { AsciiBar, AsciiNumber, StatMeter } from "./ascii/AsciiEffects.js";

export interface GameStatusBarProps {
  state: GameState;
  target?: number;
  /** The dedicated H surface renders the same summary in its own status column. */
  showHSessionStatus?: boolean;
  /** Release 時間停止 (issue COM999). The time-stop control lives here at the
   *  top of the screen, beside the TSP bar — NOT in the Act_COM / Ex_COM
   *  command rows. */
  onReleaseTimeStop?: () => void;
  /** Enter 時間停止 (issue COM355). The button sits to the RIGHT of the TSP
   *  bar; while time is stopped it swaps to the 解除时停 (release) button.
   *  The resolver still runs @COM_ABLE355 gates (TSP>0, 気力>0, etc.). */
  onTimeStop?: () => void;
  /** The story currently worth the player's attention, if any. The bar renders
   *  nothing for it when this is absent, so the shell keeps ownership of the
   *  narrative state and only hands over a display shape. */
  narrativePursuit?: NarrativePursuitSummary | null;
  /** What the L3 director is doing right now (authoring / window open / …),
   *  derived by `narrative-status.ts`. Shown as an extra panel line so the
   *  player can tell "waiting for you" apart from "nothing is happening". */
  narrativeDirector?: NarrativeDirectorView | null;
  narrativePanelOpen?: boolean;
  /** Toggle for the story panel. Without it the badge renders inert, which is
   *  what a read-only render (tests, previews) wants. */
  onToggleNarrativePanel?: () => void;
}

/** What the story badge shows while collapsed, and what the panel shows once
 *  opened. `state` drives the marker so a story the player can walk into right
 *  now is distinguishable from one already running, or one already missed. */
export interface NarrativePursuitSummary {
  id: string;
  hint: string;
  state: "waiting" | "active" | "missed";
  /** How many stories are being tracked; shown as a count when > 1. */
  count: number;
}

/** Format a location string for display.
 *  "神社:参道" → "博麗神社 · 参道"
 *  "人間之里" → "人間之里"
 *
 *  Exported so the story panel the shell feeds into this bar spells locations
 *  the same way the location line does. */
export function fmtLocation(loc: string): string {
  const idx = loc.indexOf(":");
  if (idx < 0) return loc;
  const area = loc.slice(0, idx);
  const room = loc.slice(idx + 1);
  const areaNames: Record<string, string> = { 神社: "博麗神社" };
  return `${areaNames[area] ?? area} · ${room}`;
}

/** Render one chara's 体力/気力/TSP/精力 bar row, labelled by who it is. */
function StatBars(props: {
  who: string;
  state: GameState["master"]["state"];
  keys: ReadonlyArray<string>;
  /** Optional testid suffix so two bar rows for the same chara (e.g. the
   *  always-on top TSP bar + the full Status dropdown row) don't collide. */
  testidSuffix?: string;
  sidebar?: boolean;
}) {
  const testid = `status-bars-${props.who}${props.testidSuffix ? `-${props.testidSuffix}` : ""}`;
  return (
    <div className="status-bar__bars" data-testid={testid}>
      {props.testidSuffix || props.sidebar ? null : <span className="status-bar__who">{props.who}</span>}
      {props.keys.map(label => (
        <StatMeter key={`${props.who}:${label}`} label={label} {...getNamedStat(props.state, label)}
          cells={label === "TSP" ? 10 : 20} />
      ))}
    </div>
  );
}

/** Parity QA P-31 — the focused target's relational stats (好感度/信頼度 as
 *  counters, 情緒/理性 as ★ ratings out of their MAXBASE cap). eraTW shows
 *  these on the status line; the data is already modeled, this just surfaces it. */
function RelationStats(props: { who: string; state: GameState["master"]["state"]; showWho?: boolean; children?: ReactNode }) {
  const favor = getRelationStat(props.state, "好感度");
  const trust = getRelationStat(props.state, "信頼度");
  const joucho = getRelationStat(props.state, "情緒");
  const risei = getRelationStat(props.state, "理性");
  const fury = getRelationStat(props.state, "憤怒");
  // A 0..5 rating, faithful to @INFO_EMOTION's gauge model: the tier is the
  // ABSOLUTE value/200 (not a ratio of the cap) — 理性 (rationality) floors at
  // 1★ and is full when calm, while 情緒 (stirring) and 憤怒 (anger) sit empty
  // when calm. Upstream caps 情緒 at 1500 for every character, so tier 5
  // saturates at 1000 while the at-cap (upstream pink) marker needs 1500.
  // Render each glyph as its own span so the filled portions can carry the
  // intended color without recoloring the whole relation line.
  const rate = (
    s: { value: number; max: number },
    filled: string,
    empty: string,
    tone: "risei" | "joucho" | "fury",
  ): ReactNode => {
    if (s.max <= 0) return "—";
    const n = tone === "risei"
      ? Math.max(1, Math.min(5, Math.trunc(s.value / 200)))
      : Math.max(0, Math.min(5, Math.trunc(s.value / 200)));
    const atCap = s.value >= s.max;
    return (
      <span
        className={`status-bar__gauge status-bar__gauge--${tone}${atCap ? " status-bar__gauge--full" : ""}`}
        aria-label={`${n}/5`}
        title={atCap ? "MAX" : undefined}
      >
        {Array.from({ length: 5 }, (_, i) => (
          <span
            key={i}
            className={
              "status-bar__gauge-symbol" +
              (i < n ? " status-bar__gauge-symbol--filled" : " status-bar__gauge-symbol--empty")
            }
            aria-hidden="true"
          >
            {i < n ? filled : empty}
          </span>
        ))}
      </span>
    );
  };
  return (
    <div className="status-bar__relation" data-testid="status-relation">
      {props.showWho !== false && <span className="status-bar__who">{props.who}</span>}
      <span className="status-bar__rel status-bar__rel--favor"><AsciiNumber key={props.who} value={favor.value} prefix="好感度 " /></span>
      <span className="status-bar__rel status-bar__rel--trust"><AsciiNumber key={props.who} value={trust.value} prefix="信頼度 " /></span>
      <span className="status-bar__rel" data-testid="rel-risei">理性 {rate(risei, "★", "☆", "risei")}</span>
      <span className="status-bar__rel" data-testid="rel-joucho">情緒 {rate(joucho, "♥", "♡", "joucho")}</span>
      <span className="status-bar__rel status-bar__rel--fury" data-testid="rel-fury">憤怒 {rate(fury, "!", "!", "fury")}</span>
      {props.children}
    </div>
  );
}

/** H 阶段 per-target 身体状态 — 对齐原版 `@INFO_STATUS` 的精液/充填/生理行
 *  (INFO.ERB:2138-2141 膣内/肛内精液量, CYCLE.ERB 生理判別, Look.ERB 充填率)。
 *  只读 `getHBodyStats` 返回的 namespace-free 对象，不直接碰命名空间。 */
const H_CHIBURI_KEYS = ["Ｃ", "Ｖ", "Ａ", "Ｂ", "Ｍ"] as const;

function HBodyStats(props: { who: string; state: GameState["master"]["state"]; showWho?: boolean }) {
  const s = getHBodyStats(props.state);
  const ejaculateRatio = s.ejaculateMax > 0
    ? Math.max(0, Math.min(1, s.ejaculate / s.ejaculateMax))
    : 0;
  const desireRatio = Math.max(0, Math.min(1, s.frustration / 1000));
  const desireColor = `rgb(${Math.round(240 + 15 * desireRatio)}, ${Math.round(190 - 102 * desireRatio)}, ${Math.round(211 - 29 * desireRatio)})`;
  const semenLines: string[] = [];
  if (s.vaginalSemen > 0) semenLines.push(`膣内精液量:${s.vaginalSemen}`);
  if (s.analSemen > 0) semenLines.push(`肛内精液量:${s.analSemen}`);
  if (s.uterineSemen > 0) semenLines.push(`子宮精液量:${s.uterineSemen}`);
  const fillLines: string[] = [];
  if (s.fillV !== null) fillLines.push(`V ${s.fillV}%`);
  if (s.fillA !== null) fillLines.push(`A ${s.fillA}%`);
  const chiburiLines = H_CHIBURI_KEYS
    .filter((k) => s.chiburi[k] > 0)
    .map((k) => `${k}${s.chiburi[k]}`);
  return (
    <div className="status-bar__hbody" data-testid="status-hbody" data-who={props.who}>
      {props.showWho !== false && <span className="status-bar__who">{props.who}</span>}
      <span className="status-bar__hbody-line" data-testid="hbody-estrus">
        生理：{s.estrusLabel}
      </span>
      {semenLines.length > 0 && (
        <span className="status-bar__hbody-line" data-testid="hbody-semen">
          {semenLines.join("　")}
        </span>
      )}
      {fillLines.length > 0 && (
        <span className="status-bar__hbody-line" data-testid="hbody-fill">
          充填率：{fillLines.join("　")}
        </span>
      )}
      <span className="status-bar__hbody-line" data-testid="hbody-erection">
        勃起：{s.erectionLabel}（{s.erection}）
      </span>
      {s.hasPenis && (
        <span className="status-bar__hbody-line" data-testid="hbody-ejaculate">
          射精：{s.ejaculate}/{s.ejaculateMax}
          {s.aboutToEjaculate ? " [要去了！]" : ""}
          <span className="status-bar__inline-gauge" data-testid="hbody-ejaculate-gauge"
            style={{ color: s.aboutToEjaculate ? "#ff5577" : "#be7fe5" }}>
            <AsciiBar fill01={ejaculateRatio} cells={10} segmented />
          </span>
        </span>
      )}
      <span
        className="status-bar__hbody-line"
        data-testid="hbody-frustration"
        data-desire-high={desireRatio >= 0.9 ? "true" : undefined}
        style={{
          color: desireColor,
          textShadow: `0 0 ${Math.round(2 + desireRatio * 8)}px rgba(255, 92, 178, ${0.15 + desireRatio * 0.5})`,
        }}
      >
        欲求：{Math.trunc(s.frustration / 10)}%
      </span>
      {s.afterglowLabel && (
        <span className="status-bar__hbody-line" data-testid="hbody-afterglow">
          高潮余韵：{s.afterglowLabel}
        </span>
      )}
      {chiburiLines.length > 0 && (
        <span className="status-bar__hbody-line" data-testid="hbody-chiburi">
          寸止：{chiburiLines.join("　")}
        </span>
      )}
    </div>
  );
}

/** Param section — 欲情 / 恭順 etc. only, faithful to eraTW's
 *  `SHOW_INFO_PALAM` (rendered under INFO_STATUS, only when TARGET is
 *  set). The ~20 ABL 能力 gauges are NOT shown here — eraTW keeps them
 *  on a separate 能力 display screen, not on the main status bar. */
function ActionHints(props: { hints: ReturnType<typeof getHudActionHints> }) {
  const items: string[] = [];
  if (props.hints.canEatMeal) items.push("可吃饭");
  if (props.hints.canEatDessert) items.push("可吃点心");
  if (props.hints.timeStop === "active") items.push("时间停止中");
  else if (props.hints.timeStop === "available") items.push("时间停止可");
  if (props.hints.hypnosisAvailable) items.push("催眠发动可");
  if (items.length === 0) return null;
  return (
    <span className="status-bar__hints" data-testid="status-bar-hints">
      {items.map((item) => (
        <span key={item} className="status-bar__hint">
          &lt;{item}&gt;
        </span>
      ))}
    </span>
  );
}

function WorkInfoLine(props: {
  face: ReactNode;
  onOpenCharaInfo?: (charaNum: number) => void;
  slot: CharaSlot;
  targetName: string;
  work: ReturnType<typeof getHudWorkInfo>;
  battleAbility: string;
}) {
  const tags = buildTalentCategories(props.slot).flatMap(row => row.tags);
  const bond = [TALENT_ID.恋人, TALENT_ID.恋慕, TALENT_ID.思慕]
    .map(id => tags.find(tag => tag.id === id)?.name).find(Boolean);
  const role = tags.find(tag => tag.id === TALENT_ID.追加種族)?.name;
  const fullName = props.slot.name?.trim() || props.targetName;
  const subtitle = [
    fullName.includes(props.targetName) ? null : props.targetName,
    bond && `♥ ${bond}`,
    role,
  ].filter(Boolean).join("　·　");
  const workText = props.work
    ? [props.work.kind, props.work.day, props.work.hours].filter(Boolean).join(" ")
    : "—";
  return (
    <div className="status-bar__workline" data-testid="status-bar-workline">
      <div className="text-game-info__identity">
        {props.onOpenCharaInfo ? (
          <button type="button" className="text-game-info__face" data-testid="status-bar-ability-show"
            title={`查看${fullName}的能力`} aria-label={`查看${fullName}的能力`} aria-haspopup="dialog"
            onClick={() => props.onOpenCharaInfo?.(props.slot.charaNum)}>
            {props.face}
          </button>
        ) : <span className="text-game-info__face" aria-hidden="true">{props.face}</span>}
        <div>
          <span className="status-bar__work-target">{fullName}</span>
          {subtitle && <span className="text-game-info__subtitle">{subtitle}</span>}
        </div>
        {props.work?.active && <span className="status-bar__work-active">工作中</span>}
      </div>
      <div className="text-game-info__work"><span>工作情报：</span><span>{workText}</span></div>
      <div className="text-game-info__work">
        <span>工作地点：<b>{props.work?.place ?? "—"}</b></span>
        <span>战斗能力：<strong>{props.battleAbility}</strong></span>
      </div>
    </div>
  );
}

const HUD_PALAM_PREVIEW = ["好意", "习得", "优越", "反感"] as const satisfies ReadonlyArray<typeof PALAM_STAT_KEYS[number]>;

function PalamPanel(props: {
  state: GameState["master"]["state"];
  charaNum?: number;
  collapsible?: boolean;
  title?: string;
}) {
  const [expanded, setExpanded] = useState(!props.collapsible);
  const labels = expanded ? PALAM_STAT_KEYS : HUD_PALAM_PREVIEW;
  return (
    <div
      className="status-bar__palam"
      data-testid="status-palam"
      data-expanded={expanded ? "true" : "false"}
    >
      <div className="status-bar__palam-head">
        {props.collapsible ? (
          <button
            type="button"
            className="status-bar__palam-toggle"
            data-testid="text-game-palam-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((open) => !open)}
          >
            <span aria-hidden="true">{expanded ? "◆" : "◇"}</span>属性 · PALAM
            <small>{expanded ? "收起" : "全部 ›"}</small>
          </button>
        ) : (
          <span className="status-bar__palam-title">{props.title ?? "▼[Palam] 能力等级"}</span>
        )}
      </div>
      <div className="status-bar__palam-grid" key={props.charaNum}>
        {labels.map((label) => {
          const value = getPalamStat(props.state, label);
          const { level, fill01 } = palamLvBar(value);
          return (
            <span key={label} className="status-bar__palam-item" data-stat={label}>
              <span className="status-bar__palam-label">{label}{expanded && "Lv"}</span>
              {expanded && <span className="status-bar__palam-level">{level}</span>}
              <span className="status-bar__palam-track" aria-label={`${label}Lv ${level}`}>
                <AsciiBar fill01={fill01} cells={props.collapsible ? 16 : 10} segmented />
              </span>
              <span className="status-bar__palam-value"><AsciiNumber value={value} /></span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** 困意 (sleepiness) indicator — surfaces `NEMUKE()` so the player can tell
 *  when 就寝 (402) becomes available. The 402 gate requires NEMUKE≥720 and
 *  being in the master's 私室; the command stays hidden from the grid until
 *  both pass, so without this cue the player has no way to discover when/where
 *  to sleep. eraTW gates: 402 就寝 NEMUKE≥720, 417 昼寝 180≤NEMUKE≤720, 403 休憩
 *  NEMUKE<960. 時間停止 suspends sleepiness (no time passes), so hide it then. */
function Sleepiness(props: { state: GameState }) {
  if (isTimeStopped(props.state)) return null;
  const n = nemuke(props.state);
  const home = props.state.homeLocation ?? "";
  const atHome = props.state.master.location === home;
  let label: string;
  if (n < 180) label = "低";
  else if (n < 720) label = "中";
  else label = atHome ? "高（可就寝）" : "高（回自室可就寝）";
  return (
    <div className="status-bar__sleepiness" data-testid="status-bar-sleepiness">
      困意：{label}
    </div>
  );
}

/** CSS class per situation-tag kind (`@INFO_SITUATION`). */
const SIT_TAG_KIND_CLASS: Record<SituationTag["kind"], string> = {
  tease: "sit-tag--tease",
  lock: "sit-tag--lock",
  date: "sit-tag--date",
  swim: "sit-tag--swim",
  sleepy: "sit-tag--sleepy",
  coffee: "sit-tag--coffee",
  alcohol: "sit-tag--alcohol",
  mallet: "sit-tag--pale-yellow",
  mark: "sit-tag--pale-yellow",
  wardrobe: "sit-tag--pale-yellow",
};

/** Sleepy-tag tone overrides the generic sleepy class color. */
const SIT_TAG_TONE_CLASS: Record<string, string> = {
  orange: "sit-tag--orange",
  yellow: "sit-tag--yellow",
  "pale-yellow": "sit-tag--pale-yellow",
  red: "sit-tag--red",
};

/** `@INFO_SITUATION` — the master's situation tag row (挑逗/锁门/约会/游泳/睡意/清醒剂). */
function SituationTags(props: { state: GameState }) {
  const tags = situationTags(props.state);
  if (tags.length === 0) return null;
  return (
    <div className="status-bar__situation" data-testid="status-situation">
      {tags.map((tag, i) => (
        <span
          key={`${tag.kind}-${i}`}
          className={
            "status-bar__sit-tag " +
            SIT_TAG_KIND_CLASS[tag.kind] +
            (tag.tone ? ` ${SIT_TAG_TONE_CLASS[tag.tone]}` : "")
          }
          data-testid={`sit-tag-${tag.kind}`}
        >
          {tag.text}
        </span>
      ))}
    </div>
  );
}

function AlcoholStatus(props: { state: GameState; charaNum: number; who: string; showWho?: boolean }) {
  const face = alcoholFace(props.state, props.charaNum);
  if (face === "清醒") return null;
  return (
    <div className="status-bar__alcohol-state" data-testid={`status-alcohol-${props.charaNum}`}>
      {props.showWho !== false ? `${props.who}：` : "酒醉："}{face}
    </div>
  );
}

const H_POSITION_LABELS: Readonly<Record<number, string>> = {
  60: "正常位",
  61: "后背位",
  62: "骑乘位",
  63: "背面骑乘位",
  65: "侧位",
  66: "对面座位",
  67: "立位",
  68: "抱起",
  69: "对面立位",
  70: "背面立位",
};

const H_EQUIPMENT_LABELS: ReadonlyArray<readonly [number, string]> = [
  [TEQUIP_ID.避孕套, "避孕套"],
  [TEQUIP_ID.陰蒂夾, "阴蒂夹"],
  [TEQUIP_ID.飛機杯, "飞机杯"],
  [TEQUIP_ID.振動棒, "振动棒"],
  [TEQUIP_ID.肛用振動棒, "肛用振动棒"],
  [TEQUIP_ID.後庭拉珠, "后庭拉珠"],
  [TEQUIP_ID.乳頭夾, "乳头夹"],
  [TEQUIP_ID.搾乳機, "榨乳机"],
  [TEQUIP_ID.眼罩, "眼罩"],
  [TEQUIP_ID.縄, "绳"],
  [TEQUIP_ID.口球, "口球"],
  [TEQUIP_ID.拘束, "拘束"],
];

function hExposureLabels(chara: CharaSlot): string[] {
  const lower = readTequip(chara, TEQUIP_ID.下半身着衣状況);
  const upper = readTequip(chara, TEQUIP_ID.上半身着衣状況);
  const lowerLabel = lower === 0
    ? "下身裸露"
    : lower & 0b10000
      ? "下身不可插入"
      : lower & 0b1000
        ? "下装不可移位"
        : lower & 0b0110
          ? "下装可移位"
          : "下装着衣";
  const upperLabel = upper === 0
    ? "上身裸露"
    : upper & 0b100
      ? "上身不可插入"
      : upper & 0b10
        ? "上衣不可敞开"
        : upper & 0b1
          ? "上身可敞开"
          : "上身着衣";
  return [upperLabel, lowerLabel];
}

/** Persistent H-session status. The command strip is intentionally compact,
 * so the player also needs an always-visible owner/target/pose indicator that
 * survives save/load independently of the selected character. */
export function HSessionStatus({ state, focusedTarget, showGauges = true }: { state: GameState; focusedTarget?: number; showGauges?: boolean }) {
  const session = state.training;
  const targetNo = session?.target ?? (focusedTarget && focusedTarget > 0 && isHMode(state, focusedTarget) ? focusedTarget : 0);
  if (targetNo <= 0) return null;
  const target = state.charas[targetNo];
  const targetName = target?.callName ?? `#${targetNo}`;
  const insertion = session?.vInserted ? "V 插入" : session?.aInserted ? "A 插入" : "未插入";
  const positionCommand = session?.currentPositionCommandNo;
  const position = positionCommand === undefined
    ? "未选择体位"
    : H_POSITION_LABELS[positionCommand] ?? `体位 ${positionCommand}`;
  const clothing = target ? describeClothing(target) : null;
  const clothingText = clothing
    ? clothing.naked
      ? "全裸"
      : clothing.lines.slice(0, 4).map((line) => `${line.label}:${line.value}`).join("、") || "衣着未记录"
    : "目标不存在";
  const exposureText = target ? hExposureLabels(target).join("、") : "目标不存在";
  const equipmentText = target
    ? H_EQUIPMENT_LABELS.filter(([id]) => isEquipped(target, id)).map(([, label]) => label).join("、") || "无"
    : "目标不存在";
  return (
    <div className="status-bar__h-session" data-testid="status-h-session" role="status">
      <span className="status-bar__h-session-title">H 状态</span>
      <span data-testid="status-h-session-owner">主人：{state.master.callName ?? "主人公"}</span>
      <span data-testid="status-h-session-target">对象：{targetName}</span>
      <span data-testid="status-h-session-insertion">状态：{insertion}</span>
      <span data-testid="status-h-session-position">体位：{position}</span>
      <span data-testid="status-h-session-clothing">衣着：{clothingText}</span>
      <span data-testid="status-h-session-exposure">暴露：{exposureText}</span>
      <span data-testid="status-h-session-equipment">装备：{equipmentText}</span>
      {showGauges && <div className="status-bar__h-session-gauges" data-testid="status-h-session-gauges">
        <HBodyStats who={state.master.callName ?? "主人公"} state={state.master.state} />
        {target && <HBodyStats who={targetName} state={target.state} showWho={false} />}
      </div>}
    </div>
  );
}

/** Read-only H HUD using the canonical selectors from the ordinary status UI. */
export function HTrainingStats({ state, target }: { state: GameState; target: number }) {
  const partner = state.charas[target];
  return (
    <div className="h-training-stats" data-testid="h-training-stats">
      <section aria-label="主角信息" data-testid="h-master-stats">
        <h3>主角 · {state.master.callName ?? "主人公"}</h3>
        <StatBars who={state.master.callName ?? "主人公"} state={state.master.state} keys={["体力", "気力"]} />
      </section>
      {partner && <section aria-label="对象信息" data-testid="h-target-stats">
        <h3>对象 · {partner.callName ?? partner.name ?? `角色${target}`}</h3>
        <StatBars who={partner.callName ?? `角色${target}`} state={partner.state} keys={["体力", "気力"]} />
        <RelationStats who={partner.callName ?? `角色${target}`} state={partner.state} showWho={false} />
        <span>避孕药：{(partner.state.TCVAR[TCVAR_ID.口服避孕薬] ?? 0) !== 0 ? "已服用" : "未服用"}</span>
      </section>}
      {partner && <section aria-label="对象积攒与身体状态">
        <h3>对象 · 积攒与身体状态</h3>
        <PalamPanel state={partner.state} title="积攒与感受" />
        <HBodyStats who={partner.callName ?? `角色${target}`} state={partner.state} showWho={false} />
      </section>}
      <section aria-label="主角积攒与身体状态">
        <h3>主角 · 积攒与身体状态</h3>
        <PalamPanel state={state.master.state} title="积攒与感受" />
        <StatBars who={state.master.callName ?? "主人公"} state={state.master.state} keys={NAMED_STAT_KEYS.filter((key) => key !== "体力" && key !== "気力")} />
        <HBodyStats who={state.master.callName ?? "主人公"} state={state.master.state} showWho={false} />
      </section>
    </div>
  );
}

export interface TextGameInfoPanelProps {
  state: GameState;
  onOpenMasterAbility?: () => void;
  target?: number;
  onOpenCharaInfo?: (charaNum: number) => void;
  onSetPortraitVariant?: (charaNum: number, variantId: number) => void;
}

/** Fixed left column for the immersive text-game surface. This is a pure
 * presentation of the same state selectors used by the full status bar. */
export function TextGameInfoPanel(props: TextGameInfoPanelProps) {
  const targetSlot =
    props.target !== undefined && props.target > 0
      ? props.state.charas[props.target]
      : undefined;
  const targetName = targetSlot
    ? targetSlot.callName ?? targetSlot.name ?? `角色${targetSlot.charaNum}`
    : "";
  const workInfo = targetSlot
    ? getHudWorkInfo(props.state, targetSlot.charaNum)
    : null;
  const battleAbility = targetSlot
    ? getBattleAbilityDisplay(targetSlot.state)
    : "";
  const masterName = props.state.master.callName ?? "主人公";
  const fortune = getFortune(props.state.master.state);
  const alcohol = targetSlot && getNamedStat(targetSlot.state, "酒");
  const [portraitPickerOpen, setPortraitPickerOpen] = useState(false);

  return (
    <aside className="text-game-info" data-testid="text-game-info-panel" aria-label="角色与状态情报">
      <div className="text-game-info__focus">
        <section className="text-game-info__section" data-testid="text-game-object-info">
          <div className="text-game-info__object-heading">
            <h2 className="text-game-info__heading">对象情报</h2>
            {targetSlot && props.onSetPortraitVariant && (
              <button
                type="button"
                className="text-game-info__action"
                data-testid="text-game-portrait-update"
                aria-expanded={portraitPickerOpen}
                onClick={() => setPortraitPickerOpen((open) => !open)}
              >
                {portraitPickerOpen ? "收起立绘更新" : "立绘更新"}
              </button>
            )}
          </div>
          {targetSlot ? (
            <WorkInfoLine
              slot={targetSlot}
              face={<CharacterFace state={props.state} charaNum={targetSlot.charaNum} size={64} />}
              onOpenCharaInfo={props.onOpenCharaInfo}
              targetName={targetName}
              work={workInfo}
              battleAbility={battleAbility}
            />
          ) : (
            <p className="text-game-info__empty">未选择对象</p>
          )}
          {targetSlot && props.onSetPortraitVariant && portraitPickerOpen && (
            <PortraitVariantPicker
              state={props.state}
              charaNum={targetSlot.charaNum}
              compact
              onSelect={(variantId) => props.onSetPortraitVariant?.(targetSlot.charaNum, variantId)}
            />
          )}
          {targetSlot && alcohol && (
            <div className="text-game-info__target-status" key={targetSlot.charaNum}>
              <StatBars who={targetName} state={targetSlot.state} keys={["体力", "気力"]} sidebar />
              <RelationStats who={targetName} state={targetSlot.state} showWho={false}>
                <span className="status-bar__rel">酒 <AsciiNumber value={alcohol.value} suffix={`/${alcohol.max}`} /></span>
              </RelationStats>
              <AlcoholStatus state={props.state} charaNum={targetSlot.charaNum} who={targetName} showWho={false} />
              <HBodyStats who={targetName} state={targetSlot.state} showWho={false} />
            </div>
          )}
        </section>

        <section className="text-game-info__section" data-testid="text-game-param-info" aria-label="对象属性">
          {targetSlot ? (
            <PalamPanel
              state={targetSlot.state}
              charaNum={targetSlot.charaNum}
              collapsible
            />
          ) : (
            <p className="text-game-info__empty">未选择对象，属性暂无内容</p>
          )}
        </section>
      </div>

      <section className="text-game-info__section text-game-info__master" data-testid="text-game-status-info" aria-label="主角状态">
        <div className="text-game-info__object-heading">
          <h2 className="text-game-info__heading">{masterName}</h2>
          {props.onOpenMasterAbility && (
            <button type="button" className="text-game-info__action" onClick={props.onOpenMasterAbility}>
              主角状态 ›
            </button>
          )}
        </div>
        <StatBars
          who={masterName}
          state={props.state.master.state}
          keys={NAMED_STAT_KEYS.filter((key) => key !== "TSP")}
          sidebar
        />
        <div className="text-game-info__day">
          <Sleepiness state={props.state} />
          <div className="status-bar__fortune" data-testid="text-game-fortune">
            今日运势：{fortune > 0 ? <AsciiNumber value={fortune} /> : "—"}
          </div>
        </div>
        <SituationTags state={props.state} />
        {props.state.training && (
          <HBodyStats who={masterName} state={props.state.master.state} showWho={false} />
        )}
      </section>
    </aside>
  );
}

export default function GameStatusBar(props: GameStatusBarProps) {
  const { time, master, charas, money } = props.state;
  const day = time.dayIndex + 1;
  // Parity QA P-2: real eraTW calendar — weekday `(dayIndex+1)%7`
  // (日/月/火/水/木/金/土) + the (season-month, date) pair off `time`
  // (春之月/夏之月/…, date 1-31). Was an `(dayIndex+3)%7` mock anchor.
  const weekday = weekdayLabelZh(time.dayIndex);
  const month = monthName(seasonOf(time));
  const date = dateOf(time);

  // Parity QA P-31 + Weather S6 — weather + current-region effects after
  // `qol_SET_REGION_WEATHER` (三途=雾/雨, 天界=晴, 魔界=强风, etc.).
  const regionWeather = currentRegionWeather(props.state);
  const weatherInfo = weatherStatusShow(props.state);
  const weather = formatRegionWeather(regionWeather);
  const wind = formatRegionWind(regionWeather);
  const rainbow = formatRegionRainbow(regionWeather);
  const temp01 = getCurrentTemperature(props.state);
  const umbrellaDurability = props.state.flagStore[FLAG_ID.折畳伞耐久度] ?? 0;
  const umbrellaOwned = itemCount(props.state, ITEM_FOLDING_UMBRELLA) > 0;
  const umbrellaText = umbrellaOwned
    ? `伞:${Math.max(0, 100 - Math.floor(umbrellaDurability / 100))}%`
    : "伞:未持有";

  // Parity QA F-1e — 時間帯 name + real minutes. eraTW shows `(卯时三点-晓-)`
  // via GET_CLASSICAL_HOUR (deferred — see weather.ts); we surface the coarser
  // Current Chinese 8-division label + HH:MM (was HH:00 only).
  const tzName = timezoneName(currentTimezone(time.hourOfDay));
  const minutes = time.tickValue % 60;

  // Parity QA F-1b — 清洁度 label (DRAW_MAP.ERB:232-247) for the master's
  // current room. Reads GameState.yogore via the namespace-free accessor.
  const cleanliness = master.location
    ? getCleanlinessLabel(props.state, master.location)
    : "";

  const datePartner = props.state.dateSession ? charas[props.state.dateSession.partner] : undefined;

  // Present NPCs at the master's room — the mock's `[先代] [灵梦]` line.
  const present = selectPresentCharas(props.state, master.location).filter(
    (c) => c.charaNum > 0,
  );

  const hh = String(time.hourOfDay).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");

  const actionHints = getHudActionHints(props.state);
  const timestopButton = isTimeStopped(props.state) ? (
    <button
      type="button"
      className={`status-bar__timestop status-bar__timestop--active`}
      data-testid="status-bar-timestop"
      onClick={props.onReleaseTimeStop}
      disabled={!props.onReleaseTimeStop}
      title="解除时间停止"
    >
      解除时停
    </button>
  ) : (
    <button
      type="button"
      className={`status-bar__timestop`}
      data-testid="status-bar-timestart"
      onClick={props.onTimeStop}
      disabled={!props.onTimeStop}
      title="时间停止"
    >
      时停
    </button>
  );

  // Story badge + panel. A circled ! immediately right of the time-stop
  // control opens the story panel when there is something to show.
  const pursuit = props.narrativePursuit ?? null;
  const director = props.narrativeDirector ?? null;
  const note = director?.state === "authoring" ? "故事正在展开…"
    : director?.state === "preparing" ? (director.exhausted ? "今天的回应已记下，明天再看看吧。" : "看看大家会怎么回应。")
    : director?.label;
  const narrativeToggle = pursuit || director ? (
    <>
      <button
        type="button"
        className={`status-bar__narrative-toggle${pursuit && (pursuit.state === "waiting" || pursuit.state === "active") ? " status-bar__narrative-toggle--active" : ""}`}
        data-testid="status-bar-narrative-toggle"
        data-narrative-state={pursuit?.state ?? "waiting"}
        aria-expanded={props.narrativePanelOpen === true}
        aria-controls={pursuit?.id ? `narrative-pursuit-${pursuit.id}` : undefined}
        onClick={props.onToggleNarrativePanel}
        disabled={!props.onToggleNarrativePanel}
        title={pursuit?.hint ?? note}
      >
        <span className="status-bar__narrative-toggle-mark" aria-hidden="true">!</span>
        <span className="status-bar__narrative-toggle-label">事件</span>
        {pursuit && pursuit.count > 1 && <span className="status-bar__narrative-toggle-count">{pursuit.count}</span>}
      </button>
      {props.narrativePanelOpen && (
        // Deliberately NOT role="status": the banner this replaces announced
        // itself on every render, which is one of the things being fixed.
        <div
          className="status-bar__narrative-panel"
          data-testid="narrative-pursuit-panel"
          id={pursuit?.id ? `narrative-pursuit-${pursuit.id}` : undefined}
        >
          {pursuit && <p className="status-bar__narrative-panel-opening" data-testid="narrative-pursuit-hint">{pursuit.hint}</p>}
          {director && <p data-testid="narrative-director-status">{note}</p>}
        </div>
      )}
    </>
  ) : null;

  const presentChips = present.length > 0 ? (
    <>
      在场：
      {present.map((c) =>
        (
          <span key={c.charaNum} className="status-bar__present-name">
            [{c.callName ?? `#${c.charaNum}`}]
          </span>
        ),
      )}
    </>
  ) : null;

  return (
    <div className="status-bar" data-testid="game-status-bar">
      <div className="status-bar__almanac">
        <div className="status-bar__calendar">
          <svg aria-hidden="true" className="status-bar__crest" viewBox="0 0 60 60"><circle cx="30" cy="30" r="28"/><circle cx="30" cy="30" r="24" strokeDasharray="2 3"/><path d="M12 17Q30 21 48 17L45 21H15Z M13 27H47V29H13Z M20 21L18 45H21L23 21 M37 21L39 45H42L40 21M30 22V27 M23 32Q30 37 37 32 M26 34V37 M34 34V37"/></svg>
          <div>
            <div className="status-bar__date">{month}{date}日</div>
            <span>第{day}日 （{weekday}）</span>
          </div>
        </div>
        <div className="status-bar__clock">
          {time.hourOfDay >= 18 || time.hourOfDay < 6 ? (
            <svg aria-hidden="true" className="status-bar__moon" viewBox="0 0 60 40">
              <path d="M33 3a17 17 0 1 0 14 25A18 18 0 0 1 33 3ZM45 5v10m-5-5h10M8 21v6m-3-3h6" />
            </svg>
          ) : (
            <svg aria-hidden="true" className="status-bar__sun" viewBox="0 0 60 40"><path d="M1 29H59M7 33H38M26 37H52 M16 29a14 14 0 1 1 28 0M30 2V9 M10 9 16 15M50 9 44 15 M3 21 10 23 M57 21 50 23"/><path d="M20 29a10 10 0 0 1 20 0" fill="currentColor" stroke="none"/></svg>
          )}
          <span className="status-bar__time">{hh}:{mm}</span>
          <div>
            {tzName && <div data-testid="status-bar-timezone">{tzName}</div>}
            <span className="status-bar__weather" data-testid="status-bar-weather">{weather}</span>
          </div>
        </div>
        <div className="status-bar__conditions">
          <div className="status-bar__line">
            <span className="status-bar__weather-detail" data-testid="status-bar-region">
              区域:{weatherInfo.regionName}
            </span>
            <span className="status-bar__weather-detail" data-testid="status-bar-wind">
              风:{wind}
            </span>
            <span className="status-bar__weather-detail" data-testid="status-bar-rainbow">
              天象:{rainbow}
            </span>
            {weatherInfo.thunder && (
              <span className="status-bar__weather-detail status-bar__weather-detail--warn" data-testid="status-bar-thunder">
                雷
              </span>
            )}
            {weatherInfo.warnings.length > 0 && (
              <span className="status-bar__weather-detail status-bar__weather-detail--warn" data-testid="status-bar-warning">
                警报:{weatherInfo.warnings.join("、")}
              </span>
            )}
            <span className="status-bar__weather-detail" data-testid="status-bar-umbrella">
              {umbrellaText}
            </span>
            <span
              className="status-bar__temp"
              data-testid="status-bar-temp"
              style={{ color: temperatureColor(temp01) }}
            >
              {formatTemperature(temp01)}
            </span>
          </div>
          <div className="status-bar__line">
            <ActionHints hints={actionHints} />
            <span className="status-bar__loc" data-testid="status-bar-loc">
              ［{fmtLocation(master.location)}］
            </span>
            {cleanliness && (
              <span className="status-bar__cleanliness" data-testid="status-bar-cleanliness">
                清洁度:{cleanliness}
              </span>
            )}
            {props.state.dateSession && (
              <span data-testid="status-bar-date">
                约会：{datePartner?.callName ?? `#${props.state.dateSession.partner}`} · 约会中
              </span>
            )}
          </div>
        </div>
        <div className="status-bar__tsp-row" data-testid="status-bar-tsp-row">
          <StatBars who="主人公" state={master.state} keys={["TSP"]} testidSuffix="tsp" />
          {timestopButton}
          {narrativeToggle}
        </div>
        <div className="status-bar__money">
          <span>所持金</span>
          <div>
            <svg aria-hidden="true" className="status-bar__coin" viewBox="0 0 32 32"><circle cx="16" cy="16" r="13"/><circle cx="16" cy="16" r="10"/><path d="M12 12H20V20H12Z"/></svg>
            <AsciiNumber value={money} grouped />
          </div>
        </div>
      </div>

      {props.showHSessionStatus !== false && <HSessionStatus state={props.state} focusedTarget={props.target} />}

      <div className="status-bar__present" data-testid="status-bar-present">
        {presentChips}
      </div>
    </div>
  );
}
