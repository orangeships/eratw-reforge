import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const nativeDocuments = vi.hoisted(() => new Map<string, unknown>());
// Emulate Rust's nested map sorting rather than preserving JS insertion order.
function nativeJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(nativeJson);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, nativeJson(v)]));
  return value;
}
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (command: string, args: { projectRoot: string; state?: unknown }) => {
  if (command === "load_state") return nativeDocuments.get(args.projectRoot) ?? null;
  if (command === "save_state") { nativeDocuments.set(args.projectRoot, nativeJson(JSON.parse(JSON.stringify(args.state)))); return; }
  throw new Error(`Unexpected IPC ${command}`);
}) }));
import { createAgentRuntimeState } from "../../../modernization/runtime/agent/init.js";
import { archivedCharacterBlocks, clearMemoryArchiveCache, prepareMemoryRecords } from "../ai/memory-archive.js";
import { loadState, saveState } from "./tauri-bridge.js";
import { persistMemoryBlock } from "./memory-archive-storage.js";

beforeEach(() => {
  clearMemoryArchiveCache(); nativeDocuments.clear();
  Object.defineProperty(window, "__TAURI_INTERNALS__", { value: {}, configurable: true });
});
afterEach(() => { delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__; });

describe("Tauri memory save contract", () => {
  it("writes original blocks before the opaque save root and reloads after cache loss", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [{ kind: "ai-dialogue", charaNum: 1, sourceId: "native:first",
      dayIndex: 0, tick: 420, location: "神社:境内", lines: [{ speaker: "character", text: "完整记录".repeat(400) }] }]);
    expect(nativeDocuments.has(`agent-memory:${runtime.memoryArchive.heads[1]}`)).toBe(true);
    await saveState("native-project", 2, { agentRuntime: runtime });
    clearMemoryArchiveCache();
    const loaded = await loadState("native-project", 2) as { agentRuntime: typeof runtime };
    expect(archivedCharacterBlocks(loaded.agentRuntime, 1)[0]!.record.lines[0]!.text).toHaveLength(1600);
    expect(await loadState("native-project", 1)).toBeNull();
  });
  it("rejects corrupt content already present at a referenced native block", async () => {
    const runtime = createAgentRuntimeState();
    runtime.memoryArchive = await prepareMemoryRecords(runtime, [{ kind: "ai-dialogue", charaNum: 1, sourceId: "native:corrupt",
      dayIndex: 0, tick: 420, location: null, lines: [{ speaker: "character", text: "原始记录" }] }]);
    const block = archivedCharacterBlocks(runtime, 1)[0]!;
    nativeDocuments.set(`agent-memory:${block.id}`, { ...block, record: { ...block.record, sourceId: "tampered" } });
    await expect(persistMemoryBlock(block)).rejects.toThrow("checksum");
    clearMemoryArchiveCache();
    await expect(saveState("native-project", 1, { agentRuntime: runtime })).rejects.toThrow("checksum");
    expect(nativeDocuments.has("native-project")).toBe(false);
  });
});
