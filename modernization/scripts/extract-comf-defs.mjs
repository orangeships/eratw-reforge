/**
 * Phase 7 — COMF coefficient extractor v2.
 *
 * Uses a two-pass regex approach: first find structural boundaries, then
 * extract coefficients from the combined 通常 arm text:
 *   SELECTCASE CASE 0 body  +  everything after ENDSELECT (shared settlement code).
 *
 * For commands with FLAG:70 時間停止 guard, the 通常 arm is the ELSE branch
 * of that guard + post-SELECTCASE code.
 */

import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const PROJECT_ROOT = join(__dirname, "..", "..");
const ERB_DIR = join(PROJECT_ROOT, "eratw-sub-modding-main", "ERB", "コマンド関連", "COMF", "日常系");

function readErbText(path) {
  const raw = readFileSync(path);
  if (raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) return raw.toString("utf8").slice(1);
  return raw.toString("utf8");
}

function normExpr(expr) {
  // Convert ERB arithmetic to a compact form for display
  return expr.trim()
    .replace(/CFLAG\s*:\s*2/g, "好感度")
    .replace(/\s+/g, "");
}

/**
 * Extract the text that executes for the 通常 arm.
 * Strategy: find CASE 0 body + everything between ENDSELECT and the next @COM/end.
 * If a FLAG:70 time-stop guard exists, take the ELSE branch instead of CASE 0.
 */
function getNormalArm(text) {
  const lines = text.split("\n");
  let case0Start = -1, case0End = -1;
  let selectEnd = -1;
  let inSelect = false;

  // Pattern A: SELECTCASE TFLAG:192 — most commands (302, 307, 308, 335, etc.)
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.match(/SELECTCASE\s+TFLAG\s*:\s*192/)) {
      selectEnd = -1; // will be set in inner loop
      // Only look for CASE 0 within this SELECTCASE block
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].match(/^\s*CASE\s+0\b/)) {
          case0Start = j + 1;
        }
        if (case0Start > 0 && case0End < 0 && lines[j].match(/^\s*(CASE\s+[-1]|ENDSELECT)/)) {
          case0End = j;
        }
        if (lines[j].match(/^\s*ENDSELECT/)) {
          selectEnd = j;
          break; // done with this SELECTCASE
        }
      }
      break; // stop outer loop after processing TFLAG:192 block
    }
  }

  // Pattern B: IF FLAG:70 時間停止 guard — 313, 314, 315
  // The 通常 arm is the SECOND ELSE (first ELSE closes inner IF in time-stop arm).
  if (case0Start < 0) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes("FLAG:70") && lines[i].includes("344")) {
        // Collect ALL ELSE positions after this line
        const elsePositions = [];
        for (let j = i + 1; j < lines.length; j++) {
          if (lines[j].match(/^\s*ELSE\b/) && !lines[j].match(/ELSEIF/)) {
            elsePositions.push(j);
          }
          if (lines[j].match(/^@COM/) || j > i + 150) break;
        }
        // Take the SECOND ELSE as the 通常 arm entry
        // (first ELSE closes an inner IF inside the time-stop arm)
        if (elsePositions.length >= 2) {
          const normalElse = elsePositions[1]; // second ELSE
          // Find matching ENDIF (skip inner IF/ENDIF/SELECTCASE pairs)
          let depth = 0;
          for (let k = normalElse + 1; k < lines.length; k++) {
            if (lines[k].match(/^\s*(IF\b|SELECTCASE)/)) depth++;
            if (lines[k].match(/^\s*ENDIF\b/)) {
              if (depth === 0) {
                case0Start = normalElse + 1;
                case0End = k;
                break;
              }
              depth--;
            }
            if (lines[k].match(/^\s*ENDSELECT/)) depth--;
          }
        }
        break;
      }
    }
  }

  // Pattern C: FLAG:70 guard WITHOUT ELSE — 306, 310
  // The 通常 arm is everything after the ENDIF that closes the guard.
  if (case0Start < 0) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes("FLAG:70") && lines[i].includes("344")) {
        let depth = 0;
        for (let k = i + 1; k < lines.length; k++) {
          if (lines[k].match(/^\s*(IF\b|SELECTCASE)/)) depth++;
          if (lines[k].match(/^\s*ENDIF\b/)) {
            if (depth === 0) {
              case0Start = k + 1;
              for (let e = case0Start; e < lines.length; e++) {
                if (lines[e].match(/^@COM\d+\s/)) { case0End = e; break; }
              }
              if (case0End < 0) case0End = lines.length;
              break;
            }
            depth--;
          }
          if (lines[k].match(/^\s*ENDSELECT/)) depth--;
        }
        break;
      }
    }
  }

  // CASE 0 body
  let case0Body = "";
  if (case0Start > 0 && case0End > case0Start) {
    case0Body = lines.slice(case0Start, case0End).join("\n");
  }

  // Everything after ENDSELECT until next @COM or EOF (shared settlement code).
  // Only stop at @COM<N> (main function header), not @COM<N>_<suffix> (sub-functions).
  let postSelect = "";
  if (selectEnd > 0) {
    for (let i = selectEnd + 1; i < lines.length; i++) {
      if (lines[i].match(/^@COM\d+\s/)) break;  // main function header only
      postSelect += lines[i] + "\n";
    }
  }

  return { case0Body, postSelect };
}

function extractOne(filePath) {
  const name = basename(filePath, ".ERB");
  const match = name.match(/^COMF(\d+)/);
  if (!match) return null;
  const commandNo = Number(match[1]);
  const raw = readErbText(filePath);
  const { case0Body, postSelect } = getNormalArm(raw);
  const full = case0Body + "\n" + postSelect;

  // ── Time cost ──
  const timeM = full.match(/TIME\s*\+=\s*(\d+)/);
  const timeCost = timeM ? Number(timeM[1]) : 10;

  // ── Outcome roll ──
  const randM = full.match(/RAND\s*:\s*(\d+)/);
  const maxRoll = randM ? Number(randM[1]) : null;
  const greatM = full.match(/LOCAL:2\s*=\s*(\d+)/);
  const greatCutoff = greatM ? Number(greatM[1]) : null;
  const failM = full.match(/LOCAL:1\s*=\s*(\d+)/);
  const failCutoff = failM ? Number(failM[1]) : null;

  // ── Fixed SOURCE bases ──
  const sourceBases = {};
  const baseRe = /^\s*SOURCE\s*:\s*([^\s:]+)\s*=\s*(\d+)/gm;
  let m;
  while ((m = baseRe.exec(full)) !== null) {
    sourceBases[m[1]] = Number(m[2]);
  }

  // ── SOURCE formulas (ABL brackets, CFLAG brackets) ──
  const sourceFormulas = [];
  const formRe = /SOURCE\s*:\s*([^\s:]+)\s*\+=\s*(.+)/g;
  while ((m = formRe.exec(full)) !== null) {
    sourceFormulas.push({ source: m[1], expr: normExpr(m[2]) });
  }

  // ── SOURCE clamps ──
  const clamps = [];
  const clampRe = /(?:SIF\s+)?SOURCE\s*:\s*([^\s:]+)\s*(<|<=)\s*(\d+)/g;
  while ((m = clampRe.exec(full)) !== null) {
    clamps.push({ source: m[1], op: m[2], value: Number(m[3]) });
  }

  // ── Outcome multipliers (TIMES under TFLAG:193) ──
  const outcomeMul = {};
  // Match TIMES blocks: TIMES SOURCE:x , k
  // They appear in IF/ELSEIF blocks keyed on TFLAG:193 or outcome
  const timesRe = /TIMES\s+SOURCE\s*:\s*([^\s:]+)\s*,\s*([\d.]+)/g;
  while ((m = timesRe.exec(full)) !== null) {
    outcomeMul[m[1]] = Number(m[2]);
  }

  // ── DOWNBASE ──
  const downbase = {};
  const dbRe = /DOWNBASE\s*:\s*(?:MASTER\s*:)?\s*(\S+)\s*\+=\s*(\d+)/g;
  while ((m = dbRe.exec(full)) !== null) {
    const name = m[1]; // 体力, 気力, etc.
    const val = Number(m[2]);
    downbase[name] = (downbase[name] || 0) + val;
  }

  // ── TEQUIP ──
  const tequip = [];
  const lines = full.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].includes("TEQUIP")) continue;
    const cond = lines[i].trim();
    const eff = {};
    for (let j = i + 1; j < Math.min(i + 8, lines.length); j++) {
      const ts = lines[j].match(/TIMES\s+SOURCE\s*:\s*([^\s:]+)\s*,\s*([\d.]+)/);
      if (ts) eff[ts[1]] = Number(ts[2]);
      else if (lines[j].match(/ENDIF|ELSEIF|ELSE\b/)) break;
    }
    if (Object.keys(eff).length > 0) tequip.push({ condition: cond, sources: eff });
  }

  // ── TFLAG:97 favor bias ──
  const favorBiasLines = [];
  let inBias = false;
  for (const line of lines) {
    if (line.includes("TFLAG:97")) inBias = true;
    if (inBias) {
      favorBiasLines.push(line.trim());
      if (line.match(/^\s*ENDIF/)) inBias = false;
    }
  }

  // ── EXP grants ──
  const expGrants = [];
  const expRe = /EXP\s*:\s*\w+\s*:\s*(\S+)\s*\+\+/g;
  while ((m = expRe.exec(full)) !== null) {
    expGrants.push(m[1]);
  }

  // ── TCVAR markers ──
  const tcvarMarkers = [];
  const tcvRe = /TCVAR\s*:\s*(?:TARGET\s*:)?\s*(\S+)\s*=\s*1440\s*\*\s*\w+\s*\+\s*\w+/g;
  while ((m = tcvRe.exec(full)) !== null) {
    tcvarMarkers.push(m[1]);
  }

  return {
    commandNo,
    label: name.replace(/^COMF\d+\s*/, ""),
    file: basename(filePath),
    timeCost,
    hasRand: maxRoll !== null,
    maxRoll: maxRoll || 100,
    greatCutoff,
    failCutoff,
    sourceBases,
    sourceFormulas,
    clamps,
    outcomeMul,
    downbase,
    tequip,
    favorBiasLines,
    expGrants,
    tcvarMarkers,
  };
}

// ── CLI ───────────────────────────────────────────────

const args = process.argv.slice(2);
const allFlag = args.includes("--all");
const cmdArg = args.find(a => a.startsWith("--command="));

let targets = [];
if (cmdArg) {
  targets = cmdArg.replace("--command=", "").split(",").map(Number);
}

const files = readdirSync(ERB_DIR).filter(f => f.startsWith("COMF") && f.endsWith(".ERB"));

const results = [];
for (const f of files) {
  const no = Number(f.match(/^COMF(\d+)/)?.[1]);
  if (!no) continue;
  if (!allFlag && targets.length > 0 && !targets.includes(no)) continue;
  if (!allFlag && targets.length === 0) {
    // Default: validate against the 7 known-ported commands
    if (![302, 307, 308, 313, 314, 315, 335].includes(no)) continue;
  }
  const r = extractOne(join(ERB_DIR, f));
  if (r) results.push(r);
}

results.sort((a, b) => a.commandNo - b.commandNo);

const outPath = join(PROJECT_ROOT, "modernization", "out", "comf-defs-draft.json");
writeFileSync(outPath, JSON.stringify(results, null, 2), "utf8");
console.log(`Extracted ${results.length} commands → ${outPath}`);
for (const r of results) {
  const nSrc = Object.keys(r.sourceBases).length;
  const nForm = r.sourceFormulas.length;
  const nDb = Object.keys(r.downbase).length;
  const nTq = r.tequip.length;
  const hasRand = r.hasRand ? `RAND:${r.maxRoll}` : "noRAND";
  console.log(`  COMF${r.commandNo} ${r.label}: ${nSrc} bases + ${nForm} formulas, ${nDb} downbase, ${nTq} tequip, ${hasRand}`);
}
