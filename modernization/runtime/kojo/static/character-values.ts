/** Character, equipment and relationship queries in authored expressions. */
import type { KojoValue } from "../types.js";
import { incompatiblePreference } from "../../state/original-bond.js";
import { commandExpGain, getTflag, TFLAG_ID } from "../../state/tflag.js";
import {
  BASE_ID, CFLAG_ID, FLAG_ID, MARK_ID, PALAM_ID, TALENT_ID, TCVAR_ID, TEQUIP_ID,
} from "../../state/settlement-ids.js";
import { betweenTime } from "../../world/work/visit.js";
import { alcoholIntoxication, alcoholTaste } from "../../state/alcohol.js";
import { canNormalSex, canStandingSex } from "../../state/standing-sex.js";
import { readTequip, readTequipOptional } from "../../state/tequip.js";
import { relationOf, validAffinityPair } from "../../world/relation.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";
import { palamLv } from "../../state/settlement-math.js";
import { bodyFillRate } from "../../state/body-fill-rate.js";
import { nemuke as readNemuke } from "../../state/nemuke.js";
import { tasteCount } from "../../state/dish.js";
import { roomIdToLocation } from "../../world/room-id-location.js";
import { getYogore } from "../../state/yogore.js";
import { getUwakiHistory } from "../../state/uwaki.js";
import type { KojoResolveContext, ValueEvaluation, EvaluateValue } from "./context.js";
import { bit, slotForScope } from "./variables.js";

/**
 * Source-faithful bounded implementations of the relationship helpers embedded
 * in the authored Satori/Keine kojo variants. These functions are used by many
 * other character files, so treating them as unknown suppresses whole CFLAG /
 * TALENT branches roster-wide.
 */
function relationshipState(
  flavor: "fall" | "emotion",
  subject: number,
  state: Readonly<GameState>,
): number | null {
  const slot = subject === 0 ? state.master : state.charas[subject];
  if (!slot) return 0;
  const talent = (id: number) => slot.state.TALENT[id] ?? 0;
  const cflag = (id: number) => slot.state.CFLAG[id] ?? 0;

  if (flavor === "emotion") {
    const masterLover = state.master.state.TALENT[TALENT_ID.恋人] ?? 0;
    if (masterLover === subject || (talent(TALENT_ID.恋人) !== 0 && talent(TALENT_ID.恋慕) !== 0)) {
      return 4;
    }
    if (
      talent(TALENT_ID.恋慕) !== 0 ||
      talent(TALENT_ID.愛欲) !== 0 ||
      talent(TALENT_ID.炮友) !== 0
    ) {
      return 3;
    }
    // K67 authored helper: CFLAG 1592 bit 0 is the Keine-specific agreement;
    // CFLAG 1 bit 0 is its general relationship-history agreement arm.
    if ((subject === 67 && bit(cflag(1592), 0)) || (bit(cflag(1), 0) && talent(TALENT_ID.思慕) !== 0)) {
      return 2;
    }
    return talent(TALENT_ID.思慕) !== 0 ? 1 : 0;
  }

  if (talent(TALENT_ID.恋人) !== 0) {
    const cleanRelationship = cflag(338) !== 0; // CFLAG:清い交際
    const variant = cflag(CFLAG_ID.口上セレクタ);
    const specialPureRoute =
      (subject === 49 && ((variant === 3 && bit(cflag(1490), 6)) || variant !== 3)) ||
      (subject === 15 && ((variant === 1 && cflag(1151) === 0) || variant !== 1)) ||
      (subject !== 49 && subject !== 15);
    return cleanRelationship && specialPureRoute ? 5 : 4;
  }
  if (subject === 49 && (slot.state.MARK[MARK_ID.反発刻印] ?? 0) >= 3) return 2;
  if (
    talent(TALENT_ID.恋慕) !== 0 ||
    talent(TALENT_ID.愛欲) !== 0 ||
    talent(TALENT_ID.炮友) !== 0
  ) {
    return 3;
  }
  if ((subject === 49 && bit(cflag(1490), 0)) || (subject === 61 && bit(cflag(1), 1))) {
    return 2;
  }
  const ordinaryAgreement = bit(cflag(1), 1) && subject !== 61;
  const sakuyaTimeRoute = subject === 15 && cflag(CFLAG_ID.口上セレクタ) === 1 && bit(cflag(1151), 0);
  const satoriAllowsYearning = subject !== 49 || !bit(cflag(1490), 1);
  if ((ordinaryAgreement || sakuyaTimeRoute || talent(TALENT_ID.思慕) !== 0) && satoriAllowsYearning) {
    return 1;
  }
  return 0;
}

type CharacterValue = Extract<KojoValue, { kind:
  | "uwaki_history" | "exp_up" | "soaked_or_not" | "pregnancy_possible" | "nemuke" | "lover_count"
  | "taste_reaction" | "yogore" | "estrus_cycle" | "is_drunk" | "alcohol_taste" | "shirahu"
  | "otoko_girai" | "has_penis" | "gender_test" | "same_sex" | "virgin_test" | "fallen" | "angry"
  | "in_heat" | "is_lover" | "is_sexing" | "is_master" | "is_nonhuman" | "is_standing_sex"
  | "is_dating_with_player" | "erect" | "working" | "is_here" | "group_match" | "npc_affinity"
  | "target_count" | "chara_count" | "relationship_state" | "fill_rate"
}>;

export function evaluateCharacterValue(
  value: CharacterValue,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[],
  context: KojoResolveContext,
  evaluateValue: EvaluateValue,
): ValueEvaluation {
  switch (value.kind) {
    case "uwaki_history": {
      const witness = evaluateValue(value.witness, charaNum, state, rng, args, context);
      const partner = evaluateValue(value.partner, charaNum, state, rng, args, context);
      const unsupported = [...witness.unsupported, ...partner.unsupported];
      if (unsupported.length > 0 || !Number.isSafeInteger(witness.value) || !Number.isSafeInteger(partner.value)) {
        return {
          value: 0,
          unsupported: unsupported.length > 0 ? unsupported : [`GET_UWAKI_HISTORY(${witness.value},${partner.value})`],
        };
      }
      return { value: getUwakiHistory(state, witness.value, partner.value), unsupported: [] };
    }
    case "exp_up": {
      const expId = evaluateValue(value.expId, charaNum, state, rng, args, context);
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      const unsupported = [...expId.unsupported, ...subject.unsupported];
      if (
        unsupported.length > 0 ||
        !Number.isSafeInteger(expId.value) || expId.value < 0 ||
        !Number.isSafeInteger(subject.value) || subject.value < 0
      ) {
        return {
          value: 0,
          unsupported: unsupported.length > 0
            ? unsupported
            : [`EXP_UP(${expId.value},${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`EXP_UP(${expId.value},${subject.value})`] };
      return {
        value: commandExpGain(state, slot, expId.value),
        unsupported: [],
      };
    }
    case "soaked_or_not": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0) return subject;
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [] };
      if (value.mode === "SECRETIONAL") {
        return { value: (slot.state.PALAM[PALAM_ID.潤滑] ?? 0) >= palamLv(5) ? 1 : 0, unsupported: [] };
      }
      const fill = bodyFillRate(slot.state, value.mode === "V_SEMINAL" ? 1 : 2, true);
      return fill === null
        ? { value: 0, unsupported: [`SOAKED_OR_NOT(${value.mode}) body capacity`] }
        : { value: fill >= 30 ? 1 : 0, unsupported: [] };
    }
    case "pregnancy_possible": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value) || subject.value < 0) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0
            ? subject.unsupported
            : [`妊娠可否(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`妊娠可否(${subject.value})`] };

      // HININSHITE.ERB:169-190, current non-MAGIC-DLC branch. The modern
      // runtime does not enable SELF_PREGNANCY or MAGIC_DLC, so the ordinary
      // MASTER-condom / receiver-pill arm is authoritative here.
      if (
        readTequip(state.master, TEQUIP_ID.避孕套) !== 0 ||
        (slot.state.TCVAR[TCVAR_ID.口服避孕薬] ?? 0) !== 0 ||
        ((slot.state.TALENT[TALENT_ID.幼稚] ?? 0) !== 0 &&
          (slot.state.TALENT[TALENT_ID.初潮] ?? 0) === 0) ||
        (slot.state.TALENT[TALENT_ID.妊娠] ?? 0) !== 0
      ) return { value: 0, unsupported: [] };

      const infertileRace =
        (slot.state.TALENT[TALENT_ID.幽霊] ?? 0) !== 0 ||
        (slot.state.TALENT[TALENT_ID.人形] ?? 0) !== 0 ||
        (slot.state.TALENT[TALENT_ID.追加種族] ?? 0) === 4;
      if (infertileRace && (slot.state.CFLAG[CFLAG_ID.兒童人数] ?? 0) === 0) {
        return { value: 0, unsupported: [] };
      }
      return { value: 1, unsupported: [] };
    }
    case "nemuke":
      return { value: readNemuke(state), unsupported: [] };
    case "lover_count":
      return {
        value: Object.values(state.charas).filter((slot) => (slot.state.TALENT[TALENT_ID.恋人] ?? 0) !== 0).length,
        unsupported: [],
      };
    case "taste_reaction":
      return state.dish
        ? { value: tasteCount(state.dish.taste, value.tag) >= 5 ? 1 : 0, unsupported: [] }
        : { value: 0, unsupported: ["TASTE_REACTION missing active dish"] };
    case "yogore": {
      const room = evaluateValue(value.room, charaNum, state, rng, args, context);
      if (room.unsupported.length > 0 || !Number.isSafeInteger(room.value)) {
        return {
          value: 0,
          unsupported: room.unsupported.length > 0 ? room.unsupported : [`YOGORE(${room.value})`],
        };
      }
      const location = roomIdToLocation(room.value);
      return location
        ? { value: getYogore(state, location), unsupported: [] }
        : { value: 0, unsupported: [`YOGORE(${room.value})`] };
    }
    case "estrus_cycle": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported:
            subject.unsupported.length > 0 ? subject.unsupported : [`ESTRUS_CYCLE(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`ESTRUS_CYCLE(${subject.value})`] };
      switch (slot.state.CFLAG[CFLAG_ID.生理周期] ?? 0) {
        case 1:
        case 2:
          return { value: 15, unsupported: [] };
        case 3:
        case 4:
          return { value: 30, unsupported: [] };
        case 5:
          return { value: 50, unsupported: [] };
        case 6:
          return { value: 70, unsupported: [] };
        case 7:
          return { value: 150, unsupported: [] };
        case 8:
          return { value: 100, unsupported: [] };
        case 9:
          return { value: 60, unsupported: [] };
        case 10:
          return { value: 40, unsupported: [] };
        default:
          return { value: 0, unsupported: [] };
      }
    }
    case "is_drunk": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported:
            subject.unsupported.length > 0 ? subject.unsupported : [`IS_DRUNK(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`IS_DRUNK(${subject.value})`] };
      return { value: alcoholIntoxication(state, subject.value), unsupported: [] };
    }
    case "alcohol_taste": {
      const item = evaluateValue(value.item, charaNum, state, rng, args, context);
      if (item.unsupported.length > 0 || !Number.isSafeInteger(item.value)) {
        return {
          value: 0,
          unsupported:
            item.unsupported.length > 0 ? item.unsupported : [`ALCOHOL_TASTE(${item.value})`],
        };
      }
      return { value: alcoholTaste(state, charaNum, item.value), unsupported: [] };
    }
    case "shirahu": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`SHIRAHU(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      // A chara absent from the roster is inert — same convention as readVar
      // (missing slot → 0), so the gate takes the not-responsive branch
      // instead of silencing the whole route.
      if (!slot) return { value: 0, unsupported: [] };
      const cflag = slot.state.CFLAG;
      if (
        (state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0 &&
        (cflag[CFLAG_ID.時間停止行動] ?? 0) === 0
      ) return { value: 0, unsupported: [] };
      if (
        (cflag[CFLAG_ID.睡眠] ?? 0) !== 0 ||
        (cflag[CFLAG_ID.陪睡中] ?? 0) !== 0 ||
        (slot.state.TCVAR[TCVAR_ID.泥酔] ?? 0) !== 0 ||
        (cflag[CFLAG_ID.衰弱] ?? 0) !== 0
      ) return { value: 0, unsupported: [] };
      return {
        value: getTflag(state, TFLAG_ID.COMABLE管理) > 1 ? 2 : 1,
        unsupported: [],
      };
    }
    case "otoko_girai": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`OTOKOGIRAI(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`OTOKOGIRAI(${subject.value})`] };
      return { value: incompatiblePreference(slot, state.master), unsupported: [] };
    }
    case "has_penis": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`HAS_PENIS(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`HAS_PENIS(${subject.value})`] };
      const gender = slot.state.TALENT[TALENT_ID.性別] ?? 0;
      return { value: (gender & (1 << 1)) !== 0 ? 1 : 0, unsupported: [] };
    }
    case "gender_test": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported:
            subject.unsupported.length > 0 ? subject.unsupported : [`${value.test}(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`${value.test}(${subject.value})`] };
      const gender = slot.state.TALENT[TALENT_ID.性別] ?? 0;
      const result =
        value.test === "male"
          ? gender === 2
          : value.test === "female"
            ? gender !== 2
            : value.test === "futa"
              ? gender === 3
              : (gender & 1) !== 0;
      return { value: result ? 1 : 0, unsupported: [] };
    }
    case "same_sex": {
      const left = evaluateValue(value.left, charaNum, state, rng, args, context);
      const right = evaluateValue(value.right, charaNum, state, rng, args, context);
      const unsupported = [...left.unsupported, ...right.unsupported];
      if (unsupported.length > 0 || !Number.isSafeInteger(left.value) || !Number.isSafeInteger(right.value)) {
        return {
          value: 0,
          unsupported:
            unsupported.length > 0 ? unsupported : [`IS_SAMESEX(${left.value},${right.value})`],
        };
      }
      const leftSlot = left.value === 0 ? state.master : state.charas[left.value];
      const rightSlot = right.value === 0 ? state.master : state.charas[right.value];
      if (!leftSlot || !rightSlot) {
        return { value: 0, unsupported: [`IS_SAMESEX(${left.value},${right.value})`] };
      }
      const leftMale = (leftSlot.state.TALENT[TALENT_ID.性別] ?? 0) === 2;
      const rightMale = (rightSlot.state.TALENT[TALENT_ID.性別] ?? 0) === 2;
      return { value: leftMale === rightMale ? 1 : 0, unsupported: [] };
    }
    case "virgin_test": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported:
            subject.unsupported.length > 0 ? subject.unsupported : [`IS_${value.test.toUpperCase()}(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`IS_${value.test.toUpperCase()}(${subject.value})`] };
      if (value.test === "virgin") {
        return { value: slot.state.TALENT[TALENT_ID.処女] ?? 0, unsupported: [] };
      }
      const gender = slot.state.TALENT[TALENT_ID.性別] ?? 0;
      const hasPenis = (gender & (1 << 1)) !== 0;
      const nonVirgin = (slot.state.TALENT[TALENT_ID.非童貞] ?? 0) !== 0;
      return { value: !nonVirgin && hasPenis ? 1 : 0, unsupported: [] };
    }
    case "fallen": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`IS_FALLEN(${subject.value})`],
        };
      }
      const resolvedSubject = subject.value === -1 ? charaNum : subject.value;
      const slot = resolvedSubject === 0 ? state.master : state.charas[resolvedSubject];
      if (!slot) return { value: 0, unsupported: [`IS_FALLEN(${subject.value})`] };
      const talent = slot.state.TALENT;
      return {
        value:
          (talent[TALENT_ID.思慕] ?? 0) !== 0 ||
          (talent[TALENT_ID.恋慕] ?? 0) !== 0 ||
          (talent[TALENT_ID.セフレ] ?? 0) !== 0 ||
          (talent[TALENT_ID.愛欲] ?? 0) !== 0
            ? 1
            : 0,
        unsupported: [],
      };
    }
    case "angry": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`IS_ANGRY(${subject.value})`],
        };
      }
      const resolvedSubject = subject.value === -1 ? charaNum : subject.value;
      const slot = resolvedSubject === 0 ? state.master : state.charas[resolvedSubject];
      if (!slot) return { value: 0, unsupported: [`IS_ANGRY(${subject.value})`] };
      const hasRebellion = (slot.state.MARK[MARK_ID.反発刻印] ?? 0) !== 0;
      const isRaging = (slot.state.CFLAG[CFLAG_ID.勃然大怒] ?? 0) !== 0;
      return { value: hasRebellion || isRaging ? 1 : 0, unsupported: [] };
    }
    case "in_heat": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`IN_HEAT(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`IN_HEAT(${subject.value})`] };
      const tcvar = slot.state.TCVAR;
      return {
        value: (tcvar[TCVAR_ID.媚薬] ?? 0) !== 0 || (tcvar[TCVAR_ID.発情] ?? 0) !== 0 ? 1 : 0,
        unsupported: [],
      };
    }
    case "is_lover": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`IS_LOVER(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`IS_LOVER(${subject.value})`] };
      const talent = slot.state.TALENT;
      return {
        value: (talent[TALENT_ID.恋慕] ?? 0) !== 0 || (talent[TALENT_ID.愛欲] ?? 0) !== 0 ? 1 : 0,
        unsupported: [],
      };
    }
    case "is_sexing": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`IS_SEXING(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`IS_SEXING(${subject.value})`] };
      const targetVaginal = readTequipOptional(slot, TEQUIP_ID.Ｖ性交);
      const targetAnal = readTequipOptional(slot, TEQUIP_ID.Ａ性交);
      const masterVaginal = readTequipOptional(state.master, TEQUIP_ID.Ｖ性交);
      const masterAnal = readTequipOptional(state.master, TEQUIP_ID.Ａ性交);
      return {
        value:
          (targetVaginal !== undefined && targetVaginal === 0) ||
          (targetAnal !== undefined && targetAnal === 0) ||
          masterVaginal === subject.value ||
          masterAnal === subject.value
            ? 1
            : 0,
        unsupported: [],
      };
    }
    case "is_master": {
      const evaluated = value.subjects.map((subject) =>
        evaluateValue(subject, charaNum, state, rng, args, context),
      );
      const unsupported = evaluated.flatMap((subject) => subject.unsupported);
      if (
        unsupported.length > 0 ||
        evaluated.some((subject) => !Number.isSafeInteger(subject.value))
      ) {
        return {
          value: 0,
          unsupported:
            unsupported.length > 0
              ? unsupported
              : [`IS_MASTER(${evaluated.map((subject) => subject.value).join(",")})`],
        };
      }
      const roleplayTarget = state.flagStore[FLAG_ID.扮演] ?? 0;
      return {
        value: evaluated.some((subject) => subject.value === 0 || subject.value === roleplayTarget) ? 1 : 0,
        unsupported: [],
      };
    }
    case "is_nonhuman": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`IS_NONHUMAN(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`IS_NONHUMAN(${subject.value})`] };
      const talent = slot.state.TALENT;
      const has = (id: number) => (talent[id] ?? 0) !== 0;
      const valueOf = (id: number) => talent[id] ?? 0;
      if (has(TALENT_ID.人間) && !has(TALENT_ID.半白澤)) {
        if (valueOf(TALENT_ID.人間) === 1) return { value: 0, unsupported: [] };
        if (valueOf(TALENT_ID.人間) === 3 || valueOf(TALENT_ID.人間) === 4) {
          return { value: 2, unsupported: [] };
        }
      }
      if (valueOf(TALENT_ID.人形) === 3 && valueOf(TALENT_ID.追加種族) === 2) {
        return { value: 1, unsupported: [] };
      }
      if (has(TALENT_ID.人形)) return { value: 3, unsupported: [] };
      if (valueOf(TALENT_ID.人形) === 5 || valueOf(TALENT_ID.氷精) === 2) {
        return { value: 1, unsupported: [] };
      }
      if (has(TALENT_ID.氷精) || has(TALENT_ID.妖精) || has(TALENT_ID.神霊) || has(TALENT_ID.幽霊)) {
        return { value: 2, unsupported: [] };
      }
      if (
        has(TALENT_ID.狐) ||
        has(TALENT_ID.妖狐) ||
        has(TALENT_ID.妖怪) ||
        has(TALENT_ID.付喪神) ||
        has(TALENT_ID.半白澤) ||
        valueOf(TALENT_ID.追加種族) === 2 ||
        has(TALENT_ID.動物耳)
      ) {
        return { value: 1, unsupported: [] };
      }
      return { value: 0, unsupported: [] };
    }
    case "is_standing_sex": {
      const command = evaluateValue(value.command, charaNum, state, rng, args, context);
      if (command.unsupported.length > 0 || !Number.isSafeInteger(command.value)) {
        return {
          value: 0,
          unsupported:
            command.unsupported.length > 0
              ? command.unsupported
              : [`IS_STANDING_SEX(${command.value})`],
        };
      }
      // SYS_FUNCTIONS.ERB:32: sleep-sex mode never uses standing sex.
      if ((state.master.state.CFLAG[CFLAG_ID.恶作剧] ?? 0) === 2) {
        return { value: 0, unsupported: [] };
      }
      const standing = canStandingSex(state, charaNum, command.value);
      if (standing === null) return { value: 0, unsupported: [`IS_STANDING_SEX(${command.value})`] };
      const toggle = (state.master.state.CFLAG[CFLAG_ID.站立式切换] ?? 0) !== 0;
      if (toggle) return { value: standing ? 1 : 0, unsupported: [] };
      // Upstream's non-toggle branch returns 0 when normal sex is possible,
      // otherwise 1; it deliberately does not consult COM_ID here.
      return { value: canNormalSex(state) ? 0 : 1, unsupported: [] };
    }
    case "is_dating_with_player": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported:
            subject.unsupported.length > 0
              ? subject.unsupported
              : [`IS_DATING_WITH_PLAYER(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`IS_DATING_WITH_PLAYER(${subject.value})`] };
      // MOREDATES/Datees remains deferred. The implemented single-date path
      // records the authoritative partner in FLAG:デート相手.
      if (subject.value === 0) return { value: 0, unsupported: [] };
      const partner = state.flagStore[FLAG_ID.デート相手] ?? 0;
      return { value: partner !== 0 && partner === subject.value ? 1 : 0, unsupported: [] };
    }
    case "erect": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`IS_ERECT(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`IS_ERECT(${subject.value})`] };
      const gender = slot.state.TALENT[TALENT_ID.性別] ?? 0;
      if ((gender & (1 << 1)) === 0) return { value: 0, unsupported: [] };
      const current = slot.state.BASE[BASE_ID.勃起] ?? 0;
      const max = slot.state.MAXBASE[BASE_ID.勃起] ?? 0;
      if (current >= max) return { value: 3, unsupported: [] };
      if (current >= 1000) return { value: 2, unsupported: [] };
      if (current >= 500) return { value: 1, unsupported: [] };
      return { value: 0, unsupported: [] };
    }
    case "working": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0 ? subject.unsupported : [`仕事中チェック(${subject.value})`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) return { value: 0, unsupported: [`仕事中チェック(${subject.value})`] };
      // MOVEMENT_SUB.ERB:287–293 checks the shift even while work is paused.
      // Older saves may only have the action. Never infer hours from an explicit day off.
      const start = slot.state.TCVAR[TCVAR_ID.工作開始];
      const end = slot.state.TCVAR[TCVAR_ID.工作結束];
      const minute = ((state.time.tickValue % 1440) + 1440) % 1440;
      const onShift = start === undefined && end === undefined
        ? slot.state.CFLAG[CFLAG_ID.行动] === 5
        : start >= 0 && end >= 0 && betweenTime(start, end, minute);
      const remaining = slot.state.BASE[BASE_ID.仕事量] ?? 0;
      return { value: onShift && remaining > 0 ? 1 : 0, unsupported: [] };
    }
    case "is_here": {
      const evaluated = value.subjects.map((subject) =>
        evaluateValue(subject, charaNum, state, rng, args, context),
      );
      const unsupported = evaluated.flatMap((result) => result.unsupported);
      if (unsupported.length > 0) return { value: 0, unsupported };
      if (!evaluated.every((result) => Number.isSafeInteger(result.value))) {
        return { value: 0, unsupported: ["IS_HERE(non-integer subject)"] };
      }
      const slots = evaluated.map((result) =>
        result.value === 0 ? state.master : state.charas[result.value],
      );
      if (slots.some((slot) => !slot)) {
        return { value: 0, unsupported: ["IS_HERE(missing subject)"] };
      }
      return {
        value: slots.every((slot) => slot!.location === state.master.location) ? 1 : 0,
        unsupported: [],
      };
    }
    case "group_match": {
      const source = evaluateValue(value.value, charaNum, state, rng, args, context);
      const candidates = value.candidates.map((candidate) =>
        evaluateValue(candidate, charaNum, state, rng, args, context)
      );
      const unsupported = [
        ...source.unsupported,
        ...candidates.flatMap((candidate) => candidate.unsupported),
      ];
      if (unsupported.length > 0) return { value: 0, unsupported };
      return {
        value: candidates.some(candidate => source.text !== undefined || candidate.text !== undefined
          ? source.text === candidate.text : candidate.value === source.value) ? 1 : 0,
        unsupported: [],
      };
    }
    case "npc_affinity": {
      const to = value.to === "LOCAL" ? context.vm?.locals[0] ?? 0 : value.to;
      return validAffinityPair(value.from, to)
        ? { value: relationOf(value.from, to, state), unsupported: [] }
        : { value: 0, unsupported: ["RELATION: invalid NPC pair"] };
    }
    case "target_count":
      // Upstream GET_TARGETNUM is the number of NPC TARGET entries in the
      // current room. Modern state stores presence as canonical locations.
      return {
        value: Object.values(state.charas).filter(
          (slot) => slot?.location === state.master.location,
        ).length,
        unsupported: [],
      };
    case "chara_count": {
      const highestId = Math.max(
        0,
        charaNum,
        ...Object.keys(state.charas).map(Number).filter(Number.isFinite),
      );
      // CHARANUM includes the master. FOR ... CHARANUM has an exclusive end.
      return { value: highestId + 1, unsupported: [] };
    }
    case "relationship_state": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0
            ? subject.unsupported
            : [`${value.flavor}RelationshipState(${subject.value})`],
        };
      }
      const resolved = relationshipState(value.flavor, subject.value, state);
      return resolved === null
        ? { value: 0, unsupported: [`${value.flavor}RelationshipState(${subject.value})`] }
        : { value: resolved, unsupported: [] };
    }
    case "fill_rate": {
      const slot = slotForScope(value.scope, charaNum, state);
      if (!slot) {
        return {
          value: 0,
          unsupported: [`充填率(${String(value.scope)},${value.bodyPart})`],
        };
      }
      const resolved = bodyFillRate(slot.state, value.bodyPart, value.cumulative);
      return resolved === null
        ? {
            value: 0,
            unsupported: [`充填率(${String(value.scope)},${value.bodyPart})`],
          }
        : { value: resolved, unsupported: [] };
    }
  }
}
