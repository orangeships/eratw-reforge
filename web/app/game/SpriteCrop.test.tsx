// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import SpriteCrop from "./SpriteCrop";

afterEach(cleanup);

describe("SpriteCrop", () => {
  it("contains the full selected crop inside a bounded ASCII portrait slot", () => {
    render(<SpriteCrop source={{ sprite: "selected", src: "portraits/1.webp", rect: [360, 180, 180, 180] }} alt="灵梦" frameWidth={130} frameHeight={200} fit="contain" cropTestId="crop" imageTestId="sheet" />);
    const viewport = screen.getByTestId("crop").querySelector(".sprite-crop__viewport") as HTMLElement;
    expect(parseFloat(viewport.style.width)).toBeCloseTo(130);
    expect(parseFloat(viewport.style.height)).toBeCloseTo(130);
    expect(parseFloat(screen.getByTestId("sheet").style.left)).toBeCloseTo(-260);
    expect(parseFloat(screen.getByTestId("sheet").style.top)).toBeCloseTo(-130);
  });
  it("scales and offsets a non-zero XML crop rectangle", () => {
    render(
      <SpriteCrop
        source={{
          sprite: "立絵_裸_憤怒_1",
          src: "portraits/1.webp",
          rect: [360, 180, 180, 180],
        }}
        alt="灵梦"
        cropTestId="crop"
        imageTestId="sheet"
      />,
    );

    const crop = screen.getByTestId("crop");
    const viewport = crop.querySelector(".sprite-crop__viewport") as HTMLElement;
    const sheet = screen.getByTestId("sheet") as HTMLImageElement;

    // Cover the tall 130x200 portrait slot: the square crop becomes 200x200,
    // and the outer frame clips the horizontal overflow symmetrically.
    expect(parseFloat(viewport.style.width)).toBeCloseTo(200);
    expect(parseFloat(viewport.style.height)).toBeCloseTo(200);
    expect(parseFloat(sheet.style.left)).toBeCloseTo(-400);
    expect(parseFloat(sheet.style.top)).toBeCloseTo(-200);
    expect(sheet.style.transform).toBe("scale(1.1111111111111112)");
    expect(crop.getAttribute("role")).toBe("img");
    expect(crop.getAttribute("aria-label")).toBe("灵梦");
  });
});
