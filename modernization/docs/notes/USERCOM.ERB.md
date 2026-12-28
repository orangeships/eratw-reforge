# USERCOM.ERB — logic note

## Purpose

**Main command dispatcher.** Called when the player issues any
command from the UI. A single `@USERCOM` function with a giant
`IF`/`ELSEIF` ladder on `RESULT` (the command id) routes each
command to its handler — most commands dispatch by direct number,
some by range, and a handful are special-cased (催眠, debug, 999
end-of-session, etc.).

This is **the** hot path. Every command in `commands.json`
(commandNo 0–826, 830, 850, 901, 921–924, 950, 990–999, 3000–3107,
3999, 10000+, 11500+, plus the target-pick range 1001–1001+CHARANUM)
flows through this file.

## Entry points

- `@USERCOM` — L8 — main command dispatcher
- `@TARGET_CHANGE` — L758 — target-pick handler
- `@SHOW_EQUIP` — L780 — stub (just `WAIT`)
- `@SUC_FAIL(条件最大値, 成功値, 大成功補正値)` — L792 — success-roll helper
- `@SOMATOMETRY(ARG)` — L837 — body-measurement sub

## Control flow

`@USERCOM` is a single sequential `IF`/`ELSEIF` ladder on `RESULT`:

1. **L21-31**: pre-dispatch hooks — `Add_Custom_USERCOM`, then
   `KOJO_CHECK(TARGET, "COM_BLOCKED", , LOCAL)` which can short-
   circuit the command.
2. **L37-40**: special-cases — `RESULT == 666` → `催眠発動`;
   `RESULT == 900` → `event_sex_tattoo_manage`.
3. **L42-145**: standard commands `RESULT 0..799` — sets
   `SELECTCOM = RESULT`, `TFLAG:3 = SELECTCOM`, runs the
   pregnancy-prevention guard, calls `GLOBAL_COMABLE2(SELECTCOM)`,
   then `TRYCALLFORM COM_ABLE{SELECTCOM}` and
   `TRYCALLFORM CAN_COM{SELECTCOM}(1)` (deny on RESULT==0), runs
   the `时停能力者预处理` patch, then `DOTRAIN 999`.
4. **L147-746**: range-based handlers (selected highlights):
   - 800 = equip
   - 801 = stain view
   - 802 = target change
   - 803-805 = status views
   - 815 = carry
   - 826 = 挑逗モード toggle
   - 830 = heavy prank
   - 850 = escape
   - 901 = touch info
   - 990/992 = date
   - 999 = end-of-session (overloaded: time-stop / 诶嘿嘿 / 恶作剧 / 陪睡 / date)
   - 3000-3107 = UI display toggles
   - 3999 = XRay
   - 10000/10001 = save/load
   - 921-924 = Double_Play (2x oral/tits/fem/intercrural)
   - 11500-11502 = urban legend / 告白之神 / 射影机
   - 1001-1001+CHARANUM = target-pick UI encoding (TFLAG:104)
   - 4001+ = stalk target
   - 5000+ = TCVAR:射精我慢 ++
   - -1000..-1 = custom options (dispatches to `COM_OPTION(ABS(RESULT))`)

The order of `ELSEIF` matters at L535-642 where 999 handles five
different "end of session" modes — time-stop first, then 诶嘿嘿,
恶作剧, 陪睡, date.

`DOTRAIN 999` (the engine-level "run a command" call) is used at
L145 (normal path), L316 (escape), L558 (诶嘿嘿→end), etc.

## State mutations

Heavy. Highlights:

| namespace | field | mutation type |
|-----------|-------|---------------|
| (any chara) | `SELECTCOM` | write (L48) |
| TFLAG | 3 (= `SELECTCOM`) | write |
| TFLAG | 50, 104, 192, 193, `Info表示中`, `運搬`, `USERCOM非表示`, `PALAM非表示`, `Status非表示`, `LOOK非表示` | write |
| FLAG | 70 (time-stop), 催眠強度, 家事過濾器, 推倒, 画像表示, 挿絵表示, 画像表示設定, 画像表示位置, 画像枠表示, 立絵種類, 巨乳差分表示, 多尺寸, XRay_show, 瞬間移動, 自室施錠, 自機立絵表示 | read/write |
| CFLAG | MASTER:约会中, MASTER:同行, TARGET:约会中, TARGET:同行, TARGET:現在位置 (ENTRANCE), MASTER:現在位置, MASTER:初期位置, TARGET:初期位置, 败犬, 不净, 通用拟声词, 自動喘息, TARGET:ABS(RESULT) (grope toggle bits), TARGET:差し替え適用, allowKojoCom, TARGET:恶作剧, MASTER:恶作剧, TARGET:身体測定 | read/write |
| TEQUIP | TARGET:上半身内衣１, MASTER:上半身内衣１, TARGET:上半身着衣状況, TARGET:上半身裸露状態, 挑逗モード, 上半身裸露状態 | read/write |
| TCVAR | TARGET:烂醉, BASE:TARGET:酒気, (RESULT-5000):射精我慢, MASTER:要去了 | read/write |
| EX | 20, 21, 22, 23, 24 | read/write |
| TALENT | TARGET:妊娠, MASTER:集合, LOCAL:貞操, TARGET:恋慕/思慕/愛欲/淫乱 | read |
| EQUIP | (inner/outer) | read |

## Dialogue triggers

- L28: `KOJO_CHECK(TARGET, "COM_BLOCKED", , LOCAL)` — pre-dispatch
  hook; a chara-specific kojo can short-circuit the command.
- L565, L573, L616: `KOJO_MESSAGE_SEND("EVENT", 15, ...)` (诶嘿嘿
  end) and `EVENT 16` (陪睡 end). Resolves to
  `M_KOJO{R}_EVENT_K{N}_15` and `_16` respectively.

## Mod touchpoints

- mod-friendly: `Add_Custom_USERCOM` (L21) — the first hook in
  `@USERCOM`; mod-defined custom commands can route through here.
- mod-friendly: `RESULT == 900` (L37) — `event_sex_tattoo_manage`
  is itself a mod-added command; shows the convention for slotting
  new commands into the ladder.
- mod-forbidden: do not insert new branches **before** the standard
  `RESULT 0..799` block (L42). Doing so would change the call
  ordering of `COM_ABLE` / `CAN_COM` and break the existing
  failure-deny mechanism.
- mod-forbidden: do not modify the order of `ELSEIF RESULT == 999`
  branches (L535-642). The five end-of-session modes are
  intentionally ordered.
