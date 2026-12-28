/**
 * Pack export.
 *
 * Because the source text is the single source of truth, a "complete kojo
 * export" needs no ERB generation: mirror every file of the pack and apply the
 * ledger on top. An empty ledger is a legitimate export (a copy of the original
 * pack that can then be edited), which is exactly what an author wanting to
 * fork a character's kojo needs.
 */
import { replayPack, type EditRecord } from "./edits.js";
import type { KojoPack } from "./model.js";
import { createZip, type ZipEntry } from "./zip.js";
import { encodeErb } from "./encoding.js";

export const MOD_ROOT = "user-mods/kojo";

export interface ModPackage {
  /** Directory name under `user-mods/kojo/`. */
  slug: string;
  files: ZipEntry[];
  modJson: string;
  readme: string;
  summary: {
    fileCount: number;
    editedFiles: number;
    editCount: number;
    stale: Array<{ label: string; reason: string }>;
  };
}

function slugify(text: string): string {
  return text
    .replace(/[\\/:*?"<>|]/g, "")
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}-]+/gu, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "pack";
}

const INSTALL_HEADER = [
  "安装方法",
  "  1. 关闭游戏。",
  "  2. 备份游戏目录下的 ERB/ 文件夹（或至少备份本次会覆盖的文件）。",
  "  3. 把本包 ERB/ 里的内容覆盖到游戏目录的 ERB/ 下（目录结构一致，直接合并即可）。",
  "  4. 启动游戏检查。出问题就用第 2 步的备份还原。",
  "",
  "注意",
  "  - 本包是「原版口上的一份镜像 + 你的修改」，未修改的字节与上游完全一致。",
  "  - 上游目录（eratw-sub-modding-main/）全程只读，本工具从未写入过它。",
  "  - edits.jsonl 记录每一次编辑，删除某个文件并还原备份即可回退。",
  "",
];

export function buildModPackage(
  pack: KojoPack,
  records: readonly EditRecord[],
  options: { characterDir: string; editionName: string; origin: string },
): ModPackage {
  const patched = replayPack(pack.files, records);
  const stale = [...patched.values()].flatMap(item => item.stale.map(entry => ({ label: entry.record.label, reason: entry.reason })));
  // A record whose file is not in this pack would otherwise be silently
  // dropped by the replay; surface it instead.
  const known = new Set(pack.files.map(file => file.file));
  for (const record of records) {
    if (!known.has(record.ref.file)) stale.push({ label: record.label, reason: `编辑指向的文件不在这个包里：${record.ref.file}` });
  }
  if (stale.length) throw new Error(`导出已停止：${stale.length} 条编辑失效。${stale[0]!.label}：${stale[0]!.reason}`);

  const entries: ZipEntry[] = [];
  const fileList: Array<{ source: string; encoding: string; lines: number; edited: boolean }> = [];
  for (const file of pack.files) {
    const result = patched.get(file.file)!;
    const edited = result.text !== file.scanned.lines.map(line => `${line.text}${line.eol}`).join("");
    const relative = file.file.replace(/\\/g, "/");
    if (relative.startsWith("/") || relative.split("/").some(part => !part || part === "." || part === ".." || part.includes(":"))) throw new Error("文件路径不能指向包外");
    const characterDir = options.characterDir;
    const edition = options.editionName === "直接放在角色目录" ? "" : options.editionName;
    for (const part of [characterDir, edition]) {
      if (part && (/[\\/:]/.test(part) || part === "." || part === "..")) throw new Error("角色或版本目录名无效");
    }
    const suffix = edition && !relative.startsWith(`${edition}/`) ? `${edition}/${relative}` : relative;
    const installPath = relative.startsWith(`${characterDir}/`) ? relative : `${characterDir}/${suffix}`;
    entries.push({ path: `ERB/口上・メッセージ関連/個人口上/${installPath}`, content: result.bytes ?? (file.encoding === "utf-8" ? result.text : encodeErb(result.text, file.encoding)) });
    fileList.push({ source: file.file, encoding: file.encoding, lines: file.scanned.lines.length, edited });
  }

  const identity = pack.identity;
  const slug = `${identity.characterNum ?? "unknown"}-${slugify(options.characterDir)}${options.editionName ? `/${slugify(options.editionName)}` : ""}`;
  const modJson = `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    engine: "kojo-source",
    origin: options.origin,
    character: options.characterDir,
    edition: options.editionName,
    identity,
    counts: { files: pack.files.length, entries: pack.entries.length, edits: records.length },
    files: fileList,
    edits: records.map(record => ({ id: record.id, kind: record.kind, ref: record.ref, label: record.label, createdAt: record.createdAt })),
  }, null, 2)}\n`;

  const editedFiles = fileList.filter(item => item.edited);
  const readme = [
    `${options.characterDir}${options.editionName ? ` / ${options.editionName}` : ""}`,
    `K${identity.characterNum ?? "?"} · 版本 ${identity.variant ?? "（覆盖默认版本）"} · 签名 ${identity.signature ?? "未推断"}`,
    `${pack.files.length} 个文件 · ${pack.entries.length} 个函数 · ${records.length} 条编辑（涉及 ${editedFiles.length} 个文件）`,
    "",
    ...INSTALL_HEADER,
    "本次改动的文件",
    ...(editedFiles.length ? editedFiles.map(item => `  - ${item.source}`) : ["  （无：这是一份未修改的镜像）"]),
    "",
    ...(identity.notes.length ? ["导出提示", ...identity.notes.map(note => `  - ${note}`), ""] : []),
    ...(stale.length ? ["失效的编辑（未写入）", ...stale.map(item => `  - ${item.label}：${item.reason}`), ""] : []),
  ].join("\n");

  entries.push({ path: "mod.json", content: modJson });
  entries.push({ path: "README.txt", content: readme });
  entries.push({ path: "edits.jsonl", content: records.map(record => JSON.stringify(record)).join("\n") + (records.length ? "\n" : "") });

  return {
    slug,
    files: entries,
    modJson,
    readme,
    summary: { fileCount: pack.files.length, editedFiles: editedFiles.length, editCount: records.length, stale },
  };
}

export function packageArchive(mod: ModPackage): Uint8Array {
  return createZip(mod.files);
}

export function archiveName(mod: ModPackage): string {
  return `${mod.slug.replace(/\//g, "_")}-kojo-mod.zip`;
}
