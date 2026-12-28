import type { CharaSlot } from "./game-state.js";
import { EQUIP_SLOT, TEQUIP_ID } from "./settlement-ids.js";
import { readTequip, writeTequip } from "./tequip.js";

/** `@DATUI_BOTTOM` mode: 0=全脱 / 1=内衣脱 / 2=外套脱. */
export type BottomStripMode = 0 | 1 | 2;

// ---------------------------------------------------------------------------
// TEQUIP:0 / TEQUIP:1 bit constants — match `CLOTHES_SETTING_TRAIN` 760-762
// + 792-793 CSV comments.
// ---------------------------------------------------------------------------

/** TEQUIP:0 (下半身) bits. */
const T0_SKIRT = 0b0001;       // bit 0 = 裙子
const T0_ZURASHI_OK = 0b0010;  // bit 1 = ずらし可
const T0_ZURASHI_NG = 0b0100;  // bit 2 = ずらし不可
const T0_PANTS_NG = 0b1000;    // bit 3 = 下身衣服ずらし不可
const T0_TSUKKOMI_NG = 0b10000;// bit 4 = 突っ込み不可 (BodySuit / Leotard)
/** TEQUIP:1 (上半身) bits. */
const T1_HADAKAKE_OK = 0b0001; // bit 0 = はだけ可
const T1_HADAKAKE_NG = 0b0010; // bit 1 = はだけ不可
const T1_TSUKKOMI_NG = 0b0100; // bit 2 = 突っ込み不可

// ---------------------------------------------------------------------------
// `DATUI_BOTTOM_OPTIMIZE` — upgrade mode when the target layer isn't there.
// Pure function. Upstream: COUNTER_脱衣.ERB:42-60.
// ---------------------------------------------------------------------------

/**
 * `@DATUI_BOTTOM_OPTIMIZE(ARG, ARG:1)` — if you ask to strip only the
 * underwear but the chara is wearing pants (TEQUIP:0 & 8) or no underwear
 * (TEQUIP:0 & 6 == 0), the request collapses to 全脱. Same with
 * 外套-only when there's no outer (TEQUIP:0 & 9 == 0).
 *
 * Reads TEQUIP:0 (下半身着衣状況) which is the bitmask recomputed from
 * EQUIP — so this is fully pure on `chara.state`.
 */
export function datuiOptimizeBottom(chara: CharaSlot, mode: BottomStripMode): BottomStripMode {
  if (mode === 1) {
    const t0 = readTequip(chara, TEQUIP_ID.下半身着衣状況);
    // 裤子を履いていた場合は全部脱がす
    if (t0 & T0_PANTS_NG) return 0;
    // 内衣を履いていなかった場合も全部脱がす
    if ((t0 & (T0_ZURASHI_OK | T0_ZURASHI_NG)) === 0) return 0;
  } else if (mode === 2) {
    const t0 = readTequip(chara, TEQUIP_ID.下半身着衣状況);
    // 外套を着ていない場合は全部脱がす
    if ((t0 & (T0_SKIRT | T0_TSUKKOMI_NG)) === 0) return 0;
  }
  return mode;
}

// ---------------------------------------------------------------------------
// `recomputeExposure` — re-derive TEQUIP:0/1 from current EQUIP. Mirrors
// `@CLOTHES_SETTING_TRAIN` (CLOTHES.ERB:724-826). Mutates the passed slot
// in place (caller is responsible for clone).
// ---------------------------------------------------------------------------

/**
 * `@CLOTHES_SETTING_TRAIN(ARG)` TEQUIP rebuild (CLOTHES.ERB:727-826). Reads
 * `state.EQUIP`, writes the two exposure bitmasks back to `state.TEQUIP`.
 *
 * **Quirk fixed**: upstream also handles 靴/襪子 + 全裸 reset + room-in
 * 飾品 reset in the same function — those side effects depend on
 * CFLAG:現在位置 + CFLAG:201/601/603 (out of scope for Phase 1). P1
 * ships only the pure EQUIP→TEQUIP derivation; clothing writers must
 * call this directly after every EQUIP mutation.
 *
 * Half-undress override (CLOTHES.ERB:823-824): `TEQUIP:3` (上半身裸露状態)
 * clears `TEQUIP:1` bit 1 (はだけ不可). The `TEQUIP:4` branch (line 825)
 * is dead code per `Tequip.csv` (id 4 is unregistered) — skipped.
 */
export function recomputeExposure(chara: CharaSlot): void {
  const { lower, upper } = clothingExposure(chara);
  writeTequip(chara, TEQUIP_ID.下半身着衣状況, lower);
  writeTequip(chara, TEQUIP_ID.上半身着衣状況, upper);
}

/** Same CLOTHES_SETTING_TRAIN masks for readers of sparse initial/imported slots. */
export function clothingExposure(chara: CharaSlot): { lower: number; upper: number } {
  const e = chara.state.EQUIP;
  let t0 = 0;
  let t1 = 0;

  // ---- 下半身 (CLOTHES.ERB:763-790) ----
  if (e[EQUIP_SLOT.下半身内衣１]) t0 |= T0_ZURASHI_NG;
  if (e[EQUIP_SLOT.下半身内衣２]) t0 |= T0_ZURASHI_OK;
  if (e[EQUIP_SLOT.裤子]) {
    t0 |= T0_ZURASHI_NG;
    t0 |= T0_PANTS_NG;
  }
  if (e[EQUIP_SLOT.下身衣服]) t0 |= T0_ZURASHI_OK;
  if (e[EQUIP_SLOT.裙子]) t0 |= T0_SKIRT;
  if (e[EQUIP_SLOT.ボディースーツ]) {
    t0 |= T0_ZURASHI_NG;
    t0 |= T0_PANTS_NG;
    t0 |= T0_TSUKKOMI_NG;
  }
  if (e[EQUIP_SLOT.連衣裙]) t0 |= T0_SKIRT;
  if (e[EQUIP_SLOT.和服]) t0 |= T0_SKIRT;
  if (e[EQUIP_SLOT.レオタード]) {
    t0 |= T0_ZURASHI_OK;
    t0 |= T0_TSUKKOMI_NG;
  }

  // ---- 上半身 (CLOTHES.ERB:794-820) ----
  if (e[EQUIP_SLOT.上半身内衣１]) {
    t1 |= T1_HADAKAKE_NG;
    t1 |= T1_TSUKKOMI_NG;
  }
  if (e[EQUIP_SLOT.上半身内衣２]) t1 |= T1_HADAKAKE_OK;
  if (e[EQUIP_SLOT.上身衣服１]) {
    t1 |= T1_HADAKAKE_NG;
    t1 |= T1_TSUKKOMI_NG;
  }
  if (e[EQUIP_SLOT.上身衣服２]) t1 |= T1_HADAKAKE_OK;
  if (e[EQUIP_SLOT.ボディースーツ]) {
    t1 |= T1_HADAKAKE_NG;
    t1 |= T1_TSUKKOMI_NG;
  }
  if (e[EQUIP_SLOT.連衣裙]) t1 |= T1_HADAKAKE_NG;
  if (e[EQUIP_SLOT.和服]) t1 |= T1_HADAKAKE_OK;
  if (e[EQUIP_SLOT.レオタード]) {
    t1 |= T1_HADAKAKE_NG;
    t1 |= T1_TSUKKOMI_NG;
  }

  // ---- 半脱 / 上衣脱衣完毕 adjustment (CLOTHES.ERB:822-826) ----
  if (readTequip(chara, TEQUIP_ID.上半身裸露状態)) {
    t1 &= ~T1_HADAKAKE_NG;
  }
  // TEQUIP:4 (line 825) is dead code — Tequip.csv has no id=4 — skipped.

  return { lower: t0, upper: t1 };
}
