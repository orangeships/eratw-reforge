import { describe, expect, it } from "vitest";
import {
  AGENT_MIND_CAPS,
  appendAiChatBranch,
  appendPlayerAiChatEpisode,
  applyAgentMindUpdates,
  consumePendingEpisodes,
  createAgentMindState,
  createAgentRuntimeState,
  ensureCognitiveState,
  normalizeAgentMindState,
  normalizeAgentPendingEpisodes,
} from "../../../runtime/agent/index.js";

describe("L2 bounded mind", () => {
  it("cleans malicious state and enforces bounded collections", () => {
    const long = "x".repeat(500);
    const mind = normalizeAgentMindState({
      version: 999,
      relationshipToPlayer: long,
      currentTendency: long,
      beliefs: Array.from({ length: 8 }, (_, index) => ({
        id: `b${index}`, topic: "player", text: long, createdTick: index, updatedTick: index, evidenceIds: Array(12).fill(`e${index}`),
      })),
      goals: Array.from({ length: 8 }, (_, index) => ({
        id: `g${index}`, topic: "self", text: long, createdTick: index, updatedTick: index, evidenceIds: [],
      })),
      threads: Array.from({ length: 8 }, (_, index) => ({
        id: `t${index}`, kind: "promise", text: long, createdTick: index, updatedTick: index, evidenceIds: [], status: "open",
      })),
      injected: true,
    });
    expect(mind.version).toBe(1);
    expect(mind.beliefs).toHaveLength(AGENT_MIND_CAPS.beliefs);
    expect(mind.goals).toHaveLength(AGENT_MIND_CAPS.goals);
    expect(mind.threads).toHaveLength(AGENT_MIND_CAPS.threads);
    expect(mind.relationshipToPlayer).toHaveLength(AGENT_MIND_CAPS.relationshipText);
    expect(mind.beliefs[0]!.text).toHaveLength(AGENT_MIND_CAPS.shortText);
    expect(mind.beliefs[0]!.evidenceIds).toHaveLength(1);
  });

  it("applies only evidence-backed operations and preserves stable runtime ids", () => {
    const current = createAgentMindState();
    const first = applyAgentMindUpdates(current, {
      beliefs: [
        { action: "add", topic: "relationship", text: "玩家似乎会遵守约定。", evidenceIds: ["episode-1"] },
        { action: "add", topic: "player", text: "不应写入。", evidenceIds: ["unknown"] },
      ],
      threads: [{ action: "add", kind: "promise", text: "约定下次再谈。", evidenceIds: ["episode-1"] }],
    }, { charaNum: 1, dayIndex: 2, tick: 200, knownEvidenceIds: new Set(["episode-1"]) });
    expect(first.mind.beliefs).toHaveLength(1);
    expect(first.mind.threads[0]!.id).toContain("mind-thread-1-2");
    expect(first.diagnostics.some((message) => message.includes("unknown"))).toBe(true);
    const id = first.mind.beliefs[0]!.id;
    const second = applyAgentMindUpdates(first.mind, {
      beliefs: [{ action: "resolve", id, evidenceIds: ["episode-1"] }],
    }, { charaNum: 1, dayIndex: 3, tick: 300, knownEvidenceIds: new Set(["episode-1"]) });
    expect(second.mind.beliefs[0]).toMatchObject({ id, status: "resolved" });
  });
});

describe("player-anchored pending episodes", () => {
  it("writes final chat once, records branch choice, and consumes only on Night", () => {
    const runtime = createAgentRuntimeState();
    runtime.settings.masterEnabled = true;
    const input = {
      charaNum: 1, sessionId: "command:chat-1", requestId: "chat-1", dayIndex: 0, tick: 20,
      semantic: "下次见面可以一起喝茶吗？", responseLines: ["如果时间合适，我愿意。"],
    };
    expect(appendPlayerAiChatEpisode(runtime, input)).toBe(true);
    expect(appendPlayerAiChatEpisode(runtime, input)).toBe(false);
    const cognition = ensureCognitiveState(runtime, 1);
    expect(cognition.pendingEpisodes).toHaveLength(1);
    expect(appendAiChatBranch(runtime, {
      charaNum: 1, sessionId: input.sessionId, tick: 21, label: "那就约好了", lines: ["嗯，约好了。"],
    })).toBe(true);
    expect(cognition.pendingEpisodes![0]!.choices[0]).toMatchObject({ label: "那就约好了" });
    const episodeId = cognition.pendingEpisodes![0]!.id;
    expect(consumePendingEpisodes(cognition, 0)).toEqual([episodeId]);
    expect(cognition.pendingEpisodes).toEqual([]);
  });

  it("rejects unanchored or over-cap persisted episodes", () => {
    const episodes = normalizeAgentPendingEpisodes([
      { id: "bad", charaNum: 1, sessionId: "s", dayIndex: 0, createdTick: 0, updatedTick: 0, lines: [{ speaker: "character", text: "only npc" }] },
      ...Array.from({ length: 20 }, (_, index) => ({
        id: `e${index}`, charaNum: 1, sessionId: `s${index}`, dayIndex: 0, createdTick: index, updatedTick: index,
        lines: [{ speaker: "player", text: "问" }, { speaker: "character", text: "答" }], choices: [], heat: 3,
      })),
    ]);
    expect(episodes).toHaveLength(AGENT_MIND_CAPS.pendingEpisodes);
    expect(episodes.some((episode) => episode.id === "bad")).toBe(false);
  });
});
