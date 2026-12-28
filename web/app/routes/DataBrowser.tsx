import { useEffect, useState } from "react";
import { useManifestStore } from "../state/manifest-store";
import { useProjectStore } from "../state/project-store";

/**
 * Phase 2.1+2.3+2.3-kojo Data Browser.
 *
 * Six inner tabs backed by the JSON manifests produced by
 * `pnpm build-manifests`:
 *   - Variable Sizes / Characters / Flags  (Phase 2.1)
 *   - Functions / Commands                  (Phase 2.3)
 *   - 口上 (kojos + event-messages)         (Phase 2.3-kojo)
 *
 * Manifest data is fetched once on mount (or when projectRoot changes) and
 * cached in `useManifestStore` — flipping tabs is instant after that.
 *
 * No virtualization, search, or filtering yet — Phase 2.3-kojo keeps the
 * slice small. The kojo tab has two views (by chara / by topic) toggled
 * by a button group; the underlying data is the same `kojos.json`.
 */

type TabKey =
  | "variable-sizes"
  | "characters"
  | "flags"
  | "functions"
  | "commands"
  | "kojos";

// ---------- typed shapes (mirror of modernization/importer types) ---------

interface VariableSizesManifest {
  generatedAt: string;
  source: string;
  count: number;
  entries: Array<{ name: string; size: number }>;
}

interface CharactersManifest {
  generatedAt: string;
  source: string;
  count: number;
  entries: Array<{
    fileName: string;
    id: number;
    fields: Record<string, string>;
  }>;
}

interface FlagsManifest {
  generatedAt: string;
  source: string;
  files: Array<{
    fileName: string;
    headerComment: string;
    entries: Array<{ id: number; names: string[] }>;
  }>;
}

interface FunctionsManifest {
  generatedAt: string;
  projectRoot: string;
  erbDir: string;
  excludedDirs: string[];
  fileCount: number;
  functionCount: number;
  files: Array<{
    relPath: string;
    dir: string;
    functions: Array<{ name: string; line: number; signature: string }>;
  }>;
}

interface CommandsManifest {
  generatedAt: string;
  projectRoot: string;
  commandDir: string;
  commandCount: number;
  helperCount: number;
  commands: Array<{
    commandNo: number;
    kind: "COMF" | "SCOMF" | "IRAI" | "IRAI_IPPAN" | "IRAI_KOYU";
    displayName: string;
    fileName: string;
    relPath: string;
    category: string;
  }>;
  helpers: Array<{
    relPath: string;
    kind: "USERCOM" | "COMORDER" | "COMABLE" | "OTHER";
  }>;
}

interface KojosManifest {
  generatedAt: string;
  projectRoot: string;
  kojoDir: string;
  charaCount: number;
  variantCount: number;
  fileCount: number;
  atLineTotal: number;
  charas: Array<{
    chara: {
      charaNum: number;
      charaName: string;
      charaJpName: string | null;
      charaDirName: string;
    };
    variants: Array<{
      name: string;
      depth: number;
      variantCode: string | null;
      fileCount: number;
    }>;
    files: Array<{
      relPath: string;
      fileName: string;
      charaNum: number | null;
      variantCode: string | null;
      topic: string;
      isCanonical: boolean;
      sizeBytes: number;
      lineCount: number;
      atFuncCount: number;
    }>;
    otherErbFiles: string[];
    otherFiles: string[];
    atFuncCountTotal: number;
  }>;
  failures: Array<{ relPath: string; reason: string; detail: string }>;
}

interface EventMessagesManifest {
  generatedAt: string;
  projectRoot: string;
  kojoDir: string;
  fileCount: number;
  atFuncTotal: number;
  entries: Array<{
    relPath: string;
    fileName: string;
    category:
      | "DISPATCH"
      | "COMMON"
      | "EVENT_MESSAGE"
      | "EVENT_MESSAGE_COM"
      | "EVENT_MESSAGE_POSITION"
      | "IMAGE"
      | "UTILITY";
    atFuncCount: number;
    atFuncs: Array<{ name: string; line: number; signature: string }>;
  }>;
}

// ---------- main component ------------------------------------------------

export default function DataBrowser() {
  const { lastPath } = useProjectStore();
  const {
    variableSizes,
    characters,
    flags,
    functions,
    commands,
    kojos,
    eventMessages,
    loading,
    error,
    loadAll,
  } = useManifestStore();

  const [activeTab, setActiveTab] = useState<TabKey>("variable-sizes");

  useEffect(() => {
    if (lastPath) loadAll(lastPath);
  }, [lastPath, loadAll]);

  if (!lastPath) {
    return (
      <section>
        <h2>数据浏览</h2>
        <p className="muted">
          尚未选择项目。请先在"项目"标签里选择 eraTW 项目根目录。
        </p>
      </section>
    );
  }

  return (
    <section>
      <h2>数据浏览</h2>
      <p className="muted">
        项目根：<code>{lastPath}</code>
      </p>

      <div className="tab-bar" role="tablist">
        <button
          role="tab"
          aria-selected={activeTab === "variable-sizes"}
          className={activeTab === "variable-sizes" ? "active" : ""}
          onClick={() => setActiveTab("variable-sizes")}
        >
          变量尺寸 ({variableSizes?.data != null ? (variableSizes.data as VariableSizesManifest).count : "…"})
        </button>
        <button
          role="tab"
          aria-selected={activeTab === "characters"}
          className={activeTab === "characters" ? "active" : ""}
          onClick={() => setActiveTab("characters")}
        >
          角色 ({characters?.data != null ? (characters.data as CharactersManifest).count : "…"})
        </button>
        <button
          role="tab"
          aria-selected={activeTab === "flags"}
          className={activeTab === "flags" ? "active" : ""}
          onClick={() => setActiveTab("flags")}
        >
          Flag 文件 ({flags?.data != null ? (flags.data as FlagsManifest).files.length : "…"})
        </button>
        <button
          role="tab"
          aria-selected={activeTab === "functions"}
          className={activeTab === "functions" ? "active" : ""}
          onClick={() => setActiveTab("functions")}
        >
          函数 ({functions?.data != null ? (functions.data as FunctionsManifest).functionCount : "…"})
        </button>
        <button
          role="tab"
          aria-selected={activeTab === "commands"}
          className={activeTab === "commands" ? "active" : ""}
          onClick={() => setActiveTab("commands")}
        >
          命令 ({commands?.data != null ? (commands.data as CommandsManifest).commandCount : "…"})
        </button>
        <button
          role="tab"
          aria-selected={activeTab === "kojos"}
          className={activeTab === "kojos" ? "active" : ""}
          onClick={() => setActiveTab("kojos")}
        >
          口上 ({kojos?.data != null ? (kojos.data as KojosManifest).fileCount : "…"})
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
            。
          </p>
        </div>
      )}

      {activeTab === "variable-sizes" && variableSizes && (
        <VariableSizesTable data={variableSizes.data as VariableSizesManifest} />
      )}
      {activeTab === "characters" && characters && (
        <CharactersTable data={characters.data as CharactersManifest} />
      )}
      {activeTab === "flags" && flags && (
        <FlagsTable data={flags.data as FlagsManifest} />
      )}
      {activeTab === "functions" && functions && (
        <FunctionsTable data={functions.data as FunctionsManifest} />
      )}
      {activeTab === "commands" && commands && (
        <CommandsTable data={commands.data as CommandsManifest} />
      )}
      {activeTab === "kojos" && kojos && eventMessages && (
        <KojosView
          kojos={kojos.data as KojosManifest}
          eventMessages={eventMessages.data as EventMessagesManifest}
        />
      )}
    </section>
  );
}

// ---------- inner tables --------------------------------------------------

function VariableSizesTable({ data }: { data: VariableSizesManifest }) {
  return (
    <>
      <p className="muted">
        源：<code>{data.source}</code> · 生成时间：<code>{data.generatedAt}</code>
      </p>
      <table className="manifest-table">
        <thead>
          <tr>
            <th>NAME</th>
            <th>SIZE</th>
          </tr>
        </thead>
        <tbody>
          {data.entries.map((e) => (
            <tr key={e.name}>
              <td className="mono">{e.name}</td>
              <td className="mono">{e.size}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function CharactersTable({ data }: { data: CharactersManifest }) {
  return (
    <>
      <p className="muted">
        源：<code>{data.source}</code> · 生成时间：<code>{data.generatedAt}</code>
      </p>
      <table className="manifest-table">
        <thead>
          <tr>
            <th>编号</th>
            <th>角色名</th>
            <th>称呼</th>
            <th>文件</th>
          </tr>
        </thead>
        <tbody>
          {data.entries.map((c) => (
            <tr key={c.id}>
              <td className="mono">{c.id}</td>
              <td>{c.fields["名前"] ?? "—"}</td>
              <td>{c.fields["呼び名"] ?? "—"}</td>
              <td className="mono">{c.fileName}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function FlagsTable({ data }: { data: FlagsManifest }) {
  return (
    <>
      <p className="muted">
        源：<code>{data.source}</code> · 生成时间：<code>{data.generatedAt}</code>
      </p>
      {data.files.map((f) => (
        <details key={f.fileName} open={data.files.length <= 3}>
          <summary>
            <strong>{f.fileName}</strong>{" "}
            <span className="muted">({f.entries.length} entries)</span>
          </summary>
          {f.headerComment && (
            <p className="muted" style={{ fontStyle: "italic" }}>
              {f.headerComment}
            </p>
          )}
          <table className="manifest-table">
            <thead>
              <tr>
                <th style={{ width: 60 }}>ID</th>
                <th>Names</th>
              </tr>
            </thead>
            <tbody>
              {f.entries.map((e) => (
                <tr key={e.id}>
                  <td className="mono">{e.id}</td>
                  <td>{e.names.join(" / ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
    </>
  );
}

// ---------- Phase 2.3 — functions / commands ------------------------------

function FunctionsTable({ data }: { data: FunctionsManifest }) {
  // Group files by their top-level dir so 1.6k files don't crash the DOM
  // when first rendered. Each dir is a collapsed <details> until clicked.
  const byDir = new Map<string, FunctionsManifest["files"]>();
  for (const f of data.files) {
    const key = f.dir || "(root)";
    const slot = byDir.get(key) ?? [];
    slot.push(f);
    byDir.set(key, slot);
  }
  const dirs = [...byDir.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  return (
    <>
      <p className="muted">
        ERB 目录：<code>{data.erbDir}</code> · 生成时间：
        <code>{data.generatedAt}</code>
      </p>
      <p className="muted">
        共 <strong>{data.fileCount}</strong> 个文件 ·{" "}
        <strong>{data.functionCount}</strong> 个 @FUNC{" "}
        {data.excludedDirs.length > 0 && (
          <>
            · 已排除：<code>{data.excludedDirs.join(", ")}</code>
          </>
        )}
      </p>

      {dirs.map(([dir, files]) => {
        const fnCount = files.reduce((n, f) => n + f.functions.length, 0);
        return (
          <details key={dir}>
            <summary>
              <strong>{dir}</strong>{" "}
              <span className="muted">
                ({files.length} files · {fnCount} functions)
              </span>
            </summary>
            <div style={{ paddingLeft: 16 }}>
              {files.map((file) => (
                <details key={file.relPath}>
                  <summary>
                    <code>{file.relPath}</code>{" "}
                    <span className="muted">
                      ({file.functions.length} fn)
                    </span>
                  </summary>
                  {file.functions.length > 0 && (
                    <table className="manifest-table">
                      <thead>
                        <tr>
                          <th style={{ width: 60 }}>line</th>
                          <th style={{ width: "30%" }}>name</th>
                          <th>signature</th>
                        </tr>
                      </thead>
                      <tbody>
                        {file.functions.map((fn) => (
                          <tr key={`${fn.line}:${fn.name}`}>
                            <td className="mono">{fn.line}</td>
                            <td className="mono">{fn.name}</td>
                            <td className="mono">{fn.signature}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </details>
              ))}
            </div>
          </details>
        );
      })}
    </>
  );
}

function CommandsTable({ data }: { data: CommandsManifest }) {
  // Split by kind so the COMF / SCOMF / IRAI buckets are visually distinct.
  const byKind = new Map<CommandsManifest["commands"][number]["kind"], CommandsManifest["commands"]>();
  for (const c of data.commands) {
    const slot = byKind.get(c.kind) ?? [];
    slot.push(c);
    byKind.set(c.kind, slot);
  }
  const kinds = [...byKind.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  return (
    <>
      <p className="muted">
        命令目录：<code>{data.commandDir}</code> · 生成时间：
        <code>{data.generatedAt}</code>
      </p>
      <p className="muted">
        共 <strong>{data.commandCount}</strong> 条命令 ·{" "}
        <strong>{data.helperCount}</strong> 个 helper
      </p>

      {kinds.map(([kind, commands]) => (
        <details key={kind} open>
          <summary>
            <strong>{kind}</strong>{" "}
            <span className="muted">({commands.length} commands)</span>
          </summary>
          <table className="manifest-table">
            <thead>
              <tr>
                <th style={{ width: 60 }}>#</th>
                <th style={{ width: "25%" }}>name</th>
                <th style={{ width: 120 }}>category</th>
                <th>file</th>
              </tr>
            </thead>
            <tbody>
              {commands.map((c) => (
                <tr key={`${c.kind}:${c.commandNo}`}>
                  <td className="mono">{c.commandNo}</td>
                  <td>{c.displayName}</td>
                  <td>{c.category || "—"}</td>
                  <td className="mono">{c.relPath}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}

      <details>
        <summary>
          <strong>helpers</strong>{" "}
          <span className="muted">({data.helpers.length} files)</span>
        </summary>
        <table className="manifest-table">
          <thead>
            <tr>
              <th style={{ width: 100 }}>kind</th>
              <th>file</th>
            </tr>
          </thead>
          <tbody>
            {data.helpers.map((h) => (
              <tr key={h.relPath}>
                <td className="mono">{h.kind}</td>
                <td className="mono">{h.relPath}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

// ---------- Phase 2.3-kojo — kojos + event-messages ----------------------

type KojoView = "byChara" | "byTopic";

function KojosView({
  kojos,
  eventMessages,
}: {
  kojos: KojosManifest;
  eventMessages: EventMessagesManifest;
}) {
  const [view, setView] = useState<KojoView>("byChara");

  return (
    <>
      <p className="muted">
        口上根目录：<code>{kojos.kojoDir}</code> · 生成时间：
        <code>{kojos.generatedAt}</code>
      </p>
      <p className="muted">
        共 <strong>{kojos.charaCount}</strong> 个角色 ·{" "}
        <strong>{kojos.variantCount}</strong> 个 variant ·{" "}
        <strong>{kojos.fileCount}</strong> 个 M_KOJO 文件 ·{" "}
        <strong>{kojos.atLineTotal.toLocaleString()}</strong> 个 @FUNC
        {kojos.failures.length > 0 && (
          <>
            {" "}· <span style={{ color: "#b91c1c" }}>
              {kojos.failures.length} 个非标准文件（见下方）
            </span>
          </>
        )}
      </p>

      <div className="tab-bar" role="tablist" style={{ marginBottom: 8 }}>
        <button
          role="tab"
          aria-selected={view === "byChara"}
          className={view === "byChara" ? "active" : ""}
          onClick={() => setView("byChara")}
        >
          按角色
        </button>
        <button
          role="tab"
          aria-selected={view === "byTopic"}
          className={view === "byTopic" ? "active" : ""}
          onClick={() => setView("byTopic")}
        >
          按 topic
        </button>
      </div>

      {view === "byChara" ? (
        <KojosByChara data={kojos} />
      ) : (
        <KojosByTopic data={kojos} />
      )}

      <h3 style={{ marginTop: 24 }}>
        Generic 入口 ({eventMessages.fileCount} 文件)
      </h3>
      <p className="muted">
        dispatch hub + per-category event templates（不属于任何 chara）。
        列表已按 category 排序。
      </p>
      <details open>
        <summary>
          <strong>查看 generic 入口</strong>
        </summary>
        {eventMessages.entries.map((e) => (
          <details key={e.relPath} style={{ marginLeft: 12 }}>
            <summary>
              <code className="mono">{e.relPath}</code>{" "}
              <span className="muted">
                [{e.category}] · {e.atFuncCount} @FUNC
              </span>
            </summary>
            {e.atFuncs.length > 0 && (
              <table className="manifest-table" style={{ marginLeft: 12 }}>
                <thead>
                  <tr>
                    <th style={{ width: 60 }}>line</th>
                    <th style={{ width: "30%" }}>name</th>
                    <th>signature</th>
                  </tr>
                </thead>
                <tbody>
                  {e.atFuncs.map((fn) => (
                    <tr key={`${fn.line}:${fn.name}`}>
                      <td className="mono">{fn.line}</td>
                      <td className="mono">{fn.name}</td>
                      <td className="mono">{fn.signature}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </details>
        ))}
      </details>

      {kojos.failures.length > 0 && (
        <details style={{ marginTop: 16 }}>
          <summary>
            <strong>非标准文件</strong>{" "}
            <span className="muted">({kojos.failures.length} entries)</span>
          </summary>
          <table className="manifest-table">
            <thead>
              <tr>
                <th style={{ width: 130 }}>reason</th>
                <th>file</th>
                <th>detail</th>
              </tr>
            </thead>
            <tbody>
              {kojos.failures.map((f, i) => (
                <tr key={`${f.relPath}:${i}`}>
                  <td className="mono">{f.reason}</td>
                  <td className="mono">{f.relPath}</td>
                  <td className="muted" style={{ fontSize: 12 }}>
                    {f.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </>
  );
}

function KojosByChara({ data }: { data: KojosManifest }) {
  return (
    <>
      {data.charas.map((c) => (
        <details key={c.chara.charaDirName}>
          <summary>
            <strong>
              {String(c.chara.charaNum ?? "—").padStart(3, "0")}{" "}
              {c.chara.charaName}
            </strong>{" "}
            {c.chara.charaJpName && (
              <span className="muted">[{c.chara.charaJpName}]</span>
            )}{" "}
            <span className="muted">
              ({c.variants.length} variants · {c.files.length} files ·{" "}
              {c.atFuncCountTotal} @FUNC)
            </span>
          </summary>
          <div style={{ paddingLeft: 16 }}>
            {c.variants.map((v) => (
              <details key={v.name}>
                <summary>
                  <code>{v.name}</code>{" "}
                  <span className="muted">
                    {v.variantCode !== null && v.variantCode !== ""
                      ? `[${v.variantCode}] · `
                      : ""}
                    {v.fileCount} files
                  </span>
                </summary>
                <table className="manifest-table">
                  <thead>
                    <tr>
                      <th>file</th>
                      <th style={{ width: 80 }}>topic</th>
                      <th style={{ width: 60 }}>@-funcs</th>
                      <th style={{ width: 80 }}>lines</th>
                      <th style={{ width: 60 }}>size</th>
                      <th style={{ width: 50 }}>canon</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.files
                      .filter((f) => f.relPath.includes(v.name))
                      .map((f) => (
                        <tr key={f.relPath}>
                          <td className="mono">{f.fileName}</td>
                          <td className="mono">{f.topic || "—"}</td>
                          <td className="mono">{f.atFuncCount}</td>
                          <td className="mono">{f.lineCount}</td>
                          <td className="mono">{f.sizeBytes}</td>
                          <td className="mono">
                            {f.isCanonical ? "✓" : "✗"}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </details>
            ))}
            {c.otherErbFiles.length > 0 && (
              <p className="muted" style={{ fontSize: 12 }}>
                其他 ERB：{c.otherErbFiles.length} 个
              </p>
            )}
            {c.otherFiles.length > 0 && (
              <p className="muted" style={{ fontSize: 12 }}>
                其他文件：{c.otherFiles.length} 个（readme / zip / png / ...）
              </p>
            )}
          </div>
        </details>
      ))}
    </>
  );
}

function KojosByTopic({ data }: { data: KojosManifest }) {
  // Group all M_KOJO files by topic, then list cross-chara.
  const byTopic = new Map<
    string,
    Array<{ charaName: string; charaNum: number | null; file: KojosManifest["charas"][number]["files"][number] }>
  >();
  for (const c of data.charas) {
    for (const f of c.files) {
      const key = f.topic || "(untopiced)";
      const slot = byTopic.get(key) ?? [];
      slot.push({ charaName: c.chara.charaName, charaNum: c.chara.charaNum, file: f });
      byTopic.set(key, slot);
    }
  }
  // Sort topics by count desc.
  const topics = [...byTopic.entries()].sort((a, b) => b[1].length - a[1].length);

  return (
    <>
      {topics.map(([topic, files]) => (
        <details key={topic} open={topics.length <= 5}>
          <summary>
            <strong>{topic || "(untopiced)"}</strong>{" "}
            <span className="muted">
              ({files.length} files across{" "}
              {new Set(files.map((f) => f.charaNum)).size} charas)
            </span>
          </summary>
          <table className="manifest-table">
            <thead>
              <tr>
                <th style={{ width: 60 }}>chara</th>
                <th>file</th>
                <th style={{ width: 80 }}>variant</th>
                <th style={{ width: 60 }}>@-funcs</th>
              </tr>
            </thead>
            <tbody>
              {files
                .sort((a, b) =>
                  (a.charaNum ?? 0) - (b.charaNum ?? 0) ||
                  a.file.fileName.localeCompare(b.file.fileName),
                )
                .map(({ charaName, charaNum, file }) => (
                  <tr key={file.relPath}>
                    <td className="mono">
                      {String(charaNum ?? "—").padStart(3, "0")} {charaName}
                    </td>
                    <td className="mono">{file.fileName}</td>
                    <td className="mono">
                      {file.variantCode === null
                        ? "—"
                        : file.variantCode === ""
                          ? "default"
                          : file.variantCode}
                    </td>
                    <td className="mono">{file.atFuncCount}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </details>
      ))}
    </>
  );
}
