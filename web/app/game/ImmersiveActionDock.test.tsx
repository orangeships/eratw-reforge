// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ImmersiveActionDock from "./ImmersiveActionDock.js";

describe("ImmersiveActionDock", () => {
  afterEach(cleanup);
  const props = () => ({
    actions: [
      { commandNo: 300, label: "交谈", usable: true as const },
      { commandNo: 403, label: "休息", usable: true as const },
    ],
    hasMap: true,
    mapOpen: false,
    movementBlocked: false,
    secondaryOpen: false,
    timeStopped: false,
    onAction: vi.fn(),
    onOpenMap: vi.fn(),
    onToggleTimeStop: vi.fn(),
    onToggleSecondary: vi.fn(),
  });

  it("shows labels without exposing command ids", () => {
    render(<ImmersiveActionDock {...props()} />);
    expect(screen.getByTestId("immersive-action-dock")).toHaveTextContent("交谈");
    expect(screen.getByTestId("immersive-action-dock")).not.toHaveTextContent("300");
    expect(screen.getByTestId("immersive-action-dock")).not.toHaveTextContent("现在可以");
    expect(screen.getByTestId("immersive-action-dock")).not.toHaveTextContent("对象：");
  });

  it("routes primary and secondary actions", () => {
    const next = props();
    render(<ImmersiveActionDock {...next} />);
    fireEvent.click(screen.getAllByTestId("immersive-action-button")[0]!);
    fireEvent.click(screen.getByTestId("immersive-map-button"));
    fireEvent.click(screen.getByTestId("immersive-secondary-toggle"));
    expect(next.onAction).toHaveBeenCalledWith(300);
    expect(next.onOpenMap).toHaveBeenCalledTimes(1);
    expect(next.onToggleSecondary).toHaveBeenCalledTimes(1);
  });

  it("keeps time stop in secondary tools unless it is active", () => {
    const next = props();
    const { rerender } = render(<ImmersiveActionDock {...next} />);
    expect(screen.queryByTestId("immersive-time-stop")).toBeNull();

    rerender(<ImmersiveActionDock {...next} secondaryOpen />);
    fireEvent.click(screen.getByTestId("immersive-time-stop"));
    expect(next.onToggleTimeStop).toHaveBeenCalledTimes(1);

    rerender(<ImmersiveActionDock {...next} timeStopped />);
    expect(screen.getByTestId("immersive-time-stop")).toHaveTextContent("解除时间停止");
  });
});
