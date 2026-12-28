# MOVEMENT.ERB — logic note

## Purpose

**Per-turn NPC movement scheduler.** Called once per turn to drive
NPCs through their daily routine: wake up, work, eat, gather, sleep.
Mutates `CFLAG:LOCAL:現在位置` for each chara and can trigger
downstream `KOJO_MESSAGE_SEND` via the phase subroutines it calls.

This is the file Phase 8's `WorldScheduler` and
`CharacterScheduler` will port.

## Entry points

- `@CHARA_MOVEMENT()` — L7 — the only function in the file

## Control flow

Sequential phases inside two `FOR LOCAL, 1, CHARANUM` loops. No
`SELECTCASE` dispatch on `LOCAL`. The phases (per chara):

1. **L7-15**: prints "少女移动中…", calls `MOVEMENT共通処理(MASTER)`
   (natural `BASE` drift + bath).
2. **L18-29**: per-chara prep — `仕事内容設定` (work schedule) +
   `TCVAR:LOCAL:SEEN_NOW = 0` reset.
3. **L36-54**: first big per-chara loop — `被从寝室赶了出来` →
   `MOVEMENT共通処理` → `強制移動`.
4. **L56**: `宴会参加人数再計算`.
5. **L58-119**: second big per-chara loop:
   - `起床就寝処理` — wake/sleep decision
   - `訪問帰宅処理` — visit / return home
   - `休日移動処理` — holiday-specific movement
   - `待客室処理` — waiting-room handling
   - `同行処理` — same-direction walking
   - `仕事宴会処理` — work / banquet
   - `角色移動処理` — general character movement
   - `CHARA_ACTION_DRUNK` — drunk behavior
   - `自由行動処理` — free action
   - `QOL_HUMAN_DISGUISE` — mod: human-disguise handling
   - conditional `GMF_LOCATION_FIX` — mod: Gensokyo Map Fix
6. **L120**: `MOVEMENT_ANNOUNCE_PRINTED = 0`.
7. **L123**: `ENKAI_SINKOU` — banquet progression.
8. **L125-128**: `[IF_NDEBUG]` clears the "少女移动中…" line.

`GMF_DEBUG` controls per-chara debug print of position changes
between phases (L42, L50, L65, L74, L80, L86, L92, L98, L104).
`MOVEMENTスキップ判定(LOCAL)` and `IS_GAP_GUEST(LOCAL)` short-
circuit certain phases for skip / gap-mode characters.

The work-horse is the chain of "phase" subroutines in
`ERB/ステータス計算関連/MOVEMENT-*.ERB` (separate files, not in
this note). They are stateful (read & write
`CFLAG:現在位置`) and each one moves chars one step.

`[IF_NDEBUG]` / `[IF_DEBUG]` / `[SKIPSTART]` are era macros for
conditional compilation.

## State mutations

| namespace | field | mutation type |
|-----------|-------|---------------|
| CFLAG | `LOCAL:出禁` | read (skip check) |
| CFLAG | `LOCAL:現在位置` | write (per phase) |
| CFLAG | `LOCAL:初期位置` | read (return-home check) |
| CFLAG | `LOCAL:身体測定` | read (residual) |
| CFLAG | `LOCAL:時間停止口上有` | read |
| TCVAR | `LOCAL:SEEN_NOW` | write (reset) |
| BASE | `LOCAL:*` (drift via `MOVEMENT共通処理`) | write |
| (global) | `MOVEMENT_ANNOUNCE_PRINTED` | write (L120) |

## Dialogue triggers

None directly. Subroutines like `仕事宴会処理` /
`自由行動処理` would CALL `KOJO_MESSAGE_SEND`, but those are not
in this file — they live in the `MOVEMENT-*.ERB` siblings and
fire dialogue with category `DAILY` / `EVENT` / `COM` depending on
the situation.

## Mod touchpoints

- mod-friendly: `QOL_HUMAN_DISGUISE` (in the second loop, L58-119) —
  mod-added phase; shows the convention for slotting a new
  movement phase into the existing chain.
- mod-friendly: `GMF_LOCATION_FIX` (conditional) — Gensokyo Map
  Fix mod's per-chara location override; same pattern.
- mod-friendly: `GMF_DEBUG` (top-of-file debug print) — mod
  extension flag.
- mod-forbidden: do not insert new phases **before** `起床就寝処理`
  in the second loop. The wake/sleep decision is the keystone; a
  mod phase that runs before it would see chars in yesterday's
  position.
- mod-forbidden: do not write to `CFLAG:LOCAL:現在位置` outside of
  one of the named phase subroutines. The state-machine expects
  the phase chain to be the sole writer.

## Cross-references for Phase 8

- `functions.json` will have entries for every phase subroutine
  (`起床就寝処理`, `訪問帰宅処理`, etc.). Phase 8's
  `CharacterScheduler` will mirror this phase chain in TypeScript.
- `characters.json` provides `id` + chara-name for the `FOR LOCAL,
  1, CHARANUM` loop. CHARANUM itself is a runtime value (current
  chara count) that grows as the game progresses.
- The "what each chara does at each hour" data is in
  `仕事内容設定` and related routines — not in this file, but
  Phase 8 will need to call into them.
