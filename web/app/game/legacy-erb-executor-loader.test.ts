import { describe, expect, it, vi } from "vitest";
import { BrowserKojoVmLoader } from "./legacy-erb-executor-loader";

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const manifest = {
  schemaVersion: 1,
  generatedAt: "2026-07-16T00:00:00.000Z",
  shared: { file: "shared.json", functionCount: 1, duplicateFunctionCount: 0 },
  charas: [{ charaNum: 59, file: "chara-59.json", functionCount: 1, duplicateFunctionCount: 0, eventArms: [1], spEventSubids: [3], encounter: true }],
};

const shard = (
  charaNum: number | null,
  functions: Record<string, unknown>,
  duplicateFunctions: unknown[] = [],
  globalNumberArrays?: Record<string, number[]>,
) => ({
  schemaVersion: 1,
  charaNum,
  program: { functions, ...(globalNumberArrays ? { globalNumberArrays } : {}) },
  duplicateFunctions,
});

describe("BrowserKojoVmLoader", () => {
  it("loads and merges a conflict-free shared and character shard once", async () => {
    const fetchJson = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("manifest.json")) return response(manifest);
      if (url.endsWith("shared.json")) return response(shard(null, { KOJO_MESSAGE_SEND: { name: "KOJO_MESSAGE_SEND" } }));
      return response(shard(59, { M_KOJO_MESSAGE_COM_K59_300: { name: "M_KOJO_MESSAGE_COM_K59_300" } }));
    });
    const loader = new BrowserKojoVmLoader({ basePath: "/assets/kojo-vm", fetchJson });
    const first = await loader.loadProgram(59);
    const second = await loader.loadProgram(59);
    expect(first).toMatchObject({
      status: "resolved",
      eventArms: [1],
      spEventSubids: [3],
      encounter: true,
      program: { functions: { KOJO_MESSAGE_SEND: expect.anything(), M_KOJO_MESSAGE_COM_K59_300: expect.anything() } },
    });
    expect(second.status).toBe("resolved");
    expect(fetchJson).toHaveBeenCalledTimes(3);
  });

  it("distinguishes an absent character shard from unsafe or invalid assets", async () => {
    const notAuthored = new BrowserKojoVmLoader({ fetchJson: vi.fn(async () => response(manifest)) });
    await expect(notAuthored.loadProgram(60)).resolves.toMatchObject({ status: "not-authored" });

    const duplicated = new BrowserKojoVmLoader({
      fetchJson: vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("manifest.json")) return response(manifest);
        if (String(input).endsWith("shared.json")) return response(shard(null, { KOJO_MESSAGE_SEND: {} }, [{ name: "X" }]));
        return response(shard(59, { M_KOJO_MESSAGE_COM_K59_300: {} }));
      }),
    });
    await expect(duplicated.loadProgram(59)).resolves.toMatchObject({ status: "unsupported" });

    const invalid = new BrowserKojoVmLoader({ fetchJson: vi.fn(async () => response({ schemaVersion: 99 })) });
    await expect(invalid.loadProgram(59)).resolves.toMatchObject({ status: "unsupported" });
  });

  it("merges matching project constant arrays and rejects conflicting shards", async () => {
    const matching = new BrowserKojoVmLoader({
      fetchJson: vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("manifest.json")) return response(manifest);
        if (String(input).endsWith("shared.json")) return response(shard(null, { KOJO_MESSAGE_SEND: {} }, [], { VALUES: [1, 2] }));
        return response(shard(59, { M_KOJO_MESSAGE_COM_K59_300: {} }, [], { VALUES: [1, 2], OTHER: [3] }));
      }),
    });
    await expect(matching.loadProgram(59)).resolves.toMatchObject({
      status: "resolved",
      program: { globalNumberArrays: { VALUES: [1, 2], OTHER: [3] } },
    });

    const conflicting = new BrowserKojoVmLoader({
      fetchJson: vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith("manifest.json")) return response(manifest);
        if (String(input).endsWith("shared.json")) return response(shard(null, { KOJO_MESSAGE_SEND: {} }, [], { VALUES: [1] }));
        return response(shard(59, { M_KOJO_MESSAGE_COM_K59_300: {} }, [], { VALUES: [2] }));
      }),
    });
    await expect(conflicting.loadProgram(59)).resolves.toMatchObject({ status: "unsupported", reason: "shared and character array conflict: VALUES" });
  });
});
