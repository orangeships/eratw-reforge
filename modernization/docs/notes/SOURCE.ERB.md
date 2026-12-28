# SOURCE.ERB — logic note

## Purpose

**Settlement (per-turn) — the most performance- and correctness-
critical file in the core.** Called by the engine after every train
command to compute the per-chara source deltas (快感 / 情愛 / 苦痛 /
etc.), apply talent multipliers, distribute EXP / PALAM / BASE
deltas, fire dialogue triggers, and (for the train end) trigger
post-source KOJO events.

## Entry points

- `@SOURCE_CHECK` — L1 — main per-turn settlement dispatcher
- `@SHOW_SOURCE` — L1306 — debug / source-print view
- `@OAZUKE(ARG)` — L1358 — `#FUNCTION` — checks if `TCVAR:20`
  matches an interrupted V/A sex position (41, 43, 44) and
  `SELECTCOM` is the continuation
- `@SEMEN_LEAK_GET_AMOUNT(CHARA, ITERATION, HOLE)` — L1378
- `@SEMEN_LEAK_END_OF_TURN()` — L1446
- `@IS_GAPPAGE_BLOCKED(ARG, HOLE)` — L1495

## Control flow

`@SOURCE_CHECK` is a **sequential** function, not a `SELECTCASE` on
source-id. The structure is:

1. **L62-100** (skim): `ADD_CHARA_WHO_TOUCHING_ACTOR` /
   `ADD_CHARA_WHO_INSERTED_IN` set `TEQUIP:50/51` to track who is
   touching/inserting whom. Downstream image/kojo code reads this.
2. **L255-272** (skim): 快感 loop (快C/快V/快A/快B/快M) — 5
   receiver-of-pleasure subroutines.
3. **L277-289** (skim): 与快 loop (与快C..与快M) — 5 "player also
   got pleasure" subroutines.
4. **L353-487**: main per-chara loop `FOR LOCAL, 0, CHARANUM`,
   calling `SOURCE_情愛(LOCAL)`, `SOURCE_性行動(LOCAL)`, `SOURCE_達成(LOCAL)`,
   ... — 23 source-dimension subroutines:
   - 情愛 / 性行動 / 達成 / 苦痛 / 恐怖 / 液体 / 欲情 / 恭順 /
     露出 / 屈従 / 歓楽 / 征服 / 受動 / 誘惑 / 侮辱 / 挑発 /
     奉仕 / 強要 / 加虐 / 不潔 / 鬱屈 / 逸脱 / 反感
5. **L467**: `SOURCE_EXTRA` — final talent multipliers.
6. **L471**: `睡眠深度減少` — sleep-depth decrement.
7. **L481**: walk all sources and clamp negatives to 0.
8. **L491-502**: same-command-execution halving (`連続実行`).
9. **L532**: `SOURCE_DOWNBASE` — post-processing pass.
10. **L536**: `EXP_GOT_CHECK` — distribute EXP gains.
11. **L768**: `SOURCE_ABLUP` — auto-ABL-UP check.
12. **L775 / 781 / 862**: KOJO triggers for tentacle-orgasm /
    slave-orgasm / player-orgasm.
13. **L844**: KOJO trigger for 挑逗.
14. **L547 / 549**: train-message + assistant kojo.

The `CASE` ladder on `体位保存` (L561, 584, 601, 615, 785, 801, 813,
829, 892, 908, 921, 937, 1135, 1154, 1173, 1186) dispatches
**image animations** (`PRINT_IMAGE_ANIMATION_正常位` /
`後背位`), NOT source-ids. The `CASE` values (1, 2, 3, 4, 5, 8)
are pose ids.

`@SHOW_SOURCE` (L1310-1355) is the **canonical source-id list**.
Reading this function gives the order and naming of all source
dimensions, which any `SOURCE.json` mapping will need to mirror.
Order: 快C(0), 快V(1), 快A(2), 快B(3), 快M(4), 情愛(5), 性行動(6),
達成(7), 苦痛(8), 恐怖(9), 液体(10), 欲情(11), 恭順(12), 露出(13),
屈従(14), 歓楽(15), 征服(16), 強要(17), 受動(18), 不潔(19), 鬱屈(20),
逸脱(21), 反感(22). Plus `与快*` (receiver-of-pleasure from player)
at indices called via `SOURCE_与快{C,V,A,B,M}` in a separate loop
(L277-289).

`@SEMEN_LEAK_GET_AMOUNT` (L1378) has a `SELECTCASE ITERATION` on
"PASSIVE" vs "PULLOUT" (L1396, 1414) — computes leak amounts
based on `EX:精液残量`, `TCVAR:V精液漏出量` / `A精液漏出量`.
`@SEMEN_LEAK_END_OF_TURN` detects pullout by comparing current
`TEQUIP:体位/膣2/アナル2/接触部位` vs `体位2`.

**Skim-only sections** (deferred to Phase 5+ when a specific
`SOURCE_xxx` subroutine is being ported):
- L561-1186: image-animation `CASE` ladder (UI concern, not
  settlement)
- L1200-1305: post-train cleanup (L1200-1305)
- L1358-1513: helper functions (`OAZUKE`, leak helpers, gap-check)

## State mutations

Reads/writes all 7 closed namespaces. Highlights (full enumeration
in source — this is the punch list, not exhaustive):

| namespace | field | mutation type |
|-----------|-------|---------------|
| SOURCE | (all 23 dims) | write (per-chara) |
| CUP | (per-source) | write |
| DOWNBASE | (per-source) | write |
| UP | (per-source) | write |
| PALAM | (per-source) | write |
| BASE | 体力, 気力, 勃起, 酒気 | write |
| EX | 20-24, 精液残量, Ｖ絶頂, Ａ絶頂 (and MASTER equivalents) | write |
| TCVAR | (full reset on entry), 射精槽増加量, 烂酔奸バレ, 料理評価値, V/A精液漏出量, 口上出力用射精部位, 外に出すから, ピル, 挑逗モード (TCVAR:50 bits), 缩略显示, SEEN_NOW, 20 (= action id), 睡眠深度, 睡眠薬強度, 强行 | read/write |
| CFLAG | 跳蛋挿入/跳蛋A挿入, 勃起度, 同室, うふふ, 诶嘿嘿, 恶作剧, 睡眠, 现在位置, 出禁, 好感度, V漏出阻止, A漏出阻止 | read/write |
| TEQUIP | 体位, 体位2, 50/51, V性交/A性交, 116/117, 106/107, V/A/P接触部位, 挑逗モード, 吸乳头, 揉胸, 継続接吻, バイブ/アナルバイブ/アナルビーズ, 膣2/アナル2 | read/write |
| TALENT | 処女, 恋慕, 思慕, 貞操, 淫乱 | read |
| EQUIP | 下半身内衣1/2 | read |
| EXP | V経験, A経験, 睡眠姦経験 | write |
| TFLAG | 2 (処女喪失), 接吻マーク, 绷帯, 50, 151, 193, 前回の指令結果, TRAIN_MESSAGE_CALLED, SKIPASSIKOJO, 泡風呂, 1 (bit 0 = condom) | read/write |
| FLAG | 70 (time-stop), 挿入アニメ过滤器, 画像表示, 挿絵表示, ABLUP省略, 魔法强度, 扮演 | read/write |

## Dialogue triggers

- L46: `KOJO_MESSAGE_SEND("COM", 4, TARGET, SELECTCOM - 270)` —
  fires for `SELECTCOM` in 270-299 range.
- L147: `KOJO_MESSAGE_SEND("EXTRASOURCE", SELECTCOM, TARGET)` —
  kojo can add more SOURCE after COM runs.
- L151: `KOJO_MESSAGE_SEND("EVENT", 10, TARGET, 3, 8)` — OAZUKE.
- L547: `KOJO_MESSAGE_SEND("COMMAND", -1, TARGET, -1, -1)` —
  train-message.
- L549: `SEND_ASSISTANT_KOJO`.
- L775: `KOJO_MESSAGE_SEND("PALAM", 5, ...)` — tentacle-orgasm.
- L781: `KOJO_MESSAGE_SEND("PALAM", 2, ...)` — slave-orgasm.
- L844: `KOJO_MESSAGE_SEND("PALAM", 6, ...)` — 挑逗.
- L862: `KOJO_MESSAGE_SEND("PALAM", 1, ...)` — player-orgasm.

## Mod touchpoints

- mod-friendly: `SOURCE_EXTRA` (L467) — post-processing pass; mod
  can append new talent multipliers here.
- mod-friendly: `SOURCE_ABLUP` (L768) — auto-ABL-UP check; mod
  can add custom ABL logic.
- mod-forbidden: do not bypass the per-source `SOURCE_xxx(LOCAL)`
  subroutines. The source-id → subroutine mapping is the engine's
  primary extension point; wrapping or replacing it would break
  every command.
- mod-forbidden: do not insert mutations to `BASE:体力/気力` or
  `EX:20-24` outside of `SOURCE_DOWNBASE` (L532). These are
  end-of-settlement canonicalization points; earlier mutation
  would be overwritten.
