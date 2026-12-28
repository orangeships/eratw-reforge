// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { buildInitialState, useGameStateStore as game } from "../state/game-state-store.js";
import { configureAiProviderForTests, resetAiKojoRuntimeForTests } from "./kojo-runtime.js";
import { DEFAULT_AI_SETTINGS, useAiStore } from "./store.js";
import { CFLAG_ID } from "../../../modernization/runtime/state/settlement.js";
import { configurePrivateAccess } from "../../../modernization/runtime/world/private-door-state.js";
import { privateDoorView, type PrivateDoorAction } from "../../../modernization/runtime/world/private-door.js";
import { startSkipMove } from "../../../modernization/runtime/world/skip-move.js";
import type { AiProvider } from "./types.js";

const complete = vi.fn<AiProvider["complete"]>();
const room = "神社:霊夢私室";
const state = () => game.getState().state!;
const say = (text: string) => JSON.stringify({ lines: [{ text }] });
const finish = () => vi.waitFor(() => expect(game.getState().pendingDoorVisit).toBeUndefined());
function pick(choice: PrivateDoorAction) {
  const visit = privateDoorView(state())!;
  game.getState().resolveWalkEncounterAction(choice, { doorVisitId: visit.id, revision: visit.revision });
}
beforeEach(() => {
  game.getState().reset();
  complete.mockReset();
  configureAiProviderForTests({ complete });
  useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: true, kojoEnabled: true,
    model: "fixture", baseUrl: "http://localhost/v1" } });
  const s = buildInitialState(1);
  s.master.callName = "伊川";
  s.master.location = "神社:居間";
  s.sleepSession = null;
  s.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
  s.time = { tickValue: 600, dayIndex: 0, hourOfDay: 10, season: 1, date: 1 };
  const owner = s.charas[1]!;
  s.charas = { 1: owner };
  owner.location = owner.homeLocation = room;
  owner.state.CFLAG = { [CFLAG_ID.认识]: 1, [CFLAG_ID.好感度]: 800, [CFLAG_ID.信頼度]: 200, [CFLAG_ID.延迟]: 120 };
  configurePrivateAccess(s, true);
  startSkipMove(s, [room], () => 0, 2);
  game.setState({ state: s });
});
afterEach(() => {
  game.getState().reset();
  resetAiKojoRuntimeForTests();
  useAiStore.setState({ settings: DEFAULT_AI_SETTINGS });
});
it("voices the door panel and log without revealing the visitor until identification", async () => {
  complete.mockResolvedValueOnce(say("哪位呀？")).mockResolvedValueOnce(say("伊川啊，进来坐。"))
    .mockResolvedValueOnce(say("我在家的时候你就来吧。")).mockResolvedValueOnce(say("钥匙还是我拿着。"));
  pick("door-knock");
  pick("door-knock");
  await finish();
  expect(complete).toHaveBeenCalledOnce();
  expect(complete.mock.calls[0]![0].user).not.toContain("伊川");
  expect(privateDoorView(state())?.text).toContain("哪位呀");
  pick("door-identify");
  await finish();
  expect(complete.mock.calls[1]![0].user).toContain("伊川");
  expect(privateDoorView(state())?.text).toContain("伊川啊，进来坐");
  expect(privateDoorView(state())?.options[0]?.id).toBe("door-enter");
  expect(state().time.tickValue).toBe(602);
  pick("door-ask-regular");
  await finish();
  expect(privateDoorView(state())?.text).toContain("我在家的时候");
  pick("door-ask-key");
  await finish();
  expect(privateDoorView(state())?.text).toContain("钥匙还是我拿着");
  expect(state().privateAccess?.keys).toHaveLength(0);
  expect(JSON.stringify(state().eventLog)).not.toContain("谁呀");
});
it.each(["disabled", "invalid", "offline", "empty"])("keeps a usable deterministic result for %s", async mode => {
  if (mode === "disabled") useAiStore.getState().updateSettings({ kojoEnabled: false });
  if (mode === "empty") state().charas[1]!.location = "神社:境内";
  if (mode === "offline") complete.mockRejectedValueOnce(new Error("offline"));
  else complete.mockResolvedValueOnce(say("长".repeat(51)));
  pick("door-knock");
  await finish();
  expect(complete).toHaveBeenCalledTimes(mode === "empty" || mode === "disabled" ? 0 : 1);
  expect(privateDoorView(state())?.text).toContain(mode === "empty" ? "没有回应" : "谁呀");
});
it("leaves during a pending reply and drops late output", async () => {
  let release!: (v: string) => void;
  complete.mockImplementationOnce(() => new Promise<string>(resolve => { release = resolve; }));
  pick("door-knock");
  pick("door-leave");
  release(say("迟来的回应"));
  await finish();
  expect(state().walkSession).toBeNull();
  expect(JSON.stringify(state().eventLog)).not.toContain("迟来的回应");
});
