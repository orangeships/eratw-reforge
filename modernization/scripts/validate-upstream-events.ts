import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.cwd(), "..", "eratw-sub-modding-main", "ERB", "イベント関連");
const dailyDir = path.join(root, "デイリーイベント");
const outingDir = path.join(root, "お出かけイベント");
const banquetDir = path.join(root, "宴会");

function files(dir: string): string[] {
  return fs.existsSync(dir) ? fs.readdirSync(dir, { encoding: "utf8" }).filter((name) => name.endsWith(".ERB")) : [];
}
function ids(names: readonly string[], pattern: RegExp): number[] {
  return names.flatMap((name) => { const match = name.match(pattern); return match ? [Number(match[1])] : []; });
}
function assertUnique(label: string, values: number[]): void {
  const dupes = values.filter((value, index) => values.indexOf(value) !== index);
  if (dupes.length > 0) throw new Error(`${label} duplicate ids: ${[...new Set(dupes)].join(",")}`);
}

const dailyNames = files(dailyDir);
const dailyIds = ids(dailyNames, /^(?:DAILY|DAIRY)_EV(\d+)/i);
const outingNames = files(outingDir);
const outingIds = ids(outingNames, /^GO_OUT_EV(\d+)/i);
const banquetNames = files(banquetDir);
const banquetIds = ids(banquetNames, /^ENKAI_(\d+)_/i).filter((id) => id > 0);

const dailyUnrecognized = dailyNames.filter((name) => !/^(?:DAILY|DAIRY)_EV\d+.*\.ERB$/i.test(name) && name !== "DAILY_VARS.ERH");
const outingUnrecognized = outingNames.filter((name) => !/^GO_OUT_EV\d+.*\.ERB$/i.test(name) && name !== "GO_OUT_EVX_テンプレ.ERB" && name !== "お出かけイベント.ERB" && name !== "イベント増やす時は.ERH");
const banquetUnrecognized = banquetNames.filter((name) => !/^ENKAI_\d+_.*\.ERB$/i.test(name) && name !== "ENKAI.ERH" && name !== "ENKAI_LOADDATA.ERB" && name !== "ENKAI_XXX_(ENKAITITLE).ERB" && name !== "宴会_SUB.ERB");
if (dailyUnrecognized.length || outingUnrecognized.length || banquetUnrecognized.length) {
  throw new Error(`unrecognized upstream event files: ${[...dailyUnrecognized, ...outingUnrecognized, ...banquetUnrecognized].join(", ")}`);
}

if (dailyIds.length !== 32 || new Set(dailyIds).size !== 32 || Math.min(...dailyIds) !== 0 || Math.max(...dailyIds) !== 34 || [14, 31, 32].some((id) => dailyIds.includes(id))) {
  throw new Error(`DAILY events drifted: expected 32 ids 0..34 excluding 14/31/32, got ${dailyIds.join(",")}`);
}
if (outingIds.length !== 9 || new Set(outingIds).size !== 9 || outingIds.some((id) => id < 0 || id > 8)) throw new Error(`GO_OUT events drifted: ${outingIds.join(",")}`);
if (banquetIds.length !== 11 || new Set(banquetIds).size !== 11 || banquetIds.some((id) => id < 1 || id > 11)) throw new Error(`ENKAI events drifted: ${banquetIds.join(",")}`);
assertUnique("DAILY", dailyIds);
assertUnique("GO_OUT", outingIds);
assertUnique("ENKAI", banquetIds);
console.log(JSON.stringify({ daily: { count: dailyIds.length, ids: [...dailyIds].sort((a, b) => a - b), prefixes: ["DAILY", "DAIRY"], unrecognized: dailyUnrecognized }, outing: { count: outingIds.length, ids: [...outingIds].sort((a, b) => a - b), unrecognized: outingUnrecognized }, banquet: { count: banquetIds.length, ids: [...banquetIds].sort((a, b) => a - b), unrecognized: banquetUnrecognized } }, null, 2));
