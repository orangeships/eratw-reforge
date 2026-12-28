import { describe, expect, it } from "vitest";
import { BASE_ID, CFLAG_ID, TALENT_ID } from "../../../modernization/runtime/state/settlement.js";
import { ensureRinnosuke } from "../../../modernization/runtime/world/dynamic-characters.js";
import { buildInitialState } from "../state/game-state-store.js";
import {
  nextClickExpression,
  portraitForClothing,
  portraitForCommand,
  portraitForExpression,
  portraitForState,
  portraitForVariant,
  portraitForSpriteName,
  portraitSourceForState,
  portraitVariantIds,
  statePortraitExpression,
  type PortraitSource,
} from "./portrait-expression.js";

const normal = { sprite: "立絵_服_通常_1", src: "portraits/1-normal.webp", rect: [0, 0, 10, 10] as const };
const portrait: PortraitSource = {
  ...normal,
  variants: {
    smile: { sprite: "立絵_服_笑顔_1", src: "portraits/1-smile.webp", rect: [10, 0, 10, 10] },
    angry: { sprite: "立絵_服_憤怒_1", src: "portraits/1-angry.webp", rect: [20, 0, 10, 10] },
  },
  variantCount: { standing: 1, face: 1 },
  packs: [
    {
      id: 1,
      label: "冬服",
      standing: {
        sprite: "別立ち_服_通常_1",
        src: "portraits/1-alt.webp",
        rect: [0, 0, 10, 10],
        commandImages: {
          "60": {
            clothed: { sprite: "別立ち_服_COM60_1", src: "portraits/1-com60.webp", rect: [0, 0, 10, 10] },
            naked: { sprite: "別立ち_裸_COM60_1", src: "portraits/1-com60.webp", rect: [10, 0, 10, 10] },
          },
        },
        variants: {
          smile: { sprite: "別立ち_服_笑顔_1", src: "portraits/1-alt.webp", rect: [10, 0, 10, 10] },
        },
      },
    },
  ],
};

describe("portrait expression resolver", () => {
  it("uses upstream-indexed faces for clicks and authored image requests", () => {
    expect(nextClickExpression(portrait, "normal")).toBe("smile");
    expect(portraitForExpression(portrait, "smile")?.sprite).toBe("立絵_服_笑顔_1");
    expect(portraitForSpriteName(portrait, "立絵_服_憤怒_1")?.sprite).toBe("立絵_服_憤怒_1");
    expect(portraitForSpriteName(portrait, "unindexed")?.sprite).toBe(normal.sprite);
  });

  it("gives sleep and anger state precedence over cosmetic click faces", () => {
    const state = buildInitialState(1);
    const chara = state.charas[1]!;
    expect(statePortraitExpression(state, chara.charaNum)).toBe("normal");
    chara.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(statePortraitExpression(state, chara.charaNum)).toBe("sleep");
    chara.state.CFLAG[CFLAG_ID.睡眠] = 0;
    // CALC_EXPRESSION_CORE L1: 憤怒 >= 500 → emotion-level drop → angry hover
    // (QOL_IMAGE.ERB:1433, absolute value, not value×2≥max).
    chara.state.BASE[BASE_ID.憤怒] = 500;
    expect(statePortraitExpression(state, chara.charaNum)).toBe("normal"); // base stays normal
    // 心情 == -1 → angry base (L0).
    chara.state.TALENT[TALENT_ID.心情] = -1;
    expect(statePortraitExpression(state, chara.charaNum)).toBe("angry");
  });

  it("selects the persisted alternate package before resolving its expression", () => {
    const state = buildInitialState(1);
    state.charas[1]!.state.CFLAG[CFLAG_ID.差し替え適用] = 1;
    expect(portraitForVariant(portrait, 1)?.sprite).toBe("別立ち_服_通常_1");
    expect(portraitForState(state, 1, portrait)?.sprite).toBe("別立ち_服_通常_1");
    expect(portraitForExpression(portraitForState(state, 1, portrait), "smile")?.sprite).toBe(
      "別立ち_服_笑顔_1",
    );
  });

  it("resolves DISPLAY_COM_IMAGE by command, package, and clothing", () => {
    const state = buildInitialState(1);
    state.charas[1]!.state.CFLAG[CFLAG_ID.差し替え適用] = 1;
    const selected = portraitForState(state, 1, portrait);
    expect(portraitForCommand(selected, 60, false)?.sprite).toBe("別立ち_服_COM60_1");
    expect(portraitForCommand(selected, 60, true)?.sprite).toBe("別立ち_裸_COM60_1");
    expect(portraitForCommand(selected, 61, false)).toBeUndefined();
    expect(portraitForClothing({ ...normal, nude: { ...normal, sprite: "裸" } }, true)?.sprite).toBe("裸");
  });

  it("keeps the default 裸 sheet when the selected package ships none", () => {
    // A package that has no 裸 art must not drop the default's 裸 branch: the
    // object spread in portraitForVariant used to wipe it, and the naked
    // render path then fell back to the package's CLOTHED art while the UI
    // still labelled the character 全裸. Upstream degrades a missing 裸
    // resource to the DEFAULT package's 裸 resource instead.
    const withNude: PortraitSource = {
      ...portrait,
      nude: { sprite: "立絵_裸_通常_1", src: "portraits/1-nude.webp", rect: [0, 180, 10, 10] },
    };
    // pack 1 has no `nude`
    const selected = portraitForVariant(withNude, 1)!;
    expect(selected.sprite).toBe("別立ち_服_通常_1");
    expect(portraitForClothing(selected, true)?.sprite).toBe("立絵_裸_通常_1");
    // clothed is still the package's own art
    expect(portraitForClothing(selected, false)?.sprite).toBe("別立ち_服_通常_1");
  });

  it("keeps a sprite-name lookup inside the already-resolved package", () => {
    // Walking `packs` here would let a sprite name belonging to another
    // package switch the visible art set; upstream addresses exactly one
    // 表示形式 so it cannot do that. Callers pass portraitForState() output.
    const selected = portraitForVariant(portrait, 1)!;
    expect(portraitForSpriteName(selected, "別立ち_服_笑顔_1")?.sprite).toBe("別立ち_服_笑顔_1");
    // a name that only exists in the default package must NOT leak in
    expect(portraitForSpriteName(selected, "立絵_服_憤怒_1")?.sprite).toBe("別立ち_服_通常_1");
  });

  it("uses the transformed character's package and sheet when 変化先 is active", () => {
    const state = buildInitialState(1);
    state.charas[1]!.state.CFLAG[CFLAG_ID.変化先] = 2;
    state.charas[2]!.state.CFLAG[CFLAG_ID.差し替え適用] = 1;
    const sources = {
      "1": portrait,
      "2": {
        ...normal,
        sprite: "transformed-normal",
        packs: [{ id: 1, label: "target", standing: { ...normal, sprite: "transformed-pack" } }],
        variantCount: { standing: 1, face: 0 },
      },
    } satisfies Record<string, PortraitSource | undefined>;
    expect(portraitSourceForState(state, 1, sources)?.sprite).toBe("transformed-normal");
    expect(portraitForState(state, 1, portraitSourceForState(state, 1, sources))?.sprite).toBe(
      "transformed-pack",
    );
  });

  it("resolves an authored resident portrait by stable role, not dynamic slot", () => {
    const state = buildInitialState(1);
    const rinnosuke = ensureRinnosuke(state);
    const sources = {
      "role:kourindou-shopkeeper": {
        ...normal,
        sprite: "立絵_服_通常_霖之助",
      },
    } satisfies Record<string, PortraitSource | undefined>;

    expect(portraitSourceForState(state, rinnosuke.charaNum, sources)?.sprite).toBe(
      "立絵_服_通常_霖之助",
    );
  });

  it("offers only the package ids that own art in the active dimension", () => {
    // Real bundle shape for a character whose package 2 ships only a 顔絵:
    // the declared range says 0..2 for 立絵, but there is no 立絵 for 2.
    const holed: PortraitSource = {
      ...normal,
      variantCount: { standing: 2, face: 2 },
      packs: [
        { id: 1, label: "a", standing: { ...normal, sprite: "s1" }, face: { ...normal, sprite: "f1" } },
        { id: 2, label: "b", face: { ...normal, sprite: "f2" } },
      ],
    };
    expect(portraitVariantIds(holed, "standing")).toEqual([0, 1]);
    expect(portraitVariantIds(holed, "face")).toEqual([0, 1, 2]);
    // a source with no packs at all keeps the legacy range (old bundles)
    expect(portraitVariantIds({ ...normal, variantCount: { standing: 2, face: 0 } }, "standing")).toEqual(
      [0, 1, 2],
    );
    expect(portraitVariantIds(undefined, "standing")).toEqual([0]);
  });

  it("snaps a saved package that has no art in this dimension", () => {
    const state = buildInitialState(1);
    state.charas[1]!.state.CFLAG[CFLAG_ID.差し替え適用] = 2;
    const holed: PortraitSource = {
      ...normal,
      variantCount: { standing: 3, face: 3 },
      packs: [
        { id: 1, label: "a", standing: { ...normal, sprite: "s1" } },
        { id: 3, label: "c", standing: { ...normal, sprite: "s3" } },
      ],
    };
    // package 2 was dropped, so the closest 立絵 is 1 (|1-2| < |3-2|)
    expect(portraitForState(state, 1, holed)?.sprite).toBe("s1");
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.差し替え適用]).toBe(2);
  });
});
