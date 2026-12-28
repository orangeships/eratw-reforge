import { useProjectStore } from "../state/project-store";

/**
 * Phase 2.1 — Welcome / index panel.
 *
 * Phase 1 drift fix: this file was named in the original Phase 1 plan but
 * was not created at the time. Created here as part of Phase 2.1 first cut,
 * alongside `tsconfig.node.json`, to unblock the Data Browser entry.
 *
 * Rendered inside the "项目" tab, below `<ProjectPicker />`. Visible only
 * when the user has picked a valid eraTW project root. Provides a single
 * entry point into the Data Browser.
 */
export default function Index() {
  const { lastPath, validation, setCurrentTab } = useProjectStore();

  if (!lastPath || !validation || !validation.isValid) {
    return null;
  }

  return (
    <section className="index-panel">
      <h2>已就绪</h2>
      <p>
        项目根：<code>{lastPath}</code>
      </p>
      <p>
        校验项：<span className="check-pass">ERB/</span>{" "}
        <span className="check-pass">CSV/</span>{" "}
        <span className="check-pass">emuera.config</span>
      </p>
      <p>
        下一阶段的数据浏览（CSV manifest → JSON → 表格）已可用。
      </p>
      <div className="row">
        <button
          onClick={() => setCurrentTab("browse")}
          aria-label="进入数据浏览"
        >
          进入数据浏览 →
        </button>
      </div>
    </section>
  );
}