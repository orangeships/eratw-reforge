// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { buildEmptyGameState } from "../../../../modernization/tests/unit/_helpers/build-game-state.js";
import { defaultWeatherState } from "../../../../modernization/runtime/state/weather-state.js";
import { FLAG_ID } from "../../../../modernization/runtime/state/settlement.js";
import { WEATHER_ID } from "../../../../modernization/runtime/weather/constants.js";
import { ABNORMAL_WEATHER } from "../../../../modernization/runtime/weather/abnormal-weather.js";
import { BUNDLED_SCENES } from "../scenes.js";
import titleStill from "../../../../modernization/scenes/title-moonlit-approach/background.svg?raw";
import titleMoving from "../../../../modernization/scenes/title-moonlit-approach/background.motion.svg?raw";
import villageGate from "../../../../modernization/scenes/village/background.svg?raw";
import liliesStill from "../../../../modernization/scenes/sanroku-709-room/background.svg?raw";
import villageCafe from "../../../../modernization/scenes/village-cafe/background.motion.svg?raw";
import AsciiSceneMotion from "./AsciiSceneMotion.js";
import { authoredSceneMotion, authoredSceneArtwork } from "./authored-scene-art.js";
import { nativeSceneGlyphs, type NativeSceneMotion } from "./native-scene-motion.js";
import { fitMotionViewport, motionGlyphs, motionProfile, precipitationAllowed, sceneMotionSeed, sceneWeather, type SceneWeather } from "./scene-motion.js";

it("draws the title's lanterns, stars and petals on the same grid as its artwork", () => {
  const id = "title-moonlit-approach";
  const data = authoredSceneMotion(id)!;
  expect(motionProfile(id, false)).toMatchObject({ cols: data.cols, rows: data.rows, aspect: 3 / 2, ambient: "none" });
  expect(authoredSceneArtwork(id, false)).toContain("background.svg");
  expect(authoredSceneArtwork(id, true)).toContain("background.motion.svg");
  expect(new Set(data.cells.map(cell => cell[4]))).toEqual(new Set([1, 2]));
  expect(data.particles[0]?.seeds.length).toBeGreaterThan(0);
  const initial = nativeSceneGlyphs(data, 0);
  expect(nativeSceneGlyphs(data, 2)).not.toEqual(initial);
  expect(nativeSceneGlyphs(data, 0)).toEqual(initial);
});

it("keeps the tall vermilion gate and the warm palette when title motion is reduced", () => {
  const data = authoredSceneMotion("title-moonlit-approach")!;
  const warm = ([r, g, b]: readonly number[]) => r >= g && r >= b;
  expect(data.particles.every(group => group.seeds.every(p => warm(p.color)))).toBe(true);
  expect(data.sways?.every(([, , , color]) => warm(color))).toBe(true);
  for (const art of [titleStill, titleMoving]) {
    const svg = new DOMParser().parseFromString(art, "image/svg+xml");
    expect(svg.querySelector("rect")?.getAttribute("fill")).toBe("#000");
    const left = new Set<number>(), right = new Set<number>();
    const colors = new Set<string>();
    for (const run of svg.querySelectorAll("text")) {
      const fill = run.getAttribute("fill")!;
      colors.add(fill);
      // Measure the two red shafts below the crossbeam, independent of
      // which glyphs the artist uses for wood grain and highlights.
      const [r, g] = fill.match(/\d+/g)!.map(Number);
      const row = Math.floor(Number(run.getAttribute("y")) / data.cellHeight);
      if (row < 37 || r < 100 || r < 2 * g) continue;
      for (const x of run.getAttribute("x")!.split(" ").map(Number)) {
        const col = x / 6;
        if (col >= 73 && col <= 83) left.add(row);
        if (col >= 116 && col <= 126) right.add(row);
      }
    }
    expect([...colors].every(fill => warm(fill.match(/\d+/g)!.map(Number)))).toBe(true);
    expect(left.size).toBeGreaterThanOrEqual(20);
    expect(right).toEqual(left);
  }
});

it("starts petals on both cherries and retains the moving blossom tips in the still plate", () => {
  const { cols, rows, cells, sways = [], particles } = authoredSceneMotion("title-moonlit-approach")!;
  const svg = new DOMParser().parseFromString(titleStill, "image/svg+xml").documentElement;
  const cw = Number(svg.getAttribute("width")) / cols, ch = Number(svg.getAttribute("height")) / rows;
  const still = new Map<number, string>();
  for (const run of svg.querySelectorAll("text")) {
    const row = Math.floor(Number(run.getAttribute("y")) / ch);
    run.getAttribute("x")!.split(" ").forEach((x, i) => {
      still.set(row * cols + Number(x) / cw, run.textContent![i]);
    });
  }
  const lights = new Set(cells.map(([x, y]) => y * cols + x));
  const branches = new Set<number>();
  for (const [x, y, glyph, , amplitude] of sways) {
    expect(still.get(y * cols + x)).toBe(glyph);
    branches.add(y * cols + x);
    for (let col = Math.round(x - amplitude); col <= Math.round(x + amplitude); col++) {
      expect(lights.has(y * cols + col)).toBe(false);
    }
  }
  const petals = particles.flatMap(group => group.seeds);
  expect(petals.some(p => p.x < cols / 2)).toBe(true);
  expect(petals.some(p => p.x > cols / 2)).toBe(true);
  expect(petals.every(p => branches.has(p.y * cols + p.x))).toBe(true);
});

it("leaves the title lettering and menu free of drifting effects", () => {
  const data = authoredSceneMotion("title-moonlit-approach")!;
  expect([data.cols, data.rows]).toEqual([200, 80]);
  for (let frame = 0; frame < 900; frame += 5) {
    const glyphs = nativeSceneGlyphs(data, frame / 15);
    expect(glyphs.some(({x, y}) => y < 24 && x >= 60 && x < 140)).toBe(false);
    expect(glyphs.some(({x, y}) => y >= 60 && x >= 80 && x < 120)).toBe(false);
  }
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const rain: SceneWeather = { effects: [{ kind: "rain", intensity: 1 }], wind: 1, exposed: true };
function stateWithWeather(weatherIndex: number) {
  const state = buildEmptyGameState();
  state.master.location = "神社:参道";
  state.weather = defaultWeatherState();
  state.weather.gensokyoWeatherSystem[0] = weatherIndex;
  return state;
}

describe("scene weather projection", () => {
  it.each([
    [WEATHER_ID.晴, []], [WEATHER_ID.雨, ["rain"]], [WEATHER_ID.大雨, ["rain"]], [WEATHER_ID.暴雨, ["rain"]],
    [WEATHER_ID.雾雨, ["rain"]], [WEATHER_ID.雪, ["snow"]], [WEATHER_ID.大雪, ["snow"]],
    [WEATHER_ID.细雪, ["snow"]], [WEATHER_ID.雾雪, ["snow"]], [WEATHER_ID.雨夹雪, ["rain", "snow"]],
    [WEATHER_ID.冰霰, ["hail"]], [WEATHER_ID.冰雹, ["hail"]], [WEATHER_ID.雾, []],
  ])("projects simulated weather %s without touching state", (weatherIndex, expected) => {
    const state = stateWithWeather(weatherIndex as number), before = JSON.stringify(state);
    expect(sceneWeather(state, state.master.location).effects.map((e) => e.kind)).toEqual(expected);
    expect(JSON.stringify(state)).toBe(before);
  });
  it("uses the shown region, with no precipitation in a region where weather cannot be seen", () => {
    const state = stateWithWeather(WEATHER_ID.雨);
    expect(sceneWeather(state, "天界:天人之庭").effects).toEqual([]);
    expect(sceneWeather(state, "地底:地灵殿").effects).toEqual([]);
    expect(sceneWeather(state, "神社:居間").exposed).toBe(false);
    expect(sceneWeather(state, "神社:参道").exposed).toBe(true);
    expect(sceneWeather(state, "unknown:room").exposed).toBe(false);
  });
  it("does not initialize weather or invent rain in older saves", () => {
    const state = buildEmptyGameState(), before = JSON.stringify(state);
    expect(sceneWeather(state, "神社:参道").effects).toEqual([]);
    expect(JSON.stringify(state)).toBe(before);
    expect(sceneWeather(undefined, "神社:参道").effects).toEqual([]);
  });
  it("keeps abnormal precipitation alongside ordinary weather", () => {
    const state = stateWithWeather(WEATHER_ID.雨);
    state.flagStore[FLAG_ID.異常気象] = ABNORMAL_WEATHER.PANTSU;
    expect(sceneWeather(state, "神社:参道").effects.map((e) => e.kind)).toEqual(["rain", "underwear"]);
  });
});

describe("character effect geometry", () => {
  it.each(["shrine-storehouse", "shrine-hondou", "shrine-roka"])("keeps window weather immediately visible at reduced-motion frame zero for %s", (id) => {
    const profile = motionProfile(id, false);
    for (const kind of ["rain", "snow", "hail"] as const) {
      const frame = motionGlyphs(profile, { ...rain, exposed: false, effects: [{ kind, intensity: 0.5 }] }, sceneMotionSeed(id), 0, false);
      expect(frame.length).toBeGreaterThanOrEqual(6);
      expect(frame.every(g => g.alpha >= 0.85)).toBe(true);
      if (id === "shrine-hondou") {
        expect(frame.some(g => g.x < 100)).toBe(true);
        expect(frame.some(g => g.x > 133)).toBe(true);
      }
    }
  });
  it.each(["shrine-storehouse", "shrine-hondou"])("shows regional weather through %s windows and clips every stamp cell", (id) => {
    const profile = motionProfile(id, false);
    const location = id === "shrine-storehouse" ? "神社:庫房" : "神社:本堂";
    const state = stateWithWeather(WEATHER_ID.暴雨);
    const before = JSON.stringify(state);
    const weather = sceneWeather(state, location);
    expect(weather.exposed).toBe(false);
    expect(weather.effects.map(e => e.kind)).toEqual(["rain"]);
    expect(precipitationAllowed(profile, false, 150, 70)).toBe(false);
    expect(precipitationAllowed(profile, false, 0, 0)).toBe(false);
    for (const kind of ["rain", "snow", "hail", "underwear"] as const) {
      const frames = Array.from({ length: 30 }, (_,t) => motionGlyphs(profile, { ...weather, effects: [{ kind, intensity: 1 }] }, 17, t, false));
      expect(frames.flat().length).toBeGreaterThan(0);
      for (const glyph of frames.flat()) for (let dx = 0; dx < glyph.text.length; dx++) {
        expect(precipitationAllowed(profile, false, glyph.x + dx, glyph.y)).toBe(true);
      }
    }
    expect(motionGlyphs(profile, { ...weather, effects: [] }, 17, 1, false)).toEqual([]);
    expect(JSON.stringify(state)).toBe(before);
  });
  it("uses the corridor art mask to keep the paper doors, floor, roof and posts dry", () => {
    const profile = motionProfile("shrine-roka", false);
    for (const [x,y] of [[100,53],[46,36],[140,33],[140,60],[163,13]]) {
      expect(precipitationAllowed(profile, false, x!, y!)).toBe(false);
    }
    for (const [x,y] of [[166,40],[180,56]]) expect(precipitationAllowed(profile, false, x!, y!)).toBe(true);
    for (const kind of ["rain", "snow", "hail", "underwear"] as const) {
      for (let frame=0; frame<30; frame++) {
        const glyphs=motionGlyphs(profile, {...rain, exposed:false, effects:[{kind,intensity:1}]}, 17, frame, false);
        expect(glyphs.length).toBeGreaterThan(0);
        for (const g of glyphs) for(let dx=0; dx<g.text.length; dx++) expect(precipitationAllowed(profile,false,g.x+dx,g.y)).toBe(true);
      }
    }
    const data=authoredSceneMotion("shrine-roka")!;
    expect(data.cells.length).toBeGreaterThan(0);
    expect(data.cells.every(c=>c[2].charCodeAt(0)>=32 && c[2].charCodeAt(0)<=126)).toBe(true);
    expect(authoredSceneArtwork("shrine-roka", true)).toContain("background.motion.svg");
  });
  it("shows foreground precipitation over the entire garden exterior camera", () => {
    const profile=motionProfile("shrine-niwa",true);
    expect(profile.rainWindows).toEqual([[0,0,199,71]]);
    for(const [x,y] of [[80,52],[100,30],[73,50],[170,50],[0,0],[199,71]]) expect(precipitationAllowed(profile,true,x!,y!)).toBe(true);
    for(const [x,y] of [[146,37],[144,62],[173,13]]) expect(precipitationAllowed(profile,true,x!,y!)).toBe(true);
    for(const kind of ["rain","snow","hail","underwear"] as const) for(let frame=0;frame<30;frame++){
      const glyphs=motionGlyphs(profile,{...rain,effects:[{kind,intensity:.6}]},17,frame,false);
      expect(glyphs.length).toBeGreaterThan(0);
      for(const glyph of glyphs)for(let dx=0;dx<glyph.text.length;dx++) expect(precipitationAllowed(profile,true,glyph.x+dx,glyph.y)).toBe(true);
    }
  });
  it("animates outdoor garden water, towels and drifting petals", () => {
    const data=authoredSceneMotion("shrine-niwa")!;
    expect(data.cells.length).toBeGreaterThan(20);
    expect(data.cells.every(cell => cell[4] === 3 || cell[4] === 4)).toBe(true);
    expect(data.sways?.length).toBeGreaterThan(100);
    expect(data.particles).toHaveLength(1);expect(data.particles[0]!.seeds).toHaveLength(12);
    expect(authoredSceneArtwork("shrine-niwa",true)).toContain("background.motion.svg");
    const frames=[0,1,8,60].map(t=>nativeSceneGlyphs(data,t));
    expect(frames[0]).not.toEqual(frames[1]);
    for(const glyph of frames.flat()){
      expect(glyph.x).toBeGreaterThanOrEqual(0);expect(glyph.x).toBeLessThan(200);
      expect(glyph.y).toBeGreaterThanOrEqual(0);expect(glyph.y).toBeLessThan(72);
      expect([...glyph.text].every(c=>c.charCodeAt(0)>=32&&c.charCodeAt(0)<=126)).toBe(true);
    }
  });
  it("confines indoor precipitation to the open garden view and leaves other interiors dry", () => {
    const room = motionProfile("shrine-ima", false);
    for (let t = 0; t < 10; t++) {
      const frame = motionGlyphs(room, { ...rain, exposed: false }, 51, t, false);
      expect(frame.length).toBeGreaterThan(0);
      expect(frame.every((g) => g.x >= 147 && g.x <= 195 && g.y >= 15 && g.y <= 36)).toBe(true);
    }
    expect(motionGlyphs(motionProfile("other", false), { ...rain, exposed: false }, 51, 0, false)).toEqual([]);
  });
  it("clips every cell of multi-line stamps against the building shelter", () => {
    const profile = motionProfile("shrine-sando", true);
    for (let t = 0; t < 10; t++) {
      const frame = motionGlyphs(profile, { ...rain, effects: [{ kind: "underwear", intensity: 1 }] }, 1, t, false);
      expect(frame.length).toBeGreaterThan(0);
      for (const glyph of frame) for (let dx = 0; dx < glyph.text.length; dx++) {
        expect(precipitationAllowed(profile, true, glyph.x + dx, glyph.y)).toBe(true);
        expect(glyph.x + dx).toBeLessThan(profile.cols);
      }
    }
  });
  it.each(["shrine-ima", "shrine-sando", "shrine-onsen"])("animates local atmosphere for %s even without precipitation", (sceneId) => {
    const profile = motionProfile(sceneId, true), clear = { ...rain, effects: [] };
    const first = motionGlyphs(profile, clear, 51, 0);
    expect(first.length).toBeGreaterThan(0);
    expect(first).toEqual(motionGlyphs(profile, clear, 51, 0));
    expect(first).not.toEqual(motionGlyphs(profile, clear, 51, 1));
    expect(first.every((g) => /^[\x20-\x7e]+$/.test(g.text))).toBe(true);
  });
  it("keeps weather aligned to the contained art at wide, narrow and tall sizes", () => {
    for (const [width, height] of [[900, 400], [390, 600], [200, 800]]) {
      const box = fitMotionViewport(width, height, 5 / 3);
      expect(box.width / box.height).toBeCloseTo(5 / 3);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.width).toBeLessThanOrEqual(width);
      expect(box.height).toBeLessThanOrEqual(height);
    }
  });
});

describe("creator-native scene effects", () => {
  it("registers the Eientei entrance with the original tags and bounded fireflies", () => {
    const state = stateWithWeather(WEATHER_ID.雨), before = JSON.stringify(state);
    const weather = sceneWeather(state, "永遠亭:永遠亭入口");
    expect(weather.exposed).toBe(true);
    const profile = motionProfile("tikurin-eientei-gate", weather.exposed);
    const data = authoredSceneMotion("tikurin-eientei-gate")!;
    expect([data.cols, data.rows, profile.aspect]).toEqual([200, 72, 5 / 3]);
    expect(data.fireflies).toHaveLength(1);
    expect(data.fireflies![0].seeds).toHaveLength(14);
    expect(data.fireflies![0].bounds).toEqual([16, 44, 184, 70]);
    expect(data.cells.some(c => c[4] === 1)).toBe(true);
    expect(data.cells.some(c => c[4] === 2)).toBe(true);
    expect(data.cells.some(c => c[4] === 3 || c[4] === 4)).toBe(true);
    const fliesOnly = { ...data, cells: [] };
    expect(nativeSceneGlyphs(data, 0)).not.toEqual(nativeSceneGlyphs(data, 2));
    for (const seconds of [0, 1, 2, 60, 3600, 86400]) {
      const frame = nativeSceneGlyphs(fliesOnly, seconds);
      expect(frame).toEqual(nativeSceneGlyphs(fliesOnly, seconds));
      expect(frame.length).toBeLessThanOrEqual(14);
      expect(frame.every(g => g.x >= 16 && g.x <= 184 && g.y >= 44 && g.y <= 70 && /^[.*]$/.test(g.text))).toBe(true);
      expect(motionGlyphs(profile, weather, 17, seconds, false).length).toBeGreaterThan(0);
    }
    expect(JSON.stringify(state)).toBe(before);
  });
  it("keeps source firefly blink colors and clips invalid bounds without mutating seeds", () => {
    const data: NativeSceneMotion = { version: 1, cols: 8, rows: 8, cellHeight: 10, cells: [], particles: [],
      fireflies: [{ bounds: [0, 0, 7, 7], seeds: [{ x: 4, y: 4, a: 0, ph: Math.PI / 2 }, { x: 2, y: 2, a: 0, ph: 3 * Math.PI / 2 }] },
        { bounds: [20, 20, 30, 30], seeds: [{ x: 24, y: 24, a: 0, ph: Math.PI / 2 }] }] };
    const before = JSON.stringify(data);
    expect(nativeSceneGlyphs(data, 0)).toEqual([{ x: 4, y: 4, text: "*", color: "rgb(230,255,150)", alpha: 1, native: true }]);
    expect(JSON.stringify(data)).toBe(before);
  });
  it("keeps the outdoor hot spring, native steam and full-frame weather aligned without state writes", () => {
    const state = stateWithWeather(WEATHER_ID.雨), before = JSON.stringify(state);
    const weather = sceneWeather(state, "神社:温泉");
    expect(weather.exposed).toBe(true);
    const profile = motionProfile("shrine-onsen", weather.exposed);
    const data = authoredSceneMotion("shrine-onsen")!;
    expect(profile).toMatchObject({cols:200,rows:72,aspect:5/3});
    expect([data.cols,data.rows,data.cellHeight]).toEqual([200,72,10]);
    expect(profile.rainWindows).toEqual([[0,0,199,71]]);
    expect(data.cells.some(c=>c[4]===4)).toBe(true);
    expect(data.sways!.length).toBeGreaterThan(100);
    expect(data.particles).toEqual([]);
    expect(authoredSceneArtwork("shrine-onsen",false)).toContain("background.svg");
    expect(authoredSceneArtwork("shrine-onsen",true)).toContain("background.motion.svg");
    const initial=nativeSceneGlyphs(data,0),later=nativeSceneGlyphs(data,2);
    expect(initial).not.toEqual(later);
    expect(initial.slice(data.cells.length).map(g=>[g.x,g.y])).not.toEqual(later.slice(data.cells.length).map(g=>[g.x,g.y]));
    for(const t of [0,2,60,36000]) {
      const frame=nativeSceneGlyphs(data,t);
      expect(frame).toEqual(nativeSceneGlyphs(data,t));
      expect(frame.every(g=>g.x>=0&&g.x<200&&g.y>=0&&g.y<72&&/^[\x20-\x7e]+$/.test(g.text))).toBe(true);
    }
    for(const kind of ["rain","snow","hail","underwear"] as const) {
      const frame=motionGlyphs(profile,{...weather,effects:[{kind,intensity:1}]},17,0,false);
      expect(frame.length).toBeGreaterThan(0);
      expect(frame.every(g=>g.x>=0&&g.x+g.text.length<=200&&g.y>=0&&g.y<72)).toBe(true);
    }
    expect(motionGlyphs(profile,{...weather,effects:[]},17,0,false)).toEqual([]);
    expect(JSON.stringify(state)).toBe(before);
  });
  it("clips a swaying glyph at the frame boundary and preserves its immutable source", () => {
    const data:NativeSceneMotion={version:1,cols:10,rows:10,cellHeight:10,cells:[],particles:[],
      sways:[[0,2,"~",[240,250,230],3,1,-Math.PI/2],[4,10,"~",[240,250,230],1,1,0]]};
    const before=JSON.stringify(data);
    expect(nativeSceneGlyphs(data,0)).toEqual([]);
    expect(nativeSceneGlyphs(data,Math.PI)).toMatchObject([{x:3,y:2,text:"~",native:true}]);
    expect(JSON.stringify(data)).toBe(before);
  });
  it("keeps main hall candle motion aligned with its artwork and deterministic", () => {
    const data = authoredSceneMotion("shrine-hondou")!;
    expect([data.cols, data.rows, data.cellHeight]).toEqual([200, 72, 10]);
    expect(data.cells.length).toBeGreaterThan(0);
    expect(data.cells.every(([x, y, , , tag]) => (x < 67 || x > 133) && y < 37 && tag === 1)).toBe(true);
    expect(data.particles).toEqual([]);
    expect(nativeSceneGlyphs(data, 0)).not.toEqual(nativeSceneGlyphs(data, 1));
    expect(nativeSceneGlyphs(data, 1)).toEqual(nativeSceneGlyphs(data, 1));
    expect(authoredSceneArtwork("shrine-hondou", true)).toContain("background.motion.svg");
    expect(authoredSceneArtwork("shrine-hondou", false)).toContain("background.svg");
    for (const id of ["shrine-hondou", "shrine-storehouse"]) {
      expect(motionProfile(id, false)).toMatchObject({ cols: 200, rows: 72, aspect: 5 / 3 });
      expect(motionProfile(id, false).rainWindows?.length).toBeGreaterThan(0);
    }
  });
  it("preserves the source lantern/star tags and its pink petal factories", () => {
    const data = authoredSceneMotion("shrine-sando")!;
    expect(data.cells.some((cell) => cell[4] === 1)).toBe(true);
    expect(data.cells.some((cell) => cell[4] === 2)).toBe(true);
    expect(data.particles[0].seeds).toHaveLength(26);
    expect(data.particles[0].seeds.every((p) => p.x >= 0 && p.x <= 50 && p.y <= 22 && p.color[0] > p.color[1])).toBe(true);
    const first = nativeSceneGlyphs(data, 0), later = nativeSceneGlyphs(data, 1);
    expect(first).not.toEqual(later);
    expect(first.slice(0, data.cells.length).map((g) => [g.x, g.y])).toEqual(data.cells.map((c) => [c[0], c[1]]));
    expect(authoredSceneArtwork("shrine-sando", true)).toContain("background.motion.svg");
    expect(authoredSceneArtwork("shrine-sando", false)).toContain("background.svg");
  });
  it("supports the creator's shimmer/ripple tags without unbounded replay or state mutation", () => {
    const data: NativeSceneMotion = { version: 1, cols: 10, rows: 10, cellHeight: 10, cells: [[1, 2, "~", [100, 120, 140], 3], [3, 4, "-", [90, 110, 130], 4]], particles: [] };
    const before = JSON.stringify(data);
    for (const seconds of [0, 1, 10, 36000]) {
      expect(nativeSceneGlyphs(data, seconds)).toHaveLength(2);
      expect(nativeSceneGlyphs(data, seconds)).toEqual(nativeSceneGlyphs(data, seconds));
    }
    expect(JSON.stringify(data)).toBe(before);
  });
});

function animationHarness(reduced = false) {
  vi.stubGlobal("matchMedia", () => ({ matches: reduced, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const callbacks = new Map<number, FrameRequestCallback>(); let id = 0;
  const request = vi.fn((cb: FrameRequestCallback) => { callbacks.set(++id, cb); return id; });
  const cancel = vi.fn((n: number) => { callbacks.delete(n); });
  vi.stubGlobal("requestAnimationFrame", request); vi.stubGlobal("cancelAnimationFrame", cancel);
  const fillText = vi.fn(), clearRect = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(600);
  vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockReturnValue(600);
  // Still glyphs can animate solely by candlelight changing their ink.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    setTransform: vi.fn(), clearRect, fillStyle: "",
    fillText(this: CanvasRenderingContext2D, ...args: Parameters<CanvasRenderingContext2D["fillText"]>) {
      fillText(...args, this.fillStyle);
    },
  } as unknown as CanvasRenderingContext2D);
  return { request, cancel, fillText, clearRect, callbacks, tick(now: number) {
    act(() => { const pending = [...callbacks.values()]; callbacks.clear(); pending.forEach((cb) => cb(now)); });
  } };
}

describe("scene animation lifecycle", () => {
  it("draws native tag cells over the prepared animated artwork, together with weather", () => {
    const h = animationHarness();
    render(<AsciiSceneMotion sceneId="shrine-sando" weather={rain} fitArtwork nativeArtwork />);
    expect(h.fillText.mock.calls.length).toBeGreaterThan(authoredSceneMotion("shrine-sando")!.cells.length);
    expect(h.fillText.mock.calls.some((call) => call[0] === "/")).toBe(true);
    h.tick(100); h.tick(200);
    expect(h.callbacks.size).toBe(1);
  });
  it.each(["shrine-sando","shrine-onsen","tikurin-eientei-gate","village","village-kashikiri","koumakan-lake","koumakan-library",
    "forest-507-room","sanroku-703-room","sanchou","chitei-929-room","tikurin-pharmacy","tikurin-yakitori-stall",
    "reiten-seita","meikai-602-room","meikai-645-room","moon-1022-room","moon-1067-room","home"])("draws changing frames, freezes during time stop and releases %s on unmount", (sceneId) => {
    const h = animationHarness();
    const view = render(<AsciiSceneMotion sceneId={sceneId} weather={rain} fitArtwork nativeArtwork />);
    h.tick(100); h.fillText.mockClear(); h.tick(200);
    const first = h.fillText.mock.calls;
    h.fillText.mockClear(); h.tick(400);
    expect(h.fillText.mock.calls).not.toEqual(first);
    view.rerender(<AsciiSceneMotion sceneId={sceneId} weather={rain} stopped fitArtwork nativeArtwork />);
    expect(screen.getByTestId("ascii-scene-motion").dataset.motion).toBe("paused");
    expect(h.callbacks.size).toBe(0);
    view.rerender(<AsciiSceneMotion sceneId={sceneId} weather={rain} fitArtwork nativeArtwork />);
    expect(h.callbacks.size).toBe(1);
    view.unmount();
    expect(h.callbacks.size).toBe(0);
  });
  it("keeps a static weather indication with reduced motion and clears it when weather becomes dry", () => {
    const h = animationHarness(true);
    const view = render(<AsciiSceneMotion sceneId="shrine-sando" weather={rain} />);
    expect(h.fillText).toHaveBeenCalled();
    expect(h.request).not.toHaveBeenCalled();
    h.fillText.mockClear(); h.clearRect.mockClear();
    view.rerender(<AsciiSceneMotion sceneId="shrine-sando" weather={{ ...rain, effects: [] }} />);
    expect(h.clearRect).toHaveBeenCalled();
    expect(h.fillText).not.toHaveBeenCalled();
  });
  it("suspends all frames in a hidden tab and resumes without advancing the hidden interval", () => {
    const h = animationHarness();
    let hidden = false;
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
    render(<AsciiSceneMotion sceneId="shrine-sando" weather={rain} />);
    h.tick(100); h.tick(200);
    hidden = true;
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(h.callbacks.size).toBe(0);
    hidden = false;
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    h.fillText.mockClear(); h.tick(50000);
    const resumed = h.fillText.mock.calls;
    expect(resumed.length).toBeGreaterThan(0);
    h.fillText.mockClear();
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(h.fillText.mock.calls).toEqual(resumed);
  });
});

describe("windowed interiors", () => {
  it.each(["shrine-fairy-hall", "shrine-sunny-room", "shrine-kitchen"])("provides a complete static plate and local animation for %s", (id) => {
    expect(authoredSceneArtwork(id, false)).toContain("background.svg");
    expect(authoredSceneArtwork(id, true)).toContain("background.motion.svg");
    expect(authoredSceneMotion(id)?.sways?.length).toBeGreaterThan(0);
  });
  it("animates dust in the fairy rooms and confines precipitation to the window glass", () => {
    const glass = {
      "shrine-fairy-hall": (x: number, y: number) => ((x - 158) / 15) ** 2 + ((y - 26) / 9) ** 2 <= 1,
      "shrine-sunny-room": (x: number, y: number) => x >= 148 && x <= 170 && y >= 15 && y <= 37,
    } as const;
    for (const id of ["shrine-fairy-hall", "shrine-sunny-room"] as const) {
      const profile = motionProfile(id, false);
      expect(profile).toMatchObject({ cols: 200, rows: 72, aspect: 5 / 3, ambient: "dust" });
      expect(profile.rainWindows?.length).toBeGreaterThan(0);
      for (const [x0, y0, x1] of profile.rainWindows!) {
        for (let x = x0; x <= x1; x++) expect(glass[id](x, y0)).toBe(true);
      }
      for (const exposed of [false, true]) {
        expect(motionGlyphs(profile, { effects: [], wind: 2, exposed }, sceneMotionSeed(id), 30).length).toBeGreaterThan(0);
        for (const kind of ["rain", "snow", "hail", "underwear"] as const) {
          for (const seconds of [0, 1, 30, 3600]) {
            const glyphs = motionGlyphs(profile, { effects: [{ kind, intensity: 1 }], wind: 2, exposed }, sceneMotionSeed(id), seconds, false);
            expect(glyphs.length).toBeGreaterThan(0);
            expect(glyphs.every((glyph) => precipitationAllowed(profile, exposed, glyph.x, glyph.y))).toBe(true);
          }
        }
      }
    }
  });
  it.each(["shrine-fairy-hall", "shrine-sunny-room"])("animates %s in clear weather and rain", (id) => {
    const h = animationHarness();
    const view = render(<AsciiSceneMotion sceneId={id} weather={{ ...rain, effects: [] }} fitArtwork nativeArtwork />);
    expect(h.fillText).toHaveBeenCalled();
    expect(h.request).toHaveBeenCalled();
    view.rerender(<AsciiSceneMotion sceneId={id} weather={rain} fitArtwork nativeArtwork />);
    expect(h.request).toHaveBeenCalled();
    h.tick(100); h.tick(200);
    expect(h.fillText).toHaveBeenCalled();
    view.unmount();
    expect(h.callbacks.size).toBe(0);
  });
  it("keeps the kitchen embers inside the hearth and steam above the spout", () => {
    const data = authoredSceneMotion("shrine-kitchen")!;
    expect(data.cells.length).toBeGreaterThan(0);
    expect(data.cells.every(([x, y, , , tag]) =>
      tag === 1 && x >= 60 && x <= 73 && y >= 52 && y <= 56)).toBe(true);
    expect(data.sways!.every(([x, y, , , amplitude]) =>
      x - amplitude >= 72 && x + amplitude <= 81 && y > 28 && y < 35)).toBe(true);
  });
  it("gives the kitchen its back-wall window plus the standard indoor dust", () => {
    const profile = motionProfile("shrine-kitchen", false);
    expect(profile).toMatchObject({ cols: 200, rows: 72, aspect: 5 / 3, ambient: "dust" });
    expect(profile.rainWindows).toEqual([[102, 19, 133, 32]]);
    const seed = sceneMotionSeed("shrine-kitchen");
    const dry = motionGlyphs(profile, { effects: [], wind: 0, exposed: false }, seed, 0);
    expect(dry.length).toBeGreaterThan(0);
    expect(dry.every((glyph) => glyph.text === ".")).toBe(true);
    const wet = motionGlyphs(profile, { effects: [{ kind: "rain", intensity: 1 }], wind: 0, exposed: false }, seed, 0);
    const rainGlyphs = wet.filter((glyph) => glyph.text === "|");
    expect(rainGlyphs.length).toBeGreaterThan(0);
    expect(rainGlyphs.every((glyph) => glyph.x >= 102 && glyph.x <= 133 && glyph.y >= 19 && glyph.y <= 32)).toBe(true);
  });
  it("keeps the standard indoor dust for rooms that never asked to be still", () => {
    const profile = motionProfile("shrine-reimu-room", false);
    expect(profile.ambient).toBe("dust");
    expect(motionGlyphs(profile, { ...rain, effects: [], exposed: false }, 51, 0).length).toBeGreaterThan(0);
  });
});

describe("Misty Lake, Scarlet Devil Mansion and the abandoned villa", () => {
  const scenes = BUNDLED_SCENES.filter(s => /^(紅魔館|霧之湖|廃洋館)(:|$)/.test(s.location));
  const outside = new Set(["koumakan", "koumakan-garden", "koumakan-backyard", "koumakan-lakeside", "koumakan-lake"]);
  const sealed = new Set(["library", "patchroom", "akomamroom", "basement-hall", "cellar", "cellar-bed", "lakebottom"]
    .map(slug => "koumakan-" + slug));

  it("reaches every plate through the gate, including the villa and the lake bottom", () => {
    const map = new Map(scenes.map(s => [s.location, s]));
    const reached = new Set(["紅魔館"]);
    for (const location of reached) {
      for (const exit of map.get(location)!.exits) {
        if (map.has(exit.toLocation)) reached.add(exit.toLocation);
      }
    }
    expect(reached.size).toBe(44);
    expect(reached).toEqual(new Set(map.keys()));
    expect(new Set(scenes.map(s => authoredSceneArtwork(s.id))).size).toBe(44);
  });

  it.each(scenes)("animates $id and restricts precipitation to visible openings", ({id, location}) => {
    expect(authoredSceneArtwork(id)).toContain("/background.svg");
    expect(authoredSceneArtwork(id, true)).toContain("/background.motion.svg");
    const data = authoredSceneMotion(id)!;
    expect(data).toMatchObject({ cols: 200, rows: 72, cellHeight: 10 });
    expect(nativeSceneGlyphs(data, 1)).not.toEqual(nativeSceneGlyphs(data, 0));
    const state = stateWithWeather(WEATHER_ID.雨夹雪);
    state.weather!.gensokyoWeatherSystem.fill(WEATHER_ID.雨夹雪);
    const weather = sceneWeather(state, location);
    expect(weather.exposed).toBe(outside.has(id));
    const profile = motionProfile(id, weather.exposed);
    const spans = profile.rainWindows!;
    expect(spans.every(([x,y,u,v]) => x >= 0 && y >= 0 && x <= u && y <= v && u < 200 && v < 72)).toBe(true);
    if (outside.has(id)) expect(spans).toEqual([[0,0,199,71]]);
    else if (sealed.has(id)) expect(spans).toEqual([]);
    else {
      expect(spans.length).toBeGreaterThan(1);
      expect(spans.every(([,y,,v]) => y === v)).toBe(true);
    }
    const frame = motionGlyphs(profile, weather, sceneMotionSeed(id), 0, false);
    expect(frame.every(g => precipitationAllowed(profile, weather.exposed, g.x, g.y))).toBe(true);
    expect(frame.length > 0).toBe(!sealed.has(id));
  });
});

describe.each([
  // The two mountain maps have independent entrances. A sheltered view
  // can still show weather, except where the entire vista is underground.
  { area: "forest", count: 34, open: 7, dry: [515,528,536] },
  { area: "sanroku", count: 60, open: 20, dry: [712,733,751,752,753,754,755,756,757,758,759,760,761,762] },
  { area: "sanchou", count: 60, open: 13, dry: [826,842,855,856] },
  { area: "chitei", count: 43, open: 0, dry: [] },
  { area: "tikurin", count: 60, open: 12, dry: [
    "eientei-2f-store", "eientei-basement", "eientei-store", "eientei-wc", "mid-corridor", "store-genmukan",
  ] },
  { area: "reiten", count: 40, open: 8, dry: ["doujou", "furo", "hondou", "keizou", "rouka", "zou"] },
  { area: "meikai", count: 52, open: 11, dry: [607, 612, 655] },
  { area: "moon", count: 55, open: 10, dry: [1028, 1029, 1031, 1052, 1065, 1066] },
  { area: "home", count: 1, open: 0, dry: [] },
])("$area artwork", ({area,count,open,dry}) => {
  const scenes = BUNDLED_SCENES.filter(s => s.id === area || s.id.startsWith(area + "-"));
  const sealed = new Set(dry.map(n => area + "-" + n + (typeof n === "number" ? "-room" : "")));

  it("reaches the complete set of distinct backgrounds through this entrance", () => {
    const map = new Map(scenes.map(s => [s.location, s]));
    const reached = new Set([scenes.find(s => s.id === area)!.location]);
    for (const location of reached) {
      for (const exit of map.get(location)!.exits) {
        if (map.has(exit.toLocation)) reached.add(exit.toLocation);
      }
    }
    expect(reached.size).toBe(count);
    expect(reached).toEqual(new Set(map.keys()));
    expect(new Set(scenes.map(s => authoredSceneArtwork(s.id))).size).toBe(count);
    expect(scenes.filter(s => authoredSceneMotion(s.id)?.weatherWindows?.length === 1)).toHaveLength(open);
  });

  it.each(scenes)("animates $id and confines rain and snow to the view outside", ({id,location}) => {
    expect(authoredSceneArtwork(id)).toContain("/background.svg");
    expect(authoredSceneArtwork(id, true)).toContain("/background.motion.svg");
    const data = authoredSceneMotion(id)!;
    expect(data).toMatchObject({cols:200,rows:72,cellHeight:10});
    expect(nativeSceneGlyphs(data, 1)).not.toEqual(nativeSceneGlyphs(data, 0));
    const state = stateWithWeather(WEATHER_ID.雨夹雪);
    const {exposed, effects} = sceneWeather(state, location);
    if (area === "moon") expect(effects).toEqual([]);
    const profile = motionProfile(id, exposed);
    const spans = profile.rainWindows!;
    const enclosed = area === "chitei" || sealed.has(id);
    if (exposed) expect(spans).toEqual([[0,0,199,71]]);
    else if (enclosed) expect(spans).toEqual([]);
    else {
      expect(spans.length).toBeGreaterThan(1);
      expect(spans.every(([x,y,u,v]) => x >= 0 && x <= u && u < 200 && y >= 0 && y === v && v < 72)).toBe(true);
    }
    // Force both forms of precipitation even in regions with a fixed sky.
    const weather: SceneWeather = { exposed, wind: 2, effects: [{kind:"rain",intensity:1},{kind:"snow",intensity:1}] };
    const frame = motionGlyphs(profile, weather, sceneMotionSeed(id), 3, false);
    expect(frame.every(g => precipitationAllowed(profile, exposed, g.x, g.y))).toBe(true);
    expect(frame.length > 0).toBe(!enclosed);
  });
});

it("resolves both plates and native motion for every bundled location, including old field names", () => {
  const missing = BUNDLED_SCENES.filter(({id}) =>
    !authoredSceneArtwork(id)?.endsWith("/background.svg") ||
    !authoredSceneArtwork(id, true)?.endsWith("/background.motion.svg") ||
    !authoredSceneMotion(id));
  expect(missing.map(scene => scene.id)).toEqual([]);
  for (const id of ["lake", "bamboo"]) {
    expect(authoredSceneArtwork(id)).toContain(`/${id}/background.svg`);
    expect(motionProfile(id, false).rainWindows).toEqual([[0, 0, 199, 71]]);
  }
  expect(authoredSceneArtwork("unregistered-room")).toBeUndefined();
  expect(authoredSceneMotion("unregistered-room")).toBeUndefined();
});

it("keeps the bell, corridor pillars, window mullions and hearth out of the rain", () => {
  for (const [id, outside, blocked] of [
    ["reiten-hantsuurou", 36, 65], ["moon-1022-room", 116, 127],
    ["moon-1030-room", 60, 53], ["home", 121, 63],
  ] as const) {
    const profile = motionProfile(id, false);
    expect(precipitationAllowed(profile, false, outside, 24)).toBe(true);
    expect(precipitationAllowed(profile, false, blocked, 24)).toBe(false);
  }
});

it("keeps the river mostly still and animates only a single column per bath spout", () => {
  const river = authoredSceneMotion("meikai-602-room")!;
  const ripples = river.cells.filter(cell => cell[4] === 3 || cell[4] === 4);
  expect(ripples.length).toBeGreaterThan(0);
  expect(ripples.length).toBeLessThanOrEqual(52);
  const bath = authoredSceneMotion("moon-1067-room")!;
  const stream = bath.cells.filter(cell => cell[4] === 5);
  expect(stream.length).toBeGreaterThan(0);
  const cells = new Set(stream.map(([x,y]) => y * bath.cols + x));
  expect(stream.some(([x,y]) => cells.has(y * bath.cols + x + 1))).toBe(false);
  expect(bath.sways!.length).toBeGreaterThan(0);
  expect(bath.sways!.length).toBeLessThan(120);
});

it("keeps the bamboo grove's cave, stall awning, screens and examination room dry behind their openings", () => {
  for (const [id, x, y, blockedX, blockedY] of [
    ["rabbit-den", 97, 25, 38, 25], ["yakitori-stall", 72, 25, 72, 10],
    ["clinic", 96, 25, 90, 25], ["kaguya-room", 96, 25, 79, 14],
    ["passage", 120, 25, 84, 25],
  ] as const) {
    const profile = motionProfile("tikurin-" + id, false);
    expect(precipitationAllowed(profile, false, x, y)).toBe(true);
    expect(precipitationAllowed(profile, false, blockedX, blockedY)).toBe(false);
    expect(precipitationAllowed(profile, false, x, 60)).toBe(false);
  }
});

it("leaves negative space around the twin daybeds and confines weather to the arched window", () => {
  const svg = new DOMParser().parseFromString(liliesStill, "image/svg+xml");
  const ink = Array.from(svg.querySelectorAll("text"), t => t.textContent?.length ?? 0)
    .reduce((total, count) => total + count, 0);
  expect(ink).toBeGreaterThan(0);
  expect(ink).toBeLessThan(200 * 72 / 3);
  const room = motionProfile("sanroku-709-room", false);
  expect(precipitationAllowed(room, false, 114, 25)).toBe(true);
  for (const [x,y] of [[93,25], [38,25], [100,50]]) {
    expect(precipitationAllowed(room, false, x, y)).toBe(false);
  }
});

describe("Human Village art", () => {
  it("keeps still and animated glyphs on a single black ground without lighting layers", () => {
    for (const art of [villageGate, villageCafe]) {
      const svg = new DOMParser().parseFromString(art, "image/svg+xml").documentElement;
      expect(Array.from(svg.children, e => e.localName)).toEqual(["title", "rect", "g"]);
      expect(svg.querySelector("rect")?.getAttribute("fill")).toBe("#000");
      expect(svg.querySelector("g > :not(text)")).toBeNull();
      expect(svg.querySelector("text")).not.toBeNull();
    }
  });

  const scenes = BUNDLED_SCENES.filter(scene => /^人間之里(?::|$)/.test(scene.location));
  const outside = new Set(["village", "village-plaza", "village-south", "village-east",
    "village-north", "village-west", "village-ryujin", "village-nagaya", "village-ryobo", "village-well"]);

  it("covers the graph from the gate and shares the three vacant rooms", () => {
    const map = new Map(scenes.map(s => [s.location, s]));
    const reached = new Set(["人間之里"]);
    for (const location of reached) {
      for (const exit of map.get(location)!.exits) {
        if (exit.toLocation.startsWith("人間之里:")) reached.add(exit.toLocation);
      }
    }
    expect(reached.size).toBe(44);
    expect(reached).toEqual(new Set(map.keys()));
    expect(new Set(scenes.map(s => authoredSceneArtwork(s.id))).size).toBe(42);
    for (const alias of ["village-room241", "village-room243"]) {
      expect(authoredSceneMotion(alias)).toBe(authoredSceneMotion("village-room230"));
      expect(authoredSceneArtwork(alias, true)).toBe(authoredSceneArtwork("village-room230", true));
    }
  });

  it.each(scenes)("loads still and animated art and clips weather at $id", ({id, location}) => {
    expect(authoredSceneArtwork(id)).toContain("/background.svg");
    expect(authoredSceneArtwork(id, true)).toContain("/background.motion.svg");
    const data = authoredSceneMotion(id)!;
    expect(data).toMatchObject({ cols: 200, rows: 72, cellHeight: 10 });
    const initial = nativeSceneGlyphs(data, 0);
    expect(nativeSceneGlyphs(data, 1)).not.toEqual(initial);
    expect(initial.every(({x,y}) => x >= 0 && x < 200 && y >= 0 && y < 72)).toBe(true);
    const state = stateWithWeather(WEATHER_ID.雨夹雪);
    state.weather!.gensokyoWeatherSystem.fill(WEATHER_ID.雨夹雪);
    const weather = sceneWeather(state, location);
    expect(weather.exposed).toBe(outside.has(id));
    expect(weather.effects.map(e => e.kind)).toEqual(["rain", "snow"]);
    const profile = motionProfile(id, weather.exposed);
    const frame = motionGlyphs(profile, weather, sceneMotionSeed(id), 0, false);
    if (outside.has(id)) {
      expect(profile.rainWindows).toEqual([[0,0,199,71]]);
      expect(frame.some(g => g.y > 48)).toBe(true);
    } else {
      expect(frame.every(g => g.y < 48 && precipitationAllowed(profile, false, g.x, g.y))).toBe(true);
      expect(frame.length > 0).toBe(!!profile.rainWindows?.length);
    }
  });

  it("keeps the bathhouse mural dry and masks the private bath screen and sill", () => {
    expect(motionProfile("village-sento", false).rainWindows).toEqual([]);
    const room = motionProfile("village-kashikiri", false);
    expect(precipitationAllowed(room, false, 80, 22)).toBe(true);
    for (const [x,y] of [[55,22],[65,22],[80,38],[118,22]]) {
      expect(precipitationAllowed(room, false, x, y)).toBe(false);
    }
  });
});

describe("Hakurei shrine art", () => {
  const scenes = BUNDLED_SCENES.filter(scene => /^神社(?::|$)/.test(scene.location));
  it("includes the area entrance and every room in the shrine graph", () => {
    expect(scenes.length).toBeGreaterThanOrEqual(57);
    expect(new Set(scenes.map(s => authoredSceneArtwork(s.id))).size).toBe(scenes.length);
    const locations = new Set(scenes.map(scene => scene.location));
    for (const scene of scenes) for (const exit of scene.exits) {
      if (exit.toLocation.startsWith("神社:")) expect(locations.has(exit.toLocation)).toBe(true);
    }
  });

  it.each(scenes.map(scene => scene.id))("loads both plates and bounded clear-weather animation at %s", id => {
    const data = authoredSceneMotion(id)!;
    expect(authoredSceneArtwork(id)).toContain("/background.svg");
    expect(authoredSceneArtwork(id, true)).toContain("/background.motion.svg");
    expect(data).toMatchObject({ cols: 200, rows: 72, cellHeight: 10 });
    const profile = motionProfile(id, false);
    expect(profile).toMatchObject({ cols: 200, rows: 72, aspect: 5 / 3 });
    for (const [x,y,u,v] of profile.rainWindows ?? []) {
      expect(x >= 0 && x <= u && u < 200 && y >= 0 && y <= v && v < 72).toBe(true);
    }
    const still = nativeSceneGlyphs(data, 0);
    expect(nativeSceneGlyphs(data, 1)).not.toEqual(still);
    for (const t of [0, 1, 60]) {
      expect(nativeSceneGlyphs(data, t).every(({ x,y,text }) =>
        x >= 0 && x + text.length <= 200 && y >= 0 && y < 72)).toBe(true);
    }
  });

  it("distinguishes sealed rooms from windows in the tree house, dressing room and wreck", () => {
    for (const id of ["fairy-basement", "closet", "small-warehouse", "ruins-archive2", "ruins-hallway2", "ruins-toilet"]) {
      expect(motionProfile("shrine-" + id, false).rainWindows).toEqual([]);
    }
    for (const [id, glass, frame] of [
      ["fairy-hallway", 73, 79], ["fairy-kitchen", 99, 185], ["fairy-bath", 80, 86], ["dressing", 101, 108],
    ] as const) {
      const room = motionProfile("shrine-" + id, false);
      expect(precipitationAllowed(room, false, glass, 25)).toBe(true);
      expect(precipitationAllowed(room, false, frame, 25)).toBe(false);
    }
  });

  it("admits rain only through the high windows, behind the bedding, shelving and hanging lamp", () => {
    for (const [id, x, y, frame] of [
      ["warehouse", 123, 25, 118], ["large-warehouse", 106, 18, 103],
      ["kaiko-hut", 116, 23, 111], ["onsen-dressing", 95, 15, 104],
    ] as const) {
      const profile = motionProfile("shrine-" + id, false);
      expect(precipitationAllowed(profile, false, x, y)).toBe(true);
      expect(precipitationAllowed(profile, false, frame, y)).toBe(false);
      expect(precipitationAllowed(profile, false, x, 48)).toBe(false);
      expect(precipitationAllowed(profile, false, 15, y)).toBe(false);
    }
    expect(motionProfile("shrine-ruins-warehouse", false).rainWindows).toEqual([]);
  });

  it("leaves the view open but keeps the stacked paper screen, frame and sill dry", () => {
    const room = motionProfile("shrine-player-room", false);
    expect(precipitationAllowed(room, false, 81, 22)).toBe(true);
    for (const [x, y] of [[47, 22], [57, 22], [103, 22], [81, 39]]) {
      expect(precipitationAllowed(room, false, x, y)).toBe(false);
    }
  });

  it("clips weather behind the telescope and the bamboo pipe, and keeps the bridge dry", () => {
    expect(precipitationAllowed(motionProfile("shrine-star-room", false), false, 151, 36)).toBe(false);
    expect(precipitationAllowed(motionProfile("shrine-temizuya", true), true, 112, 19)).toBe(false);
    expect(motionProfile("shrine-ruins-bridge", true).rainWindows).toEqual([]);
  });
});
