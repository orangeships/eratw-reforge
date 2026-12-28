import { describe, expect, it } from "vitest";
import { prepareHCommandStimulus, withHCommandEjaculation } from "../../../runtime/command/h-ejaculation.js";
import { enterHMode } from "../../../runtime/command/h-mode.js";
import type { CommandContext, CommandResult } from "../../../runtime/command/types.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { BASE_ID, CFLAG_ID, EX_ID, EXP_ID, PALAM_ID, TALENT_ID, TCVAR_ID, TEQUIP_ID, TFLAG_ID, palamLv } from "../../../runtime/state/settlement.js";
import { ejaculationSiteInfo, hasHEjaculationBit, H_EJACULATION_MARKERS } from "../../../runtime/command/h-ejaculation-semantics.js";
import { STAIN_BIT, STAIN_PART } from "../../../runtime/state/stain.js";
import { buildEmptyGameState } from "../_helpers/build-game-state.js";
import { applySourceCheck } from "../../../runtime/command/source-check.js";
import { beginKojoExecutionFrame, setTflag } from "../../../runtime/state/tflag.js";
import { migrateGameState } from "../../../runtime/state/game-state-migration.js";

const rng = { next: () => 0, int: () => 0, pick: <T>(items: readonly T[]) => items[0]! };

function setup(commandNo = 60) {
  const state = buildEmptyGameState();
  state.master.location = "神社";
  state.master.state.TALENT[TALENT_ID.性別] = 2;
  state.master.state.BASE[BASE_ID.勃起] = 1500;
  state.master.state.BASE[BASE_ID.精力] = 1000;
  state.master.state.MAXBASE[BASE_ID.精力] = 1000;
  state.charas[1] = { charaNum: 1, location: "神社", state: emptyCharaSlotState() };
  enterHMode(state, 1);
  state.master.state.TCVAR[TCVAR_ID.射精箇所] = 1;
  state.master.state.TCVAR[TCVAR_ID.射精快感強度] = 5000;
  const ctx: CommandContext = { state, actor: 0, target: 1, commandNo, rng, now: () => 7 };
  const result: CommandResult = { state, outcome: "ok", events: [] };
  return { state, ctx, result };
}

describe("non-DLC EVENT_SHOOT", () => {
  it("crossing the ceiling only arms 要去了, then the next stimulus ejaculates", () => {
    const first = setup();
    first.state.master.state.BASE[BASE_ID.射精] = 9999;
    const armed = withHCommandEjaculation(first.result, first.ctx);
    expect(armed.state.master.state.TCVAR[TCVAR_ID.要去了]).toBe(1);
    expect(armed.state.master.state.EX[EX_ID.射精] ?? 0).toBe(0);

    armed.state.master.state.TCVAR[TCVAR_ID.射精箇所] = 1;
    armed.state.master.state.TCVAR[TCVAR_ID.射精快感強度] = 5000;
    const fired = withHCommandEjaculation({ ...armed, events: [] }, { ...first.ctx, state: armed.state });
    expect(fired.state.master.state.TCVAR[TCVAR_ID.要去了]).toBe(0);
    expect(fired.state.master.state.EX[EX_ID.射精]).toBeGreaterThan(0);
    expect(fired.state.charas[1]!.state.EX[EX_ID.膣内精液]).toBeGreaterThan(0);
    expect(fired.state.master.state.TCVAR[TCVAR_ID.已射精部位FLAG]).toBe(1);
    expect(hasHEjaculationBit(fired.state.charas[1]!.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0, 1)).toBe(true);
    expect(fired.events.some((event) => event.kind === "NARRATION" && event.text.includes("阴道内"))).toBe(true);
  });

  it("records condom use separately from the V site and skips internal residue", () => {
    const sample = setup();
    sample.state.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    sample.state.master.state.TEQUIP[TEQUIP_ID.避孕套] = 1;
    const fired = withHCommandEjaculation(sample.result, sample.ctx);
    expect(fired.state.master.state.TCVAR[TCVAR_ID.已射精部位FLAG]).toBe(1);
    expect(fired.state.master.state.EX[EX_ID.射精]).toBeGreaterThan(0);
    expect(fired.state.charas[1]!.state.EX[EX_ID.膣内精液] ?? 0).toBe(0);
    expect(fired.state.charas[1]!.state.CFLAG[CFLAG_ID.膣内射精] ?? 0).toBe(0);
    const outputMask = fired.state.charas[1]!.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0;
    expect(hasHEjaculationBit(outputMask, 0)).toBe(true);
    expect(hasHEjaculationBit(outputMask, 1)).toBe(true);
    expect(fired.events.some((event) => event.kind === "NARRATION" && event.text.includes("避孕套内") && event.text.includes("阴道内"))).toBe(true);
  });

  it("settles oral-site EXP and stain on the receiving character", () => {
    const sample = setup();
    sample.state.master.state.TCVAR[TCVAR_ID.射精箇所] = 4;
    sample.state.master.state.TCVAR[TCVAR_ID.射精快感強度] = 5000;
    sample.state.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    const fired = withHCommandEjaculation(sample.result, sample.ctx);
    const receiver = fired.state.charas[1]!;
    expect(fired.state.master.state.TCVAR[TCVAR_ID.已射精部位FLAG]).toBe(4);
    expect(receiver.state.EXP[EXP_ID.精液経験]).toBe(3);
    expect(receiver.state.STAIN[STAIN_PART.口]).toBe(STAIN_BIT.精液);
    expect(receiver.state.CFLAG[CFLAG_ID.口内精液]).toBe(1);
    expect(fired.events.some((event) => event.kind === "NARRATION" && event.text.includes("口中"))).toBe(true);
  });
});

describe("H ejaculation scope coverage", () => {
  it("records every destination and stimulated-side code with matching player text", () => {
    for (let site = 1; site <= 13; site += 1) {
      const sample = setup();
      sample.state.master.state.TCVAR[TCVAR_ID.射精箇所] = site;
      sample.state.master.state.TCVAR[TCVAR_ID.射精快感強度] = 5000;
      sample.state.master.state.TCVAR[TCVAR_ID.要去了] = 1;

      const fired = withHCommandEjaculation(sample.result, sample.ctx);
      const info = ejaculationSiteInfo(site)!;
      const outputMask = fired.state.charas[1]!.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0;
      const narration = fired.events.find((event) => event.kind === "NARRATION");

      expect(fired.state.master.state.TCVAR[TCVAR_ID.已射精部位FLAG]).toBe(site);
      expect(hasHEjaculationBit(outputMask, site)).toBe(true);
      expect(narration?.kind).toBe("NARRATION");
      if (narration?.kind !== "NARRATION") continue;
      expect(narration.text).toContain(info.label);
      expect(narration.text.startsWith(info.kind === "stimulated-side" ? "在" : "射精在")).toBe(true);
    }
  });

  it("keeps player-only combination markers on the receiver only when MASTER ejaculates", () => {
    const playerOnlyCases = [
      { special: 5, commandNo: 60, bit: 20 },
      { special: 12, commandNo: 60, bit: 21 },
      { special: 7, commandNo: 60, bit: 24 },
      { special: 19, commandNo: 60, bit: 26 },
      { special: 0, commandNo: 140, bit: 23 },
    ] as const;

    for (const item of playerOnlyCases) {
      const masterSample = setup(item.commandNo);
      setTflag(masterSample.state, TFLAG_ID.派生コマンド, item.special);
      masterSample.state.master.state.TCVAR[TCVAR_ID.要去了] = 1;
      const masterFired = withHCommandEjaculation(masterSample.result, masterSample.ctx);
      const targetMask = masterFired.state.charas[1]!.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0;
      const masterMask = masterFired.state.master.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0;
      expect(hasHEjaculationBit(targetMask, item.bit)).toBe(true);
      const markerText = masterFired.events.find((event) => event.kind === "NARRATION");
      expect(markerText?.kind).toBe("NARRATION");
      if (markerText?.kind === "NARRATION") {
        expect(markerText.text).toContain(H_EJACULATION_MARKERS[item.bit].label);
      }
      expect(hasHEjaculationBit(masterMask, item.bit)).toBe(false);

      const targetSample = setup(item.commandNo);
      setTflag(targetSample.state, TFLAG_ID.派生コマンド, item.special);
      const target = targetSample.state.charas[1]!;
      target.state.TALENT[TALENT_ID.性別] = 2;
      target.state.TCVAR[TCVAR_ID.射精箇所] = 1;
      target.state.TCVAR[TCVAR_ID.射精快感強度] = 5000;
      target.state.TCVAR[TCVAR_ID.要去了] = 1;
      const targetFired = withHCommandEjaculation(targetSample.result, targetSample.ctx);
      const masterOutput = targetFired.state.master.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0;
      expect(hasHEjaculationBit(masterOutput, item.bit)).toBe(false);
    }
  });

  it("allows marker 22 for either participant and preserves same-turn orgasm plus ejaculation", () => {
    const masterSample = setup();
    setTflag(masterSample.state, TFLAG_ID.派生コマンド, 1);
    masterSample.state.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    const masterEjaculation = withHCommandEjaculation(masterSample.result, masterSample.ctx);
    const targetOutput = masterEjaculation.state.charas[1]!.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0;
    expect(hasHEjaculationBit(targetOutput, 22)).toBe(true);

    const targetSample = setup();
    setTflag(targetSample.state, TFLAG_ID.派生コマンド, 1);
    const targetSender = targetSample.state.charas[1]!;
    targetSender.state.TALENT[TALENT_ID.性別] = 2;
    targetSender.state.TCVAR[TCVAR_ID.射精箇所] = 1;
    targetSender.state.TCVAR[TCVAR_ID.射精快感強度] = 5000;
    targetSender.state.TCVAR[TCVAR_ID.要去了] = 1;
    const targetEjaculation = withHCommandEjaculation(targetSample.result, targetSample.ctx);
    expect(hasHEjaculationBit(
      targetEjaculation.state.master.state.TCVAR[TCVAR_ID.口上出力用射精部位] ?? 0,
      22,
    )).toBe(true);
    const targetNarration = targetEjaculation.events.find((event) => event.kind === "NARRATION");
    expect(targetNarration?.kind).toBe("NARRATION");
    if (targetNarration?.kind === "NARRATION") {
      expect(targetNarration.text).toContain(H_EJACULATION_MARKERS[22].label);
    }

    const combined = setup();
    combined.state.charas[1]!.state.PALAM[PALAM_ID.快Ｃ] = palamLv(4);
    combined.state.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    const frame = beginKojoExecutionFrame(combined.state, 0, 1, combined.ctx.commandNo);
    applySourceCheck(combined.state, 1, {});
    const settled = withHCommandEjaculation(combined.result, combined.ctx);

    expect(settled.state.charas[1]!.state.EX[EX_ID.Ｃ絶頂]).toBeGreaterThan(0);
    expect(settled.state.master.state.EX[EX_ID.射精]).toBeGreaterThan(0);
    expect(frame.nowExByChara[1]?.[EX_ID.Ｃ絶頂]).toBeGreaterThan(0);
    expect(frame.nowExByChara[0]?.[EX_ID.射精]).toBeGreaterThan(0);
  });

  it("does not ejaculate or write markers after a blocked action", () => {
    const sample = setup();
    const before = JSON.stringify(sample.state);
    const blocked = withHCommandEjaculation({ ...sample.result, outcome: "blocked" }, sample.ctx);

    expect(JSON.stringify(blocked.state)).toBe(before);
    expect(blocked.events).toHaveLength(0);
  });

  it("does not replay a settled ejaculation after migration and a fresh command reset", () => {
    const sample = setup();
    sample.state.master.state.TCVAR[TCVAR_ID.要去了] = 1;
    const fired = withHCommandEjaculation(sample.result, sample.ctx);
    const settledEx = fired.state.master.state.EX[EX_ID.射精];
    const settledExp = fired.state.master.state.EXP[EXP_ID.射精経験];

    const loaded = migrateGameState(JSON.parse(JSON.stringify(fired.state)), setup().state).state;
    const loadedCtx = { ...sample.ctx, state: loaded };
    prepareHCommandStimulus(loadedCtx);
    const retried = withHCommandEjaculation({ state: loaded, outcome: "ok", events: [] }, loadedCtx);

    expect(retried.state.master.state.EX[EX_ID.射精]).toBe(settledEx);
    expect(retried.state.master.state.EXP[EXP_ID.射精経験]).toBe(settledExp);
    expect(retried.events.some((event) => event.kind === "NARRATION")).toBe(false);
  });
});
