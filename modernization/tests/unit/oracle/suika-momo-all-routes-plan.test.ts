import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSuikaMomoAllRoutesOracleCases } from "../../../oracle/suika-momo-all-routes-plan.js";
import type { GeneratedNativeDialogueAssets } from "../../../runtime/kojo/native-packs/generated-assets.js";

const assetPath = resolve(import.meta.dirname, "../../../../web/app/game/suika-momo.native-dialogue.json");

describe("Suika MOMO all-route Oracle plan", () => {
  it("builds one autonomous fixture for every indexed native route", async () => {
    const assets = JSON.parse(await readFile(assetPath, "utf8")) as GeneratedNativeDialogueAssets;
    const routes = buildSuikaMomoAllRoutesOracleCases(assets);
    expect(routes).toHaveLength(297);
    expect(new Set(routes.map((route) => route.routeKey)).size).toBe(297);
    expect(Object.fromEntries(
      [...new Set(routes.map((route) => route.fixture.category))].map((category) => [
        category,
        routes.filter((route) => route.fixture.category === category).length,
      ]),
    )).toEqual({
      COMMAND: 172,
      SCOM: 11,
      EVENT: 30,
      SP_EVENT: 3,
      COUNTER: 53,
      PALAM: 26,
      ENCOUNTER: 1,
      MARK: 1,
    });
  });

  it("maps dispatcher-only COUNTER, PALAM, and MARK state", async () => {
    const assets = JSON.parse(await readFile(assetPath, "utf8")) as GeneratedNativeDialogueAssets;
    const routes = buildSuikaMomoAllRoutesOracleCases(assets);
    const counter = routes.find((route) => route.routeKey === "COUNTER:1")!;
    const externalWrite = routes.find((route) => route.routeKey === "COM:364")!;
    const palam = routes.find((route) => route.routeKey === "PALAM:A2:23")!;
    const encounter = routes.find((route) => route.routeKey === "ENCOUNTER")!;
    const mark = routes.find((route) => route.routeKey === "MARK")!;
    expect(counter.fixture.state).toContainEqual({ scope: "TARGET", namespace: "TCVAR", id: 20, value: 1 });
    expect(externalWrite.fixture.additionalCharaNums).toContain(64);
    expect(palam.fixture).toMatchObject({ category: "PALAM", timing: 1 });
    expect(palam.fixture.state).toEqual(expect.arrayContaining([
      { scope: "TARGET", namespace: "TCVAR", id: 50, value: 2 ** 23 },
      { scope: "TARGET", namespace: "CFLAG", id: 331, value: 1 },
    ]));
    expect(encounter.fixture.input).toEqual({ kind: "string", value: "0" });
    expect(mark.fixture.state).toContainEqual({ scope: "GLOBAL", namespace: "TFLAG", id: 21, value: 1 });
  });
});
