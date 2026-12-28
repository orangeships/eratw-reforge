/**
 * Regional travel uses the original COLOR ASCII maps. Both point selection
 * and the directory share the scene graph. Only the runtime settles travel.
 *
 * P2-a: the map font is `map-gothic` (a subset of upstream MS Gothic — the
 * font COLOREDMAP renders with, DRAW_COLOREDMAP.ERB:28). The glyphs are
 * standard Unicode CJK (森/林/田/全角空格 …), NOT PUA; MS Gothic covers them
 * all at a uniform 1em advance so the grid never misaligns. The old
 * Saitamaar @font-face over-declared CJK ranges and rendered .notdef boxes.
 */

import { WalkRoute } from "./WalkRoute.js";
import { type FC, useState, useRef, useMemo, useLayoutEffect, useEffect } from "react";
import coloredMaps from "./colored-maps.bundle.json";
import { resolvePageColors } from "./map-palettes.js";
import { cellEmWidth } from "./map-cell-width.js";
import { isPlaceLabelGlyph, LABEL_TEXT_COLOR } from "./map-terrain.js";
import "./ascii/travel.css";
import { walkMinutes } from "../../../modernization/runtime/world/skip-move.js";
import { mapCanMove, mapCanApproachRoom } from "../../../modernization/runtime/world/map-can-move.js";
import { needsPrivateDoor } from "../../../modernization/runtime/world/private-door-state.js";
import { findPath, findPathForPlayer } from "./pathfind.js";
import { currentMapIdForLocation } from "./regions.js";
import {
  detectionOverlay,
  nextDetectionMode,
  canSensePresence,
  canSenseDirt,
  DETECTION_OFF,
  DETECTION_PRESENCE,
  DETECTION_DIRT,
  type DetectionMode,
  type DetectionCell,
} from "../../../modernization/runtime/world/detection.js";
import type { GameState } from "../../../modernization/runtime/state/game-state.js";

interface RoomCell {
  num: string;
  locationId: number;
  location: string | null;
  row: number;
  col: number;
  /** Arrow-marked jump symbol to the same spot on another page (see builder). */
  jump?: boolean;
  /** Authoritative area page (from MAP_AREASELECT); see builder. */
  areaPage?: number;
  /** P1-#4 Slice B — the per-cell zone hint (P1-#4 Slice A's
   *  `*_ZoneOf` result, or `null` for unbuilt maps / unmapped rooms).
   *  Used by `ColoredMapView` to highlight the player's current zone
   *  cluster. `null` when the location has no zone descriptor. */
  zone?: string | null;
}
interface MapPage {
  name: string;
  page: number;
  mapId: number;
  chars: string[][];
  colors: string[][];
  /** P2-b: raw MAPROW_COLORS tokens per cell (terrain name / hex / "" = inherit),
   *  resolved at runtime by `resolvePageColors` against the seasonal palette.
   *  Optional (older bundles lack it → fall back to `colors`). */
  colorNames?: string[][];
  rooms: RoomCell[];
}
const MAPS = coloredMaps as Record<string, MapPage[]>;
const MAP_KEY_BY_ID = new Map<number, string>([
  [0, "HAKUREI"],
  [1, "TEMPLE"],
  [2, "SATO"],
  [3, "KOUMAKAN"],
  [4, "TIKURIN"],
  [5, "FOREST"],
  [6, "MEIKAI"],
  [7, "SANROKU"],
  [8, "SUMMIT"],
  [9, "CHIREIDEN"],
  [10, "TUKI"],
]);

const MAP_TITLE_BY_KEY = new Map<string, string>([
  ["HAKUREI", "博麗神社"],
  ["TEMPLE", "命蓮寺"],
  ["SATO", "人間之里"],
  ["KOUMAKAN", "紅魔館"],
  ["TIKURIN", "迷途竹林"],
  ["FOREST", "魔法之森"],
  ["MEIKAI", "三途之川～冥界"],
  ["SANROKU", "妖怪之山(山麓)"],
  ["SUMMIT", "妖怪之山(山頂)"],
  ["CHIREIDEN", "地底"],
  ["TUKI", "夢之世界～月"],
]);

// Use the source page number, not its array index (shrine page 5 has no art).
const PAGE_NAMES: Record<string, string[]> = {
  HAKUREI: ["神社本堂", "神社内院", "梦幻遗迹", "三妖精之家", "", "神社周边"],
  TEMPLE: ["命莲寺", "神灵庙"],
  SATO: ["村内", "住宅", "铃奈庵", "鲵吞亭"],
  KOUMAKAN: ["雾之湖", "红魔馆一层", "红魔馆内", "废洋馆"],
  TIKURIN: ["永远亭", "梦幻馆", "竹林周边"],
  FOREST: ["林间", "人偶洋馆", "魔理沙宅", "艾伦的店"],
  MEIKAI: ["彼岸", "是非曲直厅", "白玉楼", "八云邸", "畜生界"],
  SANROKU: ["山麓", "秋姐妹的家", "仙人宅下层", "仙人宅上层", "圣域", "浅间净秽山"],
  SUMMIT: ["山顶", "守矢神社", "天界", "比那名居邸", "饭纲丸邸"],
  CHIREIDEN: ["地灵殿", "旧都", "灼热地狱"],
  TUKI: ["月之世界", "绵月亭", "哆来咪宅", "纯狐邸"],
};
function pageTitle(page: MapPage) {
  return PAGE_NAMES[page.name]?.[page.page - 1] || `分图 ${page.page}`;
}

/** Which bundled map a location string belongs to. */
function mapNameForLocation(loc: string): string | null {
  const mapId = currentMapIdForLocation(loc);
  return mapId === null ? null : (MAP_KEY_BY_ID.get(mapId) ?? null);
}

/**
 * Readable short room name for the overlay legend (P-12). Even with the
 * map-gothic font (P2-a), the terrain glyphs are pictographs (森/▲/≡) and
 * don't name the place, so we surface the location string's room part —
 * the part after the colon ("人間之里:寺子屋" → "寺子屋"), or the whole
 * string for a map root ("人間之里"). No font needed.
 */
function shortRoomName(loc: string): string {
  const i = loc.indexOf(":");
  return i >= 0 ? loc.slice(i + 1) : loc;
}

interface Props {
  currentLocation: string;
  onMove: (commandNo: number) => void;
  /** commandNo → toLocation for the moves available from here (scene exits). */
  moveCommands: Array<{ commandNo: number; toLocation: string }>;
  /** Walk a whole path (multi-hop) to a clicked room. When provided, ANY
   *  reachable room is clickable (not just adjacent ones) — the original
   *  map's "click a spot and go there" pathfinding. The argument is the
   *  ordered room list `[first hop … destination]` (Phase D #9 SKIP_MOVE: the
   *  walk engine narrates pass-through encounters per room). Falls back to
   *  single-hop `onMove` when absent. */
  onMovePath?: (rooms: string[]) => void;
  /** Open the global world map (COM604[99] 移動至其他地域). Lets the player
   *  leave this region for another from inside the map page. Optional: when
   *  absent the button isn't rendered (keeps map-only test renders green). */
  onOpenWorldMap?: () => void;
  onClose?: () => void;
  /** P1-1 (实玩反馈 #10): 「返回自宅」 — issue COM 10703 (move-to-home) to
   *  deposit the master at `homeLocation`. Mirrors upstream COM400 移動's
   *  `[0] 返回私室`. Optional; when absent the button isn't rendered. */
  onReturnHome?: () => void;
  /** Whether 返回自宅 is actionable (false when already at home). */
  canReturnHome?: boolean;
  /** P2-b: the current season (1=spring…4=winter) to recolor terrain. When
   *  omitted, falls back to the bundle's baked spring `colors` (legacy). */
  season?: number;
  /** Phase C (实玩反馈 #3) — the live game state, for the 察知 (sensing) map
   *  overlays (presence / dirt coloring, @GETMAP/DRAW_MAP.ERB). Optional: when
   *  absent the 察知 toggle isn't rendered (keeps map-only test renders green). */
  gameState?: GameState;
}

const DETECTION_LABEL: Record<DetectionMode, string> = {
  [DETECTION_OFF]: "察知:关",
  [DETECTION_PRESENCE]: "察知:气配",
  [DETECTION_DIRT]: "察知:污秽",
};

const ColoredMapView: FC<Props> = ({ currentLocation, onMove, moveCommands, onMovePath, onOpenWorldMap, onClose, onReturnHome, canReturnHome, season, gameState }) => {
  const mapName = mapNameForLocation(currentLocation);
  const pages = mapName ? MAPS[mapName] : undefined;

  /**
   * The canonical page to view a location from. The upstream artist splits a
   * map by AREA, not by glyph: shrine 参道(22) is area-page 6 (神社周辺), but a
   * 22 glyph is also drawn on pages 1/3/4 as a jump symbol. So the FIRST page
   * that draws the glyph is NOT the right page — `MAP_AREASELECT` is. Each
   * room cell carries its authoritative `areaPage`; we resolve to that page
   * (its index in `pages`), with fallbacks:
   *   1. areaPage (if that page is actually drawn),
   *   2. the first page where the location appears as a REAL (non-jump) room,
   *   3. the first page that draws it at all,
   *   4. null (stay put).
   * Fallback 1 covers undrawn area pages (e.g. shrine 大別墅 area-page 5 has
   * no COLOREDMAP art; 大广场(68) falls through to page 6 which draws it).
   */
  function realPageForLocation(loc: string): number | null {
    if (!pages) return null;
    // Collect this location's areaPage (rooms share it) + every page that
    // draws it, tracking whether any drawing is a real (non-jump) room.
    let areaPage: number | undefined;
    let firstReal = -1;
    let firstAny = -1;
    for (let i = 0; i < pages.length; i++) {
      const rooms = pages[i]!.rooms;
      const match = rooms.find((r) => r.location === loc);
      if (!match) continue;
      if (areaPage === undefined) areaPage = match.areaPage;
      if (firstAny < 0) firstAny = i;
      if (firstReal < 0 && !match.jump) firstReal = i;
    }
    if (areaPage !== undefined) {
      const idx = pages.findIndex((p) => p.page === areaPage);
      if (idx >= 0) return idx;
    }
    if (firstReal >= 0) return firstReal;
    return firstAny >= 0 ? firstAny : null;
  }

  // Default to the canonical page for the current room; fall back to page 0.
  const initialIdx = (() => {
    if (!pages) return 0;
    return realPageForLocation(currentLocation) ?? 0;
  })();
  const [pageIdx, setPageIdx] = useState(initialIdx);
  const [preview, setPreview] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const [magnify, setMagnify] = useState(false);
  const directory = useMemo(() => {
    const rooms = new Map<string, RoomCell>();
    for (const sheet of pages ?? []) for (const r of sheet.rooms) {
      if (r.location && (!rooms.has(r.location) || rooms.get(r.location)?.jump)) rooms.set(r.location, r);
    }
    return [...rooms.values()];
  }, [pages]);
  const walkEnabled = !!onMovePath;
  const pathByLoc = useMemo(() => {
    const paths = new Map<string, string[]>();
    if (walkEnabled) for (const room of directory) {
      const loc = room.location!;
      if (loc === currentLocation) continue;
      const steps = gameState ? findPathForPlayer(gameState, loc) : findPath(currentLocation, loc);
      if (steps?.length) paths.set(loc, steps.map(step => step.toLocation));
    }
    return paths;
  }, [currentLocation, directory, walkEnabled, gameState]);

  function browse(index: number) {
    setPreview(null);
    setQuery("");
    setPageIdx(index);
  }

  // 察知模式 (FLAG:察知模式) overlay selector. Current-map presence is always
  // available; the optional dirt overlay still needs its dedicated talent.
  const [detectMode, setDetectMode] = useState<DetectionMode>(DETECTION_OFF);
  const canSense =
    !!gameState && (canSensePresence(gameState) || canSenseDirt(gameState));

  // Only index information exposed by the active Runtime overlay.
  const overlayByLoc = useMemo(() => {
    const cells = new Map<string, DetectionCell>();
    if (gameState && detectMode !== DETECTION_OFF) for (const room of directory) {
      const loc = room.location!;
      const cell = detectionOverlay(gameState, loc, detectMode);
      if (cell) cells.set(loc, cell);
    }
    return cells;
  }, [directory, gameState, detectMode]);

  const matching = term ? directory.filter(room => {
    const loc = room.location!;
    const people = detectMode === DETECTION_PRESENCE
      ? overlayByLoc.get(loc)?.title.split("\n").map(line => line.split(" ")[0]).join(" ") : "";
    return [loc, room.num, String(room.locationId), people === "谁都不在" ? "" : people]
      .some(text => text?.toLowerCase().includes(term));
  }) : [];
  const focus = preview ?? matching[0]?.location;
  const sheetIndex = term && focus ? realPageForLocation(focus) ?? pageIdx : pageIdx;
  const page = pages?.[sheetIndex % pages.length];
  const listed = term ? matching : page?.rooms.filter(room => room.location) ?? [];
  const selected = page?.rooms.find(r => r.location === focus) ?? listed.find(r => r.location === focus);

  // When the player navigates (currentLocation changes), follow them to the
  // canonical page for the new location. Does not override manual ◀/▶
  // browsing between moves (the effect only fires on a real location change).
  useEffect(() => {
    const i = realPageForLocation(currentLocation);
    browse(i ?? 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLocation]);

  // Fit both axes inside the available map pane. Tiny panes can scroll.
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [cellPx, setCellPx] = useState(15);
  // The grid's true width in em = the widest row's summed cell advances (NOT
  // the array length — a row of half-width digits is narrower than its cell
  // count). cellPx is px-per-em, so `containerWidth / gridEmWidth` makes the
  // widest row exactly fill the width.
  const gridRows = page?.chars.length ?? 1;
  const gridEmWidth =
    page
      ? Math.max(
          1,
          ...page.chars.map((row) =>
            row.reduce((s, g) => s + cellEmWidth(g), 0),
          ),
        )
      : 1;
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () => {
      const w = el.clientWidth - 12;
      const h = el.clientHeight - 12;
      if (w > 0 && h > 0) setCellPx(Math.max(4, Math.min(27, Math.floor(Math.min(w / gridEmWidth, h / gridRows) * 2) / 2)));
    };
    // ResizeObserver may be absent (jsdom / very old browsers); the one-shot
    // fit() above still scales to the initial width, so degrade gracefully.
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [gridEmWidth, gridRows, page]);

  if (!page || !pages) {
    return (
      <div className="colored-map" data-testid="colored-map">
        {onClose && <button onClick={onClose}>[返回场景]</button>}
        <div className="colored-map__empty">（此地图暂无彩图数据）</div>
      </div>
    );
  }


  // P1-#4 Slice B — collect the player-zone's member-rooms for the
  // highlight pass. The bundle stamps every cell with a `zone` field
  // (P1-#4 Slice A's per-map *_ZoneOf result, or null). We invert it
  // here so the JSX can do a single Set lookup per cell.
  const playerZone = (() => {
    if (!gameState) return null;
    const here = gameState.master?.location;
    if (!here) return null;
    for (const rm of page.rooms) {
      if (rm.location === here) return rm.zone ?? null;
    }
    return null;
  })();
  const inZoneRoomSet = (() => {
    if (!playerZone) return new Set<string>();
    const out = new Set<string>();
    for (const rm of page.rooms) {
      if (rm.zone === playerZone) out.add(rm.location!);
    }
    return out;
  })();

  // P2-b: resolve the per-cell RGB grid from the raw `colorNames` + the
  // current season. Falls back to the baked spring `colors` when season is
  // unknown or the page has no colorNames (older bundles).
  const resolvedColors =
    season != null && page.colorNames
      ? resolvePageColors(page.colorNames, season)
      : page.colors;

  // location → single-hop move commandNo (adjacent scene exits).
  const moveByLoc = new Map(moveCommands.map((m) => [m.toLocation, m.commandNo]));



  /** Resolve the click action for a room: walk the full path if we have one,
   *  else the single adjacent hop, else nothing. For a jump-symbol room (an
   *  arrow-marked cell that points to the same spot on another page), also
   *  switch the view to that destination page — the symbol is a page link,
   *  not a real location on this page, so even when no walk path exists the
   *  click should carry the player to the adjacent area's view. */
  function moveToRoom(room: RoomCell): void {
    const loc = room.location;
    if (!loc) return;
    if (room.jump) {
      const dest = realPageForLocation(loc);
      if (dest !== null) browse(dest);
    }
    const path = pathByLoc.get(loc);
    if (path && onMovePath) { onMovePath(path); return; }
    const hop = gameState?.privateAccess?.enabled ? undefined : moveByLoc.get(loc);
    if (hop !== undefined) onMove(hop);
  }
  function isClickable(loc: string | null, isCurrent: boolean, jump = false): boolean {
    if (!loc || isCurrent) return false;
    // A jump symbol is always clickable — it at least switches the view to
    // the destination page, even when no walk path is wired.
    if (jump) return true;
    return pathByLoc.has(loc) || (!gameState?.privateAccess?.enabled && moveByLoc.has(loc));
  }

  // Index room cells by "row,col" of BOTH digit cells so the grid renderer
  // can mark them. Maps each digit cell to its room.
  const roomByCell = new Map<string, RoomCell>();
  for (const r of page.rooms) {
    roomByCell.set(`${r.row},${r.col}`, r);
    roomByCell.set(`${r.row},${r.col + 1}`, r);
  }

  const goal = selected?.location ?? currentLocation;
  const path = pathByLoc.get(goal);
  const route = [currentLocation, ...(path ?? (moveByLoc.has(goal) ? [goal] : []))];
  const doorGoal = !!gameState && needsPrivateDoor(gameState, goal);
  const gate = gameState && selected && goal !== currentLocation
    ? doorGoal ? mapCanApproachRoom(gameState, goal) : mapCanMove(gameState, goal, gameState.master) : null;
  const hops = route.length - 1;
  const coords = new Map<string, string>();
  for (const room of page.rooms) {
    if (!room.location || (room.jump && coords.has(room.location))) continue;
    const row = page.chars[room.row]!;
    const x = row.slice(0, room.col).reduce((width, ch) => width + cellEmWidth(ch), 0);
    coords.set(room.location, `${x + .5},${room.row + .5}`);
  }
  // A page can omit the middle rooms. Never draw a shortcut over a missing hop.
  const segments = route.slice(1).flatMap((loc, i) => {
    const a = coords.get(route[i]!);
    const b = coords.get(loc);
    return a && b ? [`M${a} L${b}`] : [];
  });
  const status = doorGoal && path ? `到门前　约 ${walkMinutes(Math.max(0, hops - 1), gameState)} 分钟`
    : gate && !gate.can ? gate.message || "目前无法进入"
    : goal === currentLocation ? "当前位置"
    : path ? `${hops} 步　约 ${walkMinutes(hops, gameState)} 分钟`
    : hops ? "相邻出口" : selected?.jump ? "查看分图" : "暂不可达";
  function aim(loc: string) {
    setPreview(loc);
  }
  return (
    <div className="colored-map travel-map" data-testid="colored-map">
      <div className="colored-map__header">
        {onClose && (
          <button type="button" data-testid="map-close" onClick={onClose}>
            [返回场景]
          </button>
        )}
        <button
          onClick={() => browse((sheetIndex - 1 + pages.length) % pages.length)}
          disabled={pages.length <= 1}
          aria-label="上一页"
        >
          ◀
        </button>
        <h3>
          {MAP_TITLE_BY_KEY.get(mapName ?? "") ?? "地圖"} 地图 {sheetIndex + 1}
          {pages.length > 1 ? ` / ${pages.length}页` : ""}
        </h3>
        <button
          onClick={() => browse((sheetIndex + 1) % pages.length)}
          disabled={pages.length <= 1}
          aria-label="下一页"
        >
          ▶
        </button>
        {onOpenWorldMap && (
          <button
            type="button"
            className="colored-map__open-world"
            data-testid="map-open-world-map"
            onClick={onOpenWorldMap}
          >
            [移动到其他地点]
          </button>
        )}
        {onReturnHome && (
          <button
            type="button"
            className="colored-map__open-world"
            data-testid="map-return-home"
            disabled={!canReturnHome}
            title={canReturnHome ? "回到自宅（自室）" : "已在自宅"}
            onClick={onReturnHome}
          >
            [返回自宅]
          </button>
        )}
        <button type="button" aria-pressed={magnify} onClick={() => setMagnify(value => !value)}>
          {magnify ? "[全图]" : "[放大]"}
        </button>
        {gameState && (
          <button
            type="button"
            className="colored-map__detect"
            data-testid="map-detect-toggle"
            data-mode={detectMode}
            disabled={!canSense}
            title={
              canSense
                ? "切换察知模式（关→气配→污秽）"
                : "需要 居場所察知 / 汚部屋察知 素质（由好感度奖励解锁）"
            }
            onClick={() => { setPreview(null); setDetectMode(m => nextDetectionMode(m)); }}
          >
            [{DETECTION_LABEL[detectMode]}]
          </button>
        )}
      </div>

      <nav className="travel-tabs" aria-label="区域分图">
        {pages.map((sheet, i) => <button type="button" key={sheet.page}
          aria-current={sheet === page ? "page" : undefined} onClick={() => browse(i)}>
          {i === initialIdx ? "◆ " : ""}{pageTitle(sheet)}
        </button>)}
      </nav>
      <div className="travel-columns">
      <div className="travel-sheet" ref={wrapRef}>
      <div
        className="colored-map__grid"
        data-testid="colored-map-grid"
        style={{ fontSize: `${magnify ? Math.max(18, cellPx * 1.5) : cellPx}px`, width: `${gridEmWidth}em` }}>
        {segments.length > 0 && <svg className="travel-trail" aria-hidden="true"
          viewBox={`0 0 ${gridEmWidth} ${gridRows}`} data-testid="map-trail">
          <path d={segments.join(" ")} /><path d={segments.join(" ")} />
        </svg>}
        {page.chars.map((rowChars, r) => (
          <div className="colored-map__row" key={r}>
            {rowChars.map((glyph, c) => {
              const room = roomByCell.get(`${r},${c}`);
              const isCurrent = room?.location === currentLocation;
              const loc = room?.location ?? null;
              const clickable = isClickable(loc, isCurrent, room?.jump);
              const hops = loc ? pathByLoc.get(loc)?.length : undefined;
              // Parity QA P-19 — room-number cells ship `#000000` in the
              // bundle (pure black on a black map = invisible, the "编号还是黑的"
              // bug). Force a readable color for room cells: gold=current,
              // green=clickable, white=other. Non-room terrain keeps its
              // bundle color.
              // Phase C: an active 察知 overlay recolors the room cell
              // (presence/dirt) ahead of the current/clickable scheme.
              const ov = loc ? overlayByLoc.get(loc) : undefined;
              const color = room
                ? ov && ov.color
                  ? ov.color
                  : isCurrent
                    ? "#ffe680"
                    : clickable
                      ? "#9be8a8"
                      : "#e6edf3"
                : isPlaceLabelGlyph(glyph)
                  ? // Place-name label text drawn into the art (小兔姬/警察署…):
                    // force readable, ignoring the art's dark palette color, so
                    // location names are never invisible. Terrain keeps its color.
                    LABEL_TEXT_COLOR
                  : (resolvedColors[r]?.[c] ?? "#888");
              // Render full-width space as a non-breaking full-width blank.
              const ch = glyph === "" || glyph === " " ? "　" : glyph;
              // Enforce the upstream grid width per cell (see cellEmWidth):
              // the box, not the font advance, decides the column — immune to
              // font-fallback for glyphs the map-gothic subset lacks.
              const emW = cellEmWidth(glyph);
              return (
                <span
                  key={c}
                  className={
                    "colored-map__cell" +
                    (room ? " colored-map__cell--room" : "") +
                    (isCurrent ? " colored-map__cell--current" : "") +
                    (clickable ? " colored-map__cell--clickable" : "") +
                    // P1-#4 Slice B — highlight every member room of the
                    // player's current zone. The bundle's `zone` field
                    // carries the per-cell zone hint; we collect
                    // master.location's zone member-rooms here so the
                    // outer map can dim non-zone cells visually. The
                    // current cell is upgraded to --in-zone-current for
                    // a brighter ring.
                    (inZoneRoomSet.has(loc ?? "")
                      ? isCurrent
                        ? " colored-map__cell--in-zone-current"
                        : " colored-map__cell--in-zone"
                      : "")
                  }
                  data-route={loc && loc === currentLocation ? "start" : loc && loc === goal ? "goal"
                    : loc && route.includes(loc) ? "via" : undefined}
                  onMouseEnter={loc ? () => aim(loc) : undefined}
                  data-room={room?.location ?? undefined}
                  data-testid={room ? "colored-map-room" : undefined}
                  style={{
                    color,
                    width: `${emW}em`,
                    cursor: clickable ? "pointer" : undefined,
                  }}
                  title={
                    loc
                      ? loc +
                        (room?.jump
                          ? "（跳转至该地点详图）"
                          : isCurrent
                            ? "（当前）"
                            : clickable
                              ? hops && hops > 1
                                ? `（点击前往·${hops}步）`
                                : "（点击前往）"
                              : "") +
                        (ov ? "\n" + ov.title : "")
                      : undefined
                  }
                  onClick={clickable && loc && room ? () => moveToRoom(room) : undefined}
                >
                  {ch}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      </div>
      <aside className="travel-index">
        <div className="travel-plan" data-testid="map-plan">
          <div><strong>{selected && goal !== currentLocation ? `${selected.num}　` : "◆ "}{shortRoomName(goal)}</strong>
            <span>{status}</span></div>
          <div className="travel-steps" title={route.map(shortRoomName).join(" › ")}>
            {route.length > 1 ? <WalkRoute route={route} current={0} />
              : goal === currentLocation ? "指向编号预览路线，点选即可出发" : shortRoomName(currentLocation)}
          </div>
          <div className="travel-sense" title={overlayByLoc.get(goal)?.title}>
            {overlayByLoc.get(goal)?.title.replaceAll("\n","　") ?? (detectMode === DETECTION_DIRT ? "尚未习得污秽察知" : "开启气配察知可查找人物")}
          </div>
        </div>
        <label className="travel-search">⌕
          <input type="search" aria-label="搜索区域地点" value={query}
            placeholder={detectMode === DETECTION_PRESENCE ? "地点、编号或人名" : "查找本区域地点或编号"}
            onChange={event => { setPreview(null); setQuery(event.target.value); }} />
          <span>{listed.length} 处</span>
        </label>
      <div className="colored-map__rooms" data-testid="colored-map-roomlist" key={term || page.page}>
        {!listed.length && <p>未找到地点</p>}
        {listed
          .map((r) => {
            const loc = r.location!;
            const isCurrent = loc === currentLocation;
            const clickable = isClickable(loc, isCurrent, r.jump);
            const hops = pathByLoc.get(loc)?.length;
            const ov2 = overlayByLoc.get(loc);
            return (
              <div className="travel-row" key={`${loc}:${r.row},${r.col}`}>
              <button
                type="button"
                className={
                  "colored-map__roombtn" +
                  (isCurrent ? " colored-map__roombtn--current" : "") +
                  (clickable ? " colored-map__roombtn--clickable" : "") +
                  (r.jump ? " colored-map__roombtn--jump" : "")
                }
                onMouseEnter={() => aim(loc)}
                onFocus={() => aim(loc)}
                data-preview={goal === loc || undefined}
                data-room={loc}
                data-testid="colored-map-roomlabel"
                disabled={!clickable}
                style={ov2?.color ? { color: ov2.color } : undefined}
                title={
                  (r.jump
                    ? `跳转至「${shortRoomName(loc)}」详图`
                    : isCurrent
                      ? "当前所在"
                      : clickable
                        ? hops && hops > 1
                          ? `点击前往（${hops}步）`
                          : "点击前往"
                        : "当前无法直接前往") + (ov2 ? "\n" + ov2.title : "")
                }
                onClick={clickable ? () => moveToRoom(r) : undefined}
              >
                <span className="travel-num">{r.num}</span>
                <span>{r.jump ? "↦ " : ""}{shortRoomName(loc)}
                {term && <small>　{pageTitle(pages[realPageForLocation(loc) ?? 0]!)}</small>}
                {ov2?.title && ov2.title !== "谁都不在" && <small className="travel-names">{ov2.title.replaceAll("\n","　")}</small>}
                </span>
                <span>{isCurrent ? "当前" : hops ? `${hops}步` : clickable ? "›" : "—"}</span>
              </button>
              {!isCurrent && <button type="button" className="travel-peek"
                aria-label={`预览到${shortRoomName(loc)}的路线`} onClick={() => aim(loc)}>路线</button>}
              </div>
            );
          })}
      </div>

      </aside>
      </div>
      <div className="colored-map__legend">
        {detectMode === DETECTION_PRESENCE
          ? "察知·气配：橙=工作　蓝=睡眠　粉=在场　绿=自己　（悬停看谁在）"
          : detectMode === DETECTION_DIRT
            ? "察知·污秽：绿=干净 → 黄 → 品红 → 红=最脏　（悬停看清洁度）"
            : "朱色 ◆ 当前位置　金色 ◇ 目的地　↦ 跨页地点　·　途中遇人可能停下"}
      </div>
    </div>
  );
};

export default ColoredMapView;
