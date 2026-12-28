import { describe, expect, it, vi } from "vitest";
import { createKojoWorkerRuntime } from "./kojo-worker-runtime.js";
import type { KojoWorkerRequest } from "./kojo-worker-protocol.js";
import { parseKojoSource } from "../../../modernization/runtime/kojo/source-parser.js";
import { decodeKojoFile, sourceVersion } from "../../../modernization/runtime/kojo/source-file.js";

const source = "@M_KOJO_MESSAGE_COM_K1_300\nCFLAG:TARGET:11 = 7\nPRINTFORML %CALLNAME:TARGET%对%CALLNAME:MASTER%说话\n";
function message(id = 1, revision = 0): KojoWorkerRequest {
  return { id, sourceUrl: "http://local/command.ERB", request: {
    location: { filePath: "command.ERB", funcName: "M_KOJO_MESSAGE_COM_K1_300", lineStart: 1, lineEnd: 4, contentFingerprint: "v1", comType: "COM" },
    charaNum: 1, calleeName: "灵梦", revision,
  } };
}

describe("background kojo compiler", () => {
  it("evicts source text under its budget without losing the current parse result", async () => {
    const fetchImpl = vi.fn(async () => new Response(source));
    const compile = createKojoWorkerRuntime(fetchImpl as unknown as typeof fetch, 1);
    expect(await compile(message())).toHaveProperty("result.node");
    expect(await compile(message(2))).toHaveProperty("result.node");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it("uses the same pure compiler and keeps player names deferred", async () => {
    const fetchImpl = vi.fn(async () => new Response("\uFEFF" + source)) as unknown as typeof fetch;
    const compile = createKojoWorkerRuntime(fetchImpl);
    const request = message();
    const response = await compile(request);
    expect(response).toHaveProperty("result");
    if (!("result" in response)) throw new Error(response.error);
    expect(response.result.node).toEqual(parseKojoSource(request.request.location, 1, { text: source }, request.request));
    expect(JSON.stringify(response.result.node)).toContain("灵梦");
    expect(JSON.stringify(response.result.node)).toContain("%CALLNAME:MASTER%");
    expect(response.readMs).toBeGreaterThanOrEqual(0);
    expect(response.parseMs).toBeGreaterThanOrEqual(0);
  });

  it("reuses a file across functions and fetches again on revision or fingerprint changes", async () => {
    const fetchImpl = vi.fn(async () => new Response(source));
    const compile = createKojoWorkerRuntime(fetchImpl as unknown as typeof fetch);
    await compile(message());
    await compile(message(2));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const changed = message(3);
    changed.request.location.contentFingerprint = "v2";
    await compile(changed);
    await compile(message(4, 1));
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(await compile(message(5, 0))).toHaveProperty("error");
  });

  it("joins concurrent reads and rejects an old in-flight revision", async () => {
    let release!: (value: Response) => void;
    const fetchImpl = vi.fn(() => new Promise<Response>((resolve) => { release = resolve; }));
    const compile = createKojoWorkerRuntime(fetchImpl as unknown as typeof fetch);
    const first = compile(message(1));
    const second = compile(message(2));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    release(new Response(source));
    await Promise.all([first, second]);
    const old = compile({ ...message(3), sourceUrl: "http://local/old.ERB" });
    const releaseOld = release;
    const fresh = compile(message(4, 1));
    release(new Response(source));
    await fresh;
    releaseOld(new Response(source));
    expect(await old).toHaveProperty("error");
  });

  it("reports read failures instead of returning an empty authored route", async () => {
    const compile = createKojoWorkerRuntime(vi.fn(async () => new Response("", { status: 404 })) as unknown as typeof fetch);
    expect(await compile(message())).toMatchObject({ id: 1, error: expect.stringContaining("404") });
  });

  it("loads only linked files, reuses a revision, and fails a stale or absent helper", async () => {
    const command = "@M_KOJO_MESSAGE_COM_K1_300\nCALL HELPER\n";
    let helper = "@HELPER\nPRINTFORML 已链接";
    const request = message();
    request.request.location.strictCalls = true;
    request.request.location.callLinks = { "helper.ERB": sourceVersion(decodeKojoFile(new TextEncoder().encode(helper))) };
    request.linkedUrls = { "helper.ERB": "http://local/helper.ERB", unrelated: "http://local/unrelated.ERB" };
    const fetchImpl = vi.fn(async (url: string) => new Response(url === request.sourceUrl ? command : helper));
    const compile = createKojoWorkerRuntime(fetchImpl as unknown as typeof fetch);
    const result = await compile(request);
    if (!("result" in result)) throw new Error(result.error);
    expect(result.result.node).toEqual(parseKojoSource(request.request.location, 1, { text: command }, {
      ...request.request, linkedSources: { "helper.ERB": helper },
    }));
    expect(JSON.stringify(result.result.node)).toContain("已链接");
    helper = "@HELPER\nPRINTFORML 已改动";
    await compile(request);
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([request.sourceUrl, request.linkedUrls["helper.ERB"]]);
    request.request.revision++;
    expect(await compile(request)).toMatchObject({
      result: { node: { type: "unsupported-effect", reason: "stale dependency: helper.ERB" } },
    });
    expect(await compile({ ...request, linkedUrls: {} })).toMatchObject({
      result: { node: { type: "unsupported-effect", reason: "missing source: helper.ERB" } },
    });
  });

  it("preserves same-file helper expansion", async () => {
    const text = "@M_KOJO_MESSAGE_COM_K1_300\nCALL HELPER\n@HELPER\nPRINTFORML 辅助台词\n";
    const compile = createKojoWorkerRuntime(vi.fn(async () => new Response(text)) as unknown as typeof fetch);
    const request = message();
    request.request.location.lineEnd = 2;
    request.request.expandSameFileStaticCalls = true;
    const response = await compile(request);
    expect(JSON.stringify(response)).toContain("辅助台词");
  });
});
