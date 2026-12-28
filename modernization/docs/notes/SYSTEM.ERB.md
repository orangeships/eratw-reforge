# SYSTEM.ERB — logic note

## Purpose

Top-level entry point for **new game init and save-data load**. Called
by the Emuera engine on `EVENTFIRST` (first run) and `EVENTLOAD`
(restored from SAVE). Builds shadow state arrays and feeds the engine
back into the shop / train loop. **No commands are dispatched here** —
this is purely initialization.

## Entry points

- `@EVENTFIRST` — L8 — new game init
- `@EVENTLOAD` — L32 — save-data restore
- `@INIT_NG_OR_LOAD` — L90 — shared init sub called by both above

## Control flow

`@EVENTFIRST` is a strict sequence:
1. `INIT_NG_OR_LOAD` (L90) — the real workhorse, see below
2. `NEWGAME` — L12
3. Per-chara: `CFLAG:LOCAL:积攒度 = RAND:500` (L15-17)
4. Pick a random `路人` chara as `RANDOM_CHARANUM` (L19-24)
5. `NEWGAME_VERUP` — L27
6. `BEGIN SHOP` — L30 (hand off to shop loop)

`@EVENTLOAD` branches on `SaveDataInTrain`:
- **In-train snapshot path** (L39-54): copy `TCVAR`/`TEQUIP`/`PALAM` into `STcvar`/`STequip`/`SPalam` shadow arrays, copy `TFLAG→STflag`, then `INIT_NG_OR_LOAD` + `BEGIN TRAIN`.
- **Normal load path** (L55+): `INIT_NG_OR_LOAD` + `ROOMSETTING` + `VERSION_UP`, then per-chara `KOJO_MESSAGE_SEND("FLAGSETTING", 0, LOCAL)` (L79), then version-mismatch check `UPDATE_MAIN("init")`.

`@INIT_NG_OR_LOAD` (L90-111) does the cross-cutting setup:
- Build `CSV_MAP` / `TASTE_MAP` from `plugins/tw_csv_chs.xml` and `tw_taste_chs.xml`
- `BREWING_GUIDE_CHECK_EXISTING`
- `SETUP_ALL_LETTERS`
- `WoodData`
- `初始化邻接表` (init adjacency list)
- `CREATE_BBAS_DATABASE()`
- `INIT_UFUFU_LOG`
- `INIT_KOJO_COLOR`

## State mutations

| namespace | field | mutation type |
|-----------|-------|---------------|
| CFLAG | `:积攒度` (per chara) | write (random init, L16) |
| CFLAG | `MASTER:312` (time-of-day flag) | write (L67-69) |
| CFLAG | `TARGET:路人` / `MASTER:路人` | read (L20-24, 80-83) |
| TCVAR | `:chara:i` (shadow: `STcvar`) | snapshot-on-load (L42-48) |
| TEQUIP | `:chara:i` (shadow: `STequip`) | snapshot-on-load |
| PALAM | `:chara:i` (shadow: `SPalam`) | snapshot-on-load |
| SAVESTR | `本体バージョン`, `modding_version` | write (L85-87) |

## Dialogue triggers

- L79: `KOJO_MESSAGE_SEND("FLAGSETTING", 0, LOCAL)` — per-chara, fires
  on every save load. This is the chara's "I just woke up" hook.
  Category `FLAGSETTING`, sub-id `0`. Resolves to
  `M_KOJO{RESULTS}_FLAGSETTING_K{NO:TARGET}_0` per chara.

## Mod touchpoints

- mod-friendly: `INIT_NG_OR_LOAD` (L90) — Phase 10 mod can append
  additional init calls at the end of this function without breaking
  the existing sequence.
- mod-friendly: per-chara `KOJO_MESSAGE_SEND("FLAGSETTING", ...)`
  (L79) — Phase 10 mod can register a custom `FLAGSETTING` handler.
- mod-forbidden: do not insert init calls **before** `INIT_NG_OR_LOAD`
  in `@EVENTFIRST`/`@EVENTLOAD` — the engine assumes the shadow
  arrays and CSV maps are ready before subsequent game logic runs.
