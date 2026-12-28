import { useEffect, useMemo, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { useManifestStore } from "../state/manifest-store";
import { useProjectStore } from "../state/project-store";

/**
 * Phase 2.2 Resource Preview.
 *
 * Two inner tabs (资源 / 插件字典) backed by the two new JSON manifests
 * produced by `pnpm build-manifests`. Manifest data is fetched once on
 * mount (or when projectRoot changes) and cached in `useManifestStore`.
 *
 * 资源 tab: walks every `<sprites>` file under resources/, shows its
 * entries (still + animation) with the src/param columns. Clicking a src
 * renders the underlying image in a side panel. Images are loaded via
 * Tauri `asset://` protocol — the renderer asks Rust to register the
 * project's `resources/` directory in the asset scope at project pick
 * time (see `project-store.ts` → `addAssetScope`).
 *
 * 插件字典 tab: walks the 3 known plugin dict files and shows their
 * entries in a schema-specific shape.
 *
 * Phase 2.2 deliberately does NOT do spritesheet cutting (Canvas / <img
 * clip>) or animation playback — we just show the whole image and the
 * raw `param` numbers. Those are 2.3+ work.
 */

type TabKey = "resources" | "plugin-dicts";

// ---------- typed shapes (mirror of modernization/importer/xml types) -----

interface SpriteStill {
  shape: "i";
  name: string;
  src: string;
  param: number[];
}
interface SpriteAnime {
  shape: "a";
  name: string;
  width: number;
  height: number;
  frames: Array<{ src: string; param: number[] }>;
}
type SpriteEntry = SpriteStill | SpriteAnime;

interface ResourceFile {
  fileName: string;
  folder: string;
  kind: "sprites";
  entries: SpriteEntry[];
}

interface ResourcesManifest {
  generatedAt: string;
  projectRoot: string;
  resourcesDir: string;
  fileCount: number;
  entryCount: number;
  files: ResourceFile[];
}

type PluginDictEntry =
  | { id: number; name?: string; fields: Record<string, string> }
  | { key: string; value: string };

interface PluginDictFile {
  fileName: string;
  schema: "bbas_dataset" | "tw_taste_chs";
  entryCount: number;
  entries: PluginDictEntry[];
}

interface PluginDictsManifest {
  generatedAt: string;
  projectRoot: string;
  pluginsDir: string;
  dicts: PluginDictFile[];
}

// ---------- main component ------------------------------------------------

export default function ResourcePreview() {
  const { lastPath } = useProjectStore();
  const { resources, pluginDicts, loading, error, loadAll } = useManifestStore();
  const [activeTab, setActiveTab] = useState<TabKey>("resources");

  useEffect(() => {
    if (lastPath) loadAll(lastPath);
  }, [lastPath, loadAll]);

  if (!lastPath) {
    return (
      <section>
        <h2>资源预览</h2>
        <p className="muted">
          尚未选择项目。请先在"项目"标签里选择 eraTW 项目根目录。
        </p>
      </section>
    );
  }

  return (
    <section>
      <h2>资源预览</h2>
      <p className="muted">
        项目根：<code>{lastPath}</code>
      </p>

      <div className="tab-bar" role="tablist">
        <button
          role="tab"
          aria-selected={activeTab === "resources"}
          className={activeTab === "resources" ? "active" : ""}
          onClick={() => setActiveTab("resources")}
        >
          资源 (
          {resources?.data != null
            ? (resources.data as ResourcesManifest).fileCount
            : "…"}
          )
        </button>
        <button
          role="tab"
          aria-selected={activeTab === "plugin-dicts"}
          className={activeTab === "plugin-dicts" ? "active" : ""}
          onClick={() => setActiveTab("plugin-dicts")}
        >
          插件字典 (
          {pluginDicts?.data != null
            ? (pluginDicts.data as PluginDictsManifest).dicts.length
            : "…"}
          )
        </button>
      </div>

      {loading && <p className="muted">加载中…</p>}
      {error && (
        <div className="error-banner">
          <strong>加载失败：</strong>
          <pre style={{ whiteSpace: "pre-wrap", margin: "8px 0 0" }}>{error}</pre>
          <p className="muted" style={{ marginTop: 8 }}>
            提示：先在 <code>web/</code> 下跑一次
            <code> pnpm build-manifests -- --project-root &lt;eraTW 根&gt;</code>
            ，并确认 Tauri asset protocol 已对该项目放行。
          </p>
        </div>
      )}

      {activeTab === "resources" && resources && (
        <ResourcesPane data={resources.data as ResourcesManifest} />
      )}
      {activeTab === "plugin-dicts" && pluginDicts && (
        <PluginDictsPane data={pluginDicts.data as PluginDictsManifest} />
      )}
    </section>
  );
}

// ---------- 资源 pane ----------------------------------------------------

function ResourcesPane({ data }: { data: ResourcesManifest }) {
  // Group files by folder for the collapsible list.
  const byFolder = useMemo(() => {
    const m = new Map<string, ResourceFile[]>();
    for (const f of data.files) {
      const key = f.folder || "(root)";
      if (!m.has(key)) m.set(key, []);
      m.get(key)!.push(f);
    }
    return m;
  }, [data.files]);

  const [selectedSrc, setSelectedSrc] = useState<string | null>(null);
  const selectedAbs = useMemo(() => {
    if (!selectedSrc) return null;
    // Windows paths use backslashes; convertFileSrc accepts forward slashes.
    return `${data.resourcesDir.replace(/\\/g, "/")}/${selectedSrc}`.replace(
      /\/+/g,
      "/",
    );
  }, [selectedSrc, data.resourcesDir]);

  return (
    <>
      <p className="muted">
        源：<code>{data.resourcesDir}</code> ·{" "}
        <strong>{data.fileCount}</strong> 个 XML ·{" "}
        <strong>{data.entryCount}</strong> 条 sprite entry · 生成时间：
        <code>{data.generatedAt}</code>
      </p>

      <div className="resource-layout">
        <div className="resource-list">
          {[...byFolder.entries()].map(([folder, files]) => (
            <details key={folder} open={byFolder.size <= 3}>
              <summary>
                <strong>{folder}</strong>{" "}
                <span className="muted">({files.length} 个文件)</span>
              </summary>
              {files.map((f) => (
                <FileEntries
                  key={f.fileName}
                  file={f}
                  resourcesDir={data.resourcesDir}
                  onSelectSrc={setSelectedSrc}
                />
              ))}
            </details>
          ))}
        </div>

        <aside className="resource-preview">
          <h3>原图预览</h3>
          {selectedAbs ? (
            <>
              <p className="muted mono" style={{ wordBreak: "break-all" }}>
                {selectedSrc}
              </p>
              <img
                src={convertFileSrc(selectedAbs)}
                alt={selectedSrc ?? ""}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = "none";
                }}
                style={{ maxWidth: "100%", maxHeight: 480, display: "block" }}
              />
              <p className="muted" style={{ marginTop: 8, fontSize: 12 }}>
                注：2.2 只显示 <code>src</code> 指向的整张图。Spritesheet 切割
                留给后续阶段。
              </p>
            </>
          ) : (
            <p className="muted">点 src 列里的链接即可在此预览原图。</p>
          )}
        </aside>
      </div>
    </>
  );
}

function FileEntries({
  file,
  resourcesDir,
  onSelectSrc,
}: {
  file: ResourceFile;
  resourcesDir: string;
  onSelectSrc: (src: string) => void;
}) {
  return (
    <details key={file.fileName} open>
      <summary>
        <code>{file.fileName}</code>{" "}
        <span className="muted">({file.entries.length} entries)</span>
      </summary>
      <table className="manifest-table">
        <thead>
          <tr>
            <th>shape</th>
            <th>name</th>
            <th>src</th>
            <th>param</th>
          </tr>
        </thead>
        <tbody>
          {file.entries.map((e, i) => {
            if (e.shape === "i") {
              return (
                <tr key={`${e.name}-${i}`}>
                  <td className="mono">i</td>
                  <td>{e.name}</td>
                  <td>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => onSelectSrc(e.src)}
                      title={`${resourcesDir}\\${e.src}`}
                    >
                      {e.src}
                    </button>
                  </td>
                  <td className="mono">[{e.param.join(", ")}]</td>
                </tr>
              );
            }
            // anime
            return (
              <tr key={`${e.name}-${i}`}>
                <td className="mono">a</td>
                <td>
                  {e.name}{" "}
                  <span className="muted">
                    ({e.width}×{e.height}, {e.frames.length} frames)
                  </span>
                </td>
                <td>
                  {e.frames.map((f, fi) => (
                    <button
                      key={fi}
                      type="button"
                      className="link-button"
                      onClick={() => onSelectSrc(f.src)}
                      style={{ display: "block", textAlign: "left" }}
                    >
                      {fi}: {f.src}
                    </button>
                  ))}
                </td>
                <td>
                  {e.frames.map((f, fi) => (
                    <span key={fi} className="mono" style={{ display: "block" }}>
                      [{f.param.join(", ")}]
                    </span>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}

// ---------- 插件字典 pane ------------------------------------------------

function PluginDictsPane({ data }: { data: PluginDictsManifest }) {
  return (
    <>
      <p className="muted">
        源：<code>{data.pluginsDir}</code> ·{" "}
        <strong>{data.dicts.length}</strong> 个字典文件 · 生成时间：
        <code>{data.generatedAt}</code>
      </p>
      {data.dicts.map((d) => (
        <details key={d.fileName} open>
          <summary>
            <code>{d.fileName}</code>{" "}
            <span className="muted">
              (schema: {d.schema}, {d.entryCount} entries)
            </span>
          </summary>
          {d.schema === "bbas_dataset" ? (
            <BbasDictTable dict={d} />
          ) : (
            <TasteChsDictTable dict={d} />
          )}
        </details>
      ))}
    </>
  );
}

function BbasDictTable({ dict }: { dict: PluginDictFile }) {
  // Compute the union of all `fields` keys across entries (preserves first
  // encounter order, matching the JSON manifest's shape).
  const fieldKeys = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const e of dict.entries) {
      if ("id" in e) {
        for (const k of Object.keys(e.fields)) {
          if (!seen.has(k)) {
            seen.add(k);
            out.push(k);
          }
        }
      }
    }
    return out;
  }, [dict]);

  return (
    <table className="manifest-table">
      <thead>
        <tr>
          <th>id</th>
          <th>name</th>
          {fieldKeys.map((k) => (
            <th key={k}>{k}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {dict.entries.map((e, i) => {
          if (!("id" in e)) return null;
          return (
            <tr key={`${e.id}-${i}`}>
              <td className="mono">{e.id}</td>
              <td>{e.name ?? "—"}</td>
              {fieldKeys.map((k) => (
                <td key={k} className="mono">
                  {e.fields[k] ?? ""}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function TasteChsDictTable({ dict }: { dict: PluginDictFile }) {
  return (
    <table className="manifest-table">
      <thead>
        <tr>
          <th>k</th>
          <th>v</th>
        </tr>
      </thead>
      <tbody>
        {dict.entries.map((e, i) => {
          if (!("key" in e)) return null;
          return (
            <tr key={`${e.key}-${i}`}>
              <td className="mono">{e.key}</td>
              <td className="mono">{e.value}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
