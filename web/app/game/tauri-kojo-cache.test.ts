import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  absoluteKojoSourcePath,
  createTauriKojoCacheRouter,
  decodeTauriKojoResponse,
  ensureNightSourcesPreloaded,
} from "./tauri-kojo-cache.js";
import { collectNightKojoFilePaths } from "../../../modernization/runtime/kojo/night-preload.js";
import type { KojoCommandIndex } from "../../../modernization/runtime/kojo/types.js";
import { decodeKojoFile } from "../../../modernization/runtime/kojo/source-file.js";

describe("absoluteKojoSourcePath", () => {
  it("preserves UTF-8 BOM files through both WebView XHR decoding paths", () => {
    const raw = "@HELPER\nPRINTFORML 霊夢";
    const bytes = new TextEncoder().encode("\ufeff" + raw);
    const byteText = Array.from(bytes, b => String.fromCharCode(b < 128 ? b : b + 0xf700)).join("");
    expect(decodeTauriKojoResponse(raw, bytes.length)).toEqual(decodeKojoFile(bytes));
    expect(decodeTauriKojoResponse(byteText, bytes.length)).toEqual(decodeKojoFile(bytes));
  });

  it.each(["../outside.ERB", "個人口上/../secret", "C:\\other\\file.ERB", "/tmp/a", "\\\\server\\x", "bad\0name",
    "個人口上/%2e%2e/other", "個人口上/.. /other"])(
    "rejects paths outside the kojo asset grant: %s", file => {
      expect(() => absoluteKojoSourcePath("F:\\game", file)).toThrow("invalid relative kojo source path");
    });
  it("joins a validated Windows Kojo root without adding project segments", () => {
    expect(
      absoluteKojoSourcePath(
        "F:\\eraTW\\ERB\\口上・メッセージ関連",
        "個人口上/001 Reimu/test.ERB",
      ),
    ).toBe("F:\\eraTW\\ERB\\口上・メッセージ関連\\個人口上\\001 Reimu\\test.ERB");
  });

  it("preserves slash style for Unix roots", () => {
    expect(absoluteKojoSourcePath("/games/eratw/ERB/口上・メッセージ関連/", "a/b.ERB"))
      .toBe("/games/eratw/ERB/口上・メッセージ関連/a/b.ERB");
  });
  const erbRoot = path.resolve(process.cwd(), "..", "eratw-sub-modding-main", "ERB");
  it.skipIf(!fs.existsSync(erbRoot))("resolves an indexed personal counter file from the message-root directory", () => {
    const stack = [erbRoot];
    let filePath: string | undefined;
    while (stack.length > 0 && !filePath) {
      const current = stack.pop()!;
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const candidate = path.join(current, entry.name);
        if (entry.isDirectory()) stack.push(candidate);
        else if (entry.name === "M_KOJO_K1_COUNTER.ERB") { filePath = candidate; break; }
      }
    }
    expect(filePath).toBeDefined();
    const messageRoot = path.dirname(path.dirname(path.dirname(filePath!)));
    const relative = path.relative(messageRoot, filePath!).replaceAll("\\", "/");
    expect(fs.existsSync(absoluteKojoSourcePath(messageRoot, relative))).toBe(true);
  });
});

function syntheticIndex(): KojoCommandIndex {
  return {
    charaNums: [1],
    variants: {
      1: [{
        variantCode: "",
        label: "初始",
        description: "",
        resultsSuffix: "",
        files: [],
        commands: {},
        events: { "EVENT:2": { filePath: "K1/event.ERB", funcName: "M_KOJO_EVENT_K1_2", lineStart: 1, lineEnd: 4 } },
        diaryExist: { filePath: "K1/diary.ERB", funcName: "DIARY_K1_EXIST", lineStart: 1, lineEnd: 4 },
      }],
    },
    eventMessages: {},
  } as unknown as KojoCommandIndex;
}

describe("night source preload gate", () => {
  it("drops project data and rejects a late index if the project is closed", async () => {
    const controller = new AbortController();
    const options = { kojoRoot: "/game", callNames: {}, signal: controller.signal };
    const deps = { loadIndex: async () => syntheticIndex(), readTextAsync: async () => "@F\nPRINTFORML 旧稿" };
    const cache = await createTauriKojoCacheRouter(options, deps);
    await ensureNightSourcesPreloaded();
    expect(cache.sourceCacheSize()).toBeGreaterThan(0);
    const late = createTauriKojoCacheRouter(options, deps);
    controller.abort();
    await expect(late).rejects.toThrow("项目已切换");
    expect(cache.sourceCacheSize()).toBe(0);
  });
  it("preloads exactly the night/morning file set when the router is created", async () => {
    const index = syntheticIndex();
    const readFiles: string[] = [];
    await createTauriKojoCacheRouter({ kojoRoot: "F:\\eraTW\\ERB\\口上・メッセージ関連", callNames: {} }, {
      loadIndex: async () => index,
      readText: () => "",
      readTextAsync: async (filePath) => {
        readFiles.push(filePath);
        return "";
      },
    });
    await ensureNightSourcesPreloaded();
    expect([...new Set(readFiles)].sort()).toEqual(collectNightKojoFilePaths(index).sort());
  });

  it("never rejects the gate when an async read fails", async () => {
    const index = syntheticIndex();
    await createTauriKojoCacheRouter({ kojoRoot: "F:\\eraTW\\ERB\\口上・メッセージ関連", callNames: {} }, {
      loadIndex: async () => index,
      readText: () => "",
      readTextAsync: async () => { throw new Error("asset fetch failed"); },
    });
    await expect(ensureNightSourcesPreloaded()).resolves.toBeUndefined();
  });
});
