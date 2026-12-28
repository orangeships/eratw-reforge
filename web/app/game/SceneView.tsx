/**
 * Phase 4.5D — SceneView (middle zone, VN composition S3).
 *
 * Back-to-front layers:
 *   1. authored character art in the original aspect ratio.
 *   2. the focused NPC and current conversation participants.
 *   3. character dialogue above the participating portrait. History lives in SceneSidebar.
 */

import { kojoMentions } from "./kojo-mentions.js";
import { KojoText } from "./KojoText.js";
import { useUiPreferences } from "../state/ui-preferences.js";
import { BanquetBanner } from "./BanquetScene.js";
import type { BanquetView } from "../../../modernization/runtime/world/banquet-view.js";
import { banquetArtwork } from "./ascii/authored-scene-art.js";
import type { SceneAsset } from "../../../modernization/runtime/scene/index.js";
import { isMissingSceneIntro } from "../../../modernization/runtime/scene/types.js";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { CharaSlot } from "../../../modernization/runtime/state/index.js";
import { setSceneBackgroundEnabled, useSceneBackgroundEnabled } from "../state/scene-display-settings.js";
import kojoColors from "./kojo-colors.bundle.json";
import portraits from "./portraits.bundle.json";
import CharacterFace from "./CharacterFace.js";
import SpriteCrop from "./SpriteCrop.js";
import PortraitSprite from "./PortraitSprite.js";
import { activeLocalPortrait, useLocalPortraits } from "./local-portraits.js";
import type { PortraitSource } from "./portrait-expression.js";
import { resolveClassicPortrait } from "./portrait-display.js";
import PortraitCommissionBadge from "./PortraitCommissionBadge.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";
import { portraitForDynamicCharacter } from "../../../modernization/runtime/world/dynamic-portraits.js";
import MobPortrait from "./MobPortrait.js";
import type { SceneAmbientEntry } from "../ai/types.js";
import AsciiBackdrop from "./ascii/AsciiBackdrop.js";
import { previewSceneWeather, sceneWeather, WEATHER_PREVIEWS, type WeatherPreview } from "./ascii/scene-motion.js";
import AsciiPortraitMask from "./ascii/AsciiPortraitMask.js";
import { isTimeStopped } from "../../../modernization/runtime/index.js";

/** Parity QA P-25 — per-chara dialogue color (charaNum → "#RRGGBB"), built
 *  from each character's `@M_KOJO..._COLOR_K{N}` SETCOLOR by
 *  `build-kojo-colors.ts`. Charas without a color fall back to the default. */
const KOJO_COLORS = kojoColors as Record<string, string>;

/** Parity QA P-30b — per-chara default sprite metadata, resolved from eraTW's
 *  `初期立绘/立ち絵.xml` by `build-portraits.ts`. The rect is the source-system
 *  `SPRITECREATE` crop. Outfit/face/expression selection is still deferred. */
const PORTRAITS = portraits as unknown as Record<string, PortraitSource>;

export interface SceneViewProps {
  scene: SceneAsset | null;
  present: CharaSlot[];
  /** Presentation of an already-committed cross-region arrival. */
  mapArrival?: { fromSceneId?: string };
  /** Disposable AI scene prose. This is never sourced from eventLog. */
  ambientEntry?: SceneAmbientEntry | null;
  showAmbientProse?: boolean;
  nearbyExits?: ReactNode;
  /**
   * Phase 8.6 — the currently-selected target charaNum (for interaction).
   * The matching portrait is highlighted. When omitted, no portrait is
   * highlighted.
   */
  selectedChara?: number;
  /** Only lines the reader has actually reached may change the stage. */
  dialogueFocus?: { speaker?: number; partner?: number; third?: number };
  rosterInSidebar?: boolean;
  banquet?: BanquetView;
  /** Phase 8.6 — click a present NPC portrait to make it the target. */
  onSelectChara?: (charaNum: number) => void;
  /** Commission popup wiring — the parent (GameClient) provides state so the
   *  SceneView can read commissionStatus() and surface a "?" badge. Click on
   *  the badge opens the popup; this callback receives the charaNum. */
  state?: Readonly<GameState>;
  onCommissionClick?: (charaNum: number) => void;
  /** Parity QA — flip 立絵種類 (立絵↔顔絵) when the player clicks the CURRENT
   *  TARGET's portrait (eraTW USERCOM.ERB:433-436). Optional; when absent the
   *  TARGET click falls back to the select-only behavior. */
  onTogglePortraitKind?: () => void;
}

/**
 * Resolve a chara's display name. Live slots carry `callName` (from
 * `CSV/Chara/*.csv` via `buildCharaSlot`); test fixtures may omit it,
 * in which case we fall back to `#<charaNum>`.
 */
function charaName(chara: CharaSlot): string {
  return chara.callName ?? `#${chara.charaNum}`;
}

function hasAuthoredIntro(intro: string): boolean {
  return intro.trim().length > 0 && !isMissingSceneIntro(intro);
}

export function SceneRoster(props: Pick<SceneViewProps,
  "banquet" | "present" | "state" | "selectedChara" | "onSelectChara" | "onCommissionClick" | "dialogueFocus">) {
  const npcs = props.present.filter(c => c.charaNum > 0);
  if (!npcs.length) return null;
  return (
    <section className="scene-roster" data-banquet={props.banquet?.onsite || undefined} aria-label="在场人物">
      <h2 className="text-game-panel__heading">在场 <small>{npcs.length} 人</small></h2>
      <div className="scene-view__roster" data-testid="scene-roster">
        {npcs.map(chara => {
          const id = chara.charaNum;
          const seat = props.banquet?.seats.get(id);
          const selected = props.selectedChara === id;
          const target = props.state?.training?.target === id;
          const speaking = props.dialogueFocus?.speaker === id;
          return (
            <span key={id} className="scene-roster__entry">
              <button
                type="button"
                className={"scene-view__roster-name" +
                  (selected ? " scene-view__roster-name--selected" : "") +
                  (target ? " scene-view__roster-name--h-target" : "")}
                data-testid="scene-roster-name" data-chara={id}
                data-h-target={target || undefined} data-speaking={speaking || undefined}
                aria-label={charaName(chara)} aria-pressed={selected} disabled={!props.onSelectChara}
                onClick={() => props.onSelectChara?.(id)}
              >
                {props.state && <CharacterFace state={props.state} charaNum={id} size={28} />}
                <span>{speaking ? "◆ " : selected ? "◇ " : ""}{charaName(chara)}</span>
                {seat && <small className="banquet-seat" data-resting={seat.resting || undefined}>
                  {seat.host && <b>主</b>}{seat.status}{seat.percent !== undefined && ` ${seat.percent}%`}
                </small>}
              </button>
              {!selected && props.state && props.onCommissionClick &&
                <PortraitCommissionBadge state={props.state} charaNum={id} onClick={props.onCommissionClick} />}
            </span>
          );
        })}
      </div>
    </section>
  );
}

export default function SceneView(props: SceneViewProps) {
  const effects = useUiPreferences(s => s.dialogueEffects);
  const { present, banquet } = props;
  const banquetArt = banquetArtwork(props.scene?.location ?? props.state?.master.location ?? "", banquet);
  // ENKAI_1 can select the back of the main hall, which lacks a room asset.
  // Only provide a backdrop and title here. Navigation stays with the map.
  const scene: SceneAsset | null = props.scene ?? (banquetArt && banquet ? {
    id: "banquet-venue", location: banquet.venue, displayName: banquet.venue.replace(":", " "), intro: "", exits: [],
  } : null);
  const { images } = useLocalPortraits();
  // ---- Scene backdrop (S2): the authored SVG / background image ----
  const sceneBackgroundEnabled = useSceneBackgroundEnabled();
  const [weatherPreview, setWeatherPreview] = useState<WeatherPreview>("game");
  const visualWeather = scene ? previewSceneWeather(sceneWeather(props.state, scene.location), weatherPreview) : undefined;
  const showBgLayer = sceneBackgroundEnabled && Boolean(scene?.backgroundImage);
  // Parity QA P-30a — the master (charaNum 0) is never drawn on stage. Filter
  // it out so the portrait row only ever shows NPCs.
  const npcsPresent = present.filter((c) => c.charaNum !== 0);
  const target = npcsPresent.find(c => c.charaNum === props.selectedChara) ?? npcsPresent[0];
  const ambient = !props.dialogueFocus && props.ambientEntry?.mode === "character-dialogue" ? props.ambientEntry : undefined;
  const speaker = props.dialogueFocus ? props.dialogueFocus.speaker : ambient?.lines.at(-1)?.participantId;
  const partners = props.dialogueFocus ? [speaker, props.dialogueFocus.partner, props.dialogueFocus.third] : ambient?.participantIds ?? [];
  const participants = partners.flatMap(id => npcsPresent.filter(c => c.charaNum === id));
  const candidates = [target, ...participants, ...(!props.dialogueFocus ? npcsPresent : [])];
  let stagedNpcs = [...new Set(candidates.filter((c): c is CharaSlot => c !== undefined))].slice(0, 3);
  // Frame the selected guest between two table companions. A speaking
  // pair or an active dialogue keeps the ordinary focus and portrait order.
  if (target && props.banquet?.seats.has(target.charaNum) && !props.dialogueFocus && !ambient) {
    const guests = npcsPresent.filter(c => c !== target && props.banquet!.seats.has(c.charaNum));
    if (guests.length) stagedNpcs = [...new Set([guests[0]!, target, ...guests.slice(1), ...npcsPresent])].slice(0, 3);
  }
  const highlight = stagedNpcs.some(c => c.charaNum === speaker);
  // Scale the existing sprite crops to the actual stage, independently of the
  // background. Reserve space for the name and any ambient speech above it.
  const stage = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState({ width: 180, height: 280 });
  const count = stagedNpcs.length;
  const hasAmbientSpeech = !!ambient?.lines.length;
  useLayoutEffect(() => {
    if (!stage.current || !count || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width <= 0 || entry.contentRect.height <= 0) return;
      const { width, height } = entry.contentRect;
      const next = portraitFrame(width, height, count, hasAmbientSpeech, window.innerWidth <= 900);
      setFrame(old => old.width === next.width && old.height === next.height ? old : next);
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, [count, hasAmbientSpeech, scene?.id]);
  if (!scene) {
    return (
      <div className="scene-view scene-view--empty" data-testid="scene-view">
        <p className="scene-view__missing" data-testid="scene-missing">
          （此处没有场景）
        </p>
      </div>
    );
  }

  const authoredIntro = hasAuthoredIntro(scene.intro);
  const showAmbientProse = props.showAmbientProse ?? true;

  return (
    <div
      className={"scene-view" + (showBgLayer ? " scene-view--has-bg" : "") + " scene-view--ascii-shell"}
      data-testid="scene-view"
      data-scene-id={scene.id}
    >
      {sceneBackgroundEnabled && !banquetArt && (
        <AsciiBackdrop key={scene.id} sceneId={scene.id} weather={visualWeather} mapArrival={props.mapArrival}
          stopped={props.state ? isTimeStopped(props.state) : false} />
      )}
      <div className="scene-view__header" data-testid="scene-header">
        <div className="scene-view__place">{scene.displayName}</div>
        <button
          type="button"
          className="excom-row__btn"
          data-testid="scene-background-toggle"
          aria-label="场景背景"
          aria-pressed={sceneBackgroundEnabled}
          onClick={() => setSceneBackgroundEnabled(!sceneBackgroundEnabled)}
        >
          [背景：{sceneBackgroundEnabled ? "开" : "关"}]
        </button>
        <label className="scene-view__weather-preview">
          [天气预览：
          <select aria-label="天气效果预览" value={weatherPreview} disabled={!sceneBackgroundEnabled || !!banquetArt}
            title={banquetArt ? "宴会采用静态背景" : undefined}
            onChange={(event) => setWeatherPreview(event.target.value as WeatherPreview)}>
            {WEATHER_PREVIEWS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>]
        </label>
        {props.nearbyExits}
        {authoredIntro && (
          <div className="scene-view__ascii" data-testid="scene-ascii">
            <p className="scene-view__intro">{scene.intro}</p>
          </div>
        )}
        {showAmbientProse && scene.ambientProse && (
          <div className="scene-view__ambient" data-testid="scene-ambient">
            <p>{scene.ambientProse}</p>
          </div>
        )}
      </div>

      {props.banquet?.onsite && <BanquetBanner view={props.banquet} />}
      <div className="scene-view__stage" data-testid="scene-stage">
        {sceneBackgroundEnabled && banquetArt && (
          <AsciiBackdrop key={banquetArt} sceneId={scene.id} banquetArt={banquetArt}
            weather={visualWeather} mapArrival={props.mapArrival} stopped={props.state ? isTimeStopped(props.state) : false} />
        )}
        {!props.rosterInSidebar && <SceneRoster {...props} selectedChara={target?.charaNum} />}
        <div ref={stage} className="scene-view__portraits" data-testid="scene-portraits" data-count={stagedNpcs.length} data-table={props.banquet?.onsite && !props.dialogueFocus && !ambient || undefined}>
          {/* Parity QA P-30a — the MASTER (charaNum 0) has NO portrait (and no
              placeholder box): the player-character is never drawn on stage,
              faithful to eraTW. Only NPCs get立绘. "Empty" means no NPC is
              present (the master being here doesn't count). */}
          {npcsPresent.length === 0 ? (
            <div className="scene-view__portrait scene-view__portrait--empty">（无人）</div>
          ) : (
            stagedNpcs.map((chara) => {
              const selected = props.selectedChara === chara.charaNum;
              const hTarget = props.state?.training?.target === chara.charaNum;
              const selectable = !!props.onSelectChara;
              const local = props.state && activeLocalPortrait(images, props.state, chara.charaNum);
              const resolved = props.state && !local ? resolveClassicPortrait(props.state, chara.charaNum) : undefined;
              const expression = resolved?.expression ?? "normal";
              const portraitSource = props.state ? local ?? resolved?.crop : PORTRAITS[String(chara.charaNum)];
              const dynamicPortrait = props.state
                ? portraitForDynamicCharacter(props.state, chara.charaNum)
                : undefined;
              const portraitDialogueLines =
                ambient?.participantIds.includes(chara.charaNum)
                ? ambient.lines.filter((line) => line.participantId === chara.charaNum)
                : [];
              const dialogueColor = KOJO_COLORS[String(chara.charaNum)];
              // eraTW USERCOM.ERB:433-436: clicking the CURRENT TARGET's
              // portrait flips 立絵種類; clicking another chara selects it as
              // the target. The old cosmetic click-expression cycle is gone
              // (upstream has no such behavior), and with it the last piece of
              // mutable portrait state in this component — a per-charaNum
              // `useState` face that outlived target changes, scene changes
              // and H-scene exits, and could therefore outlive the character
              // it was drawn for.
              const selectPortrait = (): void => {
                if (!selectable) return;
                if (selected && props.onTogglePortraitKind) {
                  props.onTogglePortraitKind();
                  return;
                }
                props.onSelectChara?.(chara.charaNum);
              };
              return (
                <button
                  type="button"
                  key={chara.charaNum}
                  className={
                    "scene-view__portrait" +
                    (selected ? " scene-view__portrait--selected" : "") +
                    (hTarget ? " scene-view__portrait--h-target" : "") +
                    (selectable ? " scene-view__portrait--selectable" : "")
                  }
                  data-testid="scene-portrait"
                  data-chara={chara.charaNum}
                  data-speaking={highlight ? chara.charaNum === speaker : undefined}
                  data-selected={selected ? "true" : undefined}
                  data-h-target={hTarget ? "true" : undefined}
                  aria-label={hTarget ? `${charaName(chara)}（H 会话目标）` : charaName(chara)}
                  disabled={!selectable}
                  onClick={selectable ? selectPortrait : undefined}
                >
                  {portraitDialogueLines.length > 0 && (
                    <div
                      className="scene-view__portrait-dialogue"
                      data-testid="scene-portrait-dialogue"
                      data-chara={chara.charaNum}
                      aria-live="polite"
                    >
                      <span
                        className="scene-view__portrait-dialogue-name"
                        style={dialogueColor ? { color: dialogueColor } : undefined}
                      >
                        {charaName(chara)}
                      </span>
                      {portraitDialogueLines.map((line, index) => (
                        <span
                          className="scene-view__portrait-dialogue-line"
                          key={`${ambient?.requestId}:${line.participantId}:${index}`}
                        >
                          {props.state && line.form === "speech"
                            ? effects && line.participantId > 0
                              ? <KojoText text={line.text} performance={line.performance} state={props.state} speaker={line.participantId} />
                              : kojoMentions(line.text, props.state, line.participantId)
                            : line.text}
                        </span>
                      ))}
                    </div>
                  )}
                  {/* P-30b — real立绘 when we have one (charaNum → webp from
                      初期立绘), else the P-30a silhouette fallback. The master
                      is filtered out above so this never renders for the player. */}
                  {dynamicPortrait ? (
                    <MobPortrait
                      className="scene-view__portrait-img scene-view__portrait-img--real scene-view__portrait-img--mob"
                      portrait={dynamicPortrait}
                      expression={expression === "angry" || expression === "smile" ? expression : "normal"}
                      alt={charaName(chara)}
                      testId="scene-mob-portrait"
                    />
                  ) : props.state ? (
                    <PortraitSprite
                      fallback={<span className="scene-view__portrait-img" aria-hidden="true" />}
                      state={props.state}
                      charaNum={chara.charaNum}
                      className="scene-view__portrait-img scene-view__portrait-img--real"
                      fit="contain"
                      frameWidth={frame.width}
                      frameHeight={frame.height}
                      source={portraitSource}
                      alt={charaName(chara)}
                      cropTestId="scene-portrait-crop"
                      imageTestId="scene-portrait-img"
                    />
                  ) : portraitSource ? (
                    <SpriteCrop
                      className="scene-view__portrait-img scene-view__portrait-img--real"
                      fit="contain"
                      frameWidth={frame.width}
                      frameHeight={frame.height}
                      source={portraitSource}
                      alt={charaName(chara)}
                      cropTestId="scene-portrait-crop"
                      imageTestId="scene-portrait-img"
                    />
                  ) : (
                    <span className="scene-view__portrait-img" aria-hidden="true" />
                  )}
                  {!local && portraitSource && (
                    <AsciiPortraitMask key={`${scene.id}:${portraitSource.sprite}`} source={portraitSource} />
                  )}
                  {hTarget && (
                    <span className="scene-view__h-target-badge" data-testid="scene-h-target-badge">
                      H 目标
                    </span>
                  )}
                  <span className="scene-view__portrait-name">{charaName(chara)}</span>
                  {/* Commission badge — sits in the top-right corner of the
                      portrait cell. Only renders when the parent supplied
                      `state` and the chara has commission-related state. The
                      badge stops propagation so it doesn't also select the
                      portrait. */}
                  {props.state && props.onCommissionClick && chara === target && (
                    <PortraitCommissionBadge
                      state={props.state}
                      charaNum={chara.charaNum}
                      onClick={props.onCommissionClick}
                    />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export function portraitFrame(width: number, height: number, count: number, speech: boolean, compact: boolean) {
  if (compact) {
    // Allow room for the name and the short mobile speech bubble.
    const available = Math.max(48, height - (speech ? 96 : 32));
    const cell = Math.min(width * Math.min(.54, .92 / count), available);
    return { width: Math.floor(cell), height: Math.floor(Math.min(available, cell * 1.5)) };
  }
  const available = Math.max(48, height - (speech ? 148 : 42));
  const share = count === 1 ? .34 : Math.min(.27, .86 / count);
  return {
    width: Math.floor(Math.min(width * share, available * .5)),
    height: Math.floor(Math.min(available * .68, width * share * 1.5)),
  };
}
