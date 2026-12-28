# KOJO_MESSAGE.ERB — logic note

## Purpose

**Dialogue dispatcher.** Decides which per-character kojo file's text
gets shown when an event fires for a character. This is the central
routing point for all character speech in the game. It IS the
dispatch protocol — there is no separate "kojo engine".

## Entry points

- `@KOJO_MESSAGE_SEND(ARGS, ARG:1, ARG:2, ARG:3, ARG:4, ARGS:1, ARGS:2, ARG:5, ARG:6, OVERRIDE_TARGET = -1)` — L17 — main dispatcher
- `@KOJO_MESSAGE_SEND_COUNTER(...)` — L1190 — counter-specific variant
- `@KOJO_MESSAGE_SEND_IMAGE(...)` — L1243 — split out so SP_EVENT 4-7 don't clobber locals
- `@KOJO_MESSAGE_PALAMCNG_CHECK(ARG, ARGS, ARGS:1, ARGS:2)` — L1276
- `@KOJO_MESSAGE_PALAMCNG_A2(ARG)` — L1300
- `@SILENCE_TSTOP(ARG)` — L1499
- `@showKojoCustomTalent(chara)` — L1507
- `@createKojoShopButtonTargetList` — L1536
- `@showKojoShopButton` — L1563
- `@useKojoShopButton, comId` — L1606
- `@choiceButtonTarget` — L1614

## Control flow

`@KOJO_MESSAGE_SEND` is a single **mega `SELECTCASE ARGS` ladder**.
The 40 categories handled (line numbers are `CASE` labels):

| ARGS | Line | Sub-dispatch |
|------|------|--------------|
| `ENCOUNTER` | L48 | first impression |
| `SP_EVENT` | L70 | calls `SPEVENT_MESSAGE_{ARG:1}` if 情景テキスト, plus `M_KOJO{...}_SPEVENT_K{N}_{ARG:1}` |
| `CUSTOM_EVENT` | L108 | mod-extension event with optional `ARGS:1` sub-key |
| `EVENT` | L154 | generic event; common-fallback `M_KOJO_EVENT_{ARG:1}` |
| `COMMAND` | L198 | **train-command dialogue** (see detail below) |
| `COUNTER` | L271 | → `KOJO_MESSAGE_SEND_COUNTER` |
| `PALAM` | L277 | sub-`SELECTCASE ARG:1`: 1=master-orgasm, 2=slave-orgasm, 3=post-train, 4=param-change, 5=tentacle, 6=挑逗 |
| `MARK` | L487 | mark gains |
| `DIRECT` | L523 | direct call (commented-out SELECTCASE on ARG:1) |
| `EXTRASOURCE` | L552 | kojo can add more SOURCE after COM runs |
| `FLAGSETTING` | L577 | init flags |
| `ONABARE` | L607 | caught-on-the-act |
| `SUCCESS` | L641 | TFLAG:193 result |
| `PERMISSION`, `LOST_VIRGIN_STOP` | L671 | outer `CASE` with inner sub-`CASE` |
| `CHILD` | L693 | raising children |
| `DANMAKU` | L728 | bullet-hell |
| `IRAI` | L748 | requests |
| `GIFT` | L765 | present-giving |
| `DAILY` | L779 | daily life |
| `DIARY` | L814 | diary entries (`EXIST` / `BEFORE_CHECK` / `AFTER_CHECK` / `TEXT` sub-cases) |
| `MUSHI_BATTLE` | L845 | mushi battle |
| `GRAVITY` | L873 | |
| `SUIKA` | L885 | |
| `ODEKAKE` | L903 | |
| `SEX_FRIEND` | L918 | |
| `BEFORETRAIN` | L934 | |
| `PANCHIRA`, `REV_PANCHIRA` | L948 | |
| `ENDING` | L972 | |
| `CUSTOM_TALENT` | L985 | |
| `SHOP_BUTTON_CONDITION` | L994 | |
| `SHOP_BUTTON` | L1008 | |
| `KOJO_VERSION` | L1017 | |
| `COM` | L1037 | |
| `COMMAND_ASSISTANT` | L1070 | |
| `CHECK` | L1112 | |
| `IMAGE` / `IMAGE_EX` | L1136 | |
| `OVERRIDE_COMMAND` | L1157 | |

**The COMMAND block (L198-267) is the most complex and the most
important for Phase 5+.** It:

1. Computes `LOCAL` / `LOCALS` to distinguish COM / SCOM /
   CUSTOM_COM / CUSTOM_SCOM.
2. Runs `MESSAGECHECK` (returns bitmask: bit0=skip message, bit1=skip
   kojo).
3. Calls `DISPLAY_COM_IMAGE(SELECTCOM)`.
4. Calls `TRAIN_MESSAGE` (情景テキスト — scene text).
5. Calls the kojo's `MESSAGE_*_K{N}_{id}` with `_00` fallback.

The L17 header comment documents the protocol:
- `ARGS` = category
- `ARG:1` = timing / sub-id
- `ARG:2` = speaker id
- `ARG:3` / `ARG:4` = extras
- `ARGS:1` = string-timing override
- `ARGS:2` = string-extras
- `OVERRIDE_TARGET` (default -1) lets IMAGE calls use `ARG:2` for
  kojo resolution but `TARGET` for display

The `MESSAGECHECK_*` pre-hook pattern is the early-skip mechanism.
There's also a 4.980 "interceptor" pattern:
`M_KOJO{R}_MESSAGE_MESSAGECHECK_PRI_GENERAL_K{N}(LOCAL, LOCALS)`
returning `拦截器未激活 = -1` when not handled.

**Skim-only sections** (deferred to Phase 6+):
- L487-1146: every category handler outside the COMMAND block. The
  shapes are similar (`CASE "X"` → `TRYCALLFORM M_KOJO{R}_X_K{N}_{N}`)
  but each has its own sub-dispatch quirks.
- L1190-1500: counter / image / palamcng / silence variants.

## State mutations

Reads `FLAG:口上文本設定`, `FLAG:情景文本設定`, `FLAG:70`
(time-stop), `FLAG:扮演`, `FLAG:口上色`.

Reads `CFLAG:TARGET:時間停止口上有`,
`CFLAG:TARGET:扮演口上有`, `CFLAG:TARGET:眠姦口上有`,
`CFLAG:TARGET:恶作剧`, `CFLAG:恶作剧`.

Reads `TEQUIP:TARGET:20` (V接触?) / `TEQUIP:TARGET:口球` /
`SELECTCOM`.

Writes `RESULTS`, `RESULT`, `KOJO_NAME`, `KOJO_VALID`,
`SKIP_MESSAGE`, `SKIP_KOJO`, `KOJO_RESULT`, `RESULTS_TEMP`,
`LOCAL`, `TARGET`, `OVERRIDE_TARGET`.

`RESULTS` is the kojo name returned by `KOJO_ACTIVE_INFO(TARGET)`
(used to build `M_KOJO{RESULTS}_...`).

## Dialogue triggers

This file IS the dispatcher. The pattern is:
```
TRYCALLFORM M_KOJO{KOJO_NAME}_CATEGORY_K{NO:TARGET}_{N}
```
or with `RESULTS`:
```
TRYCALLFORM M_KOJO{RESULTS}_EVENT_K{NO:TARGET}_{ARG:1}
```

Common template variables:
- `NO:TARGET` — character base number (1, 64, 93, 125, ...)
- `ARG:1` — event/com number
- `ARG:3..6` — extras
- `ARGS:1` / `ARGS:2` — string-version overrides

## Mod touchpoints

- mod-friendly: `CASE "CUSTOM_EVENT"` (L108) — the dedicated
  extension category. Mod-defined events should route through here
  with `ARGS:1` as a sub-key.
- mod-friendly: `MESSAGECHECK_*` pre-hooks — mod can register
  skip logic without replacing the dispatch.
- mod-friendly: interceptor pattern at L231-238 — `TRYCCALLFORM` /
  `CATCH` fallback allows a mod's kojo to fully override a category
  for one chara.
- mod-forbidden: do not modify the `CASE "COMMAND"` block (L198-267)
  directly. Adding a new train-command category is **not** done
  here — new commands live in `commands.json` and resolve through
  the existing COM / SCOM sub-dispatch.
- mod-forbidden: do not change the `RESULTS = KOJO_ACTIVE_INFO(TARGET)`
  contract. The kojo-name → file-template mapping is the loader's
  primary extension point; the upstream `M_KOJO{R}_...` convention
  is fixed.

## Cross-references for `kojos.json` and `event-messages.json`

`kojos.json` should encode these template parts:
- category names (the 40 `CASE` values above)
- sub-number conventions (PALAM 1-6, DIARY EXIST/BEFORE_CHECK/
  AFTER_CHECK/TEXT)
- `MESSAGECHECK_*` variants
- interceptor function name (`MESSAGECHECK_PRI_GENERAL`)

`event-messages.json` already enumerates 32 generic handler files
under `ERB/口上・メッセージ関連/EVENT_MESSAGE*` — these are the
common-fallback targets for unhandled cases.
