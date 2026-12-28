import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { parseItemsText } from "../../../../importer/csv/items.js";
import {
  comf366HandlerEntry,
  comf367HandlerEntry,
  comf630HandlerEntry,
} from "../../../../runtime/command/handlers/commission.js";
import type { CommandContext } from "../../../../runtime/command/index.js";
import type { DialogueRouter } from "../../../../runtime/kojo/types.js";
import { runDayEnd } from "../../../../runtime/state/day-end.js";
import { MORNING_PHASES } from "../../../../runtime/world/day-cycle.js";
import { getTflag, TFLAG_ID } from "../../../../runtime/state/tflag.js";
import { adviceFor } from "../../../../runtime/state/commission-challenges.js";
import { createRng } from "../../../../runtime/command/rng.js";
import { advanceBanquetsInPlace, scheduleBanquet } from "../../../../runtime/world/banquet.js";
import { migrateGameState } from "../../../../runtime/state/game-state-migration.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import {
  COMMISSION_PROGRESS,
  COMMISSION_DEFS,
  acceptBlockDescription,
  acceptCommission,
  applyCommissionReport,
  canAcceptCommission,
  canBringCommissionClient,
  describeCommission,
  findSlotByClient,
  ITEM_CHEAP_INGREDIENT,
  ITEM_FISHING_ROD,
  ITEM_GOOD_FISH,
  ITEM_HIGH_INGREDIENT,
  commissionActName,
  commissionStatus,
  eligibleDefsForClient,
  executeCommissionCore,
  makeIraiId,
  runCommissionMorning,
  setCommissionProgress,
  setNewCommission,
} from "../../../../runtime/state/commission.js";
import { setDishMenu, type DishEntry } from "../../../../runtime/state/dish-menu.js";
import { seedDish } from "../../../../runtime/state/dish.js";
import { LETTER_MATERIAL_POOL } from "../../../../runtime/state/commission-materials.js";
import { MUSIC_SCORES, ownsMusicScore } from "../../../../runtime/state/music-scores.js";
import type { CommissionSlot, GameState } from "../../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { addItem, ITEM_ID, itemCount, removeItem } from "../../../../runtime/state/items.js";
import { ABL_ID, BASE_ID, CFLAG_ID, EXP_ID, FLAG_ID, PALAM_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";

const rng = {
  next: () => 0,
  int: () => 99,
  pick: <T>(a: readonly T[]) => a[0]!,
};

function addChara(state: GameState, charaNum: number, location = "神社:居間"): void {
  state.charas[charaNum] = {
    charaNum,
    callName: `角色${charaNum}`,
    location,
    homeLocation: location,
    state: emptyCharaSlotState(),
  };
}

/** Minimal DISHDATA stand-in so 一般依頼18 has something to order. */
const DISH_FIXTURE: Record<string, DishEntry> = {
  "101": {
    no: 101, name: "飯団", type: "軽食", skillLv: 0, time: 10, maxLimit: 120,
    taste: "和食/米/咸/", comment: "", ingredientCategory: "汎用",
    ingredients: [{ id: 81, name: "平价食材", rank: 1 }], uncookable: false,
  },
  "201": {
    no: 201, name: "盛飯", type: "主食", skillLv: 2, time: 40, maxLimit: 120,
    taste: "和食/米/夏物/", comment: "", ingredientCategory: "汎用",
    ingredients: [{ id: 81, name: "平价食材", rank: 1 }], uncookable: false,
  },
  "301": {
    no: 301, name: "小蛋糕", type: "甜点", skillLv: 3, time: 40, maxLimit: 120,
    taste: "洋食/蛋糕/中立温度/", comment: "", ingredientCategory: "草莓",
    ingredients: [{ id: 352, name: "草莓", rank: 3 }], uncookable: false,
  },
  "401": {
    no: 401, name: "红白馒头", type: "甜点", skillLv: 3, time: 40, maxLimit: 120,
    taste: "和食/饅頭/甜/", comment: "", ingredientCategory: "甜味料",
    ingredients: [{ id: 84, name: "甜味料", rank: 3 }], uncookable: false, spChara: 1,
  },
};

function ctx(
  state: GameState,
  commandNo: number,
  target: number,
  promptAnswer?: CommandContext["promptAnswer"],
): CommandContext {
  return {
    state,
    actor: 0,
    target,
    commandNo,
    rng,
    now: () => 1,
    ...(promptAnswer ? { promptAnswer } : {}),
  };
}

describe("Reimu's banquet delivery", () => {
  const def = COMMISSION_DEFS.find((entry) => entry.clientId === 1 && entry.localId === 103)!;
  function offered() {
    const base = buildSeededGameState();
    addChara(base, 1);
    Object.assign(base.time, { dayIndex: 5, season: 1, date: 1, tickValue: 5 * 1440 + 480 });
    const { state } = scheduleBanquet(base, createRng(1));
    expect(def.canGenerate(state, 1)).toBe(true);
    expect(setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered)).toBe(true);
    return state;
  }

  it("accepts, picks one stock, grows the scheduled banquet once and auto-reports in five minutes", () => {
    const state = offered();
    addItem(state, ITEM_ID.SAKE, 10);
    addItem(state, 561, 12);
    expect(comf366HandlerEntry.prompt!(ctx(state, 366, 1))?.question).toMatch(/内容：[\s\S]+报酬：[\s\S]+开宴时间：[\s\S]+要接受/);
    const accepted = comf366HandlerEntry.handler(ctx(state, 366, 1, pickOneAnswer("accept"))).state;
    const loaded = migrateGameState(accepted, state).state;
    const old = loaded.worldEvents![0]!;
    if (old.kind !== "banquet") throw new Error("expected banquet");
    expect(describeCommission(loaded, 1).join("")).toContain("蜂蜜酒");
    const prompt = comf367HandlerEntry.prompt!(ctx(loaded, 367, 1));
    expect(prompt?.options.map((o) => o.id)).toEqual([ITEM_ID.SAKE, 561]);
    const delivered = comf367HandlerEntry.handler(ctx(loaded, 367, 1, pickOneAnswer(561)));
    expect(delivered.outcome).toBe("ok");
    expect(delivered.events.some((e) => e.kind === "NARRATION" && e.text.includes("蜂蜜酒") && e.text.includes("+99"))).toBe(true);
    const next = delivered.state;
    expect(next.time.tickValue - loaded.time.tickValue).toBe(5);
    expect(itemCount(next, 561)).toBe(2);
    expect(itemCount(next, ITEM_ID.SAKE)).toBe(10);
    expect(next.flagStore[FLAG_ID.宴会差し入れ]).toBe(561);
    expect(next.flagStore[FLAG_ID.宴会规模]).toBe(old.initialScale + 99);
    expect(commissionStatus(next, 1)).toBe(COMMISSION_PROGRESS.EndedSuccess);
    expect(findSlotByClient(next, 1)).toBeUndefined();
    expect(comf367HandlerEntry.handler(ctx(next, 367, 1, pickOneAnswer(561))).outcome).toBe("blocked");
    const saved = migrateGameState(next, state).state;
    const event = saved.worldEvents![0]!;
    if (event.kind !== "banquet") throw new Error("expected banquet");
    expect(event.initialScale).toBe(old.initialScale + 99);
    expect(event.workRemaining[1]).toBe(event.initialScale);
    expect(event.cleanupRemaining[1]).toBe(Math.floor(event.initialScale / 6));
    expect(event.scheduledStartTick).toBe(old.scheduledStartTick);
    expect(event.forcedEndTick).toBeGreaterThan(old.forcedEndTick);
    saved.time.tickValue = event.scheduledStartTick;
    advanceBanquetsInPlace(saved);
    expect(saved.flagStore[FLAG_ID.宴会规模]).toBe(event.initialScale);
    saved.time.tickValue = event.forcedEndTick;
    advanceBanquetsInPlace(saved);
    expect(saved.flagStore[FLAG_ID.宴会差し入れ]).toBe(0);
  });

  it("binds legacy delivery slots to an upcoming party and preserves completed beats during preparation", () => {
    const state = offered();
    const slot = acceptCommission(state, 1)!;
    delete slot.sub;
    addItem(state, ITEM_ID.DOBUROKU, 10);
    const loaded = migrateGameState(state, state).state;
    const event = loaded.worldEvents![0]!;
    if (event.kind !== "banquet") throw new Error("expected banquet");
    loaded.time.tickValue = event.scheduledStartTick - 12;
    advanceBanquetsInPlace(loaded);
    const delivered = comf367HandlerEntry.handler({
      ...ctx(loaded, 367, 1, pickOneAnswer(ITEM_ID.DOBUROKU)),
      rng: { ...rng, int: (max) => max - 1 },
    });
    expect(delivered.state.flagStore[FLAG_ID.宴会规模]).toBe(event.initialScale + 999);
    const resized = delivered.state.worldEvents![0]!;
    if (resized.kind !== "banquet") throw new Error("expected banquet");
    expect(resized.program?.cursor).toBe(1);
    expect(resized.program?.beats[0]?.status).toBe("completed");
    expect(delivered.state.flagStore[FLAG_ID.宴会差し入れ]).toBe(ITEM_ID.DOBUROKU);
  });

  it("rejects mixed stock, cancelled or stale answers and expired offers", () => {
    const state = offered();
    const slot = acceptCommission(state, 1)!;
    addItem(state, ITEM_ID.SAKE, 5);
    addItem(state, ITEM_ID.DOBUROKU, 5);
    expect(comf367HandlerEntry.execCheck!(ctx(state, 367, 1)).ok).toBe(false);
    addItem(state, ITEM_ID.DOBUROKU, 5);
    for (const answer of [undefined, pickOneAnswer(ITEM_ID.SAKE), pickOneAnswer("execute")]) {
      const result = comf367HandlerEntry.handler(ctx(state, 367, 1, answer));
      expect(result.outcome).toBe("blocked");
      expect(result.state).toEqual(state);
    }
    const event = state.worldEvents![0]!;
    if (event.kind !== "banquet") throw new Error("expected banquet");
    event.scheduledStartTick += 1440;
    expect(executeCommissionCore(state, slot, rng, ITEM_ID.DOBUROKU).result).toBe("cancel");
    expect(itemCount(state, ITEM_ID.DOBUROKU)).toBe(10);
    runCommissionMorning(state, createRng(1));
    expect(commissionStatus(state, 1)).toBe(COMMISSION_PROGRESS.Expired);
    const stale = offered();
    stale.worldEvents = [];
    expect(canAcceptCommission(stale, 1)).toBe(false);
    expect(acceptCommission(stale, 1)).toBeNull();
    expect(def.canGenerate(stale, 1)).toBe(false);
  });
});

describe("commission handlers (366/367/630)", () => {
  it("accepts an offered commission exactly once and records an active slot", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((entry) => entry.clientId === 1 && entry.localId === 101)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);

    expect(acceptCommission(state, 1)).not.toBeNull();
    expect(commissionStatus(state, 1)).toBe(COMMISSION_PROGRESS.Active);
    expect(state.commissions?.slots).toHaveLength(1);
    expect(acceptCommission(state, 1)).toBeNull();
    expect(state.commissions?.slots).toHaveLength(1);
  });

  it("registers the complete 1-18 common commission catalog", () => {
    expect(
      COMMISSION_DEFS
        .filter((def) => def.kind === "common")
        .map((def) => def.localId)
        .sort((a, b) => a - b),
    ).toEqual(Array.from({ length: 18 }, (_, index) => index + 1));
  });

  it("matches all current unique client/local keys in the upstream data functions", () => {
    const dir = new URL("../../../../../eratw-sub-modding-main/ERB/コマンド関連/COMF/依頼/", import.meta.url);
    const keys = readdirSync(dir).flatMap((file) => {
      const match = /^固有依頼(\d+)_.*\.ERB$/.exec(file);
      if (!match) return [];
      const data = readFileSync(new URL(file, dir), "utf8").split("@IRAI_")[0]!;
      return [...data.matchAll(/^CASE (1\d\d)\s*$/gm)].map((entry) => `${Number(match[1])}:${entry[1]}`);
    });
    expect(keys).toHaveLength(22);
    expect(COMMISSION_DEFS.filter((d) => d.kind === "unique" && !d.legacyOnly)
      .map((d) => `${d.clientId}:${d.localId}`).sort()).toEqual(keys.sort());
  });

  it("keeps old Eiki book returns playable but never generates them again", () => {
    const state = buildSeededGameState();
    addChara(state, 30);
    addChara(state, 76);
    expect(eligibleDefsForClient(state, 30).filter((d) => d.kind === "unique").map((d) => d.localId)).toEqual([101]);
    const legacy = COMMISSION_DEFS.find((d) => d.clientId === 30 && d.localId === 102)!;
    expect(setNewCommission(state, 30, legacy)).toBe(false);
    state.charas[30]!.state.CFLAG[CFLAG_ID.依頼状況] = COMMISSION_PROGRESS.Offered;
    state.charas[30]!.state.CFLAG[CFLAG_ID.依頼内容] = makeIraiId(30, 102);
    expect(acceptCommission(state, 30)?.targetLocation).toBe("人間之里:鈴奈庵");
    state.master.location = "人間之里:鈴奈庵";
    const done = comf367HandlerEntry.handler(ctx(state, 367, 0));
    expect(commissionStatus(done.state, 30)).toBe(COMMISSION_PROGRESS.Completed);
  });

  it.each(["人間之里:鈴奈庵", "紅魔館:図書館"])("borrows at %s without requiring Satori to accompany the player", (location) => {
    const state = buildSeededGameState();
    addChara(state, 49);
    const request = COMMISSION_DEFS.find((d) => d.clientId === 49 && d.localId === 101)!;
    setNewCommission(state, 49, request, COMMISSION_PROGRESS.Offered);
    acceptCommission(state, 49);
    expect(comf367HandlerEntry.execCheck!(ctx(state, 367, 49)).ok).toBe(false);
    state.master.location = location;
    const done = comf367HandlerEntry.handler(ctx(state, 367, 0));
    expect(done.state.time.tickValue - state.time.tickValue).toBe(5);
    expect(commissionStatus(done.state, 49)).toBe(COMMISSION_PROGRESS.Completed);
    done.state.master.location = state.charas[49]!.location;
    const reported = comf366HandlerEntry.handler(ctx(done.state, 366, 49));
    expect(reported.state.money).toBe(state.money + 500);
    expect(findSlotByClient(reported.state, 49)).toBeUndefined();
  });

  it("applies source prerequisites before exposing unique requests", () => {
    const state = buildSeededGameState();
    addChara(state, 13);
    const iceCream = COMMISSION_DEFS.find((entry) => entry.clientId === 13 && entry.localId === 101)!;
    expect(iceCream.canGenerate(state, 13)).toBe(false);
    addChara(state, 14);
    expect(iceCream.canGenerate(state, 13)).toBe(true);

    addChara(state, 23);
    const casino = COMMISSION_DEFS.find((entry) => entry.clientId === 23 && entry.localId === 101)!;
    expect(casino.canGenerate(state, 23)).toBe(true);
    state.casinoChips = 100;
    expect(casino.canGenerate(state, 23)).toBe(true); // Chips gate delivery, not the offer.

    addChara(state, 30);
    addChara(state, 76);
    const komachi = COMMISSION_DEFS.find((entry) => entry.clientId === 30 && entry.localId === 101)!;
    state.time.dayIndex = 0; // Monday in the eraTW weekday convention.
    state.time.hourOfDay = 12;
    expect(komachi.canGenerate(state, 30)).toBe(true);
    expect(komachi.canAccept?.(state, 30)).toBe(false);
    state.time.hourOfDay = 16;
    // The source generates when Komachi can be met; the weekday/time/location
    // window is checked when the offered request is accepted.
    expect(komachi.canGenerate(state, 30)).toBe(true);
    expect(komachi.canAccept?.(state, 30)).toBe(false);
  });

  it("executes a unique procure request and settles its source reward", () => {
    const state = buildSeededGameState();
    addChara(state, 10);
    const def = COMMISSION_DEFS.find((entry) => entry.clientId === 10 && entry.localId === 101)!;
    setNewCommission(state, 10, def, COMMISSION_PROGRESS.Offered);
    const slot = acceptCommission(state, 10)!;
    addItem(state, ITEM_ID.SAKE, 1);
    const beforeMoney = state.money;
    expect(executeCommissionCore(state, slot, rng).result).toBe("success");
    expect(itemCount(state, ITEM_ID.SAKE)).toBe(0);
    applyCommissionReport(state, slot, true, rng);
    expect(state.money).toBe(beforeMoney + 5000);
    expect(state.charas[10]!.state.PALAM[PALAM_ID.好意]).toBeGreaterThan(0);
    expect(state.charas[10]!.state.TALENT[TALENT_ID.心情]).toBe(1);
  });

  it("keeps source-backed seasonal, location, and target gates distinct", () => {
    const state = buildSeededGameState();
    addChara(state, 42);
    const hatate = COMMISSION_DEFS.find((entry) => entry.clientId === 42 && entry.localId === 101)!;
    expect(hatate.canGenerate(state, 42)).toBe(false);
    state.charas[42]!.state.CFLAG[CFLAG_ID.はたて美食記事] = 1;
    state.master.state.ABL[ABL_ID.教養] = 1;
    expect(hatate.canGenerate(state, 42)).toBe(true);

    addChara(state, 79);
    const hina = COMMISSION_DEFS.find((entry) => entry.clientId === 79 && entry.localId === 101)!;
    state.time.season = 2;
    expect(hina.canGenerate(state, 79)).toBe(false);
    state.time.season = 1;
    expect(hina.canGenerate(state, 79)).toBe(true);

    addChara(state, 159);
    const oldLost = COMMISSION_DEFS.find((entry) => entry.clientId === 159 && entry.localId === 102)!;
    expect(oldLost.canGenerate(state, 159)).toBe(false);
    addChara(state, 11, "魔法之森:森林的入口");
    expect(oldLost.canGenerate(state, 159)).toBe(true);
  });

  it("settles a source-rich unique work request before its report reward", () => {
    const state = buildSeededGameState();
    addChara(state, 14);
    const def = COMMISSION_DEFS.find((entry) => entry.clientId === 14 && entry.localId === 101)!;
    setNewCommission(state, 14, def, COMMISSION_PROGRESS.Offered);
    const slot = acceptCommission(state, 14)!;
    const beforeMasterWill = state.master.state.BASE[BASE_ID.気力] ?? 0;
    expect(executeCommissionCore(state, slot, rng).result).toBe("success");
    expect((state.master.state.BASE[BASE_ID.気力] ?? 0)).toBe(beforeMasterWill - 100);
    expect(state.charas[14]!.state.PALAM[PALAM_ID.好意]).toBeGreaterThan(0);
    applyCommissionReport(state, slot, true, rng);
    expect(itemCount(state, ITEM_ID.FROG)).toBe(1);
  });

  it("does not add the generic ten-minute tail to fixed 120-minute work requests", () => {
    const state = buildSeededGameState();
    addChara(state, 42);
    const hatate = COMMISSION_DEFS.find((entry) => entry.clientId === 42 && entry.localId === 101)!;
    setNewCommission(state, 42, hatate, COMMISSION_PROGRESS.Offered);
    const hatateSlot = acceptCommission(state, 42)!;
    expect(executeCommissionCore(state, hatateSlot, rng).result).toBe("success");
    expect(state.time.tickValue).toBe(120);

    const second = buildSeededGameState();
    Object.assign(second.time, { season: 2, date: 1, dayIndex: 0, hourOfDay: 10 });
    second.master.location = "三途川:川辺";
    addChara(second, 76, "三途川:川辺");
    const komachi = COMMISSION_DEFS.find((entry) => entry.clientId === 76 && entry.localId === 101)!;
    setNewCommission(second, 76, komachi, COMMISSION_PROGRESS.Offered);
    const komachiSlot = acceptCommission(second, 76)!;
    expect(executeCommissionCore(second, komachiSlot, rng).result).toBe("success");
    expect(second.time.tickValue).toBe(120);
  });

  it("consumes casino chips for the source-backed chip request", () => {
    const state = buildSeededGameState();
    addChara(state, 23);
    const def = COMMISSION_DEFS.find((entry) => entry.clientId === 23 && entry.localId === 101)!;
    setNewCommission(state, 23, def, COMMISSION_PROGRESS.Offered);
    const slot = acceptCommission(state, 23)!;
    state.casinoChips = 100;
    const beforeMoney = state.money;
    expect(executeCommissionCore(state, slot, rng).result).toBe("success");
    expect(state.casinoChips).toBe(0);
    applyCommissionReport(state, slot, true, rng);
    expect(state.money).toBe(beforeMoney + 20000);
  });

  it("keeps the sensitive 139/101 request fail-closed until thick-semen talent is present", () => {
    const state = buildSeededGameState();
    addChara(state, 139);
    state.master.state.TALENT[TALENT_ID.性別] = 1;
    state.charas[139]!.state.EXP[EXP_ID.精液経験] = 1;
    const def = COMMISSION_DEFS.find((entry) => entry.clientId === 139 && entry.localId === 101)!;
    expect(eligibleDefsForClient(state, 139).some((entry) => entry === def)).toBe(true);
    setNewCommission(state, 139, def, COMMISSION_PROGRESS.Offered);
    const slot = acceptCommission(state, 139)!;
    expect(executeCommissionCore(state, slot, rng).result).toBe("unresolved");
    state.master.state.TALENT[TALENT_ID.濃厚精液] = 1;
    expect(executeCommissionCore(state, slot, rng).result).toBe("success");
  });

  it.each(Array.from({ length: 18 }, (_, index) => index + 1))(
    "has an executable core branch for common commission %i",
    (localId) => {
      const state = buildSeededGameState();
      addChara(state, 1);
      addChara(state, 2);
      const def = COMMISSION_DEFS.find((entry) => entry.kind === "common" && entry.localId === localId)!;
      const slot: CommissionSlot = {
        iraiId: makeIraiId(1, localId),
        clientId: 1,
        localId,
        kind: "common",
        task: def.task,
        acceptedDay: state.time.dayIndex,
        deadlineDay: 0,
        targetCharaNum: 2,
        targetLocation: state.master.location,
        itemId: def.itemId,
        itemQty: def.itemQty,
      };
      if (localId === 13) addItem(state, ITEM_GOOD_FISH, 1);
      if (localId === 14) addItem(state, def.itemId!, def.itemQty!);
      if (localId === 17 || localId === 18) {
        state.dish = seedDish({ name: "饭团", type: 0, taste: "普通/", limit: 100 });
      }

      const answer = localId === 16 ? `${adviceFor(state, slot).key}-0` : undefined;
      expect(executeCommissionCore(state, slot, rng, answer).result).not.toBe("cancel");
    },
  );

  it("morning refresh turns newly generated requests into offered requests and is idempotent per day", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 14)!;

    expect(setNewCommission(state, 1, def, COMMISSION_PROGRESS.Generated)).toBe(true);
    runCommissionMorning(state, rng);
    expect(commissionStatus(state, 1)).toBe(COMMISSION_PROGRESS.Offered);

    runCommissionMorning(state, rng);
    expect(commissionStatus(state, 1)).toBe(COMMISSION_PROGRESS.Offered);
  });

  it("366 accepts an offered commission; 367 executes it and auto-reports when target is the client", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 3)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);

    const accepted = comf366HandlerEntry.handler(
      ctx(state, 366, 1, pickOneAnswer("accept")),
    );
    expect(accepted.outcome).toBe("ok");
    expect(commissionStatus(accepted.state, 1)).toBe(COMMISSION_PROGRESS.Active);
    expect(accepted.state.commissions?.slots).toHaveLength(1);
    expect(commissionActName(accepted.state, 1)).toBe(def.actName);

    const executed = comf367HandlerEntry.handler(ctx(accepted.state, 367, 1));
    expect(executed.outcome).toBe("ok");
    expect(executed.state.commissions?.slots).toHaveLength(0);
    expect(commissionStatus(executed.state, 1)).toBe(COMMISSION_PROGRESS.EndedSuccess);
    expect(executed.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBeGreaterThan(0);
    expect(executed.events.some((event) => event.kind === "NARRATION" && event.text === "%CALLNAME:MASTER%陪%CALLNAME:TARGET%一起玩")).toBe(true);
    expect(executed.events.some((event) => event.kind === "NARRATION" && event.text.includes("执行了「一起玩吧」"))).toBe(false);
  });

  it("awards the fairy's score once when a completed commission is reported", () => {
    const state = buildSeededGameState();
    addChara(state, 14);
    const def = COMMISSION_DEFS.find(entry => entry.kind === "common" && entry.localId === 3)!;
    expect(setNewCommission(state, 14, def, COMMISSION_PROGRESS.Offered)).toBe(true);
    const slot = acceptCommission(state, 14)!;
    setCommissionProgress(state, 14, COMMISSION_PROGRESS.Completed, slot.iraiId);
    const rng = { next: () => 0, int: () => 0, pick: <T,>(values: readonly T[]) => values[0]! };
    const result = comf366HandlerEntry.handler({ ...ctx(state, 366, 14), rng });
    expect(result.outcome).toBe("ok");
    expect(ownsMusicScore(result.state, 10951)).toBe(true);
    expect(result.events.some(event => event.kind === "NARRATION" && event.text.includes("获得乐谱"))).toBe(true);
    const replay = comf366HandlerEntry.handler({ ...ctx(result.state, 366, 14), rng });
    expect(MUSIC_SCORES.filter(score => ownsMusicScore(replay.state, score.id))).toEqual(MUSIC_SCORES.filter(score => ownsMusicScore(result.state, score.id)));
  });

  it("shows the source handover line rather than the request title when wood is delivered", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((entry) => entry.kind === "common" && entry.localId === 14)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const slot = acceptCommission(state, 1)!;
    addItem(state, def.itemId!, def.itemQty!);

    const executed = comf367HandlerEntry.handler(ctx(state, 367, 1));
    expect(executed.events.some((event) => event.kind === "NARRATION" && event.text === "%CALLNAME:MASTER%交付了木柴")).toBe(true);
    expect(executed.events.some((event) => event.kind === "NARRATION" && event.text.includes(def.name))).toBe(false);
    expect(executed.events.some((event) => event.kind === "NARRATION" && event.text === "获得了平价食材×3")).toBe(true);
    expect(itemCount(executed.state, def.itemId!)).toBe(0);
    expect(itemCount(executed.state, ITEM_CHEAP_INGREDIENT)).toBe(3);
    expect(commissionStatus(executed.state, slot.clientId)).toBe(COMMISSION_PROGRESS.EndedSuccess);
  });

  it("exposes a genuinely missing commission scene to the L1 fallback boundary", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 3)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const dialogueRouter = {
      resolveIraiKojoDetailed: () => ({
        status: "not-authored" as const,
        lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      }),
    } as DialogueRouter;

    const result = comf366HandlerEntry.handler({
      ...ctx(state, 366, 1, pickOneAnswer("accept")),
      dialogueRouter,
    });

    expect(result.outcome).toBe("ok");
    expect(result.commandKojoResolution).toMatchObject({ status: "not-authored", lines: [] });
  });

  it("surfaces common 8 as 送出信件 at the recipient and completes it there", () => {
    const state = buildSeededGameState();
    state.master.location = "神社:居間";
    state.charas[1] = {
      charaNum: 1,
      callName: "委托人",
      location: "神社:居間",
      homeLocation: "神社:居間",
      state: emptyCharaSlotState(),
    };
    state.charas[2] = {
      charaNum: 2,
      callName: "收信人",
      location: "神社:居間",
      homeLocation: "神社:居間",
      state: emptyCharaSlotState(),
    };
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 8)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);

    const accepted = comf366HandlerEntry.handler(ctx(state, 366, 1, pickOneAnswer("accept")));
    expect(accepted.outcome).toBe("ok");
    expect(accepted.state.commissions?.slots[0]?.targetCharaNum).toBe(2);
    expect(commissionActName(accepted.state, 2)).toBe("送出信件");
    expect(comf367HandlerEntry.execCheck!(ctx(accepted.state, 367, 2))).toEqual({ ok: true });

    const executed = comf367HandlerEntry.handler(ctx(accepted.state, 367, 2));
    expect(executed.outcome).toBe("ok");
    expect(commissionStatus(executed.state, 1)).toBe(COMMISSION_PROGRESS.Completed);
    expect(executed.state.commissions?.slots).toHaveLength(1);
    expect(executed.state.charas[2]!.state.PALAM[PALAM_ID.好意]).toBeGreaterThan(0);
    expect(executed.events.some((event) => event.kind === "NARRATION" && /把保管着的信交给了/.test(event.text))).toBe(true);
    expect(executed.events.some((event) => event.kind === "NARRATION" && /报告|報告/.test(event.text))).toBe(true);

    const reportContext = ctx(executed.state, 366, 1);
    reportContext.rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    const reported = comf366HandlerEntry.handler(reportContext);
    expect(reported.outcome).toBe("ok");
    expect(commissionStatus(reported.state, 1)).toBe(COMMISSION_PROGRESS.EndedSuccess);
    expect(reported.state.commissions?.slots).toHaveLength(0);
    expect(reported.state.charas[1]!.state.PALAM[PALAM_ID.好意]).toBeGreaterThan(0);
    expect(itemCount(reported.state, LETTER_MATERIAL_POOL[0]!.id)).toBe(4);
    expect(reported.events.filter((event) => event.kind === "NARRATION" && event.text === `获得了${LETTER_MATERIAL_POOL[0]!.name}`)).toHaveLength(4);
  });

  it("uses the source 600..699 price-limited material pool for send-letter reports", () => {
    const source = readFileSync(new URL("../../../../../eratw-sub-modding-main/CSV/Item.csv", import.meta.url), "utf8");
    const expected = parseItemsText(source)
      .filter(({ id, price }) => id >= 600 && id < 700 && price <= 3000)
      .map(({ id, name }) => ({ id, name }));
    expect(LETTER_MATERIAL_POOL).toEqual(expected);

    const state = buildSeededGameState();
    addChara(state, 1);
    addChara(state, 2);
    const def = COMMISSION_DEFS.find((entry) => entry.kind === "common" && entry.localId === 8)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
    const slot = acceptCommission(state, 1)!;
    for (const material of LETTER_MATERIAL_POOL) addItem(state, material.id, 99);
    const onlyEligible = LETTER_MATERIAL_POOL[1]!;
    removeItem(state, onlyEligible.id, 1);
    const granted = applyCommissionReport(state, slot, true, { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! });
    expect(granted).toEqual(Array(4).fill(onlyEligible));
    expect(itemCount(state, onlyEligible.id)).toBe(102);
  });

  it("fires recipient delivery scenes, then client report kojo before material narration", () => {
    const state = buildSeededGameState();
    state.master.location = "神社:居間";
    addChara(state, 1);
    addChara(state, 2);
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
    const def = COMMISSION_DEFS.find((entry) => entry.kind === "common" && entry.localId === 8)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const accepted = comf366HandlerEntry.handler(ctx(state, 366, 1, pickOneAnswer("accept")));
    const calls: string[] = [];
    const dialogueRouter = {
      resolveIraiKojoDetailed: (charaNum: number, role: string, scene: string) => {
        calls.push(`${charaNum}:${role}:${scene}`);
        return {
          status: "resolved" as const,
          lines: [{ text: `口上:${scene}`, form: "PRINTFORML" as const, line: 1 }],
          effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
        };
      },
    } as DialogueRouter;
    const deliveryContext = ctx(accepted.state, 367, 2);
    deliveryContext.dialogueRouter = dialogueRouter;
    const delivered = comf367HandlerEntry.handler(deliveryContext);
    expect(calls).toEqual(["2:TARGET:依頼実行直前", "2:TARGET:依頼実行直後"]);
    expect(delivered.events.filter((event) => event.kind === "DIALOGUE_LINE").map((event) => event.text))
      .toEqual(["口上:依頼実行直前", "口上:依頼実行直後"]);

    const reportContext = ctx(delivered.state, 366, 1);
    reportContext.dialogueRouter = dialogueRouter;
    reportContext.rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };
    const reported = comf366HandlerEntry.handler(reportContext);
    expect(calls.at(-1)).toBe("1:CLIENT:成功報告時");
    const visible = reported.events.filter((event) => event.kind === "DIALOGUE_LINE" || event.kind === "NARRATION");
    expect(visible[0]).toMatchObject({ kind: "DIALOGUE_LINE", text: "口上:成功報告時" });
    expect(visible.slice(1)).toHaveLength(4);
    expect(visible.slice(1).every((event) => event.kind === "NARRATION" && event.text.startsWith("获得了"))).toBe(true);
  });

  it("uses the failed-report scene without pleasure source or materials after a missed deadline", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    addChara(state, 2);
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 30;
    const def = COMMISSION_DEFS.find((entry) => entry.kind === "common" && entry.localId === 8)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const slot = acceptCommission(state, 1)!;
    state.time.dayIndex = slot.deadlineDay + 1;
    runCommissionMorning(state, { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! });
    expect(commissionStatus(state, 1)).toBe(COMMISSION_PROGRESS.Expired);
    const scenes: string[] = [];
    const reportContext = ctx(state, 366, 1);
    reportContext.dialogueRouter = {
      resolveIraiKojoDetailed: (_charaNum: number, _role: string, scene: string) => {
        scenes.push(scene);
        return {
          status: "not-authored" as const, lines: [], effects: [],
          unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
        };
      },
    } as DialogueRouter;
    const reported = comf366HandlerEntry.handler(reportContext);
    expect(scenes).toEqual(["失敗報告時"]);
    expect(commissionStatus(reported.state, 1)).toBe(COMMISSION_PROGRESS.EndedExpired);
    expect(reported.state.charas[1]!.state.PALAM[PALAM_ID.好意] ?? 0).toBe(0);
    expect(LETTER_MATERIAL_POOL.every(({ id }) => itemCount(reported.state, id) === 0)).toBe(true);
  });

  it("generates Reimu's source-backed personalized request share", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    let call = 0;
    runCommissionMorning(state, {
      next: () => 0,
      int: () => [0, 9, 0][call++] ?? 0,
      pick: <T>(a: readonly T[]) => a[0]!,
    });

    expect(commissionStatus(state, 1)).toBe(COMMISSION_PROGRESS.Offered);
    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.依頼内容] % 1000).toBe(101);
  });

  it("executes combat training and settles its common reward", () => {
    const state = buildSeededGameState();
    state.master.location = "神社:境内";
    state.master.state.ABL[ABL_ID.战斗能力] = 3;
    addChara(state, 1, "神社:境内");
    state.charas[1]!.state.ABL[ABL_ID.战斗能力] = 1;
    state.charas[1]!.state.ABL[ABL_ID.親密] = 2;
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 5)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);

    const accepted = comf366HandlerEntry.handler(ctx(state, 366, 1, pickOneAnswer("accept")));
    const beforeMoney = accepted.state.money;
    const executed = comf367HandlerEntry.handler(ctx(accepted.state, 367, 1));

    expect(executed.state.master.state.EXP[EXP_ID.戦闘経験]).toBe(1);
    expect(executed.state.money).toBe(beforeMoney + 500);
    expect(commissionStatus(executed.state, 1)).toBe(COMMISSION_PROGRESS.EndedSuccess);
  });

  it("requires fishing gear, consumes good fish, and grants the ingredient reward", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 13)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    expect(comf366HandlerEntry.execCheck!(ctx(state, 366, 1)).ok).toBe(false);

    addItem(state, ITEM_FISHING_ROD, 1);
    addItem(state, ITEM_GOOD_FISH, 1);
    const accepted = comf366HandlerEntry.handler(ctx(state, 366, 1, pickOneAnswer("accept")));
    const executed = comf367HandlerEntry.handler(ctx(accepted.state, 367, 1));

    expect(itemCount(executed.state, ITEM_GOOD_FISH)).toBe(0);
    expect(itemCount(executed.state, ITEM_HIGH_INGREDIENT)).toBe(3);
    expect(commissionStatus(executed.state, 1)).toBe(COMMISSION_PROGRESS.EndedSuccess);
  });

  it("accepts 一般依頼17 without a dish and shows the taste request on acceptance", () => {
    // 一般17.ERB:53-54 — 依頼受託可能条件 is unconditional: accept first, cook
    // within the deadline. 367 stays blocked until a dish exists.
    const state = buildSeededGameState();
    addChara(state, 1);
    expect(state.dish ?? null).toBeNull();
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 17)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);

    expect(canAcceptCommission(state, 1)).toBe(true);
    expect(acceptBlockDescription(state, 1)).toBeNull();
    const accepted = comf366HandlerEntry.handler(ctx(state, 366, 1, pickOneAnswer("accept")));
    expect(commissionStatus(accepted.state, 1)).toBe(COMMISSION_PROGRESS.Active);
    expect(comf367HandlerEntry.execCheck!(ctx(accepted.state, 367, 1)).ok).toBe(false);

    const slot = findSlotByClient(accepted.state, 1)!;
    expect(slot.tasteRequest).toBeTruthy();
    expect(slot.tasteRequest!.endsWith("/")).toBe(false);
    // COMF366 依頼を聞く.ERB:133 prints the same tag list the player accepted.
    const line = accepted.events.find((e) => e.kind === "NARRATION" && e.text.startsWith("大概是一道有"));
    expect(line).toBeDefined();
    expect(line!.text).toBe(`大概是一道有${slot.tasteRequest!.replace(/\//g, "、")}味道的菜肴`);
    // 依頼条件表示 equivalent in the popup detail panel.
    expect(describeCommission(accepted.state, 1)).toContain(
      `要求的味道：${slot.tasteRequest!.replace(/\//g, "、")}`,
    );
    expect(describeCommission(accepted.state, 1)).toContain("＜我想吃那个！那个叫什么来着？＞");
    expect(describeCommission(accepted.state, 1)).toContain("报酬：¥2,500＋奖金");
  });

  it("scores 一般依頼17: a great matching dish is 大成功 and pays the bonus", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    state.dish = seedDish({ name: "秘制炖菜", type: "主食", taste: "洋食/锅物/", basepoint: 1200 });
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 17)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const accepted = comf366HandlerEntry.handler(ctx(state, 366, 1, pickOneAnswer("accept")));
    const slot = findSlotByClient(accepted.state, 1)!;
    slot.tasteRequest = "洋食/锅物/冷/"; // both tags hit → タグ評価 +20
    const beforeMoney = accepted.state.money;

    const executed = comf367HandlerEntry.handler(ctx(accepted.state, 367, 1));
    expect(executed.state.dish ?? null).toBeNull();
    // 成功報告 = ¥2500 + おまけ ¥1000 (`一般17.ERB:190-201`). The three
    // figures below are what prove the 大成功 branch fired: a plain 成功 would
    // pay 2500 with no bonus line.
    expect(executed.state.money).toBe(beforeMoney + 3500);
    const client = executed.state.charas[1]!.state.CFLAG;
    // 好感 +25 +15 from the report; the 歓楽 SOURCE (2000) also feeds
    // 好感度 through SOURCE_CHECK, hence ">=" rather than an exact figure.
    expect(client[CFLAG_ID.好感度]).toBeGreaterThanOrEqual(25 + 15);
    expect(client[CFLAG_ID.信頼度]).toBe(25 + 15);
    expect(commissionStatus(executed.state, 1)).toBe(COMMISSION_PROGRESS.EndedSuccess);
    const text = executed.events.map((e) => (e.kind === "NARRATION" ? e.text : "")).join("\n");
    expect(text).toContain("料理评价：");
    expect(text).toContain("很高兴地接受了符合自己要求的菜肴");
    expect(text).toContain("获得了¥2,500");
    expect(text).toContain("支付了奖金！");
    expect(text).toContain("获得了¥1,000");
  });

  it("scores 一般依頼17: a mismatched cheap dish fails the request", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    state.charas[1]!.state.CFLAG[CFLAG_ID.好感度] = 10;
    state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度] = 10;
    state.dish = seedDish({ name: "随便做的", type: "軽食", taste: "普通/", basepoint: 100 });
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 17)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const accepted = comf366HandlerEntry.handler(ctx(state, 366, 1, pickOneAnswer("accept")));
    const slot = findSlotByClient(accepted.state, 1)!;
    slot.tasteRequest = "豪华/药效/";
    const beforeMoney = accepted.state.money;

    const executed = comf367HandlerEntry.handler(ctx(accepted.state, 367, 1));
    expect(executed.state.money).toBe(beforeMoney);
    // 一般17.ERB:203-207 — 失敗報告 好感 -5 / 信頼 -5.
    expect(executed.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBe(5);
    expect(executed.state.charas[1]!.state.CFLAG[CFLAG_ID.信頼度]).toBe(5);
    expect(commissionStatus(executed.state, 1)).toBe(COMMISSION_PROGRESS.EndedFailed);
    const text = executed.events.map((e) => (e.kind === "NARRATION" ? e.text : "")).join("\n");
    expect(text).toContain("没有达成");
  });

  it("orders a dish for 一般依頼18 and rewards the exact match", () => {
    setDishMenu({ dishes: DISH_FIXTURE });
    const state = buildSeededGameState();
    addChara(state, 1);
    state.charas[1]!.state.ABL[ABL_ID.親密] = 0; // keep the generic 100-399 draw
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 18)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);

    const accepted = comf366HandlerEntry.handler(ctx(state, 366, 1, pickOneAnswer("accept")));
    const slot = findSlotByClient(accepted.state, 1)!;
    expect(slot.dishRequest).toBeDefined();
    expect(slot.dishRequest!.isSp).toBe(false);
    expect(describeCommission(accepted.state, 1)).toContain(`想要的菜肴：${slot.dishRequest!.name}`);
    expect(describeCommission(accepted.state, 1)).toContain("＜有谁能帮我做一下吗！＞");
    expect(describeCommission(accepted.state, 1)).toContain("报酬：¥2,000＋奖金");
    // 18 has no accept-time tag line upstream (一般18.ERB:167-183 is 条件表示).
    expect(accepted.events.some((e) => e.kind === "NARRATION" && e.text.startsWith("大概是一道有"))).toBe(false);

    // The order is only known after acceptance, so the dish is staged on the
    // accepted snapshot the way a 3-day-old cook session would.
    accepted.state.dish = seedDish({
      name: slot.dishRequest!.name, type: "主食", taste: "和食/", basepoint: 1000,
    });
    const beforeMoney = accepted.state.money;
    const executed = comf367HandlerEntry.handler(ctx(accepted.state, 367, 1));
    // 一致評価 30 on top of a 75% dish score → 大成功 → ¥2000 + ¥1000.
    expect(executed.state.money).toBe(beforeMoney + 3000);
    // 好感 +20 +20 from the report; 歓楽 SOURCE (大成功 1000) adds a little
    // more through SOURCE_CHECK.
    expect(executed.state.charas[1]!.state.CFLAG[CFLAG_ID.好感度]).toBeGreaterThanOrEqual(40);
    expect(commissionStatus(executed.state, 1)).toBe(COMMISSION_PROGRESS.EndedSuccess);
    setDishMenu(null);
  });

  it("degrades a pre-migration 17/18 slot (no stored request) to quality-only scoring", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    state.dish = seedDish({ name: "老档的菜", type: "主食", taste: "和食/", basepoint: 1200 });
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 17)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const slot = acceptCommission(state, 1)!;
    slot.tasteRequest = undefined; // simulate a save written before the port

    const executed = executeCommissionCore(state, slot, rng);
    expect(executed.result).toBe("success");
    expect(state.dish).toBeNull();
    const text = executed.events.map((e) => (e.kind === "NARRATION" ? e.text : "")).join("\n");
    expect(text).toContain("料理评价：");
  });

  it("uses the upstream 依頼実行指令名 that branches on MASTER gender", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 17)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    state.dish = seedDish({ name: "菜", type: "軽食", taste: "洋食/", basepoint: 1000 });
    acceptCommission(state, 1);
    expect(commissionActName(state, 1)).toBe("您好，UmanEats外送");
    state.master.state.TALENT[TALENT_ID.性別] = 2;
    expect(commissionActName(state, 1)).toBe("您好，外卖到了");
  });

  it("applies the authored IRAI_BLOCKED hook before weighted request selection", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const morningRng = {
      next: () => 0,
      int: (max: number) => (max === 1 ? 0 : max === 10 ? 7 : 0),
      pick: <T>(a: readonly T[]) => a[0]!,
    };
    expect(eligibleDefsForClient(state, 1, {
      isIraiBlocked: () => true,
    }, morningRng).map((def) => def.localId)).toEqual([]);
    runCommissionMorning(state, morningRng, undefined, {
      isIraiBlocked: () => true,
    });
    expect(commissionStatus(state, 1)).toBe(0);
  });

  it("forwards the upstream CLIENT commission role instead of a synthetic IRAI label", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 3)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    const roles: string[] = [];
    const command = ctx(state, 366, 1, pickOneAnswer("decline"));
    command.dialogueRouter = {
      collect: () => [],
      resolveIraiKojo: (_charaNum, role) => {
        roles.push(role);
        return [];
      },
    };

    comf366HandlerEntry.handler(command);
    expect(roles).toEqual(["CLIENT", "CLIENT"]);
  });

  it("366 is hidden/blocked for sleeping targets", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((d) => d.kind === "common" && d.localId === 14)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    state.charas[1]!.state.CFLAG[CFLAG_ID.睡眠] = 1;

    const r = comf366HandlerEntry.execCheck!(ctx(state, 366, 1));
    expect(r.ok).toBe(false);
  });

  it("does not generate requests for banned, passerby, or roleplay targets", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    addChara(state, 2);
    addChara(state, 3);
    state.charas[1]!.state.CFLAG[CFLAG_ID.出禁] = 1;
    state.charas[2]!.state.TALENT[TALENT_ID.路人] = 1;
    state.flagStore[FLAG_ID.扮演] = 3;

    expect(eligibleDefsForClient(state, 1)).toHaveLength(0);
    expect(eligibleDefsForClient(state, 2)).toHaveLength(0);
    expect(eligibleDefsForClient(state, 3)).toHaveLength(0);
  });

  it("snapshots previous positions at EVENTCOMEND2 after movement", async () => {
    const { runEventComEnd2 } = await import("../../../../runtime/command/handlers/event-com-end.js");
    const state = buildSeededGameState();
    addChara(state, 1);
    state.charas[1]!.state.CFLAG[CFLAG_ID.現在位置] = 202;
    state.charas[1]!.state.CFLAG[CFLAG_ID.前一次的位置] = 15;

    runEventComEnd2(state);

    expect(state.charas[1]!.state.CFLAG[CFLAG_ID.前一次的位置]).toBe(202);
  });

  it("630 Hobgoblin cleaning service is hall-only, spends money, sets the cleaning flag, and consumes time", () => {
    const state = buildSeededGameState();
    state.homeLocation = "神社:自室";
    state.master.location = "人間之里:大厅";
    state.money = 4000;
    const before = state.time.tickValue;

    const eligible = comf630HandlerEntry.execCheck!(ctx(state, 630, 0));
    expect(eligible.ok).toBe(true);

    const result = comf630HandlerEntry.handler(
      ctx(state, 630, 0, pickOneAnswer("clean")),
    );
    expect(result.outcome).toBe("ok");
    expect(result.state.money).toBe(1000);
    expect(result.state.flagStore[FLAG_ID.上门清扫]).toBe(1);
    expect(result.state.time.tickValue).toBe(before + 5);
  });
});

describe("canBringCommissionClient (问题4 — 依頼人連れ出し可能)", () => {
  it("matches the upstream take-along declaration set 01/04/05/06/07/15", () => {
    expect(
      COMMISSION_DEFS
        .filter((def) => def.kind === "common" && def.canTakeAlong === true)
        .map((def) => def.localId)
        .sort((a, b) => a - b),
    ).toEqual([1, 4, 5, 6, 7, 15]);
  });

  it("returns true only for an ACTIVE canTakeAlong commission client", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((entry) => entry.kind === "common" && entry.localId === 5)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    expect(canBringCommissionClient(state, 1)).toBe(false);
    acceptCommission(state, 1);
    expect(canBringCommissionClient(state, 1)).toBe(true);
    // Not the client → false (upstream: CHARA == CLIENT_ID arm only).
    addChara(state, 2);
    expect(canBringCommissionClient(state, 2)).toBe(false);
  });

  it("returns false for commissions without the take-along slot", () => {
    const state = buildSeededGameState();
    addChara(state, 1);
    const def = COMMISSION_DEFS.find((entry) => entry.kind === "common" && entry.localId === 14)!;
    setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered);
    acceptCommission(state, 1);
    expect(canBringCommissionClient(state, 1)).toBe(false);
  });
});


describe("commission consistency across commands and saves", () => {
  function setup(localId: number) {
    const state = buildSeededGameState();
    state.master.location = "神社:境内";
    addChara(state, 1, state.master.location);
    addChara(state, 2, state.master.location);
    for (const actor of [state.master, state.charas[1]!, state.charas[2]!]) {
      actor.state.ABL[ABL_ID.战斗能力] = 1;
      actor.state.BASE[BASE_ID.体力] = actor.state.BASE[BASE_ID.気力] = 2000;
    }
    const def = COMMISSION_DEFS.find(d => d.kind === "common" && d.localId === localId)!;
    expect(setNewCommission(state, 1, def, COMMISSION_PROGRESS.Offered, createRng(2))).toBe(true);
    const slot = acceptCommission(state, 1)!;
    expect(slot).toBeTruthy();
    return { state, slot };
  }

  it("discards unsafe IRAI dialogue and effects and refuses remote or mismatched records", () => {
    const { state, slot } = setup(14);
    const conversation = ctx(state, 366, 1, pickOneAnswer("confirm"));
    conversation.dialogueRouter = {
      resolveIraiKojoDetailed: () => ({
        status: "unsupported", lines: [{ text: "unsafe", form: "PRINTFORML", line: 1 }],
        effects: [{ kind: "display-name", observer: 0, subject: 1, value: "wrong", line: 1 }],
        unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
      }),
    } as DialogueRouter;
    const checked = comf366HandlerEntry.handler(conversation);
    expect(checked.kojoHandled).toBe(true);
    expect(checked.events.some(e => e.kind === "DIALOGUE_LINE")).toBe(false);
    expect(checked.state.displayNames?.[0]?.[1]).toBeUndefined();
    state.master.location = "神社:本殿";
    expect(comf366HandlerEntry.handler(conversation).outcome).toBe("blocked");
    state.master.location = state.charas[1]!.location;
    slot.itemQty = 1;
    expect(comf366HandlerEntry.handler(conversation).outcome).toBe("blocked");
  });

  it("expires today's consultation even when accepted on day zero", () => {
    const { state } = setup(16);
    expect(describeCommission(state, 1).join("")).toContain("今日截止");
    state.time.dayIndex++;
    runCommissionMorning(state, createRng(1), () => 0);
    expect(commissionStatus(state, 1)).toBe(COMMISSION_PROGRESS.Expired);
  });

  it("pays the no-report delivery once, with its own morning scene before clearing the slot", () => {
    const state = buildSeededGameState();
    state.time.hourOfDay = 9;
    addChara(state, 15);
    addChara(state, 58);
    state.master.location = state.charas[58]!.location;
    const def = COMMISSION_DEFS.find(d => d.clientId === 15 && d.localId === 101)!;
    setNewCommission(state, 15, def, COMMISSION_PROGRESS.Offered);
    const slot = acceptCommission(state, 15)!;
    const delivered = comf367HandlerEntry.handler(ctx(state, 367, 58)).state;
    expect(commissionStatus(delivered, 15)).toBe(COMMISSION_PROGRESS.Completed);
    delivered.time.dayIndex++;
    const morning = MORNING_PHASES.find(p => p.id === "commission")!;
    const scenes: string[] = [];
    const router = { resolveIraiKojoDetailed: (id, role, scene, irai, current) => {
      scenes.push([id, role, scene, irai].join("/"));
      expect(findSlotByClient(current, 15)).toBeDefined();
      return { status: "resolved", lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [] };
    } } as DialogueRouter;
    const before = delivered.money;
    const deps = { router, rng: createRng(0), now: () => 0 };
    morning.run(delivered, deps);
    morning.run(delivered, deps);
    expect(scenes).toEqual([`15/NO_REPORT/依頼報告不要/${slot.iraiId}`]);
    expect(delivered.money).toBe(before + 1000);
    expect(findSlotByClient(delivered, 15)).toBeUndefined();
  });

  it.each([17, 18])("keeps dish requirements and bonuses through migration for #%s", (id) => {
    setDishMenu({ dishes: DISH_FIXTURE });
    const { state, slot } = setup(id);
    setDishMenu(null);
    expect(slot.dishRequest ?? slot.tasteRequest).toBeTruthy();
    slot.bonus = true;
    const loaded = migrateGameState(JSON.parse(JSON.stringify(state)), state).state;
    expect(findSlotByClient(loaded, 1)).toMatchObject(slot);
    expect(describeCommission(loaded, 1)).toEqual(describeCommission(state, 1));
  });

  it("validates the selected wine again, charges only the chosen stack and pays once", () => {
    const state = buildSeededGameState();
    addChara(state, 29);
    state.master.location = state.charas[29]!.location;
    const def = COMMISSION_DEFS.find(d => d.clientId === 29 && d.localId === 101)!;
    setNewCommission(state, 29, def, COMMISSION_PROGRESS.Offered);
    acceptCommission(state, 29);
    addItem(state, 51, 3);
    addItem(state, 52, 4);
    const submit = (s: GameState) => comf367HandlerEntry.handler(ctx(s, 367, 29, pickOneAnswer(52)));
    removeItem(state, 52, 2);
    expect(submit(state).outcome).toBe("blocked");
    addItem(state, 52, 2);
    const paid = submit(state);
    expect(paid.outcome).toBe("ok");
    expect(itemCount(paid.state, 52)).toBe(1);
    expect(itemCount(paid.state, 51)).toBe(3);
    expect(paid.state.money).toBe(state.money + 5000);
    expect(submit(paid.state).state.money).toBe(paid.state.money);
  });

  it("repairs an old wood request without converting bamboo shoots or allowing a second payment", () => {
    const { state, slot } = setup(14);
    slot.itemId = 629;
    addItem(state, 629, 5);
    const loaded = migrateGameState(state, state).state;
    const request = findSlotByClient(loaded, 1)!;
    expect(request.itemId).toBe(610);
    expect(executeCommissionCore(loaded, request, rng).result).toBe("cancel");
    addItem(loaded, 610, 5);
    const paid = comf367HandlerEntry.handler(ctx(loaded, 367, 1));
    expect(paid.outcome).toBe("ok");
    expect(itemCount(paid.state, 629)).toBe(5);
    expect(itemCount(paid.state, 610)).toBe(0);
    expect(itemCount(paid.state, ITEM_CHEAP_INGREDIENT)).toBe(itemCount(loaded, ITEM_CHEAP_INGREDIENT) + 3);
    expect(comf367HandlerEntry.handler(ctx(paid.state, 367, 1)).outcome).toBe("blocked");
  });

  it.each([true, false])("settles a real duel, preserving the request on loss (win=%s)", (win) => {
    const { state, slot } = setup(12);
    (win ? state.master : state.charas[2]!).state.ABL[ABL_ID.战斗能力] = 10;
    expect(slot.targetCharaNum).toBe(2);
    const result = executeCommissionCore(state, slot, createRng(14));
    expect(result.result).toBe(win ? "success" : "unresolved");
    expect(state.master.state.BASE[BASE_ID.体力]).toBe(1500);
    expect(state.charas[2]!.state.BASE[BASE_ID.気力]).toBe(1500);
    expect(executeCommissionCore(state, slot, createRng(14)).result).toBe("unresolved");
    expect(state.time.tickValue).toBe(60);
    runDayEnd(state);
    if (!win) {
      executeCommissionCore(state, slot, createRng(14));
      expect(state.time.tickValue).toBe(120);
    }
  });

  function personalAdvice(preferred: number, question = "自选题") {
    const router: Pick<DialogueRouter, "resolveIraiKojoDetailed"> = {
      resolveIraiKojoDetailed: (_id, _role, scene) => ({
        status: "resolved", lines: [], effects: [], unsupportedPredicates: [], unsupportedEffects: [], diagnostics: [],
        advice: scene === "口上委託率" ? { kind: "rate", percent: 100, excluded: [] }
          : scene === "口上専用" ? { kind: "topic", question, options: ["甲", "乙", "丙"], preferred, fixed: true, branch: 3 }
          : undefined,
      }),
    };
    return router as DialogueRouter;
  }

  it.each([
    [1, 0, true], [2, 0, false], [3, 2, true], [4, 0, false], [4, 1, true],
    [5, 1, false], [6, 2, false], [7, 2, true], [8, 0, false],
  ] as const)("uses original IRAI16 result %i for answer %i once", (preferred, choice, ok) => {
    const { state } = setup(16);
    const dialogueRouter = personalAdvice(preferred);
    const prompt = comf367HandlerEntry.prompt!({ ...ctx(state, 367, 1), dialogueRouter })!;
    expect(prompt.question).toContain("自选题");
    expect(prompt.options.map(x => x.label)).toEqual(["甲", "乙", "丙"]);
    const key = TFLAG_ID.SOURCEなどに影響しないSELECTCOMの分岐;
    expect(getTflag(state, key)).toBe(0);
    const answer = pickOneAnswer(prompt.options[choice]!.id);
    const result = comf367HandlerEntry.handler({ ...ctx(state, 367, 1, answer), dialogueRouter });
    expect(result.outcome).toBe("ok");
    expect(getTflag(result.state, key)).toBe(3);
    expect(commissionStatus(result.state, 1)).toBe(ok ? COMMISSION_PROGRESS.EndedSuccess : COMMISSION_PROGRESS.EndedFailed);
    expect(findSlotByClient(result.state, 1)).toBeFalsy();
  });

  it("keeps AI on built-in answers, rejecting stale authored answers without consuming the quest", () => {
    const { state, slot } = setup(16);
    const dialogueRouter = personalAdvice(7);
    const topic = adviceFor(state, slot, dialogueRouter);
    const answer = pickOneAnswer(topic.key + "-0");
    for (const updated of [personalAdvice(7, "改稿"), personalAdvice(8)]) {
      expect(comf367HandlerEntry.handler({ ...ctx(state, 367, 1, answer), dialogueRouter: updated }).outcome).toBe("blocked");
    }
    state.aiPresentationActive = true;
    expect(adviceFor(state, slot, dialogueRouter)).toEqual(adviceFor(state, slot));
    const stale = comf367HandlerEntry.handler({ ...ctx(state, 367, 1, answer), dialogueRouter });
    expect(stale.outcome).toBe("blocked");
    expect(findSlotByClient(stale.state, 1)).toEqual(slot);
  });

  it.each([true, false])("binds answers to the saved question and settles the advice (correct=%s)", (correct) => {
    const { state, slot } = setup(16);
    const topic = adviceFor(state, slot);
    const loaded = migrateGameState(state, state).state;
    expect(adviceFor(loaded, findSlotByClient(loaded, 1)!)).toEqual(topic);
    expect(comf367HandlerEntry.handler(ctx(loaded, 367, 1, pickOneAnswer("stale"))).outcome).toBe("blocked");
    const choice = (topic.preferred - 1 + (correct ? 0 : 1)) % topic.options.length;
    const result = comf367HandlerEntry.handler(ctx(loaded, 367, 1, pickOneAnswer(`${topic.key}-${choice}`)));
    expect(result.outcome).toBe("ok");
    expect(commissionStatus(result.state, 1)).toBe(correct ? COMMISSION_PROGRESS.EndedSuccess : COMMISSION_PROGRESS.EndedFailed);
    expect(findSlotByClient(result.state, 1)).toBeFalsy();
  });
});
