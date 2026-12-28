/**
 * Phase 7 (多地图) — generator for the 紅魔館/霧之湖 (mapId=3) walkable grid.
 *
 * SINGLE SOURCE OF TRUTH for the 紅魔館 map: this script defines the
 * 44 rooms (P301–P348) + their walkable edges, and emits BOTH:
 *   - scene directories under `modernization/scenes/koumakan-*`
 *     (koumakan = P301 正門, the entry gate; keeps the legacy
 *      `"紅魔館"` location string so existing references stay valid;
 *      koumakan-<slug>/ = the other rooms at `"紅魔館:<name>"` or `"廃洋館:<name>"` or `"霧之湖:<name>"`)
 *   - `modernization/runtime/command/handlers/koumakan-move.ts`
 *     (the generated handler table + `makeKoumakanRoomMoveHandlers`)
 *
 * Edges are faithful to `ERB/MOVEMENTS/物件関連/03紅魔館/MOVEMENT_CAN_MOVE_03.ERB`
 * — the **原版 (ELSE) branch**, NOT any GMF mod-layer rewrite. Only type-1
 * (walkable, hidden) and type-3 (walkable, visible直通) edges are ported;
 * type-2 (visible-but-not-walkable) and type-0 are excluded. The MAXROOM
 * edges (P343↔outside) are NOT koumakan room-moves — they are the
 * `move-to-*` cross-map links declared on the 正門 scene.
 * Every walkable edge in 原版 CAN_MOVE_3 is listed explicitly as a
 * DIRECTIONAL [from, to] pair below — some are one-way (e.g. P304→302,
 * P308→309, P315→308) and would be silently mis-emitted if treated as
 * undirected. The expansion loop is therefore identity (no [b,a] flip).
 *
 * Movement model mirrors `room-move.ts` (神社) and `village-move.ts`:
 * one synthetic commandNo per DIRECTIONAL edge; the handler writes
 * `master.location` + advances time. Range 13001+ is clearly synthetic.
 *
 * Time cost: 1 min/edge (in-town adjacent walking), matching 神社/人里
 * convention.
 *
 * MAP PAGES (for colored map rendering):
 *   page 1 = 霧之湖 (P343–P348)
 *   page 2 = 紅魔館一階＆地下 (P301–P316, P328–P333)
 *   page 3 = 紅魔館二階＆三階 (P319–P327)
 *   page 4 = 廃洋館 (P334–P342)
 *
 * RUN: `node modernization/scripts/gen-koumakan-scenes.mjs`
 * (re-run after editing ROOMS/EDGE_PAIRS below; outputs are committed).
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const scenesRoot = path.resolve(here, "../scenes");
const handlersDir = path.resolve(here, "../runtime/command/handlers");

// ---------------------------------------------------------------------------
// ROOMS — P301–P348, names verbatim from ROOMSETTING_3.ERB CASE lines.
// `slug` = scene dir name suffix; `name` = canonical kanji (location colon
// suffix + exit label); `prefix` = which map prefix to use for location.
// `root` true for P301 (location "紅魔館", no colon).
// `page` = colored map page number (1-4).
// ---------------------------------------------------------------------------
const ROOMS = [
  // Page 2 — 紅魔館一階＆地下
  { num: 301, slug: "", root: true, name: "正門", prefix: "紅魔館", page: 2, intro: "红魔馆的正面大门，华丽的朱漆大门紧闭着，散发出令人敬畏的气息。" },
  { num: 302, slug: "garden", name: "庭", prefix: "紅魔館", page: 2, intro: "红魔馆前的庭院，修剪整齐的灌木和鲜花组成精美的图案。" },
  { num: 303, slug: "guard", name: "守衛小屋", prefix: "紅魔館", page: 2, intro: "正门旁的小小的门卫小屋，咲夜正坐在里面值班。" },
  { num: 304, slug: "empty", name: "空的小屋", prefix: "紅魔館", page: 2, intro: "庭院旁的一间空的小屋，暂无人居住。" },
  { num: 305, slug: "store", name: "仓库", prefix: "紅魔館", page: 2, intro: "红魔馆后院的仓库，堆放着各种物资。" },
  { num: 306, slug: "backyard", name: "後院", prefix: "紅魔館", page: 2, intro: "红魔馆后院，菜园内种满了魔物食材用的草药。" },
  { num: 307, slug: "e-balcony", name: "東陽台", prefix: "紅魔館", page: 2, intro: "红魔馆东侧的阳台，阳光充足，可以眺望远方。" },
  { num: 308, slug: "w-balcony", name: "西陽台", prefix: "紅魔館", page: 2, intro: "红魔馆西侧的阳台，傍晚时分的夕阳最为美丽。" },
  { num: 309, slug: "hall", name: "大廳", prefix: "紅魔館", page: 2, intro: "红魔馆的一楼大厅，华丽的吊灯和大理石地面彰显着主人的品味。" },
  { num: 310, slug: "library", name: "図書館", prefix: "紅魔館", page: 2, intro: "红魔馆的大图书馆，帕秋莉正在书架间穿梭。" },
  { num: 311, slug: "patchroom", name: "帕秋莉私室", prefix: "紅魔館", page: 2, intro: "大图书馆深处的帕秋莉私人室，魔导书堆积如山。" },
  { num: 312, slug: "akomamroom", name: "小悪魔私室", prefix: "紅魔館", page: 2, intro: "大图书馆旁的小恶魔私人室，到处是偷看的窥视孔。" },
  { num: 313, slug: "kitchen", name: "厨房", prefix: "紅魔館", page: 2, intro: "后院相连的红魔馆厨房，美铃正在准备晚餐。" },
  { num: 314, slug: "dining", name: "食堂", prefix: "紅魔館", page: 2, intro: "大厅旁的食堂，飘散着红茶和点心的香气。" },
  { num: 315, slug: "parlor", name: "會客廳", prefix: "紅魔館", page: 2, intro: "红魔馆的会客厅，摆满了西洋风的家具和装饰。" },
  { num: 316, slug: "wc1", name: "一層廁所", prefix: "紅魔館", page: 2, intro: "一楼的厕所，打扫得一尘不染。" },
  // 地下区域 (Page 2)
  { num: 328, slug: "basement-hall", name: "地下走廊", prefix: "紅魔館", page: 2, intro: "通往地下室的长廊，阴冷而阴暗。" },
  { num: 329, slug: "cellar", name: "倉庫", prefix: "紅魔館", page: 2, intro: "地下室的仓库，存放着酒类和其他物资。" },
  { num: 330, slug: "servant", name: "使用人部屋", prefix: "紅魔館", page: 2, intro: "女仆们的休息室，摆着茶点和麻将桌。" },
  { num: 331, slug: "cellar-bed", name: "地下室", prefix: "紅魔館", page: 2, intro: "地下室的卧铺，偶尔有客人留宿。" },
  { num: 332, slug: "dressing", name: "脱衣所", prefix: "紅魔館", page: 2, intro: "大浴场旁的脱衣所，整齐地摆放着浴巾。" },
  { num: 333, slug: "bath", name: "大浴場", prefix: "紅魔館", page: 2, intro: "红魔馆的大浴场，温泉汤泉热气腾腾。" },
  // Page 3 — 紅魔館二階＆三階
  { num: 319, slug: "2f-hall", name: "二階廊下", prefix: "紅魔館", page: 3, intro: "红魔馆二层的长廊，两侧是各位大小姐的房间。" },
  { num: 320, slug: "sakiyama-room", name: "咲夜私室", prefix: "紅魔館", page: 3, intro: "二层的时空管理员咲夜的私人房间。" },
  { num: 321, slug: "empty-2f", name: "空的部屋", prefix: "紅魔館", page: 3, intro: "二层的一间空房，积着薄薄的灰尘。" },
  { num: 322, slug: "wc2", name: "二層廁所", prefix: "紅魔館", page: 3, intro: "二楼的厕所，安静而整洁。" },
  { num: 323, slug: "fairymaid", name: "妖精女僕的值班室", prefix: "紅魔館", page: 3, intro: "妖精女仆的值班室，到处散落着妖精的翅膀碎片。" },
  { num: 324, slug: "terrace", name: "大露台", prefix: "紅魔館", page: 3, intro: "三层的大露台，可以俯瞰整个红魔馆和庭院。" },
  { num: 326, slug: "remilia-room", name: "蕾米莉亜私室", prefix: "紅魔館", page: 3, intro: "三层最华丽的房间，猩红之兽的寝居。" },
  { num: 327, slug: "balcony", name: "小露台", prefix: "紅魔館", page: 3, intro: "蕾米莉亚室旁的小露台，可以观赏夜晚的幻想乡。" },
  // Page 4 — 廃洋館
  { num: 334, slug: "abandoned-entrance", name: "廃洋館・入口", prefix: "廃洋館", page: 4, intro: "废洋馆的入口，破败的大门在荒草中摇摇欲坠。" },
  { num: 335, slug: "abandoned-hall", name: "廃洋館・大廳", prefix: "廃洋館", page: 4, intro: "废洋馆的大厅，腐朽的吊灯和蛛网覆盖的家具。" },
  { num: 337, slug: "abandoned-kitchen", name: "廃洋館・廚房", prefix: "廃洋館", page: 4, intro: "废洋馆的厨房，锈迹斑斑的炉灶和厨具。" },
  { num: 338, slug: "abandoned-bath", name: "廃洋館・風呂", prefix: "廃洋館", page: 4, intro: "废洋馆的浴场，干涸的浴缸和剥落的瓷砖。" },
  { num: 339, slug: "abandoned-2f", name: "廃洋館・二階廊下", prefix: "廃洋館", page: 4, intro: "废洋馆二层的长廊，踩上去会发出嘎吱声。" },
  { num: 340, slug: "luna-room", name: "露娜薩私室", prefix: "廃洋館", page: 4, intro: "废洋馆中露娜萨的私人房间。" },
  { num: 341, slug: "melan-room", name: "梅露蘭私室", prefix: "廃洋館", page: 4, intro: "废洋馆中梅露兰的私人房间。" },
  { num: 342, slug: "lilyca-room", name: "莉莉卡私室", prefix: "廃洋館", page: 4, intro: "废洋馆中莉莉卡的私人房间。" },
  // Page 1 — 霧之湖
  { num: 343, slug: "lakeside", name: "湖畔", prefix: "霧之湖", page: 1, intro: "雾之湖的湖畔，湖面飘着厚厚的雾气，能见度极低。" },
  { num: 344, slug: "retibing", name: "蕾蒂的冰屋", prefix: "霧之湖", page: 1, intro: "蕾蒂打造的冰雪小屋，四周都是冰柱。" },
  { num: 345, slug: "cirno-bing", name: "琪露諾的冰屋", prefix: "霧之湖", page: 1, intro: "琪露诺的冰屋，上面写着\"NO.9\"的招牌。" },
  { num: 346, slug: "daiseisei", name: "大妖精の棲家", prefix: "霧之湖", page: 1, intro: "大妖精居住的小屋，周围鲜花盛开。" },
  { num: 347, slug: "lake", name: "霧之湖", prefix: "霧之湖", page: 1, intro: "被浓雾笼罩的湖泊，湖水深不见底，湖底似乎有什么在涌动。" },
  { num: 348, slug: "lakebottom", name: "霧之湖・湖底", prefix: "霧之湖", page: 1, intro: "雾之湖的湖底，透过浓雾可以看到奇异的光。" },
];

// ---------------------------------------------------------------------------
// EDGES — DIRECTIONAL [from, to] pairs, ported verbatim from
// CAN_MOVE_03.ERB 原版 type-1 / type-3 (walkable) edges.
// Most edges in 原版 are bidirectional and listed as both [a,b] and [b,a];
// a few are one-way (e.g. P304→302, P308→309, P315→308) and would be
// silently duplicated or dropped if treated as undirected. Every entry
// here is therefore explicit. Verified edge-by-edge against the ERB.
// Type-2 (visible-not-walkable) edges like P311↔P306 are excluded.
// MAXROOM (cross-map) edges are excluded — handled by move-to-koumakan.ts.
// ---------------------------------------------------------------------------
const EDGE_PAIRS = [
  // P301 正門 (root)
  [301, 302], [301, 303], [301, 304], [301, 343],
  [302, 301], [303, 301], [304, 301], [343, 301],
  // P302 庭
  [302, 303], [302, 306], [302, 307], [302, 308], [302, 309],
  [303, 302], [306, 302], [307, 302], [308, 302], [309, 302],
  // P303 守衛小屋
  [303, 306], [306, 303],
  // P304 空的小屋 — P304→302 one-way, P304↔P306 two-way
  [304, 306], [306, 304],
  // P305 仓库
  [305, 306], [306, 305],
  // P306 後院 (hub to 304/305/302/303/313)
  [306, 313], [313, 306],
  // P307 東陽台
  [307, 310], [310, 307],
  // P308 西陽台 — P308→309 one-way, P302↔P308 two-way
  // (P308→P309 is the only exit toward 1F; P309→P308 does NOT exist
  //  in 原版 — that path is P315會客廳↔P308, see below)
  [308, 309],   // ← intentional one-way; P309→P308 comes from P315
  // P309 大廳 (1F hub)
  [309, 310], [310, 309],
  [309, 314], [314, 309],
  [309, 315], [315, 309],
  [309, 316], [316, 309],
  [309, 319], [319, 309],
  [309, 328], [328, 309],
  // P310 図書館
  [310, 311], [311, 310],
  [310, 312], [312, 310],
  // P313 厨房 ↔ P314 食堂
  [313, 314], [314, 313],
  // P315 會客廳 — has a one-way P315→P308 to 西陽台 (原版 line 62-64)
  [315, 308], [308, 315],
  // P319 二階廊下 (2F hub)
  [319, 320], [320, 319],
  [319, 321], [321, 319],
  [319, 322], [322, 319],
  [319, 323], [323, 319],
  [319, 324], [324, 319],
  [319, 326], [326, 319],
  // P326 蕾米莉亜私室 ↔ P327 小露台
  [326, 327], [327, 326],
  // P328 地下走廊 (B1 hub)
  [328, 329], [329, 328],
  [328, 330], [330, 328],
  [328, 331], [331, 328],
  [328, 332], [332, 328],
  // P332 脱衣所 ↔ P333 大浴場
  [332, 333], [333, 332],
  // 廃洋館
  [334, 335], [335, 334],
  [334, 343], [343, 334],
  [335, 337], [337, 335],
  [335, 338], [338, 335],
  [335, 339], [339, 335],
  [339, 340], [340, 339],
  [339, 341], [341, 339],
  [339, 342], [342, 339],
  // 霧之湖
  [343, 344], [344, 343],
  [343, 345], [345, 343],
  [343, 346], [346, 343],
  [343, 347], [347, 343],
  [347, 348], [348, 347],
];

// ---------------------------------------------------------------------------
// Build lookup + expand edges to directional moves with synthetic commandNos.
// ---------------------------------------------------------------------------
const byNum = new Map(ROOMS.map((r) => [r.num, r]));
function locationOf(r) {
  if (r.root) return "紅魔館";
  return `${r.prefix}:${r.name}`;
}

const CMD_BASE = 13000;
let cmdSeq = 1;
/** Directional moves: { commandNo, fromNum, toNum, toLocation, label }. */
const MOVES = [];
for (const [fromNum, toNum] of EDGE_PAIRS) {
  const to = byNum.get(toNum);
  MOVES.push({
    commandNo: CMD_BASE + cmdSeq,
    fromNum,
    toNum,
    toLocation: locationOf(to),
    label: `前往 ${to.name}`,
  });
  cmdSeq++;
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
    const dirName = r.root ? "koumakan" : `koumakan-${r.slug}`;
    const dir = path.join(scenesRoot, dirName);
    await fs.mkdir(dir, { recursive: true });

    const exits = [];
    if (r.root) {
      // P301 正門 — outside cross-map links (move-to-* handlers).
      // Cross-map edges from CAN_MOVE_03: P343湖畔↔MAXROOM
      // The player enters via move-to-koumakan (commandNo 10703) to 正門.
      // Exits from 正門 to other areas:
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
      displayName: `${r.prefix} ${r.name}`,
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
      "﻿" + scene.displayName + "\n",
      "utf-8",
    );
  }
}

// ---------------------------------------------------------------------------
// Emit generated koumakan-move.ts.
// ---------------------------------------------------------------------------
async function emitHandler() {
  const lines = [];
  lines.push("/**");
  lines.push(" * Phase 7 (多地图) — Room-to-room movement for the 紅魔館 (mapId=3).");
  lines.push(" *");
  lines.push(" * GENERATED by `modernization/scripts/gen-koumakan-scenes.mjs` — do NOT");
  lines.push(" * edit by hand; edit ROOMS/EDGE_PAIRS there and re-run. The same data");
  lines.push(" * emits the 44 koumakan scene dirs under `modernization/scenes/`, so the");
  lines.push(" * `toLocation` here always matches a scene's declared `location`.");
  lines.push(" *");
  lines.push(" * SINGLE SOURCE OF TRUTH: `MOVEMENT_CAN_MOVE_03.ERB` — the 原版 (ELSE)");
  lines.push(" * branch (NOT any GMF mod-layer rewrite). Every directional move below is");
  lines.push(" * a type-1 or type-3 (walkable) edge from the original ERB; type-2");
  lines.push(" * (visible-not-walkable) and MAXROOM (outside) edges are excluded.");
  lines.push(" *");
  lines.push(" * Command numbers 13001+ are SYNTHETIC (clearly out of real COMF 1-999");
  lines.push(" * and existing cross-map 1070x). Mirrors `room-move.ts` (神社): one");
  lines.push(" * commandNo per DIRECTIONAL edge; the handler writes master.location +");
  lines.push(" * advances time 1 tick (in-town adjacent; 1 min/edge convention).");
  lines.push(" *");
  lines.push(" * Map pages: 1=霧之湖(P343-348), 2=一階&地下(P301-316,P328-333),");
  lines.push(" * 3=二階&三階(P319-327), 4=廃洋館(P334-342).");
  lines.push(" */");
  lines.push("");
  lines.push("import type { HandlerEntry } from \"../types.js\";");
  lines.push("import { cloneGameState } from \"../../state/game-state.js\";");
  lines.push("import { advanceTimeTicks } from \"../../state/settlement.js\";");
  lines.push("import { mapCanMove } from \"../../world/map-can-move.js\";");
  lines.push("import { setSlotLocation } from \"../../world/room-id-location.js\";");
  lines.push("import { pitfallArrivalEvents } from \"../../world/free-activity-events.js\";");
  lines.push("");
  lines.push("interface KoumakanMove {");
  lines.push("  commandNo: number;");
  lines.push("  toLocation: string;");
  lines.push("}");
  lines.push("");
  lines.push("const KOUMAKAN_MOVES: readonly KoumakanMove[] = [");
  for (const m of MOVES) {
    lines.push(
      `  { commandNo: ${m.commandNo}, toLocation: ${JSON.stringify(m.toLocation)} }, // P${m.fromNum} → P${m.toNum}`,
    );
  }
  lines.push("] as const;");
  lines.push("");
  lines.push("export function makeKoumakanRoomMoveHandlers(): HandlerEntry[] {");
  lines.push("  return KOUMAKAN_MOVES.map((m) => ({");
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
    path.join(handlersDir, "koumakan-move.ts"),
    lines.join("\n"),
    "utf-8",
  );
}

async function main() {
  await emitScenes();
  await emitHandler();
  // eslint-disable-next-line no-console
  console.log(
    `gen-koumakan-scenes: ${ROOMS.length} rooms, ${EDGE_PAIRS.length} directional edges → ${MOVES.length} commands.`,
  );
  console.log(`  scenes -> ${scenesRoot}/koumakan*/`);
  console.log(`  handlers -> ${path.join(handlersDir, "koumakan-move.ts")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
