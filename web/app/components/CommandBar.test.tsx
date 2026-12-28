// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AgentIntent } from "../../../modernization/schemas/types.js";
import CommandBar from "./CommandBar.js";

afterEach(() => {
  cleanup();
});

function renderBar(props?: { onSubmit?: (intent: AgentIntent) => void; disabled?: boolean }) {
  const onSubmit = props?.onSubmit ?? vi.fn();
  render(<CommandBar onSubmit={onSubmit} disabled={props?.disabled} />);
  return { onSubmit };
}

describe("CommandBar", () => {
  it("renders an input and a submit button", () => {
    renderBar();
    expect(screen.getByTestId("command-input")).toBeInTheDocument();
    expect(screen.getByTestId("command-submit")).toBeInTheDocument();
  });

  it("submits a NOOP intent when the user types 'noop'", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderBar();
    await user.type(screen.getByTestId("command-input"), "noop");
    await user.click(screen.getByTestId("command-submit"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      kind: "NOOP",
      reason: "user typed noop",
    });
  });

  it("submits a NOOP intent when the user submits an empty input (per spec)", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderBar();
    // Don't type anything — just click submit.
    await user.click(screen.getByTestId("command-submit"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      kind: "NOOP",
      reason: "user typed noop",
    });
    expect(screen.queryByTestId("command-error")).toBeNull();
  });

  it("submits an ISSUE_COMMAND intent (commandNo=300) when the user types 'talk'", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderBar();
    await user.type(screen.getByTestId("command-input"), "talk");
    await user.click(screen.getByTestId("command-submit"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      kind: "ISSUE_COMMAND",
      actor: 0,
      commandNo: 300,
    });
  });

  it("treats mixed-case 'NoOp' as a NOOP intent", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderBar();
    await user.type(screen.getByTestId("command-input"), "NoOp");
    await user.click(screen.getByTestId("command-submit"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      kind: "NOOP",
      reason: "user typed noop",
    });
  });

  it("does not call onSubmit for an unknown command; shows inline error", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderBar();
    await user.type(screen.getByTestId("command-input"), "garbage");
    await user.click(screen.getByTestId("command-submit"));
    expect(onSubmit).not.toHaveBeenCalled();
    const err = screen.getByTestId("command-error");
    expect(err).toBeInTheDocument();
    expect(err).toHaveTextContent("unknown command: garbage");
  });

  it("clears the input after a successful submit", async () => {
    const user = userEvent.setup();
    renderBar();
    const input = screen.getByTestId("command-input") as HTMLInputElement;
    await user.type(input, "noop");
    await user.click(screen.getByTestId("command-submit"));
    expect(input.value).toBe("");
  });

  it("blocks submission when disabled=true", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderBar({ disabled: true });
    const input = screen.getByTestId("command-input") as HTMLInputElement;
    const button = screen.getByTestId("command-submit") as HTMLButtonElement;
    expect(input).toBeDisabled();
    expect(button).toBeDisabled();
    // Attempting to click the disabled button must NOT trigger submit.
    await user.click(button);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
