import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writePlayerSeed } from "./build-player-seed.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");
const dist = resolve(webRoot, "dist");

// UPDATE_K and day/night settlement look beyond the room. SUCCESS must also
// be available synchronously while a room chunk loads and after its eviction.
// Keep COM356's entry response alongside its decision, including variants
// without personal checks. All other room commands stay in the full chunks.
function sharedVariant(variant) {
  const {
    variantId, variantCode, bySuccess, byUpdate, byDiaryExist, byDiaryBeforeCheck,
    byDiaryAfterCheck, byDiaryHappens, byDiaryText, byDailyEvent,
    byDayEventCondition, bySpEvent, byIraiBlocked, byIrai,
  } = variant;
  const arms = Object.entries(variant.byEventArm ?? {})
    .filter(([arm]) => ["21", "22", "31", "34"].includes(arm));
  return {
    variantId, variantCode, bySuccess, byUpdate, byDiaryExist,
    byCommand: variant.byCommand?.[356] ? { 356: variant.byCommand[356] } : {},
    byDiaryBeforeCheck, byDiaryAfterCheck, byDiaryHappens, byDiaryText,
    byDailyEvent, byDayEventCondition, bySpEvent, byIraiBlocked, byIrai,
    ...(arms.length ? { byEventArm: Object.fromEntries(arms) } : {}),
  };
}

function sharedChara(chara) {
  // Preserve empty variants, too. A selected pack with no UPDATE must
  // never fall through to a different pack which happens to own one.
  if (!chara.variants) return { callName: chara.callName, ...sharedVariant(chara) };
  return {
    callName: chara.callName,
    defaultVariantId: chara.defaultVariantId,
    byCommand: {},
    variants: Object.fromEntries(Object.entries(chara.variants)
      .map(([id, variant]) => [id, sharedVariant(variant)])),
  };
}

// The full bundle is kept as an authoring/test artifact, but parsing all of it
// at once needs more than 1 GiB of JS heap.  Mobile WebViews commonly have a
// much smaller renderer budget, so the player build ships one JSON object per
// character plus the smaller set of routes needed outside the current room.
// Remove stale copies from earlier player builds so they cannot be embedded
// accidentally by the Tauri asset copier.
const kojoSource = resolve(webRoot, "app/game/kojo.bundle.json");
const fullBundleTarget = resolve(dist, "kojo.bundle.json");
const chunkDir = resolve(dist, "kojo-chunks");
if (!existsSync(kojoSource)) {
  console.error(`copy-player-assets: Kojo bundle not found at ${kojoSource}`);
  process.exit(1);
}
// Release the initializer's module graph before parsing the large Kojo bundle.
await writePlayerSeed();
rmSync(fullBundleTarget, { force: true });
rmSync(chunkDir, { recursive: true, force: true });
mkdirSync(chunkDir, { recursive: true });
const kojoBundle = JSON.parse(readFileSync(kojoSource, "utf8"));
const kojoManifest = { version: 1, charas: {}, guests: {}, shared: true };
const shared = { byChara: {} };
for (const [charaNum, chara] of Object.entries({ ...kojoBundle.byChara, ...kojoBundle.guestSpeakers })) {
  if (kojoBundle.byChara?.[charaNum] && kojoBundle.guestSpeakers?.[charaNum]) {
    throw new Error("duplicate Kojo speaker " + charaNum);
  }
  const chunkTarget = resolve(chunkDir, `${charaNum}.json`);
  writeFileSync(chunkTarget, JSON.stringify(chara));
  const roster = kojoBundle.byChara?.[charaNum] ? kojoManifest.charas : kojoManifest.guests;
  if (roster === kojoManifest.charas) shared.byChara[charaNum] = sharedChara(chara);
  roster[charaNum] = {
    callName: chara.callName,
  };
}
const sharedTarget = resolve(chunkDir, "shared.json");
writeFileSync(sharedTarget, JSON.stringify(shared));
const manifestTarget = resolve(chunkDir, "index.json");
writeFileSync(manifestTarget, JSON.stringify(kojoManifest));
console.log(
  `copy-player-assets: ${Object.keys(kojoManifest.charas).length} regular + ${Object.keys(kojoManifest.guests).length} guest kojo chunks + ${(statSync(sharedTarget).size / 1024 / 1024).toFixed(1)} MiB shared routes -> ${chunkDir}`,
);
