// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { eaglovDispatchOf } from "../../../modernization/runtime/state/eaglov-dispatch.js";
import { buildEagloVContext } from "../../../modernization/runtime/state/eaglov-context.js";
import { eaglovEffectLayers } from "../../../modernization/runtime/state/eaglov-effects.js";
import { eaglovPortrait, type EagloVBundle } from "../../../modernization/runtime/state/eaglov-portrait.js";
import { TEQUIP_ID } from "../../../modernization/runtime/state/settlement.js";
import { eaglovPortraitForState } from "./eaglov-portraits.js";
import bundle from "./eaglov-portraits.bundle.json";
import PortraitSprite from "./PortraitSprite.js";
import CharacterFace from "./CharacterFace.js";

afterEach(cleanup);

const section = /_(左断|右断)_/;

describe("EagloV everyday portraits", () => {
  it("never paints cutaways on idle Reimu at the shrine approach, including the roster face", () => {
    const state = buildInitialState(1);
    state.master.location = state.charas[1].location = "神社:参道";
    state.time.tickValue = 7 * 60 + 18;
    state.time.hourOfDay = 7;
    const { container } = render(<>
      <PortraitSprite state={state} charaNum={1} source={undefined} alt="灵梦" />
      <CharacterFace state={state} charaNum={1} size={64} />
    </>);
    expect(container.querySelectorAll("[data-layer-count]")).toHaveLength(2);
    const sprites = Array.from(container.querySelectorAll("[data-sprite]"), node => node.getAttribute("data-sprite")!);
    expect(sprites.length).toBeGreaterThanOrEqual(4);
    expect(sprites.filter(name => section.test(name))).toEqual([]);
  });

  it("checks both render dimensions and pack selections for every shipped character across the day", () => {
    const state = buildInitialState(1);
    const errors: string[] = [];
    for (const key of Object.keys(bundle)) {
      const id = Number(key);
      const pack = eaglovDispatchOf(id)!;
      expect(state.charas[id]).toBeDefined();
      for (let hour = 0; hour < 24; hour++) {
        state.time.hourOfDay = hour;
        state.time.tickValue = hour * 60 + 18;
        for (const kind of ["standing", "face"] as const) {
          for (const selection of [0, pack.packId]) {
            const art = eaglovPortraitForState(state, id, selection, kind);
            if (!art?.layers.length) errors.push(`${id}/${hour}/${kind}/${selection} missing`);
            for (const layer of art?.layers ?? []) {
              if (section.test(layer.sprite)) errors.push(`${id}/${hour}/${kind}/${selection}: ${layer.sprite}`);
            }
          }
        }
      }
    }
    expect(errors.length, errors.slice(0, 5).join(", ")).toBe(0);
  }, 20000);

  it("only supplies explicit and consistent active relations to the effect rules", () => {
    const state = buildInitialState(1);
    const slot = state.charas[1];
    const check = () => {
      const ctx = buildEagloVContext(state, 1);
      ctx.random = () => 0.9;
      return eaglovEffectLayers(ctx, ["通常", ""], [], name => name === "EagloV_左断_肠插入");
    };
    delete slot.state.TEQUIP[TEQUIP_ID.Ａ性交];
    expect(check()).toEqual([]);
    slot.state.TEQUIP[TEQUIP_ID.Ａ性交] = -1;
    expect(check()).toEqual([]);
    slot.state.TEQUIP[TEQUIP_ID.Ａ性交] = 0;
    state.master.state.TEQUIP[TEQUIP_ID.Ａ性交] = 1;
    expect(check()).toEqual([{ primary: "ダミー", secondary: "EagloV_左断_肠插入" }]);
    // Even when a real relation qualifies, a hover-only layer must not
    // overlay the main pose. Do not suppress legitimate primary effects.
    const entry = (bundle as unknown as EagloVBundle)["1"];
    const ctx = buildEagloVContext(state, 1);
    ctx.random = () => 0.9;
    const idle = eaglovPortrait(entry, ctx, "standing");
    expect(idle.layers.some(layer => section.test(layer.sprite))).toBe(false);
    const command = eaglovPortrait(entry, { ...ctx, prevCom: 4, tflag: { 103: 1 } }, "standing");
    expect(command.layers.filter(layer => section.test(layer.sprite)).map(layer => layer.sprite))
      .toEqual(["EagloV_右断_肛門展示"]);
    state.master.state.TEQUIP[TEQUIP_ID.Ａ性交] = 11;
    expect(check()).toEqual([]);
  });
});
