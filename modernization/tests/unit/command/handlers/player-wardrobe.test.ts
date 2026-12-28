import { describe, expect, it } from "vitest";
import { CommandCatalog, resolveCommand } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { availableCommands } from "../../../../runtime/command/available.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { mockIssueCommandIntent } from "../../../../schemas/mock.js";
import { CFLAG_ID, EQUIP_SLOT } from "../../../../runtime/state/settlement.js";
import { ITEM_ID, itemCount } from "../../../../runtime/state/items.js";
import { shopBuy } from "../../../../runtime/state/shop.js";
import { showTop, showBottom } from "../../../../runtime/state/clothing.js";
import { migrateGameState, GAME_STATE_SCHEMA_VERSION } from "../../../../runtime/state/game-state-migration.js";
import { situationTags } from "../../../../runtime/state/situation.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

function home() {
  const state = buildSeededGameState();
  state.homeLocation = state.master.homeLocation = state.master.location = "神社:居間";
  state.master.state.EQUIP = { [EQUIP_SLOT.裤子]: 1, [EQUIP_SLOT.上身衣服２]: 1, [EQUIP_SLOT.上半身内衣２]: 2, [EQUIP_SLOT.其他１]: 5 };
  state.master.state.CFLAG[CFLAG_ID.基本服装SET] = 1;
  return state;
}

describe("inventory wardrobe COM429", () => {
  it("buys, switches, saves, restores three reusable outfits through the ordinary command", () => {
    const state = home();
    const original = structuredClone(state.master.state.EQUIP);
    const catalog = new CommandCatalog();
    registerDailyHandlers(catalog);
    for (const id of [ITEM_ID.女僕服, ITEM_ID.護士服, ITEM_ID.聖誕服]) {
      expect(shopBuy(state, id, 1)).toMatchObject({ ok: true, total: 5000 });
    }
    const issue = (from: typeof state, choice: number | string) => resolveCommand({ ...mockIssueCommandIntent(0, 429, undefined, 0), promptAnswer: pickOneAnswer(choice) }, from, { catalog, now: () => 0 });
    expect(availableCommands(catalog, state, 0).find(command => command.commandNo === 429)).toMatchObject({ usable: true, labelOverride: "更换服装" });
    const maid = issue(state, ITEM_ID.女僕服);
    expect(maid.outcome).toBe("ok");
    expect(maid.state.master.state.CFLAG[CFLAG_ID.基本服装SET]).toBe(4);
    expect(showTop(maid.state.master)).toBeTruthy();
    expect(showBottom(maid.state.master)).toBeTruthy();
    expect(maid.state.master.state.EQUIP[EQUIP_SLOT.上半身内衣２]).toBe(2);
    expect(itemCount(maid.state, ITEM_ID.女僕服)).toBe(1);
    const nurse = issue(maid.state, ITEM_ID.護士服);
    expect(nurse.outcome).toBe("ok");
    expect(nurse.state.master.state.CFLAG[CFLAG_ID.基本服装SET]).toBe(56);
    const santa = issue(nurse.state, ITEM_ID.聖誕服);
    expect(santa.outcome).toBe("ok");
    expect(santa.state.master.state.CFLAG[CFLAG_ID.基本服装SET]).toBe(57);
    expect(showBottom(santa.state.master)).toBeTruthy();
    expect(situationTags(santa.state).some(tag => tag.text === "穿着圣诞服")).toBe(true);
    const saved = migrateGameState(JSON.parse(JSON.stringify(santa.state)), home()).state;
    expect(saved.schemaVersion).toBe(GAME_STATE_SCHEMA_VERSION);
    expect(saved.playerWardrobe).toEqual(santa.state.playerWardrobe);
    const restored = issue(saved, "restore");
    expect(restored.outcome).toBe("ok");
    expect(restored.state.playerWardrobe).toBeUndefined();
    for (const [key, value] of Object.entries(original)) expect(restored.state.master.state.EQUIP[Number(key)]).toBe(value);
    expect(restored.state.master.state.CFLAG[CFLAG_ID.基本服装SET]).toBe(1);
    expect(itemCount(restored.state, ITEM_ID.聖誕服)).toBe(1);
  });

  it("rejects unowned outfits and public dressing attempts without changing time or equipment", () => {
    const state = home();
    shopBuy(state, ITEM_ID.女僕服, 1);
    const catalogue = new CommandCatalog(); registerDailyHandlers(catalogue);
    const issue = (choice: number) => resolveCommand({ ...mockIssueCommandIntent(0, 429, undefined, 0), promptAnswer: pickOneAnswer(choice) }, state, { catalog: catalogue, now: () => 0 });
    expect(issue(ITEM_ID.護士服).outcome).toBe("noop");
    state.master.location = "神社:境内";
    expect(issue(ITEM_ID.女僕服).outcome).toBe("blocked");
    expect(state.playerWardrobe).toBeUndefined();
    expect(state.time.tickValue).toBe(0);
  });
});
