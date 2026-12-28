import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { COM_DISPLAY_CN, comDisplayLabel } from "../../../runtime/command/com-display.generated.js";

interface ComDisplayEntry {
  readonly file: string;
  readonly sources: readonly string[];
  readonly returns: readonly { jp: string; cn: string }[];
  readonly dynamic: readonly string[];
}

const bundle = JSON.parse(
  readFileSync(new URL("../../../../web/app/game/com-display.bundle.json", import.meta.url), "utf8"),
) as Record<string, ComDisplayEntry>;

describe("generated COM display names", () => {
  it("covers the H-state display functions the runtime resolves", () => {
    for (const no of ["15", "19", "26", "42", "50", "60", "62", "73", "81", "82", "100", "130", "186"]) {
      expect(bundle[no], `command ${no}`).toBeDefined();
    }
  });

  it("keeps the upstream branch literals, translated", () => {
    const byNo = (no: string) =>
      Object.fromEntries(bundle[no]!.returns.map((r) => [r.jp, r.cn]));
    expect(byNo("26")).toMatchObject({
      "外出し": "体外射精",
      "外出し（ゴム）": "体外射精（套内）",
      "抜く": "拔出",
    });
    expect(byNo("186")["结束羞耻PLAY"]).toBe("结束羞耻PLAY");
    expect(byNo("100")["お尻ぺんぺん"]).toBe("打屁屁");
    expect(byNo("60")["対面立位"]).toBe("对面立位");
    expect(byNo("42")["陰蒂夾解除"]).toBe("解除阴蒂夹");
    expect(byNo("301")["紅茶を淹れる"]).toBe("泡红茶");
    expect(byNo("317")["激烈打夯"]).toBe("激烈打夯");
  });

  it("never emits an ERA BASIC identifier or status code as a name", () => {
    for (const [no, entry] of Object.entries(bundle)) {
      for (const r of entry.returns) {
        expect(r.jp, `command ${no}`).not.toMatch(/^[A-Z][A-Z0-9_]*$/);
        expect(r.jp, `command ${no}`).not.toMatch(/^-?\d+$/);
        expect(r.cn.length, `command ${no}`).toBeGreaterThan(0);
      }
    }
  });

  it("mirrors the generated TS table, with NAME_TR's fallback", () => {
    for (const entry of Object.values(bundle)) {
      for (const r of entry.returns) expect(COM_DISPLAY_CN[r.jp]).toBe(r.cn);
    }
    expect(comDisplayLabel("对不存在的上游字面量")).toBe("对不存在的上游字面量");
  });

  it("records the branches that need runtime state as dynamic instead of inventing a name", () => {
    for (const no of ["337", "367", "368", "443", "464", "482", "626", "698"]) {
      expect(bundle[no]!.dynamic.length, `command ${no}`).toBeGreaterThan(0);
      expect(bundle[no]!.returns, `command ${no}`).toHaveLength(0);
    }
  });
});
