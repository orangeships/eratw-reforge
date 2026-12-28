import { describe, expect, it } from "vitest";
import { parseKojoSource } from "../../../runtime/kojo/source-parser.js";
import { decodeKojoFile, sourceVersion } from "../../../runtime/kojo/source-file.js";
import { linkKojoVariantSources } from "../../../runtime/kojo/source-linker.js";
import { KojoCache } from "../../../runtime/kojo/kojo-cache.js";
import type { FuncLocation, KojoCommandIndex, VariantIndex } from "../../../runtime/kojo/types.js";
import { createRng } from "../../../runtime/command/rng.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

const main = "@F\nCALL HELPER\nPRINTFORML 结束\n";
const helper = "@HELPER\nPRINTFORML 原稿\n";
const source = (text: string) => decodeKojoFile(new TextEncoder().encode(text));
const location = (): FuncLocation => ({
  filePath: "main.ERB", funcName: "@F", lineStart: 1, lineEnd: 4, comType: "COM", strictCalls: true,
  contentFingerprint: sourceVersion(source(main)), callLinks: { "helper.ERB": sourceVersion(source(helper)) },
});
const variant = (loc: FuncLocation): VariantIndex => ({
  label: "测试", description: "", resultsSuffix: "_A", variantCode: "", files: [loc.filePath, "helper.ERB"],
  commands: { "COM:301": loc },
});
const index = (loc: FuncLocation): KojoCommandIndex => ({
  generatedAt: "2026-01-01", projectRoot: "fixture", charaNums: [1], variants: { 1: [variant(loc)] }, eventMessages: {},
});

describe("personal kojo linking", () => {
  it("follows signed helper files within one variant and does not bind an identically named neighbour", () => {
    const root = location();
    const own = variant(root);
    const other = { ...variant(location()), variantCode: "1", resultsSuffix: "_B", files: ["other.ERB"], commands: {} };
    const files = [
      ["main.ERB", main],
      ["helper.ERB", "@HELPER\nCALL SECOND\n"],
      ["extra.ERB", "@M_KOJO_A_EXTARSOURCE_K1\n@SECOND\nPRINTFORML 完成"],
      ["other.ERB", helper], ["outside.ERB", helper],
    ].map(([relPath, text]) => ({ relPath: relPath!, lines: text!.split("\n"), contentFingerprint: sourceVersion(source(text!)) }));
    linkKojoVariantSources(1, [own, other], files);
    expect(Object.keys(root.callLinks!)).toEqual(["extra.ERB", "helper.ERB"]);
    expect(own.files).toEqual(["extra.ERB", "helper.ERB", "main.ERB"]);
    expect(other.files).toEqual(["other.ERB"]);
  });

  it("keeps source bytes as well as decoded text in the revision", () => {
    const withBom = source("\ufeff" + main);
    expect(withBom.text).toBe(main);
    expect(sourceVersion(withBom)).not.toBe(location().contentFingerprint);
    expect(parseKojoSource(location(), 1, withBom)).toMatchObject({ type: "unsupported-effect", reason: "stale source fingerprint" });
    expect(decodeKojoFile(new Uint8Array([0x82, 0xa0])).text).toBe("あ");
    expect(decodeKojoFile(new Uint8Array([0xd6, 0xd0]), "gb18030").text).toBe("中");
  });

  it("excludes inactive definitions, fails duplicates and recursion, and detects a moved root without a hash", () => {
    const loc = { ...location(), contentFingerprint: undefined, callLinks: undefined };
    const parse = (text: string, extra = "") => parseKojoSource(loc, 1, { text }, { linkedSources: { "helper.ERB": extra } });
    expect(JSON.stringify(parse(main, "[SKIPSTART]\n" + helper + "[SKIPEND]\n" + helper))).toContain('"type":"call"');
    expect(JSON.stringify(parse(main, helper + helper))).toContain("ambiguous helper");
    expect(JSON.stringify(parse(main, "@HELPER\nCALL F"))).toContain("recursive helper");
    expect(parse(main + main, helper)).toMatchObject({ type: "unsupported-effect", reason: expect.stringContaining("ambiguous") });
    expect(parse("@NEIGHBOUR\nPRINTFORML 意外\n" + main, helper)).toMatchObject({
      type: "unsupported-effect", raw: "KOJO_SOURCE main.ERB:1 @F",
    });
  });

  it("keeps unauthored, gated and stale/missing source distinct, with no partial output or effects", () => {
    const state = buildSeededGameState();
    const row = location();
    const data = index(row);
    const cache = new KojoCache(data, "fixture", {
      readText: file => {
        if (file === "main.ERB") return main;
        if (file === "catch.ERB") return "@CATCH\nPRINTFORML 其他回应";
        throw new Error("removed dependency");
      },
    });
    expect(cache.collectDetailed(1, 302, state, createRng(1)).status).toBe("not-authored");
    data.variants[1]![0]!.catchAll = { filePath: "catch.ERB", funcName: "@CATCH", lineStart: 1, lineEnd: 3, comType: "COM" };
    expect(cache.collect(1, 302, state, createRng(1)).map(line => line.text)).toEqual(["其他回应"]);
    expect(cache.collect(1, 301, state, createRng(1))).toEqual([]);
    expect(cache.collectDetailed(1, 301, { ...state, disabledKojo: { 1: true } }, createRng(1)).status).toBe("gated");
    const missing = cache.collectDetailed(1, 301, state, createRng(1));
    expect(missing).toMatchObject({ status: "unsupported", lines: [], effects: [] });
    expect(JSON.stringify(missing.diagnostics)).toContain("KOJO_SOURCE");
    const stale = parseKojoSource(row, 1, { text: main }, { linkedSources: { "helper.ERB": helper + ";edit" } });
    expect(stale).toMatchObject({ type: "unsupported-effect", reason: "stale dependency: helper.ERB" });
  });

  it("keeps the existing tree until a replacement, then invalidates a changed dependency and old preload", async () => {
    let text = helper;
    let release!: (text: string) => void;
    const state = buildSeededGameState();
    const cache = new KojoCache(index(location()), "fixture", {
      readText: file => file === "main.ERB" ? main : text,
      readTextAsync: () => new Promise<string>(resolve => { release = resolve; }),
    });
    const pending = cache.preloadSources(["helper.ERB"]);
    const show = () => cache.collectDetailed(1, 301, state, createRng(1)).lines.map(line => line.text);
    expect(show()).toEqual(["原稿", "结束"]);
    text = helper.replace("原稿", "再版");
    expect(show()).toEqual(["原稿", "结束"]);
    const revision = cache.preparationRevision;
    cache.replaceIndex(index({ ...location(), callLinks: { "helper.ERB": sourceVersion(source(text)) } }));
    expect(cache.preparationRevision).toBeGreaterThan(revision);
    release(helper);
    await pending;
    expect(cache.sourceCacheSize()).toBe(0);
    expect(show()).toEqual(["再版", "结束"]);
  });
});
