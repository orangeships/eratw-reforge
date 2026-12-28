/** Character-specific value nodes in authored dialogue. */
import type { KojoStagedEffect, KojoValue } from "../types.js";
import { parseeAttitude } from "../personal-dialogue.js";
import { applyKojoEffectsToDraft } from "../effects.js";
import {
  ABL_ID, CFLAG_ID, FLAG_ID, MARK_ID, PALAM_ID, TALENT_ID, TCVAR_ID, TEQUIP_ID,
} from "../../state/settlement-ids.js";
import { aliceCondition } from "../alice-conditions.js";
import { eikiOutfit, kojoWitnesses } from "../authored-conditions.js";
import { alcoholFace, alcoholIntoxication } from "../../state/alcohol.js";
import { locationToRoomId, roomIdToLocation } from "../../world/room-id-location.js";
import { readTequip } from "../../state/tequip.js";
import type { GameState } from "../../state/game-state.js";
import type { Rng } from "../../command/types.js";
import { mapIdOfLocation, outRoof, placeFlagsOf } from "../../world/location-predicates.js";
import { CSTR_ID } from "../../state/kojo-strings.js";
import { aliceAnger, aliceMoodRank, aliceRelationship } from "../alice-voice.js";
import { hasPlace, PLACE_MOON } from "../../world/place-flags.js";
import { computeAttitude } from "../../state/attitude.js";
import type { KojoResolveContext, ValueEvaluation, EvaluateValue } from "./context.js";

type PersonalValue = Extract<KojoValue, { kind:
  | "k120_helper" | "k60_attitude" | "k49_relationship" | "be_seen" | "find_lover" | "find_around"
  | "form_k113" | "k17_master_alice_child" | "k60_has_fucked_parsee" | "k70_helper" | "k83_helper"
  | "authored_state_helper" | "k15_helper" | "k30_check_hen_t" | "k30_drunk" | "k15_hate_anger"
  | "k2_helper" | "alice_read_index"
}>;

export function evaluatePersonalValue(
  value: PersonalValue,
  charaNum: number,
  state: Readonly<GameState>,
  rng: Rng,
  args: readonly number[],
  context: KojoResolveContext,
  evaluateValue: EvaluateValue,
): ValueEvaluation {
  switch (value.kind) {
    case "k120_helper": {
      const target = state.charas[charaNum];
      if (!target) return { value: 0, unsupported: [`K120_${value.helper}(missing TARGET)`] };
      if (value.helper === "insemination_possible") {
        const possible =
          (target.state.TALENT[TALENT_ID.妊娠] ?? 0) === 0 &&
          (target.state.CFLAG[CFLAG_ID.允许无套] ?? 0) >= 2 &&
          (target.state.TCVAR[TCVAR_ID.口服避孕薬] ?? 0) === 0 &&
          readTequip(state.master, TEQUIP_ID.避孕套) === 0;
        return { value: possible ? 1 : 0, unsupported: [] };
      }
      if (value.helper === "dangerous_days") {
        const cycle = target.state.CFLAG[900] ?? 0;
        return { value: cycle > 5 && cycle < 9 ? 1 : 0, unsupported: [] };
      }

      // M_KOJO_K120_FUNC.ERB:911-913. FIRSTTIME(key, 1) is a query;
      // the authored negations require every listed event memory to exist.
      const requiredMemories = [
        "AunnSweetsShopEvent",
        "AunnBoughtHeadpiece",
        "AunnKourindouFindsPolaroidCamera",
        "AunnFishingCaughtDriftwood",
        "AunnFindsTheTwoPiece",
        "AunnRoLFestivalDate",
        "AunnWinAgainstCirno",
      ];
      const memories = state.kojoMemory?.[charaNum]?.firstTime;
      const possible =
        (target.state.TALENT[TALENT_ID.恋人] ?? 0) !== 0 &&
        (target.state.CFLAG[CFLAG_ID.兒童人数] ?? 0) > 0 &&
        (target.state.CFLAG[1003] ?? 0) >= 18 &&
        (target.state.CFLAG[1002] ?? 0) >= 13 &&
        (target.state.CFLAG[CFLAG_ID.弾幕勝負勝利] ?? 0) === 1 &&
        (target.state.TALENT[TALENT_ID.キス未経験] ?? 0) === 0 &&
        (target.state.CFLAG[1004] ?? 0) !== 0 &&
        requiredMemories.every((key) => memories?.[`"${key}"`] === true);
      return { value: possible ? 1 : 0, unsupported: [] };
    }
    case "k60_attitude": {
      const argument = value.argument
        ? evaluateValue(value.argument, charaNum, state, rng, args, context)
        : { value: 0, unsupported: [] };
      if (argument.unsupported.length > 0) return argument;
      const attitude = parseeAttitude(state, charaNum, argument.value);
      return attitude === null
        ? { value: 0, unsupported: ["K60_ATTITUDE missing TARGET or Parsee"] }
        : { value: attitude, unsupported: [] };
    }
    case "k49_relationship": {
      const subjectResult = value.subject
        ? evaluateValue(value.subject, charaNum, state, rng, args, context)
        : { value: 49, unsupported: [] };
      if (subjectResult.unsupported.length > 0 || !Number.isSafeInteger(subjectResult.value)) {
        return { value: 0, unsupported: subjectResult.unsupported.length > 0
            ? subjectResult.unsupported
            : [`关系_310:${subjectResult.value}`] };
      }
      const slot = subjectResult.value === 0 ? state.master : state.charas[subjectResult.value];
      if (!slot) return { value: 0, unsupported: [`关系_310:${subjectResult.value}`] };
      if ((slot.state.MARK[MARK_ID.反発刻印] ?? 0) >= 2) {
        return { value: 0, unsupported: [] };
      }
      const restarted = (state.charas[38]?.state.CFLAG[3100] ?? 0) !== 0;
      const offset = restarted ? 100 : 0;
      const lover = (slot.state.TALENT[TALENT_ID.恋人] ?? 0) !== 0;
      const cleanRelationship = (slot.state.CFLAG[338] ?? 0) !== 0;
      const desire = slot.state.ABL[ABL_ID.欲望] ?? 0;
      if (lover) {
        if (cleanRelationship) return { value: offset + (desire >= (restarted ? 30 : 20) ? 17 : 7), unsupported: [] };
        return { value: offset + (desire >= (restarted ? 30 : 20) ? 16 : 6), unsupported: [] };
      }
      const favor = slot.state.CFLAG[CFLAG_ID.好感度] ?? 0;
      const trust = slot.state.CFLAG[CFLAG_ID.信頼度] ?? 0;
      const intimacy = slot.state.ABL[ABL_ID.親密] ?? 0;
      const thresholds = restarted
        ? [[15_500, 9_300, 30, 5], [9_300, 4_650, 20, 4], [5_580, 1_860, 10, 3], [1_860, 620, 5, 2]] as const
        : [[7_500, 3_500, 20, 4], [4_500, 1_500, 10, 3], [1_500, 500, 5, 2]] as const;
      for (const [favorMin, trustMin, intimacyMin, result] of thresholds) {
        if (favor >= favorMin && trust >= trustMin && intimacy >= intimacyMin) {
          return { value: offset + result, unsupported: [] };
        }
      }
      return { value: offset + 1, unsupported: [] };
    }
    case "be_seen": {
      const speaker = state.charas[value.speaker];
      if (!speaker) return { value: 0, unsupported: [`K${value.speaker}_BE_SEEN missing speaker`] };
      return { value: Number(kojoWitnesses(state, speaker)), unsupported: [] };
    }
    case "find_lover": {
      const speaker = state.charas[value.speaker];
      if (!speaker) return { value: 0, unsupported: [`FIND_LOVER(${value.speaker}) missing speaker`] };
      if ((state.master.state.TALENT[TALENT_ID.恋人] ?? 0) === 0) {
        return { value: 0, unsupported: [] };
      }
      if ((speaker.state.TALENT[TALENT_ID.恋人] ?? 0) !== 0) {
        return { value: -1, unsupported: [] };
      }
      const loverPresent = Object.values(state.charas).some((slot) =>
        slot.location === speaker.location && (slot.state.TALENT[TALENT_ID.恋人] ?? 0) !== 0
      );
      return { value: loverPresent ? 2 : 1, unsupported: [] };
    }
    case "find_around": {
      const speaker = state.charas[value.speaker];
      if (!speaker) return { value: 0, unsupported: [`FIND_AROUND(${value.speaker}) missing speaker`] };
      const candidates = Object.values(state.charas).filter((slot) =>
        slot.charaNum !== value.speaker && slot.location === speaker.location
      );
      if (candidates.length === 0) return { value: 0, unsupported: [] };
      const lovers = candidates.filter((slot) => (slot.state.TALENT[TALENT_ID.恋人] ?? 0) !== 0);
      if (lovers.length > 0) {
        const datePartner = state.dateSession?.partner;
        const preferred = datePartner === undefined
          ? undefined
          : lovers.find((slot) => slot.charaNum === datePartner);
        const selected = preferred ?? lovers[rng.int(lovers.length)]!;
        return { value: selected.charaNum, unsupported: [] };
      }
      for (const acquaintance of value.acquaintances) {
        if (candidates.some((slot) => slot.charaNum === acquaintance)) {
          return { value: acquaintance, unsupported: [] };
        }
      }
      return { value: candidates[rng.int(candidates.length)]!.charaNum, unsupported: [] };
    }
    case "form_k113": {
      const slot = state.charas[113];
      if (!slot) return { value: 0, unsupported: ["FORM_K113 missing Hecatia"] };
      const mapId = mapIdOfLocation(slot.location);
      if (mapId === null) return { value: 0, unsupported: [`FORM_K113 location:${slot.location}`] };
      const previousMap = slot.state.CFLAG[1010] ?? 0;
      const previousForm = slot.state.CFLAG[1009] ?? 0;
      if (mapId === previousMap) return { value: previousForm, unsupported: [] };
      if (!context.effectSink) {
        return { value: 0, unsupported: ["FORM_K113 missing transaction sink"] };
      }

      const staged: KojoStagedEffect[] = [];
      const set = (ns: "CFLAG" | "TALENT", id: number, next: number): void => {
        staged.push({ kind: "set", target: { ns, scope: 113, id }, value: next, line: 0 });
      };
      set("CFLAG", 1010, mapId);
      let form = previousForm;
      if (mapId >= 0 && mapId <= 9) {
        form = rng.int(2);
        set("CFLAG", 1009, form);
      } else if (mapId === 10) {
        form = rng.int(2) === 0 ? 0 : 2;
        set("CFLAG", 1009, form);
        if (form === 2) {
          for (const id of [12, 23, 10]) set("TALENT", id, 1);
          set("TALENT", 86, 1);
          set("TALENT", 14, 1);
          set("TALENT", TALENT_ID.羞恥心, 0);
          set("TALENT", TALENT_ID.服従, 0);
        }
      }
      if (form === 1) {
        for (const id of [12, 23, 10]) set("TALENT", id, -1);
        set("TALENT", 86, 0);
        set("TALENT", 14, 0);
        set("TALENT", TALENT_ID.羞恥心, 1);
        set("TALENT", TALENT_ID.服従, 1);
      } else if (form === 0) {
        for (const id of [12, 23, 10]) set("TALENT", id, 1);
        set("TALENT", 86, 0);
        set("TALENT", 14, 0);
        set("TALENT", TALENT_ID.羞恥心, 0);
        set("TALENT", TALENT_ID.服従, 0);
      }
      if (context.probeReadonly) return { value: form, unsupported: [] };
      context.effectSink.push(...staged);
      applyKojoEffectsToDraft(state, staged);
      return { value: form, unsupported: [] };
    }
    case "k17_master_alice_child": {
      const talent = state.master.state.TALENT;
      return { value: talent[17] === -1 || (talent[100] ?? 0) < 0 || (talent[150] ?? 0) !== 0 ? 1 : 0, unsupported: [] };
    }
    case "k60_has_fucked_parsee": {
      const parsee = state.charas[60];
      if (!parsee) return { value: 0, unsupported: ["K60_HAS_FUCKED_PARSEE missing Parsee"] };
      const cflag = parsee.state.CFLAG;
      const permission = cflag[1031] ?? 0;
      const result =
        ((cflag[1003] ?? 0) !== 0 && (parsee.state.TALENT[TALENT_ID.処女] ?? 0) === 0) ||
        (cflag[43] ?? 0) !== 0 ||
        (permission & (1 << 1)) !== 0 ||
        ((permission & 1) === 0 && ((cflag[1] ?? 0) & (1 << 1)) !== 0);
      return { value: result ? 1 : 0, unsupported: [] };
    }
    case "k70_helper": {
      const evaluated = value.subjects.map((subject) => evaluateValue(subject, charaNum, state, rng, args, context));
      const unsupported = evaluated.flatMap((result) => result.unsupported);
      if (unsupported.length > 0) return { value: 0, unsupported };
      const slotAt = (index: number) => {
        const subject = evaluated[index]?.value;
        return subject === 0 ? state.master : subject === undefined ? undefined : state.charas[subject];
      };
      if (value.helper === "ufufu") {
        const kosuzu = state.charas[70];
        if (!kosuzu) return { value: 0, unsupported: ["M_KOJO_K70_UFUFU missing Kosuzu"] };
        const talent = kosuzu.state.TALENT;
        const result = (talent[TALENT_ID.恋慕] ?? 0) !== 0 ||
          (talent[TALENT_ID.愛欲] ?? 0) !== 0 ||
          (talent[TALENT_ID.炮友] ?? 0) >= 2 ||
          (kosuzu.state.TCVAR[TCVAR_ID.発情] ?? 0) !== 0;
        return { value: result ? 1 : 0, unsupported: [] };
      }
      if (value.helper === "balance") {
        const primary = slotAt(0);
        const compared = slotAt(1);
        if (!primary || !compared) return { value: 0, unsupported: ["M_KOJO_K70_BALANCE missing subject"] };
        const p = primary.state.TALENT;
        const c = compared.state.TALENT;
        const pLover = (p[TALENT_ID.恋人] ?? 0) !== 0;
        const cLover = (c[TALENT_ID.恋人] ?? 0) !== 0;
        const pLove = (p[TALENT_ID.恋慕] ?? 0) !== 0;
        const cAttached = (c[TALENT_ID.恋慕] ?? 0) !== 0 || (c[TALENT_ID.思慕] ?? 0) !== 0;
        const text = pLover && cLover ? "信頼"
          : pLover ? "独占"
          : cLover && pLove ? "悲恋"
          : cLover ? "揶揄"
          : pLove && cAttached && (primary.state.CFLAG[CFLAG_ID.信頼度] ?? 0) > 1500 ? "信頼"
          : pLove && cAttached ? "敵対"
          : pLove ? "恋慕"
          : (c[TALENT_ID.恋慕] ?? 0) !== 0 ? "応援"
          : "平穏";
        return { value: 0, text, unsupported: [] };
      }
      const subject = slotAt(0);
      if (!subject) return { value: 0, unsupported: [`M_KOJO_K70_${value.helper} missing subject`] };
      if (value.helper === "fukigen") {
        const result = (subject.state.TALENT[TALENT_ID.心情] ?? 0) === -1 ||
          (subject.state.CFLAG[CFLAG_ID.勃然大怒] ?? 0) !== 0 ||
          (subject.state.MARK[MARK_ID.反発刻印] ?? 0) >= 3 ||
          (subject.state.TCVAR[350] ?? 0) >= 3;
        return { value: result ? 1 : 0, unsupported: [] };
      }
      const sadistic = subject.state.ABL[ABL_ID.施虐属性] ?? 0;
      const masochistic = subject.state.ABL[ABL_ID.受虐属性] ?? 0;
      return { value: sadistic >= 3 && sadistic > masochistic + 1 ? 1 : 0, unsupported: [] };
    }
    case "k83_helper": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported: subject.unsupported.length > 0
            ? subject.unsupported
            : [`M_KOJO_K83_${value.helper.toUpperCase()} invalid subject`],
        };
      }
      const slot = subject.value === 0 ? state.master : state.charas[subject.value];
      if (!slot) {
        return { value: 0, unsupported: [`M_KOJO_K83_${value.helper.toUpperCase()} missing subject ${subject.value}`] };
      }
      if (value.helper === "fukigen") {
        const result = (slot.state.TALENT[TALENT_ID.心情] ?? 0) === -1 ||
          (slot.state.CFLAG[CFLAG_ID.勃然大怒] ?? 0) !== 0 ||
          (slot.state.MARK[MARK_ID.反発刻印] ?? 0) >= 3;
        return { value: result ? 1 : 0, unsupported: [] };
      }
      if (value.helper === "yoidore") {
        const face = alcoholFace(state, subject.value);
        return { value: face === "醉酒" || face === "不省人事" ? 1 : 0, unsupported: [] };
      }
      if ((state.flagStore[FLAG_ID.時間停止] ?? 0) !== 0) {
        return { value: 0, unsupported: [] };
      }
      const talent = slot.state.TALENT;
      const result = (talent[TALENT_ID.恋人] ?? 0) !== 0 ||
        (talent[TALENT_ID.恋慕] ?? 0) !== 0 ||
        (talent[TALENT_ID.愛欲] ?? 0) !== 0 ||
        (talent[TALENT_ID.炮友] ?? 0) >= 2;
      return { value: result ? 1 : 0, unsupported: [] };
    }
    case "authored_state_helper": {
      const evaluated = value.args.map((arg) => evaluateValue(arg, charaNum, state, rng, args, context));
      const unsupported = evaluated.flatMap((entry) => entry.unsupported);
      if (unsupported.length > 0) return { value: 0, unsupported };
      const subjectNumber = (fallback: number): number => {
        const candidate = evaluated[0]?.value ?? fallback;
        return candidate === 0 ? fallback : candidate;
      };
      const slotFor = (number: number) => number === 0 ? state.master : state.charas[number];
      if (value.name === "get_map_replacement") {
        const room = evaluated[0]?.value;
        return room !== undefined && Number.isSafeInteger(room)
          ? { value: room, unsupported: [] }
          : { value: 0, unsupported: ["GET_MAP_REPLACEMENT invalid room"] };
      }
      if (value.name === "k70_suzunaan") {
        const room = evaluated[0]?.value;
        if (room === undefined || !Number.isSafeInteger(room)) {
          return { value: 0, unsupported: ["M_KOJO_K70_SUZUNAAN invalid room"] };
        }
        if (mapIdOfLocation(state.master.location) !== 2) return { value: 0, unsupported: [] };
        if (room === 213) return { value: 1, unsupported: [] };
        if (room !== 226) return { value: 0, unsupported: [] };
        const kosuzu = state.charas[70];
        if (!kosuzu) return { value: 0, unsupported: ["M_KOJO_K70_SUZUNAAN missing Kosuzu"] };
        const cflag = kosuzu.state.CFLAG;
        const attitude = computeAttitude(kosuzu, state.master, state);
        const bringable = attitude > 0 &&
          (cflag[CFLAG_ID.睡眠] ?? 0) === 0 &&
          (cflag[CFLAG_ID.行动] ?? 0) !== 5;
        const condition = bringable || (cflag[CFLAG_ID.同行] ?? 0) !== 0 ||
          (attitude >= 1 && (cflag[CFLAG_ID.睡眠] ?? 0) === 0 && (cflag[CFLAG_ID.陪睡中] ?? 0) === 0);
        if (condition) return { value: 2, unsupported: [] };
        const akyuu = state.charas[80];
        if (!akyuu) return { value: 0, unsupported: ["M_KOJO_K70_SUZUNAAN missing Akyuu"] };
        const trusted = (kosuzu.state.TALENT[TALENT_ID.恋慕] ?? 0) !== 0 ||
          (kosuzu.state.TALENT[TALENT_ID.思慕] ?? 0) !== 0 ||
          state.master.location === akyuu.location;
        return { value: trusted ? 2 : 3, unsupported: [] };
      }
      if (value.name === "k17_anger") {
        const speaker = slotFor(charaNum);
        const subject = slotFor(evaluated[0]?.value ?? 17);
        if (!speaker || !subject) return { value: 0, unsupported: ["K17_CHECK_ANGER_COM: missing subject"] };
        const preview = aliceAnger(state, speaker, subject);
        if (context.vm && preview.result) {
          context.vm.result[0] = preview.result[0];
          context.vm.result[1] = preview.result[1];
        }
        return { value: preview.value, unsupported: [] };
      }
      if (value.name === "k17_grt" || value.name === "k17_grt_ex" || value.name === "k17_rt_fg") {
        const number = subjectNumber(17);
        const subject = slotFor(number);
        const alice = state.charas[17];
        if (!subject || !alice) return { value: 0, unsupported: [`K17_GRT missing subject ${!alice ? 17 : number}`] };
        const { flags, rank, exact } = aliceRelationship(alice, subject);
        if (value.name === "k17_rt_fg") return { value: flags, unsupported: [] };
        if (value.name === "k17_grt") return { value: rank, unsupported: [] };
        const speaker = slotFor(charaNum);
        return speaker
          ? { value: aliceMoodRank(state, speaker, subject, rank, exact, rng), unsupported: [] }
          : { value: 0, unsupported: ["K17_GRT_EX: missing speaker"] };
      }
      if (value.name.startsWith("k17_")) {
        if (evaluated.some(v => v.text !== undefined)) return { value: 0, unsupported: [value.name + ": numeric arguments required"] };
        const result = aliceCondition(value.name, evaluated.map(v => v.value), state, rng, (id) => {
          const observed = evaluateValue({ kind: "authored_state_helper", name: "k17_grt_ex",
            args: [{ kind: "number", value: id }] }, charaNum, state, rng, args, context);
          return observed.unsupported.length ? null : observed.value;
        });
        return result === null ? { value: 0, unsupported: [value.name + ": invalid arguments or missing subject"] }
          : { value: result, unsupported: [] };
      }
      if (value.name === "stellaris_falldown_k98") {
        const yorihime = state.charas[98];
        if (!yorihime) return { value: 0, unsupported: ["STELLARIS_FALLDOWN_K98 missing Yorihime"] };
        for (let id = 1444; id < 1452; id += 1) {
          if ((yorihime.state.CFLAG[id] ?? 0) === 1) return { value: 1, unsupported: [] };
        }
        return { value: 0, unsupported: [] };
      }
      if (value.name === "k111_fukigen") {
        const number = subjectNumber(charaNum);
        const slot = slotFor(number);
        if (!slot) return { value: 0, unsupported: [`M_KOJO_K111_FUKIGEN missing subject ${number}`] };
        const result = (slot.state.TALENT[TALENT_ID.心情] ?? 0) === -1 ||
          (slot.state.CFLAG[CFLAG_ID.勃然大怒] ?? 0) !== 0 ||
          (slot.state.MARK[MARK_ID.反発刻印] ?? 0) >= 3;
        return { value: result ? 1 : 0, unsupported: [] };
      }
      if (value.name === "k111_junko_kurashi") {
        if (mapIdOfLocation(state.master.location) !== 10) return { value: 0, unsupported: [] };
        const home = state.master.state.CFLAG[CFLAG_ID.初期位置] ?? 0;
        if (home >= 1060 && home <= 1072) return { value: 1, unsupported: [] };
        const homes = [111, 112, 113].map((number) => state.charas[number]?.state.CFLAG[CFLAG_ID.初期位置]);
        if (homes.some((candidate) => candidate === undefined)) {
          return { value: 0, unsupported: ["M_KOJO_K111_JUNKO_KURASHI missing household member"] };
        }
        return { value: homes.includes(home) ? 1 : 0, unsupported: [] };
      }
      if (value.name === "moon_watch_point") {
        const room = evaluated[0]?.value;
        if (room === undefined || !Number.isSafeInteger(room)) {
          return { value: 0, unsupported: ["MOON_WATCH_POINT invalid room"] };
        }
        const location = roomIdToLocation(room);
        if (!location) return { value: 0, unsupported: [`MOON_WATCH_POINT unknown room ${room}`] };
        const map = mapIdOfLocation(location);
        if (map === 9 || map === 10 || map === 11) return { value: 0, unsupported: [] };
        return {
          value: hasPlace(placeFlagsOf(location), PLACE_MOON) || outRoof(state, location) !== 0 ? 1 : 0,
          unsupported: [],
        };
      }
      const number = subjectNumber(charaNum);
      const slot = slotFor(number);
      if (!slot) return { value: 0, unsupported: [`K78 helper missing subject ${number}`] };
      const normalizeBody = (raw: number) => raw <= -5 ? -8 : raw;
      const gap = normalizeBody(state.master.state.TALENT[TALENT_ID.体型] ?? 0) -
        normalizeBody(slot.state.TALENT[TALENT_ID.体型] ?? 0);
      const stature = gap > 5 ? 2 : gap === 5 ? 1 : gap === -5 ? -1 : gap < -5 ? -2 : 0;
      if (value.name === "k78_excessive_stature_gap") return { value: stature, unsupported: [] };
      const sober = evaluateValue({ kind: "shirahu", subject: { kind: "number", value: number } }, charaNum, state, rng, args, context);
      if (sober.unsupported.length > 0) return sober;
      const reaction = (slot.state.CUP[PALAM_ID.反感] ?? 0) + (slot.state.CUP[PALAM_ID.不快] ?? 0);
      const rebellion = slot.state.MARK[MARK_ID.反発刻印] ?? 0;
      const tolerant = sober.value !== 0 &&
        (slot.state.CFLAG[CFLAG_ID.勃然大怒] ?? 0) === 0 &&
        (slot.state.TCVAR[TCVAR_ID.强行] ?? 0) === 0 &&
        !((rebellion === 0 && reaction >= 500) ||
          (rebellion === 1 && reaction >= 1001) ||
          (rebellion === 2 && reaction >= 2001) || rebellion >= 3);
      return {
        value: tolerant && (slot.state.TALENT[TALENT_ID.無知] ?? 0) === 0 && stature === 0 ? 1 : 0,
        unsupported: [],
      };
    }
    case "k15_helper": {
      const sakuya = state.charas[15];
      if (!sakuya) return { value: 0, unsupported: [`K15_${value.helper} missing Sakuya`] };
      const argument = value.argument
        ? evaluateValue(value.argument, charaNum, state, rng, args, context)
        : { value: 0, unsupported: [] };
      if (argument.unsupported.length > 0) return argument;
      switch (value.helper) {
        case "player_is_sdm_resident": {
          if (mapIdOfLocation(state.master.location) !== 3) return { value: 0, unsupported: [] };
          const initialRoom = state.master.state.CFLAG[CFLAG_ID.初期位置]
            ?? locationToRoomId(state.master.homeLocation ?? "");
          return initialRoom === null
            ? { value: 0, unsupported: ["K15_PLAYER_IS_SDM_RESIDENT missing initial room"] }
            : { value: initialRoom >= 301 && initialRoom <= 333 ? 1 : 0, unsupported: [] };
        }
        case "player_in_sdm": {
          const room = locationToRoomId(state.master.location);
          if (room === null) return { value: 0, unsupported: [] };
          const mainMap = mapIdOfLocation(state.master.location);
          const inside = mainMap === 3
            ? room >= 301 && room <= 333
            : room >= 301 && room <= 399;
          return { value: inside ? 1 : 0, unsupported: [] };
        }
        case "lover_love":
          return {
            value: (sakuya.state.TALENT[TALENT_ID.恋人] ?? 0) !== 0 &&
              (sakuya.state.TALENT[TALENT_ID.恋慕] ?? 0) !== 0 ? 1 : 0,
            unsupported: [],
          };
        case "likes_player":
          return {
            value: (sakuya.state.TALENT[TALENT_ID.恋慕] ?? 0) !== 0 ||
              (sakuya.state.TALENT[TALENT_ID.思慕] ?? 0) !== 0 ||
              ((sakuya.state.ABL[ABL_ID.親密] ?? 0) + (sakuya.state.ABL[ABL_ID.欲望] ?? 0) >= 10 &&
                (sakuya.state.CFLAG[CFLAG_ID.好感度] ?? 0) >= 1500) ? 1 : 0,
            unsupported: [],
          };
        case "lust":
          return {
            value: (sakuya.state.CFLAG[340] ?? 0) >=
              argument.value + (sakuya.state.TCVAR[TCVAR_ID.媚薬] ?? 0) + (sakuya.state.TCVAR[TCVAR_ID.発情] ?? 0)
              ? 1 : 0,
            unsupported: [],
          };
        case "hate": {
          if ((sakuya.state.CFLAG[1101] ?? 0) !== 0 && argument.value === 0) {
            return { value: 0, unsupported: [] };
          }
          const mark = sakuya.state.MARK;
          const fallen =
            (mark[MARK_ID.快楽刻印] ?? 0) +
            (mark[MARK_ID.苦痛] ?? 0) +
            (mark[MARK_ID.不埒] ?? 0) +
            (mark[MARK_ID.时奸] ?? 0) >= 10;
          return { value: !fallen && (mark[MARK_ID.反発刻印] ?? 0) === 3 ? 1 : 0, unsupported: [] };
        }
      }
    }
    case "k30_check_hen_t": {
      const eiki = state.charas[30];
      if (!eiki) return { value: 0, unsupported: ["K30_CHECK_HEN_T(missing Eiki)"] };

      return { value: Number(eikiOutfit(state, eiki)), unsupported: [] };
    }
    case "k30_drunk":
      // M_KOJO_K30_関数・お説教ライブラリ.ERB:73-89 has the same
      // BASE/MAXBASE:酒気 thresholds as COMMON.ERB's IS_DRUNK.
      return state.charas[30]
        ? { value: alcoholIntoxication(state, 30), unsupported: [] }
        : { value: 0, unsupported: ["K30_DRUNK(missing Eiki)"] };
    case "k15_hate_anger": {
      const sakuya = state.charas[15];
      if (!sakuya) return { value: 0, unsupported: ["K15_HATE_ANGER(missing Sakuya)"] };

      // M_KOJO_K15_functions.ERB:122-166. This is a private SakuyaWorld
      // helper, not a substitute for the generic IS_ANGRY predicate.
      if ((sakuya.state.CFLAG[CFLAG_ID.K15C_憎悪台詞無効] ?? 0) !== 0) {
        return { value: 0, unsupported: [] };
      }
      const marks = sakuya.state.MARK;
      const fallen =
        (marks[MARK_ID.快乐] ?? 0) +
          (marks[MARK_ID.苦痛] ?? 0) +
          (marks[MARK_ID.不埒] ?? 0) +
          (marks[MARK_ID.时奸] ?? 0) >=
        10;
      if (fallen) return { value: 0, unsupported: [] };

      const hate = (marks[MARK_ID.反発刻印] ?? 0) === 3;
      const angry =
        (sakuya.state.CFLAG[CFLAG_ID.心情不快] ?? 0) !== 0 &&
        (sakuya.state.TALENT[TALENT_ID.心情] ?? 0) === -1 &&
        (sakuya.state.TALENT[TALENT_ID.恋慕] ?? 0) === 0;
      return { value: hate || angry ? 1 : 0, unsupported: [] };
    }
    case "k2_helper": {
      const subject = evaluateValue(value.subject, charaNum, state, rng, args, context);
      if (subject.unsupported.length > 0 || !Number.isSafeInteger(subject.value)) {
        return {
          value: 0,
          unsupported:
            subject.unsupported.length > 0
              ? subject.unsupported
              : [`K2_${value.helper.toUpperCase()}(${subject.value})`],
        };
      }

      // M_KOJO_K2_独自関数.ERB: all three helpers treat ARG=0 as TARGET.
      const subjectNum = subject.value === 0 ? charaNum : subject.value;
      const slot = subjectNum === 0 ? state.master : state.charas[subjectNum];
      if (!slot) {
        // An absent chara can never satisfy the mating/frankness conditions
        // (SHIRAHU=0 short-circuits upstream); return 0 supported so the
        // route resolves instead of going fail-closed.
        return { value: 0, unsupported: [] };
      }

      const excessiveStatureGap = (): number => {
        const masterRaw = state.master.state.TALENT[TALENT_ID.体型] ?? 0;
        const subjectRaw = slot.state.TALENT[TALENT_ID.体型] ?? 0;
        const masterSize = masterRaw <= -5 ? -8 : masterRaw;
        const subjectSize = subjectRaw <= -5 ? -8 : subjectRaw;
        const gap = masterSize - subjectSize;
        if (gap > 5) return 2;
        if (gap === 5) return 1;
        if (gap === -5) return -1;
        if (gap < -5) return -2;
        return 0;
      };

      if (value.helper === "excessive_stature_gap") {
        return { value: excessiveStatureGap(), unsupported: [] };
      }
      if (value.helper === "sexual_frankness") {
        const frank =
          (slot.state.MARK[MARK_ID.快楽刻印] ?? 0) >= 3 ||
          (slot.state.TALENT[TALENT_ID.快感応答] ?? 0) >= 0 ||
          (slot.state.TALENT[TALENT_ID.風騷] ?? 0) !== 0;
        return { value: frank ? 1 : 0, unsupported: [] };
      }

      // K2_BASIC_CONDITION_IN_MATING delegates first to
      // K2_CONSCIOUS_AND_TOLERANT, then applies ignorance and size gates.
      const sober = evaluateValue(
        { kind: "shirahu", subject: { kind: "number", value: subjectNum } },
        charaNum,
        state,
        rng,
        args,
        context,
      );
      if (sober.unsupported.length > 0) return sober;
      if (
        sober.value === 0 ||
        (slot.state.CFLAG[CFLAG_ID.勃然大怒] ?? 0) !== 0 ||
        (slot.state.TCVAR[TCVAR_ID.强行] ?? 0) !== 0
      ) {
        return { value: 0, unsupported: [] };
      }

      const rebellion = slot.state.MARK[MARK_ID.反発刻印] ?? 0;
      const resistanceRise =
        (slot.state.CUP[PALAM_ID.反感] ?? 0) +
        (slot.state.CUP[PALAM_ID.不快] ?? 0);
      if (
        (rebellion === 0 && resistanceRise >= 500) ||
        (rebellion === 1 && resistanceRise >= 1001) ||
        (rebellion === 2 && resistanceRise >= 2001) ||
        rebellion >= 3 ||
        (slot.state.TALENT[TALENT_ID.無知] ?? 0) !== 0 ||
        excessiveStatureGap() !== 0
      ) {
        return { value: 0, unsupported: [] };
      }
      return { value: 1, unsupported: [] };
    }
    case "alice_read_index": {
      const history = state.kojoStrings?.cstr?.[17]?.[CSTR_ID.K17_已读记录] ?? "";
      return charaNum === 17
        ? { value: history.split("/").indexOf("330口上"), unsupported: [] }
        : { value: 0, unsupported: ["K17_AUTO_SPLIT_NUM: invalid subject"] };
    }
  }
}
