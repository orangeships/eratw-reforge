// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { buildEmptyGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { setDishMenu } from "../../../modernization/runtime/state/dish-menu.js";
import { pickOne } from "../../../modernization/runtime/command/prompt.js";
import { CookingStation } from "./CookingStation.js";

vi.mock("./pixel/station-art.js", () => ({ drawMeal: vi.fn() }));
afterEach(() => {
  cleanup();
  setDishMenu(null);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("moves through half the cooking meter in about a second, pauses and changes speed", () => {
  vi.useFakeTimers({ toFake: ["performance", "requestAnimationFrame", "cancelAnimationFrame"] });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
  setDishMenu({ dishes: { 101: {
    no: 101, name: "飯団", type: "軽食", skillLv: 0, time: 10, maxLimit: 120,
    taste: "和食/米/咸/", comment: "", ingredientCategory: "汎用",
    ingredients: [{ id: 81, name: "平价食材", rank: 1 }], uncookable: false,
  } } });
  render(<CookingStation state={buildEmptyGameState()} target={0}
    selections={["type:1", "dish:101", "ingredient:81", "drug:0", "additive:0"]}
    spec={pickOne("制作", [{ id: "commit:yes", label: "制作" }])} onPick={vi.fn()} />);
  fireEvent.click(screen.getByText("亲手制作"));
  const read = () => Number(screen.getByRole("meter").getAttribute("aria-valuenow"));
  act(() => vi.advanceTimersByTime(1000));
  expect(read()).toBe(55);
  fireEvent.click(screen.getByText("暂停"));
  act(() => vi.advanceTimersByTime(1000));
  expect(read()).toBe(55);
  fireEvent.click(screen.getByText(/^(旺火|快)$/));
  fireEvent.click(screen.getByText("继续"));
  act(() => vi.advanceTimersByTime(400));
  expect(read()).toBeGreaterThan(86);
});
