/**
 * Export a kojo pack into an independent mod directory.
 *
 * Runs the *same* export path as the browser tool (`web/app/creator/source/export.ts`),
 * so what an author gets from the UI and from the command line is identical.
 *
 *   export-kojo-mod "<...>/001 Reimu [霊夢]/灵梦-少女之梦" [--out <dir>] [--ledger <file.json>]
 *
 * The target directory is one edition (i.e. one pack). Its parent is treated as
 * the character directory, so the mirrored paths keep the upstream shape:
 *   ERB/<角色目录>/<版本目录>/<...>.ERB
 *
 * Upstream is only read. Output goes to user-mods/ by default.
 *
 * Run: cd web && npx tsx --tsconfig tsconfig.node.json ../modernization/scripts/export-kojo-mod.ts <packDir>
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPack, loadFile, type LoadedFile } from "../../web/app/creator/source/model.js";
import { buildModPackage, type ModPackage } from "../../web/app/creator/source/export.js";
import { parseLedger, type EditRecord } from "../../web/app/creator/source/edits.js";
import { decodeErb } from "../../web/app/creator/source/transport.js";

const REPO = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));
const ERB = /\.(erb|erh|erhex)$/i;

async function collect(dir: string, out: string[] = []): Promise<string[]> {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await collect(full, out);
    else if (ERB.test(entry.name)) out.push(full);
  }
  return out;
}

/** Read `--flag value` without confusing a missing flag for the positional arg. */
function flagValue(args: readonly string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  const value = args[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const packDir = args.find(arg => !arg.startsWith("--"));
  if (!packDir) {
    console.error("用法: export-kojo-mod <packDir> [--out <dir>] [--ledger <file.json>]");
    process.exitCode = 1;
    return;
  }
  const outArg = flagValue(args, "--out");
  const ledgerArg = flagValue(args, "--ledger");
  const absolutePack = path.resolve(packDir);
  const characterDir = path.basename(path.dirname(absolutePack));
  const editionName = path.basename(absolutePack);

  const records: EditRecord[] = ledgerArg
    ? parseLedger(await fs.readFile(path.resolve(ledgerArg), "utf8"))
    : [];

  const files = (await collect(absolutePack)).sort();
  const loaded: LoadedFile[] = [];
  for (const absolute of files) {
    const buffer = await fs.readFile(absolute);
    const { text, encoding } = decodeErb(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer);
    const relative = path.relative(absolutePack, absolute).split(path.sep).join("/");
    loaded.push(loadFile(`${characterDir}/${editionName}/${relative}`, text, encoding, new Uint8Array(buffer)));
  }

  const pack = buildPack(loaded);
  const mod = buildModPackage(pack, records, { characterDir, editionName, origin: `CLI · ${path.relative(REPO, absolutePack)}` });
  const destination = path.resolve(outArg ?? path.join(REPO, "user-mods/kojo", mod.slug));
  const upstream = path.join(REPO, "eratw-sub-modding-main");
  for (const protectedRoot of [upstream, absolutePack]) {
    const rel = path.relative(protectedRoot, destination);
    if (!rel || !rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel)) throw new Error("输出目录不能位于上游或输入包内");
  }

  await writePackage(destination, mod);

  console.log(`pack: ${characterDir} / ${editionName}`);
  console.log(`K${pack.identity.characterNum ?? "?"} · 版本 ${pack.identity.variant ?? "（覆盖默认版本）"} · 签名 ${pack.identity.signature ?? "未推断"}`);
  console.log(`文件 ${mod.summary.fileCount} · 函数 ${pack.entries.length} · 编辑 ${mod.summary.editCount}（涉及 ${mod.summary.editedFiles} 个文件）`);
  for (const note of pack.identity.notes) console.log(`  提示: ${note}`);
  for (const item of mod.summary.stale) console.log(`  失效编辑: ${item.label} — ${item.reason}`);
  console.log(`已写入 ${path.relative(REPO, destination)}`);
}

async function writePackage(destination: string, mod: ModPackage): Promise<void> {
  for (const entry of mod.files) {
    const target = path.join(destination, entry.path);
    if (!path.resolve(target).startsWith(path.resolve(destination) + path.sep)) throw new Error(`写到了包外: ${entry.path}`);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, entry.content);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
