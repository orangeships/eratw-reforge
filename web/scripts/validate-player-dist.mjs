import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { validatePlayerSeed } from "./build-player-seed.mjs";

const webRoot = resolve(import.meta.dirname, "..");
const dist = resolve(webRoot, "dist");
const chunkDir = resolve(dist, "kojo-chunks");

function fail(message) {
  throw new Error(`validate-player-dist: ${message}`);
}

function readJson(path, label) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    fail(`${label} is not valid JSON: ${error}`);
  }
}

const indexPath = resolve(dist, "index.html");
if (!existsSync(indexPath)) fail("dist/index.html is missing");
for (const name of ["kojo-vm", "kojo.bundle.json"]) {
  if (existsSync(resolve(dist, name))) fail("unexpected developer asset in player dist: " + name);
}
const indexHtml = readFileSync(indexPath, "utf8");
for (const [, assetPath] of indexHtml.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) {
  if (!existsSync(resolve(dist, assetPath))) fail(`index references missing ${assetPath}`);
}

const loaderNames = readdirSync(resolve(dist, "assets"))
  .filter((name) => /^player-kojo-loader-.*\.js$/.test(name));
if (loaderNames.length !== 1) fail(`expected one player Kojo loader, found ${loaderNames.length}`);
const loaderText = readFileSync(resolve(dist, "assets", loaderNames[0]), "utf8");
if (!loaderText.includes('../kojo-chunks/')) {
  fail("built loader does not resolve assets relative to ../kojo-chunks/");
}
if (loaderText.includes('"kojo-chunks/index.json"')) {
  fail("built loader still contains the old document-relative manifest URL");
}

await validatePlayerSeed(readJson(resolve(dist, "player-seed-save.json"), "player seed save"));

const manifestPath = resolve(chunkDir, "index.json");
if (!existsSync(manifestPath)) fail("kojo-chunks/index.json is missing");
const manifest = readJson(manifestPath, "Kojo chunk manifest");
if (manifest.version !== 1 || !manifest.charas || typeof manifest.charas !== "object") {
  fail("Kojo chunk manifest shape is invalid");
}

const charaEntries = Object.entries(manifest.charas);
if (charaEntries.length !== 124) fail(`expected 124 character chunks, found ${charaEntries.length}`);
const sharedPath = resolve(chunkDir, "shared.json");
if (manifest.shared !== true || !loaderText.includes("shared.json")) fail("shared Kojo routes are not wired");
const shared = readJson(sharedPath, "shared Kojo routes");
if (!shared.byChara || Object.keys(shared.byChara).length !== charaEntries.length || shared.guestSpeakers) {
  fail("shared Kojo roster differs from regular manifest");
}
let totalBytes = statSync(manifestPath).size + statSync(sharedPath).size;
let commandRouteCount = 0;
let com356SuccessVariants = 0;
let com356MessageVariants = 0;
let successRouteCount = 0;
let encounterRouteCount = 0;
let updateRouteCount = 0;
let diaryRouteCount = 0;
for (const [charaNum, meta] of charaEntries) {
  const path = resolve(chunkDir, `${charaNum}.json`);
  if (!existsSync(path)) fail(`manifest character ${charaNum} has no JSON chunk`);
  const chara = readJson(path, `character ${charaNum} chunk`);
  totalBytes += statSync(path).size;
  if (meta.callName !== undefined && chara.callName !== meta.callName) {
    fail(`character ${charaNum} callName differs between manifest and chunk`);
  }
  const variants = chara.variants && typeof chara.variants === "object"
    ? Object.values(chara.variants)
    : [chara];
  if (variants.some((variant) => variant?.byCommand && Object.keys(variant.byCommand).length > 0)) {
    commandRouteCount += 1;
  }
  if (variants.some((variant) => variant?.byEncounter)) encounterRouteCount += 1;
  if (variants.some((variant) => variant?.byUpdate)) updateRouteCount += 1;
  if (variants.some((variant) => variant?.byDiaryExist)) diaryRouteCount += 1;

  const base = shared.byChara[charaNum];
  if (!base || base.callName !== chara.callName || base.defaultVariantId !== chara.defaultVariantId
    || !isDeepStrictEqual(Object.keys(base.variants ?? {}), Object.keys(chara.variants ?? {}))) {
    fail(`shared Kojo variant selection differs for character ${charaNum}`);
  }
  for (const [id, full] of Object.entries(chara.variants ?? { "0": chara })) {
    const partial = base.variants ? base.variants[id] : base;
    if (full.bySuccess?.["356"]) com356SuccessVariants++;
    successRouteCount += Object.keys(full.bySuccess ?? {}).length;
    const expected = { byCommand: {} };
    if (full.byCommand?.[356]) {
      expected.byCommand[356] = full.byCommand[356];
      com356MessageVariants++;
    }
    for (const key of ["variantId", "variantCode", "bySuccess", "byUpdate", "byDiaryExist", "byDiaryText",
      "byDiaryBeforeCheck", "byDiaryAfterCheck", "byDiaryHappens", "byDailyEvent", "bySpEvent",
      "byDayEventCondition", "byIrai", "byIraiBlocked"]) {
      if (key in full) expected[key] = full[key];
    }
    for (const arm of [21, 22, 31, 34]) {
      if (full.byEventArm?.[arm]) (expected.byEventArm ??= {})[arm] = full.byEventArm[arm];
    }
    if (!chara.variants && chara.callName !== undefined) expected.callName = chara.callName;
    if (!isDeepStrictEqual(partial, expected)) fail(`shared Kojo routes differ for character ${charaNum}, variant ${id}`);
  }
}
if (!updateRouteCount || !diaryRouteCount) fail("shared opening or diary routes are missing");
if (!com356SuccessVariants || !com356MessageVariants) fail("COM356 success or message routes are missing");

const guestEntries = Object.entries(manifest.guests ?? {});
if (!manifest.guests?.["105"]) fail("consultation guest 105 is missing");
for (const [id, meta] of guestEntries) {
  if (manifest.charas[id] || !/^\d+$/.test(id)) fail("invalid guest " + id);
  const file = resolve(chunkDir, id + ".json");
  const guest = readJson(file, "guest " + id);
  totalBytes += statSync(file).size;
  const variants = Object.values(guest.variants ?? {});
  if (guest.callName !== meta.callName || variants.some(v => Object.keys(v.byCommand ?? {}).length || v.byEncounter)) {
    fail("guest leaked into the normal roster " + id);
  }
  if (!variants.some(v => Object.keys(v.byMinigame ?? {}).length || v.byIrai?.["id:16"])) fail("guest has no activity " + id);
  if (id === "105" && !variants.some(v => v.byIrai?.["id:16"]?.["*"]?.["口上専用"])) fail("missing guest consultation");
}

const reimu = readJson(resolve(chunkDir, "1.json"), "character 1 chunk");
const reimuVariant = reimu.variants?.[reimu.defaultVariantId ?? "0"] ?? reimu;
if (!reimuVariant.byCommand?.["300"]) fail("character 1 COM300 acceptance route is missing");
if (!reimuVariant.byEncounter) fail("character 1 first-meeting acceptance route is missing");

console.log(
  `validate-player-dist: ${charaEntries.length} regular + ${guestEntries.length} guest chunks, `
    + `${(totalBytes / 1024 / 1024).toFixed(1)} MiB, `
    + `${commandRouteCount} with commands, ${encounterRouteCount} with first-meeting routes, `
    + `${successRouteCount} SUCCESS routes, ${com356SuccessVariants} COM356 decisions and ${com356MessageVariants} COM356 messages, `
    + `${updateRouteCount} with updates, ${diaryRouteCount} with diary hooks, `
    + `loader ${loaderNames[0]}`,
);
