import { useEffect } from "react";
import { useProjectStore } from "../state/project-store";

/**
 * Phase 1 ProjectPicker.
 *
 * - On mount, hydrates from the persisted path.
 * - "选择项目" button opens the native folder picker.
 * - Renders the 3-item validation checklist and surfaces missing items.
 * - "清除上次项目" wipes the persisted path.
 *
 * No router yet — Phase 1 only has this one screen.
 */
export default function ProjectPicker() {
  const {
    lastPath,
    validation,
    loading,
    error,
    loadInitial,
    pickAndValidate,
    clear,
  } = useProjectStore();

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  return (
    <section>
      <h2>项目目录</h2>

      {lastPath ? (
        <div className="path">{lastPath}</div>
      ) : (
        <p className="muted">尚未选择项目。</p>
      )}

      {validation && (
        <ul className="check-list" aria-label="项目结构校验">
          <li className={validation.hasErb ? "check-pass" : "check-fail"}>
            <span aria-hidden>{validation.hasErb ? "✓" : "✗"}</span> ERB/
          </li>
          <li className={validation.hasCsv ? "check-pass" : "check-fail"}>
            <span aria-hidden>{validation.hasCsv ? "✓" : "✗"}</span> CSV/
          </li>
          <li
            className={
              validation.hasEmueraConfig ? "check-pass" : "check-fail"
            }
          >
            <span aria-hidden>{validation.hasEmueraConfig ? "✓" : "✗"}</span>{" "}
            emuera.config
          </li>
        </ul>
      )}

      {validation?.isValid && (
        <div className="success-banner">项目根校验通过。</div>
      )}

      {validation && !validation.isValid && (
        <div className="error-banner">
          <strong>缺失项：</strong>
          <ul>
            {validation.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}

      {error && <div className="error-banner">错误：{error}</div>}

      <div className="row">
        <button onClick={pickAndValidate} disabled={loading}>
          {loading ? "处理中..." : "选择项目"}
        </button>
        {lastPath && (
          <button
            className="secondary"
            onClick={clear}
            disabled={loading}
            aria-label="清除上次项目路径"
          >
            清除上次项目
          </button>
        )}
      </div>
    </section>
  );
}