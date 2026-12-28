import { describe, it, expect } from "vitest";
import { CommandCatalog, type CommandContext, type Rng } from "../../../../runtime/command/index.js";
import { registerDailyHandlers } from "../../../../runtime/command/handlers/index.js";
import { clinic616HandlerEntry } from "../../../../runtime/command/handlers/clinic-616.js";
import { pickOneAnswer } from "../../../../runtime/command/prompt.js";
import { emptyCharaSlotState } from "../../../../runtime/state/game-state.js";
import { itemCount } from "../../../../runtime/state/items.js";
import { BASE_ID, CFLAG_ID, FLAG_ID, TALENT_ID } from "../../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../../_helpers/build-game-state.js";
import { TFLAG_ID, getTflag, setTflag } from "../../../../runtime/state/tflag.js";

const zeroRng: Rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function ctx(
  state: ReturnType<typeof buildSeededGameState>,
  promptAnswer?: CommandContext["promptAnswer"],
): CommandContext {
  return { state, actor: 0, target: 0, commandNo: 616, rng: zeroRng, now: () => 0, promptAnswer };
}

function atClinic() {
  const state = buildSeededGameState();
  state.master.location = "永遠亭:診察室";
  const eirin = emptyCharaSlotState();
  state.charas[72] = { charaNum: 72, callName: "永琳", location: "永遠亭:診察室", state: eirin };
  state.master.state.BASE[BASE_ID.体力] = 1000;
  state.master.state.MAXBASE[BASE_ID.体力] = 2000;
  state.master.state.BASE[BASE_ID.気力] = 1000;
  state.master.state.MAXBASE[BASE_ID.気力] = 2000;
  return state;
}

describe("clinic (COMF616) — registration + gates", () => {
  it("registers 616", () => {
    const cat = new CommandCatalog();
    registerDailyHandlers(cat);
    expect(cat.has(616)).toBe(true);
  });

  it("blocks away, without Eirin, sleeping, time-stopped, date, or already treated today", () => {
    const away = atClinic();
    away.master.location = "永遠亭:待合室";
    expect(clinic616HandlerEntry.execCheck!(ctx(away)).ok).toBe(false);

    const noEirin = atClinic();
    delete noEirin.charas[72];
    expect(clinic616HandlerEntry.execCheck!(ctx(noEirin)).ok).toBe(false);

    const sleeping = atClinic();
    sleeping.master.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(clinic616HandlerEntry.execCheck!(ctx(sleeping)).ok).toBe(false);

    const frozen = atClinic();
    frozen.flagStore[FLAG_ID.時間停止] = 1;
    expect(clinic616HandlerEntry.execCheck!(ctx(frozen)).ok).toBe(false);

    const dating = atClinic();
    dating.master.state.CFLAG[CFLAG_ID.约会中] = 2;
    expect(clinic616HandlerEntry.execCheck!(ctx(dating)).ok).toBe(false);

    const once = atClinic();
    setTflag(once, TFLAG_ID.一日一回, 1 << 3);
    expect(clinic616HandlerEntry.execCheck!(ctx(once)).ok).toBe(false);

    expect(clinic616HandlerEntry.execCheck!(ctx(atClinic())).ok).toBe(true);
  });
});

describe("clinic (COMF616) — treatment", () => {
  it("fatigue treatment recovers body, costs 3000, TIME +30, sets once/day bit3", () => {
    const state = atClinic();
    const money0 = state.money;
    const res = clinic616HandlerEntry.handler(ctx(state, pickOneAnswer(0)));
    expect(res.outcome).toBe("ok");
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(1500);
    expect(res.state.money).toBe(money0 - 3000);
    expect(res.state.time.tickValue).toBe(30);
    expect(getTflag(res.state, TFLAG_ID.一日一回) & (1 << 3)).toBe(1 << 3);
  });

  it("no-money treatment applies penalty and extra TIME +180 before normal tail", () => {
    const state = atClinic();
    state.money = 100;
    const res = clinic616HandlerEntry.handler(ctx(state, pickOneAnswer(0)));
    expect(res.outcome).toBe("ok");
    expect(res.state.money).toBe(100);
    expect(res.state.master.state.BASE[BASE_ID.体力]).toBe(1400);
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(800);
    expect(res.state.time.tickValue).toBe(210);
    expect(getTflag(res.state, TFLAG_ID.SELECTCOM的分岐)).toBe(1);
  });

  it("mental treatment uses spirit remedy", () => {
    const state = atClinic();
    const res = clinic616HandlerEntry.handler(ctx(state, pickOneAnswer(1)));
    expect(res.state.master.state.BASE[BASE_ID.気力]).toBe(1500);
  });
});

describe("clinic (COMF616) — shop + cleaning cure", () => {
  it("buys clinic tool via flattened shop picker", () => {
    const state = atClinic();
    const money0 = state.money;
    const res = clinic616HandlerEntry.handler(ctx(state, pickOneAnswer(1000)));
    expect(res.outcome).toBe("ok");
    expect(itemCount(res.state, 0)).toBe(1);
    expect(res.state.money).toBe(money0 - 3000);
    expect(res.state.time.tickValue).toBe(30);
  });

  it("hides already-owned unique clinic tools from the prompt", () => {
    const state = atClinic();
    state.items = { 0: 1 };
    const spec = clinic616HandlerEntry.prompt!(ctx(state));
    expect(spec!.options.map((o) => o.id)).not.toContain(1000);
  });

  it("cures cleaning addiction: first time free, repeat costs count * 10000", () => {
    const first = atClinic();
    first.master.state.TALENT[TALENT_ID.清掃中毒] = 1;
    const firstRes = clinic616HandlerEntry.handler(ctx(first, pickOneAnswer(4)));
    expect(firstRes.outcome).toBe("ok");
    expect(firstRes.state.master.state.TALENT[TALENT_ID.清掃中毒]).toBe(0);
    expect(firstRes.state.flagStore[850]).toBe(1);

    const second = atClinic();
    second.master.state.TALENT[TALENT_ID.清掃中毒] = 1;
    second.flagStore[850] = 2;
    const money0 = second.money;
    const secondRes = clinic616HandlerEntry.handler(ctx(second, pickOneAnswer(4)));
    expect(secondRes.outcome).toBe("ok");
    expect(secondRes.state.money).toBe(money0 - 20000);
    expect(secondRes.state.flagStore[850]).toBe(3);
  });
});
