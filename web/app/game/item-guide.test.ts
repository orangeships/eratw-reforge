import { afterEach, describe, expect, it } from "vitest";
import { buildEmptyGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { setDishMenu, type DishEntry } from "../../../modernization/runtime/state/dish-menu.js";
import { ITEM_ID } from "../../../modernization/runtime/state/items.js";
import { itemGuide } from "./item-guide.js";
import dishes from "./dishes.bundle.json";

afterEach(() => setDishMenu(null));

describe("inventory acquisition and purpose guide", () => {
  it("distinguishes owned furniture bonuses from obtaining new items", () => {
    const state = buildEmptyGameState();
    expect(itemGuide(state, ITEM_ID.桐木床).purposes.join(" ")).toContain("午睡");
    expect(itemGuide(state, ITEM_ID.榉木桌椅).purposes.join(" ")).toContain("学习");
    expect(itemGuide(state, ITEM_ID.栎木沙发).purposes.join(" ")).toContain("休息");
    const broom = itemGuide(state, ITEM_ID.特制竹箒);
    expect(broom.purposes.join(" ")).toContain("清扫委托");
    expect(broom.sources.join(" ")).toContain("尚未开放订制");
    expect(broom.sources.join(" ")).not.toContain("守矢神签");
  });

  it("explains the new refillable container and travel equipment routes", () => {
    const state = buildEmptyGameState();
    expect(itemGuide(state, 990).purposes.join(" ")).toContain("灌装牛奶");
    expect(itemGuide(state, 991).sources.join(" ")).toContain("交付一个空瓶");
    expect(itemGuide(state, 993).purposes.join(" ")).toContain("15 分钟");
    expect(itemGuide(state, 994).purposes.join(" ")).toContain("减半");
    expect(itemGuide(state, 998).purposes.join(" ")).toContain("0.1%");
  });
  it("links every White Day ingredient and gift to its playable recipe or purchase path", () => {
    const state = buildEmptyGameState();
    expect(itemGuide(state, 124).sources.join(" ")).toContain("春月 1～14 日");
    expect(itemGuide(state, 125).purposes.join(" ")).toContain("春月 14 日");
    expect(itemGuide(state, 126).sources.join(" ")).toContain("甜味料×5");
    expect(itemGuide(state, 128).sources.join(" ")).toContain("料理技能 4");
    expect(itemGuide(state, 84).purposes.join(" ")).toContain("白色情人节制作回礼");
    expect(itemGuide(state, 131).purposes.join(" ")).toContain("5 张");
  });

  it("describes the active homework and scouter loops and the inactive original entries", () => {
    const state = buildEmptyGameState();
    expect(itemGuide(state, 19).purposes.join(" ")).toContain("女子力测定");
    expect(itemGuide(state, 214).sources.join(" ")).toContain("慧音的授课");
    expect(itemGuide(state, 77).sources.join(" ")).toContain("制成后立即使用");
    expect(itemGuide(state, 141).sources.join(" ")).toContain("内部编号");
    expect(itemGuide(state, 989).sources.join(" ")).toContain("1,000,000 円");
    expect(itemGuide(state, 989).purposes.join(" ")).toContain("订婚");
    expect(itemGuide(state, 996).purposes.join(" ")).toContain("使用代码已被注释");
  });

  it("shows pre-aged brew consumption, rice starter extraction and actual egg dishes", () => {
    const state = buildEmptyGameState();
    setDishMenu({ dishes: dishes.dishes as unknown as Record<string, DishEntry> });
    expect(itemGuide(state, 661).purposes.join(" ")).toContain("莓子酒");
    expect(itemGuide(state, 661).sources.join(" ")).toContain("调合");
    expect(itemGuide(state, 671).sources.join(" ")).toContain("取酒");
    expect(itemGuide(state, 671).purposes.join(" ")).toContain("酒虫投料");
    for (const id of [711, 712, 923]) {
      expect(itemGuide(state, id).purposes.join(" ")).toContain("制作料理的食材");
    }
  });
});
