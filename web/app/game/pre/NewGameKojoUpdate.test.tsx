// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { NewGameKojoUpdateResult } from "../../../../modernization/runtime/index.js";
import NewGameKojoUpdate from "./NewGameKojoUpdate";

afterEach(cleanup);

function result(patch: Partial<NewGameKojoUpdateResult>): NewGameKojoUpdateResult {
  return {
    state: {} as NewGameKojoUpdateResult["state"],
    status: "no-change",
    lines: [],
    pending: null,
    diagnostics: [],
    committedEffects: 0,
    ...patch,
  };
}

describe("NewGameKojoUpdate", () => {
  it("shows only the new suffix when a multi-step UPDATE_K choice replays its prefix", () => {
    const onResolve = vi.fn((_charaNum: number, choices: readonly number[]) => result({
      status: "pending",
      lines: choices.length === 0
        ? [{ form: "PRINTW", line: 1, text: "开场只显示一次" }]
        : [
            { form: "PRINTW", line: 1, text: "开场只显示一次" },
            { form: "PRINTW", line: 2, text: "第二步问题" },
          ],
      pending: { line: 3, options: [{ label: "继续" }] },
    }));
    render(<NewGameKojoUpdate candidates={[{ charaNum: 62, callName: "辉夜" }]} onResolve={onResolve} onDone={() => {}} />);
    fireEvent.click(screen.getByTestId("kojo-update-start"));
    expect(screen.getByText("开场只显示一次")).toBeTruthy();
    fireEvent.click(screen.getByTestId("kojo-update-choice"));
    expect(screen.queryByText("开场只显示一次")).toBeNull();
    expect(screen.getByText("第二步问题")).toBeTruthy();
  });

  it("auto-passes simple updates and pauses only at an authored choice", () => {
    const onDone = vi.fn();
    const onResolve = vi.fn((charaNum: number, choices: readonly number[]) => {
      if (charaNum === 1) {
        return result({
          lines: [{ form: "PRINTW", line: 1, text: "灵梦已初始化" }],
        });
      }
      if (choices.length === 0) {
        return result({
          status: "pending",
          lines: [{ form: "PRINTW", line: 2, text: "选择称呼" }],
          pending: {
            line: 3,
            options: [{ label: "朋友" }, { label: "客人" }],
          },
        });
      }
      return result({
        status: "applied",
        lines: [{ form: "PRINTW", line: 4, text: choices[0] === 0 ? "朋友" : "客人" }],
        committedEffects: 1,
      });
    });

    render(
      <NewGameKojoUpdate
        candidates={[
          { charaNum: 1, callName: "灵梦" },
          { charaNum: 2, callName: "露米娅" },
        ]}
        onResolve={onResolve}
        onDone={onDone}
      />,
    );

    fireEvent.click(screen.getByTestId("kojo-update-start"));
    expect(screen.getByText("灵梦已初始化")).toBeTruthy();
    expect(screen.getByText("选择称呼")).toBeTruthy();
    expect(screen.getAllByTestId("kojo-update-choice")).toHaveLength(2);

    fireEvent.click(screen.getAllByTestId("kojo-update-choice")[0]!);
    expect(screen.getByText("朋友")).toBeTruthy();
    fireEvent.click(screen.getByTestId("kojo-update-done"));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("lets the player skip the remaining character updates", () => {
    render(
      <NewGameKojoUpdate
        candidates={[{ charaNum: 1, callName: "灵梦" }]}
        onResolve={() => result({
          status: "pending",
          pending: { line: 1, options: [{ label: "选项" }] },
        })}
        onDone={() => {}}
      />,
    );
    fireEvent.click(screen.getByTestId("kojo-update-start"));
    fireEvent.click(screen.getByTestId("kojo-update-skip-all"));
    expect(screen.getByTestId("kojo-update-done")).toBeTruthy();
    expect(screen.getByText("已跳过")).toBeTruthy();
  });

  it("keeps the started roster when live route discovery changes the candidates", () => {
    const onDone = vi.fn();
    const onResolve = vi.fn((charaNum: number, choices: readonly number[]) => {
      if (charaNum === 1 && choices.length === 0) {
        return result({
          status: "pending",
          pending: { line: 1, options: [{ label: "确认" }] },
        });
      }
      return result({
        status: "applied",
        lines: [{ form: "PRINTW", line: charaNum, text: `角色${charaNum}完成` }],
        committedEffects: 1,
      });
    });

    const view = render(
      <NewGameKojoUpdate
        candidates={[
          { charaNum: 1, callName: "灵梦" },
          { charaNum: 2, callName: "露米娅" },
        ]}
        onResolve={onResolve}
        onDone={onDone}
      />,
    );

    fireEvent.click(screen.getByTestId("kojo-update-start"));
    // The store can re-render the parent with a freshly discovered live list
    // after UPDATE_K changes the route. The active initialization session must
    // still finish the roster it started with.
    view.rerender(
      <NewGameKojoUpdate
        candidates={[]}
        onResolve={onResolve}
        onDone={onDone}
      />,
    );
    fireEvent.click(screen.getByTestId("kojo-update-choice"));

    expect(screen.getByText("角色2完成")).toBeTruthy();
    expect(screen.getByTestId("kojo-update-done")).toBeTruthy();
  });

  it("marks a throwing character unsupported and continues the roster", () => {
    const onResolve = vi.fn((charaNum: number) => {
      if (charaNum === 1) throw new Error("adapter failed");
      return result({
        lines: [{ form: "PRINTW", line: 1, text: "second completed" }],
      });
    });

    const view = render(
      <NewGameKojoUpdate
        candidates={[
          { charaNum: 1, callName: "first" },
          { charaNum: 2, callName: "second" },
        ]}
        onResolve={onResolve}
        onDone={() => {}}
      />,
    );

    fireEvent.click(screen.getByTestId("kojo-update-start"));

    expect(screen.getByText("初始化发生错误，已安全跳过：adapter failed")).toBeTruthy();
    expect(screen.getByText("second completed")).toBeTruthy();
    expect(view.container.querySelector('li[data-status="active"]')).toBeNull();
    expect(view.container.querySelector('li[data-status="unsupported"]')).toBeTruthy();
    expect(screen.getByTestId("kojo-update-done")).toBeTruthy();
  });
});
