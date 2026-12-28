/**
 * Phase 7 (多地图) — generator for the 命蓮寺 (mapId=1) walkable grid.
 *
 * SINGLE SOURCE OF TRUTH for the 命蓮寺 map: this script defines the
 * 40 rooms (P101-P140) + their walkable edges, and emits BOTH:
 *   - the 40 scene directories under `modernization/scenes/`
 *     (reiten/ = P101 山門, the entry gate at location "命蓮寺";
 *      reiten-<slug>/ = the other rooms at "命蓮寺:<name>" or "霊廟:<name>")
 *   - `modernization/runtime/command/handlers/reiten-move.ts`
 *     (the generated handler table + `makeReitenRoomMoveHandlers`)
 *
 * Edges are faithful to `ERB/MOVEMENTS/物件関連/01寺/MOVEMENT_CAN_MOVE_01.ERB`
 * — the **原版 (ELSE) branch**, NOT any mod-layer rewrite. Only type-1
 * (walkable, hidden) and type-3 (walkable, visible 直通) edges are ported;
 * type-2 (visible-but-not-walkable, e.g. P119↔P112) and type-0 are excluded.
 * The MAXROOM edges (P140↔outside) are NOT room-moves — they are the
 * `move-to-*` cross-map links declared on the root scene. Every walkable edge
 * in 原版 CAN_MOVE_1 is bidirectional, so edges are stored once as undirected
 * pairs and expanded to both directions.
 *
 * Location prefixes: 命蓮寺 has two physical areas:
 *   - "命蓮寺" (P101-P122, P135-P137, P140) → mapId=1
 *   - "霊廟" (P123-P134, P138-P139) → mapId=1
 * Both prefix→mapId=1 in MAP_ID_BY_PREFIX.
 *
 * Movement model mirrors room-move.ts (神社) and village-move.ts:
 * one synthetic commandNo per DIRECTIONAL edge; the handler writes
 * master.location + advances time. Range 11001+ is clearly synthetic.
 *
 * Time cost: 1 min/edge (in-town adjacent walking).
 *
 * RUN: `node modernization/scripts/gen-reiten-scenes.mjs`
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const scenesRoot = path.resolve(here, "../scenes");
const handlersDir = path.resolve(here, "../runtime/command/handlers");

// ---------------------------------------------------------------------------
// ROOMS — P101-P140, names from MOVEMENT_CAN_MOVE_01.ERB + MAP_COMM_01.ERB.
// `slug` = scene dir name suffix; `name` = canonical kanji (location colon
// suffix + exit label); `root` true for P101 (location "命蓮寺", no colon).
// ---------------------------------------------------------------------------
const ROOMS = [
  { num: 101, slug: "", root: true, name: "山門", displayName: "命蓮寺 山門", intro: "命蓮寺的山門，石燈籠靜靜守護著通往寺內的道路。" },
  { num: 102, slug: "seita", name: "境内", displayName: "命蓮寺 境内", intro: "寬廣的寺內庭院，鐘聲遠播，修行者往來其中。" },
  { num: 103, slug: "hondou", name: "本堂", displayName: "命蓮寺 本堂", intro: "莊嚴的本堂，佛像端坐其上，檀香裊裊。" },
  { num: 104, slug: "koudou", name: "講堂", displayName: "命蓮寺 講堂", intro: "講堂內陳列著經卷，僧眾在此誦經研討。" },
  { num: 105, slug: "keizou", name: "経蔵", displayName: "命蓮寺 経蔵", intro: "經藏內收藏著大量佛經，古舊的書卷散發著墨香。" },
  { num: 106, slug: "okuin", name: "後院", displayName: "命蓮寺 後院", intro: "寺內後院，種著花木，偶爾可見修行用的石燈。" },
  { num: 107, slug: "doma", name: "土間", displayName: "命蓮寺 土間", intro: "鋪著石板的土間走廊，連接著寺內各個房間。" },
  { num: 108, slug: "living", name: "居間", displayName: "命蓮寺 居間", intro: "溫暖的居間，炬燵上桌，主人與房客在此閒話。" },
  { num: 109, slug: "joen", name: "女苑私室", displayName: "命蓮寺 女苑私室", intro: "精緻的女苑私室，窗邊種著竹林。" },
  { num: 110, slug: "sourou", name: "走廊", displayName: "命蓮寺 走廊", intro: "寬敞的走廊，晾著衣物，月光透過欄杆灑下。" },
  { num: 111, slug: "daiba", name: "廚房", displayName: "命蓮寺 廚房", intro: "熱鬧的廚房，鍋碗瓢盆整齊排列，炊煙裊裊。" },
  { num: 112, slug: "furo", name: "風呂", displayName: "命蓮寺 風呂", intro: "熱氣騰騰的澡堂，湯泉清澈，牆上貼著蓮花壁畫。" },
  { num: 113, slug: "naizin", name: "納茲琳私室", displayName: "命蓮寺 納茲琳私室", intro: "納茲琳的私室，各種藥劑和魔法書籍散落各處。" },
  { num: 114, slug: "musashi", name: "村紗私室", displayName: "命蓮寺 村紗私室", intro: "村紗的私室，船模和航海圖掛滿牆壁。" },
  { num: 115, slug: "sei", name: "星私室", displayName: "命蓮寺 星私室", intro: "星的私室，天文望遠鏡架在窗邊，星空圖滿佈牆面。" },
  { num: 116, slug: "ichirin", name: "一輪私室", displayName: "命蓮寺 一輪私室", intro: "一輪的私室，武道裝備整齊排列。" },
  { num: 117, slug: "nohemi", name: "鵺私室", displayName: "命蓮寺 鵺私室", intro: "鵺的私室，有些異樣的气息，籠中鳥鳴不絕。" },
  { num: 118, slug: "hakuren", name: "白蓮私室", displayName: "命蓮寺 白蓮私室", intro: "白蓮的私室，書籍與經卷堆積如山，散發著平靜的氣息。" },
  { num: 119, slug: "betsu", name: "別屋", displayName: "命蓮寺 別屋", intro: "寺內別屋，白蓮的家主初始位置，簡潔而整潔。" },
  { num: 120, slug: "koubou", name: "庫房", displayName: "命蓮寺 庫房", intro: "堆滿雜物的庫房，經卷和日常用品整齊堆放。" },
  { num: 121, slug: "bochi", name: "墓地", displayName: "命蓮寺 墓地", intro: "寂靜的墓地，石碑林立，偶有山風吹過。" },
  { num: 122, slug: "hantsuurou", name: "梵鐘楼", displayName: "命蓮寺 梵鐘楼", intro: "高聳的梵鐘樓，鐘聲遠播，月夜下更顯肅穆。" },
  { num: 123, slug: "reitoudai", name: "霊廟大門", displayName: "霊廟 霊廟大門", intro: "神霊廟的大門，莊嚴肅穆，透著一股神秘氣息。" },
  { num: 124, slug: "reitohiroba", name: "霊廟広場", displayName: "霊廟 霊廟広場", intro: "神霊廟的中心廣場，四通八達，通往各個房間。" },
  { num: 125, slug: "tato", name: "屠自古私室", displayName: "霊廟 屠自古私室", intro: "屠自古的私室，充滿了山野的氣息。" },
  { num: 126, slug: "doujou", name: "道場", displayName: "霊廟 道場", intro: "寬敞的道場，木劍和練功裝備齊全。" },
  { num: 127, slug: "futsu", name: "布都私室", displayName: "霊廟 布都私室", intro: "布都的私室，劍道裝備整齊排列。" },
  { num: 128, slug: "mikono", name: "神子私室", displayName: "霊廟 神子私室", intro: "神子的私室，巫女服裝掛在衣櫃裡。" },
  { num: 129, slug: "kyakuman", name: "客間", displayName: "霊廟 客間", intro: "接待客人的客間，炬燵上桌，茶香裊裊。" },
  { num: 130, slug: "rouka", name: "廊下", displayName: "霊廟 廊下", intro: "神霊廟的走廊，連接著各個房間，燈光昏暗。" },
  { num: 131, slug: "kaisui", name: "枯山水", displayName: "霊廟 枯山水", intro: "枯山水庭園，石頭與砂紋構成禪意畫卷。" },
  { num: 132, slug: "chouyaku", name: "調薬室", displayName: "霊廟 調薬室", intro: "調藥室裡擺滿了各種草藥和煉藥器具。" },
  { num: 133, slug: "yudou", name: "湯殿", displayName: "霊廟 湯殿", intro: "神霊廟的公共澡堂，湯氣蒸騰。" },
  { num: 134, slug: "zou", name: "蔵", displayName: "霊廟 蔵", intro: "神霊廟的倉庫，堆滿各類物資。" },
  { num: 135, slug: "sourou2", name: "廊下(別館)", displayName: "命蓮寺 廊下(別館)", intro: "別館的走廊，連接著各個私室，安靜平和。" },
  { num: 136, slug: "youko", name: "響子私室", displayName: "命蓮寺 響子私室", intro: "響子的私室，樂器聲時不時傳來。" },
  { num: 137, slug: "tanuki", name: "猯藏の棲家", displayName: "命蓮寺 猯藏の棲家", intro: "猯藏的居所，充滿了狸貓的趣味裝飾。" },
  { num: 138, slug: "shuurou", name: "鐘楼", displayName: "霊廟 鐘楼", intro: "神霊廟的鐘樓，鐘聲悠揚。" },
  { num: 139, slug: "jasen", name: "邪仙楼", displayName: "霊廟 邪仙楼", intro: "邪仙樓，充滿了詭異的氣息，是寺內最神祕的建築。" },
  { num: 140, slug: "jizou", name: "地蔵小路", displayName: "命蓮寺 地蔵小路", intro: "地蔵石像排列的小路，通向寺外的參道。" },
];

// ---------------------------------------------------------------------------
// EDGES — undirected pairs {a, b} (a.num < b.num), ported from
// CAN_MOVE_1 原版 type-1 / type-3 (walkable) edges. type-2 excluded.
// ---------------------------------------------------------------------------
const EDGE_PAIRS = [
  // P101 山門
  [101, 102],
  [101, 140],
  // P102 境内
  [102, 104],
  [102, 105],
  [102, 107],
  [102, 119],
  [102, 121],
  [102, 122],
  [102, 137],
  // P103 本堂
  [103, 104],
  // P104 講堂
  // [104, 102] and [104, 103] already covered above
  // P105 経蔵
  // [105, 102] already covered
  // P106 後院
  [106, 110],
  [106, 120],
  [106, 121],
  // P107 土間
  // [107, 102] already covered
  [107, 108],
  [107, 112],
  // P108 居間
  // [108, 107] already covered
  [108, 109],
  [108, 111],
  [108, 135],
  // P109 女苑私室
  // [109, 108] already covered
  [109, 118],
  [109, 135],
  // P110 走廊
  [110, 113],
  [110, 115],
  // [110, 106] already covered
  [110, 135],
  // P111 廚房
  // [111, 108] already covered
  // P112 風呂
  // [112, 107] already covered
  // P113 納茲琳私室
  // [113, 110] already covered
  [113, 116],
  [113, 135],
  // P114 村紗私室
  [114, 116],
  [114, 117],
  [114, 135],
  // P115 星私室
  // [115, 110] already covered
  [115, 118],
  [115, 135],
  // P116 一輪私室
  // [116, 113] and [116, 114] already covered
  [116, 135],
  // P117 鵺私室
  [117, 114],
  [117, 135],
  // [117, 136] → P136 響子私室
  // P118 白蓮私室
  // [118, 109] and [118, 115] already covered
  [118, 135],
  // P119 別屋 — only [119, 102] (type-1); [119, 112] type-2 excluded
  // [119, 102] already covered
  // P120 庫房
  // [120, 106] already covered
  // P121 墓地
  // [121, 102] and [121, 106] already covered
  // P122 梵鐘楼
  // [122, 102] already covered
  // P123 霊廟大門
  [123, 124],
  [123, 140],
  // P124 霊廟広場
  [124, 126],
  [124, 133],
  [124, 134],
  [124, 138],
  [124, 139],
  // [124, 123] already covered
  // P125 屠自古私室
  [125, 130],
  // P126 道場
  // [126, 124] already covered
  [126, 130],
  // P127 布都私室
  [127, 130],
  // P128 神子私室
  [128, 130],
  // P129 客間
  [129, 130],
  [129, 131],
  // P130 廊下
  // [130, 126], [130, 125], [130, 127], [130, 128], [130, 129] already covered
  [130, 131],
  [130, 132],
  // P131 枯山水
  // [131, 129] and [131, 130] already covered
  // P132 調薬室
  // [132, 130] already covered
  // P133 湯殿
  // [133, 124] already covered
  // P134 蔵
  // [134, 124] already covered
  // P135 廊下 (別館) — only edges where 135 < other (all above already done)
  [135, 136],
  // P136 響子私室
  [136, 117],
  // [136, 135] already covered
  // P137 猯藏の棲家
  // [137, 102] already covered
  // P138 鐘楼
  // [138, 124] already covered
  // P139 邪仙楼
  // [139, 124] already covered
  // P140 地蔵小路
  // [140, 101] and [140, 123] already covered
];

// ---------------------------------------------------------------------------
// Build lookup + expand edges to directional moves with synthetic commandNos.
// ---------------------------------------------------------------------------
const byNum = new Map(ROOMS.map((r) => [r.num, r]));
function locationOf(r) {
  if (r.root) return "命蓮寺";
  // P135廊下(別館) vs P130廊下: disambiguate via slug.
  const prefix = r.num >= 123 && r.num <= 134 || r.num === 138 || r.num === 139
    ? "霊廟"
    : "命蓮寺";
  return `${prefix}:${r.name}`;
}

const CMD_BASE = 11000;
let cmdSeq = 1;
/** Directional moves: { commandNo, fromNum, toNum, toLocation, label }. */
const MOVES = [];
for (const [a, b] of EDGE_PAIRS) {
  for (const [fromNum, toNum] of [
    [a, b],
    [b, a],
  ]) {
    const to = byNum.get(toNum);
    MOVES.push({
      commandNo: CMD_BASE + cmdSeq,
      fromNum,
      toNum,
      toLocation: locationOf(to),
      label: `前往 ${to.displayName.replace(/^命蓮寺 /, "").replace(/^霊廟 /, "")}`,
    });
    cmdSeq++;
  }
}

// Moves keyed by fromNum for scene exit emission.
const movesFrom = new Map();
for (const m of MOVES) {
  if (!movesFrom.has(m.fromNum)) movesFrom.set(m.fromNum, []);
  movesFrom.get(m.fromNum).push(m);
}

// ---------------------------------------------------------------------------
// Emit scene directories.
// ---------------------------------------------------------------------------
async function emitScenes() {
  for (const r of ROOMS) {
    const dirName = r.root ? "reiten" : `reiten-${r.slug}`;
    const dir = path.join(scenesRoot, dirName);
    await fs.mkdir(dir, { recursive: true });

    const exits = [];
    if (r.root) {
      // P101 山門 — outside cross-map links to other reachable maps.
      // 10704 (move-to-reiten) is how you ARRIVE at 命蓮寺, not triggered here.
      exits.push({ commandNo: 10701, toLocation: "神社", label: "前往 博麗神社" });
      exits.push({ commandNo: 10702, toLocation: "人間之里", label: "前往 人間之里" });
      exits.push({ commandNo: 10703, toLocation: "自宅", label: "回到 自宅" });
    }
    for (const m of movesFrom.get(r.num) ?? []) {
      exits.push({ commandNo: m.commandNo, toLocation: m.toLocation, label: m.label });
    }

    const scene = {
      id: dirName,
      location: locationOf(r),
      displayName: r.displayName,
      intro: r.intro,
      exits,
    };
    await fs.writeFile(
      path.join(dir, "scene.json"),
      JSON.stringify(scene, null, 2) + "\n",
      "utf-8",
    );
    await fs.writeFile(
      path.join(dir, "background.txt"),
      "﻿" + r.displayName + "\n",
      "utf-8",
    );
  }
}

// ---------------------------------------------------------------------------
// Emit generated reiten-move.ts.
// ---------------------------------------------------------------------------
async function emitHandler() {
  const lines = [];
  lines.push("/**");
  lines.push(" * Phase 7 (多地图) — Room-to-room movement for the 命蓮寺 (mapId=1).");
  lines.push(" *");
  lines.push(" * GENERATED by `modernization/scripts/gen-reiten-scenes.mjs` — do NOT");
  lines.push(" * edit by hand; edit ROOMS/EDGE_PAIRS there and re-run. The same data");
  lines.push(" * emits the 40 reiten scene dirs under `modernization/scenes/`, so the");
  lines.push(" * `toLocation` here always matches a scene's declared `location`.");
  lines.push(" *");
  lines.push(" * SINGLE SOURCE OF TRUTH: `MOVEMENT_CAN_MOVE_01.ERB` — the 原版 (ELSE)");
  lines.push(" * branch (NOT any mod-layer rewrite). Every directional move below is a");
  lines.push(" * type-1 or type-3 (walkable) edge from the original ERB; type-2");
  lines.push(" * (visible-not-walkable, e.g. P119↔P112) is excluded.");
  lines.push(" *");
  lines.push(" * Command numbers 11001+ are SYNTHETIC (clearly out of real COMF 1-999");
  lines.push(" * and 神社/人里 navigation 10701-10704).");
  lines.push(" *");
  lines.push(" * Location prefixes: 命蓮寺 (P101-P122, P135-P137, P140) and");
  lines.push(" * 霊廟 (P123-P134, P138-P139) — both map to mapId=1.");
  lines.push(" */");
  lines.push("");
  lines.push("import type { HandlerEntry } from \"../types.js\";");
  lines.push("import { cloneGameState } from \"../../state/game-state.js\";");
  lines.push("import { advanceTimeTicks } from \"../../state/settlement.js\";");
  lines.push("import { mapCanMove } from \"../../world/map-can-move.js\";");
  lines.push("import { setSlotLocation } from \"../../world/room-id-location.js\";");
  lines.push("import { pitfallArrivalEvents } from \"../../world/free-activity-events.js\";");
  lines.push("");
  lines.push("interface ReitenMove {");
  lines.push("  commandNo: number;");
  lines.push("  toLocation: string;");
  lines.push("}");
  lines.push("");
  lines.push("const REITEN_MOVES: readonly ReitenMove[] = [");
  for (const m of MOVES) {
    lines.push(
      `  { commandNo: ${m.commandNo}, toLocation: ${JSON.stringify(m.toLocation)} }, // P${m.fromNum} → P${m.toNum}`,
    );
  }
  lines.push("] as const;");
  lines.push("");
  lines.push("export function makeReitenRoomMoveHandlers(): HandlerEntry[] {");
  lines.push("  return REITEN_MOVES.map((m) => ({");
  lines.push("    commandNo: m.commandNo,");
  lines.push("    execCheck: (ctx) => {");
  lines.push("      const gate = mapCanMove(ctx.state, m.toLocation, ctx.state.master);");
  lines.push("      if (!gate.can) {");
  lines.push("        return {");
  lines.push("          ok: false,");
  lines.push("          reason: { kind: \"precondition\", message: gate.message ?? \"进不去\" },");
  lines.push("        };");
  lines.push("      }");
  lines.push("      return { ok: true };");
  lines.push("    },");
  lines.push("    handler: (ctx) => {");
  lines.push("      const next = cloneGameState(ctx.state);");
  lines.push("      setSlotLocation(next.master, m.toLocation);");
  lines.push("      advanceTimeTicks(next, 1);");
  lines.push("      const activityEvents = pitfallArrivalEvents(next, m.toLocation, ctx.now());");
  lines.push("      return {");
  lines.push("        state: next,");
  lines.push("        events: [");
  lines.push("          ...activityEvents,");
  lines.push("          {");
  lines.push("            kind: \"NARRATION\" as const,");
  lines.push("            timestamp: ctx.now(),");
  lines.push("            text: `%CALLNAME:MASTER% 移动到 ${m.toLocation}。`,");
  lines.push("          },");
  lines.push("        ],");
  lines.push("        outcome: \"ok\" as const,");
  lines.push("      };");
  lines.push("    },");
  lines.push("  }));");
  lines.push("}");
  lines.push("");

  await fs.writeFile(
    path.join(handlersDir, "reiten-move.ts"),
    lines.join("\n"),
    "utf-8",
  );
}

async function main() {
  await emitScenes();
  await emitHandler();
  // eslint-disable-next-line no-console
  console.log(
    `gen-reiten-scenes: ${ROOMS.length} rooms, ${EDGE_PAIRS.length} undirected edges → ${MOVES.length} directional moves.`,
  );
  console.log(`  scenes -> ${scenesRoot}/reiten*/`);
  console.log(`  handlers -> ${path.join(handlersDir, "reiten-move.ts")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
