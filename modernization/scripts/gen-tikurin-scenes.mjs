/**
 * Phase 7 (多地图) — generator for the 迷途竹林/永遠亭/夢幻館 (mapId=4) grid.
 *
 * SINGLE SOURCE OF TRUTH for the 竹林 map: this script defines the
 * ~60 rooms (P401–P466) + their walkable edges, and emits BOTH:
 *   - scene directories under `modernization/scenes/tikurin-*`
 *     (tikurin = P447 竹林入口, the ENTRANCE room; keeps the bare
 *      `"迷途竹林"` location string as the cross-map landing spot;
 *      tikurin-<slug>/ = the other rooms at `"<prefix>:<name>"`)
 *   - `modernization/runtime/command/handlers/tikurin-move.ts`
 *     (the generated handler table + `makeTikurinRoomMoveHandlers`)
 *
 * Edges are faithful to `ERB/MOVEMENTS/物件関連/04竹林/MOVEMENT_CAN_MOVE_04.ERB`
 * — the **原版 (ELSE) branch**. Only type-1 (walkable, hidden) and type-3
 * (walkable, visible直通) edges are ported; type-2 (visible-but-not-walkable,
 * e.g. P464↔P466) and type-0 are excluded. The MAXROOM edge (P447↔outside)
 * is NOT a tikurin room-move — it is the `move-to-*` cross-map link declared
 * on the 竹林入口 scene.
 * Every walkable edge is listed as an explicit DIRECTIONAL [from, to] pair.
 * Verified edge-by-edge against the ERB (all edges happen to be symmetric in
 * this map, but they are still listed directionally per the koumakan lesson).
 *
 * Movement model mirrors `koumakan-move.ts` / `reiten-move.ts`: one synthetic
 * commandNo per DIRECTIONAL edge; the handler writes master.location +
 * advances time 1 tick. Range 14001+ is clearly synthetic (out of real COMF
 * 1-999, cross-map 1070x, 神社 107xx, 人里 12xxx, 命蓮寺 11xxx, 紅魔館 13xxx).
 *
 * Location prefixes (all → mapId=4 via MAP_ID_BY_PREFIX):
 *   永遠亭 (P401-P430) — page 1 (MAPNAME:1 永远亭)
 *   夢幻館 (P450-P466) — page 2 (MAPNAME:2 梦幻馆)
 *   迷途竹林 (P431-P447) — page 3 (MAPNAME:3 迷途竹林); P447 竹林入口 = root (bare)
 *
 * RUN: `node modernization/scripts/gen-tikurin-scenes.mjs`
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const scenesRoot = path.resolve(here, "../scenes");
const handlersDir = path.resolve(here, "../runtime/command/handlers");

// ---------------------------------------------------------------------------
// ROOMS — names verbatim from ROOMSETTING_4.ERB / CAN_MOVE_04.ERB CASE lines.
// `slug` = scene dir name suffix; `name` = canonical kanji (location colon
// suffix + exit label); `prefix` = which map prefix to use for location.
// `root` true for P447 竹林入口 (location "迷途竹林", no colon).
// `page` = colored map page (1 永遠亭 / 2 夢幻館 / 3 迷途竹林).
// ---------------------------------------------------------------------------
const ROOMS = [
  // Page 1 — 永遠亭
  { num: 401, slug: "eientei-gate", name: "永遠亭入口", prefix: "永遠亭", page: 1, intro: "永远亭的入口，被浓密的竹林环绕，唯有知情者才能找到这条路。" },
  { num: 403, slug: "waiting", name: "待合室", prefix: "永遠亭", page: 1, intro: "永远亭的候诊室，来求医的人在此等候。" },
  { num: 404, slug: "clinic", name: "診察室", prefix: "永遠亭", page: 1, intro: "永远亭的诊察室，永琳在此为患者看诊。" },
  { num: 405, slug: "pharmacy", name: "配药室", prefix: "永遠亭", page: 1, intro: "永远亭的配药室，架上摆满了各种草药与丹方。" },
  { num: 406, slug: "guest-wc", name: "来客用廁所", prefix: "永遠亭", page: 1, intro: "供来客使用的厕所，打扫得干净整洁。" },
  { num: 407, slug: "corridor", name: "廊下", prefix: "永遠亭", page: 1, intro: "永远亭的主廊道，连通宅邸各处。" },
  { num: 408, slug: "mid-corridor", name: "中廊下", prefix: "永遠亭", page: 1, intro: "永远亭内侧的中廊，两旁是各位居民的房间。" },
  { num: 409, slug: "passage", name: "走廊", prefix: "永遠亭", page: 1, intro: "通往庭院的走廊，可以望见永远亭的内院。" },
  { num: 410, slug: "tewi-room", name: "帝私室", prefix: "永遠亭", page: 1, intro: "因幡帝的私人房间，散落着各种恶作剧的道具。" },
  { num: 411, slug: "udonge-room", name: "鈴仙私室", prefix: "永遠亭", page: 1, intro: "铃仙·优昙华院·因幡的私人房间，收拾得井井有条。" },
  { num: 412, slug: "empty-eientei", name: "空的部屋", prefix: "永遠亭", page: 1, intro: "永远亭的一间空房，随时可供客人入住。" },
  { num: 413, slug: "eirin-room", name: "永琳私室", prefix: "永遠亭", page: 1, intro: "八意永琳的私人房间，堆满了古老的医书与月之知识。" },
  { num: 414, slug: "kaguya-room", name: "輝夜私室", prefix: "永遠亭", page: 1, intro: "蓬莱山辉夜的私人房间，奢华而慵懒的公主寝居。" },
  { num: 415, slug: "eientei-hall", name: "大廳", prefix: "永遠亭", page: 1, intro: "永远亭的大厅，宽敞的和室可供众人聚会。" },
  { num: 416, slug: "eientei-living", name: "居間", prefix: "永遠亭", page: 1, intro: "永远亭的起居间，暖桌旁常有人闲坐。" },
  { num: 417, slug: "eientei-kitchen", name: "廚房", prefix: "永遠亭", page: 1, intro: "永远亭的厨房，飘着熬药与做饭混合的气味。" },
  { num: 418, slug: "eientei-wc", name: "厠", prefix: "永遠亭", page: 1, intro: "永远亭内的厕所。" },
  { num: 419, slug: "eientei-dressing", name: "脱衣所", prefix: "永遠亭", page: 1, intro: "浴室旁的脱衣所，整齐地叠放着浴衣。" },
  { num: 420, slug: "eientei-bath", name: "風呂", prefix: "永遠亭", page: 1, intro: "永远亭的浴室，热气氤氲，可透过窗看见月色。" },
  { num: 421, slug: "eientei-garden", name: "庭", prefix: "永遠亭", page: 1, intro: "永远亭的内院，栽种着药草的菜园。" },
  { num: 422, slug: "eientei-backyard", name: "後院", prefix: "永遠亭", page: 1, intro: "永远亭的后院，少有人至的僻静之地。" },
  { num: 424, slug: "eientei-store", name: "庫房", prefix: "永遠亭", page: 1, intro: "永远亭的库房，堆放着旧物与储备。" },
  { num: 426, slug: "eientei-2f", name: "二階廊下", prefix: "永遠亭", page: 1, intro: "永远亭二层的廊道。" },
  { num: 427, slug: "eientei-2f-store", name: "倉庫", prefix: "永遠亭", page: 1, intro: "二层的仓库，尘封着许久未用的杂物。" },
  { num: 428, slug: "eientei-2f-empty", name: "二階空的部屋", prefix: "永遠亭", page: 1, intro: "二层的一间空房，已经收拾整齐。" },
  { num: 430, slug: "eientei-basement", name: "地下室", prefix: "永遠亭", page: 1, intro: "永远亭的地下室，隐秘而少有人知。" },
  // Page 3 — 迷途竹林
  { num: 431, slug: "rabbit-den", name: "兎的洞穴", prefix: "迷途竹林", page: 3, intro: "竹林中兔子们聚居的洞穴，铺着柔软的干草。" },
  { num: 432, slug: "kagerou-house", name: "影狼的家", prefix: "迷途竹林", page: 3, intro: "今泣月夜的居所，屋里透着野性的气息。" },
  { num: 433, slug: "slant-bamboo", name: "斜角的竹林", prefix: "迷途竹林", page: 3, intro: "斜生的竹子交错遮天，是竹林深处的一处岔口。" },
  { num: 434, slug: "lost-path", name: "迷失的小道", prefix: "迷途竹林", page: 3, intro: "迷途竹林中错综的小道，一不留神便会迷失方向。" },
  { num: 435, slug: "well", name: "井戸", prefix: "迷途竹林", page: 3, intro: "竹林中的一口古井，可以在此打水。" },
  { num: 436, slug: "nameless-hill", name: "無名之丘", prefix: "迷途竹林", page: 3, intro: "竹林边一座无名的小丘，视野开阔。" },
  { num: 437, slug: "medicine-house", name: "梅蒂欣的家", prefix: "迷途竹林", page: 3, intro: "梅蒂欣·梅兰可莉的居所，弥漫着毒气的西式小屋。" },
  { num: 438, slug: "sunflower-field", name: "太陽花田", prefix: "迷途竹林", page: 3, intro: "一望无际的太阳花田，风见幽香常在此徘徊。" },
  { num: 439, slug: "larva-house", name: "拉尔瓦的家", prefix: "迷途竹林", page: 3, intro: "拉尔瓦的家，花田旁一间朴素的小屋。" },
  { num: 440, slug: "ruined-house", name: "廃屋", prefix: "迷途竹林", page: 3, intro: "竹林中的一间废屋，可供投宿者暂居。" },
  { num: 441, slug: "hotspring", name: "温泉", prefix: "迷途竹林", page: 3, intro: "竹林深处涌出的天然温泉，热气升腾。" },
  { num: 442, slug: "empty-hut", name: "空的小屋", prefix: "迷途竹林", page: 3, intro: "竹林中的一间空小屋，有人住进来便会整理一新。" },
  { num: 443, slug: "mystia-house", name: "米斯蒂亜的家", prefix: "迷途竹林", page: 3, intro: "米斯蒂娅·萝蕾拉的居所，兼作夜雀烤摊的据点。" },
  { num: 444, slug: "yakitori-stall", name: "夜雀的小攤", prefix: "迷途竹林", page: 3, intro: "米斯蒂娅的烤七鳃鳗小摊，夜里灯火与歌声交织。" },
  { num: 445, slug: "mokou-house", name: "妹紅的家", prefix: "迷途竹林", page: 3, intro: "藤原妹红的居所，炉火终年不熄。" },
  { num: 446, slug: "shrine-small", name: "祠", prefix: "迷途竹林", page: 3, intro: "竹林中的一座小祠，供奉着不知名的神明。" },
  { num: 447, slug: "", root: true, name: "竹林入口", prefix: "迷途竹林", page: 3, intro: "迷途竹林的入口，从人间之里方向踏入的旅人常在此迷路。" },
  // Page 2 — 夢幻館
  { num: 450, slug: "genkan", name: "玄関", prefix: "夢幻館", page: 2, intro: "梦幻馆的玄关，西洋风的门厅透着异国情调。" },
  { num: 451, slug: "kurumi-room", name: "胡桃私室", prefix: "夢幻館", page: 2, intro: "胡桃的私人房间，散落着少女的小物件。" },
  { num: 452, slug: "elly-room", name: "艾麗私室", prefix: "夢幻館", page: 2, intro: "艾丽的私人房间，角落里靠着她的大镰刀。" },
  { num: 453, slug: "dining-room", name: "用餐房間", prefix: "夢幻館", page: 2, intro: "梦幻馆的餐厅，长桌上铺着洁白的桌布。" },
  { num: 454, slug: "bathroom", name: "浴室", prefix: "夢幻館", page: 2, intro: "梦幻馆的浴室，西式的浴缸洁白光亮。" },
  { num: 455, slug: "wc-genmukan", name: "廁所", prefix: "夢幻館", page: 2, intro: "梦幻馆的厕所，一尘不染。" },
  { num: 456, slug: "store-genmukan", name: "倉庫", prefix: "夢幻館", page: 2, intro: "梦幻馆的仓库，堆放着旧家具与杂物。" },
  { num: 457, slug: "mugetsu-room", name: "夢月私室", prefix: "夢幻館", page: 2, intro: "梦月的私人房间，梦境与现实在此交界。" },
  { num: 458, slug: "genmukan-corridor", name: "廊下", prefix: "夢幻館", page: 2, intro: "梦幻馆的廊道，连接各个房间。" },
  { num: 459, slug: "gengetsu-room", name: "幻月私室", prefix: "夢幻館", page: 2, intro: "幻月的私人房间，充满了梦幻般的暖意。" },
  { num: 460, slug: "empty-genmukan", name: "空的部屋", prefix: "夢幻館", page: 2, intro: "梦幻馆的一间空房。" },
  { num: 461, slug: "living-genmukan", name: "生活間", prefix: "夢幻館", page: 2, intro: "梦幻馆的生活起居间，暖桌旁摆着几张沙发。" },
  { num: 462, slug: "veranda", name: "陽台", prefix: "夢幻館", page: 2, intro: "梦幻馆的阳台，可以晾晒衣物、眺望月色。" },
  { num: 463, slug: "yuuka-room", name: "幽香私室", prefix: "夢幻館", page: 2, intro: "风见幽香的私人房间，四处摆满了鲜花。" },
  { num: 464, slug: "terrace-genmukan", name: "露台", prefix: "夢幻館", page: 2, intro: "幽香室外的露台，与花田遥遥相望。" },
  { num: 465, slug: "genmukan-hall", name: "大堂", prefix: "夢幻館", page: 2, intro: "梦幻馆的大堂，宽敞明亮的西式厅堂。" },
  { num: 466, slug: "genmukan-garden", name: "庭", prefix: "夢幻館", page: 2, intro: "梦幻馆的庭院，与太阳花田相连。" },
];

// ---------------------------------------------------------------------------
// EDGES — DIRECTIONAL [from, to] pairs, ported verbatim from
// CAN_MOVE_04.ERB 原版 type-1 / type-3 (walkable) edges.
// Type-2 (visible-not-walkable: P464↔P466) excluded.
// MAXROOM (cross-map: P447↔outside) excluded — handled by move-to-tikurin.ts.
// ---------------------------------------------------------------------------
const EDGE_PAIRS = [
  // 永遠亭
  [401, 403], [401, 405], [401, 433], [401, 435],
  [403, 401], [403, 404], [403, 406], [403, 407],
  [404, 403], [404, 405],
  [405, 401], [405, 404], [405, 417], [405, 422],
  [406, 403],
  [407, 403], [407, 408], [407, 409], [407, 418], [407, 419], [407, 426], [407, 430],
  [408, 407], [408, 410], [408, 411], [408, 412], [408, 413], [408, 414], [408, 415], [408, 416],
  [409, 407], [409, 412], [409, 413], [409, 414], [409, 416], [409, 424], [409, 421],
  [410, 408], [410, 411],
  [411, 408], [411, 410],
  [412, 408], [412, 409], [412, 413],
  [413, 408], [413, 409], [413, 412], [413, 414],
  [414, 408], [414, 409], [414, 413],
  [415, 408], [415, 416], [415, 417],
  [416, 408], [416, 409], [416, 415], [416, 417],
  [417, 405], [417, 415], [417, 416], [417, 422],
  [418, 407],
  [419, 407], [419, 420],
  [420, 419],
  [421, 409], [421, 422],
  [422, 405], [422, 417], [422, 421],
  [424, 409],
  [426, 407], [426, 427], [426, 428],
  [427, 426],
  [428, 426],
  [430, 407],
  // 迷途竹林
  [431, 433],
  [432, 433],
  [433, 401], [433, 431], [433, 432], [433, 434], [433, 442], [433, 443], [433, 444],
  [434, 433], [434, 435], [434, 440], [434, 441], [434, 445], [434, 446], [434, 447],
  [435, 401], [435, 434], [435, 436],
  [436, 438], [436, 435], [436, 437],
  [437, 436],
  [438, 439], [438, 450], [438, 436], [438, 466],
  [439, 438],
  [440, 434], [440, 447],
  [441, 434],
  [442, 433], [442, 444],
  [443, 433], [443, 444],
  [444, 433], [444, 442], [444, 443], [444, 446], [444, 447],
  [445, 434], [445, 447],
  [446, 434], [446, 444], [446, 447],
  [447, 434], [447, 440], [447, 444], [447, 445], [447, 446],
  // 夢幻館
  [450, 438], [450, 451], [450, 452], [450, 465], [450, 466],
  [451, 450],
  [452, 450],
  [453, 465],
  [454, 465],
  [455, 465],
  [456, 465],
  [457, 458],
  [458, 457], [458, 459], [458, 461], [458, 463], [458, 465],
  [459, 458],
  [460, 465],
  [461, 458], [461, 462], [461, 465],
  [462, 461], [462, 466],
  [463, 458], [463, 464],
  [464, 463],
  [465, 450], [465, 453], [465, 454], [465, 455], [465, 456], [465, 458], [465, 460], [465, 461],
  [466, 450], [466, 438], [466, 462],
];

// ---------------------------------------------------------------------------
// Build lookup + expand edges to directional moves with synthetic commandNos.
// ---------------------------------------------------------------------------
const byNum = new Map(ROOMS.map((r) => [r.num, r]));
function locationOf(r) {
  if (r.root) return "迷途竹林";
  return `${r.prefix}:${r.name}`;
}

const CMD_BASE = 14000;
let cmdSeq = 1;
/** Directional moves: { commandNo, fromNum, toNum, toLocation, label }. */
const MOVES = [];
for (const [fromNum, toNum] of EDGE_PAIRS) {
  const from = byNum.get(fromNum);
  const to = byNum.get(toNum);
  if (!from) throw new Error(`edge from unknown room P${fromNum}`);
  if (!to) throw new Error(`edge to unknown room P${toNum}`);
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
    const dirName = r.root ? "tikurin" : `tikurin-${r.slug}`;
    const dir = path.join(scenesRoot, dirName);
    await fs.mkdir(dir, { recursive: true });

    const exits = [];
    if (r.root) {
      // P447 竹林入口 — outside cross-map links (move-to-* handlers).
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
      displayName: r.root ? r.name : `${r.prefix} ${r.name}`,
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
// Emit generated tikurin-move.ts.
// ---------------------------------------------------------------------------
async function emitHandler() {
  const lines = [];
  lines.push("/**");
  lines.push(" * Phase 7 (多地图) — Room-to-room movement for the 竹林 (mapId=4).");
  lines.push(" *");
  lines.push(" * GENERATED by `modernization/scripts/gen-tikurin-scenes.mjs` — do NOT");
  lines.push(" * edit by hand; edit ROOMS/EDGE_PAIRS there and re-run. The same data");
  lines.push(" * emits the tikurin scene dirs under `modernization/scenes/`, so the");
  lines.push(" * `toLocation` here always matches a scene's declared `location`.");
  lines.push(" *");
  lines.push(" * SINGLE SOURCE OF TRUTH: `MOVEMENT_CAN_MOVE_04.ERB` — the 原版 (ELSE)");
  lines.push(" * branch. Every directional move below is a type-1 or type-3 (walkable)");
  lines.push(" * edge from the original ERB; type-2 (P464↔P466) and MAXROOM (outside)");
  lines.push(" * edges are excluded.");
  lines.push(" *");
  lines.push(" * Command numbers 14001+ are SYNTHETIC. Mirrors `koumakan-move.ts`: one");
  lines.push(" * commandNo per DIRECTIONAL edge; the handler writes master.location +");
  lines.push(" * advances time 1 tick (in-town adjacent; 1 min/edge convention).");
  lines.push(" *");
  lines.push(" * Prefixes: 永遠亭(P401-430,page1) / 夢幻館(P450-466,page2) /");
  lines.push(" * 迷途竹林(P431-447,page3, P447 竹林入口 = root bare location).");
  lines.push(" */");
  lines.push("");
  lines.push("import type { HandlerEntry } from \"../types.js\";");
  lines.push("import { cloneGameState } from \"../../state/game-state.js\";");
  lines.push("import { advanceTimeTicks } from \"../../state/settlement.js\";");
  lines.push("import { mapCanMove } from \"../../world/map-can-move.js\";");
  lines.push("import { setSlotLocation } from \"../../world/room-id-location.js\";");
  lines.push("import { pitfallArrivalEvents } from \"../../world/free-activity-events.js\";");
  lines.push("");
  lines.push("interface TikurinMove {");
  lines.push("  commandNo: number;");
  lines.push("  toLocation: string;");
  lines.push("}");
  lines.push("");
  lines.push("const TIKURIN_MOVES: readonly TikurinMove[] = [");
  for (const m of MOVES) {
    lines.push(
      `  { commandNo: ${m.commandNo}, toLocation: ${JSON.stringify(m.toLocation)} }, // P${m.fromNum} → P${m.toNum}`,
    );
  }
  lines.push("] as const;");
  lines.push("");
  lines.push("export function makeTikurinRoomMoveHandlers(): HandlerEntry[] {");
  lines.push("  return TIKURIN_MOVES.map((m) => ({");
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
    path.join(handlersDir, "tikurin-move.ts"),
    lines.join("\n"),
    "utf-8",
  );
}

async function main() {
  await emitScenes();
  await emitHandler();
  // eslint-disable-next-line no-console
  console.log(
    `gen-tikurin-scenes: ${ROOMS.length} rooms, ${EDGE_PAIRS.length} directional edges → ${MOVES.length} commands.`,
  );
  console.log(`  scenes -> ${scenesRoot}/tikurin*/`);
  console.log(`  handlers -> ${path.join(handlersDir, "tikurin-move.ts")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
