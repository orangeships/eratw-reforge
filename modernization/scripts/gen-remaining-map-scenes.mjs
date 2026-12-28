import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const movementsRoot = path.join(repoRoot, "eratw-sub-modding-main", "ERB", "MOVEMENTS");
const scenesRoot = path.resolve(here, "../scenes");
const handlersDir = path.resolve(here, "../runtime/command/handlers");
const worldDir = path.resolve(here, "../runtime/world");

const MAPS = [
  { mapId: 5, key: "forest", maker: "Forest", commandNo: 10905, rootPrefix: "魔法之森" },
  { mapId: 6, key: "meikai", maker: "Meikai", commandNo: 10906, rootPrefix: "彼岸" },
  { mapId: 7, key: "sanroku", maker: "Sanroku", commandNo: 10907, rootPrefix: "妖怪之山・山麓" },
  { mapId: 8, key: "sanchou", maker: "Sanchou", commandNo: 10908, rootPrefix: "妖怪之山・山顶" },
  { mapId: 9, key: "chitei", maker: "Chitei", commandNo: 10909, rootPrefix: "地灵殿" },
  { mapId: 10, key: "moon", maker: "Moon", commandNo: 10910, rootPrefix: "月之世界" },
];

const FLAG_TO_CONST = new Map([
  ["被窝", "PLACE_FUTON"],
  ["屋内", "PLACE_INDOOR"],
  ["風呂", "PLACE_BATH"],
  ["厨房", "PLACE_KITCHEN"],
  ["廚房", "PLACE_KITCHEN"],
  ["訓練", "PLACE_TRAINING"],
  ["学习", "PLACE_STUDY"],
  ["休憩", "PLACE_REST"],
  ["廁所", "PLACE_TOILET"],
  ["赏月", "PLACE_MOON"],
  ["天之声", "PLACE_SKY"],
  ["菜園", "PLACE_GARDEN"],
  ["打水", "PLACE_WATER"],
  ["物干し", "PLACE_DRYING"],
  ["广阔", "PLACE_WIDE"],
  ["身体測定", "PLACE_BODY"],
  ["過疎", "PLACE_DEPOPULATED"],
  ["プライベート", "PLACE_PRIVATE"],
  ["公共の場", "PLACE_PUBLIC"],
  ["飲食", "PLACE_MEAL"],
  ["屋根", "PLACE_ROOF"],
  ["洋室", "PLACE_WESTERN"],
  ["つまみ食い", "PLACE_SNACK"],
  ["留まらない", "PLACE_PASSAGE"],
  ["ワンルーム", "PLACE_ONEROOM"],
  ["炬燵", "PLACE_KOTATSU"],
  ["無塵", "PLACE_CLEANLESS"],
]);

async function readUtf8(file) {
  return fs.readFile(file, "utf8");
}

async function mapParentDir() {
  for (const name of await fs.readdir(movementsRoot)) {
    const full = path.join(movementsRoot, name);
    const st = await fs.stat(full);
    if (!st.isDirectory()) continue;
    const children = await fs.readdir(full);
    if (children.some((n) => /^\d\d/.test(n))) return full;
  }
  throw new Error("Cannot find movement map parent directory");
}

function roomTokenParts(token) {
  const m = token.match(/^P(\d+)(.+)$/);
  if (!m) return null;
  return { id: Number(m[1]), token, name: m[2].trim() };
}

function pTokens(text) {
  const out = [];
  for (const m of text.matchAll(/P\d+[^\s,)、\)\r\n]+/g)) {
    const parsed = roomTokenParts(m[0]);
    if (parsed) out.push(parsed);
  }
  return out;
}

function parseMapNames(roomsettingText) {
  const names = new Map();
  for (const m of roomsettingText.matchAll(/MAPNAME:(\d+)\s*=\s*(.+)/g)) {
    names.set(Number(m[1]), m[2].trim());
  }
  return names;
}

function parseEntrance(roomsettingText) {
  const m = roomsettingText.match(/ENTRANCE\s*=\s*(P\d+[^\r\n]+)/);
  if (!m) throw new Error("Missing ENTRANCE");
  return roomTokenParts(m[1].trim());
}

function parseAreaRules(mapCommText) {
  const rules = [];
  const fn = mapCommText.match(/@MAP_AREASELECT_\d+[\s\S]*?ENDSELECT/);
  if (!fn) return rules;
  const lines = fn[0].split(/\r?\n/);
  let pending = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("CASE ")) {
      pending = trimmed.slice(5).split(",").map((s) => s.trim()).filter(Boolean);
      continue;
    }
    const ret = trimmed.match(/^RETURNF\s+(\d+)/);
    if (!ret || pending.length === 0) continue;
    const page = Number(ret[1]);
    for (const spec of pending) {
      if (spec === "CASEELSE") continue;
      const range = spec.match(/^(P\d+[^,\s]+|\d+)\s+TO\s+(P\d+[^,\s]+|\d+)$/);
      if (range) {
        const start = Number((range[1].match(/\d+/) || [])[0]);
        const end = Number((range[2].match(/\d+/) || [])[0]);
        if (Number.isFinite(start) && Number.isFinite(end)) rules.push({ start, end, page });
        continue;
      }
      const tok = roomTokenParts(spec);
      if (tok) rules.push({ start: tok.id, end: tok.id, page });
    }
    pending = [];
  }
  return rules;
}

function areaPageFor(id, rules) {
  const hit = rules.find((r) => id >= r.start && id <= r.end);
  return hit?.page ?? 1;
}

function parseRooms(canMoveText, roomsettingText) {
  const byId = new Map();
  for (const t of [...pTokens(canMoveText), ...pTokens(roomsettingText)]) {
    if (!byId.has(t.id)) byId.set(t.id, t);
  }
  return byId;
}

function parseEdges(canMoveText) {
  const edges = [];
  const lines = canMoveText.split(/\r?\n/);
  let cases = [];
  let pendingTargets = null;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("CASE ")) {
      cases = pTokens(trimmed.slice(5)).map((t) => t.id);
      pendingTargets = null;
      continue;
    }
    if (trimmed.includes("GROUPMATCH(ARG:1")) {
      pendingTargets = pTokens(trimmed).map((t) => t.id);
      continue;
    }
    if (trimmed.includes("ARG:1 == MAXROOM")) {
      pendingTargets = [];
      continue;
    }
    const ret = trimmed.match(/^RETURNF\s+([13])\b/);
    if (ret && pendingTargets && cases.length) {
      for (const from of cases) for (const to of pendingTargets) edges.push([from, to]);
      pendingTargets = null;
    }
  }
  return edges;
}

function expandCaseIds(specs, knownRoomIds) {
  const ids = [];
  for (const spec of specs) {
    const range = spec.match(/^(P\d+[^,\s]+|\d+)\s+TO\s+(P\d+[^,\s]+|\d+)$/);
    if (range) {
      const start = Number((range[1].match(/\d+/) || [])[0]);
      const end = Number((range[2].match(/\d+/) || [])[0]);
      for (const id of knownRoomIds) if (id >= start && id <= end) ids.push(id);
      continue;
    }
    const tok = roomTokenParts(spec);
    if (tok) ids.push(tok.id);
  }
  return ids;
}

function parsePlaceFlags(roomsettingText, knownRoomIds) {
  const flagsById = new Map();
  const lines = roomsettingText.split(/\r?\n/);
  let active = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("CASE ")) {
      active = expandCaseIds(trimmed.slice(5).split(",").map((s) => s.trim()), knownRoomIds);
      for (const id of active) if (!flagsById.has(id)) flagsById.set(id, new Set());
      continue;
    }
    if (trimmed.startsWith("CASEELSE") || trimmed.startsWith("ENDSELECT")) {
      active = [];
      continue;
    }
    const flag = trimmed.match(/ROOMDATA:ROOM\s*\|=\s*場所_([^\s;]+)/);
    if (!flag || active.length === 0) continue;
    const constName = FLAG_TO_CONST.get(flag[1]);
    if (!constName) continue;
    for (const id of active) flagsById.get(id)?.add(constName);
  }
  return flagsById;
}

function slug(s) {
  return s
    .normalize("NFKD")
    .replace(/[^\w]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function makeLocation(room, entrance, pageName) {
  if (room.id === entrance.id) return pageName;
  return `${pageName}:${room.name}`;
}

function jsonString(s) {
  return JSON.stringify(s);
}

async function emitScenes(map, rooms, edges, locations, entrance) {
  const movesFrom = new Map();
  let seq = 1;
  for (const [from, to] of edges) {
    if (!rooms.has(from) || !rooms.has(to)) continue;
    const entry = {
      commandNo: map.mapId * 10000 + seq,
      from,
      to,
      toLocation: locations.get(to),
      label: `前往 ${rooms.get(to).name}`,
    };
    if (!movesFrom.has(from)) movesFrom.set(from, []);
    movesFrom.get(from).push(entry);
    seq++;
  }

  for (const room of rooms.values()) {
    const dirName =
      room.id === entrance.id
        ? map.key
        : `${map.key}-${room.id}-${slug(room.name) || "room"}`;
    const dir = path.join(scenesRoot, dirName);
    await fs.mkdir(dir, { recursive: true });
    const exits = [];
    if (room.id === entrance.id) {
      exits.push({ commandNo: 10701, toLocation: "神社", label: "前往 博麗神社" });
      exits.push({ commandNo: 10702, toLocation: "人間之里", label: "前往 人間之里" });
      exits.push({ commandNo: 10703, toLocation: "自宅", label: "回到 自宅" });
    }
    for (const m of movesFrom.get(room.id) ?? []) {
      exits.push({ commandNo: m.commandNo, toLocation: m.toLocation, label: m.label });
    }
    const location = locations.get(room.id);
    const scene = {
      id: dirName,
      location,
      displayName: room.id === entrance.id ? room.name : location.replace(":", " "),
      intro: `${location}。`,
      exits,
    };
    await fs.writeFile(path.join(dir, "scene.json"), `${JSON.stringify(scene, null, 2)}\n`, "utf8");
    await fs.writeFile(path.join(dir, "background.txt"), `${scene.displayName}\n`, "utf8");
  }
}

async function emitHandler(map, edges, rooms, locations) {
  const constName = `${map.key.toUpperCase()}_MOVES`;
  const maker = `make${map.maker}RoomMoveHandlers`;
  const lines = [];
  lines.push("/** GENERATED by modernization/scripts/gen-remaining-map-scenes.mjs. */");
  lines.push('import type { HandlerEntry } from "../types.js";');
  lines.push('import { cloneGameState } from "../../state/game-state.js";');
  lines.push('import { advanceTimeTicks } from "../../state/settlement.js";');
  lines.push('import { mapCanMove } from "../../world/map-can-move.js";');
  lines.push('import { setSlotLocation } from "../../world/room-id-location.js";');
  lines.push('import { pitfallArrivalEvents } from "../../world/free-activity-events.js";');
  lines.push("");
  lines.push(`const ${constName}: readonly { commandNo: number; toLocation: string }[] = [`);
  let seq = 1;
  for (const [from, to] of edges) {
    if (!rooms.has(from) || !rooms.has(to)) continue;
    lines.push(
      `  { commandNo: ${map.mapId * 10000 + seq}, toLocation: ${jsonString(locations.get(to))} }, // P${from} -> P${to}`,
    );
    seq++;
  }
  lines.push("] as const;");
  lines.push("");
  lines.push(`export function ${maker}(): HandlerEntry[] {`);
  lines.push(`  return ${constName}.map((m) => ({`);
  lines.push("    commandNo: m.commandNo,");
  lines.push("    execCheck: (ctx) => {");
  lines.push("      const gate = mapCanMove(ctx.state, m.toLocation, ctx.state.master);");
  lines.push("      return gate.can ? { ok: true } : { ok: false, reason: { kind: \"precondition\", message: gate.message ?? \"進めない\" } };");
  lines.push("    },");
  lines.push("    handler: (ctx) => {");
  lines.push("      const next = cloneGameState(ctx.state);");
  lines.push("      setSlotLocation(next.master, m.toLocation);");
  lines.push("      advanceTimeTicks(next, 1);");
  lines.push("      const activityEvents = pitfallArrivalEvents(next, m.toLocation, ctx.now());");
  lines.push("      return {");
  lines.push("        state: next,");
  lines.push("        events: [...activityEvents, { kind: \"NARRATION\" as const, timestamp: ctx.now(), text: `%CALLNAME:MASTER% 移動到 ${m.toLocation}。` }],");
  lines.push("        outcome: \"ok\" as const,");
  lines.push("      };");
  lines.push("    },");
  lines.push("  }));");
  lines.push("}");
  await fs.writeFile(path.join(handlersDir, `${map.key}-move.ts`), `${lines.join("\n")}\n`, "utf8");
}

async function emitMoveTo(map) {
  const constName = `${map.key.toUpperCase()}_ENTRANCE`;
  const entryName = `moveTo${map.maker}HandlerEntry`;
  const lines = [];
  lines.push("/** GENERATED cross-map move handler. */");
  lines.push('import type { HandlerEntry } from "../types.js";');
  lines.push('import { cloneGameState } from "../../state/game-state.js";');
  lines.push('import { advanceTimeTicks } from "../../state/settlement.js";');
  lines.push('import { setSlotLocation } from "../../world/room-id-location.js";');
  lines.push('import { endOdekakeIfReturningHome } from "../../world/odekake.js";');
  lines.push('import { pitfallArrivalEvents } from "../../world/free-activity-events.js";');
  lines.push("");
  lines.push(`const ${constName} = ${jsonString(map.rootPrefix)};`);
  lines.push("");
  lines.push(`export const ${entryName}: HandlerEntry = {`);
  lines.push(`  commandNo: ${map.commandNo},`);
  lines.push("  handler: (ctx) => {");
  lines.push("    const next = cloneGameState(ctx.state);");
  lines.push(`    const endedDate = endOdekakeIfReturningHome(next, ${constName});`);
  lines.push(`    setSlotLocation(next.master, ${constName});`);
  lines.push("    advanceTimeTicks(next, 5);");
  lines.push(`    const activityEvents = pitfallArrivalEvents(next, ${constName}, ctx.now());`);
  lines.push('    const tail = endedDate ? " 約會結束了。" : "";');
  lines.push("    return {");
  lines.push("      state: next,");
  lines.push(`      events: [...activityEvents, { kind: "NARRATION", timestamp: ctx.now(), text: \`%CALLNAME:MASTER% 來到 ${map.rootPrefix}。\${tail}\` }],`);
  lines.push('      outcome: "ok",');
  lines.push("    };");
  lines.push("  },");
  lines.push("};");
  await fs.writeFile(path.join(handlersDir, `move-to-${map.key}.ts`), `${lines.join("\n")}\n`, "utf8");
}

async function main() {
  const parent = await mapParentDir();
  const generatedLocations = [];
  const generatedFlagsByLocation = new Map();
  const prefixes = new Map();

  for (const map of MAPS) {
    const dirName = (await fs.readdir(parent)).find((n) => n.startsWith(String(map.mapId).padStart(2, "0")));
    if (!dirName) throw new Error(`Missing map dir ${map.mapId}`);
    const dir = path.join(parent, dirName);
    const suffix = String(map.mapId).padStart(2, "0");
    const canMove = await readUtf8(path.join(dir, `MOVEMENT_CAN_MOVE_${suffix}.ERB`));
    const mapComm = await readUtf8(path.join(dir, `MAP_COMM_${suffix}.ERB`));
    const roomsettingName = (await fs.readdir(dir)).find((n) => n.startsWith("ROOMSETTING_"));
    const roomsetting = await readUtf8(path.join(dir, roomsettingName));

    const mapNames = parseMapNames(roomsetting);
    const entrance = parseEntrance(roomsetting);
    map.rootPrefix = map.rootPrefix || mapNames.get(1);
    const areaRules = parseAreaRules(mapComm);
    const rooms = parseRooms(canMove, roomsetting);
    const knownRoomIds = [...rooms.keys()].sort((a, b) => a - b);
    const edges = parseEdges(canMove);
    const flags = parsePlaceFlags(roomsetting, knownRoomIds);
    const baseLocations = new Map();
    for (const room of rooms.values()) {
      const page = areaPageFor(room.id, areaRules);
      const prefix = room.id === entrance.id ? map.rootPrefix : (mapNames.get(page) ?? map.rootPrefix);
      prefixes.set(prefix, map.mapId);
      baseLocations.set(room.id, makeLocation(room, entrance, prefix));
    }
    const locationCounts = new Map();
    for (const location of baseLocations.values()) {
      locationCounts.set(location, (locationCounts.get(location) ?? 0) + 1);
    }
    const locations = new Map();
    for (const [id, location] of baseLocations) {
      locations.set(id, locationCounts.get(location) > 1 ? `${location}(P${id})` : location);
    }
    await emitScenes(map, rooms, edges, locations, entrance);
    await emitHandler(map, edges, rooms, locations);
    await emitMoveTo(map);

    for (const [id, location] of [...locations.entries()].sort((a, b) => a[0] - b[0])) {
      generatedLocations.push([id, location]);
      const flagSet = flags.get(id);
      if (flagSet && flagSet.size) {
        if (!generatedFlagsByLocation.has(location)) generatedFlagsByLocation.set(location, new Set());
        for (const flag of flagSet) generatedFlagsByLocation.get(location).add(flag);
      }
    }
    console.log(`map ${map.mapId}: ${rooms.size} rooms, ${edges.length} directional edges`);
  }

  await fs.writeFile(
    path.join(worldDir, "generated-room-locations.ts"),
    [
      "/** GENERATED by modernization/scripts/gen-remaining-map-scenes.mjs. */",
      "export const GENERATED_ROOM_ID_TO_LOCATION: Readonly<Record<number, string>> = Object.freeze({",
      ...generatedLocations.map(([id, loc]) => `  ${id}: ${jsonString(loc)},`),
      "});",
      "",
      "export const GENERATED_LOCATION_TO_ROOM_ID: Readonly<Record<string, number>> = Object.freeze(",
      "  Object.entries(GENERATED_ROOM_ID_TO_LOCATION).reduce<Record<string, number>>((acc, [id, loc]) => {",
      "    acc[loc] = Number(id);",
      "    return acc;",
      "  }, {}),",
      ");",
      "",
    ].join("\n"),
    "utf8",
  );

  const generatedFlags = [...generatedFlagsByLocation.entries()]
    .map(([location, flags]) => [location, [...flags].sort()])
    .sort((a, b) => a[0].localeCompare(b[0]));
  const importNames = [...new Set(generatedFlags.flatMap(([, flags]) => flags))].sort();
  await fs.writeFile(
    path.join(worldDir, "generated-place-flags.ts"),
    [
      "/** GENERATED by modernization/scripts/gen-remaining-map-scenes.mjs. */",
      `import { ${importNames.join(", ")} } from "./place-flags.js";`,
      "",
      "export const GENERATED_LOCATION_PLACE_FLAGS: Record<string, bigint> = {",
      ...generatedFlags.map(([loc, flags]) => `  ${jsonString(loc)}: ${flags.join(" | ")},`),
      "};",
      "",
    ].join("\n"),
    "utf8",
  );

  await fs.writeFile(
    path.join(worldDir, "generated-map-prefixes.ts"),
    [
      "/** GENERATED by modernization/scripts/gen-remaining-map-scenes.mjs. */",
      "export const GENERATED_MAP_ID_BY_PREFIX: Readonly<Record<string, number>> = Object.freeze({",
      ...[...prefixes.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(
        ([prefix, id]) => `  ${jsonString(prefix)}: ${id},`,
      ),
      "});",
      "",
    ].join("\n"),
    "utf8",
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
