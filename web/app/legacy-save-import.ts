import { readEraHeader, readEraPayload } from "../../modernization/importer/save/era-save-reader.js";
import { importLegacyProgress, saveSummaryForState } from "../../modernization/importer/save/relationship-converter.js";
import { legacyIntArrayValue, type LegacyVariable } from "../../modernization/importer/save/types.js";
import { migrateGameState } from "../../modernization/runtime/state/game-state-migration.js";
import { buildInitialState } from "./state/game-state-store.js";
import { saveState, slotInfo, type SlotInfo } from "./ipc/tauri-bridge.js";

const LIMIT = 64 * 1024 * 1024;

function isVector(value: LegacyVariable | undefined) {
  return typeof value === "object" && value.kind === "int-array" && value.dimensions.length === 1 && value.dimensions[0]! > 0;
}

async function inflate(bytes: Uint8Array) {
  const stream = new Response(new Uint8Array(bytes)).body!;
  const reader = stream.pipeThrough(new DecompressionStream("gzip")).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > LIMIT) {
      await reader.cancel();
      throw new Error("解压后的存档超过 64 MiB。");
    }
    chunks.push(value);
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

/** Isolated from the active session. The input never leaves this device. */
export async function convertLegacySave(file: Pick<File, "name" | "size" | "arrayBuffer">) {
  if (!/\.sav$/i.test(file.name) || !file.size || file.size > LIMIT) throw new Error("请选择不超过 64 MiB 的 .sav 普通存档。");
  let snapshot;
  try {
    const { compressed, payloadBytes } = readEraHeader(new Uint8Array(await file.arrayBuffer()));
    snapshot = readEraPayload(compressed ? await inflate(payloadBytes) : payloadBytes, compressed);
  } catch (err) {
    throw new Error(`无法读取存档，请检查文件是否完整，是否为 Emuera 1808 的普通存档。\n${err instanceof Error ? err.message : ""}`);
  }
  if (snapshot.uniqueCode !== 7153n) throw new Error("游戏编号不匹配，请选择 eraTW 的存档。");
  const master = snapshot.characters.filter(ch => ch.variables.NO === 0n);
  const day = legacyIntArrayValue(snapshot.globals, "DAY", 0);
  if (master.length !== 1 || day < 1n || day > BigInt(Math.floor(Number.MAX_SAFE_INTEGER / 1440) - 1)
    || !isVector(snapshot.globals.variables.DAY) || !isVector(snapshot.globals.variables.TIME)
    || !isVector(master[0]!.variables.BASE)) {
    throw new Error("存档缺少有效的主角或日期时间数据，未生成新档。");
  }
  const baseline = buildInitialState();
  const { state, report } = importLegacyProgress(baseline, snapshot);
  // Exercise the same JSON and migration boundary as loading from the title.
  const checked = migrateGameState(JSON.parse(JSON.stringify(state)), baseline);
  if (!checked.valid) throw new Error("转换后的存档未通过当前版本的读档检查。");
  return {
    state: checked.state, summary: saveSummaryForState(checked.state), report,
    warnings: [...report.progress.warnings, ...checked.warnings],
  };
}

export type LegacyPreview = Awaited<ReturnType<typeof convertLegacySave>>;

export async function writeLegacySave(key: string, selected: SlotInfo, preview: LegacyPreview, overwrite: boolean) {
  const current = await slotInfo(key, selected.slot);
  if (current.exists !== selected.exists || current.savedAt !== selected.savedAt) {
    throw new Error("该档位已发生变化，请重新选择文件并确认档位。");
  }
  if (current.exists && !overwrite) throw new Error("请确认覆盖已有存档。");
  await saveState(key, current.slot, preview.state, preview.summary);
}
