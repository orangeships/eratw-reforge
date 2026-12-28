import { useState } from "react";
import type { GameState } from "../../../modernization/runtime/state/index.js";
import { NARRATIVE_PLAYER_INTENT_MAX_LENGTH } from "../../../modernization/runtime/story/types.js";
import { useGameStateStore } from "../state/game-state-store.js";
import { useAiStore } from "./store.js";
import NarrativeStatusPanel from "./NarrativeStatusPanel.js";

export interface ManualNarrativePanelProps {
  state: GameState;
  onTriggerNarrative: (playerIntent?: string) => Promise<boolean>;
  onClose: () => void;
}

/**
 * 手动触发 L3 叙事导演的面板。玩家可以输入自定义意图（比如想构建什么故事），
 * 后台根据玩家意图开启 L3。如果玩家有意图就按玩家思路走，否则按原有自动流程。
 */
export default function ManualNarrativePanel({
  state,
  onTriggerNarrative,
  onClose,
}: ManualNarrativePanelProps) {
  const [playerIntent, setPlayerIntent] = useState("");
  const [triggering, setTriggering] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const directorStatus = useGameStateStore(s => s.narrativeDirectorStatus);
  const settings = useAiStore(s => s.settings);
  const busy = triggering || directorStatus !== null;
  const enabled = settings.enabled && settings.narrativeEnabled && settings.apiKey.trim().length > 0
    && state.agentRuntime?.settings.masterEnabled === true;

  const handleTrigger = async (): Promise<void> => {
    setTriggering(true);
    setResult(null);
    try {
      const intent = playerIntent.trim();
      const success = await onTriggerNarrative(intent || undefined);
      if (success) {
        setResult("挑一个开头，故事才会正式开始。");
      } else {
        const latest = useAiStore.getState().debugEntries.find(entry => entry.feature === "narrative-director");
        setResult(`本次未生成候选方向：${latest?.error ?? latest?.skipReason ?? "请求未提交，请查看下方组件状态与请求记录。"}`);
      }
    } catch (error) {
      setResult(`启动失败：${String(error)}`);
    } finally {
      setTriggering(false);
    }
  };

  return (
    <div className="manual-narrative" data-testid="manual-narrative-panel">
      <p className="morning-menu__message">
        想和谁在什么地方做点什么？写下一句话，或留空看看大家今天在忙什么。
      </p>
      <p className="morning-menu__note">当前地点：{state.master.location}</p>

      <label>
        <span className="manual-narrative__label">故事的开头（可选）</span>
        <textarea
          data-testid="manual-narrative-intent"
          className="manual-narrative__textarea"
          rows={4}
          placeholder="例如：我想和某某角色一起去湖边散步，聊聊最近的事情..."
          value={playerIntent}
          maxLength={NARRATIVE_PLAYER_INTENT_MAX_LENGTH}
          aria-describedby="manual-narrative-intent-count"
          disabled={busy}
          onChange={(event) => setPlayerIntent(event.target.value.slice(0, NARRATIVE_PLAYER_INTENT_MAX_LENGTH))}
        />
        <span id="manual-narrative-intent-count" className="morning-menu__note">{playerIntent.length} / {NARRATIVE_PLAYER_INTENT_MAX_LENGTH} 字符</span>
      </label>

      <p className="morning-menu__note">
        先挑一个感兴趣的开头，再决定要不要去赴约。
      </p>

      {result && (
        <p
          className="morning-menu__message"
          data-testid="manual-narrative-result"
          role="status"
        >
          {result}
        </p>
      )}

      <div className="manual-narrative__actions">
        <button
          type="button"
          data-testid="manual-narrative-trigger"
          disabled={busy || !enabled}
          onClick={handleTrigger}
        >
          {triggering ? "正在构思…" : "看看有哪些故事"}
        </button>
        <button
          type="button"
          data-testid="manual-narrative-close"
          onClick={onClose}
        >
          关闭
        </button>
      </div>
      <NarrativeStatusPanel state={state} />
    </div>
  );
}
