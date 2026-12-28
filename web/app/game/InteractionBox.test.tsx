// @vitest-environment jsdom

import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { decodeKojoFile } from "../../../modernization/runtime/kojo/source-file.js";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import InteractionBox from "./InteractionBox";
import { dialoguePages } from "./KojoText.js";
import { emptyCharaSlotState, type GameState } from "../../../modernization/runtime";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock";
import type { ObservationEvent } from "../../../modernization/schemas/types";
import { moriyaOmikujiHandlerEntry } from "../../../modernization/runtime/command/handlers/moriya-omikuji";
import { BASE_ID } from "../../../modernization/runtime/state/settlement.js";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function makeState(): GameState {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 8 },
    master: { charaNum: 0, callName: "主人公", location: "神社", state: emptyCharaSlotState() },
    charas: {
      1: { charaNum: 1, callName: "霊夢", location: "神社", state: emptyCharaSlotState() },
    },
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

const EVENTS: ObservationEvent[] = [
  { kind: "NARRATION", timestamp: 0, text: "你与霊夢攀谈起来。" },
  { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "何の用だ" },
];

describe("InteractionBox", () => {
  it("reveals consecutive authored PRINTL drawing rows together, leaving the original log and adjacent prose intact", () => {
    const art = Array.from({ length: 8 }, (_, i) => ({
      kind: "DIALOGUE_LINE" as const, charaNum: 1, form: "PRINTL", timestamp: i,
      text: "　".repeat(i + 1) + "   /,::||===#---.   ",
    }));
    const events = [EVENTS[0]!, ...art, EVENTS[1]!];
    const source = JSON.stringify(events);
    render(<InteractionBox events={events} state={makeState()} onExit={vi.fn()} />);
    expect(screen.getByTestId("interaction-more-button").textContent).toContain("1/3");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    const picture = screen.getByLabelText("字符画");
    const selection = document.getSelection()!;
    selection.selectAllChildren(picture);
    expect(selection.toString()).toBe(art.map(row => row.text).join("\n"));
    fireEvent.click(picture);
    expect(screen.getByTestId("interaction-more-button").textContent).toContain("2/3");
    selection.removeAllRanges();
    fireEvent.click(picture);
    expect(screen.getByTestId("interaction-exit-button")).toBeTruthy();
    expect(JSON.stringify(events)).toBe(source);
  });

  it("groups all 22 upstream PRINTDL rows of the teacup, including the repeated strokes", () => {
    const path = "../eratw-sub-modding-main/ERB/口上・メッセージ関連/個人口上/068 Yuuka [幽香]/幽香南风天/M_KOJO_K68_2_字符画.ERB";
    const source = decodeKojoFile(readFileSync(path)).text.split("@yuka_饮茶1")[1]!.split("RETURN")[0]!;
    const rows = Array.from(source.matchAll(/^[ \t]*PRINTDL (.*)$/gmu), ([, text]) =>
      ({ kind: "DIALOGUE_LINE" as const, charaNum: 68, form: "PRINTDL", text, timestamp: 0 }));
    expect(rows).toHaveLength(22);
    const pages = dialoguePages(rows);
    expect(pages).toHaveLength(1);
    expect(pages[0]?.artwork?.text).toBe(rows.map(row => row.text).join("\n"));
  });

  it("does not group poetry, dividers, printed dialogue, multiple speakers or generated art", () => {
    const row = { kind: "DIALOGUE_LINE" as const, charaNum: 1, form: "PRINTL", timestamp: 1 };
    const text = "　   /,::||===#---.   ";
    const blocks = [
      { ...row, text: "　　云散后，花田还在。　　" },
      { ...row, text: "----------------" },
      { ...row, text, form: "PRINTFORML" },
      { ...row, text, origin: "ai" as const },
    ];
    const source = [...blocks.flatMap(block => Array(8).fill(block)),
      ...Array.from({ length: 8 }, (_, i) => ({ ...row, text, charaNum: 1 + i % 2 }))];
    expect(dialoguePages(source)).toEqual(source);
    const shortPoem = Array.from("，。？！…、", end => ({ ...row, text: "　　　　　「花开" + end + "」　　　" }));
    expect(dialoguePages(shortPoem)).toEqual(shortPoem);
  });

  it("flashes a short opening, continues a growing AI line and completes it without markup or replay", () => {
    vi.useFakeTimers();
    const state = makeState();
    const props = { state, sessionId: "reply", aiPending: true, onExit: vi.fn() };
    const line = { kind: "DIALOGUE_LINE", charaNum: 1, origin: "ai", text: "等等！一块", timestamp: 0 } as const;
    const view = render(<InteractionBox {...props} events={[line]} />);
    const stream = screen.getByTestId("interaction-stream");
    act(() => vi.advanceTimersByTime(1));
    const first = stream.querySelector(".kojo-lead");
    expect(first?.textContent).toBe("「等等！");
    const text = "等等！一块……不对，『两块』。（魔理沙也要♪）";
    view.rerender(<InteractionBox {...props} events={[{ ...line, text }]} />);
    expect(stream.querySelector(".kojo-lead")).toBe(first);
    expect(stream.querySelector(".kojo-aside")).toBeNull();
    expect(stream.querySelector(".interaction-box__stream-source")?.textContent).toBe("「" + text + "」");
    act(() => vi.advanceTimersByTime(220));
    expect(stream.querySelector(".kojo-letter")?.textContent).toBe("一");
    fireEvent.click(stream);
    expect(stream.querySelector(".kojo-text")?.textContent).toBe("「" + text + "」");
    expect(stream.querySelector(".kojo-letter")).toBeNull();
    expect(stream.querySelector(".kojo-revision")?.textContent).toBe("一块");
    expect(stream.querySelector(".kojo-focus")?.textContent).toBe("『两块』");
    expect(stream.querySelector(".kojo-aside [data-kojo-mention]")?.textContent).toBe("魔理沙");
    expect(props.onExit).not.toHaveBeenCalled();
  });

  it("keeps prose, player speech, unclosed punctuation and HTML-like text literal", () => {
    const events: ObservationEvent[] = [
      { kind: "DIALOGUE_LINE", charaNum: 1, timestamp: 0, text: "等等！（小声）", form: "PRINTFORMDW" },
      { kind: "DIALOGUE_LINE", charaNum: 0, timestamp: 0, text: "等等！（小声）" },
      { kind: "DIALOGUE_LINE", charaNum: 1, timestamp: 0, text: "『<b>试试</b>（还没说完" },
    ];
    render(<InteractionBox state={makeState()} events={events} onExit={vi.fn()} />);
    const stream = screen.getByTestId("interaction-stream");
    for (let i = 0; i < 5; i++) fireEvent.click(stream);
    expect(stream.querySelectorAll(".kojo-text")).toHaveLength(1);
    expect(stream.querySelector(".kojo-focus, .kojo-aside, .kojo-lead, b")).toBeNull();
    expect(stream.textContent).toContain("『<b>试试</b>（还没说完");
  });

  it("colours other characters in spoken text without splitting the typewriter source", () => {
    vi.useFakeTimers();
    const state = makeState();
    const text = "霊夢、博丽灵梦、雾雨 魔理沙和魔理沙。小心文章，紫大人！";
    const { container } = render(<InteractionBox state={state} events={[
      { kind: "DIALOGUE_LINE", text, charaNum: 1, timestamp: 0, origin: "ai" },
    ]} onExit={vi.fn()} />);
    expect(container.querySelector("[data-kojo-mention]")).toBeNull();
    fireEvent.click(screen.getByTestId("interaction-stream"));
    const line = container.querySelector(".interaction-box__line")!;
    expect(line.textContent).toBe(`「${text}」`);
    const names = [...line.querySelectorAll<HTMLElement>("[data-kojo-mention]")];
    expect(names.map(el => el.textContent)).toEqual(["雾雨 魔理沙", "魔理沙", "紫"]);
    expect(names[0]?.style.color).toBe("rgb(255, 215, 0)");
  });

  it("skips prose and ambiguous aliases while distinguishing names without authored colours", () => {
    vi.useFakeTimers();
    const state = makeState();
    state.charas[9] = { ...state.charas[1]!, charaNum: 9, callName: "魔理沙" };
    const { container } = render(<InteractionBox state={state} events={[
      { kind: "DIALOGUE_LINE", text: "魔理沙与魅魔。", charaNum: 1, timestamp: 0 },
      { kind: "DIALOGUE_LINE", text: "留琴走了。", form: "PRINTFORMD", charaNum: 1, timestamp: 0 },
    ]} onExit={vi.fn()} />);
    fireEvent.click(screen.getByTestId("interaction-stream"));
    fireEvent.click(screen.getByTestId("interaction-stream"));
    fireEvent.click(screen.getByTestId("interaction-stream"));
    expect(container.textContent).toContain("留琴走了");
    expect([...container.querySelectorAll("[data-kojo-mention]")].map(el => el.textContent)).toEqual(["魅魔"]);
  });

  it("keeps a visible duel challenge open in the scene until the player answers", () => {
    vi.useFakeTimers();
    const respond = vi.fn(), read = vi.fn();
    render(<InteractionBox events={EVENTS} state={makeState()} presentation="scene"
      sessionId="duel" onExit={vi.fn()} onReadComplete={read} onRespondDuel={respond} />);
    fireEvent.click(screen.getByTestId("interaction-stream"));
    fireEvent.click(screen.getByTestId("interaction-stream"));
    act(() => { vi.runAllTimers(); });
    expect(read).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /接受挑战/ }));
    expect(respond).toHaveBeenCalledWith(true);
  });

  it("paces actual Moriya ten-pull results through suspense and individual prize cards", () => {
    const state = makeState();
    state.master.location = "守矢神社:社務所";
    state.time.tickValue = 600;
    state.master.state.BASE[BASE_ID.気力] = 100;
    state.moriyaOmikujiBox = Array.from({ length: 10 }, (_, i) => 200 + i);
    const result = moriyaOmikujiHandlerEntry.handler({
      state, actor: 0, target: 0, commandNo: 435, now: () => 0,
      rng: { next: () => 0, int: () => 0, pick: <T,>(items: readonly T[]) => items[0]! },
      promptAnswer: { kind: "pick_sequence", values: ["pay:yen:10"] },
    });
    render(<InteractionBox events={result.events} state={result.state} onExit={() => {}} />);
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("布施箱");
    expect(stream.textContent).not.toContain("十等奖");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("第 1 / 10 抽");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("端详");
    expect(stream.textContent).not.toContain("十等奖");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("积攒五枚");
    expect(stream.textContent).toContain("十等奖");
    expect(stream.textContent).not.toContain("第 2 / 10 抽");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("第 2 / 10 抽");
    expect(result.state.money).toBe(state.money - 27000);
  });

  it("allows a typed reply, respects composition and keeps the draft when the reply fails", async () => {
    const onFreeReply = vi.fn(async () => false);
    render(<InteractionBox events={[]} state={makeState()} onExit={() => {}} onFreeReply={onFreeReply}
      pendingChoice={{ options: [{ label: "「我来。」" }, { label: "仔细看看。" }] }} />);
    const input = screen.getByRole("textbox", { name: "自己回应" });
    fireEvent.change(input, { target: { value: " 我有个主意。 " } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    expect(onFreeReply).not.toHaveBeenCalled();
    await act(async () => { fireEvent.keyDown(input, { key: "Enter" }); });
    expect(onFreeReply).toHaveBeenCalledWith("我有个主意。");
    expect(input).toHaveValue(" 我有个主意。 ");
    expect(screen.getByText(/可以重试/)).toBeTruthy();
  });

  it("renders an AI choice and reveals only its selected presentation branch", () => {
    const events: ObservationEvent[] = [{
      kind: "DIALOGUE_LINE",
      timestamp: 0,
      charaNum: 1,
      text: "想问哪一件？",
      origin: "ai",
      aiChoice: {
        options: [
          { label: "近况", lines: [{ text: "最近很清闲。", form: "PRINTFORML" }] },
          { label: "工作", lines: [{ text: "工作堆成山了。", form: "PRINTFORML" }] },
        ],
      },
    }];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    expect(screen.getByTestId("interaction-ai-choice")).toBeTruthy();
    expect(screen.queryByText("要听什么？")).toBeNull();
    expect(screen.getByTestId("interaction-ai-choice-0").textContent).toContain("近况");
    fireEvent.click(screen.getByTestId("interaction-ai-choice-1"));
    expect(screen.getByTestId("interaction-stream").textContent).toContain("工作堆成山了");
    expect(screen.getByTestId("interaction-stream").textContent).not.toContain("最近很清闲");
  });

  it("reveals the selected AI branch only after persistence succeeds and permits retry on failure", async () => {
    let finish!: (ok: boolean) => void;
    const events: ObservationEvent[] = [{ kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, origin: "ai", text: "要一起去吗？",
      aiChoice: { options: [{ label: "去", lines: [{ text: "好，一起去。", form: "PRINTFORML" }] }, { label: "留下", lines: [{ text: "那就留下吧。", form: "PRINTFORML" }] }] } }];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}}
      onPickAiBranch={() => new Promise<boolean>(resolve => { finish = resolve; })} />);
    fireEvent.click(screen.getByTestId("interaction-ai-choice-0"));
    expect(screen.getByTestId("interaction-ai-choice-0")).toBeDisabled();
    expect(screen.getByTestId("interaction-stream").textContent).not.toContain("好，一起去");
    await act(async () => { finish(false); });
    expect(screen.getByTestId("interaction-ai-choice-0")).toBeEnabled();
    fireEvent.click(screen.getByTestId("interaction-ai-choice-0"));
    await act(async () => { finish(true); });
    expect(screen.getByTestId("interaction-stream").textContent).toContain("好，一起去");
  });

  it("shows the whole omikuji result card before the following character reaction", () => {
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "今日的幻存神签：第1签。", surface: "omikuji", tone: "auspicious" },
      { kind: "NARRATION", timestamp: 0, text: "愿望：会实现。", surface: "omikuji", tone: "auspicious" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "运气不错嘛。" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("愿望：会实现");
    expect(stream.textContent).not.toContain("运气不错嘛");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("运气不错嘛");
  });

  it("shows player-visible action narration before kojo", () => {
    render(<InteractionBox events={EVENTS} state={makeState()} onExit={() => {}} />);
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("攀谈");
    expect(stream.textContent).not.toContain("何の用だ");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("「何の用だ」");
  });

  it("renders the speaker portrait + colored name for a kojo reaction", () => {
    render(<InteractionBox events={EVENTS} state={makeState()} onExit={() => {}} />);
    expect(screen.getByTestId("interaction-portrait")).toBeTruthy();
    const name = screen.getByTestId("interaction-speaker-name");
    expect(name.textContent).toBe("霊夢");
    // 霊夢's 口上 color (@M_KOJO_COLOR_K1 = 0xff4500).
    expect(name.getAttribute("style") ?? "").toContain("255, 69, 0");
  });

  it("uses Doremy's generated authored color in the dialogue box", () => {
    const events: ObservationEvent[] = [
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 109, text: "梦境由我守护。" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    const line = screen
      .getByTestId("interaction-stream")
      .querySelector('[data-event-kind="DIALOGUE_LINE"]') as HTMLElement;
    // #109 Doremy = #EC3860 in the generated kojo color bundle.
    expect(line.style.color).toBe("rgb(236, 56, 96)");
  });

  it("reveals kojo lines one at a time on click (边点击边输出)", () => {
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "你给霊夢看了今天钓到的鱼。" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "ふぅん、案外まめなんだな。" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "へえ、なかなかの大物だな。" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("钓到的鱼");
    expect(stream.textContent).not.toContain("案外まめ");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("案外まめ");
    expect(stream.textContent).not.toContain("大物");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("大物");
  });

  it("falls back to narration when a command has no 口上 (master-only action)", () => {
    const events: ObservationEvent[] = [
      { kind: "COMMAND_ISSUED", timestamp: 0, actor: 0, commandNo: 419 },
      { kind: "NARRATION", timestamp: 0, text: "打了一桶水。" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("打了一桶水");
    // No kojo → no portrait column.
    expect(screen.queryByTestId("interaction-portrait")).toBeNull();
  });

  it("does not show migration-era English placeholder narration as player text", () => {
    const events: ObservationEvent[] = [
      { kind: "COMMAND_ISSUED", timestamp: 0, actor: 0, commandNo: 302 },
      { kind: "NARRATION", timestamp: 0, text: "玩家 gently touched 萃香" },
      { kind: "NARRATION", timestamp: 0, text: "玩家 chatted with 针妙丸 (ordinary)" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("……");
    expect(stream.textContent).not.toContain("gently touched");
    expect(stream.textContent).not.toContain("chatted");
  });

  it("never shows [command]/[system] debug events", () => {
    const events: ObservationEvent[] = [
      { kind: "COMMAND_ISSUED", timestamp: 0, actor: 0, commandNo: 416 },
      { kind: "STATUS_MESSAGE", timestamp: 0, source: "system", text: "好感度 +4" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "ありがと" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).not.toContain("[command]");
    expect(stream.textContent).not.toContain("[system]");
    expect(stream.textContent).toContain("ありがと");
  });

  it("only allows closing after the complete transcript is revealed", () => {
    const onExit = vi.fn();
    render(<InteractionBox events={EVENTS} state={makeState()} onExit={onExit} />);
    expect(screen.queryByTestId("interaction-exit-button")).toBeNull();
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    fireEvent.click(screen.getByTestId("interaction-exit-button"));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("does not allow closing while an asynchronous character reply is still arriving", () => {
    render(<InteractionBox events={[]} state={makeState()} onExit={() => {}} aiPending aiCharaNum={1} />);
    expect(screen.getByTestId("interaction-ai-pending")).toBeTruthy();
    expect(screen.queryByTestId("interaction-exit-button")).toBeNull();
  });

  it("shows command narration but keeps world ambient narration out of the interaction transcript", () => {
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "你向霊夢搭话。", presentation: "inline" },
      { kind: "NARRATION", timestamp: 0, text: "远处传来工作的声响。", presentation: "ambient" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "有事吗？" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("搭话");
    expect(stream.textContent).not.toContain("工作的声响");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("有事吗");
  });

  it("consumes DISPLAY_COM_IMAGE as a visual request, never as dialogue text", () => {
    const events: ObservationEvent[] = [
      { kind: "KOJO_HOST_EVENT", timestamp: 0, charaNum: 1, operation: "host-call", name: "DISPLAY_COM_IMAGE", args: [300], stringArgs: [] },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "こっちを見るな" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    expect(screen.getByTestId("interaction-portrait").getAttribute("data-kojo-com-image")).toBe("300");
    expect(screen.getByTestId("interaction-stream").textContent).not.toContain("DISPLAY_COM_IMAGE");
  });

  it("reveals the pre-choice transcript before showing a pending kojo choice", () => {
    render(
      <InteractionBox
        events={EVENTS}
        state={makeState()}
        onExit={() => {}}
        pendingChoice={{ options: [{ label: "[选择]" }] }}
        onPickChoice={() => {}}
      />,
    );
    expect(screen.queryByTestId("interaction-choice-row")).toBeNull();
    expect(screen.queryByTestId("interaction-exit-button")).toBeNull();
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(screen.getByTestId("interaction-choice-row")).toBeTruthy();
  });

  it("keeps an unavailable answer visible and skips it for Tab, arrows, numbers and clicks", () => {
    const pick = vi.fn(), close = vi.fn();
    const options = [{ label: "道歉" }, { label: "挑战", disabled: true }, { label: "离开" }, { label: "等候" }];
    render(<InteractionBox events={EVENTS} state={makeState()} onExit={close}
      pendingChoice={{ options }} onPickChoice={pick} />);
    const dialog = screen.getByRole("dialog");
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(dialog, { key: "3" });
    fireEvent.click(screen.getByTestId("interaction-skip-button"));
    const [first, blocked, third, last] = [0, 1, 2, 3].map(i => screen.getByTestId("interaction-choice-" + i));
    expect(blocked).toBeDisabled();
    expect(blocked.textContent).toBe("[2] 挑战");
    fireEvent.click(blocked);
    fireEvent.keyDown(dialog, { key: "2" });
    fireEvent.keyDown(dialog, { key: "4", repeat: true });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(close).not.toHaveBeenCalled();
    expect(pick).not.toHaveBeenCalled();
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(document.activeElement).toBe(third);
    fireEvent.keyDown(third, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: "3" });
    expect(pick).toHaveBeenCalledTimes(1);
    expect(pick).toHaveBeenCalledWith(2);
  });

  it("cancels only a cancellable question on Escape and restores the previous focus on close", () => {
    const pick = vi.fn(), close = vi.fn();
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    const view = render(<InteractionBox events={[]} state={makeState()} onExit={close} onPickChoice={pick}
      pendingChoice={{ options: [{ label: "接受" }, { label: "拒绝" }, { label: "取消回家" }], cancelIndex: 2 }} />);
    const dialog = screen.getByRole("dialog");
    fireEvent.mouseDown(screen.getByTestId("interaction-box"));
    fireEvent.click(screen.getByTestId("interaction-choice-0"), { detail: 2 });
    fireEvent.keyDown(dialog, { key: "Escape", repeat: true });
    expect(pick).not.toHaveBeenCalled();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(pick).toHaveBeenCalledTimes(1);
    expect(pick).toHaveBeenCalledWith(2);
    expect(close).not.toHaveBeenCalled();
    view.unmount();
    expect(document.activeElement).toBe(button);
    button.remove();
  });

  it("keeps long mobile transcripts scrollable without placing choices inside the transcript", () => {
    const longLine = "很长的角色台词。".repeat(120);
    render(
      <InteractionBox
        events={[{ kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: longLine }]}
        state={makeState()}
        onExit={() => {}}
        pendingChoice={{ options: [{ label: "继续交谈" }, { label: "暂且告辞" }] }}
        onPickChoice={() => {}}
      />,
    );

    const stream = screen.getByTestId("interaction-stream");
    const controls = screen.getByTestId("interaction-controls");
    const choices = screen.getByTestId("interaction-choice-row");
    expect(stream.contains(choices)).toBe(false);
    expect(controls.contains(choices)).toBe(true);
    expect(screen.getByTestId("interaction-choice-0").textContent).toBe("[1] 继续交谈");
    expect(screen.getByTestId("interaction-choice-1").textContent).toBe("[2] 暂且告辞");
    expect(screen.getByTestId("interaction-portrait")).toBeTruthy();
  });

  it("continues from the selected branch without replaying the revealed choice prelude", () => {
    const prelude: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "initial encounter opening" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "will you listen?" },
    ];
    const view = render(
      <InteractionBox
        sessionId="encounter:choice"
        events={prelude}
        state={makeState()}
        onExit={() => {}}
        pendingChoice={{ options: [{ label: "yes" }, { label: "no" }] }}
        onPickChoice={() => {}}
      />,
    );
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("initial encounter opening");
    expect(stream.textContent).not.toContain("will you listen?");
    expect(screen.queryByTestId("interaction-choice-row")).toBeNull();

    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("will you listen?");
    expect(screen.getByTestId("interaction-choice-row")).toBeTruthy();

    view.rerender(
      <InteractionBox
        sessionId="encounter:choice"
        events={[
          ...prelude,
          { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "then please keep listening" },
        ]}
        state={makeState()}
        onExit={() => {}}
      />,
    );
    expect(stream.textContent).toContain("initial encounter opening");
    expect(stream.textContent).toContain("will you listen?");
    expect(stream.textContent).not.toContain("then please keep listening");
    expect(screen.queryByTestId("interaction-choice-row")).toBeNull();

    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("then please keep listening");
  });

  it("submits direct VM INPUT values without inventing a dialogue line", () => {
    const pick = vi.fn();
    render(
      <InteractionBox
        events={EVENTS}
        state={makeState()}
        onExit={() => {}}
        pendingChoice={{ options: [], inputMode: "number" }}
        onPickChoice={pick}
      />,
    );
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    fireEvent.change(screen.getByTestId("interaction-choice-input"), { target: { value: "42" } });
    fireEvent.click(screen.getByTestId("interaction-choice-submit"));
    expect(pick).toHaveBeenCalledWith(42);
    expect(screen.getByTestId("interaction-stream").textContent).not.toContain("42");
  });

  it("submits text INPUT with Enter", () => {
    const pick = vi.fn();
    render(
      <InteractionBox
        events={EVENTS}
        state={makeState()}
        onExit={() => {}}
        pendingChoice={{ options: [], inputMode: "string" }}
        onPickChoice={pick}
      />,
    );
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    const input = screen.getByTestId("interaction-choice-input");
    fireEvent.change(input, { target: { value: "博丽灵梦" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(pick).toHaveBeenCalledWith("博丽灵梦");
  });

  it("shows an ellipsis placeholder when the sub-loop has no output yet", () => {
    render(<InteractionBox events={[]} state={makeState()} onExit={() => {}} />);
    expect(screen.getByTestId("interaction-stream").textContent).toContain("……");
  });

  it("resets line reveal when the dialogue session id changes", () => {
    const first = [
      { kind: "NARRATION", timestamp: 0, text: "first opening" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "first hidden" },
    ] satisfies ObservationEvent[];
    const second = [
      { kind: "NARRATION", timestamp: 0, text: "second opening" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "second hidden" },
    ] satisfies ObservationEvent[];
    const view = render(
      <InteractionBox sessionId="first" events={first} state={makeState()} onExit={() => {}} />,
    );
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(screen.getByTestId("interaction-stream").textContent).toContain("first hidden");

    view.rerender(
      <InteractionBox sessionId="second" events={second} state={makeState()} onExit={() => {}} />,
    );
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("second opening");
    expect(stream.textContent).not.toContain("second hidden");
  });
  it("types only the current authored line without auto-advancing the transcript", () => {
    const events: ObservationEvent[] = [
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "first line" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "second line" },
    ];
    render(
      <InteractionBox
        events={events}
        state={makeState()}
        onExit={() => {}}
        pendingChoice={{ options: [{ label: "continue" }] }}
      />,
    );
    const lines = screen.getByTestId("interaction-stream").querySelectorAll<HTMLParagraphElement>(
      '[data-event-kind="DIALOGUE_LINE"]',
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]!.dataset.streamState).toBe("typing");
  });
});

describe("InteractionBox ordering regression", () => {
  it("preserves runtime order when later narration follows kojo", () => {
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "伊川图谋着与心的身体接触" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "诶诶诶诶！！？" },
      { kind: "NARRATION", timestamp: 0, text: "魅魔正在吃饭。" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("身体接触");
    expect(stream.textContent).not.toContain("诶诶");
    expect(stream.textContent).not.toContain("吃饭");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("诶诶");
    expect(stream.textContent).not.toContain("吃饭");
    fireEvent.click(screen.getByTestId("interaction-more-button"));
    expect(stream.textContent).toContain("吃饭");
  });
});

// 实玩反馈 2026-07-05: 「跳过」= reveal 完当前 chara 的剩余口上（直到下一位说话者）。
// 单击跳过按钮一次到位，无需逐句 click。
describe("InteractionBox 跳过 (skip-current-speaker)", () => {
  it("reveals the current speaker's remaining lines in one click, stops at the next speaker", () => {
    const events: ObservationEvent[] = [
      // Stream reveal-start sequence (1 line shown on open):
      { kind: "NARRATION", timestamp: 0, text: "伊川向心伸出了手。" },
      // First speaker (霊夢) — 3 lines including intra-speaker narration:
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "你在干什么" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "别碰我" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "够了" },
      // Next speaker (魅魔) — should NOT be revealed by 跳过:
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 2, text: "我可没邀请你" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 2, text: "下次再来吧" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    // Open reveals the first line (narration). Click 继续 twice to land on the
    // first speaker — now we sit at "别碰我" with 3 more kojo + 2 from chara 2.
    fireEvent.click(screen.getByTestId("interaction-more-button")); // → "你在干什么"
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("你在干什么");
    // Now 跳过 should reveal ALL three chara-1 lines, stop before "我可没邀请你".
    fireEvent.click(screen.getByTestId("interaction-skip-button"));
    expect(stream.textContent).toContain("别碰我");
    expect(stream.textContent).toContain("够了");
    expect(stream.textContent).not.toContain("我可没邀请你");
    expect(stream.textContent).not.toContain("下次再来吧");
    // 继续 still appears because more lines (chara 2) remain hidden.
    expect(screen.getByTestId("interaction-more-button")).toBeTruthy();
  });

  it("falls back to revealing everything when no current speaker (narration-only box)", () => {
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "打了桶水。" },
      { kind: "NARRATION", timestamp: 0, text: "今天天气不错。" },
      { kind: "NARRATION", timestamp: 0, text: "继续往前走。" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    fireEvent.click(screen.getByTestId("interaction-skip-button"));
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("打了桶水");
    expect(stream.textContent).toContain("天气");
    expect(stream.textContent).toContain("继续往前");
    // All revealed → 继续 button gone.
    expect(screen.queryByTestId("interaction-more-button")).toBeNull();
    expect(screen.queryByTestId("interaction-skip-button")).toBeNull();
  });

  it("mid-stream narration between speakers is preserved (skip honors speaker boundary, not 段落)", () => {
    // 灵梦 has a 2-line reaction; an inline NARRATION follows it (still
    // attributed to chara 1's beat); THEN chara 2 speaks. The skip button
    // should include the inline NARRATION (it's part of the current beat).
    const events: ObservationEvent[] = [
      { kind: "NARRATION", timestamp: 0, text: "opening" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "灵梦A" },
      { kind: "NARRATION", timestamp: 0, text: "灵梦说完回头看了眼" }, // still her beat
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 1, text: "灵梦B" },
      { kind: "DIALOGUE_LINE", timestamp: 0, charaNum: 2, text: "魅魔X" },
    ];
    render(<InteractionBox events={events} state={makeState()} onExit={() => {}} />);
    fireEvent.click(screen.getByTestId("interaction-more-button")); // open → "灵梦A"
    fireEvent.click(screen.getByTestId("interaction-skip-button"));
    const stream = screen.getByTestId("interaction-stream");
    expect(stream.textContent).toContain("灵梦A");
    expect(stream.textContent).toContain("灵梦说完");
    expect(stream.textContent).toContain("灵梦B");
    expect(stream.textContent).not.toContain("魅魔X");
  });
});
