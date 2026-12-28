import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import fs from "node:fs";
import type { ServerResponse } from "node:http";

const REPO = path.resolve(__dirname, "..");

/** The anchor/source layer is pure TypeScript (string in, string out), so the
 *  browser can run it directly. Only file *reading* needs a transport. */
const KOJO_SOURCE = path.join(REPO, "modernization/importer/kojo-source/index.ts");
if (!fs.existsSync(KOJO_SOURCE)) {
  throw new Error(`kojo-studio: missing ${KOJO_SOURCE}. Run from the repo root.`);
}

// ---------------------------------------------------------------------------
// Read-only dev API. Nothing is copied or written; the middleware only reads
// upstream ERB so the tool can open a real kojo project without a build step.
//   GET /api/kojo/catalog → { sources, characters }
//   GET /api/kojo/file?rel=<path relative to the source root> → raw bytes
// ---------------------------------------------------------------------------
const KOJO_ROOT = path.join(REPO, "eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上");
const ERB_EXTENSIONS = new Set([".erb", ".erh", ".erhex"]);
const CHARACTER_DIR = /^(\d+)\s+(.+?)(?:\s*\[(.+)\])?$/;

interface SourceDescriptor { id: string; label: string; root: string; available: boolean }

function listSources(): SourceDescriptor[] {
  return [
    {
      id: "upstream",
      label: "上游 個人口上",
      root: KOJO_ROOT,
      available: fs.existsSync(KOJO_ROOT),
    },
  ];
}

function resolveInside(root: string, relative: string): string | null {
  const resolved = path.resolve(root, relative);
  const normalizedRoot = path.resolve(root);
  if (resolved !== normalizedRoot && !resolved.startsWith(normalizedRoot + path.sep)) return null;
  return resolved;
}

/** Character directory → editions → ERB file paths (relative to the source root). */
function listCharacters(root: string) {
  const characters = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const parsed = CHARACTER_DIR.exec(entry.name);
    const characterDir = path.join(root, entry.name);
    const editions = collectEditions(root, characterDir);
    characters.push({
      dir: entry.name,
      id: parsed ? Number(parsed[1]) : null,
      enName: parsed?.[2]?.trim() ?? entry.name,
      jpName: parsed?.[3]?.trim() ?? "",
      editions,
    });
  }
  return characters.sort((a, b) => (a.id ?? 1e9) - (b.id ?? 1e9));
}

/** One edition = one ERB sub-tree below the character directory.
 *  Paths are relative to the *source root* so the file endpoint and the editor
 *  agree on the same key (and it mirrors the upstream layout for exports). */
function collectEditions(root: string, characterDir: string) {
  const byEdition = new Map<string, string[]>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!ERB_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      const rel = path.relative(characterDir, full);
      const segments = rel.split(path.sep);
      // files sitting directly in the character dir form their own edition
      const edition = segments.length > 1 ? segments[0]! : "";
      byEdition.set(edition, [...(byEdition.get(edition) ?? []), path.relative(root, full).split(path.sep).join("/")]);
    }
  };
  walk(characterDir);
  return [...byEdition.entries()]
    .sort((a, b) => (a[0] === "" ? -1 : b[0] === "" ? 1 : a[0].localeCompare(b[0])))
    .map(([name, files]) => ({ name: name || "直接放在角色目录", files: files.sort() }));
}

function kojoDevApi(): Plugin {
  return {
    name: "kojo-studio-dev-api",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = request.url ?? "";
        if (!url.startsWith("/api/kojo/")) { next(); return; }

        const send = (status: number, body: string, type = "application/json; charset=utf-8") => {
          response.statusCode = status;
          response.setHeader("Content-Type", type);
          response.setHeader("Cache-Control", "no-store");
          response.end(body);
        };

        try {
          const sources = listSources();
          if (url.startsWith("/api/kojo/catalog")) {
            const requested = new URL(url, "http://localhost").searchParams.get("source") ?? "upstream";
            const source = sources.find(item => item.id === requested) ?? sources[0]!;
            if (!source.available) { send(200, JSON.stringify({ sources, characters: [] })); return; }
            send(200, JSON.stringify({ sources, characters: listCharacters(source.root) }));
            return;
          }
          if (url.startsWith("/api/kojo/file")) {
            const params = new URL(url, "http://localhost").searchParams;
            const requested = params.get("source") ?? "upstream";
            const source = sources.find(item => item.id === requested) ?? sources[0]!;
            const rel = params.get("rel");
            if (!rel) { send(400, JSON.stringify({ error: "missing rel" })); return; }
            if (!source.available) { send(404, JSON.stringify({ error: "source unavailable" })); return; }
            const resolved = resolveInside(source.root, rel);
            if (!resolved) { send(403, JSON.stringify({ error: "path outside source root" })); return; }
            if (!ERB_EXTENSIONS.has(path.extname(resolved).toLowerCase())) { send(403, JSON.stringify({ error: "not an ERB file" })); return; }
            const bytes = fs.readFileSync(resolved);
            response.statusCode = 200;
            response.setHeader("Content-Type", "application/octet-stream");
            response.setHeader("Cache-Control", "no-store");
            (response as ServerResponse).end(bytes);
            return;
          }
          send(404, JSON.stringify({ error: "unknown endpoint" }));
        } catch (error) {
          send(500, JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), kojoDevApi()],
  base: "./",
  resolve: {
    alias: { "#kojo-source": KOJO_SOURCE },
  },
  server: { port: 1430, strictPort: true, host: "127.0.0.1" },
  build: { target: "es2022", outDir: "dist-kojo-studio", rollupOptions: { input: "kojo-studio.html" } },
});
