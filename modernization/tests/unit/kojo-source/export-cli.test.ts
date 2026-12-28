import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { buildPack, loadFile } from "../../../../web/app/creator/source/model.js";
import { makeRef } from "../../../../web/app/creator/source/edits.js";
import { decodeErb } from "../../../../web/app/creator/source/transport.js";

const REPO = path.resolve(fileURLToPath(new URL("../../../../", import.meta.url)));
const PACK = path.join(REPO, "eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/001 Reimu [霊夢]/灵梦-少女之梦");
const WEB = path.join(REPO, "web");
const TEST_ROOT = path.join(REPO, "user-mods");
function cli(args: string[]) {
  return spawnSync(process.execPath, [path.join(WEB, "node_modules/tsx/dist/cli.mjs"), "--tsconfig", path.join(WEB, "tsconfig.node.json"), path.join(REPO, "modernization/scripts/export-kojo-mod.ts"), PACK, ...args], { cwd: WEB, encoding: "utf8", timeout: 60000 });
}
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(item => item.isDirectory() ? files(path.join(dir, item.name)) : /\.erb$/i.test(item.name) ? [path.join(dir, item.name)] : []);
}

describe.skipIf(!existsSync(PACK))("真实口上 CLI 导出", () => {
  it("round-trips exported JSONL, preserves all other source bytes and blocks upstream output", () => {
    mkdirSync(TEST_ROOT, { recursive: true });
    const temp = mkdtempSync(path.join(TEST_ROOT, "s4-export-check-"));
    try {
      const sourceFiles = files(PACK);
      const source = sourceFiles.find(file => path.basename(file) === "M_KOJO_K1_2_日常系コマンド.ERB")!;
      const bytes = readFileSync(source);
      const decoded = decodeErb(new Uint8Array(bytes).buffer);
      const relative = `001 Reimu [霊夢]/灵梦-少女之梦/${path.relative(PACK, source).split(path.sep).join("/")}`;
      const loaded = loadFile(relative, decoded.text, decoded.encoding, bytes);
      const entry = buildPack([loaded]).entries.find(item => item.anchors.some(anchor => anchor.kind === "emit" && !anchor.inert && !anchor.opaque))!;
      const anchor = entry.anchors.find(item => item.kind === "emit" && !item.inert && !item.opaque)!;
      const record = { id: "cli-check", createdAt: "", kind: "replace-text", label: "验证改写", text: "今天也请多关照。", ref: makeRef(relative, entry.name, entry.anchors.indexOf(anchor), anchor, loaded.scanned) };
      const ledger = path.join(temp, "edits.jsonl");
      writeFileSync(ledger, `${JSON.stringify(record)}\n`, "utf8");
      const out = path.join(temp, "out");
      const result = cli(["--out", out, "--ledger", ledger]);
      expect(result.status, result.stderr).toBe(0);
      const exported = files(path.join(out, "ERB"));
      expect(exported).toHaveLength(sourceFiles.length);
      let changed = 0;
      for (const original of sourceFiles) {
        const rel = path.relative(PACK, original);
        const target = path.join(out, "ERB/口上・メッセージ関連/個人口上/001 Reimu [霊夢]/灵梦-少女之梦", rel);
        const originalBytes = readFileSync(original);
        const exportedBytes = readFileSync(target);
        if (!originalBytes.equals(exportedBytes)) {
          changed++;
          expect(original).toBe(source);
          expect(new TextDecoder(decoded.encoding).decode(exportedBytes)).toContain("今天也请多关照。");
        }
      }
      expect(changed).toBe(1);
      const roundtrip = cli(["--out", path.join(temp, "roundtrip"), "--ledger", path.join(out, "edits.jsonl")]);
      expect(roundtrip.status, roundtrip.stderr).toBe(0);
      expect(readFileSync(path.join(temp, "roundtrip/ERB/口上・メッセージ関連/個人口上", relative))).toEqual(readFileSync(path.join(out, "ERB/口上・メッセージ関連/個人口上", relative)));
      const blocked = cli(["--out", PACK]);
      expect(blocked.status).not.toBe(0);
      expect(blocked.stderr).toContain("输出目录不能");
      expect(readFileSync(source)).toEqual(bytes);
    } finally {
      const resolved = path.resolve(temp);
      if (!resolved.startsWith(path.resolve(TEST_ROOT) + path.sep)) throw new Error("测试清理目标越界");
      rmSync(resolved, { recursive: true, force: true });
    }
  }, 60000);
});
