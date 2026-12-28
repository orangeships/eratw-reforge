import { describe, expect, it } from "vitest";
import { buildInitialState } from "../state/game-state-store.js";
import { recomputeExposure } from "../../../modernization/runtime/state/clothing-write.js";
import { buildOutfitContext, checkNude } from "../../../modernization/runtime/state/portrait-outfit-context.js";
import { setPortraitVariant } from "../../../modernization/runtime/state/portrait-variant.js";
import { CFLAG_ID, EQUIP_SLOT, TALENT_ID, TCVAR_ID, TEQUIP_ID } from "../../../modernization/runtime/state/settlement.js";
import { setTflag, TFLAG_ID } from "../../../modernization/runtime/state/tflag.js";
import { resolveClassicPortrait } from "./portrait-display.js";
import { portraitForVariant, type PortraitSource } from "./portrait-expression.js";
import portraits from "./portraits.bundle.json";

const sources = portraits as unknown as Record<string, PortraitSource>;

describe("portrait states across real replacement packages", () => {
  it("projects sparse initial equipment like CLOTHES_SETTING_TRAIN without changing the roster", () => {
    const state = buildInitialState(1);
    const original = JSON.stringify(state.charas);
    const mismatches: string[] = [];
    for (const slot of Object.values(state.charas)) {
      const expected = structuredClone(slot);
      recomputeExposure(expected);
      const mask = expected.state.TEQUIP;
      const upper = mask[TEQUIP_ID.上半身着衣状況];
      const lower = mask[TEQUIP_ID.下半身着衣状況];
      for (const kind of ["standing", "face"] as const) {
        const off = !upper && (kind === "face" || !lower);
        if (checkNude(state, slot.charaNum, kind) !== off) mismatches.push(`${slot.charaNum}:${kind}`);
      }
    }
    expect(mismatches).toEqual([]);
    expect(JSON.stringify(state.charas)).toBe(original);
  });

  it("preserves explicit zeroes, derives missing halves and respects the target's bath and bubble flag", () => {
    const state = buildInitialState(1);
    const slot = state.charas[2];
    slot.location = "神社:境内";
    slot.state.EQUIP = { [EQUIP_SLOT.連衣裙]: 1 };
    slot.state.TEQUIP = { [TEQUIP_ID.上半身着衣状況]: 0 };
    expect(checkNude(state, 2, "standing")).toBe(false);
    expect(checkNude(state, 2, "face")).toBe(true);
    expect(buildOutfitContext(state, 2).tequip[TEQUIP_ID.下半身着衣状況]).toBeGreaterThan(0);
    slot.location = "神社:風呂";
    expect(checkNude(state, 2)).toBe(true);
    setTflag(state, TFLAG_ID.泡風呂, 1);
    expect(checkNude(state, 2)).toBe(false);
  });

  it("does not borrow expressions or command images from another pack, including static sheets", () => {
    for (const source of Object.values(sources)) {
      for (const pack of source.packs ?? []) {
        const selected = portraitForVariant(source, pack.id)!;
        for (const kind of ["standing", "face"] as const) {
          const authored = pack[kind];
          if (!authored) continue;
          const chosen = kind === "standing" ? selected : selected.face!;
          expect(chosen.variants).toBe(authored.variants);
          expect(chosen.commandImages).toBe(authored.commandImages);
        }
      }
    }
  });

  it("matches preview to live selection across outfit, expression and clothing branches", () => {
    const state = buildInitialState(1);
    const errors: string[] = [];
    let checked = 0;
    for (const [key, source] of Object.entries(sources)) {
      const id = Number(key);
      const slot = state.charas[id];
      if (!slot) continue;
      slot.location = "神社:境内";
      for (const pack of source.packs ?? []) {
        for (const kind of ["standing", "face"] as const) {
          const art = pack[kind];
          if (!art) continue;
          for (const worn of [true, false]) {
            slot.state.TEQUIP = {};
            slot.state.EQUIP = worn ? { [EQUIP_SLOT.連衣裙]: 1 } : {};
            for (const mood of [-1, 0, 1]) {
              slot.state.TALENT[TALENT_ID.心情] = mood;
              slot.state.CFLAG[CFLAG_ID.基本服装SET] = mood === 0 ? 55 : 100 + id;
              setPortraitVariant(state, id, 0);
              const preview = resolveClassicPortrait(state, id, kind, pack.id);
              setPortraitVariant(state, id, pack.id);
              const live = resolveClassicPortrait(state, id, kind);
              const allowed = pack.outfits && Object.values(pack.outfits).some(set =>
                set[kind]?.[worn ? "clothed" : "naked"] === live.sheet);
              const bare = art.nude ?? (kind === "face" ? source.face : source)?.nude;
              // QOL_IMAGE:510 falls back to the same style's normal clothed
              // art when no corresponding asset exists (e.g. character 139).
              const regular = worn ? art : bare ?? art;
              const expectedBranch = worn || (!bare && !allowed) ? "_服_" : "_裸_";
              if (!live.crop || live.crop.sprite !== preview.crop?.sprite ||
                  live.crop.src !== preview.crop.src || live.crop.rect !== preview.crop.rect || live.naked === worn ||
                  (!allowed && live.sheet?.sprite !== regular.sprite) ||
                  !live.crop.sprite.includes(expectedBranch)) {
                errors.push(`${id}/${pack.id}/${kind}/${worn}/${mood}: ${live.crop?.sprite}`);
              }
              checked++;
            }
          }
        }
      }
    }
    const count = Object.values(sources).flatMap(source => source.packs ?? [])
      .reduce((n, pack) => n + Number(!!pack.standing) + Number(!!pack.face), 0);
    expect(checked).toBe(count * 6);
    expect(errors).toEqual([]);
  }, 30000);

  it("uses face-only pack IDs even while the stage is standing, and keeps the last available expression", () => {
    const state = buildInitialState(1);
    setPortraitVariant(state, 1, 2);
    expect(resolveClassicPortrait(state, 1, "standing").id).toBe(1);
    expect(resolveClassicPortrait(state, 1, "face").crop?.sprite).toMatch(/^別顔2_/);
    const slot = state.charas[2];
    slot.state.TALENT[TALENT_ID.心情] = -1;
    slot.state.TCVAR[TCVAR_ID.発情] = 1;
    slot.state.CFLAG[CFLAG_ID.睡眠] = 1;
    expect(resolveClassicPortrait(state, 2, "standing", 1).expression).toBe("sleep");
    expect(resolveClassicPortrait(state, 2, "standing", 3).expression).toBe("angry");
  });
});
