import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { describe, expect, it } from "vitest";
import { parseKojos } from "../../../modernization/importer/kojo/kojos.js";
import { buildDevKojoIndex } from "../../../modernization/scripts/build-kojo-index.js";
import { createBundleKojoCompiler } from "../../../modernization/scripts/build-kojo-bundle.js";
import { readNodeKojoFileSync } from "../../../modernization/runtime/kojo/node-index.js";
import { createRng } from "../../../modernization/runtime/command/rng.js";
import { buildSeededGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/game-state.js";
import { compileDocument } from "../creator/compiler.js";
import { exampleDocument } from "../creator/model.js";
import { computeLoaded } from "./pre/KojoSelect.js";
import { checkedStudioKojoIndex, sameStudioProject, studioKojoReloadBusy } from "./studio-kojo-index.js";
import { createTauriKojoCacheRouter } from "./tauri-kojo-cache.js";
import { createKojoWorkerRuntime } from "./kojo-worker-runtime.js";

describe("Studio project index", () => {
  it("indexes the actual exported selector and direct command, reloads between readers and refuses a conflicting update", async () => {
    const temp = tmpdir();
    const root = await mkdtemp(join(temp, "eratw-kojo-studio-"));
    try {
      const dir = join(root, "ERB", "口上・メッセージ関連");
      const files = join(dir, "個人口上", "001 Reimu [霊夢]");
      const out = join(root, "modernization", "out");
      await mkdir(files, { recursive: true });
      await mkdir(out, { recursive: true });
      // Legacy unmarked sources retain their incremental audit policy.
      await writeFile(join(files, "M_KOJO_K1_default.ERB"), "@M_KOJO_K1(ARG)\nRESULTS = \"\"\n@M_KOJO_MESSAGE_COM_K1_301_1\nCALL UNSCANNED_LEGACY\nPRINTFORML 初始\n");
      const file = join(files, "M_KOJO_K1_99_KOJO_STUDIO.ERB");
      const first = compileDocument(exampleDocument("tea"));
      await writeFile(file, first);
      await writeFile(join(out, "event-messages.json"), JSON.stringify({ entries: [] }));
      const readIndex = async () => checkedStudioKojoIndex(JSON.parse(await readFile(join(out, "kojo-dev-index.json"), "utf8")), root);
      const publish = async () => {
        await writeFile(join(out, "kojos.json"), JSON.stringify(await parseKojos(dir)));
        await buildDevKojoIndex(root, out);
        return readIndex();
      };
      const index = await publish();
      const [entry] = computeLoaded(index);
      expect(entry!.variants.map(v => v.variantId)).toEqual(["0", "99"]);
      const loc = index.variants[1]![1]!.commands["COM:301"]!;
      expect(loc).toMatchObject({ strictCalls: true, funcName: "@M_KOJO_KOJO_STUDIO_MESSAGE_COM_K1_301" });
      const reads: string[] = [];
      let syncReads = 0;
      const openProject = () => {
        const compiler = createKojoWorkerRuntime(async url => {
          reads.push(String(url));
          const bytes = await readFile(join(dir, String(url)));
          return new Response(Uint8Array.from(bytes));
        });
        return createTauriKojoCacheRouter({ kojoRoot: dir, projectRoot: root, callNames: {} }, {
          loadIndex: readIndex,
          readText: file => { syncReads++; return readNodeKojoFileSync(file, root); },
          parseAsync: async request => {
            const linkedUrls = Object.fromEntries(Object.keys(request.location.callLinks ?? {}).map(path => [path, path]));
            const result = await compiler({ id: 1, request, sourceUrl: request.location.filePath, linkedUrls });
            if ("error" in result) throw new Error(result.error);
            return result.result;
          },
        });
      };
      let cache = await openProject();
      const state = buildSeededGameState();
      state.charas[1] = { charaNum: 1, location: "神社", state: emptyCharaSlotState() };
      state.selectedKojoVariants = { 1: "99" };
      const warm = () => cache.prepareInteractiveKojo(state, [{ charaNum: 1, commandNos: [301] }],
        { commandOnly: true, yieldControl: async () => {} });
      await warm();
      const run = () => cache.collectInteractive(1, 301, state, createRng(3), []);
      const preview = run();
      expect(reads).toEqual([loc.filePath]);
      expect(syncReads).toBe(0);
      expect(preview.pending?.options.map(o => o.label)).toEqual(["再坐一会儿", "起身告辞"]);
      expect(JSON.stringify(preview.lines)).toContain("刚泡好的茶");
      const compile = createBundleKojoCompiler(root, 1, "对方");
      expect(JSON.stringify(await compile(loc))).toContain("刚泡好的茶");

      await mkdir(join(files, "改稿"));
      const moved = join(files, "改稿", "M_KOJO_K1_99_KOJO_STUDIO.ERB");
      await rename(file, moved);
      await writeFile(moved, first.replace("刚泡好的茶", "换过的茶"));
      const changed = await publish();
      expect(run()).toEqual(preview);
      const oldBuild = await createBundleKojoCompiler(root, 1, "对方")(loc);
      expect(oldBuild).toMatchObject({ type: "unsupported-effect", reason: "unreadable source or dependency" });
      cache.replaceIndex(changed);
      await warm();
      expect(JSON.stringify(run().lines)).toContain("换过的茶");
      expect(reads.at(-1)).toContain("/改稿/");
      expect(syncReads).toBe(0);
      const revised = changed.variants[1]![1]!.commands["COM:301"]!;
      expect(Object.keys(changed.studioSources!)).toEqual([revised.filePath]);
      expect(await createBundleKojoCompiler(root, 1, "对方")({ ...loc, filePath: revised.filePath }))
        .toMatchObject({ type: "unsupported-effect", reason: "stale source fingerprint" });

      // Even the branch skipped by the current preview must be validated.
      for (const [broken, message] of [
        [first.replace("GOTO KS_6", "CALL MISSING"), "unresolved CALL"],
        [first.replace("GOTO KS_6", "GOTO LOST"), "找不到可达标签"],
        [first.replace("GOTO KS_8", "GOTO KS_5"), "形成循环"],
        [first.replace("GOTO KS_1", "UNKNOWN_COMMAND"), "unsupported linked statement"],
        [first.replace("CFLAG:TARGET:4", "UNKNOWN_HELPER()"), "未知函数"],
        [first.replace("ENDIF", ""), "invalid linked control structure"],
        [first.replace("ENDSELECT", ""), "invalid linked control structure"],
        [first.replace(loc.funcName, "@ORPHAN"), "未找到"],
      ] as const) {
        await writeFile(moved, broken);
        await expect(publish()).rejects.toThrow(message);
        expect(await readIndex()).toEqual(changed);
        expect(JSON.stringify(run().lines)).toContain("换过的茶");
      }
      // Reopen after an invalid save, with no warmed main-thread cache.
      cache = await openProject();
      expect(JSON.stringify(run().lines)).toContain("换过的茶");
      cache.clearCache();
      await warm();
      expect(JSON.stringify(run().lines)).toContain("换过的茶");
      expect(syncReads).toBe(0);
      // File disappeared. A transport failure must preserve the same version.
      await rename(moved, moved + ".bak");
      cache.clearCache();
      await warm();
      expect(JSON.stringify(run().lines)).toContain("换过的茶");
      expect(syncReads).toBe(0);
      const tampered = structuredClone(changed);
      tampered.studioSources![revised.filePath] = Buffer.from(first).toString("base64");
      expect(() => checkedStudioKojoIndex(tampered, root)).toThrow("指纹不匹配");
      const extra = structuredClone(changed);
      extra.studioSources!["個人口上/001 Reimu [霊夢]/third.ERB"] = Buffer.from(first).toString("base64");
      expect(() => checkedStudioKojoIndex(extra, root)).toThrow("未经声明");
      await writeFile(moved, first);
      const conflict = join(files, "M_KOJO_K1_99_second.ERB");
      await writeFile(conflict, first);
      await expect(publish()).rejects.toThrow("口上版本冲突");
      expect(await readIndex()).toEqual(changed);
      expect(() => checkedStudioKojoIndex(changed, join(root, "neighbour"))).toThrow("当前项目");
      const bad = structuredClone(changed);
      bad.variants[1]![1]!.files.push("個人口上/../../external.ERB");
      expect(() => checkedStudioKojoIndex(bad, root)).toThrow();
      const missing = structuredClone(changed);
      delete missing.variants[1]![1]!.commands["COM:301"]!.contentFingerprint;
      expect(() => checkedStudioKojoIndex(missing, root)).toThrow("版本信息");

      // Helper-only files are included solely through a signed, reachable
      // dependency. An unrelated legacy file was never copied into Studio.
      await rename(conflict, conflict + ".bak");
      const helper = join(files, "M_KOJO_K1_99_extra.ERB");
      await writeFile(helper, "\ufeff@M_KOJO_KOJO_STUDIO_EXTRA_K1\nRETURN 1\n@TEA_NOTE\nPRINTFORML 附记\nRETURN 1\n");
      await writeFile(moved, first.replace("GOTO KS_0", "CALL TEA_NOTE\nGOTO KS_0"));
      const linked = await publish();
      expect(Object.keys(linked.studioSources!)).toHaveLength(2);
      cache.replaceIndex(linked);
      await warm();
      expect(JSON.stringify(run().lines)).toContain("附记");
      await writeFile(helper, "@M_KOJO_KOJO_STUDIO_EXTRA_K1\n@TEA_NOTE\nCALL BROKEN");
      await expect(publish()).rejects.toThrow("unresolved CALL");
      cache = await openProject();
      expect(JSON.stringify(run().lines)).toContain("附记");
      cache.clearCache();
      await warm();
      expect(JSON.stringify(run().lines)).toContain("附记");
      expect(syncReads).toBe(0);
    } finally {
      if (dirname(root) === temp && root.startsWith(join(temp, "eratw-kojo-studio-"))) {
        await rm(root, { recursive: true, force: true });
      }
    }
  });

  it("updates the new-game roster despite the initial sleep state, while keeping an active night pinned", () => {
    const ui = {
      loading: false, dialogueQueue: [], pendingPrompt: null, pendingKojoChoice: null,
      state: { sleepSession: { startedAtTick: 0, requestedWakeMinute: 420, forced: false } },
    };
    for (const screen of ["title", "projectSelect", "newGameSetup", "residenceSelect", "kojoSelect", "newGameOptions"] as const) {
      expect(studioKojoReloadBusy(screen, ui)).toBe(false);
      expect(studioKojoReloadBusy(screen, { ...ui, pendingKojoChoice: {} })).toBe(true);
    }
    expect(studioKojoReloadBusy("mainGame", ui)).toBe(true);
    expect(studioKojoReloadBusy("nightSettlement", ui)).toBe(true);
  });

  it("pins outstanding readers, waiting prompts and settlement owners", () => {
    const ui = { loading: false, dialogueQueue: [], pendingPrompt: null, pendingKojoChoice: null, state: null };
    expect(studioKojoReloadBusy("mainGame", ui)).toBe(false);
    expect(studioKojoReloadBusy("mainGame", { ...ui, dialogueQueue: [{}] })).toBe(true);
    expect(studioKojoReloadBusy("mainGame", { ...ui, pendingKojoChoice: {} })).toBe(true);
    expect(studioKojoReloadBusy("mainGame", { ...ui, pendingPrompt: {} })).toBe(true);
    expect(studioKojoReloadBusy("nightSettlement", ui)).toBe(true);
    expect(studioKojoReloadBusy("danmakuBattle", ui)).toBe(true);
    expect(studioKojoReloadBusy("kojoUpdate", ui)).toBe(true);
    expect(sameStudioProject("F:\\Project\\", "f:/project")).toBe(true);
    expect(sameStudioProject("/game/Original", "/game/original")).toBe(false);
  });
});
