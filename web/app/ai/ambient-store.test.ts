import { beforeEach, describe, expect, it } from "vitest";
import type { AmbientInitiativeOpportunity } from "../../../modernization/runtime/world/ambient-initiative.js";
import {
  AMBIENT_CHARACTER_COOLDOWN_MS,
  AMBIENT_LOCATION_COOLDOWN_MS,
  useSceneAmbientStore,
} from "./ambient-store.js";

const opportunity: AmbientInitiativeOpportunity = {
  trigger: "roster-changed",
  mode: "scene-interaction",
  kind: "npc-exchange",
  location: "神社:大广场",
  participantIds: [1, 2],
  initiatorId: 1,
  partnerId: 2,
  probability: 0.2,
};

describe("SceneAmbientSession", () => {
  beforeEach(() => {
    useSceneAmbientStore.setState({ epochCounter: 0, session: null });
  });

  it("creates a non-persistent location epoch and allows only one request", () => {
    const store = useSceneAmbientStore.getState();
    const first = store.beginLocationSession(opportunity.location);
    expect(first.sceneEpoch).toBe(1);
    store.startRequest("one", opportunity);
    store.startRequest("two", opportunity);
    expect(useSceneAmbientStore.getState().session?.requestId).toBe("one");
    expect(useSceneAmbientStore.getState().session?.entry).toMatchObject({
      requestId: "one",
      mode: "scene-interaction",
    });
  });

  it("drops partial output while hidden and can restore completed output", () => {
    const store = useSceneAmbientStore.getState();
    store.beginLocationSession(opportunity.location);
    store.startRequest("partial", opportunity);
    store.updatePartial("partial", [{ participantId: 1, form: "speech", text: "半句。" }]);
    store.setHidden(true, true);
    expect(useSceneAmbientStore.getState().session).toMatchObject({
      hidden: true,
      requestId: null,
      entry: null,
    });

    store.setHidden(false);
    store.startRequest("done", opportunity);
    store.completeRequest("done", [
      { participantId: 1, form: "speech", text: "喂。" },
      { participantId: 2, form: "speech", text: "怎么了？" },
    ], 10_000);
    store.setHidden(true, true);
    store.setHidden(false);
    expect(useSceneAmbientStore.getState().session?.entry).toMatchObject({ requestId: "done", complete: true });
  });

  it("applies location/character cooldowns and clears departed participants permanently", () => {
    const store = useSceneAmbientStore.getState();
    store.beginLocationSession(opportunity.location);
    store.startRequest("done", opportunity);
    store.completeRequest("done", [
      { participantId: 1, form: "speech", text: "喂。" },
      { participantId: 2, form: "speech", text: "嗯。" },
    ], 10_000);
    const session = useSceneAmbientStore.getState().session!;
    expect(session.publishedCount).toBe(1);
    expect(session.locationCooldownUntil).toBe(10_000 + AMBIENT_LOCATION_COOLDOWN_MS);
    expect(session.characterCooldownUntil[1]).toBe(10_000 + AMBIENT_CHARACTER_COOLDOWN_MS);
    store.removeDepartedParticipants([1]);
    expect(useSceneAmbientStore.getState().session?.entry).toBeNull();
    store.removeDepartedParticipants([1, 2]);
    expect(useSceneAmbientStore.getState().session?.entry).toBeNull();
  });

  it("resets same-location loads to a fresh epoch", () => {
    const store = useSceneAmbientStore.getState();
    expect(store.beginLocationSession(opportunity.location).sceneEpoch).toBe(1);
    store.startRequest("old", opportunity);
    store.resetSession();
    expect(useSceneAmbientStore.getState().session).toBeNull();
    expect(useSceneAmbientStore.getState().beginLocationSession(opportunity.location).sceneEpoch).toBe(3);
    store.completeRequest("old", [{ participantId: 1, form: "speech", text: "迟到。" }], 10);
    expect(useSceneAmbientStore.getState().session?.entry).toBeNull();
  });
});
