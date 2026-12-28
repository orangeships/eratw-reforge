import { compileAgentActionOffers } from "../../../../modernization/runtime/agent/action-offers.js";
import { useGameStateStore } from "../../state/game-state-store.js";
import { validateAiKojoDocument } from "../response-validator.js";

/** Start branch-settlement tests at an already published command menu.
 * Explicit text submissions end their own scene and cannot produce this menu. */
export function publishReplyMenu(actor: number, document: unknown) {
  const state = useGameStateStore.getState().state!;
  const offers = compileAgentActionOffers(state, actor);
  const lines = validateAiKojoDocument(document, [], undefined, offers, true);
  const choice = lines.at(-1)?.aiChoice;
  if (!choice) throw Error("Expected a validated command menu");
  choice.diagonal = 0;
  const transcript = lines.map(line => ({ ...line, kind: "DIALOGUE_LINE" as const,
    timestamp: 1, charaNum: actor, origin: "ai" as const }));
  useGameStateStore.setState({ pendingArrivalEvents: transcript, dialogueQueue: [{
    id: "command:published", owner: "command", everyday: "chat", aiCharaNum: actor,
    priority: 0, choice: null, interruptible: false, transcript,
  }] });
}
