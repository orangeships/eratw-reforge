/**
 * build-flag-xref.mjs — 变量交叉引用表生成器 (Task 1: 引用表)
 *
 * 任务背景: 命令体 (@COMxx) 的语义是局部的、读得懂的；但 eraTW 几百个 flag
 * (CFLAG/FLAG/TFLAG/TCVAR/BASE/ABL/...) 的语义是"涌现的"——散落在上百个 ERB
 * 文件的所有读写点的总和。这张图没有现成的：原作者靠记忆维护。我们漏掉
 * EVENTCOMEND2 的勃起度2 同步，正是因为没有这张图。
 *
 * 这个脚本机械地扫描所有 ERB，对每个变量引用判定 读/写，按 (namespace, id)
 * 聚合，输出：
 *   - out/flag-xref.json   结构化全量表 (机器可查)
 *   - out/flag-xref.md     人类可读摘要 (高频/隐藏钩子一目了然)
 *
 * 设计原则 (见对话记录):
 *   A. 这是"静态读写表"——客观、机械、不会骗人 (补手写 system-map 的盲区)。
 *      它回答"CFLAG[X] 被谁碰"，不回答"X=1000 代表什么"(那是语义层 B，由
 *      oracle 录像增量驱动，单独记录)。
 *   - 复用 importer 的 ERB 遍历约定 (递归 + 排除 口上/ORACLE 这种 mod/noise 目录)。
 *   - als 是带 BOM 的 UTF-8 (flags.json 的乱码是 importer 编码 bug，这里直接
 *     用 UTF-8 读 als，绕开它)。
 *   - 名字常量 (CFLAG:勃起度２) 经反向 als 表归一到数字 id，与 CFLAG:285 合并。
 *
 * 运行: node modernization/scripts/build-flag-xref.mjs
 */
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, "../..");
const ERB_DIR = path.join(REPO, "eratw-sub-modding-main", "ERB");
const CSV_DIR = path.join(REPO, "eratw-sub-modding-main", "CSV");
const OUT_DIR = path.join(REPO, "modernization", "out");

// ERB 家族扩展名。
const ERB_EXTS = new Set([".erb", ".erh", ".erhex"]);
// 排除目录: 口上是文本不是逻辑 (体量巨大且无 flag 写)，ORACLE 是我们自己的工具。
const EXCLUDE_DIRS = new Set(["口上・メッセージ関連", "ORACLE"]);

// 我们关心的变量命名空间 (来自 flags.json 的 19 个 als + 几个常见标量)。
const NAMESPACES = [
  "CFLAG", "FLAG", "TFLAG", "TCVAR", "BASE", "MAXBASE", "DOWNBASE", "ABL",
  "TALENT", "EXP", "MARK", "PALAM", "SOURCE", "JUEL", "GOTJUEL", "EX", "NOWEX",
  "EQUIP", "TEQUIP", "STAIN", "CSTR", "ITEM", "DAY", "TIME", "MONEY",
];
// als 文件名 → namespace。用于把 id 解析成标签 / 名字反查 id。
const ALS_FOR = {
  CFLAG: "CFLAG.als", FLAG: "FLAG.als", TFLAG: "TFLAG.als", TCVAR: "TCVAR.als",
  BASE: "Base.als", MAXBASE: "Base.als", DOWNBASE: "Base.als", ABL: "Abl.als",
  TALENT: "Talent.als", EXP: "exp.als", MARK: "Mark.als", PALAM: "Palam.als",
  SOURCE: "source.als", JUEL: "Juel.als", EX: "ex.als", NOWEX: "ex.als",
  EQUIP: "Equip.als", TEQUIP: "Tequip.als", STAIN: "Stain.als", CSTR: "CSTR.als",
  ITEM: "Item.als", DAY: "DAY.als",
};

// 写操作: 这些关键字打头的行，其后第一个变量引用是被写的目标。
const WRITE_KEYWORDS = [
  "SETBIT", "CLEARBIT", "INVERTBIT", "DOWNBASE", "UPBASE", "ADDBASE",
  "TIMES", "SET", "RESET", "SWAP", "VARSET", "RESETDATA",
];
// 角色限定前缀 (出现在 NS 和 id 之间)。正则已消费，这里留作纯数字索引兜底。
const CHARA_PREFIX = new Set(["MASTER", "TARGET", "PLAYER", "ASSI", "LOCAL"]);

async function readUtf8(file) {
  const buf = await fs.readFile(file);
  let start = 0;
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) start = 3;
  return buf.toString("utf-8", start);
}

/** 读一个 als → { id2label: Map<id,label>, name2id: Map<name,id> }。
 *  一个 id 可能有多个名字 (4,信頼度 / 4,信赖度)，每个名字都反查到同一 id。 */
async function loadAls(fileName) {
  const id2label = new Map();
  const name2id = new Map();
  try {
    const text = await readUtf8(path.join(CSV_DIR, fileName));
    for (const line of text.split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith(";")) continue;
      const comma = s.indexOf(",");
      if (comma < 0) continue;
      const id = Number(s.slice(0, comma).trim());
      if (!Number.isInteger(id)) continue;
      let name = s.slice(comma + 1).trim();
      const semi = name.indexOf(";");
      if (semi >= 0) name = name.slice(0, semi).trim();
      if (!name) continue;
      if (!id2label.has(id)) id2label.set(id, name);
      if (!name2id.has(name)) name2id.set(name, id);
    }
  } catch {
    /* als 缺失 → 空表，id 仍可用数字 */
  }
  return { id2label, name2id };
}

/** 递归列出所有 ERB 文件 (排除 EXCLUDE_DIRS)。 */
async function listErb(dir, out = []) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (EXCLUDE_DIRS.has(e.name)) continue;
      await listErb(full, out);
    } else if (e.isFile() && ERB_EXTS.has(path.extname(e.name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

// 匹配 NS:[CHARA:]*<idOrName>。eraTW 变量访问是 NS:[角色限定:]<id或名字>。
// 角色限定 = 一个 ASCII token 后跟 ':'，可能 0~多段 (ABL:MASTER:従順)。贪婪消费
// 所有 ASCII `xxx:` 前缀，token 只取最后一段 (真正的字段，可能是中文 勃起度２)。
const NS_ALT = NAMESPACES.join("|");
const REF_RE = new RegExp(
  `\\b(${NS_ALT}):` +
  `\\(?` +
  `(?:[A-Za-z_]\\w*\\s*:\\s*)*` +
  `([0-9]+|[^\\s,()=+\\-*/<>!&|#:]+)`,
  "g",
);

/** 一行里所有变量引用 → [{ns, token}]。 */
function refsInLine(line) {
  const out = [];
  REF_RE.lastIndex = 0;
  let m;
  while ((m = REF_RE.exec(line))) {
    const token = m[2];
    if (CHARA_PREFIX.has(token)) continue;
    out.push({ ns: m[1], token });
  }
  return out;
}

/** 判定这一行的引用里哪些是"写"。返回被写 "ns token" 的集合。 */
function writeTargetsInLine(line) {
  const trimmed = line.trim();
  const targets = new Set();

  // 1. 关键字打头 (SETBIT CFLAG:x / DOWNBASE:x += ...) → 第一个引用是写。
  for (const kw of WRITE_KEYWORDS) {
    if (trimmed.startsWith(kw + " ") || trimmed.startsWith(kw + ":") || trimmed === kw) {
      const refs = refsInLine(line);
      if (refs.length) targets.add(refs[0].ns + " " + refs[0].token);
      return targets;
    }
  }

  // 2. `NS:... = / += / -= / *= / ++ / --` 赋值: '=' 左侧的引用是写。
  const assign = trimmed.match(/^(.*?)\s*(\+\+|--|\+=|-=|\*=|\/=|'=|=)(?!=)/);
  if (assign && !/^(IF|ELSEIF|SIF|WHILE|REPEAT|FOR|SELECTCASE|CASE|PRINT)/.test(trimmed)) {
    const refs = refsInLine(assign[1]);
    if (refs.length) targets.add(refs[refs.length - 1].ns + " " + refs[refs.length - 1].token);
  }
  return targets;
}

async function main() {
  const alsCache = new Map();
  async function getAls(ns) {
    const alsName = ALS_FOR[ns];
    if (!alsName) return null;
    if (!alsCache.has(alsName)) alsCache.set(alsName, await loadAls(alsName));
    return alsCache.get(alsName);
  }
  // token (数字 id 或 名字常量) → { id, label }。名字经 name2id 反查成 id，
  // 使 CFLAG:285 与 CFLAG:勃起度２ 合并到同一行。
  async function resolveToken(ns, token) {
    const als = await getAls(ns);
    if (/^[0-9]+$/.test(token)) {
      const id = Number(token);
      return { id, label: als?.id2label.get(id) ?? null };
    }
    const id = als?.name2id.get(token);
    if (id !== undefined) return { id, label: als?.id2label.get(id) ?? token };
    return { id: null, label: token };
  }

  const files = (await listErb(ERB_DIR)).sort();
  // 归一 key = ns + "#" + (id ?? token)。rec: {ns,id,label,tokens:Set,reads,writes}
  const table = new Map();
  async function record(ns, token, kind, file, lineNo) {
    const { id, label } = await resolveToken(ns, token);
    const key = ns + "#" + (id ?? token);
    let rec = table.get(key);
    if (!rec) { rec = { ns, id, label, tokens: new Set(), reads: [], writes: [] }; table.set(key, rec); }
    rec.tokens.add(token);
    if (label && !rec.label) rec.label = label;
    rec[kind].push({ file, line: lineNo });
  }

  for (const abs of files) {
    const rel = path.relative(ERB_DIR, abs).split(path.sep).join("/");
    const text = await readUtf8(abs);
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const codeEnd = raw.indexOf(";");
      const line = codeEnd >= 0 ? raw.slice(0, codeEnd) : raw;
      if (!line.trim()) continue;

      const writes = writeTargetsInLine(line);
      const refs = refsInLine(line);
      for (const { ns, token } of refs) {
        const isWrite = writes.has(ns + " " + token);
        await record(ns, token, isWrite ? "writes" : "reads", rel, i + 1);
      }
    }
  }

  const rows = [];
  for (const rec of table.values()) {
    rows.push({
      ns: rec.ns,
      id: rec.id,
      token: rec.id !== null ? String(rec.id) : [...rec.tokens][0],
      aliases: [...rec.tokens],
      label: rec.label,
      readCount: rec.reads.length,
      writeCount: rec.writes.length,
      reads: rec.reads,
      writes: rec.writes,
    });
  }
  rows.sort((a, b) =>
    a.ns === b.ns
      ? (a.id ?? 1e9) - (b.id ?? 1e9) || a.token.localeCompare(b.token)
      : a.ns.localeCompare(b.ns),
  );

  await fs.mkdir(OUT_DIR, { recursive: true });
  const json = {
    generatedAt: new Date().toISOString(),
    source: ERB_DIR,
    fileCount: files.length,
    excludedDirs: [...EXCLUDE_DIRS],
    note:
      "静态读写交叉引用 (Task 1)。reads/writes 是启发式: 写 = 关键字打头(SETBIT/DOWNBASE/TIMES/...)或 '=' 左侧; 其余为读。名字常量经 als 反查归一到 id。语义(值域/含义/触发)不在此表——见 oracle-batchN-findings。",
    variables: rows,
  };
  await fs.writeFile(path.join(OUT_DIR, "flag-xref.json"), JSON.stringify(json, null, 2), "utf-8");

  // MD 摘要: 每 namespace 一节，有写点的优先 (写点少而关键 = 隐藏钩子)。
  const md = [];
  md.push("# 变量交叉引用表 (flag-xref)\n");
  md.push(`> 生成: ${json.generatedAt} | 扫描 ${files.length} 个 ERB 文件 | 排除 ${[...EXCLUDE_DIRS].join(", ")}\n`);
  md.push("> **静态读写表 (Task 1)**: 客观回答\"变量被谁读/写\"。写判定为启发式");
  md.push("> (关键字打头 SETBIT/DOWNBASE/TIMES 或 `=` 左侧)。**语义层 (值域/含义/触发)**");
  md.push("> 不在此表——那由 oracle 录像增量驱动，见 oracle-batchN-findings。\n");
  md.push("> 用法: oracle diff 暴露一个搞不懂的 flag → 在此表查它的 **写点**列表 →");
  md.push("> 读那几行 ERB → 懂它何时被改 → 移植。这就是我们漏 EVENTCOMEND2 的解药。\n");

  const byNs = new Map();
  for (const r of rows) {
    if (!byNs.has(r.ns)) byNs.set(r.ns, []);
    byNs.get(r.ns).push(r);
  }
  for (const ns of [...byNs.keys()].sort()) {
    const list = byNs.get(ns);
    const written = list.filter((r) => r.writeCount > 0);
    md.push(`\n## ${ns}  (${list.length} 个变量, ${written.length} 个有写点)\n`);
    md.push("| id | 标签 | 读 | 写 | 写点 (file:line, 前 6) |");
    md.push("|---|---|---|---|---|");
    const sorted = [...list].sort((a, b) => {
      if ((a.writeCount > 0) !== (b.writeCount > 0)) return a.writeCount > 0 ? -1 : 1;
      return (a.id ?? 1e9) - (b.id ?? 1e9);
    });
    for (const r of sorted) {
      const idCol = r.id ?? `\`${r.token}\``;
      const writeSites = r.writes
        .slice(0, 6)
        .map((w) => `${w.file.split("/").pop()}:${w.line}`)
        .join("<br>");
      md.push(`| ${idCol} | ${r.label ?? ""} | ${r.readCount} | ${r.writeCount} | ${writeSites} |`);
    }
  }
  await fs.writeFile(path.join(OUT_DIR, "flag-xref.md"), md.join("\n"), "utf-8");

  const totalRefs = rows.reduce((s, r) => s + r.readCount + r.writeCount, 0);
  console.log(`[flag-xref] ${files.length} ERB 文件, ${rows.length} 个不同变量, ${totalRefs} 处引用`);
  console.log(`[flag-xref] → out/flag-xref.json  +  out/flag-xref.md`);
  // 抽查: 勃起度2 (CFLAG 285) 的写点 — 应含 EVENTCOMEND2.ERB:154。
  const probe = rows.find((r) => r.ns === "CFLAG" && r.id === 285);
  if (probe) {
    console.log(`[probe] CFLAG[285] ${probe.label}: 读${probe.readCount} 写${probe.writeCount} aliases=${JSON.stringify(probe.aliases)}`);
    for (const w of probe.writes.slice(0, 5)) console.log(`        写@ ${w.file}:${w.line}`);
  } else {
    console.log("[probe] CFLAG[285] 未找到 — 解析有问题");
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
