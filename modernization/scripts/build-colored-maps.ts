/**
 * Phase 8 (Slice 8) — build-colored-maps.
 *
 * Extracts the upstream COLOR map ASCII art (`ERB/COLOREDMAPS/COLOREDMAP_*.ERB`)
 * into a tracked bundle `web/app/game/colored-maps.bundle.json` that the
 * `ColoredMapView` renders: a faithful full-width character grid + per-cell
 * RGB color + clickable room-number cells. Same tracked-bundle pattern as
 * `build-scenes` / `build-charas` / `build-commands`.
 *
 * === The upstream format (verified) ===
 * Each `@COLOREDMAP_<NAME>_<page>(AA, MAPROW_COLORS)` function holds:
 *   - `AA:00 ... AA:NN`  — one row each, cells split on U+200B (zero-width space).
 *     A cell is a full-width glyph (森/■/┃ etc.). These are standard Unicode
 *     CJK + box-drawing, NOT PUA; upstream renders them with MS Gothic
 *     (DRAW_COLOREDMAP.ERB:28). The web build subsets msgothic.ttc into
 *     map-gothic.woff2 (see subset-map-font.py) so glyphs render correctly.
 *     The COLOR carries the terrain semantics, per the user's note "a green
 *     火 glyph means forest". U+3000 (full-width space) = empty ground.
 *   - `MAPROW_COLORS:00 ... :NN` — same rows, cells split on `,`. A cell is
 *     either a hex `0xRRGGBB`, a named season/animation color (floral/sakuran/
 *     bamboo-family/water/still/etc), `def`, or **empty = inherit the last non-empty
 *     color to the left** (this is how one `floral` paints a whole forest run).
 *   - Room cells: two adjacent single-digit cells (e.g. `0`,`6`) = room "06".
 *     Room id = pageMapId*100 + number; the room-number cells are the
 *     clickable move targets.
 *   - Some pages re-define rows inside `IF FLAG:住宿人物 ... ENDIF` (alternate
 *     lodger layout) — we take the FIRST (default) definition only.
 *
 * === Color resolution (faithful static spring) ===
 * Upstream colors are seasonal gradients (`SEASONALCOLORS`, 4 seasons × 12
 * terrain types) + animation colors. We resolve to a fixed **spring (DAY:2=1)**
 * palette — a faithful static snapshot (no animation / snow / 気配 / 汚れ
 * overlays, which are runtime-state effects, deferred). Hex colors pass
 * through; named colors map via SPRING_PALETTE.
 *
 * Room-number → location: shrine (mapId 0) via `SHRINE_ROOM_PROPS` pNum
 * (`P<n>`); village (mapId 2) via the gen-village `num` (location id = 200+n).
 * We read those from the existing data so the click targets stay in sync.
 *
 * Run: `pnpm build-colored-maps`.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
// P1-#4 Slice B — per-cell zone hint for the ColoredMapView highlight.
// Imported from the runtime's single source of truth (P1-#4 Slice A
// committed d3ecca1e). Self-contained resolver: each mapId's *_ZoneOf
// function returns the zone descriptor for a given location string.
import {
  shrineZoneOf,
  myourenZoneOf,
  koumakanZoneOf,
  tikurinZoneOf,
  villageZoneOf,
} from "../runtime/world/odekake.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const mapsDir = path.resolve(here, "../../eratw-sub-modding-main/ERB/COLOREDMAPS");
const outFile = path.resolve(here, "../../web/app/game/colored-maps.bundle.json");
const roomCatalogOutFile = path.resolve(here, "../runtime/world/room-catalog.generated.ts");
const roomCatalogDocOutFile = path.resolve(here, "../docs/ROOM-CATALOG.md");

const ZWSP = "​";

/**
 * Spring (DAY:2=1) palette for the named colors. Derived from
 * `SEASONALCOLORS` (DRAW_COLOREDMAP.ERB:405) — the spring entry of each
 * terrain offset — plus representative statics for the animation names.
 * Faithful spring snapshot; animation/snow variants deferred.
 *
 * SEASONALCOLORS spring rows (offset+1, the DAY:2=1 column):
 *   florad+1=0x64963C floral+1=0xA0D264 floran+1=0x82B450 floras+1=0x3C7828
 *   bambood+1=0x2D2D00 ... sakurad+1=0xF096C8 sakural+1=0xD26496
 *   sakuran+1=0xA03C64 sakuras+1=0x5A283C
 * (The table is grouped 4-per-terrain: d/l/n/s = dark/light/normal/shadow.)
 */
const SPRING_PALETTE: Record<string, string> = {
  // flowers / grass (spring greens)
  florad: "#64963C",
  floral: "#A0D264",
  floran: "#82B450",
  floras: "#3C7828",
  // bamboo
  bambood: "#2D2D00",
  bambool: "#787800",
  bamboon: "#4B4B00",
  bamboos: "#141400",
  // sakura (spring blossom pinks)
  sakurad: "#F096C8",
  sakural: "#D26496",
  sakuran: "#A03C64",
  sakuras: "#5A283C",
  // ground / paving (earthy)
  ground: "#9C7850",
  paving: "#A0A0A0",
  // water family (ANIMATIONCOLORS representative)
  water: "#336688",
  still: "#225577",
  tides: "#447799",
  // misc animation/fixed
  flower: "#FF66CC",
  flowers: "#FF99FF",
  flame: "#FF6600",
  spray: "#EEEEEE",
  fall: "#CC6600",
  def: "#C8C8C8",
};

/** Forest/wall fallbacks for raw glyphs without an explicit color. */
const DEFAULT_COLOR = "#3C4A2A"; // dark forest-ish neutral

/**
 * P1-#4 Slice B — per-map zone resolver used at build-time to attach a
 * `zone` field to every room cell. The runtime's `zoneOf(location)`
 * (P1-#4 Slice A) is the single source of truth; this helper routes the
 * lookup by mapId and returns `null` for unbuilt maps / unmapped
 * locations. The build-time output writes `zone` into the bundle so the
 * `ColoredMapView` can highlight member rooms without re-running the
 * runtime import.
 */
function resolveZoneForMapId(mapId: number, location: string): string | null {
  switch (mapId) {
    case 0:
      return shrineZoneOf(location);
    case 1:
      return myourenZoneOf(location);
    case 2: {
      const z = villageZoneOf(location);
      return z;
    }
    case 3:
      return koumakanZoneOf(location);
    case 4:
      return tikurinZoneOf(location);
    default:
      return null; // 5/6/7/8/9/10/11 unbuilt
  }
}

interface RoomCell {
  /** Map-local room number, e.g. "06". */
  num: string;
  /** Absolute location id (mapId*100 + number). */
  locationId: number;
  /** The runtime location string this room maps to (e.g. "神社:本堂"), or
   *  null if we don't model a scene there (the art shows the full grounds;
   *  un-modeled spots render but aren't clickable). */
  location: string | null;
  row: number;
  /** First (tens) digit cell column; the ones digit is col+1. */
  col: number;
  /** True when an arrow glyph (←↑→↓↖↗↙↘) sits beside the digits — the
   *  upstream artist's marker that this numbered cell is a JUMP SYMBOL to
   *  the same numbered spot on an adjacent area's page, NOT a real location
   *  on this page. The same `location` string appears on the destination
   *  page as a non-jump room; clicking the symbol should switch pages +
   *  navigate there, not stay on this page. */
  jump?: boolean;
  /** The authoritative colored-map PAGE this location shows on, from
   *  `MAP_AREASELECT_<mapId>` (upstream area→page function). The viewer
   *  follows this when the player stands at / jumps to the location, rather
   *  than the first page that draws the glyph (which is wrong: e.g. shrine
   *  参道(22) is area-page 6 神社周辺, but a 22 glyph also appears on pages
   *  1/3/4 as a jump symbol). Undefined when no area map was parsed. */
  areaPage?: number;
}

/** Arrow glyphs the upstream map uses to mark jump-symbol room cells. */
const JUMP_ARROWS = new Set(["←", "↑", "→", "↓", "↖", "↗", "↙", "↘"]);

/**
 * Build the locationId → location-string map from the existing data sources
 * (no new source of truth): shrine via `shrine-rooms.ts` pNum (`P<n>` →
 * location id n, mapId 0), village via `gen-village-scenes.mjs` `num` (id =
 * the num itself, which is already 2xx → mapId 2). Parsed by regex to avoid
 * importing TS/mjs into this Node script.
 */
async function buildLocationMap(): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  // Shrine: pair `location: "神社:…"` with the following `pNum: "P<n>"`.
  const shrineSrc = await fs.readFile(
    path.resolve(here, "../runtime/command/comable/shrine-rooms.ts"),
    "utf8",
  );
  const shrineRe = /location:\s*"(神社:[^"]+)"[\s\S]*?pNum:\s*"P(\d+)"/g;
  for (let m; (m = shrineRe.exec(shrineSrc)); ) {
    out.set(Number(m[2]), m[1]!);
  }
  // Compact entries use `room("location", "label", "P<n>", ...)`.
  const shrineHelperRe = /room\(\s*"(神社:[^"]+)"\s*,\s*"[^"]+"\s*,\s*"P(\d+)"/g;
  for (let m; (m = shrineHelperRe.exec(shrineSrc)); ) {
    out.set(Number(m[2]), m[1]!);
  }
  // Village: `{ num: <n>, … name: "<kanji>" … }` → location "人間之里:<name>"
  // (root num 201 keeps the bare "人間之里"). The colon-suffix uses `locName`
  // when present, else `name`. Mirrors gen-village-scenes' location rule.
  const villageSrc = await fs.readFile(
    path.resolve(here, "./gen-village-scenes.mjs"),
    "utf8",
  );
  const rowRe = /\{\s*num:\s*(\d+),([^}]*)\}/g;
  for (let m; (m = rowRe.exec(villageSrc)); ) {
    const num = Number(m[1]);
    const rest = m[2]!;
    if (/root:\s*true/.test(rest)) {
      out.set(num, "人間之里");
      continue;
    }
    const locName = rest.match(/locName:\s*"([^"]+)"/);
    const name = rest.match(/name:\s*"([^"]+)"/);
    const label = (locName?.[1] ?? name?.[1]) || "";
    if (label) out.set(num, "人間之里:" + label);
  }

  // 命蓮寺 (mapId 1): `{ num: <n>, slug: "<s>", name: "<kanji>", displayName: "命蓮寺 <name>", intro: "…" }`
  // from gen-reiten-scenes.mjs. Prefix rule: P123-P134, P138-P139 → "霊廟:<name>";
  // P101-P122, P135-P137, P140 → "命蓮寺:<name>" (P101 root stays bare "命蓮寺").
  // Reuse the same regex shape (num + the block between braces).
  const reitenSrc = await fs.readFile(
    path.resolve(here, "./gen-reiten-scenes.mjs"),
    "utf8",
  );
  for (let m; (m = rowRe.exec(reitenSrc)); ) {
    const num = Number(m[1]);
    const rest = m[2]!;
    if (/root:\s*true/.test(rest)) {
      out.set(num, "命蓮寺");
      continue;
    }
    const name = rest.match(/name:\s*"([^"]+)"/);
    const label = name?.[1] || "";
    if (!label) continue;
    const prefix = (num >= 123 && num <= 134) || num === 138 || num === 139
      ? "霊廟"
      : "命蓮寺";
    out.set(num, prefix + ":" + label);
  }

  // 紅魔館・霧之湖 (mapId 3): room definitions are extracted from
  // ROOMSETTING_3.ERB and MOVEMENT_CAN_MOVE_03.ERB. Map P3NN → location
  // strings with appropriate prefixes (紅魔館/霧之湖/廃洋館).
  // P301正門→root "紅魔館", P343-348 霧之湖 zones, P334-342 廃洋館,
  // P302-P333 紅魔館 rooms.
  const rooms3: [number, string][] = [
    // Room settings: P<id>名称 = ... followed by GROUPMATCH attributes
    // Faithful to ERB/MOVEMENTS/物件関連/03紅魔館/ROOMSETTING_3.ERB CASE lines.
    [301, "正門"],
    [302, "庭"],
    [303, "守衛小屋"],
    [304, "空的小屋"],
    [305, "仓库"],
    [306, "後院"],
    [307, "東陽台"],
    [308, "西陽台"],
    [309, "大廳"],
    [310, "図書館"],
    [311, "帕秋莉私室"],
    [312, "小悪魔私室"],
    [313, "厨房"],
    [314, "食堂"],
    [315, "會客廳"],
    [316, "一層廁所"],
    // P317-318: not in ROOMSETTING_3 CASE lines (no room); skip.
    [319, "二階廊下"],
    [320, "咲夜私室"],
    [321, "空的部屋"],
    [322, "二層廁所"],
    [323, "妖精女僕的值班室"],
    [324, "大露台"],
    // P325: not in CASE lines; skip.
    [326, "蕾米莉亜私室"],
    [327, "小露台"],
    [328, "地下走廊"],
    [329, "倉庫"],
    [330, "使用人部屋"],
    [331, "地下室"],
    [332, "脱衣所"],
    [333, "大浴場"],
    // 廃洋館 (P334-342)
    [334, "廃洋館・入口"],
    [335, "廃洋館・大廳"],
    // P336: not in CASE lines; skip.
    [337, "廃洋館・廚房"],
    [338, "廃洋館・風呂"],
    [339, "廃洋館・二階廊下"],
    [340, "露娜薩私室"],
    [341, "梅露蘭私室"],
    [342, "莉莉卡私室"],
    // 霧之湖 (P343-348)
    [343, "湖畔"],
    [344, "蕾蒂的冰屋"],
    [345, "琪露諾的冰屋"],
    [346, "大妖精の棲家"],
    // P347: not in CASE line as separate room name (it's "霧之湖")
    [347, "霧之湖"],
    [348, "霧之湖・湖底"],
  ];
  for (const [pNum, label] of rooms3) {
    const id = pNum; // locationId for mapId=3 is P<nn> → id = nn (same as shrine)
    // Actually, locationId = mapId * 100 + roomNumber
    // room number in COLOREDMAP is 01-48, so P301 → room "01" → locationId = 301
    let prefix: string;
    if (pNum >= 334 && pNum <= 342) prefix = "廃洋館";
    else if (pNum >= 343 && pNum <= 349) prefix = "霧之湖";
    else prefix = "紅魔館";
    // Root room
    if (pNum === 301) {
      out.set(pNum, "紅魔館");
    } else {
      out.set(pNum, prefix + ":" + label);
    }
  }

  // 竹林 (mapId 4): from gen-tikurin-scenes.mjs `{ num, ..., name, prefix,
  // root? }`. P447 竹林入口 root → bare "迷途竹林"; else "<prefix>:<name>".
  const tikurinSrc = await fs.readFile(
    path.resolve(here, "./gen-tikurin-scenes.mjs"),
    "utf8",
  );
  for (let m; (m = rowRe.exec(tikurinSrc)); ) {
    const num = Number(m[1]);
    const rest = m[2]!;
    if (/root:\s*true/.test(rest)) {
      out.set(num, "迷途竹林");
      continue;
    }
    const name = rest.match(/name:\s*"([^"]+)"/)?.[1];
    const prefix = rest.match(/prefix:\s*"([^"]+)"/)?.[1];
    if (name && prefix) out.set(num, prefix + ":" + name);
  }

  // Remaining built maps (mapId 5-10) are generated by
  // gen-remaining-map-scenes.mjs. Reuse that generated room table so the
  // colored-map room numbers resolve to the same runtime locations as the
  // scene bundle and movement handlers.
  const generatedRoomLocations = await fs.readFile(
    path.resolve(here, "../runtime/world/generated-room-locations.ts"),
    "utf8",
  );
  const generatedRoomRe = /^\s*(\d+):\s*"([^"]+)"/gm;
  for (let m; (m = generatedRoomRe.exec(generatedRoomLocations)); ) {
    out.set(Number(m[1]), m[2]!);
  }

  return out;
}

/**
 * Build the authoritative area→page table from `MAP_AREASELECT_<mapId>` (the
 * upstream function that decides WHICH colored-map page a location shows on —
 * `DRAW_COLOREDMAP` calls it via `MAP_VIEWING` to set `TFLAG:地圖切換`). This
 * is the source of truth for "which page do I see when I stand here", NOT the
 * first page that happens to draw the room glyph.
 *
 * Crucially the upstream artist splits a map across pages by AREA, not by
 * glyph: shrine page 6 (神社周辺) holds 参道(22)+鎮守之森(25); page 3
 * (夢幻遺跡) ALSO draws a 22 glyph but only as a jump symbol back to page 6.
 * So "stand at 22 → show page 6", and glyph-presence ordering alone gets it
 * wrong (it'd pick page 3). We parse the SELECTCASE arms to map every
 * locationId → its area page, then `ColoredMapView` follows that.
 *
 * Returns mapId → (locationId → areaPage).
 */
async function buildAreaPageMap(): Promise<Map<number, Map<number, number>>> {
  const byMap = new Map<number, Map<number, number>>();
  // 1. Resolve `P<nn>名称 = <id>` constants from PLACE_ERH.ERH. The file uses
  // `#DIMCONST` (no space) so match both spellings.
  const placeRe = /#DIM\s*CONST\s+P(\d+)([^=]*?)\s*=\s*(\d+)/g;
  const placeSrc = await fs.readFile(
    path.resolve(here, "../../eratw-sub-modding-main/ERB/MOVEMENTS/物件関連/PLACE_ERH.ERH"),
    "utf8",
  );
  const placeId = new Map<string, number>(); // "P22参道" → 22
  for (let m; (m = placeRe.exec(placeSrc)); ) {
    const num = m[1]!;
    const id = Number(m[3]);
    // Reconstruct the canonical token the SELECTCASE uses: P<nn><name>.
    // The name after P<nn> is m[2] (may include full-width chars); strip a
    // leading separator and whitespace.
    const name = m[2]!.replace(/^[\s　:_・\-]+/, "").trim();
    placeId.set(`P${num}${name}`, id);
    // Also index by bare P<nn> for `TO` ranges (CASE Pa TO Pb uses the
    // constants by their full token, so the range endpoints resolve via the
    // same map).
  }
  // Fallback: if a token didn't parse a name, index P<nn> → id directly from
  // the numeric prefix (P22参道 → 22). This is exactly the locationId for
  // shrine (mapId 0) since shrine ids == the P number.
  for (const [tok, id] of placeId) {
    const bare = tok.match(/^P(\d+)/);
    if (bare) placeId.set(`P${bare[1]}`, Number(bare[1]));
  }

  // 2. Parse each @MAP_AREASELECT_<mapId> SELECTCASE → assign locationIds.
  for (const mapId of [0, 1, 2, 3, 4]) {
    const file = path.resolve(
      here,
      `../../eratw-sub-modding-main/ERB/MOVEMENTS/物件関連/0${mapId === 0 ? "0神社" : mapId === 1 ? "1寺" : mapId === 2 ? "2人間の里" : mapId === 4 ? "4竹林" : "03紅魔館"}/MAP_COMM_0${mapId}.ERB`,
    );
    let src: string;
    try {
      src = await fs.readFile(file, "utf8");
    } catch {
      continue;
    }
    const fnMatch = src.match(/@MAP_AREASELECT_\d+\(ARG\)([\s\S]*?)(?=\n@|\n;\s*-{10,}|\Z)/);
    if (!fnMatch) continue;
    const body = fnMatch[1]!;
    const areaMap = new Map<number, number>();
    let curPage: number | null = null;
    const lines = body.split(/\r?\n/);
    const flushCase = (caseStr: string, page: number) => {
      // A CASE list: comma-separated items, each `Ptok`, `Ptok TO Ptok`, or
      // `CASEELSE`. Resolve every locationId covered and stamp `page`.
      for (let item of caseStr.split(/,(?![^[]*\])/)) {
        item = item.trim();
        if (!item || /^CASEELSE$/i.test(item)) continue;
        const to = item.match(/^(P\S+?)\s+TO\s+(P\S+)$/);
        if (to) {
          const a = placeId.get(to[1]!);
          const b = placeId.get(to[2]!);
          if (a !== undefined && b !== undefined) {
            for (let id = Math.min(a, b); id <= Math.max(a, b); id++) areaMap.set(id, page);
          }
          continue;
        }
        const single = item.match(/^(P\S+)$/);
        if (single) {
          const id = placeId.get(single[1]!);
          if (id !== undefined) areaMap.set(id, page);
        }
      }
    };
    let pendingCase = "";
    for (const raw of lines) {
      const s = raw.trim();
      const cm = s.match(/^CASE\s+(.*)$/i);
      if (cm) {
        // flush previous CASE's pending page if any
        if (pendingCase && curPage !== null) flushCase(pendingCase, curPage);
        pendingCase = cm[1]!;
        curPage = null; // reset; the RETURNF after sets it
        continue;
      }
      if (/^CASEELSE$/i.test(s)) {
        if (pendingCase && curPage !== null) flushCase(pendingCase, curPage);
        pendingCase = "CASEELSE";
        curPage = null;
        continue;
      }
      const rm = s.match(/RETURNF\s+(\d+)/i);
      if (rm) {
        curPage = Number(rm[1]);
        if (pendingCase) {
          if (pendingCase === "CASEELSE") {
            // default arm: stamp everything NOT already assigned. We mark
            // with a sentinel -page so the caller can apply the default to
            // ids missing from the explicit arms.
            curPage = -curPage!;
          } else {
            flushCase(pendingCase, curPage);
          }
          pendingCase = "";
        }
      }
    }
    // Resolve the CASEELSE default: shrine=page 2, village=page 1, reiten
    // = P101-P122/P135-P137/P140 → page 1, P123-P134/P138-P139 (霊廟) →
    // page 2.  The upstream @MAP_AREASELECT_1 has no explicit CASE for
    // 霊廟 ids; they fall through to CASEELSE → RETURNF 2.
    for (const [tok, id] of placeId) {
      if (id < 0) continue;
      const inMap =
        (mapId === 0 && id >= 1 && id <= 99) ||
        (mapId === 1 && id >= 101 && id <= 140) ||
        (mapId === 2 && id >= 200 && id <= 299) ||
        (mapId === 3 && id >= 300 && id <= 349) ||
        (mapId === 4 && id >= 401 && id <= 466);
      if (!inMap) continue;
      if (!areaMap.has(id) || areaMap.get(id)! < 0) {
        const def = areaMap.get(id);
        if (def !== undefined && def < 0) areaMap.set(id, -def);
        else if (!areaMap.has(id)) {
          let defPage: number;
          if (mapId === 0) {
            defPage = 2;
          } else if (mapId === 3) {
            // 紅魔館一階＆地下→2, 二階＆三階→3, 廃洋館→4, else →1 (霧之湖)
            if (id >= 309 && id <= 316) defPage = 2;
            else if (id >= 319 && id <= 327) defPage = 3;
            else if (id >= 334 && id <= 342) defPage = 4;
            else if (id >= 328 && id <= 333) defPage = 2;
            else if (id >= 301 && id <= 308) defPage = 2;
            else defPage = 1;
          } else if (mapId === 2) {
            defPage = 1;
          } else if (mapId === 4) {
            // 竹林 MAP_AREASELECT_4: 永遠亭 P403-430 → 1, 夢幻館 P450-466
            // → 2 (both assigned by flushCase); everything else (401,
            // 431-449 迷途竹林) falls to CASEELSE → page 3.
            defPage = 3;
          } else {
            // mapId 1 (命蓮寺): P101-P122, P135-P137, P140 → 1; 霊廟 P123-P134, P138-P139 → 2
            defPage = (id >= 123 && id <= 134) || id === 138 || id === 139 ? 2 : 1;
          }
          areaMap.set(id, defPage);
        }
      }
    }
    // strip any negative sentinels left
    for (const [id, p] of areaMap) if (p < 0) areaMap.set(id, -p);
    byMap.set(mapId, areaMap);
  }
  return byMap;
}

interface MapPage {
  /** e.g. "HAKUREI" / "SATO". */
  name: string;
  /** Page index (upstream _N suffix). */
  page: number;
  /** Map id: HAKUREI=0, SATO=2 (mapId*100 + roomNum = location id). */
  mapId: number;
  /** Row-major full-width glyph grid. */
  chars: string[][];
  /** Row-major resolved RGB (hex, with inheritance applied) — spring snapshot,
   *  kept as a fallback. Runtime prefers `colorNames` + the seasonal palette
   *  (P2-b) so the map recolors with `time.season`. */
  colors: string[][];
  /** Row-major RAW color spec per cell (the verbatim MAPROW_COLORS token:
   *  a terrain name like "florad", a hex "0xRRGGBB", "0", or "" = inherit
   *  from the left neighbor). Runtime resolves this against the seasonal
   *  palette so terrain recolors by season (P2-b). Non-terrain tokens
   *  (hex/0) resolve the same in every season. */
  colorNames: string[][];
  /** Clickable room-number cells. */
  rooms: RoomCell[];
}

interface RoomCatalogPlacement {
  page: number;
  row: number;
  col: number;
  jump: boolean;
  zone: string | null;
}

interface MutableRoomCatalogEntry {
  roomId: number;
  localNumber: number;
  localNumberText: string;
  pId: string;
  mapId: number;
  mapKey: string;
  location: string;
  displayName: string;
  primaryPage: number | null;
  zones: string[];
  placements: RoomCatalogPlacement[];
  status: "built";
}

/** Map function NAME → map id (mapId*100 + roomNum = location id). */
const NAME_TO_MAPID: Record<string, number> = {
  HAKUREI: 0,
  TEMPLE: 1,
  SATO: 2,
  KOUMAKAN: 3,
  TIKURIN: 4,
  FOREST: 5,
  MEIKAI: 6,
  SANROKU: 7,
  SUMMIT: 8,
  CHIREIDEN: 9,
  TUKI: 10,
};

function displayNameForLocation(location: string): string {
  const colon = location.indexOf(":");
  return colon >= 0 ? location.slice(colon + 1) : location;
}

/**
 * Collapse the map's drawn room cells into the canonical numbered-room
 * registry. The colored map intentionally repeats rooms as jump symbols and
 * across area pages; those placements remain attached to one identity here.
 */
function buildRoomCatalog(byMap: Record<string, MapPage[]>): MutableRoomCatalogEntry[] {
  const entries = new Map<number, MutableRoomCatalogEntry>();

  for (const [mapKey, pages] of Object.entries(byMap)) {
    if (mapKey === "FIELD") continue;
    const mapId = NAME_TO_MAPID[mapKey];
    if (mapId === undefined) continue;

    for (const page of pages) {
      for (const room of page.rooms) {
        if (!room.location) continue;
        const localNumber = Number(room.num);
        const expectedRoomId = mapId * 100 + localNumber;
        if (room.locationId !== expectedRoomId) {
          throw new Error(
            `room catalog numbering mismatch: ${mapKey} ${room.num} ` +
              `has ${room.locationId}, expected ${expectedRoomId}`,
          );
        }

        let entry = entries.get(room.locationId);
        if (!entry) {
          entry = {
            roomId: room.locationId,
            localNumber,
            localNumberText: room.num.padStart(2, "0"),
            pId: `P${room.locationId}`,
            mapId,
            mapKey,
            location: room.location,
            displayName: displayNameForLocation(room.location),
            primaryPage: room.areaPage ?? null,
            zones: [],
            placements: [],
            status: "built",
          };
          entries.set(room.locationId, entry);
        } else {
          if (
            entry.location !== room.location ||
            entry.mapId !== mapId ||
            entry.mapKey !== mapKey ||
            entry.localNumberText !== room.num.padStart(2, "0")
          ) {
            throw new Error(
              `room catalog duplicate identity conflict for ${room.locationId}: ` +
                `${entry.location} vs ${room.location}`,
            );
          }
          if (entry.primaryPage === null && room.areaPage !== undefined) {
            entry.primaryPage = room.areaPage;
          } else if (
            entry.primaryPage !== null &&
            room.areaPage !== undefined &&
            entry.primaryPage !== room.areaPage
          ) {
            throw new Error(
              `room catalog area-page conflict for ${room.locationId}: ` +
                `${entry.primaryPage} vs ${room.areaPage}`,
            );
          }
        }

        if (room.zone && !entry.zones.includes(room.zone)) entry.zones.push(room.zone);
        entry.placements.push({
          page: page.page,
          row: room.row,
          col: room.col,
          jump: room.jump === true,
          zone: room.zone,
        });
      }
    }
  }

  return [...entries.values()]
    .sort((a, b) => a.roomId - b.roomId)
    .map((entry) => ({
      ...entry,
      zones: [...entry.zones].sort(),
      placements: [...entry.placements].sort(
        (a, b) => a.page - b.page || a.row - b.row || a.col - b.col,
      ),
    }));
}

async function writeRoomCatalog(entries: readonly MutableRoomCatalogEntry[]): Promise<void> {
  const sourceComment =
    "/** GENERATED by modernization/scripts/build-colored-maps.ts. Do not hand-edit. */";
  const body = JSON.stringify(entries, null, 2);
  await fs.writeFile(
    roomCatalogOutFile,
    `${sourceComment}\nimport type { RoomCatalogEntry } from "./room-catalog.js";\n\n` +
      `export const ROOM_CATALOG_ENTRIES: readonly RoomCatalogEntry[] = ${body} as const;\n`,
    "utf8",
  );
}

/**
 * Write the human-readable audit ledger next to the generated runtime index.
 * Keeping this derived from the same entries prevents the documentation from
 * becoming a second, silently divergent room table.
 */
async function writeRoomCatalogDoc(entries: readonly MutableRoomCatalogEntry[]): Promise<void> {
  const byMap = new Map<number, MutableRoomCatalogEntry[]>();
  for (const entry of entries) {
    let mapEntries = byMap.get(entry.mapId);
    if (!mapEntries) {
      mapEntries = [];
      byMap.set(entry.mapId, mapEntries);
    }
    mapEntries.push(entry);
  }

  const lines: string[] = [
    "# Room Catalog / 全图房间主表",
    "",
    "> GENERATED by `modernization/scripts/build-colored-maps.ts`; do not hand-edit.",
    "> This file is the human-readable audit ledger. Runtime consumers use `ROOM_CATALOG`.",
    "",
    "## Fact standard",
    "",
    "- Current scope: **547 unique built rooms** across map IDs 0-10.",
    "- A room identity is the full location string plus its global numeric ID. The global ID is `P<roomId>` and follows `roomId = mapId * 100 + localNumber`.",
    "- The two-digit number drawn on a map is only map-local. Never use it without the map ID; for example, local `01` is P1 on HAKUREI, P101 on TEMPLE, P201 on SATO, and so on.",
    "- Repeated cells and jump symbols are placements of one identity, not additional rooms. The catalog preserves every placement for map rendering and audit.",
    "- The global `FIELD` overview's 00-11 cells are region selectors, not rooms, so they are intentionally excluded.",
    "- Map ID 11 (魔界) is not built and has no catalog entries. Missing P numbers are not renumbered or filled with invented locations.",
    "",
    "## Coverage and numbering gaps",
    "",
    "| mapId | map key | unique rooms | P range | missing P IDs inside range |",
    "| ---: | --- | ---: | --- | --- |",
  ];

  for (const [mapId, mapEntries] of [...byMap.entries()].sort(([a], [b]) => a - b)) {
    const ids = mapEntries.map((entry) => entry.roomId).sort((a, b) => a - b);
    const missing: number[] = [];
    for (let id = ids[0]!; id <= ids[ids.length - 1]!; id++) {
      if (!ids.includes(id)) missing.push(id);
    }
    lines.push(
      `| ${mapId} | ${mapEntries[0]!.mapKey} | ${mapEntries.length} | ` +
        `P${ids[0]}-P${ids[ids.length - 1]} | ${missing.length ? missing.map((id) => `P${id}`).join(", ") : "none"} |`,
    );
  }

  const placementCount = entries.reduce((sum, entry) => sum + entry.placements.length, 0);
  lines.push(
    "",
    `The ${entries.length} identities have ${placementCount} drawn placements in total. The difference is expected: area pages and jump symbols repeat the same P identity.`,
    "",
    "## Explicit special cases",
    "",
    "- `神社:自室` has no upstream P-number and is not a numbered map room.",
    "- The generic `神社:大别墅` activity label is not a numbered room. P57-P67 are absent from the built colored-map room cells and therefore remain gaps; they must not be counted as player-reachable rooms from this catalog.",
    "- P68 (`神社:大广场`) is included because the map contains a P68 room cell. Its inclusion is independent of whether all associated DLC/event content is complete.",
    "- SATO P201 (`人間之里`) is a real catalog root room. Older bridge tests that treated the bare root as unmapped were narrower compatibility assumptions and are superseded by this catalog.",
    "- A legacy configured mapping currently disagrees at numeric ID 633; the catalog's canonical location wins in runtime lookups, while the old mapping remains only as a compatibility fallback for legacy callers.",
    "",
    "## Complete room index",
    "",
    "| mapId | P ID | local | canonical location | primary page | drawn placements | status |",
    "| ---: | ---: | ---: | --- | ---: | ---: | --- |",
  );

  for (const entry of entries) {
    lines.push(
      `| ${entry.mapId} | ${entry.pId} | ${entry.localNumberText} | ${entry.location} | ` +
        `${entry.primaryPage ?? "-"} | ${entry.placements.length} | ${entry.status} |`,
    );
  }

  await fs.writeFile(roomCatalogDocOutFile, lines.join("\n") + "\n", "utf8");
}

function resolveColor(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null; // inherit
  if (/^0x[0-9A-Fa-f]{6}$/.test(s)) return "#" + s.slice(2).toUpperCase();
  // Upstream semantics: the `0` token in MAPROW_COLORS is RESETCOLOR —
  // DRAW_COLOREDMAP.ERB:87-89 does `RESETCOLOR` then
  // `TEMP_TILE_COLOR = GETDEFCOLOR()` (the runtime default, which is
  // white). On the colored map this `0` token marks "non-terrain glyphs"
  // (room numbers, place names like 小兔姬 / 警察署). We were emitting
  // `#000000` here, which rendered those glyphs as invisible black on
  // the black map background — the P-19 parity fix already routes room
  // numbers to a readable off-white (`#e6edf3`); align the same-channel
  // `0` token here so place names render the same way.
  if (s === "0") return "#e6edf3";
  return SPRING_PALETTE[s] ?? null; // unknown name → inherit (null)
}

function parsePages(
  text: string,
  locationMap: Map<number, string>,
  areaPageMap: Map<number, number> | undefined,
): MapPage[] {
  const body = text.replace(/^﻿/, "");
  const blocks = body.split(/(?=^@)/m);
  const pages: MapPage[] = [];
  for (const b of blocks) {
    const m = b.match(/^@COLOREDMAP_([A-Z]+)_(\d+)/);
    if (!m) continue;
    const name = m[1]!;
    const page = Number(m[2]);
    const mapId = NAME_TO_MAPID[name];
    if (mapId === undefined) continue; // only the wired maps (shrine/village)

    // First-occurrence rows only (skip IF...ENDIF lodger re-defs).
    const aa = new Map<number, string>();
    const cc = new Map<number, string>();
    for (const line of b.split(/\r?\n/)) {
      const s = line.trim();
      const ma = s.match(/^AA:(\d+)\s*=(.*)$/);
      if (ma && !aa.has(Number(ma[1]))) aa.set(Number(ma[1]), ma[2]!);
      const mc = s.match(/^MAPROW_COLORS:(\d+)\s*=(.*)$/);
      if (mc && !cc.has(Number(mc[1]))) cc.set(Number(mc[1]), mc[2]!);
    }
    if (aa.size === 0) continue;

    const rowKeys = [...aa.keys()].sort((x, y) => x - y);
    const chars: string[][] = [];
    const colors: string[][] = [];
    const colorNames: string[][] = [];
    const rooms: RoomCell[] = [];

    for (const r of rowKeys) {
      const charCells = aa.get(r)!.split(ZWSP);
      const colorCells = (cc.get(r) ?? "").split(",");
      const rowChars: string[] = [];
      const rowColors: string[] = [];
      const rowColorNames: string[] = [];
      let lastColor = DEFAULT_COLOR;
      for (let i = 0; i < charCells.length; i++) {
        // glyph: strip a single leading plain space some first cells carry;
        // keep full-width space as a literal (empty ground).
        let g = charCells[i]!;
        if (i === 0) g = g.replace(/^ /, "");
        const raw = (colorCells[i] ?? "").trim();
        const resolved = resolveColor(raw);
        if (resolved) lastColor = resolved;
        rowChars.push(g);
        rowColors.push(lastColor);
        // P2-b: keep the raw token (terrain name / hex / "" = inherit) so the
        // runtime can recolor by season without rebuilding the bundle.
        rowColorNames.push(raw);
      }
      chars.push(rowChars);
      colors.push(rowColors);
      colorNames.push(rowColorNames);

      // room-number detection: two adjacent single-digit glyph cells.
      const isDigit = (c: string) => /^[0-9]$/.test(c.replace(/[　 ]/g, ""));
      for (let i = 0; i < rowChars.length - 1; i++) {
        const d0 = rowChars[i]!.replace(/[　 ]/g, "");
        const d1 = rowChars[i + 1]!.replace(/[　 ]/g, "");
        if (isDigit(d0) && isDigit(d1)) {
          const num = d0 + d1;
          const locationId = mapId * 100 + Number(num);
          // Jump symbol: an arrow glyph immediately before (col i-1) or after
          // (col i+2) the two digit cells. The arrow is the artist's marker
          // that this cell points to the same spot on another page.
          // Also scan 1-6 cells outward, skipping □ frame boxes.
          const isJump = (c: string) => c && JUMP_ARROWS.has(c);
          let jump = false;
          // Scan horizontally outward, skipping □ frame boxes.
          for (let d = 1; d <= 6 && !jump; d++) {
            if (isJump(rowChars[i - d]) || isJump(rowChars[i + 2 + d])) jump = true;
          }
          const location = locationMap.get(locationId) ?? null;
          // P1-#4 Slice B — compute the zone hint for this cell. Routes
          // the location through the per-map *_ZoneOf resolver; returns
          // `null` for non-built maps (5/6/7/8/9/10/11) or unmapped
          // locations. ColoredMapView uses this to highlight the entire
          // zone cluster when the player stands in any member room.
          const zone = location ? resolveZoneForMapId(mapId, location) : null;
          rooms.push({
            num,
            locationId,
            location,
            zone,
            row: chars.length - 1,
            col: i,
            jump,
            // The authoritative area page this location shows on (from
            // MAP_AREASELECT). Undefined when no area map was parsed.
            areaPage: areaPageMap?.get(locationId),
          });
          i++; // consume the ones digit
        }
      }
    }

    // Second pass: extend jump detection using vertical relationships.
    // The artist sometimes places an arrow glyph on a separate row
    // adjacent to a room number (e.g. ↓ below the digits, ↑ above).
    const isJumpV = (c: string) => c && JUMP_ARROWS.has(c);
    for (const room of rooms) {
      if (room.jump) continue;
      const { row, col } = room;
      for (const dRow of [-1, 1]) {
        const adj = chars[row + dRow];
        if (!adj) continue;
        for (let c = col - 2; c <= col + 3 && !room.jump; c++) {
          if (c >= 0 && isJumpV(adj[c] ?? "")) room.jump = true;
        }
      }
    }
    pages.push({ name, page, mapId, chars, colors, colorNames, rooms });
  }
  return pages;
}

/**
 * Parse `@COLOREDFIELD` (COLOREDFIELD.ERB) — the global 幻想郷 overview map.
 * Same AA + MAPROW_COLORS format as a per-region COLOREDMAP, but:
 *   - single page, no `_NAME_PAGE` suffix;
 *   - the two-digit numbered cells are MAPID region codes (00-11), NOT
 *     `mapId*100+num` room ids — so `locationId` stores the raw MAPID and
 *     `location` is null (a region isn't a room; the viewer routes a click
 *     via the regions table, not the scene-exit map).
 * Reuses the ZWSP split / comma color / inheritance / colorName logic.
 */
function parseFieldPage(text: string): MapPage | null {
  const body = text.replace(/^﻿/, "");
  const m = body.match(/^@COLOREDFIELD\b/m);
  if (!m) return null;
  const block = body.slice(m.index!);
  const aa = new Map<number, string>();
  const cc = new Map<number, string>();
  for (const line of block.split(/\r?\n/)) {
    const s = line.trim();
    const ma = s.match(/^AA:(\d+)\s*=(.*)$/);
    if (ma && !aa.has(Number(ma[1]))) aa.set(Number(ma[1]), ma[2]!);
    const mc = s.match(/^MAPROW_COLORS:(\d+)\s*=(.*)$/);
    if (mc && !cc.has(Number(mc[1]))) cc.set(Number(mc[1]), mc[2]!);
  }
  if (aa.size === 0) return null;
  const rowKeys = [...aa.keys()].sort((x, y) => x - y);
  const chars: string[][] = [];
  const colors: string[][] = [];
  const colorNames: string[][] = [];
  const rooms: RoomCell[] = [];
  for (const r of rowKeys) {
    const charCells = aa.get(r)!.split(ZWSP);
    const colorCells = (cc.get(r) ?? "").split(",");
    const rowChars: string[] = [];
    const rowColors: string[] = [];
    const rowColorNames: string[] = [];
    let lastColor = DEFAULT_COLOR;
    for (let i = 0; i < charCells.length; i++) {
      let g = charCells[i]!;
      if (i === 0) g = g.replace(/^ /, "");
      const raw = (colorCells[i] ?? "").trim();
      const resolved = resolveColor(raw);
      if (resolved) lastColor = resolved;
      rowChars.push(g);
      rowColors.push(lastColor);
      rowColorNames.push(raw);
    }
    chars.push(rowChars);
    colors.push(rowColors);
    colorNames.push(rowColorNames);
    // Region-number detection: two adjacent digit cells → MAPID 00-11.
    const isDigit = (c: string) => /^[0-9]$/.test(c.replace(/[　 ]/g, ""));
    for (let i = 0; i < rowChars.length - 1; i++) {
      const d0 = rowChars[i]!.replace(/[　 ]/g, "");
      const d1 = rowChars[i + 1]!.replace(/[　 ]/g, "");
      if (isDigit(d0) && isDigit(d1)) {
        const num = d0 + d1;
        const mapId = Number(num);
        rooms.push({
          num,
          locationId: mapId, // FIELD: the number IS the MAPID region code
          location: null,    // a region isn't a room; viewer routes via regions
          row: chars.length - 1,
          col: i,
        });
        i++;
      }
    }
  }
  return { name: "FIELD", page: 1, mapId: -1, chars, colors, colorNames, rooms };
}

async function main(): Promise<void> {
  const files = (await fs.readdir(mapsDir))
    .filter((f) => /^COLOREDMAP_\d+\.ERB$/.test(f))
    .sort();
  const locationMap = await buildLocationMap();
  const areaPageByMap = await buildAreaPageMap();
  const allPages: MapPage[] = [];
  for (const f of files) {
    const text = await fs.readFile(path.join(mapsDir, f), "utf8");
    // Parse the file once; parsePages routes each page to its mapId via
    // NAME_TO_MAPID, so pass the area map for BOTH map ids by merging.
    const merged = new Map<number, number>();
    for (const [, m] of areaPageByMap) for (const [id, p] of m) merged.set(id, p);
    allPages.push(...parsePages(text, locationMap, merged));
  }
  // Group by map name → ordered pages.
  const byMap: Record<string, MapPage[]> = {};
  for (const p of allPages) {
    (byMap[p.name] ??= []).push(p);
  }
  for (const k of Object.keys(byMap)) {
    byMap[k]!.sort((a, b) => a.page - b.page);
  }

  // P2-c: the global COLOREDFIELD overview map (single page, region codes).
  const fieldFile = path.join(mapsDir, "COLOREDFIELD.ERB");
  if (await fs.stat(fieldFile).then(() => true).catch(() => false)) {
    const fieldText = await fs.readFile(fieldFile, "utf8");
    const fieldPage = parseFieldPage(fieldText);
    if (fieldPage) byMap.FIELD = [fieldPage];
  }

  const roomCatalog = buildRoomCatalog(byMap);
  await writeRoomCatalog(roomCatalog);
  await writeRoomCatalogDoc(roomCatalog);
  await fs.writeFile(outFile, JSON.stringify(byMap, null, 1) + "\n", "utf8");
  const summary = Object.entries(byMap)
    .map(([k, v]) => `${k}:${v.length}p/${v.reduce((n, p) => n + p.rooms.length, 0)}rooms`)
    .join(" ");
  // eslint-disable-next-line no-console
  console.log(
    `build-colored-maps: ${summary}; catalog:${roomCatalog.length} rooms -> ` +
      `${path.relative(process.cwd(), outFile)} + ${path.relative(process.cwd(), roomCatalogOutFile)} + ` +
      `${path.relative(process.cwd(), roomCatalogDocOutFile)}`,
  );
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
