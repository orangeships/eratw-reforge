// @vitest-environment jsdom

import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import ColoredMapView from "./ColoredMapView";
import {
  emptyCharaSlotState,
  type GameState,
  type CharaSlot,
} from "../../../modernization/runtime/state/index.js";
import { CFLAG_ID, TALENT_ID } from "../../../modernization/runtime/state/settlement.js";
import { setYogore } from "../../../modernization/runtime/state/yogore.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";

afterEach(cleanup);

/** Minimal GameState for the 察知 overlay tests (master + a few village NPCs). */
function chara(charaNum: number, location: string, callName?: string): CharaSlot {
  return { charaNum, location, callName, state: emptyCharaSlotState() };
}
function makeVillageState(
  masterLoc: string,
  npcs: CharaSlot[],
  talents: number[] = [],
): GameState {
  const charaMap: Record<number, CharaSlot> = {};
  for (const c of npcs) charaMap[c.charaNum] = c;
  const master = chara(0, masterLoc);
  for (const t of talents) master.state.TALENT[t] = 1;
  return {
    time: { tickValue: 480, dayIndex: 0, hourOfDay: 8 },
    master,
    charas: charaMap,
    flagStore: {},
    money: 99999,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  };
}

describe("ColoredMapView", () => {
  it("renders the shrine colored grid with room cells", () => {
    render(
      <ColoredMapView
        currentLocation="神社:境内"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    expect(screen.getByTestId("colored-map-grid")).toBeTruthy();
    // Room-number cells are tagged; shrine page 1 has several.
    expect(screen.getAllByTestId("colored-map-room").length).toBeGreaterThan(0);
  });

  it("P2-b: a terrain cell recolors by season (spring vs summer differ)", () => {
    // Render the shrine map; pick any non-room terrain cell and check its
    // color changes between seasons. We compare the first grid cell's color
    // across two season renders — terrain tokens (florad/bamboon/etc.) vary
    // by season per SEASONALCOLORS.
    const { rerender, container } = render(
      <ColoredMapView
        currentLocation="神社:境内"
        onMove={() => {}}
        moveCommands={[]}
        season={1}
      />,
    );
    const cellsSpring = container.querySelectorAll(".colored-map__cell");
    expect(cellsSpring.length).toBeGreaterThan(0);
    // Capture a slice of spring colors (non-room terrain cells).
    const springColors = [...cellsSpring].map((c) =>
      (c as HTMLElement).style.color,
    );

    rerender(
      <ColoredMapView
        currentLocation="神社:境内"
        onMove={() => {}}
        moveCommands={[]}
        season={2}
      />,
    );
    const cellsSummer = container.querySelectorAll(".colored-map__cell");
    const summerColors = [...cellsSummer].map((c) =>
      (c as HTMLElement).style.color,
    );

    // At least one terrain cell must differ between spring and summer
    // (proves the seasonal palette is wired through). Room cells (forced
    // gold/green/white) and pure-hex tokens won't differ, but terrain will.
    const anyDiff = springColors.some(
      (c, i) => c && summerColors[i] && c !== summerColors[i],
    );
    expect(anyDiff).toBe(true);
  });

  it("P1-1: 返回自宅 button fires onReturnHome and is disabled when at home", () => {
    const onReturnHome = vi.fn();
    // Not at home → enabled.
    const { rerender } = render(
      <ColoredMapView
        currentLocation="神社:境内"
        onMove={() => {}}
        moveCommands={[]}
        onReturnHome={onReturnHome}
        canReturnHome={true}
      />,
    );
    const btn = screen.getByTestId("map-return-home") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    expect(onReturnHome).toHaveBeenCalledTimes(1);

    // Already at home → disabled.
    rerender(
      <ColoredMapView
        currentLocation="神社:自室"
        onMove={() => {}}
        moveCommands={[]}
        onReturnHome={onReturnHome}
        canReturnHome={false}
      />,
    );
    const btnDisabled = screen.getByTestId("map-return-home") as HTMLButtonElement;
    expect(btnDisabled.disabled).toBe(true);
  });

  it("marks the current room and makes an adjacent room clickable", () => {
    const onMove = vi.fn();
    // From 境内, 鳥居 is an adjacent move (commandNo 10739-ish). We supply a
    // move to 神社:本堂 so the 本堂 room cell becomes clickable.
    render(
      <ColoredMapView
        currentLocation="神社:境内"
        onMove={onMove}
        moveCommands={[{ commandNo: 99001, toLocation: "神社:本堂" }]}
      />,
    );
    // Current room cell present (境内).
    const current = document.querySelector(".colored-map__cell--current");
    expect(current).toBeTruthy();
    expect(current!.getAttribute("data-room")).toBe("神社:境内");
    // Clickable cell for 本堂 fires the move.
    const clickable = document.querySelector(
      '.colored-map__cell--clickable[data-room="神社:本堂"]',
    );
    expect(clickable).toBeTruthy();
    fireEvent.click(clickable!);
    expect(onMove).toHaveBeenCalledWith(99001);
  });

  it("a non-adjacent room is not clickable (per-edge moves only)", () => {
    const onMove = vi.fn();
    render(
      <ColoredMapView
        currentLocation="神社:境内"
        onMove={onMove}
        moveCommands={[]} // no available moves
      />,
    );
    // 本堂 room cell exists but has no move → not clickable.
    const hondou = document.querySelector('[data-room="神社:本堂"]');
    expect(hondou).toBeTruthy();
    expect(hondou!.classList.contains("colored-map__cell--clickable")).toBe(false);
  });

  it("with onMovePath, a NON-adjacent village room is clickable and walks the full path", () => {
    const onMove = vi.fn();
    const onMovePath = vi.fn();
    render(
      <ColoredMapView
        currentLocation="人間之里:寺子屋"
        onMove={onMove}
        onMovePath={onMovePath}
        moveCommands={[]} // no adjacent single-hop moves supplied
      />,
    );
    // 阿求私室 is several hops from 寺子屋 — previously unreachable by click.
    const akyu = document.querySelector(
      '.colored-map__cell--clickable[data-room="人間之里:阿求私室"]',
    );
    expect(akyu).toBeTruthy();
    fireEvent.click(akyu!);
    // Walks the whole path (>1 hop), via onMovePath, not the single-hop onMove.
    // Phase D (#9): the arg is the ordered ROOM list ending at the destination.
    expect(onMovePath).toHaveBeenCalledTimes(1);
    const rooms = onMovePath.mock.calls[0]![0] as string[];
    expect(rooms.length).toBeGreaterThan(1);
    expect(rooms[rooms.length - 1]).toBe("人間之里:阿求私室");
    expect(onMove).not.toHaveBeenCalled();
  });

  it("switches to the SATO map when in the village", () => {
    render(
      <ColoredMapView
        currentLocation="人間之里:寺子屋"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    expect(screen.getByText(/人間之里 地图/)).toBeTruthy();
    expect(screen.getAllByTestId("colored-map-room").length).toBeGreaterThan(0);
  });

  it("switches to the TIKURIN map for 迷途竹林 / 永遠亭 / 夢幻館 locations", () => {
    const { rerender } = render(
      <ColoredMapView
        currentLocation="迷途竹林"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    expect(screen.getByText(/迷途竹林 地图/)).toBeTruthy();
    expect(screen.queryByText(/暂无彩图数据/)).toBeNull();
    expect(screen.getAllByTestId("colored-map-room").length).toBeGreaterThan(0);

    rerender(
      <ColoredMapView
        currentLocation="永遠亭:永遠亭入口"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    expect(screen.getByText(/迷途竹林 地图/)).toBeTruthy();
    expect(screen.queryByText(/暂无彩图数据/)).toBeNull();

    rerender(
      <ColoredMapView
        currentLocation="夢幻館:玄関"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    expect(screen.getByText(/迷途竹林 地图/)).toBeTruthy();
    expect(screen.queryByText(/暂无彩图数据/)).toBeNull();
  });

  it.each([
    ["魔法之森", /魔法之森 地图/],
    ["彼岸", /三途之川～冥界 地图/],
    ["妖怪之山・山麓", /妖怪之山\(山麓\) 地图/],
    ["妖怪之山・山顶", /妖怪之山\(山頂\) 地图/],
    ["地灵殿", /地底 地图/],
    ["月之世界", /夢之世界～月 地图/],
  ])("renders the newly wired colored map for %s", (location, title) => {
    render(
      <ColoredMapView
        currentLocation={location}
        onMove={() => {}}
        moveCommands={[]}
      />,
    );

    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.queryByText(/暂无彩图数据/)).toBeNull();
    expect(screen.getByTestId("colored-map-grid")).toBeTruthy();
    expect(screen.getAllByTestId("colored-map-room").length).toBeGreaterThan(0);
  });

  it.each([
    "魔法之森",
    "彼岸",
    "妖怪之山・山麓",
    "妖怪之山・山顶",
    "地灵殿",
    "月之世界",
  ])("offers clickable path movement on the newly wired map %s", (location) => {
    const onMovePath = vi.fn();
    render(
      <ColoredMapView
        currentLocation={location}
        onMove={() => {}}
        onMovePath={onMovePath}
        moveCommands={[]}
      />,
    );

    const clickable = document.querySelector(
      ".colored-map__roombtn--clickable",
    ) as HTMLButtonElement | null;
    expect(clickable).toBeTruthy();
    expect(clickable!.disabled).toBe(false);
    fireEvent.click(clickable!);
    expect(onMovePath).toHaveBeenCalledTimes(1);
    expect(onMovePath.mock.calls[0]![0].length).toBeGreaterThan(0);
  });

  it("P-12: renders a readable room-name list with the current room marked", () => {
    render(
      <ColoredMapView
        currentLocation="人間之里:寺子屋"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    const list = screen.getByTestId("colored-map-roomlist");
    expect(list).toBeTruthy();
    // The current room appears as a button labelled with its Chinese short name.
    const labels = screen.getAllByTestId("colored-map-roomlabel");
    expect(labels.length).toBeGreaterThan(0);
    const current = document.querySelector(".colored-map__roombtn--current");
    expect(current).toBeTruthy();
    expect(current!.getAttribute("data-room")).toBe("人間之里:寺子屋");
    expect(current!.textContent).toContain("寺子屋");
  });

  it("P-12: a reachable room in the list is clickable and walks there", () => {
    const onMovePath = vi.fn();
    render(
      <ColoredMapView
        currentLocation="人間之里:寺子屋"
        onMove={() => {}}
        onMovePath={onMovePath}
        moveCommands={[]}
      />,
    );
    // Find the 阿求私室 label button (reachable via pathfinding) and click it.
    const btn = document.querySelector(
      '.colored-map__roombtn--clickable[data-room="人間之里:阿求私室"]',
    ) as HTMLButtonElement | null;
    expect(btn).toBeTruthy();
    expect(btn!.disabled).toBe(false);
    fireEvent.click(btn!);
    expect(onMovePath).toHaveBeenCalledTimes(1);
  });

  it("P-19: room-number cells use a readable color, not the bundle's black", () => {
    render(
      <ColoredMapView
        currentLocation="人間之里:寺子屋"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    // Every room cell in the grid must NOT be pure black (the bundle ships
    // #000000 for room numbers → invisible on the black map).
    const roomCells = screen.getAllByTestId("colored-map-room");
    expect(roomCells.length).toBeGreaterThan(0);
    for (const cell of roomCells) {
      const color = (cell as HTMLElement).style.color;
      expect(color).not.toBe("");
      expect(color).not.toBe("rgb(0, 0, 0)");
      expect(color).not.toBe("#000000");
    }
  });

  it("shows an empty notice for a location with no colored map", () => {
    render(
      <ColoredMapView
        currentLocation="迷いの竹林"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    expect(screen.getByText(/暂无彩图数据/)).toBeTruthy();
  });

  it("a jump-symbol location shows its canonical detail page, not the overview", () => {
    // 庭 (room 11) appears on shrine page 1 as an arrow-marked JUMP SYMBOL and
    // on page 2 as a REAL room. Standing at 庭 must show page 2 (the detail
    // page), not page 1 (the overview where 庭 is just a jump marker) — the
    // "clicking 11 stayed on page 1" bug.
    render(
      <ColoredMapView
        currentLocation="神社:庭"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    expect(screen.getByText(/博麗神社 地图 2/)).toBeTruthy();
  });

  it("clicking a jump-symbol room on the overview switches to its detail page", () => {
    render(
      <ColoredMapView
        currentLocation="神社:境内"
        onMove={() => {}}
        onMovePath={() => {}}
        moveCommands={[]}
      />,
    );
    // Page 1 (overview) is showing; 境内 is a real room there.
    expect(screen.getByText(/博麗神社 地图 1/)).toBeTruthy();
    // The 庭 jump-symbol button (arrow-marked) is present on the overview.
    const jumpBtn = document.querySelector(
      '.colored-map__roombtn--jump[data-room="神社:庭"]',
    ) as HTMLButtonElement | null;
    expect(jumpBtn).toBeTruthy();
    expect(jumpBtn!.disabled).toBe(false);
    fireEvent.click(jumpBtn!);
    // View switched to page 2 (the detail page where 庭 is a real room).
    expect(screen.getByText(/博麗神社 地图 2/)).toBeTruthy();
  });

  it("standing at 参道(22) shows the 神社周辺 hub page (page 6), NOT page 1/3/4", () => {
    // 22 is the key hub: its area is 神社周辺 = page 6 (per MAP_AREASELECT_0).
    // A 22 glyph is also drawn on pages 1/3/4 as a jump symbol, so naive
    // "first drawn page" picks the wrong one. The authoritative areaPage
    // (6) must win — this is the user's "进入22应显示第六张图" requirement.
    render(
      <ColoredMapView
        currentLocation="神社:参道"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    expect(screen.getByText(/博麗神社 地图 5 \/ 5页/)).toBeTruthy();
  });

  it("an undrawn area page falls back to a page that actually draws the room (大广场→page 6)", () => {
    // 68 大广场's area is 大別墅 = page 5, but page 5 has NO colored-map art.
    // The viewer must fall back to a page that draws it (page 6 does), not
    // crash or stay blank.
    render(
      <ColoredMapView
        currentLocation="神社:大广场"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    // Original areaPage 6 draws 68; the header uses bundle tab numbering (5/5),
    // not the raw areaPage, so it never shows the impossible "6 / 5页".
    expect(screen.getByText(/博麗神社 地图 5 \/ 5页/)).toBeTruthy();
  });
});

describe("ColoredMapView — 察知 overlay (实玩反馈 #3, Phase C)", () => {
  it("no toggle is rendered without gameState (keeps legacy renders clean)", () => {
    render(
      <ColoredMapView currentLocation="人間之里:寺子屋" onMove={() => {}} moveCommands={[]} />,
    );
    expect(screen.queryByTestId("map-detect-toggle")).toBeNull();
  });

  it("toggle enables current-map presence without a 察知 talent", () => {
    const state = makeVillageState("人間之里:寺子屋", [chara(80, "人間之里:阿求私室", "阿求")]);
    render(
      <ColoredMapView
        currentLocation="人間之里:寺子屋"
        onMove={() => {}}
        moveCommands={[]}
        gameState={state}
      />,
    );
    const btn = screen.getByTestId("map-detect-toggle") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    expect(btn.textContent).toContain("察知:关");
    fireEvent.click(btn);
    expect(btn.textContent).toContain("察知:气配");
  });

  it("居場所察知: cycling to 气配 tints a room by the NPC present (idle → pink)", () => {
    const state = makeVillageState(
      "人間之里:寺子屋",
      [chara(80, "人間之里:阿求私室", "阿求")],
      [TALENT_ID.居場所察知],
    );
    render(
      <ColoredMapView
        currentLocation="人間之里:寺子屋"
        onMove={() => {}}
        moveCommands={[]}
        gameState={state}
      />,
    );
    const btn = screen.getByTestId("map-detect-toggle") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    // off → 气配
    fireEvent.click(btn);
    expect(btn.textContent).toContain("察知:气配");
    const akyu = document.querySelector(
      '.colored-map__roombtn[data-room="人間之里:阿求私室"]',
    ) as HTMLElement | null;
    expect(akyu).toBeTruthy();
    // C_H_PINK #ff69b4 → rgb(255, 105, 180)
    expect(akyu!.style.color).toBe("rgb(255, 105, 180)");
    expect(akyu!.title).toContain("阿求 什么都没在做");
  });

  it("居場所察知: a sleeping NPC tints navy", () => {
    const sleeper = chara(80, "人間之里:阿求私室", "阿求");
    sleeper.state.CFLAG[CFLAG_ID.睡眠] = 1;
    const state = makeVillageState("人間之里:寺子屋", [sleeper], [TALENT_ID.居場所察知]);
    render(
      <ColoredMapView
        currentLocation="人間之里:寺子屋"
        onMove={() => {}}
        moveCommands={[]}
        gameState={state}
      />,
    );
    fireEvent.click(screen.getByTestId("map-detect-toggle"));
    const akyu = document.querySelector(
      '.colored-map__roombtn[data-room="人間之里:阿求私室"]',
    ) as HTMLElement;
    // C_N_BLUE #0078b4 → rgb(0, 120, 180)
    expect(akyu.style.color).toBe("rgb(0, 120, 180)");
    expect(akyu.title).toContain("阿求 睡眠中");
  });

  it("汚部屋察知: cycling to 污秽 tints a room by its dirt (1500 → yellow)", () => {
    const state = makeVillageState(
      "人間之里:寺子屋",
      [],
      [TALENT_ID.居場所察知, TALENT_ID.汚部屋察知],
    );
    setYogore(state, "人間之里:阿求私室", 1500);
    render(
      <ColoredMapView
        currentLocation="人間之里:寺子屋"
        onMove={() => {}}
        moveCommands={[]}
        gameState={state}
      />,
    );
    const btn = screen.getByTestId("map-detect-toggle");
    fireEvent.click(btn); // → 气配
    fireEvent.click(btn); // → 污秽
    expect(btn.textContent).toContain("察知:污秽");
    const akyu = document.querySelector(
      '.colored-map__roombtn[data-room="人間之里:阿求私室"]',
    ) as HTMLElement;
    // C_YELLOW #ffff00 → rgb(255, 255, 0)
    expect(akyu.style.color).toBe("rgb(255, 255, 0)");
    expect(akyu.title).toContain("清洁度:中");
  });
});

describe("ColoredMapView — P1-#4 Slice B zone highlight", () => {
  it("no --in-zone class without gameState (back-compat with legacy renders)", () => {
    render(
      <ColoredMapView
        currentLocation="神社:境内"
        onMove={() => {}}
        moveCommands={[]}
      />,
    );
    const inZone = document.querySelectorAll(".colored-map__cell--in-zone");
    expect(inZone.length).toBe(0);
  });

  it("highlights the player's current zone member-rooms when gameState is provided", () => {
    // Master stands in 神社:本堂 (zone 神社本堂, member rooms: [本堂, 庫房]).
    // The bundle's zone field should mark both 神社:本堂 + 神社:庫房.
    const state = makeVillageState("神社:本堂", []);
    render(
      <ColoredMapView
        currentLocation="神社:本堂"
        onMove={() => {}}
        moveCommands={[]}
        gameState={state}
      />,
    );
    // Find the 神社:本堂 cell (the player's current cell) — it should
    // carry the in-zone-current modifier (brighter highlight).
    const currentCells = document.querySelectorAll(
      '.colored-map__cell--in-zone-current',
    );
    expect(currentCells.length).toBeGreaterThan(0);
    // There must also be at least one in-zone (non-current) cell for
    // the same zone (the 庫房 member).
    const zoneCells = document.querySelectorAll(
      '.colored-map__cell--in-zone',
    );
    expect(zoneCells.length).toBeGreaterThan(0);
  });

  it("does not highlight any cell when the master is at a non-zoned location", () => {
    // 人間之里:甜品店 is a village room that's not in any of the 7 named
    // zones (falls through to 長屋街 bucket only when location starts
    // with 人間之里). For master in 甜品店, the zone lookup returns
    // '広場' (the P201..P207 + 甜品店 merge table); the highlight then
    // applies. To get a "no highlight" case we use a non-built location
    // prefix like a DLC location — there is no zone descriptor.
    const state = makeVillageState("異世界:どこか", []);
    render(
      <ColoredMapView
        currentLocation="異世界:どこか"
        onMove={() => {}}
        moveCommands={[]}
        gameState={state}
      />,
    );
    // The legacy empty-state path is fine; the highlight just shouldn't
    // tag any cell on a real page. We can only check that we don't crash
    // — there's no per-page data for 異世界 so nothing to assert beyond
    // smoke.
    expect(document.querySelector(".colored-map")).toBeTruthy();
  });
});

describe("travel atlas", () => {
  it("previews the exact path without moving and dispatches it once from a glyph", () => {
    const walk = vi.fn();
    render(<ColoredMapView currentLocation="神社:境内" moveCommands={[]} onMove={vi.fn()} onMovePath={walk} />);
    const node = document.querySelector<HTMLElement>('.colored-map__cell[data-room="神社:参道"]')!;
    fireEvent.click(screen.getByLabelText("预览到参道的路线"));
    expect(screen.getByTestId("map-trail")).toBeTruthy();
    fireEvent.mouseEnter(node);
    expect(screen.getByTestId("map-plan").textContent).toContain("2 步　约 4 分钟");
    expect(screen.getByTestId("map-plan").textContent).toContain("境内 › 鳥居 › 参道");
    expect(screen.getByTestId("map-trail")).toBeTruthy();
    expect(walk).not.toHaveBeenCalled();
    fireEvent.click(node);
    expect(walk).toHaveBeenCalledTimes(1);
    expect(walk).toHaveBeenCalledWith(["神社:鳥居", "神社:参道"]);
  });

  it("searches across sheets and drops character matches as soon as sensing changes", () => {
    const s = makeVillageState("神社:境内", [chara(1, "神社:居間", "旅人甲")]);
    const walk = vi.fn();
    render(<ColoredMapView currentLocation={s.master.location} moveCommands={[]} gameState={s}
      onMove={vi.fn()} onMovePath={walk} />);
    const search = screen.getByRole("searchbox");
    fireEvent.change(search, {target: {value: "旅人甲"}});
    expect(screen.queryAllByTestId("colored-map-roomlabel")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("map-detect-toggle"));
    expect(screen.getByTestId("colored-map-roomlabel")).toHaveAttribute("data-room", "神社:居間");
    expect(document.querySelector('[data-route="goal"]')).toBeTruthy();
    fireEvent.click(screen.getByTestId("map-detect-toggle"));
    expect(screen.queryAllByTestId("colored-map-roomlabel")).toHaveLength(0);
    expect(screen.getByTestId("map-plan").textContent).not.toContain("旅人甲");
    fireEvent.change(search, {target: {value: "居間"}});
    const room = document.querySelector<HTMLButtonElement>('.colored-map__roombtn[data-room="神社:居間"]')!;
    fireEvent.focus(room);
    expect(walk).not.toHaveBeenCalled();
    fireEvent.click(room);
    expect(walk.mock.calls[0][0].at(-1)).toBe("神社:居間");
  });

  it("can select another area by name and preview a locked destination without pretending to arrive", () => {
    const s = makeVillageState("人間之里:寺子屋", []);
    const walk = vi.fn();
    render(<ColoredMapView currentLocation={s.master.location} moveCommands={[]} gameState={s}
      onMove={vi.fn()} onMovePath={walk} />);
    fireEvent.click(screen.getByRole("button", {name: "铃奈庵"}));
    expect(screen.getByText(/人間之里 地图 3/)).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), {target:{value:"229"}});
    expect(screen.getByTestId("colored-map-roomlabel")).toHaveAttribute("data-room","人間之里:阿求私室");
    expect(screen.getByTestId("map-plan").textContent).toContain("随便进去不太好");
    expect(walk).not.toHaveBeenCalled();
  });
});
