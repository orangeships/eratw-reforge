# Golden-trace differential oracle (A-track)

Turns "play eraTW → spot a bug → describe it in prose → Claude re-reads the ERB"
into "play eraTW → dump state → send one file → automated field-by-field diff".

The oracle compares a **GoldenState** (a snapshot of the *real* eraTW game state,
captured from a running Emuera) against the modern TS runtime's `GameState`.
Every mismatch is a located, automatic `Divergence` — no ERB hand-reading.

## Autonomous personal-kojo batch Oracle (preferred for migration)

For personal-kojo migration, use `runKojoBatchOracle` rather than the manual
trace workflow below. It builds a disposable project under `.tmp-tools`, runs
the real upstream `KOJO_MESSAGE_SEND` dispatcher for an explicit fixture
batch, captures text/return/watched effects/RNG provenance, and closes Emuera
without any debug-menu input. It never writes to the upstream project.

Reusable pieces:

| file | role |
|------|------|
| `kojo-batch-protocol.ts` | typed fixture/result protocol with strict validation |
| `kojo-batch-erb.ts` | generates the temporary autonomous `TITLE.ERB` |
| `run-kojo-batch-oracle.ts` | isolated-project sync, launch, capture, and exact-path cleanup |
| `kojo-migration-diff.ts` | compares text, dispatcher return, watched effects, and diagnostics |
| `fixture-plan.ts` | inventories non-random source predicates for fixture planning |

The first complete pilot is K10 variant `1`, COM300:

```powershell
cd web
pnpm.cmd run run-suika-momo-batch-oracle
```

Its generated report is
`modernization/out/suika-momo.com300.batch-oracle.json`; the method and verified
scope are recorded in
`modernization/docs/KOJO-SUIKA-MOMO-ORACLE-PILOT-2026-07-21.md`.

The manual recorder documented below still serves a different purpose: it
captures a normal gameplay command together with the surrounding settlement
pipeline. It is no longer required for an isolated personal-kojo migration
fixture.

## Files

| file | side | role |
|------|------|------|
| `golden-state.ts` | TS | `GoldenState` schema + `diffGoldenState(golden, game)` (pure) |
| `load-golden.ts`  | TS | `parseDump(text)` — parse one dump into a `GoldenState` |
| `trace.ts`        | TS | `parseTrace` (multi-step) + `goldenToGameState`/`gameStateToGolden` bridges |
| `replay.ts`       | TS | `replayAndDiff(steps, deps)` — replay the chain, diff each step |
| `dump-state.erb`  | ERB tool | `@DUMP_STATE` (snapshot → text9901.sav) + `@DUMP_STATE_TO_STR` (shared dump core) |
| `trace-state.erb` | ERB tool | `@EVENTCOMEND` recorder + `@TRACE_START`/`@TRACE_STOP` (→ text9902.sav) |
| `oracle-vars.erb` | ERH header | `G_ORACLE_REC/SEQ/BUF` GLOBAL vars (auto-loaded before ERB) |
| `oracle.test.ts`  | TS | diff + parseDump unit tests |
| `trace.test.ts`   | TS | parseTrace + bridges + replay round-trip tests |

The ERB tools are additive + read-only w.r.t. game state (they read vars,
write one text file). `DEBUG.ERB` gains three buttons (9901/9902/9903) — the
only upstream edit, and it's purely additive (new `ELSEIF` branches). Nothing
in `USERCOM.ERB` / `EVENTCOMEND.ERB` is touched: the recorder hooks via
eraTW's "run every `@EVENTCOMEND`" extension pattern.

### Scope + filename (build-dependent, verify on first run)

- **Scope.** By default `@DUMP_STATE_TO_STR` dumps only **MASTER(0) + TARGET**
  — the two characters a command actually mutates. Dumping all 168 registered
  charas iterates CFLAG(10000) + TALENT(1000) + TCVAR(1000) per chara →
  millions of empty iterations → Emuera's "possible infinite loop" warning
  (~15s). Master+target covers ~95% of command diffs (the other 167 charas
  don't change between commands, so they'd diff to zero anyway). Set
  `G_ORACLE_DUMP_ALL = 1` in `oracle-vars.ERH` for a full snapshot when you
  specifically need to verify NPC drift (`@BASE自然変動`).
- **Baseline scope.** `G_ORACLE_FULL_BASELINE = 1` (default ON) makes the
  trace's seq-0 baseline dump **all 168 charas once** at `TRACE_START`, so the
  replay seed holds every NPC regardless of which TARGET was focused when you
  hit `9902`. This is the fix for the "chara missing" false divergences you
  see when you start recording with TARGET=A then run commands on TARGET=B.
  Cost: one ~5s one-off at start; command steps stay master+target (fast).
  Turn OFF (`= 0`) only if the 5s wait bothers you and you always pre-select
  the target before recording.
- **Filename.** Each `9903` (結束录像) writes a **NEW** file
  `txt<G_ORACLE_FILE_NO>.txt`, where `G_ORACLE_FILE_NO` auto-increments
  9910 → 9911 → … → 9999 → wraps to 9910. Recordings never overwrite each
  other. (`G_ORACLE_FILE_NO` initializes to 9910 on first use.) The one-shot
  `9901` snapshot still writes `txt9901.txt`. Build-dependent naming note:
  `text<n>.sav` (some builds) vs `txt<n>.txt` (eraTW 画蛇添足版 / EMv18).
  The TS parser doesn't care about the name — just send the file contents.

## Workflow

Two modes: a one-shot **snapshot** (`dump-state.erb`, button 9901) and a
**record/replay trace** (`trace-state.erb`, buttons 9902/9903). The trace mode
is the strong oracle — it captures the after-state of *every* command in a
play session, so the harness can replay the same chain in the TS runtime and
diff each step.

### Install

Copy both ERB tools into the eratw DLC tree (DLC is mod-tier, so the
`coverage-erb-functions` test excludes them from the core manifest — they're
tools, not upstream functions; Emuera still loads them recursively):

```
eratw-sub-modding-main/ERB/DLC/ORACLE/dump-state.ERB
eratw-sub-modding-main/ERB/DLC/ORACLE/trace-state.ERB
eratw-sub-modding-main/ERB/DLC/ORACLE/oracle-vars.ERH
```

`oracle-vars.ERH` declares the recording state (`G_ORACLE_REC/SEQ/BUF`) as
`GLOBAL` vars. Emuera auto-loads every `*.ERH` under `ERB/` before any `*.ERB`,
so `trace-state.ERB` just uses them — no `#INCLUDE`. (`#DIM GLOBAL` is only
legal in an ERH header, not in an ERB function body.)

`DEBUG.ERB` (already in `ERB/DLC/`) gets three new buttons — 9901/9902/9903 —
that `CALL DUMP_STATE` / `TRACE_START` / `TRACE_STOP`.

### Trigger

The 幻想乡之主 debug menu is the entry point:

1. Enable「幻想乡之主」in the options (sets the `DEBUGGER` flag).
2. In-game, type `777` → enters `@DEBUG_MODE` (`USERCOM.ERB:73`:
   `DEBUGGER && RESULT==777`).
3. Press the oracle button:
   - `9901` — one-shot snapshot → `text9901.sav`
   - `9902` — **start recording**
   - `9903` — **stop recording** → `text9902.sav`

### Record a trace (the strong oracle)

1. `777` → `9902` (start). A baseline snapshot is captured immediately (all
   168 charas when `G_ORACLE_FULL_BASELINE`, ~5s one-off).
2. Play normally — every command's post-settlement state is auto-appended
   (via the `@EVENTCOMEND` hook in `trace-state.ERB`; eraTW runs every
   `@EVENTCOMEND` definition, so this needs no edit to `USERCOM.ERB`).
3. `777` → `9903` (stop). A NEW `txt9910.txt` (then 9911, 9912, …) is
   written — each recording is its own file, never overwriting a prior one.
4. Send the newest `txt99xx.txt` to the harness.

### Diff

`parseTrace(fileText)` → `TraceStep[]` (one per command, each with a
`GoldenState` after-state). `replayAndDiff(steps, deps)` seeds a modern
`GameState` from the baseline, replays each `step.commandNo` via
`applyIntent`, and `diffGoldenState`s the result vs the golden after-state.
Every mismatch is a located `Divergence` — no ERB hand-reading.

### One-shot snapshot (quick check)

`777` → `9901` writes a single `text9901.sav`. Use `parseDump` +
`diffGoldenState` directly (no replay). Handy for "is the state right at this
moment" checks; the trace mode is strictly stronger for command-level bugs.

## Dump format (single line — no newlines)

Records separated by `#`, fields by `|`:

```
META|eraVer=..|label=..   TIME|<n>   DAY|<n>   MONEY|<n>
C|<charaNum>              (0 = master; opens a character block)
<NS>|<id>|<value>         (BASE/MAXBASE/ABL/TALENT/EXP/CFLAG/TCVAR/PALAM/
                           MARK/EX/EQUIP — non-zero entries only)
```

## ⚠ Verify these in Emuera before trusting a dump

The TS side is fully unit-tested. The ERB tool uses confirmed primitives
(`CHARANUM`, `NO:c`, `VARSIZE`, per-namespace `VAR:c:i` loops) but a few points
depend on your Emuera build — they're flagged `[V1]`..`[V4]` in `dump-state.erb`:

- **[V1] `SAVETEXT` signature** — assumed `SAVETEXT <string>, <fileNo>` →
  `text<fileNo>.sav`. If nothing is written, check the config option
  *"Usable extension in LOADTEXT and SAVETEXT"* and the exact arg order.
- **[V2] Single-string length** — the whole dump is one string in one
  `SAVETEXT`. If a ~30-chara dump is truncated, split per chara (one `SAVETEXT`
  each) and concatenate the files before parsing.
- **[V3] Character index** — `BASE:C:i` uses `C` = register index
  `0..CHARANUM-1`; `NO:C` = its charaNum. Verify the player is `NO==0`.
- **[V4] `GAMEBASE_VERSION`** — cosmetic label only; hand-edit `META` if wrong.

## Known limitation (one-directional)

The dump emits only non-zero values, so the diff catches **"we're missing or
wrong on a value eraTW has"** but not **"we hold a spurious value eraTW zeroed"**
(that value simply isn't in the golden set). Good enough to catch the large
classes of porting bugs; full bidirectional diff would need the dump to emit
zeros too.
