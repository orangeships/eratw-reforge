// @vitest-environment jsdom

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import WorldMapView from "./WorldMapView";
import { GENERATED_MAP_ID_BY_PREFIX } from "../../../modernization/runtime/world/generated-map-prefixes.js";

afterEach(cleanup);

describe("WorldMapView — 外出 global hub (@OTHERREGIONS + COLOREDFIELD)", () => {
  it("links the list and field preview without issuing an outing until click", () => {
    const travel = vi.fn();
    render(<WorldMapView currentLocation="神社:参道" onTravel={travel} onClose={() => {}} />);
    const region = document.querySelector<HTMLElement>('.world-map__region[data-region="2"]')!;
    fireEvent.focus(region);
    expect(document.querySelector('.world-map__field [data-region="2"][data-preview]')).toBeTruthy();
    expect(travel).not.toHaveBeenCalled();
    fireEvent.click(region);
    expect(travel).toHaveBeenCalledTimes(1);
    expect(travel).toHaveBeenCalledWith(10702);
  });

  it("renders the COLOREDFIELD overview grid with region cells", () => {
    render(
      <WorldMapView currentLocation="神社:参道" onTravel={() => {}} onClose={() => {}} />,
    );
    // The field grid is present.
    expect(screen.getByTestId("world-map-field")).toBeTruthy();
    // Region numbered cells are tagged (MAPID 0-11 drawn on the field).
    const cells = screen.getAllByTestId("world-map-region");
    expect(cells.length).toBeGreaterThan(0);
  });

  it("disables the current region cell and marks it 当前", () => {
    render(
      <WorldMapView currentLocation="神社:参道" onTravel={() => {}} onClose={() => {}} />,
    );
    // MAPID 0 = 博麗神社 = current. Its cell is disabled (not clickable).
    const shrineCell = screen
      .getAllByTestId("world-map-region")
      .find((c) => c.getAttribute("data-region") === "0")!;
    expect(shrineCell).toBeTruthy();
    expect(shrineCell.getAttribute("title")).toContain("当前");
    // Not clickable → no onClick handler wired (cursor undefined).
    expect(shrineCell.style.cursor).toBe("");
  });


  it("recognizes every generated map family as the current built region", () => {
    const rootsByMapId = new Map<number, string>();
    for (const [root, mapId] of Object.entries(GENERATED_MAP_ID_BY_PREFIX)) {
      if (!rootsByMapId.has(mapId)) rootsByMapId.set(mapId, root);
    }

    for (const mapId of [5, 6, 7, 8, 9, 10]) {
      cleanup();
      render(
        <WorldMapView
          currentLocation={rootsByMapId.get(mapId)!}
          onTravel={() => {}}
          onClose={() => {}}
        />,
      );
      const current = screen
        .getAllByTestId("world-map-region-list")
        .find((button) => button.getAttribute("data-region") === String(mapId));
      expect(current).toBeDisabled();
    }
  });
  it("clicking a built region cell issues its cross-map commandNo", () => {
    const onTravel = vi.fn();
    render(
      <WorldMapView currentLocation="神社:参道" onTravel={onTravel} onClose={() => {}} />,
    );
    // MAPID 2 = 人間の里 = built, not current → clickable.
    const villageCell = screen
      .getAllByTestId("world-map-region")
      .find((c) => c.getAttribute("data-region") === "2")!;
    expect(villageCell.style.cursor).toBe("pointer");
    fireEvent.click(villageCell);
    expect(onTravel).toHaveBeenCalledWith(10702);
    // MAPID 4 = 迷途竹林 = built (Phase 7 P2) → clickable, issues 10706.
    const bambooCell = screen
      .getAllByTestId("world-map-region")
      .find((c) => c.getAttribute("data-region") === "4")!;
    expect(bambooCell.style.cursor).toBe("pointer");
    fireEvent.click(bambooCell);
    expect(onTravel).toHaveBeenCalledWith(10706);
  });

  it("the remaining unbuilt Makai region is not clickable", () => {
    const onTravel = vi.fn();
    render(
      <WorldMapView currentLocation="神社:参道" onTravel={onTravel} onClose={() => {}} />,
    );
    const makai = screen
      .getAllByTestId("world-map-region-list")
      .find((button) => button.getAttribute("data-region") === "11")!;
    expect(makai).toBeDisabled();
    fireEvent.click(makai);
    expect(onTravel).not.toHaveBeenCalled();
  });

  it("the text list below mirrors the regions (double entry)", () => {
    render(
      <WorldMapView currentLocation="神社:参道" onTravel={() => {}} onClose={() => {}} />,
    );
    const listBtns = screen.getAllByTestId("world-map-region-list");
    // 12 regions listed.
    expect(listBtns).toHaveLength(12);
    // Built + current: shrine (0) disabled (current), village (2) enabled.
    const shrine = listBtns.find((b) => b.getAttribute("data-region") === "0")!;
    expect(shrine).toBeDisabled();
    const village = listBtns.find((b) => b.getAttribute("data-region") === "2")!;
    expect(village).not.toBeDisabled();
    // Unbuilt: 魔法之森 (5) disabled.
    const makai = listBtns.find((b) => b.getAttribute("data-region") === "11")!;
    expect(makai).toBeDisabled();
  });

  it("返回场景 calls onClose", () => {
    const onClose = vi.fn();
    render(
      <WorldMapView currentLocation="神社:自室" onTravel={() => {}} onClose={onClose} />,
    );
    fireEvent.click(screen.getByTestId("world-map-close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
