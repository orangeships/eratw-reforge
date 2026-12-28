/**
 * Phase 8 (Slice 6) — build-commands.
 *
 * Writes a small tracked bundle `web/app/game/commands.bundle.json` that the
 * Game Client imports (resolveJsonModule) to label the command grid. Same
 * pattern as `build-charas` / `build-scenes`: keep the (gitignored) extractor
 * output `out/commands.json` out of the browser bundle's reach, ship only the
 * `{ commandNo: { label, category } }` map the UI actually needs.
 *
 * Source of truth for labels/categories: the command extractor manifest
 * `modernization/out/commands.json` (regenerate via the extractor if stale).
 * We intersect it with the *registered* runtime catalog so the bundle only
 * carries commands the resolver can actually settle — a registered command
 * with no manifest entry falls back to a "#<no>" label (logged), and a
 * manifest command that isn't registered is dropped (it has no handler yet).
 *
 * Run: `pnpm build-commands` (or `npx tsx modernization/scripts/build-commands.ts`).
 *
 * The bundle is the UI's label source ONLY — availability (whether a command
 * shows as usable) is decided at runtime by each handler's `execCheck`
 * (`availableCommands()` in `runtime/command/available.ts`), faithful to the
 * upstream `@COM_ABLE<NNN>` gate. The bundle is pure presentation metadata.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { CommandCatalog } from "../runtime/command/catalog.js";
import { registerDailyHandlers } from "../runtime/command/handlers/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const manifestFile = path.resolve(here, "../out/commands.json");
const outFile = path.resolve(here, "../../web/app/game/commands.bundle.json");

/** The JP→CN dictionary the original game loads into CSV_MAP and renders all
 *  command names through (`TRAINNAME_TR`, SYSTEM.ERB:99 MAP_FROMXML
 *  "plugins/tw_csv_chs.xml"). We bake the translation at build time so the
 *  UI ships Chinese labels — matching what a player sees in the real game. */
function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

/** Parse `plugins/tw_csv_chs.xml` (`<p><k>jp</k><v>cn</v></p>`) into a JP→CN
 *  map. Missing entries fall back to the original label (per user decision). */
async function loadTranslationMap(): Promise<Map<string, string>> {
  const xmlPath = path.join(resolveProjectRoot(), "plugins", "tw_csv_chs.xml");
  const map = new Map<string, string>();
  let text: string;
  try {
    text = await fs.readFile(xmlPath, "utf-8");
  } catch {
    // eslint-disable-next-line no-console
    console.warn(`build-commands: translation dict not found at ${xmlPath} — labels stay Japanese`);
    return map;
  }
  const re = /<k>([\s\S]*?)<\/k>\s*<v>([\s\S]*?)<\/v>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const jp = m[1]!.trim();
    const cn = m[2]!.trim();
    if (jp && cn) map.set(jp, cn);
  }
  return map;
}

/**
 * Load the command-name source `CSV/Train.csv` (`commandNo,name`). This is the
 * `TRAINNAME` table the game renders (via `TRAINNAME_TR`). In this repo it is
 * already mostly localized (traditional Chinese: 摸頭/泡茶/幫忙干活); the dict
 * then normalizes those to simplified (摸头/泡茶/帮忙干活). We prefer this over
 * the command-extractor manifest's `displayName`, which is the ERB FILENAME's
 * Japanese (頭を撫でる) — the dict is keyed by the Train.csv short forms, not
 * the filename, so using the filename left ~130 labels untranslated.
 */
async function loadTrainNames(): Promise<Map<number, string>> {
  const csvPath = path.join(resolveProjectRoot(), "CSV", "Train.csv");
  const names = new Map<number, string>();
  let text: string;
  try {
    const buf = await fs.readFile(csvPath);
    text =
      buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
        ? buf.toString("utf-8", 3)
        : buf.toString("utf-8");
  } catch {
    // eslint-disable-next-line no-console
    console.warn(`build-commands: Train.csv not found at ${csvPath} — using manifest names`);
    return names;
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(";")) continue;
    const comma = trimmed.indexOf(",");
    if (comma < 0) continue;
    const no = Number(trimmed.slice(0, comma));
    const name = trimmed.slice(comma + 1).trim();
    if (Number.isFinite(no) && name) names.set(no, name);
  }
  return names;
}

/** Synthetic navigation ids (room/map move) live at >= 10000; they're not
 *  real COMF commands and the UI handles them via the exit/scene model. */
const SYNTHETIC_FLOOR = 10000;

interface ManifestCommand {
  commandNo: number;
  /** COMF / SCOMF / IRAI / IRAI_IPPAN / IRAI_KOYU — commandNo collides
   *  across kinds, so we must pick the COMF entry for our COMF handlers. */
  kind: string;
  displayName: string;
  category: string;
}
interface CommandsManifest {
  commands: ManifestCommand[];
}

/** One bundle entry: the label + category the UI renders. */
interface CommandBundleEntry {
  label: string;
  category: string;
}

async function main(): Promise<void> {
  // Refresh one registered command without changing other in-flight slices.
  // Omit --only for the usual complete catalog rebuild.
  const onlyIndex = process.argv.indexOf("--only");
  const onlyNo = onlyIndex < 0 ? undefined : Number(process.argv[onlyIndex + 1]);
  if (onlyNo !== undefined && (!Number.isInteger(onlyNo) || onlyNo < 0 || onlyNo >= SYNTHETIC_FLOOR)) {
    throw new Error("--only requires a real command number below 10000");
  }
  const raw = await fs.readFile(manifestFile, "utf8").catch(() => {
    throw new Error(
      `commands manifest not found at ${manifestFile} — run the command extractor first`,
    );
  });
  const manifest = JSON.parse(raw) as CommandsManifest;
  // commandNo collides across kinds (a COMF9 自慰 and an SCOMF9 ダブルフェラ
  // share commandNo 9). Our handlers are all COMF, so index COMF entries and
  // only fall back to a non-COMF kind when there is no COMF for that number.
  const byNo = new Map<number, ManifestCommand>();
  for (const c of manifest.commands) {
    const existing = byNo.get(c.commandNo);
    if (!existing) {
      byNo.set(c.commandNo, c);
    } else if (existing.kind !== "COMF" && c.kind === "COMF") {
      byNo.set(c.commandNo, c); // COMF wins over a previously-stored other kind.
    }
  }

  // The registered runtime catalog = the commands that actually have handlers.
  const catalog = new CommandCatalog();
  registerDailyHandlers(catalog);

  // JP→CN dictionary (the game's CSV_MAP) + the Train.csv name table.
  const tr = await loadTranslationMap();
  const trainNames = await loadTrainNames();
  /** Translate a label through the dict; fall back to the original (user decision). */
  const translate = (label: string): string => tr.get(label) ?? label;

  // Per-command overrides — labels the upstream pipeline cannot produce on its
  // own. The self-pleasure series (700-751) has JP labels in the
  // ComfDef and no entry in tw_csv_chs.xml, so it would otherwise ship as JP
  // to the player. Both lists are applied after the dict-driven pass.
  const LABEL_OVERRIDES: Readonly<Record<number, string>> = {
    700: "爱抚",
    702: "自我深喉",
    703: "手指插入自己体内",
    705: "肛门爱抚",
    706: "胸爱抚",
    707: "玩弄乳头",
    708: "掰开阴唇",
    709: "手淫",
    712: "揉胸",
    713: "掰开肛门",
    740: "跳蛋",
    741: "电动按摩器",
    742: "阴蒂夹",
    743: "飞机杯",
    744: "振动棒",
    745: "肛用振动棒",
    746: "后庭拉珠",
    747: "乳头夹",
    748: "搾乳机",
    749: "乳头跳蛋",
    751: "自慰结束",
  };

  // H-class commands whose label still resolves to JP / placeholder after
  // translation. The upstream CSV has no CN entry for them and the runtime
  // ComfDef keeps the JP text; ship them as `#<no>` and drop from the bundle
  // (the player-facing UI filters by `liveAvailableCommands` so an empty slot
  // vanishes from the menu). Blocked IDs are also kept in the bundle as
  // `#<no>` for diagnostic visibility — the runtime `hidden` filter in
  // `available.ts` strips them out.
  const H_RANGE_BLOCKLIST: ReadonlySet<number> = new Set([
    122, 141, 142, 143, 148, 187, 190, 511, 850, 992, 999,
  ]);

  const bundle: Record<string, CommandBundleEntry> = onlyNo === undefined
    ? {}
    : JSON.parse(await fs.readFile(outFile, "utf8"));
  if (onlyNo !== undefined && !catalog.has(onlyNo)) throw new Error(`command ${onlyNo} is not registered`);
  let labelled = 0;
  let missingLabel = 0;
  let translated = 0;
  let overridden = 0;
  for (const entry of catalog.list()) {
    const no = entry.commandNo;
    if (onlyNo !== undefined && no !== onlyNo) continue;
    if (no >= SYNTHETIC_FLOOR) continue; // nav ids: handled by exit model.
    const m = byNo.get(no);
    // Label source priority: Train.csv (TRAINNAME, already localized) →
    // manifest displayName (ERB filename, Japanese) → "#no". Then run the
    // chosen name through the dict (traditional→simplified normalization).
    const rawName = trainNames.get(no) ?? m?.displayName ?? "";
    let cn = rawName ? translate(rawName) : "";
    if (!cn) cn = `#${no}`;
    const override = LABEL_OVERRIDES[no];
    if (override) {
      cn = override;
      overridden++;
    }
    // H-class commands that the dict + Train.csv chain cannot translate: keep
    // a sentinel `#<no>` so the entry exists (and the JSON stays diff-stable)
    // but the menu hides them via `liveAvailableCommands` filtering.
    if (H_RANGE_BLOCKLIST.has(no) && !override) {
      cn = `#${no}`;
    }
    const translatedNow = cn !== rawName;
    bundle[String(no)] = {
      label: cn,
      category: translate(m?.category || ""),
    };
    if (rawName) labelled++;
    else missingLabel++;
    if (translatedNow) translated++;
  }

  // Deterministic key order (numeric) for a stable, diff-friendly bundle.
  const ordered: Record<string, CommandBundleEntry> = {};
  for (const k of Object.keys(bundle).sort((a, b) => Number(a) - Number(b))) {
    ordered[k] = bundle[k]!;
  }

  await fs.writeFile(outFile, JSON.stringify(ordered, null, 2) + "\n", "utf8");
  // eslint-disable-next-line no-console
  console.log(
    `build-commands: ${labelled} labelled (${translated} translated to CN, ${overridden} forced override) + ${missingLabel} fallback = ${labelled + missingLabel} commands -> ${path.relative(process.cwd(), outFile)}`,
  );
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
