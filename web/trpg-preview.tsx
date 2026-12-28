// Development fixture only. The real client supplies the set, portraits and
// dialogue controls. No saved game, AI provider, or command is opened here.
import React, { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import GameClient from "./app/game/GameClient.js";
import SceneDialogueOverlay from "./app/game/SceneDialogueOverlay.js";
import { buildInitialState } from "./app/state/game-state-store.js";
import { useSceneStore } from "./app/state/scene-store.js";
import { useAiStore, DEFAULT_AI_SETTINGS } from "./app/ai/store.js";
import { UiPreferencesBridge, useUiPreferences } from "./app/state/ui-preferences.js";
import { ABL_ID, CFLAG_ID } from "../modernization/runtime/state/settlement.js";
import { setSlotLocation } from "../modernization/runtime/world/room-id-location.js";
import { start, advance, type Moment } from "./trpg-fixture.js";
import "./app/styles.css";
import "./app/game/ascii/ascii-ui.css";
import "./app/game/responsive-ui.css";
import "./trpg-preview.css";

useAiStore.setState({ settings: { ...DEFAULT_AI_SETTINGS, enabled: false } });
useUiPreferences.setState({ textSpeed: 0, dialogueFade: false });
useSceneStore.setState({ screen: "mainGame", interaction: { open: false, rootCommandNo: null, eventLogIndexAtOpen: 0 } });
const base = buildInitialState(1);
base.sleepSession = null;
base.master.callName = "伊川";
base.master.state.CFLAG[CFLAG_ID.睡眠] = 0;
base.master.state.ABL[ABL_ID.教養] = 2;
base.master.state.ABL[ABL_ID.戦闘能力] = 0;
base.charas = { 112: base.charas[112]!, 52: base.charas[52]! };
for (const c of Object.values(base.charas)) {
  c.state.CFLAG[CFLAG_ID.睡眠] = 0;
  c.state.CFLAG[CFLAG_ID.认识] = 1;
}
function snapshot(step: Moment) {
  const game = structuredClone(base);
  const tick = 16 * 60 + 35 + step.minutes;
  Object.assign(game.time, { tickValue: tick, hourOfDay: Math.floor(tick / 60) % 24,
    dayIndex: Math.floor(tick / 1440), date: 12 + Math.floor(tick / 1440) });
  setSlotLocation(game.master, step.room);
  const fox = game.charas[112]!;
  setSlotLocation(fox, step.fox ? step.room : "不在");
  fox.state.CFLAG[CFLAG_ID.同行] = step.together ? 320 : 0;
  setSlotLocation(game.charas[52]!, step.rabbit ? step.room : "不在");
  return game;
}
function Demo() {
  const [history, setHistory] = useState([start]);
  const [notice, setNotice] = useState("");
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const host = useRef<HTMLElement>(null);
  const step = history.at(-1)!;
  const game = React.useMemo(() => snapshot(step), [step]);
  useLayoutEffect(() => {
    const scene = host.current!.querySelector<HTMLElement>(".game-client__scene-slot--dialogue")!;
    setSlot(scene);
    // Only the temporary reader is interactive in this isolated preview.
    for (const node of host.current!.querySelectorAll<HTMLElement>(".game-client__top, .game-controls, .game-client__middle > :not(.game-client__scene-slot), .game-client__scene-slot > .scene-view")) node.inert = true;
  }, [step]);
  function rewind(restart = false) {
    setNotice("");
    setHistory(old => restart || old.length < 2 ? [start] : old.slice(0, -1));
  }
  function play(input: string) {
    const next = advance(step, input.trim(), game);
    if (!next) {
      setNotice("这句没预设。可以换个说法，或点上面的做法。");
      return false;
    }
    setNotice("");
    setHistory(old => old.at(-1) !== step ? old : next === start ? [start] : [...old, next]);
    return true;
  }
  const speaker = step.rabbit && !step.fox ? 52 : 112;
  return <main ref={host} className="container ascii-ui container--fullscreen preview-only">
    <GameClient state={game} sceneDialogue onIntent={() => {}} />
    {slot && createPortal(<>
      <nav className="try-tools" aria-label="试玩控制">
        <span>跑团试玩</span>
        <button disabled={history.length < 2} onClick={() => rewind()}>[上一步]</button>
        <button onClick={() => rewind(true)}>[重来]</button>
      </nav>
      <SceneDialogueOverlay key={step.stage} state={game} canComplete={false} live={{
        state: game, sessionId: "bamboo", events: step.lines, aiCharaNum: speaker, everyday: true,
        aiChatMode: true, checkEverydayOptions: true, replyKey: String(history.length),
        onExit: () => play(step.stage === "end" ? "次日" : step.stage === "tomorrow" ? "重来" : "离开"),
        onPickAiBranch: async label => play(label),
        onFreeReply: async text => play(text), onSubmitAiChat: play,
      }} />
      {notice && <div role="status" className="try-note">{notice}</div>}
    </>, slot)}
  </main>;
}
createRoot(document.getElementById("root")!).render(<><UiPreferencesBridge /><Demo /></>);
