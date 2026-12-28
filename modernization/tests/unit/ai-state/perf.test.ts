import { describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID } from "../../../runtime/state/settlement.js";
import { getStateTopics, resolveStateContext, type StateRoute } from "../../../runtime/ai-state/context.js";

/**
 * 切片 5 收尾 — resolveStateContext 本地基线（设计 §9）。
 *
 * 这不是真机 p95 验收：vitest 进程共享机器负载，数字用于记录量级与捕捉病态
 * 回归（例如把 BFS 或 JSON 序列化改成了超线性）。设计目标（热缓存本地检索
 * p95 ≤5ms）需要在目标设备上用专用 profiling 复测；此处的宽松断言只挡数量级。
 */
function fixture() {
  const s = buildEmptyGameState();
  for (const charaNum of [1, 2, 3]) {
    const slot = { charaNum, location: s.master.location, state: emptyCharaSlotState() };
    slot.state.BASE[BASE_ID.体力] = 620;
    slot.state.BASE[BASE_ID.気力] = 410;
    slot.state.BASE[BASE_ID.酒気] = 120;
    slot.state.CFLAG[CFLAG_ID.好感度] = 350;
    slot.state.CFLAG[CFLAG_ID.信頼度] = 220;
    s.charas[charaNum] = slot;
  }
  s.workRuntime = { dayIndex: s.time.dayIndex, entries: [
    { charaNum: 1, startMin: 480, endMin: 720, location: "神社:境内", status: "planned", workload: 2 },
  ] } as typeof s.workRuntime;
  return s;
}

function percentile(values: readonly number[], fraction: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(fraction * (sorted.length - 1)))]!;
}

describe("resolveStateContext baseline", () => {
  it("keeps local retrieval in the same order of magnitude as the design budget", () => {
    const state = fixture();
    const cues = ["身体怎么样", "工作累不累，做饭如何", "好久不见，送你礼物", "衣服挺好看", "今天天气不错", "钱还够吗"];
    const routes: StateRoute[] = ["l1", "l2", "l3"];
    const durations: number[] = [];
    // Warm pass (index build / first-touch reads), then measure.
    for (const route of routes) resolveStateContext({ state, observer: 1, route, cue: cues[0] });
    for (let index = 0; index < 60; index++) {
      const route = routes[index % routes.length]!;
      const cue = cues[index % cues.length]!;
      const started = performance.now();
      const result = resolveStateContext({ state, observer: index % 2 === 0 ? 1 : 0, subjects: route === "l3" ? [1, 2, 3] : undefined, route, cue });
      durations.push(performance.now() - started);
      expect(result.trace.length).toBeGreaterThan(0);
    }
    const p50 = percentile(durations, 0.5);
    const p95 = percentile(durations, 0.95);
    // Report for the design doc baseline record.
    console.info(`[ai-state baseline] topics=${getStateTopics().length} runs=${durations.length} p50=${p50.toFixed(2)}ms p95=${p95.toFixed(2)}ms max=${Math.max(...durations).toFixed(2)}ms`);
    expect(p95).toBeLessThan(200);
  });
});
