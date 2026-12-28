/**
 * How the tool reads upstream ERB.
 *
 * The source-structure layer is pure (string in, string out), so only reading
 * needs a transport:
 *   - dev server  → read-only middleware (`/api/kojo/*`)
 *   - any browser → folder picker (`<input type="file" webkitdirectory>`)
 * A packaged Tauri build can add a third implementation without touching the
 * editor, because everything downstream consumes this interface only.
 */

export interface KojoCharacterInfo {
  dir: string;
  id: number | null;
  enName: string;
  jpName: string;
  editions: Array<{ name: string; files: string[] }>;
}

export interface KojoCatalog {
  transport: "dev-api" | "folder";
  /** Human label of where the data came from, shown in the header. */
  origin: string;
  characters: KojoCharacterInfo[];
}

export interface KojoTransport {
  readonly kind: KojoCatalog["transport"];
  catalog(): Promise<KojoCatalog>;
  /** Raw bytes; the caller decodes so the same code works for all transports. */
  read(file: string): Promise<ArrayBuffer>;
}

const ERB = /\.(erb|erh|erhex)$/i;
const CHARACTER_DIR = /^(\d+)\s+(.+?)(?:\s*\[(.+)\])?$/;

export function createDevApiTransport(source = "upstream"): KojoTransport {
  const query = `source=${encodeURIComponent(source)}`;
  return {
    kind: "dev-api",
    async catalog() {
      const response = await fetch(`/api/kojo/catalog?${query}`);
      if (!response.ok) throw new Error(`无法读取项目：${response.status} ${response.statusText}`);
      const body = await response.json() as { sources?: Array<{ id: string; label: string; available: boolean }>; characters?: KojoCharacterInfo[] };
      const label = body.sources?.find(item => item.id === source)?.label ?? source;
      if (!body.sources?.find(item => item.id === source)?.available) {
        throw new Error(`来源「${label}」不可用：开发服务器找不到该目录。`);
      }
      return { transport: "dev-api", origin: label, characters: body.characters ?? [] };
    },
    async read(file) {
      const response = await fetch(`/api/kojo/file?${query}&rel=${encodeURIComponent(file)}`);
      if (!response.ok) throw new Error(`无法读取 ${file}：${response.status}`);
      return response.arrayBuffer();
    },
  };
}

/** One file with its path relative to the drop/pick root. */
export interface SourceFileEntry {
  path: string;
  file: File;
}

/** Build a transport over an in-memory file set (folder picker or drag-drop). */
export function createFileSetTransport(entries: readonly SourceFileEntry[], rootName: string): KojoTransport {
  const byPath = new Map<string, File>();
  for (const entry of entries) if (ERB.test(entry.path)) {
    const relative = entry.path.replace(/\\/g, "/");
    if (relative.split("/").some(part => !part || part === "." || part === ".." || part.includes(":"))) throw new Error("文件路径无效");
    byPath.set(`${rootName}/${relative}`, entry.file);
  }
  if (!byPath.size) throw new Error("这个目录里没有 .ERB 文件。");

  return {
    kind: "folder",
    async catalog() {
      const directories = new Map<string, string[]>();
      for (const path of byPath.keys()) {
        const local = path.slice(rootName.length + 1);
        const head = local.includes("/") ? local.split("/")[0]! : "";
        directories.set(head, [...(directories.get(head) ?? []), path]);
      }
      const editions = [...directories.entries()]
        .sort((a, b) => (a[0] === "" ? -1 : b[0] === "" ? 1 : a[0].localeCompare(b[0])))
        .map(([name, list]) => ({ name: name || "直接放在角色目录", files: list.sort() }));
      const parsed = CHARACTER_DIR.exec(rootName);
      return {
        transport: "folder",
        origin: rootName,
        characters: [{
          dir: rootName,
          id: parsed ? Number(parsed[1]) : null,
          enName: parsed?.[2]?.trim() ?? rootName,
          jpName: parsed?.[3]?.trim() ?? "",
          editions,
        }],
      };
    },
    async read(file) {
      const entry = byPath.get(file);
      if (!entry) throw new Error(`本地目录里没有 ${file}`);
      return entry.arrayBuffer();
    },
  };
}

/** Fallback for a plain browser build: the user picks a character folder. */
export function createFolderTransport(files: readonly File[]): KojoTransport {
  const entries: SourceFileEntry[] = [];
  let rootName = "本地目录";
  for (const file of files) {
    const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const segments = relative.split("/");
    if (segments.length > 1) rootName = segments[0]!;
    entries.push({ path: segments.slice(1).join("/") || file.name, file });
  }
  return createFileSetTransport(entries, rootName);
}

/** Recursively read a dropped directory entry, preserving relative paths. */
async function readEntry(entry: FileSystemEntry, prefix: string, out: SourceFileEntry[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    out.push({ path: `${prefix}${entry.name}`, file });
    return;
  }
  if (!entry.isDirectory) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // readEntries() returns batches, so keep calling until it yields nothing.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) return;
    for (const child of batch) await readEntry(child, `${prefix}${entry.name}/`, out);
  }
}

export interface DroppedSource {
  transport: KojoTransport;
  rootName: string;
  fileCount: number;
}

/** Drag-and-drop a kojo folder (or individual .ERB files) from the desktop. */
export async function collectDropped(dataTransfer: DataTransfer): Promise<DroppedSource> {
  const items = Array.from(dataTransfer.items ?? []);
  const roots = items
    .map(item => (typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null))
    .filter((entry): entry is FileSystemEntry => Boolean(entry));

  const entries: SourceFileEntry[] = [];
  if (roots.length) {
    for (const root of roots) await readEntry(root, "", entries);
  } else {
    for (const file of Array.from(dataTransfer.files ?? [])) entries.push({ path: file.name, file });
  }
  if (!entries.length) throw new Error("没有读到任何文件。");

  // Single top-level folder → that folder is the character directory.
  const firstSegment = entries[0]!.path.split("/")[0]!;
  const sharedRoot = entries.every(entry => entry.path.startsWith(`${firstSegment}/`)) ? firstSegment : "";
  const files = sharedRoot
    ? entries.map(entry => ({ ...entry, path: entry.path.slice(sharedRoot.length + 1) }))
    : entries;
  return {
    transport: createFileSetTransport(files, sharedRoot || "拖入的口上文件"),
    rootName: sharedRoot || "拖入的口上文件",
    fileCount: files.filter(entry => ERB.test(entry.path)).length,
  };
}

const ENCODINGS = ["utf-8", "shift_jis", "gb18030"] as const;

/** Decode with the first encoding that survives a fatal decode; keep any BOM
 *  so an untouched re-encode stays byte-identical. */
export function decodeErb(buffer: ArrayBuffer, hint?: string): { text: string; encoding: string } {
  if (hint && !(ENCODINGS as readonly string[]).includes(hint)) throw new Error("不支持这个源码编码");
  for (const encoding of hint ? [hint] : ENCODINGS) {
    try {
      return { text: new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(buffer), encoding };
    } catch { /* try the next encoding */ }
  }
  throw new Error("无法无损解码这个文件，请确认它的编码（UTF-8、CP932 或 GB18030）。");
}
