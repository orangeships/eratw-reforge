/**
 * P2-02 — `家庭菜園` (kitchen garden) dedicated surface.
 *
 * Replaces the B9 picker InteractionBox when the player issues COM418 in a
 * PLACE_GARDEN room. The screen reads the live `state.farm` (5 plots), the
 * player's inventory (owned 苗, 肥料, 打水) and the current weather, then
 * renders a per-plot grid where each tile carries its own action buttons.
 * A per-plot action dispatches `applyIntentAction({commandNo: 418,
 * promptAnswer})` — the farm handler (`farm418HandlerEntry`) settles it,
 * mutating `state.farm` and advancing time exactly as before. When the
 * store's `pendingPrompt` is null again, the screen re-issues a bare
 * COM418 so the store regenerates the option spec from the updated plots;
 * the screen stays open across many actions and only closes on an explicit
 * 退出 button.
 *
 * This is a presentation-only upgrade: the settlement is byte-identical
 * to the legacy flat picker's (same handler, same `runAction` decode).
 */

import "./ascii/garden.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { GameState } from "../../../modernization/runtime/state/index.js";
import {
  FARM_ITEM,
  SEEDLINGS,
  canHarvest,
  getFarm,
  growthStage,
  isWithered,
  plotCount,
  uprootNeedsConfirm,
  type FarmPlot,
} from "../../../modernization/runtime/state/index.js";
import { hasItem, itemCount } from "../../../modernization/runtime/state/items.js";
import { hasPoolSprinkler } from "../../../modernization/runtime/state/pool.js";
import { weatherIndexAtLocation, weatherName } from "../../../modernization/runtime/state/weather.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { useSceneStore } from "../state/scene-store.js";
import { pickOneAnswer } from "../../../modernization/runtime/command/prompt.js";

const STAGE_LABEL: Record<string, string> = {
  "": "空闲",
  苗: "苗",
  叶: "叶",
  花: "花",
  果: "果",
  熟: "熟",
  枯: "枯",
};

function SeedBed({ plot, stage }: { plot: FarmPlot; stage: string }) {
  const ripe = stage === "熟";
  const wilted = stage === "枯";
  const foliage = wilted ? "#96754c" : plot.dry ? "#bbb05c" : "#69b67b";
  const fruit = ["#f38a62", "#b995e6", "#ffd168", "#95d4a1"][plot.type % 4];
  return <svg className="seed-bed" viewBox="0 0 72 32" shapeRendering="crispEdges" aria-hidden="true">
    <path d="M1 25h4v-3h62v3h4v5H1z" fill={plot.dry ? "#64412b" : "#47352b"} />
    {Array.from({ length: 23 }, (_, i) => <rect key={i} x={4 + i * 3} y={23 + i * 7 % 6}
      width="2" height="1" fill={plot.food && i % 3 === 0 ? "#f4cb73" : "#a47b53"} />)}
    {stage && [14, 36, 58].map((x, i) => <g key={x} transform={`translate(${x} ${i === 1 ? 23 : 25})`}>
      <g fill={foliage}>
        <path d="M-1 0v-6h2v6zM-1-4h-5v-2h-2v-2h5v2h2zM1-3h4v-2h2v-2H3v2H1z" />
        {!wilted && stage !== "苗" && <>
          <path d="M-1-5v-10h2v10zM-1-9h-4v-2h-2v-4h4v2h2zM1-8v-4h3v-2h5v3H6v2H4v1z" />
          <path fill="#b4db7a" d="M1-12h3v-2h5v1H5v2H1zM-7-15h4v2h-4z" />
        </>}
      </g>
      {stage === "花" && <path fill="#f5e8bf" d="M-1-21h3v2h2v3H2v2h-3v-2h-2v-3h2z" />}
      {(ripe || stage === "果") && <g transform={ripe ? undefined : "scale(.75)"}>
        <path fill={ripe ? fruit : "#83a751"} d="M-3-21h6v2h2v5H3v2h-6v-2h-2v-5h2z" />
        <rect x="-3" y="-19" width="2" height="2" fill="#fff4bb" />
        <path fill={foliage} d="M-1-21h2v-2h3v2H2v1h-3z" />
      </g>}
    </g>)}
  </svg>;
}

interface PlotCardProps {
  index: number;
  plot: FarmPlot;
  seedlingCounts: ReadonlyMap<number, number>;
  hasWater: boolean;
  hasFertilizer: boolean;
  enabled: boolean;
  onPlant: (plotIndex: number, seedlingId: number) => void;
  onWater: (plotIndex: number) => void;
  onHarvest: (plotIndex: number) => void;
  onUproot: (plotIndex: number) => void;
  onFertilize: (plotIndex: number) => void;
}

function PlotCard(props: PlotCardProps) {
  const { index, plot, seedlingCounts, hasWater, hasFertilizer, enabled } = props;
  const stage = growthStage(plot);
  const isEmpty = plot.type <= 0;
  const withered = !isEmpty && isWithered(plot);
  const harvestable = !isEmpty && canHarvest(plot);
  const needsWater = !isEmpty && plot.dry > 0;
  const progress = Math.max(0, Math.min(10, Math.trunc(plot.grow)));
  const [pickerOpen, setPickerOpen] = useState(false);

  if (!enabled) {
    return (
      <article
        className="farm-plot farm-plot--locked"
        data-testid={`farm-plot-${index}`}
        data-plot-index={index}
        aria-disabled="true"
      >
        <header>
          <h3>畦 · {"一二三四五"[index]}</h3>
          <span className="farm-plot__status">未开垦</span>
        </header>
        <SeedBed plot={plot} stage="" />
        <p className="farm-plot__hint">{index === 4 ? "预留地块" : "采集等级不足"}</p>
      </article>
    );
  }

  return (
    <article
      className={`farm-plot${isEmpty ? " farm-plot--empty" : ""}${withered ? " farm-plot--withered" : ""}${harvestable ? " farm-plot--ripe" : ""}`}
      data-testid={`farm-plot-${index}`}
      data-plot-index={index}
      data-stage={stage}
    >
      <header>
        <h3>畦 · {"一二三四五"[index]}</h3>
        <span className="farm-plot__status">{harvestable ? "◆ 可收" : needsWater ? "▽ 缺水" : "· · ·"}</span>
      </header>
      <SeedBed plot={plot} stage={stage} />
      <div className="farm-plot__body">
        <strong className="farm-plot__crop">{isEmpty ? "空地" : plot.name}</strong>
        <span className="farm-plot__stage">{STAGE_LABEL[stage] ?? stage}</span>
        {!isEmpty && <span aria-hidden="true" className="farm-growth">
          {"▰".repeat(progress)}{"▱".repeat(10 - progress)}
        </span>}
        {!isEmpty && (
          <ul className="farm-plot__stats">
            <li>生长 {plot.grow}</li>
            <li>干燥 {plot.dry}{needsWater ? " ⚠" : ""}</li>
            <li>经过 {plot.days} 日</li>
            <li>肥料 {plot.food ? "✓" : "—"}</li>
          </ul>
        )}
        {withered && <p className="farm-plot__warning">枯萎了 — 仍可拔除</p>}
        {harvestable && <p className="farm-plot__ready">可以收获了</p>}
      </div>

      <div className="farm-plot__actions">
        {isEmpty ? (
          <button
            type="button"
            className="farm-plot__btn farm-plot__btn--plant"
            data-testid={`farm-plant-${index}`}
            onClick={() => setPickerOpen((value) => !value)}
          >
            种苗
          </button>
        ) : (
          <>
            {needsWater && (
              <button
                type="button"
                className="farm-plot__btn farm-plot__btn--water"
                data-testid={`farm-water-${index}`}
                disabled={!hasWater}
                title={!hasWater ? "还没有打水" : undefined}
                onClick={() => props.onWater(index)}
              >
                浇水
              </button>
            )}
            {harvestable && (
              <button
                type="button"
                className="farm-plot__btn farm-plot__btn--harvest"
                data-testid={`farm-harvest-${index}`}
                onClick={() => props.onHarvest(index)}
              >
                收获
              </button>
            )}
            <button
              type="button"
              className="farm-plot__btn farm-plot__btn--uproot"
              data-testid={`farm-uproot-${index}`}
              title={uprootNeedsConfirm(plot) ? `放弃未成熟的${plot.name}` : undefined}
              onClick={() => props.onUproot(index)}
            >
              拔除
            </button>
            {plot.food === 0 && (
              <button
                type="button"
                className="farm-plot__btn farm-plot__btn--fertilize"
                data-testid={`farm-fertilize-${index}`}
                disabled={!hasFertilizer}
                title={!hasFertilizer ? "没有肥料" : undefined}
                onClick={() => props.onFertilize(index)}
              >
                施肥
              </button>
            )}
          </>
        )}
      </div>

      {pickerOpen && isEmpty && (
        <div className="farm-plot__picker" role="menu" data-testid={`farm-picker-${index}`}>
          {seedlingCounts.size === 0 ? (
            <p className="farm-plot__picker-empty">暂无可种苗</p>
          ) : (
            [...seedlingCounts.entries()].map(([seedlingId, count]) => {
              const entry = SEEDLINGS.find((e) => e.seedlingId === seedlingId);
              if (!entry) return null;
              return (
                <button
                  key={seedlingId}
                  type="button"
                  className="farm-plot__picker-btn"
                  data-testid={`farm-seedling-${index}-${seedlingId}`}
                  onClick={() => {
                    props.onPlant(index, seedlingId);
                    setPickerOpen(false);
                  }}
                >
                  {entry.seedlingName}
                  <small>×{count}</small>
                </button>
              );
            })
          )}
          <button
            type="button"
            className="farm-plot__picker-cancel"
            onClick={() => setPickerOpen(false)}
          >
            取消
          </button>
        </div>
      )}
    </article>
  );
}

function summarizeEvent(event: { kind: string; text?: string }): string | null {
  if (event.kind !== "NARRATION" && event.kind !== "STATUS_MESSAGE") return null;
  const text = event.text;
  if (!text || !text.trim()) return null;
  return text;
}

function FarmScreen({ state }: { state: GameState }) {
  const applyIntentAction = useGameStateStore((s) => s.applyIntentAction);
  const pendingPrompt = useGameStateStore((s) => s.pendingPrompt);
  const cancelPrompt = useGameStateStore((s) => s.cancelPrompt);
  const setFarmScreenOpen = useGameStateStore((s) => s.setFarmScreenOpen);
  const setScreen = useSceneStore((s) => s.setScreen);

  const farm = getFarm(state);
  const enabled = plotCount(state);
  const sprinkler = hasPoolSprinkler(state);
  const hasWater = Boolean(state.varWater) || sprinkler;
  const hasFertilizer = hasItem(state, FARM_ITEM.肥料);
  const hasGardenKit = hasItem(state, FARM_ITEM.園芸用品一式);
  const weatherIndex = weatherIndexAtLocation(state, state.master.location);
  const weatherLabel = weatherName(weatherIndex);

  const seedlingCounts = useMemo(() => {
    const map = new Map<number, number>();
    for (const entry of SEEDLINGS) {
      const count = itemCount(state, entry.seedlingId);
      if (count > 0) map.set(entry.seedlingId, count);
    }
    return map;
  }, [state]);

  // The store keeps a live 418 prompt spec only while a bare COM418 is
  // pending. The screen uses its OWN option ids (`water:N` etc.) so the
  // handler's `runAction` decode is the single authority on settlement;
  // the spec is only a liveness signal + the harvest-all availability flag.
  const spec = pendingPrompt?.commandNo === 418 ? pendingPrompt.spec : null;
  const hasHarvestAll =
    spec?.options.some((o) => o.id === "harvestall") ?? false;

  const dispatch = useCallback(
    (optionId: string) => {
      // This screen dispatches self actions. Retire the old menu first so
      // the next render can recompute the available actions after settlement.
      if (spec) cancelPrompt();
      applyIntentAction({
        kind: "ISSUE_COMMAND",
        actor: 0,
        commandNo: 418,
        promptAnswer: pickOneAnswer(optionId),
      });
    },
    [applyIntentAction, cancelPrompt, spec],
  );

  const exit = useCallback(() => {
    setFarmScreenOpen(false);
    setScreen("mainGame");
  }, [setFarmScreenOpen, setScreen]);

  // When the store has no pending 418 spec (an action just settled), re-issue
  // a bare COM418 so the picker regenerates from the updated plots. This is
  // the same intercept the first opening used; it never settles (no answer),
  // so no time passes.
  const farmScreenOpen = useGameStateStore((s) => s.farmScreenOpen);
  useEffect(() => {
    if (spec || !farmScreenOpen) return;
    applyIntentAction({ kind: "ISSUE_COMMAND", actor: 0, commandNo: 418 });
  }, [spec, farmScreenOpen, applyIntentAction]);

  const narrationTail = useMemo(() => {
    const lines: string[] = [];
    for (let i = state.eventLog.length - 1; i >= 0 && lines.length < 6; i--) {
      const text = summarizeEvent(state.eventLog[i]!);
      if (text) lines.unshift(text);
    }
    return lines;
  }, [state.eventLog]);

  if (!hasGardenKit) {
    return (
      <main className="farm-screen" data-testid="farm-screen">
        <header className="farm-screen__header">
          <h1>家庭菜園</h1>
          <button type="button" onClick={exit}>退出</button>
        </header>
        <p className="farm-screen__blocked">需要 園芸用品一式 才能耕种。</p>
      </main>
    );
  }

  return (
    <main
      className="farm-screen"
      data-testid="farm-screen"
      data-weather-index={weatherIndex}
    >
      <header className="farm-screen__header">
        <div>
          <small>家庭菜園 / {state.master.location}</small>
          <h1>5 块田地 · {enabled} 块可用</h1>
        </div>
        <div className="farm-screen__weather">
          <span data-testid="farm-weather-label">天气：{weatherLabel}</span>
        </div>
        <button type="button" onClick={exit} data-testid="farm-exit">退出</button>
      </header>

      <section className="farm-screen__grid" aria-label="五畦菜园" data-testid="farm-grid">
        {Array.from({ length: 5 }, (_, index) => (
          <PlotCard
            key={index}
            index={index}
            plot={farm[index] ?? { type: 0, days: 0, grow: 0, dry: 0, food: 0, name: "" }}
            seedlingCounts={seedlingCounts}
            hasWater={hasWater}
            hasFertilizer={hasFertilizer}
            enabled={index < enabled}
            onPlant={(plotIndex, seedlingId) => dispatch(`plant:${plotIndex}:${seedlingId}`)}
            onWater={(plotIndex) => dispatch(`water:${plotIndex}`)}
            onHarvest={(plotIndex) => dispatch(`harvest:${plotIndex}`)}
            onUproot={(plotIndex) => dispatch(`uproot:${plotIndex}`)}
            onFertilize={(plotIndex) => dispatch(`fertilize:${plotIndex}`)}
          />
        ))}
      </section>

      <footer className="farm-screen__footer">
        <div className="farm-screen__resources">
          <span data-testid="farm-resource-water">{sprinkler ? "喷淋装置" : "打水"}：{hasWater ? "✓" : "—"}</span>
          <span data-testid="farm-resource-fertilizer">肥料：{hasFertilizer ? "✓" : "—"} ×{itemCount(state, FARM_ITEM.肥料)}</span>
          <span>苗：{seedlingCounts.size > 0 ? [...seedlingCounts.keys()].map((id) => SEEDLINGS.find((e) => e.seedlingId === id)?.seedlingName).join("、") : "—"}</span>
        </div>
        {hasHarvestAll && (
          <button
            type="button"
            className="farm-screen__harvestall"
            data-testid="farm-harvest-all"
            onClick={() => dispatch("harvestall")}
          >
            全部收获
          </button>
        )}
        <ol className="farm-screen__log" data-testid="farm-narration">
          {narrationTail.length === 0
            ? <li className="farm-screen__log-empty">还没有动作</li>
            : narrationTail.map((line, idx) => <li key={`${idx}-${line}`}>{line}</li>)}
        </ol>
      </footer>
    </main>
  );
}

export default FarmScreen;

/** Test seam — the compact read-only summary the screen derives from state.
 *  Kept module-level (no React) so unit tests can assert the rendering
 *  contract without mounting the component. */
export interface FarmSpec {
  enabledPlots: number;
  hasWater: boolean;
  hasFertilizer: boolean;
  ownedSeedlings: number;
  weatherIndex: number;
  canHarvestAll: boolean;
}

export function deriveFarmSpec(state: GameState): FarmSpec {
  const enabled = plotCount(state);
  const farm = getFarm(state);
  const canHarvestAll = farm.slice(0, enabled).some((p) => p.type > 0 && canHarvest(p));
  const weatherIndex = weatherIndexAtLocation(state, state.master.location);
  return {
    enabledPlots: enabled,
    hasWater: Boolean(state.varWater) || hasPoolSprinkler(state),
    hasFertilizer: hasItem(state, FARM_ITEM.肥料),
    ownedSeedlings: SEEDLINGS.filter((e) => hasItem(state, e.seedlingId)).length,
    weatherIndex,
    canHarvestAll,
  };
}
