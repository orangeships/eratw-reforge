// @vitest-environment jsdom

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import CommandGrid from "./CommandGrid";
import type { SceneExit } from "../../../modernization/runtime/scene";

afterEach(cleanup);

const EXITS: SceneExit[] = [
  { commandNo: 10702, toLocation: "人間之里", label: "前往 人間之里" },
  { commandNo: 10703, toLocation: "自宅", label: "回到 自宅" },
];
const ACTIONS = [
  { commandNo: 301, label: "搭话", usable: true },
  { commandNo: 302, label: "递点心", usable: true },
];

describe("CommandGrid", () => {
  it("renders labels without exposing internal command numbers", () => {
    render(<CommandGrid exits={EXITS} actions={ACTIONS} onExit={() => {}} onAction={() => {}} />);
    expect(screen.getAllByTestId("exit-button")).toHaveLength(2);
    expect(screen.getAllByTestId("action-button")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "前往 人間之里" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "搭话" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "搭话" }).getAttribute("data-command-no")).toBe("301");
  });

  it("fires onExit with the exit commandNo", () => {
    const onExit = vi.fn();
    render(<CommandGrid exits={EXITS} actions={ACTIONS} onExit={onExit} onAction={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /回到 自宅/ }));
    expect(onExit).toHaveBeenCalledWith(10703);
  });

  it("fires onAction with the action commandNo", () => {
    const onAction = vi.fn();
    render(<CommandGrid exits={EXITS} actions={ACTIONS} onExit={() => {}} onAction={onAction} />);
    fireEvent.click(screen.getByRole("button", { name: /搭话/ }));
    expect(onAction).toHaveBeenCalledWith(301);
  });

  it("shows the explicit AI chat entry immediately after 会话 only when enabled", () => {
    const actions = [
      { commandNo: 300, label: "会话", usable: true },
      { commandNo: 301, label: "泡茶", usable: true },
    ];
    const onAiChat = vi.fn();
    const { rerender } = render(
      <CommandGrid exits={[]} actions={actions} onExit={() => {}} onAction={() => {}} />,
    );
    expect(screen.queryByTestId("ai-chat-button")).toBeNull();

    rerender(
      <CommandGrid
        exits={[]}
        actions={actions}
        onExit={() => {}}
        onAction={() => {}}
        aiChatEnabled
        onAiChat={onAiChat}
      />,
    );
    const chat = screen.getByTestId("ai-chat-button");
    expect(chat.textContent).toBe("对话（AI）");
    expect(screen.getByRole("button", { name: "会话" }).nextElementSibling).toBe(chat);
    fireEvent.click(chat);
    expect(onAiChat).toHaveBeenCalledTimes(1);
  });

  it("marks the take-along action as highlighted", () => {
    render(<CommandGrid exits={EXITS} actions={[
      { commandNo: 351, label: "带出去", usable: true, highlighted: true },
    ]} onExit={() => {}} onAction={() => {}} />);
    expect(screen.getByRole("button", { name: "带出去" }).className)
      .toContain("command-grid__btn--highlighted");
  });

  it("renders the generated L3 opening label as a distinct gold action", () => {
    render(<CommandGrid exits={EXITS} actions={[
      { commandNo: -30003, label: "赴庭院查看异响", usable: true, narrativeOpening: true },
    ]} onExit={() => {}} onAction={() => {}} />);
    const action = screen.getByRole("button", { name: "赴庭院查看异响" });
    expect(action.className).toContain("command-grid__btn--narrative-opening");
    expect(action.getAttribute("data-narrative-opening")).toBe("true");
  });

  it("renders a blocked action as disabled with its reason as tooltip", () => {
    const onAction = vi.fn();
    const actions = [
      { commandNo: 300, label: "会話", usable: true },
      { commandNo: 144, label: "放尿", usable: false, reason: "おもらし选项未开启。" },
    ];
    render(<CommandGrid exits={EXITS} actions={actions} onExit={() => {}} onAction={onAction} />);
    const blocked = screen.getByRole("button", { name: "放尿" });
    expect(blocked.hasAttribute("disabled")).toBe(true);
    expect(blocked.getAttribute("title")).toBe("おもらし选项未开启。");
    // disabled button → click does nothing.
    fireEvent.click(blocked);
    expect(onAction).not.toHaveBeenCalled();
    // usable one still fires.
    fireEvent.click(screen.getByRole("button", { name: "会話" }));
    expect(onAction).toHaveBeenCalledWith(300);
  });

  it("shows a placeholder when there are no exits", () => {
    render(<CommandGrid exits={[]} actions={ACTIONS} onExit={() => {}} onAction={() => {}} />);
    expect(screen.queryAllByTestId("exit-button")).toHaveLength(0);
    expect(screen.getByText("（无去处）")).toBeTruthy();
  });

  // -- Parity QA P-22: 移動 group is a "🗺 移动" map-toggle entry + cross-map
  //    外出 buttons (within-map destinations live on the map, not here). --
  it("with onOpenMap, renders a 移动 map-toggle + the (cross-map) exit buttons", () => {
    const onOpenMap = vi.fn();
    render(
      <CommandGrid
        exits={EXITS /* cross-map 外出 only */}
        actions={ACTIONS}
        onExit={() => {}}
        onAction={() => {}}
        onOpenMap={onOpenMap}
      />,
    );
    // The map-toggle entry is the primary 移動 control.
    const mapBtn = screen.getByTestId("open-map-button");
    expect(mapBtn.textContent).toContain("移动");
    fireEvent.click(mapBtn);
    expect(onOpenMap).toHaveBeenCalledTimes(1);
    // Cross-map exits still render as buttons alongside it.
    expect(screen.getAllByTestId("exit-button")).toHaveLength(2);
  });

  it("the map-toggle label flips to 返回场景 when mapOpen", () => {
    render(
      <CommandGrid
        exits={EXITS}
        actions={ACTIONS}
        onExit={() => {}}
        onAction={() => {}}
        onOpenMap={() => {}}
        mapOpen
      />,
    );
    expect(screen.getByTestId("open-map-button").textContent).toContain("返回场景");
  });

  it("with onOpenMap and no cross-map exits, shows only the map-toggle (no 无去处)", () => {
    render(
      <CommandGrid
        exits={[]}
        actions={ACTIONS}
        onExit={() => {}}
        onAction={() => {}}
        onOpenMap={() => {}}
      />,
    );
    expect(screen.getByTestId("open-map-button")).toBeTruthy();
    expect(screen.queryAllByTestId("exit-button")).toHaveLength(0);
    expect(screen.queryByText("（无去处）")).toBeNull();
  });
});
