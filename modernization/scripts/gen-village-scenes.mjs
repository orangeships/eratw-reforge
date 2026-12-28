/**
 * Phase 7 (多地图) — generator for the 人間の里 (mapId=2) walkable grid.
 *
 * SINGLE SOURCE OF TRUTH for the village map: this script defines the
 * 44 rooms (P2xx) + their walkable edges, and emits BOTH:
 *   - the 44 scene directories under `modernization/scenes/`
 *     (village/ = P201 人里的門, the entry gate, keeps the legacy
 *      `"人間之里"` location string so existing references stay valid;
 *      village-<slug>/ = the other 43 rooms at `"人間之里:<name>"`)
 *   - `modernization/runtime/command/handlers/village-move.ts`
 *     (the generated handler table + `makeVillageRoomMoveHandlers`)
 *
 * Edges are faithful to `ERB/MOVEMENTS/物件関連/02人間の里/MOVEMENT_CAN_MOVE_02.ERB`
 * — the **原版 (ELSE) branch**, NOT the `GMF_GETBIT("人里地图优化")` mod-layer
 * rewrite (deferred, like MAGIC_DLC / QOL mods). Only type-1 (walkable,
 * hidden) and type-3 (walkable, visible直通) edges are ported; type-2
 * (visible-but-not-walkable, e.g. 瞭望樓↔門) and type-0 are excluded. The
 * MAXROOM edges (P201↔outside) are NOT village room-moves — they are the
 * `move-to-*` cross-map links (10701→神社 / 10703→自宅) declared on the 門
 * scene. Every walkable edge in 原版 CAN_MOVE_2 is bidirectional (verified
 * edge-by-edge), so edges are stored once as undirected pairs and expanded
 * to both directions.
 *
 * Movement model mirrors `room-move.ts` (神社): one synthetic commandNo
 * per DIRECTIONAL edge; the handler writes `master.location` + advances
 * time. Range 12001+ is clearly synthetic and collides with nothing
 * (real COMF 1-999; 神社 navigation 10701-10749). The player walks
 * step-by-step via scene exits — no SKIP_MOVE pathfinding needed (the
 * exit list IS the per-step adjacency the player sees).
 *
 * Time cost: 1 min/edge (in-town adjacent walking), matching 神社's
 * adjacent-room convention. Upstream `@COM400` uses `TIME += 2*経過時間`
 * (経過時間 = SKIP_MOVE hop count) but our per-edge exit model already
 * breaks a path into single-edge moves, so 1 min/edge is the modern-side
 * convention (documented; not a behavior oracle mismatch on the
 * per-step granularity).
 *
 * RUN: `node modernization/scripts/gen-village-scenes.mjs`
 * (re-run after editing ROOMS/EDGES below; outputs are committed).
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const scenesRoot = path.resolve(here, "../scenes");
const handlersDir = path.resolve(here, "../runtime/command/handlers");

// ---------------------------------------------------------------------------
// ROOMS — P2xx, names verbatim from PLACE_ERH.ERH lines 138-182.
// `slug` = scene dir name suffix; `name` = canonical kanji (location colon
// suffix + exit label); `root` true for P201 (location "人間之里", no colon).
// ---------------------------------------------------------------------------
const ROOMS = [
  { num: 201, slug: "", root: true, name: "人里的門", displayName: "人間之里 人里的門", intro: "人間之里的出入口，朱漆大门在阳光下泛着微光，来往的村民络绎不绝。" },
  { num: 202, slug: "plaza", name: "中央広場", displayName: "人間之里 中央広場", intro: "人来人往的中央广场，喷泉边坐着歇脚的村民，四面街道由此延伸。" },
  { num: 203, slug: "south", name: "南大街", displayName: "人間之里 南大街", intro: "热闹的南大街，酒屋和小料理屋的香气飘散在空气中。" },
  { num: 204, slug: "east", name: "東大街", displayName: "人間之里 東大街", intro: "东大街两旁排着甜品店与寺子屋，孩子们的笑声不断。" },
  { num: 205, slug: "north", name: "北大街", displayName: "人間之里 北大街", intro: "北大街通往稗田邸与警察署，相对幽静。" },
  { num: 206, slug: "west", name: "西大街", displayName: "人間之里 西大街", intro: "西大街连着花屋与长屋，飘来阵阵花香与炊烟。" },
  { num: 207, slug: "ryujin", name: "龍神像", displayName: "人間之里 龍神像", intro: "广场一角的龙神像静静矗立，村民偶尔驻足合掌。" },
  { num: 208, slug: "raiko", name: "雷鼓的房間", displayName: "人間之里 雷鼓的房間", intro: "长屋中的一间房，隐约传来太鼓的节拍。" },
  { num: 209, slug: "yatsuhashi", name: "八橋的房間", displayName: "人間之里 八橋的房間", intro: "长屋中的一间房，墙边堆着点心盒子。" },
  { num: 210, slug: "benben", name: "弁弁的房間", displayName: "人間之里 弁弁的房間", intro: "长屋中的一间房，琴弦声若有若无。" },
  { num: 211, slug: "sakaya", name: "酒屋", displayName: "人間之里 酒屋", intro: "南大街的酒屋，酒坛排列到天花板，空气中弥漫着酒香。" },
  { num: 212, slug: "cafe", name: "咖啡館", displayName: "人間之里 咖啡館", intro: "南大街的咖啡馆，咖啡的焦香混着闲聊声。" },
  { num: 213, slug: "suzunan", name: "鈴奈庵", displayName: "人間之里 鈴奈庵", intro: "东大街的书店兼小铃家，新书与旧刊堆得满满当当。" },
  { num: 214, slug: "nagaya", name: "長屋前", displayName: "人間之里 長屋前", intro: "连排长屋前的小巷，晾衣竿与红灯笼错落。" },
  { num: 215, slug: "hanaya", name: "花屋", displayName: "人間之里 花屋", intro: "花屋里百花争艳，店主正在修剪枝叶。" },
  { num: 216, slug: "shokuryo", name: "食料品店", displayName: "人間之里 食料品店", intro: "食料品店的货架上摆满米面蔬果，讨价还价声此起彼伏。" },
  { num: 217, slug: "kashiten", name: "甜品店", displayName: "人間之里 甜品店", intro: "东大街的甜品店，橱窗里摆着精致的甜点。" },
  { num: 218, slug: "koryori", name: "小料理屋", displayName: "人間之里 小料理屋", intro: "南大街的小料理屋，暖帘半卷，飘出炖菜的香气。" },
  { num: 219, slug: "shukaisho", name: "集会所", displayName: "人間之里 集会所", intro: "村里的集会所，公告板上贴满告示与寻人启事。" },
  { num: 220, slug: "ryobo", name: "瞭望樓", displayName: "人間之里 瞭望樓", intro: "高耸的瞭望楼，登顶可俯瞰整个村子与远方的博麗神社。" },
  { num: 221, slug: "hieda", name: "稗田邸", displayName: "人間之里 稗田邸", intro: "稗田家的宅邸，庭院修整得一丝不苟。" },
  { num: 222, slug: "terakoya", name: "寺子屋", displayName: "人間之里 寺子屋", intro: "寺子屋里传来朗朗读书声，慧音先生正在授课。" },
  { num: 223, slug: "sento", name: "銭湯", displayName: "人間之里 銭湯", intro: "东大街的公共澡堂，汤气蒸腾，富士山壁画泛着水光。" },
  { num: 224, slug: "keine", name: "慧音宅", displayName: "人間之里 慧音宅", intro: "慧音的住所，书架与教案堆满书房。" },
  { num: 225, slug: "shukuya", name: "情人用宿屋", displayName: "人間之里 情人用宿屋", intro: "西大街深处的情人旅馆，招牌低调，门帘低垂。" },
  { num: 226, slug: "kosuzu", name: "小鈴私室", displayName: "人間之里 小鈴私室", intro: "鈴奈庵后的小铃私室，古书与奇物散落各处。" },
  { num: 227, slug: "yaoya", name: "八百屋", displayName: "人間之里 八百屋", intro: "八百屋的蔬菜堆得像小山，店员正吆喝着今日特价。" },
  { num: 228, slug: "kashikiri", name: "貸切浴場", displayName: "人間之里 貸切浴場", intro: "銭湯深处的包租浴场，可独享一池清水。" },
  { num: 229, slug: "akyu", name: "阿求私室", displayName: "人間之里 阿求私室", intro: "稗田邸内的阿求私室，笔墨纸砚齐备，书稿成叠。" },
  { num: 230, slug: "room230", name: "空的部屋", displayName: "人間之里 空的部屋", intro: "长屋中一间空房，积着薄薄的灰尘。" },
  { num: 231, slug: "bankei", name: "蛮奇的房間", displayName: "人間之里 蛮奇的房間", intro: "长屋中蛮奇的房间，有些异样的气息。" },
  { num: 232, slug: "renko", name: "蓮子的房間", displayName: "人間之里 蓮子的房間", intro: "长屋中莲子的房间，墙上贴着星图。" },
  { num: 233, slug: "merry", name: "梅莉的房間", displayName: "人間之里 梅莉的房間", intro: "长屋中梅莉的房间，书架上多是外文典籍。" },
  { num: 234, slug: "yuki", name: "雪的房間", displayName: "人間之里 雪的房間", intro: "长屋中雪的房间，窗台上摆着小雪兔。" },
  { num: 235, slug: "mai", name: "舞的房間", displayName: "人間之里 舞的房間", intro: "长屋中舞的房间，角落放着舞扇。" },
  { num: 236, slug: "toilet", name: "公用廁所", displayName: "人間之里 公用廁所", intro: "村里的公共厕所，还算整洁。" },
  { num: 237, slug: "well", name: "公用水井", displayName: "人間之里 公用水井", intro: "村中的公共水井，井水清冽，村民在此打水闲谈。" },
  { num: 238, slug: "geidontei", name: "鯢呑亭", displayName: "人間之里 鯢呑亭", intro: "西大街的鯢呑亭，食客推杯换盏，热闹非凡。" },
  { num: 239, slug: "miyo", name: "美宵的房間", displayName: "人間之里 美宵的房間", intro: "鯢呑亭后美宵的房间，安静而温馨。" },
  { num: 241, slug: "room241", name: "空的部屋", locName: "空的部屋(241)", displayName: "人間之里 空的部屋(241)", intro: "长屋中一间空房，暂无人居住。" },
  { num: 242, slug: "rin", name: "麟的房间", displayName: "人間之里 麟的房间", intro: "长屋中麟的房间，陈设简朴。" },
  { num: 243, slug: "room243", name: "空的部屋", locName: "空的部屋(243)", displayName: "人間之里 空的部屋(243)", intro: "长屋中一间空房，暂无人居住。" },
  { num: 280, slug: "police", name: "警察署", displayName: "人間之里 警察署", intro: "村里的警察署，小兔姬正倚在桌边打盹。" },
  { num: 281, slug: "kotobi", name: "小兎姫私室", displayName: "人間之里 小兎姫私室", intro: "警察署内的小兔姬私室，档案柜靠墙排列。" },
];

// ---------------------------------------------------------------------------
// EDGES — undirected pairs {a, b} (a.num < b.num), ported from
// CAN_MOVE_2 原版 type-1 / type-3 (walkable) edges. Each expands to two
// directional exits + handlers. See header for the type-2/0 exclusion.
// ---------------------------------------------------------------------------
const EDGE_PAIRS = [
  [201, 203],
  [202, 203], [202, 204], [202, 205], [202, 206], [202, 207],
  [202, 215], [202, 216], [202, 220], [202, 227], [202, 280],
  [203, 204], [203, 211], [203, 212], [203, 214], [203, 216], [203, 218],
  [204, 205], [204, 213], [204, 217], [204, 219], [204, 222], [204, 223], [204, 224], [204, 227],
  [205, 206], [205, 207], [205, 219], [205, 221], [205, 222], [205, 224], [205, 280], [205, 281],
  [206, 214], [206, 215], [206, 220], [206, 221], [206, 225], [206, 238], [206, 281],
  [213, 226],
  [214, 208], [214, 209], [214, 210],
  [214, 230], [214, 231], [214, 232], [214, 233], [214, 234], [214, 235], [214, 236], [214, 237],
  [214, 241], [214, 242], [214, 243],
  [208, 209], [208, 210], [209, 210],
  [221, 229],
  [222, 224],
  [223, 228],
  [232, 233], [234, 235],
  [238, 239],
  [280, 281],
];

// ---------------------------------------------------------------------------
// Build lookup + expand edges to directional moves with synthetic commandNos.
// ---------------------------------------------------------------------------
const byNum = new Map(ROOMS.map((r) => [r.num, r]));
function locationOf(r) {
  if (r.root) return "人間之里";
  // 空的部屋 collides across P230/241/243 — disambiguate via locName override.
  return `人間之里:${r.locName ?? r.name}`;
}

const CMD_BASE = 12000;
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
      label: `前往 ${to.displayName.replace(/^人間之里 /, "")}`,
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
    const dirName = r.root ? "village" : `village-${r.slug}`;
    const dir = path.join(scenesRoot, dirName);
    await fs.mkdir(dir, { recursive: true });

    const exits = [];
    if (r.root) {
      // P201 人里的門 — outside cross-map links (move-to-* handlers).
      exits.push({ commandNo: 10701, toLocation: "神社", label: "前往 博麗神社" });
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
// Emit generated village-move.ts.
// ---------------------------------------------------------------------------
async function emitHandler() {
  const lines = [];
  lines.push("/**");
  lines.push(" * Phase 7 (多地图) — Room-to-room movement for the 人間の里 (mapId=2).");
  lines.push(" *");
  lines.push(" * GENERATED by `modernization/scripts/gen-village-scenes.mjs` — do NOT");
  lines.push(" * edit by hand; edit ROOMS/EDGE_PAIRS there and re-run. The same data");
  lines.push(" * emits the 44 village scene dirs under `modernization/scenes/`, so the");
  lines.push(" * `toLocation` here always matches a scene's declared `location`.");
  lines.push(" *");
  lines.push(" * SINGLE SOURCE OF TRUTH: `MOVEMENT_CAN_MOVE_02.ERB` — the 原版 (ELSE)");
  lines.push(" * branch (NOT the `人里地图优化` mod-layer rewrite, deferred). Every");
  lines.push(" * directional move below is a type-1 or type-3 (walkable) edge from the");
  lines.push(" * original ERB; type-2 (visible-not-walkable) and MAXROOM (outside) edges");
  lines.push(" * are excluded. Walkable edges are bidirectional in 原版 (verified), so");
  lines.push(" * each undirected pair expands to two moves.");
  lines.push(" *");
  lines.push(" * Command numbers 12001+ are SYNTHETIC (clearly out of real COMF 1-999");
  lines.push(" * and 神社 navigation 10701-10749). Mirrors `room-move.ts` (神社): one");
  lines.push(" * commandNo per DIRECTIONAL edge; the handler writes master.location +");
  lines.push(" * advances time 1 tick (in-town adjacent; matches 神社 convention — see");
  lines.push(" * gen-village-scenes.mjs header re upstream `TIME += 2*経過時間`).");
  lines.push(" *");
  lines.push(" * Movement model: the player walks step-by-step via scene exits (the");
  lines.push(" * exit list IS the per-step CAN_MOVE adjacency). No SKIP_MOVE pathfinding");
  lines.push(" * is needed — the player picks each hop, like 神社.");
  lines.push(" */");
  lines.push("");
  lines.push("import type { HandlerEntry } from \"../types.js\";");
  lines.push("import { cloneGameState } from \"../../state/game-state.js\";");
  lines.push("import { advanceTimeTicks } from \"../../state/settlement.js\";");
  lines.push("import { followCompanions } from \"../../state/companion-follow.js\";");
  lines.push("import { lockedRoomOwner, lockedRoomMessage } from \"../../world/room-lock.js\";");
  lines.push("import { mapCanMove } from \"../../world/map-can-move.js\";");
  lines.push("import { setSlotLocation } from \"../../world/room-id-location.js\";");
  lines.push("import { pitfallArrivalEvents } from \"../../world/free-activity-events.js\";");
  lines.push("");
  lines.push("interface VillageMove {");
  lines.push("  commandNo: number;");
  lines.push("  toLocation: string;");
  lines.push("}");
  lines.push("");
  lines.push("const VILLAGE_MOVES: readonly VillageMove[] = [");
  for (const m of MOVES) {
    lines.push(
      `  { commandNo: ${m.commandNo}, toLocation: ${JSON.stringify(m.toLocation)} }, // P${m.fromNum} → P${m.toNum}`,
    );
  }
  lines.push("] as const;");
  lines.push("");
  lines.push("export function makeVillageRoomMoveHandlers(): HandlerEntry[] {");
  lines.push("  return VILLAGE_MOVES.map((m) => ({");
  lines.push("    commandNo: m.commandNo,");
  lines.push("    // 私室施錠 — many village edges lead into residents' 私室 (小鈴/阿求/長屋街");
  lines.push("    // の各房間…). A sleeping owner's room is locked (COMF400.ERB:586-605); the");
  lines.push("    // 潜入 sneak-in branch is deferred (see room-lock.ts).");
  lines.push("    execCheck: (ctx) => {");
  lines.push("      const gate = mapCanMove(ctx.state, m.toLocation, ctx.state.master);");
  lines.push("      if (!gate.can) {");
  lines.push("        return {");
  lines.push("          ok: false,");
  lines.push("          reason: { kind: \"precondition\", message: gate.message ?? \"进不去\" },");
  lines.push("        };");
  lines.push("      }");
  lines.push("      const sleeper = lockedRoomOwner(ctx.state, m.toLocation);");
  lines.push("      if (sleeper) {");
  lines.push("        return { ok: false, reason: { kind: \"precondition\", message: lockedRoomMessage(sleeper) } };");
  lines.push("      }");
  lines.push("      return { ok: true };");
  lines.push("    },");
  lines.push("    handler: (ctx) => {");
  lines.push("      const next = cloneGameState(ctx.state);");
  lines.push("      setSlotLocation(next.master, m.toLocation);");
  lines.push("      advanceTimeTicks(next, 1);");
  lines.push("      // Parity QA P-6b: brought-along (CFLAG:同行) companions follow.");
  lines.push("      followCompanions(next, 1);");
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
    path.join(handlersDir, "village-move.ts"),
    lines.join("\n"),
    "utf-8",
  );
}

async function main() {
  await emitScenes();
  await emitHandler();
  // eslint-disable-next-line no-console
  console.log(
    `gen-village-scenes: ${ROOMS.length} rooms, ${EDGE_PAIRS.length} undirected edges → ${MOVES.length} directional moves.`,
  );
  console.log(`  scenes -> ${scenesRoot}/village*/`);
  console.log(`  handlers -> ${path.join(handlersDir, "village-move.ts")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
