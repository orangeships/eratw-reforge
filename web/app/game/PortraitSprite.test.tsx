/**
 * 立绘入口的接线测试 —— 确认「默认包 = 猫包（EagloV）」在 UI 层真的生效。
 *
 * 这条测试守的是「规则算对了，但界面没接上」这一类问题：单测覆盖不到 React
 * 组件，组件测试覆盖不到 bundle 是否真有图。
 */

import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import PortraitSprite from "./PortraitSprite.js";
import {
  emptyCharaSlotState,
  type GameState,
} from "../../../modernization/runtime/state/index.js";

/** 11 雾雨魔理沙 —— EagloV 分派角色，猫包触发包号 3，默认包 0 也走 EagloV。 */
const CHARA = 11;

function stateWithChara(): GameState {
  const master = emptyCharaSlotState();
  const chara = emptyCharaSlotState();
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 12 },
    master: { charaNum: 0, location: "", state: master },
    charas: { [CHARA]: { charaNum: CHARA, location: "", state: chara } },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: {} as GameState["readOnlyMetadata"],
  };
}

describe("PortraitSprite — 猫包（EagloV）默认立绘", () => {
  it("默认包（差し替え適用 == 0）渲染出 EagloV 分层，且图层 ≥ 2（体图 + 表情）", () => {
    const { container } = render(
      <PortraitSprite state={stateWithChara()} charaNum={CHARA} source={undefined} alt="魔理沙" />,
    );
    const sprite = container.querySelector<HTMLElement>("[data-layer-count]");
    expect(sprite, "没有渲染出 layered-sprite").not.toBeNull();
    const layers = Number(sprite?.dataset.layerCount ?? "0");
    expect(layers).toBeGreaterThanOrEqual(2);
    const sheets = [...container.querySelectorAll<HTMLImageElement>("img")];
    expect(sheets.length).toBeGreaterThanOrEqual(2);
    for (const sheet of sheets) {
      expect(sheet.getAttribute("src")).toContain("eaglov/");
    }
  });

  it("keeps the signed EagloV canvas offset for a fixed face without moving the stage", () => {
    const state = stateWithChara();
    const { container } = render(<>
      <PortraitSprite state={state} charaNum={CHARA} source={undefined} alt="头像" faceOnly frameWidth={90} frameHeight={90} />
      <PortraitSprite state={state} charaNum={CHARA} source={undefined} alt="立绘" />
    </>);
    const [face, stage] = container.querySelectorAll<HTMLElement>(".layered-sprite__canvas");
    // EagloV11 places a 300px canvas at -60 in the 180px face frame.
    expect(face?.style.left).toBe("-30px");
    expect(stage?.style.left).toBe("0px");
  });

  it("同时提供经典资源时仍按默认包展示分层立绘", () => {
    const { container } = render(
      <PortraitSprite
        state={stateWithChara()}
        charaNum={CHARA}
        source={{ sprite: "classic", src: "portraits/classic.png", rect: [0, 0, 100, 100] }}
        alt="魔理沙"
      />,
    );
    // 猫包可用，所以仍然走猫包；经典图不应出现。
    expect(container.querySelector('[data-layer-count]')).not.toBeNull();
  });
});
