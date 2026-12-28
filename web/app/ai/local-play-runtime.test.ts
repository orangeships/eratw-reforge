import { describe, expect, it, vi } from "vitest";
import type { LivePlayOffer } from "../../../modernization/runtime/play/live-play.js";
import type { PlayCatalog, PlayRuleV1 } from "../../../modernization/runtime/play/types.js";
import { generateLocalPlayRule } from "./local-play-runtime.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import type { AiCompletionRequest } from "./types.js";

const offer: LivePlayOffer = {
  title: "厨房", text: "local only",
  binding: {
    cause: "kitchen-prep:7:private-fixture", window: "7:10180:10240", day: 7, location: "private-fixture", startTick: 10180, deadlineTick: 10240,
    commands: { tidy: { kind: "clean", target: 0, limit: 3, maxUses: 2 }, cook: { kind: "cook", target: 0, minutes: 10 },
      talk: { kind: "talk", target: 735, minutes: 10 }, tea: { kind: "tea", target: 735, minutes: 30 } },
  },
  rule: {
    version: 1, cause: "kitchen-prep:7:private-fixture", window: "7:10180:10240", roles: [],
    locals: { tidy: { type: "flag" }, cooked: { type: "flag" } }, actions: [{ ref: "tidy" }, { ref: "cook" }], watch: ["tidy", "cooked"],
    on: [{ signal: "tidy", changes: [{ set: "tidy" }] }, { signal: "cooked", changes: [{ set: "cooked" }] }],
    complete: { all: [{ has: "tidy" }, { has: "cooked" }] }, onDeadline: { else: "expired" }, maxDecisions: 3,
  },
};
const settings = { ...DEFAULT_AI_SETTINGS, enabled: true, narrativeEnabled: true, model: "fixture-model", baseUrl: "http://localhost:9999" };

function alternative(request: AiCompletionRequest): string {
  const { catalog } = JSON.parse(request.user) as { catalog: PlayCatalog };
  const action = (family: string) => Object.keys(catalog.actions).find(ref => catalog.actions[ref]?.family === family)!;
  const signal = (family: string) => Object.keys(catalog.signals).find(ref => catalog.signals[ref]?.family === family)!;
  const chat = signal("conversation.shared");
  const served = signal("tea.served");
  const rule: PlayRuleV1 = {
    version: 1, cause: catalog.cause, window: catalog.window, roles: Object.keys(catalog.roles),
    locals: { together: { type: "flag" }, drank: { type: "flag" } },
    actions: [{ ref: action("social.converse") }, { ref: action("social.serve-tea") }], watch: [chat, served],
    on: [{ signal: chat, changes: [{ set: "together" }] }, { signal: served, changes: [{ set: "drank" }] }],
    complete: { any: [{ has: "together" }, { has: "drank" }] }, onDeadline: { else: "expired" }, maxDecisions: 2,
  };
  return JSON.stringify(rule);
}

describe("local L3 proposal exchange", () => {
  it("sends only anonymous registered capabilities and validates a genuinely different response", async () => {
    const complete = vi.fn(async (request: AiCompletionRequest) => alternative(request));
    const result = await generateLocalPlayRule(offer, settings, new AbortController().signal, { complete });
    expect(result?.rule.actions.map(action => action.ref)).toEqual(["talk", "tea"]);
    expect(result?.rule.roles).toEqual(["helper735"]);
    expect(complete).toHaveBeenCalledTimes(1);
    const request = complete.mock.calls[0]![0];
    expect(request.user).not.toContain("private-fixture");
    expect(request.user).not.toContain("735");
    expect(request.user).not.toContain("10180");
    expect(request.user).not.toContain("local only");
    expect(request.jsonMode).toBe(true);
    expect(useAiStore.getState().debugEntries[0]).toMatchObject({ feature: "local-play", status: "success", tokenUsage: { source: "estimated" } });
    const repeated = await generateLocalPlayRule(offer, settings, new AbortController().signal, { complete }, result);
    expect(repeated).toBeUndefined();
    expect(JSON.parse(complete.mock.calls[1]![0].user).avoidRepeating).toHaveLength(1);
  });

  it("does not call a provider when disabled and declines a copied or invalid response", async () => {
    const copy = vi.fn(async (request: AiCompletionRequest) => JSON.stringify(JSON.parse(request.user).originalRule));
    expect(await generateLocalPlayRule(offer, { ...settings, narrativeEnabled: false }, new AbortController().signal, { complete: copy })).toBeUndefined();
    expect(copy).not.toHaveBeenCalled();
    expect(await generateLocalPlayRule(offer, settings, new AbortController().signal, { complete: copy })).toBeUndefined();
    const invalid = vi.fn(async () => '{"script":"mutate runtime"}');
    expect(await generateLocalPlayRule(offer, settings, new AbortController().signal, { complete: invalid })).toBeUndefined();
  });
});
