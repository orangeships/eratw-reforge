/**
 * 生成器：上游 `@IMAGE_In_特殊服装(CHARA)` → 声明式条件树。
 *
 * 输出 `web/app/game/special-outfit.bundle.json`，被
 * `runtime/state/portrait-special-outfit.ts` 的求值器消费。
 *
 * ## 为什么是生成而不是手抄
 * 上游 132 个角色共 1,289 条 `RESULTS = _token`。同一个 token 在同一个角色的
 * 多个 `SELECTCASE CFLAG:n:差し替え適用` 分支里重复出现、条件各不相同。
 * 手抄 1,289 条必然译错分支优先级，而**译错的后果是画错图**——
 * 正是本轮刚根治的那类 bug。这里改成机械抽取，翻译正确性由
 * `tests/unit/state/special-outfit-extract.test.ts` 的逐条对照守住。
 *
 * ## 失败策略
 * 不认识的**表达式**降级为 `{k:"unsupported", why}`，运行期求值 false：
 * 表现是「少一张立绘」，绝不会「画成别人那套」。构建结束会打印还差哪些谓词。
 * 不认识的**语句结构**（不是 IF/RESULTS/SELECTCASE 的裸语句）直接 `throw`，
 * 因为那说明解析器跟丢了控制流，后面所有规则都不可信。
 *
 * ## 上游只读
 * 本脚本只读取 `eratw-sub-modding-main/ERB/キャラデータ/Chara_data_*.ERB`。
 */

import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  OutfitCond,
  OutfitRule,
  OutfitToken,
  SpecialOutfitTable,
} from "../runtime/state/portrait-special-outfit.js";

const TRACE = process.env.SO_TRACE === "1";
const here = path.dirname(fileURLToPath(import.meta.url));
const CHARA_DIR = path.resolve(here, "../../eratw-sub-modding-main/ERB/キャラデータ");
const OUT_FILE = path.resolve(here, "../../web/app/game/special-outfit.bundle.json");
/** 键名→id 的生成模块，见 writeKeyModule()。 */
const KEYS_OUT_FILE = path.resolve(here, "../runtime/state/portrait-outfit-keys.generated.ts");
/** 允许用 `--strategy first|last` 覆盖；默认 last（线性赋值，后写覆盖）。 */
const strategy = (process.argv.find((a) => a.startsWith("--strategy="))?.split("=")[1] ??
  "last") as "first" | "last";

// ---------------------------------------------------------------------------
// 表达式解析
// ---------------------------------------------------------------------------

type Tok =
  | { t: "id"; v: string }
  | { t: "num"; v: number }
  | { t: "str"; v: string }
  | { t: "op"; v: string };

// ---------------------------------------------------------------------------
// [[常量]] 解析
// ---------------------------------------------------------------------------

/**
 * 上游 `[[名字]]` 常量 → 数字。
 *
 * 来源：`CSV/_Rename.csv` 的 `;OBJ` 段（注释写明「来自 generate_enum_csv.py /
 * 编号,类名_对象名」），即 `ERB/OBJ/CLASS/*.ERB` 里类成员的枚举号。
 * 例：`[[巫女装束]] = 94`、`[[童贞杀手毛衣]] = 97`、`[[水手服式校服]] = 74`。
 *
 * **只覆盖衣装セット 这一族常量。** 另有一族「衣物件」常量形如
 * `外搭_披肩` / `上身衣服_はだけ不可_博麗的巫女服`（槽位_名字），
 * 不在这张表里，会落到 unsupported 而不是猜一个值。
 *
 * 只读 `CSV/`，不写。
 */
let upstreamConstants: Map<string, number> | undefined;

async function loadUpstreamConstants(): Promise<Map<string, number>> {
  if (upstreamConstants) return upstreamConstants;
  const csv = (await fs.readFile(path.resolve(here, "../../eratw-sub-modding-main/CSV/_Rename.csv"), "utf-8"))
    .split(/\r?\n/u);
  const start = csv.findIndex((l) => l.trim() === ";OBJ");
  if (start < 0) throw new Error("_Rename.csv 里找不到 ;OBJ 段，[[常量]] 无法解析");
  let end = start + 1;
  while (end < csv.length && !/^;-{3,}/u.test(csv[end]!.trim())) end++;
  const map = new Map<string, number>();
  for (let i = start + 1; i < end; i++) {
    const line = csv[i]!.trim();
    if (!line || line.startsWith(";")) continue;
    const m = /^(\d+)\s*,\s*(.+)$/u.exec(line);
    if (m) map.set(m[2]!.trim(), Number(m[1]));
  }
  upstreamConstants = map;
  return map;
}

function lookupUpstreamConstant(name: string): number | undefined {
  return upstreamConstants?.get(name);
}

/**
 * 上游「变量族 → 名字 → 数字下标」表。
 *
 * 族名就是 Emuera 的数组名（`CFLAG` / `Talent` / `FLAG` / `Tequip` …），
 * 也就是 `CFLAG:CHARA:睡眠` 里 `CFLAG` 后面那个数组。
 */
const upstreamVarNames = new Map<string, Map<string, number>>();
const varNameConflicts: string[] = [];

/**
 * 加载变量下标表。
 *
 * 读两处、顺序有讲究：
 *  1. `CSV/<族>.csv` + `CSV/<族>.als` —— 人工维护的**权威名字表**。
 *     `.als` 不是可选项：中日混排是**双向**的（`317,诶嘿嘿` 在 csv 里，
 *     `317,うふふ` 在 als 里），只读 csv 会漏掉一半别名。
 *  2. `ERB/Headers/AutoConst_*.ERH` —— `tool/Generate_ERH.py` 的产物，
 *     补上 CSV 之外的手写常量（例如 `CFLAG_差し替え適用 = 564`）。
 *     它里面的名字被 `sanitize_var_name()` 改写过（空格→`_` 等），
 *     所以只当**补充**，冲突时不覆盖 CSV 的值。
 *
 * 两条来源给出不同下标时**不静默取一个**：记进 `varNameConflicts`，
 * 由 main() 打印出来让人判断。悄悄挑一个 = 悄悄画错图。
 */
async function loadUpstreamVarNames(): Promise<void> {
  const csvDir = path.resolve(here, "../../eratw-sub-modding-main/CSV");
  const hdrDir = path.resolve(here, "../../eratw-sub-modding-main/ERB/Headers");

  const put = (family: string, name: string, value: number, from: string): void => {
    let m = upstreamVarNames.get(family);
    if (!m) {
      m = new Map();
      upstreamVarNames.set(family, m);
    }
    const prev = m.get(name);
    if (prev === undefined) m.set(name, value);
    else if (prev !== value) {
      varNameConflicts.push(`${family}_${name}: CSV=${prev} vs ${from}=${value}`);
    }
  };

  for (const file of await fs.readdir(csvDir)) {
    const m = /^([A-Za-z0-9_]+)\.(?:csv|als)$/iu.exec(file);
    if (!m) continue;
    const family = m[1]!;
    for (const raw of (await fs.readFile(path.join(csvDir, file), "utf-8")).split(/\r?\n/u)) {
      if (!raw || raw.startsWith(";")) continue;
      // `下标,名字[,…]`；第 3 段起是 `;` 开头的行内注释，注释里可以再含逗号
      const cells = raw.split(",");
      const value = Number(cells[0]);
      if (!Number.isFinite(value) || cells.length < 2) continue;
      const name = (cells[1] ?? "").split(";")[0]!.trim();
      if (!name) continue;
      put(family, name, value, file);
    }
  }

  for (const file of await fs.readdir(hdrDir)) {
    const m = /^AutoConst_(.+?)\.ERH$/u.exec(file);
    if (!m) continue;
    const family = m[1]!;
    for (const raw of (await fs.readFile(path.join(hdrDir, file), "utf-8")).split(/\r?\n/u)) {
      // 名字本身可能含 `_`（`CFLAG_神性_旧`），所以只在**第一个** `_` 处切
      const d = /^#DIM CONST [A-Za-z0-9_]+_(.+?) = (-?\d+)\s*$/u.exec(raw.trim());
      if (!d) continue;
      put(family, d[1]!, Number(d[2]), file);
    }
  }
}

/** 变量下标。查不到返回 undefined（→ unsupported → 求值 false），绝不退化成 0。 */
function varIndex(family: string, name: string): number | undefined {
  return upstreamVarNames.get(family)?.get(name);
}

function cflagIndex(name: string): number | undefined {
  return varIndex("CFLAG", name);
}

/** 标识符允许 `:` 分段的路径，以及中日文、罗马数字、下划线。 */
/**
 * 去掉 ERB 行内注释：`SIF A && B ;working` → `SIF A && B`。
 * 双引号里的 `;` 不算注释。
 */
function stripErbComment(src: string): string {
  let inStr = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') inStr = !inStr;
    else if (c === ";" && !inStr) return src.slice(0, i);
  }
  return src;
}

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const text = stripErbComment(src);
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j++;
      out.push({ t: "str", v: text.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < text.length && /[0-9]/.test(text[j]!)) j++;
      out.push({ t: "num", v: Number(text.slice(i, j)) });
      i = j;
      continue;
    }
    // 双字符运算符
    const two = text.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "&&", "||"].includes(two)) {
      out.push({ t: "op", v: two });
      i += 2;
      continue;
    }
    if ("<>!(),%".includes(c)) { out.push({ t: "op", v: c }); i++; continue; }
    if (text.startsWith("\\@", i)) { i += 2; continue; } // ERB 行内表达式转义
    // 标识符（含 `:` 路径）
    let j = i;
    while (j < text.length && /[^\s<>!(),"%]/u.test(text[j]!)) j++;
    if (j === i) { i++; continue; } // 落单的 % 之类，跳过
    out.push({ t: "id", v: text.slice(i, j) });
    i = j;
  }
  return out;
}

const OPS: Readonly<Record<string, "lt" | "le" | "gt" | "ge">> = {
  "<": "lt", "<=": "le", ">": "gt", ">=": "ge",
};

/** 关系比较（`<` `<=` `>` `>=`）→ `*Cmp` 节点；其它运算符 fail-closed。 */
function relCmp(
  op: string,
  kind: "tcvarCmp" | "tequipCmp" | "tflagCmp" | "talentCmp" | "cflagCmp",
  rest: Record<string, unknown>,
): OutfitCond {
  const o = OPS[op];
  if (!o) return { k: "unsupported", why: `未实现的关系比较 ${op}` };
  return { k: kind, op: o, ...rest } as OutfitCond;
}

class Parser {
  private pos = 0;
  constructor(private readonly toks: Tok[], private readonly where: string) {}

  private peek(): Tok | undefined { return this.toks[this.pos]; }
  private next(): Tok | undefined { return this.toks[this.pos++]; }
  private eatOp(v: string): boolean {
    const t = this.peek();
    if (t?.t === "op" && t.v === v) { this.pos++; return true; }
    return false;
  }
  private unsupported(why: string): OutfitCond {
    return { k: "unsupported", why: `${why}  @ ${this.where}` };
  }

  parse(): OutfitCond {
    const cond = this.or();
    const rest = this.peek();
    if (rest) throw new Error(`特殊服装条件解析残留: ${JSON.stringify(rest)} @ ${this.where}`);
    return cond;
  }

  private or(): OutfitCond {
    const items = [this.and()];
    while (this.eatOp("||")) items.push(this.and());
    return items.length === 1 ? items[0]! : { k: "or", items };
  }

  private and(): OutfitCond {
    const items = [this.mod()];
    while (this.eatOp("&&")) items.push(this.mod());
    return items.length === 1 ? items[0]! : { k: "and", items };
  }

  /**
   * 取模：`SIF DAY:0 % 2`（每隔一天换一套立绘）。
   *
   * 注意 `%` 在**条件**里是取模运算符，不是 ERB 的 `%…%` 行内表达式转义——
   * 行内表达式只出现在 `RESULTS = %…%` 的值里，由 `parseToken` 单独处理。
   * 左边必须是可取模的字段，右边必须是字面量；否则 fail-closed。
   */
  private mod(): OutfitCond {
    const left = this.cmp();
    if (!this.eatOp("%")) return left;
    const m = this.literalValue();
    if (typeof m !== "number") {
      return { k: "unsupported", why: `取模右侧不是数字: ${left.k} % ${String(m)} @ ${this.where}` };
    }
    const modded: OutfitCond = (() => {
      switch (left.k) {
        case "dayEq": return { k: "dayMod", n: left.n, m };
        case "timeEq": return { k: "timeMod", n: left.n, m };
        case "cflagTruthy": return { k: "cflagMod", id: left.id, m };
        case "equipTruthy": return { k: "equipMod", slot: left.slot, m };
        case "tflagTruthy": return { k: "tflagMod", id: left.id, m };
        case "flagTruthy": return { k: "flagMod", n: left.n, m };
        case "tequipTruthy": return { k: "tequipMod", name: left.name, m };
        case "tcvarTruthy": return { k: "tcvarMod", name: left.name, m };
        default: return { k: "unsupported", why: `未实现的取模: ${left.k} % ${m} @ ${this.where}` };
      }
    })();
    // `FLAG:9 % 4 == 0` —— 取模结果还要再跟一个比较（Emuera 里 `%` 优先级低于 `==`）
    const t = this.peek();
    if (t?.t === "op" && ["==", "!=", "<", ">", "<=", ">="].includes(t.v)) {
      this.pos++;
      return this.compareMod(modded, t.v, this.literalValue());
    }
    return modded;
  }

  /**
   * 取模结果的比较。
   *
   * `== 0` / `!= 0` 走原来的 `*Mod` 节点；**其它比较值必须显式写成
   * `*ModCmp`**，因为 `dayMod{n,m}` 的求值写死了 `=== 0`。
   * 上游 `DAY:3 % 10 == 6`（`Chara_data_73_蛮奇.ERB:159`）就属于后者 ——
   * 之前报「取模后只能与 0 比较」而丢掉了。
   */
  private compareMod(left: OutfitCond, op: string, right: number | string | undefined): OutfitCond {
    if (typeof right !== "number") {
      return { k: "unsupported", why: `取模后与非数字比较，收到 ${left.k} ${op} ${String(right)} @ ${this.where}` };
    }
    if (right === 0) return op === "!=" ? { k: "not", item: left } : left;
    // `DAY:3 % 10 == 6`（`Chara_data_73_蛮奇.ERB:159`）—— `*Mod` 的求值写死了
    // `=== 0`，所以**任何非零比较值都必须走 `*ModCmp`**。
    if (left.k === "dayMod" && (op === "==" || op === "!=")) {
      return { k: "dayModCmp", n: left.n, m: left.m, v: right };
    }
    if (left.k === "timeMod" && (op === "==" || op === "!=")) {
      return { k: "timeModCmp", n: left.n, m: left.m, v: right };
    }
    const OPS = { "<": "lt", "<=": "le", ">": "gt", ">=": "ge" } as const;
    if (!(op in OPS)) {
      return { k: "unsupported", why: `取模后只能与 0 或大小比较，收到 ${left.k} ${op} ${right} @ ${this.where}` };
    }
    if (left.k === "dayMod") return { k: "dayModCmp", n: left.n, m: left.m, v: right };
    if (left.k === "timeMod") return { k: "timeModCmp", n: left.n, m: left.m, v: right };
    return { k: "unsupported", why: `取模节点 ${left.k} 不支持与 ${right} 比较 @ ${this.where}` };
  }

  private cmp(): OutfitCond {
    const left = this.unary();
    if (left.k === "unsupported") {
      // 左操作数已经 fail-closed 了。把后面的 `== 0` / `% 4` 尾巴吃掉，
      // 否则会抛「条件解析残留」——那是在报一个无害的尾巴，不是真错。
      for (;;) {
        const t = this.peek();
        if (!t || t.t !== "op") break;
        if (!["==", "!=", "<", ">", "<=", ">=", "%"].includes(t.v)) break;
        this.pos++;
        this.literalValue();
      }
      return left;
    }
    const t = this.peek();
    if (t?.t === "op" && ["==", "!=", "<", ">", "<=", ">="].includes(t.v)) {
      this.pos++;
      // 右操作数可能是**字段 / 角色 / 主角**而不是字面量：
      // - `CFLAG:CHARA:現在位置 == CFLAG:CHARA:初期位置`（大妖精.ERB:169）
      // - `CFLAG:CHARA:初期位置 == CFLAG:MASTER:初期位置`（アリス.ERB:210，**跨角色**）
      // - `TFLAG:103 == CHARA`（小鈴.ERB:178，与**被画角色**比）
      // 之前只接受字面量，这几处一律落 unsupported。
      if (this.isFieldAhead()) {
        const rightTok = this.peek() as { t: "id"; v: string };
        if (rightTok.v.startsWith("CFLAG:MASTER:")) {
          this.pos++;
          const otherId = this.slotIndex("CFLAG", rightTok.v.slice("CFLAG:MASTER:".length));
          if (left.k !== "cflagTruthy" || otherId === undefined) {
            return this.unsupported(`CFLAG == CFLAG:MASTER: @ ${this.where}`);
          }
          const node: OutfitCond = { k: "cflagEqMaster", id: left.id, otherId };
          return t.v === "!=" ? { k: "not", item: node } : node;
        }
        const right = this.unary();
        return this.compareFields(left, t.v, right);
      }
      // `TFLAG:103 == CHARA` —— 右操作数是**被画角色**（函数入参），不是槽位。
      if (this.peek()?.t === "id" && this.peek()!.v === "CHARA") {
        this.pos++;
        if (left.k === "tflagTruthy") {
          const node: OutfitCond = { k: "tflagEqChara", id: left.id };
          return t.v === "!=" ? { k: "not", item: node } : node;
        }
        return this.unsupported(`${left.k} == CHARA @ ${this.where}`);
      }
      const rightVal = this.literalValue();
      return this.compare(left, t.v, rightVal);
    }
    return left;
  }

  /** 下一个 token 是一个字段路径（`A:B:C` 形式）而不是字面量。 */
  private isFieldAhead(): boolean {
    const t = this.peek();
    return t?.t === "id" && t.v.includes(":");
  }

  /**
   * 「字段 == 字段」。两边都必须是可寻址的单槽，否则 fail-closed。
   * 只支持同族比较（`CFLAG` vs `CFLAG`），跨族没有权威语义。
   */
  private compareFields(left: OutfitCond, op: string, right: OutfitCond): OutfitCond {
    const pair = (a: OutfitCond, b: OutfitCond):
      | { kind: "cflag"; a: number; b: number }
      | { kind: "tflag"; a: number; b: number }
      | null => {
      if (a.k === "cflagTruthy" && b.k === "cflagTruthy") return { kind: "cflag", a: a.id, b: b.id };
      if (a.k === "tflagTruthy" && b.k === "tflagTruthy") return { kind: "tflag", a: a.id, b: b.id };
      if (a.k === "cflagTruthy" && b.k === "tflagTruthy") return { kind: "cflag", a: a.id, b: -1 - b.id };
      return null;
    };
    const eq = pair(left, right) ?? pair(right, left);
    if (!eq) return { k: "unsupported", why: `字段比较跨族/未知 @ ${this.where}` };
    const node: OutfitCond = eq.kind === "cflag"
      ? { k: "cflagEqField", id: eq.a, otherId: eq.b }
      : { k: "tflagEqField", id: eq.a, otherId: eq.b };
    return op === "!=" ? { k: "not", item: node } : node;
  }

  /**
   * 比较右侧只能是字面量：`123`、`"abc"`，或 `[[常量名]]`。
   *
   * `[[X]]` 解析不出来时**必须**返回 undefined（→ unsupported → 求值 false），
   * 绝不能退化成 0：那会让 `CURRENT_CLOTHES_SET(CHARA) == [[巫女装束]]`
   * 变成 `== 0`，在「什么都没穿」时误命中，画出错的美术。
   */
  private literalValue(): number | string | undefined {
    const t = this.next();
    if (!t) return undefined;
    if (t.t === "num") return t.v;
    if (t.t === "str") return t.v;
    // `TALENT:26:年齢 == -1` —— 上游用负值表达「年龄倒退」。
    // 分词器把 `-1` 拆成 op `-` + num `1`，这里要把符号吃掉。
    if (t.t === "op" && (t.v === "-" || t.v === "+")) {
      const n = this.next();
      if (n?.t === "num") return t.v === "-" ? -n.v : n.v;
      return undefined;
    }
    if (t.t === "id") {
      const name = t.v;
      // ⚠️ **带符号数字会落在这一支。** `-` 不在分词器的运算符表
      // （`"<>!(),%"`）里，所以 `-1` 被标识符分支整个吞成一个 `id` token。
      // 我在 unary-minus 那里加的修复因此**根本没机会触发** —— 3 处
      // `TALENT:26:年齢 == -1` 一直报「比较右侧不是数字」。
      const signed = /^([+-]?\d+)$/u.exec(name);
      if (signed) return Number(signed[1]);
      const inner = /^\[\[(.+)\]\]$/u.exec(name);
      if (inner) {
        const resolved = lookupUpstreamConstant(inner[1]!);
        if (resolved === undefined) {
          this.unsupported(`[[${inner[1]}]] 常量未解析`);
          return undefined;
        }
        return resolved;
      }
      return undefined; // CHARA / PLAYER 之类：无法当字面量
    }
    return undefined;
  }

  private compare(left: OutfitCond, op: string, right: number | string | undefined): OutfitCond {
    if (typeof right !== "number") {
      return this.unsupported(`比较右侧不是数字: ${left.k} ${op} ${String(right)}`);
    }
    switch (left.k) {
      case "dayEq":
        // `DAY:2 == 4` / `!= 4` —— 上游最常见的日期条件（`DAY:2` = 月，4 = 4 月）。
        // **必须把比较值写进新节点**：直接返回 `left` 会留下 field() 里的占位
        // `v: 0`，于是「4 月」变成「0 月」，条件恒不成立。
        if (op === "==") return { k: "dayEq", n: left.n, v: right };
        if (op === "!=") return { k: "not", item: { k: "dayEq", n: left.n, v: right } };
        return this.unsupported(`day ${op} ${right}`);
      case "timeEq":
        if (op === "==") return { k: "timeEq", n: left.n, v: right };
        if (op === "!=") return { k: "not", item: { k: "timeEq", n: left.n, v: right } };
        return this.unsupported(`time ${op} ${right}`);
      case "variantEq": return op === "!=" ? { k: "not", item: left } : left;
      case "variantTruthy":
        return op === "==" ? { k: "variantEq", v: right } : this.unsupported(`variant ${op} ${right}`);
      case "clothesSetEq":
        // `CURRENT_CLOTHES_SET(CHARA) == 74` —— 必须把比较值写进节点，
        // 否则会留下 v=0，在「自定义便装」状态下误命中。
        if (op === "==") return { k: "clothesSetEq", v: right };
        if (op === "!=") return { k: "not", item: { k: "clothesSetEq", v: right } };
        return this.unsupported(`clothesSet ${op} ${right}`);
      case "equipTruthy":
        if (op === "==") return { k: "equipEq", slot: left.slot, v: right };
        if (op === "!=") return { k: "equipNe", slot: left.slot, v: right };
        return this.unsupported(`equip ${op} ${right}`);
      case "cflagTruthy":
        if (op === "==") return { k: "cflagEq", id: left.id, v: right };
        if (op === "!=") return { k: "not", item: { k: "cflagEq", id: left.id, v: right } };
        // `CFLAG:CHARA:妊娠経過日数 >= 40` —— 数值型 CFLAG 是上游真条件
        if (op === "<") return { k: "cflagCmp", id: left.id, op: "lt", v: right };
        if (op === "<=") return { k: "cflagCmp", id: left.id, op: "le", v: right };
        if (op === ">") return { k: "cflagCmp", id: left.id, op: "gt", v: right };
        if (op === ">=") return { k: "cflagCmp", id: left.id, op: "ge", v: right };
        return this.unsupported(`cflag ${op} ${right}`);
      case "ablTruthy":
        if (op === "==") return right === 0 ? { k: "not", item: left } : left;
        if (op === "!=") return right === 0 ? left : { k: "not", item: left };
        if (op === "<") return { k: "ablCmp", id: left.id, op: "lt", v: right };
        if (op === "<=") return { k: "ablCmp", id: left.id, op: "le", v: right };
        if (op === ">") return { k: "ablCmp", id: left.id, op: "gt", v: right };
        if (op === ">=") return { k: "ablCmp", id: left.id, op: "ge", v: right };
        return this.unsupported(`abl ${op} ${right}`);
      case "talentTruthy":
        if (op === "==") return right === 0 ? { k: "not", item: left } : left;
        if (op === "!=") return right === 0 ? left : { k: "not", item: left };
        // `TALENT:26:年齢 == -1`（-1 = 幼）、`TALENT:26:体型 < 0` —— 上游确实
        // 用负值表达「年龄倒退」这类状态，所以不能只当真假值处理。
        if (op === "<") return { k: "talentCmp", name: left.name, op: "lt", v: right };
        if (op === "<=") return { k: "talentCmp", name: left.name, op: "le", v: right };
        if (op === ">") return { k: "talentCmp", name: left.name, op: "gt", v: right };
        if (op === ">=") return { k: "talentCmp", name: left.name, op: "ge", v: right };
        return this.unsupported(`talent ${op} ${right}`);
      case "tequipTruthy":
        if (op === "==") return { k: "tequipEq", name: left.name, v: right };
        if (op === "!=") return { k: "not", item: { k: "tequipEq", name: left.name, v: right } };
        if (typeof right !== "number") return this.unsupported(`tequip ${op} ${String(right)}`);
        return relCmp(op, "tequipCmp", { name: left.name, v: right });
      case "tcvarTruthy":
        if (op === "==") return { k: "tcvarEq", name: left.name, v: right };
        if (op === "!=") return { k: "not", item: { k: "tcvarEq", name: left.name, v: right } };
        // `TCVAR:CHARA:弾幕勝負結果 <= 0`（`Chara_data_70_小鈴.ERB:178`）
        if (typeof right !== "number") return this.unsupported(`tcvar ${op} ${String(right)}`);
        return relCmp(op, "tcvarCmp", { name: left.name, v: right });
      case "tflagTruthy":
        if (op === "==") return right === 0 ? { k: "not", item: left } : left;
        if (op === "!=") return right === 0 ? left : { k: "not", item: left };
        if (typeof right !== "number") return this.unsupported(`tflag ${op} ${String(right)}`);
        return relCmp(op, "tflagCmp", { id: left.id, v: right });
      case "flagTruthy":
        if (op === "==") return right === 0 ? { k: "not", item: left } : left;
        if (op === "!=") return right === 0 ? left : { k: "not", item: left };
        return this.unsupported(`flag ${op} ${right}`);
      case "flagFace": return this.unsupported(`flagFace ${op} ${right}`);
      case "nudityCheckCase":
        return op === "==" ? { k: "nudityCheckCase", lo: right, hi: right }
          : this.unsupported(`nudityCheckCase ${op} ${right}`);
      case "targetNumEq":
        if (op === "==") return { k: "targetNumEq", v: right };
        if (op === "!=") return { k: "not", item: { k: "targetNumEq", v: right } };
        return this.unsupported(`targetNumEq ${op} ${right}`);
      case "prevComEq":
        if (op === "==") return { k: "prevComEq", v: right };
        if (op === "!=") return { k: "not", item: { k: "prevComEq", v: right } };
        return this.unsupported(`prevComEq ${op} ${right}`);
      case "isBunny": return op === "==" ? (right === 0 ? { k: "not", item: left } : left)
        : this.unsupported(`isBunny ${op} ${right}`);
      case "bathroom": return op === "==" ? (right === 0 ? { k: "not", item: left } : left)
        : this.unsupported(`bathroom ${op} ${right}`);
      case "checkNude": return op === "==" ? (right === 0 ? { k: "not", item: left } : left)
        : this.unsupported(`checkNude ${op} ${right}`);
      case "bathrobeSwitch": return op === "==" ? (right === 0 ? { k: "not", item: left } : left)
        : this.unsupported(`bathrobeSwitch ${op} ${right}`);
      case "checkClo": return op === "==" ? (right === 0 ? { k: "not", item: left } : left)
        : this.unsupported(`checkClo ${op} ${right}`);
      default:
        return this.unsupported(`未实现的比较: ${left.k} ${op} ${right}`);
    }
  }

  private unary(): OutfitCond {
    if (this.eatOp("!")) return { k: "not", item: this.unary() };
    if (this.eatOp("(")) {
      const inner = this.or();
      if (!this.eatOp(")")) throw new Error(`缺少 ) @ ${this.where}`);
      return inner;
    }
    return this.primary();
  }

  private primary(): OutfitCond {
    const t = this.next();
    if (!t) throw new Error(`条件意外结束 @ ${this.where}`);
    if (t.t === "num") return { k: "unsupported", why: `裸数字当条件 ${t.v} @ ${this.where}` };
    if (t.t === "str") return { k: "unsupported", why: `裸字符串当条件 "${t.v}" @ ${this.where}` };
    const name = t.v;

    // 函数调用
    if (this.peek()?.t === "op" && this.peek()!.v === "(") {
      this.pos++;
      const args: Tok[] = [];
      let depth = 1;
      for (;;) {
        const a = this.next();
        if (!a) throw new Error(`括号不闭合 @ ${this.where}`);
        if (a.t === "op" && a.v === "(") depth++;
        if (a.t === "op" && a.v === ")") { depth--; if (depth === 0) break; }
        args.push(a);
      }
      return this.call(name, args);
    }

    // 字段路径
    if (name.includes(":")) return this.field(name);

    // 裸标识符。
    //
    // 上游允许**零参函数不写括号**：`SIF BATHROBE_SWITCH && BATHROOM() && …`
    // 里 `BATHROBE_SWITCH` 是裸的，`BATHROOM()` 带括号 —— 同一个文件里两种
    // 写法混用（`Chara_data_10_萃香.ERB:229` 与 `:253`），全库共 46 处。
    // 只认带括号的写法，这 46 条就永远求值 false，浴袍一张都出不来。
    switch (name) {
      case "CHARA": return { k: "unsupported", why: `CHARA 当条件 @ ${this.where}` };
      // `PREVCOM == 480`（`Chara_data_70_小鈴.ERB:178`）—— 上一个指令号。
      // 状态来源 `state.turnContext?.prevCom`（`tflag.ts:182`）。
      case "PREVCOM": return { k: "prevComEq", v: 0 }; // 比较在 cmp 层改写
      case "BATHROBE_SWITCH": return { k: "bathrobeSwitch" };
      case "BATHROOM":
      case "BATHCHECK": return { k: "bathroom" };
      case "IS_BUNNY": return { k: "isBunny" };
      case "CHECK_NUDE": return { k: "checkNude" };
      default: return { k: "unsupported", why: `未知标识符 ${name} @ ${this.where}` };
    }
  }

  private call(name: string, args: Tok[]): OutfitCond {
    const nums = args.filter((a) => a.t === "num").map((a) => (a as { v: number }).v);
    const strs = args.filter((a) => a.t === "str").map((a) => (a as { v: string }).v);
    switch (name) {
      case "IS_BUNNY": return { k: "isBunny" };
      case "CHECK_NUDE": return { k: "checkNude" };
      case "BATHROOM":
      case "BATHCHECK": return { k: "bathroom" };
      case "BATHROBE_SWITCH": return { k: "bathrobeSwitch" };
      case "CURRENT_CLOTHES_SET": return { k: "clothesSetEq", v: 0 }; // 比较在 cmp 层改写
      case "CHECK_CLO":
        return strs.length ? { k: "checkClo", name: strs[0]! } : this.unsupported("CHECK_CLO 无字符串参数");
      case "GROUPMATCH":
        return this.groupMatch(args, strs);
      case "NUDITYCHECK": return { k: "nudityCheckCase", lo: 0, hi: 0 };
      // `STAND_COM_IMAGE.ERB:103-110`：`CURRENT_CLOTHES_SET == 74 || == 80`
      case "IS_SCHOOLUNIFORM": return { k: "clothesSetIn", ids: [74, 80] };
      // `STAND_COM_IMAGE.ERB:112-117` 是一条固定的 EQUIP 合取式，原样展开：
      // (上着1 无 && 上着2 无 && 外搭 无 && 和服 无 && 连衣裙 无 &&
      //  连体紧身衣 无 && 紧身衣裤 无) && 下半身内衣2 != 0
      case "IS_TOPLESS": {
        const bare = ["上半身上着１", "上半身上着２", "外搭", "和服", "連衣裙", "レオタード", "ボディースーツ"];
        return {
          k: "and",
          items: [
            ...bare.map((slot): OutfitCond => ({ k: "not", item: { k: "equipTruthy", slot } })),
            { k: "equipNe", slot: "下半身内衣２", v: 0 },
          ],
        };
      }
      case "INRANGE": return this.inrange(args);
      // 下面几个是**运行期状态谓词**：抽取期只登记名字，具体判定留给求值器。
      // 登记成显式节点（而不是匿名 `unsupported`）是为了让「运行期还差什么」
      // 一目了然 —— 匿名的话 57 条 `_下着` 规则会静默恒假。
      case "睡眠時間": return { k: "sleepingCheck" };
      case "WORKING": return { k: "working" };
      case "IS_半脱": return { k: "isHalfUndressed", strict: nums.length > 0 && nums[0] !== 0 };
      // 角色专属：各自一个节点，不塞进通用判定器
      case "K63_HOOD": return { k: "k63Hood" };
      case "SPIRIT_马尾判定_64": return { k: "spiritTailed" };
      case "CHK_DATENOW": return { k: "dateNow" };
      case "GET_TARGETNUM": return { k: "targetNumEq", v: 0 }; // 比较在 cmp 层改写
      case "BETWEENTIME": {
        // `BETWEENTIME(CFLAG:ARG:就寝時間-180, CFLAG:ARG:起床時間+30)`
        // —— 端点是「CFLAG 槽位 ± 常量」。
        // ⚠️ **绝不能在这里填 0**：那不是 fail-closed，那是猜值，会让
        // 「23:00 在不在来访时段」恒等于「恰好 0 点」。只登记槽位号与偏移，
        // 端点值由求值器从 GameState 取。
        //
        // 注意 `primary()` 收括号内 token 时**把逗号也 push 了**，要先滤掉。
        // 而且 `-` 不在分词器的运算符表里，`CFLAG:CHARA:就寝時間-180` 会被吞成
        // **一个** id token —— 所以偏移要从名字尾部剥，而不是期待独立的 op/num。
        const toks = args.filter((a) => !(a.t === "op" && a.v === ","));
        const ends: Array<{ id: number | undefined; delta: number }> = [];
        for (const a of toks) {
          if (a.t !== "id") continue;
          const raw = /^CFLAG:[^:]*:(.+)$/u.exec(a.v)?.[1];
          if (raw === undefined) continue;
          const off = /^(.*?)([+-]\d+)$/u.exec(raw);
          const name = off ? off[1]! : raw;
          const delta = off ? Number(off[2]) : 0;
          ends.push({ id: this.slotIndex("CFLAG", name), delta });
        }
        if (ends.length !== 2 || ends.some((e) => e.id === undefined)) {
          return this.unsupported(`BETWEENTIME 端点未解析 @ ${this.where}`);
        }
        return {
          k: "betweenTime",
          lo: ends[0]!.id!, loDelta: ends[0]!.delta,
          hi: ends[1]!.id!, hiDelta: ends[1]!.delta,
        };
      }
      default: return this.unsupported(`未知函数 ${name}()`);
    }
  }

  /**
   * `GROUPMATCH(被测值, 候选…)` —— 「被测值是否属于候选集合」。
   *
   * 之前这个函数被写成 `nums[nums.length-1]`（无条件取最后一个数字），
   * **实测 70 次调用里 15 处是错的**。上游实际有三种形态：
   *
   * | 形态 | 例 | 次数 | 正确译法 |
   * |---|---|---|---|
   * | 字段主语 + 单个数字候选 | `GROUPMATCH(CFLAG:n:差し替え適用, 1)` | 53 | `variantGroup{g}` ✅ |
   * | 字符串主语 + 字符串候选 | `GROUPMATCH(FESTIVAL(),"萬聖節",…)` | 2 | `festivalIn` ✅ |
   * | **字面主语 + 标志候选** | `GROUPMATCH(1, TEQUIP:CHARA:新妻PLAY)` | 13 | `or(标志…)` ❌ 之前误译成 `variantGroup{1}` |
   * | **字段主语 + 多个数字候选** | `GROUPMATCH(DAY:2, 2, 3)` / `(CFLAG:51:差し替え適用, 0, 2)` | 2 | `variantIn` / `dayIn` ❌ 之前只取最后一个 |
   *
   * 误译方向危险：`GROUPMATCH(1, TEQUIP:新妻PLAY)` 变成「variant==1」，玩家
   * 恰好选 1 号替换包时**蒙对**，选别的包时与上游相反 —— 「有时对有时错」，
   * 任何按 unsupported 计数的验收都发现不了。
   */
  private groupMatch(rawArgs: Tok[], strs: string[]): OutfitCond {
    // ⚠️ `primary()` 收集括号内 token 时**把逗号运算符也 push 进了 args**
    // （`GROUPMATCH(A, 1)` → [id(A), op(","), num(1)]）。不滤掉的话
    // `candidates.length` 永远对不上 `nums.length`，整条落进「无法解析」。
    const args = rawArgs.filter((a) => !(a.t === "op" && a.v === ","));
    const subject = args[0];
    const candidates = args.slice(1);

    // 形态 2：字符串主语 + 字符串候选
    if (subject?.t === "id" && subject.v === "FESTIVAL" && strs.length) {
      return { k: "festivalIn", values: strs };
    }

    // 候选全是数字 → 「取值 ∈ 数字集合」
    const nums = candidates
      .filter((a) => a.t === "num")
      .map((a) => (a as { v: number }).v);
    if (nums.length === candidates.length && nums.length > 0) {
      // 主语是字面数字时，`GROUPMATCH(1, …)` 里的 1 不是被测值而是主语，
      // 真正的语义是「候选里有没有等于主语的」——但上游这种写法里主语恒为 1、
      // 候选恒为标志（见形态 3），不会走到这里。防御性处理：当成字面相等。
      if (subject?.t === "num") {
        return nums.includes(subject.v) ? { k: "always" } : { k: "unsupported", why: `GROUPMATCH 字面主语无匹配 @ ${this.where}` };
      }
      if (nums.length === 1) return { k: "variantGroup", g: nums[0]! };
      // 多个数字候选：主语是 DAY:n 就用 dayIn，否则用 variantIn
      const day = /^DAY:(\d+)$/u.exec(subject?.t === "id" ? subject.v : "");
      if (day) return { k: "dayIn", n: Number(day[1]), lo: Math.min(...nums), hi: Math.max(...nums) };
      return { k: "variantIn", ids: nums };
    }

    // 形态 3：主语是字面（恒为 1），候选是「是否成立」的标志表达式
    // `GROUPMATCH(1, TEQUIP:CHARA:新妻PLAY)` / `(1, TEQUIP:縄, TEQUIP:拘束)`
    const flags: OutfitCond[] = [];
    for (const cand of candidates) {
      if (cand.t === "id") {
        const sub = this.primaryFrom(cand);
        if (sub.k !== "unsupported") flags.push(sub);
      }
    }
    if (flags.length > 0) {
      return flags.length === 1 ? flags[0]! : { k: "or", items: flags };
    }
    return this.unsupported(`GROUPMATCH 无法解析 @ ${this.where}`);
  }

  /** 把一个已分词的标识符 token 当作 `primary()` 求值（GROUPMATCH 候选用）。 */
  private primaryFrom(tok: Tok): OutfitCond {
    if (tok.t !== "id") return { k: "unsupported", why: "非标识符候选" };
    if (tok.v.includes(":")) return this.field(tok.v);
    return this.unsupported(`GROUPMATCH 候选是裸标识符 ${tok.v} @ ${this.where}`);
  }

  /**
   * `INRANGE(被测值, 下界, 上界)`。
   *
   * **参数顺序是查实的**：`COMMON.ERB:3961` 的包装函数
   * `RETURNF INRANGE(ARG:0, MIN(ARG:1, ARG:2), MAX(ARG:1, ARG:2))` 把
   * **第 2、3 参数**用 MIN/MAX 排序当端点，说明它们是上下界，第 1 个才是
   * 被测值。写反了会把「5~7 点」变成「5 点以上」。
   *
   * 被测值只支持四种可静态寻址的槽位；`INRANGE(LOCAL, 1, 3)` 这种依赖
   * 运行期局部变量的落 unsupported（求值 false），不猜。
   */
  private inrange(args: Tok[]): OutfitCond {
    const nums = args.filter((a) => a.t === "num").map((a) => (a as { v: number }).v);
    if (nums.length < 2) return this.unsupported("INRANGE 参数不足");
    const lo = nums[nums.length - 2]!;
    const hi = nums[nums.length - 1]!;
    const subject = args.find((a) => a.t === "id")?.v ?? "";
    const dt = /^(DAY|TIME):(\d+)$/u.exec(subject);
    if (dt) {
      return dt[1] === "DAY" ? { k: "dayIn", n: Number(dt[2]), lo, hi }
        : { k: "timeIn", n: Number(dt[2]), lo, hi };
    }
    if (/^NUDITYCHECK$/u.test(subject)) return { k: "nudityCheckIn", lo, hi };
    // `CFLAG:CHARA:<名字>` —— CHARA 换成调用者的角色号，名字交给 CFLAG 名字表
    const cf = /^CFLAG:(?:CHARA|\d+):(.+)$/u.exec(subject);
    if (cf) {
      const id = cflagIndex(cf[1]!);
      return id === undefined
        ? this.unsupported(`INRANGE 的 CFLAG 名字未解析: ${cf[1]!}`)
        : { k: "cflagIn", id, lo, hi };
    }
    return this.unsupported(`INRANGE 被测值无法静态求值: ${subject}`);
  }

  private field(path: string): OutfitCond {
    const parts = path.split(":");
    const head = parts[0]!;
    // `CFLAG:<n|CHARA>:差し替え適用` —— 替换包选择
    if (head === "CFLAG") {
      const last = parts[parts.length - 1]!;
      if (last === "差し替え適用" && parts.length === 3) return { k: "variantTruthy" };
      // 三段 `CFLAG:CHARA:睡眠` 和两段 `CFLAG:291` 都合法：两段式省略了
      // 角色位，语义就是「当前角色」（`Chara_data_9_夢美.ERB:250`）。
      const scoped = parts.length === 3 && (parts[1] === "CHARA" || /^\d+$/.test(parts[1]!));
      const bare = parts.length === 2;
      if (scoped || bare) {
        const token = scoped ? parts[2]! : parts[1]!;
        const id = this.slotIndex("CFLAG", token);
        if (id !== undefined) return { k: "cflagTruthy", id };
      }
      return this.unsupported(`CFLAG 路径 ${path}`);
    }
    if (head === "EQUIP") return { k: "equipTruthy", slot: parts[parts.length - 1]! };
    if (head === "TEQUIP") return { k: "tequipTruthy", name: parts[parts.length - 1]! };
    if (head === "TCVAR") return { k: "tcvarTruthy", name: parts[parts.length - 1]! };
    if (head === "TALENT") return { k: "talentTruthy", name: parts[parts.length - 1]! };
    if (head === "TFLAG") {
      const id = this.slotIndex("TFLAG", parts[parts.length - 1]!);
      return id === undefined ? this.unsupported(`TFLAG 路径 ${path}`) : { k: "tflagTruthy", id };
    }
    if (head === "ABL") {
      // `ABL:CHARA:14`（字面下标）与 `ABL:CHARA:露出癖`（名字）两种都收。
      // 注意**绝不能**当 `always`：14 号槽是「露出癖」，是个真条件。
      const last = parts[parts.length - 1]!;
      const id = parts.length === 3 ? this.slotIndex("Abl", last) : undefined;
      return id === undefined ? this.unsupported(`未知字段 ${path}`) : { k: "ablTruthy", id };
    }
    if (head === "FLAG") {
      const last = parts[parts.length - 1]!;
      // 上游同一个 FLAG 有两种拼法：`立絵種類`(1495 处) 和 `立ち絵種類`(49 处)。
      // 少认一种，那 49 处就全落 unsupported。名字表里两者都是 1047。
      if (last === "立絵種類" || last === "立ち絵種類") return { k: "flagFace" };
      const n = this.slotIndex("FLAG", last);
      if (n === undefined) return this.unsupported(`FLAG 路径 ${path}`);
      return { k: "flagTruthy", n };
    }
    if (head === "DAY" || head === "TIME") {
      // 数字槽位（`DAY:2`）或 `AutoConst_DAY.ERH` 里的名字槽位（`DAY:日付`）
      const raw = parts[1];
      const n = Number(raw);
      if (raw !== undefined && Number.isFinite(n)) {
        return head === "DAY" ? { k: "dayEq", n, v: 0 } : { k: "timeEq", n, v: 0 };
      }
      const byName = raw === undefined ? undefined : varIndex(head, raw);
      if (byName !== undefined) {
        return head === "DAY" ? { k: "dayEq", n: byName, v: 0 } : { k: "timeEq", n: byName, v: 0 };
      }
      return this.unsupported(`${head} 路径 ${path}`);
    }
    return this.unsupported(`未知字段 ${path}`);
  }

  /**
   * 槽位 token → 数字下标。token 可以已经是数字，也可以是名字。
   *
   * 名字查不到时返回 undefined（→ unsupported → 求值 false），
   * **绝不**退化成 0 —— `CFLAG:CHARA:睡眠` 当成 `CFLAG:0` 会去读一个
   * 完全不相干的变量，让规则误命中、画出错的立绘。
   */
  private slotIndex(family: string, token: string): number | undefined {
    const n = Number(token);
    if (Number.isFinite(n)) return n;
    return varIndex(family, token);
  }
}

function parseCond(text: string, where: string): OutfitCond {
  return new Parser(tokenize(text), where).parse();
}

// ---------------------------------------------------------------------------
// token 解析（含 ERB 行内条件表达式）
// ---------------------------------------------------------------------------

/** `%\@ A ? X # Y\@%` / `%\$@ A ? X # Y%` —— 上游行内条件。 */
const INLINE = /^%\$?@?\s*([^?]+?)\s*\?\s*([^#]+?)\s*#\s*([^%]+?)\s*\\?@?%?$/u;

function parseToken(raw: string, where: string): OutfitToken {
  let s = stripErbComment(raw).trim();
  s = s.replace(/^%\$?@?\s*/u, "").replace(/\s*\\@\s*%?\s*$/u, "").replace(/%$/u, "");
  if (s.startsWith("_")) return s.slice(1);
  if (s.startsWith("\"") && s.endsWith("\"")) return s.slice(1, -1);
  const inline = INLINE.exec(stripErbComment(raw).trim());
  if (inline) {
    return {
      when: parseCond(inline[1]!, where),
      then: stripQuotes(inline[2]!),
      otherwise: stripQuotes(inline[3]!),
    };
  }
  return stripQuotes(s);
}

function stripQuotes(s: string): string {
  const t = s.trim();
  return t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t;
}

/**
 * `CASE` 头的取值列表。
 *
 * Emuera 允许三种写法，本函数统一成区间数组：
 * - `CASE 0`      → [{lo:0, hi:0}]
 * - `CASE 0 TO 3` → [{lo:0, hi:3}]
 * - `CASE 0,1`    → [{lo:0,hi:0}, {lo:1,hi:1}]（逗号并列，实测存在）
 */
function parseCaseValues(line: string): Array<{ lo: number; hi: number }> | undefined {
  const m = /^CASE\s+(.+)$/u.exec(line);
  if (!m) return undefined;
  const out: Array<{ lo: number; hi: number }> = [];
  for (const part of m[1]!.split(",")) {
    const t = part.trim();
    if (!t) continue;
    const range = /^(-?\d+)\s+TO\s+(-?\d+)$/u.exec(t);
    if (range) {
      out.push({ lo: Number(range[1]), hi: Number(range[2]) });
      continue;
    }
    if (!/^-?\d+$/u.test(t)) return undefined;
    out.push({ lo: Number(t), hi: Number(t) });
  }
  return out.length ? out : undefined;
}

// ---------------------------------------------------------------------------
// 函数体（控制流）解析
// ---------------------------------------------------------------------------

/**
 * 块终止符：这些行不由本层消费，交给调用者。
 *
 * `{` / `}` **不在**这里——它们是透明标记，见 `statement()`。
 */
const TERMINATOR = /^(ELSEIF\s+|ELSE$|ENDIF$|CASE\s|CASEELSE$|ENDSELECT$)/u;

/**
 * 与「选哪个服装 token」无关的副作用语句。
 *
 * 最典型的是 OWO / EagloV 的**运行期图层合成**：角色 140 的 `@IMAGE_I140_特殊服装`
 * 里会 `LOCAL = 0` 然后 `CALL 画像合成(LOCAL, "140OWO_服躯_裸_逆兔女郎")`，
 * 在运行期注册一张合成好的精灵图。这些不写 `RESULTS`，对条件树没有影响。
 *
 * 跳过它们是安全的，理由是**覆盖率自检**：抽取器会核对
 * 「源函数体里 `RESULTS =` 的条数 == 抽出的规则条数」，少一条就构建失败。
 * 所以「跳过块」不可能悄悄吃掉一个 token。
 */
const SIDE_EFFECT_ONLY =
  /^(?:LOCAL|LOCALRESULT|CALL|CALLF|TRYCCALL|TRYCALL|CALLFORM|SET|SPLIT|PRINT\w*|DEBUG\w*|VARSET|RESETDATA|追加|REPLACE|STRLEN|MATH|SUIT|RAND|TOSTR|TOINT)\b/u;

/** 括号是否配平（用来判断条件是否跨行续写）。 */function parensBalanced(s: string): boolean {
  let depth = 0;
  for (const c of s) {
    if (c === "(") depth++;
    else if (c === ")") depth--;
  }
  return depth <= 0;
}

function isAnd(a: OutfitCond, b: OutfitCond): OutfitCond {
  if (a.k === "always") return b;
  if (b.k === "always") return a;
  return { k: "and", items: [a, b] };
}

class BodyParser {
  readonly rules: OutfitRule[] = [];
  /** 进入当前语句路径的条件（栈）。 */
  private readonly stack: OutfitCond[] = [];

  constructor(
    private readonly body: string[],
    private readonly charaNum: number,
    private readonly baseLine: number,
    private readonly fileLabel: string,
    readonly unsupportedHits: Map<string, number>,
  readonly skipped: string[] = [],
  ) {}

  private at(i: number): string {
    // body[0] 对应源文件第 baseLine + 2 行（1-based）
    return `${this.fileLabel}:${this.baseLine + 2 + i}`;
  }

  private current(): OutfitCond {
    if (this.stack.length === 0) return { k: "always" };
    return this.stack.reduce<OutfitCond>((acc, c) => isAnd(acc, c), { k: "always" });
  }

  private note(cond: OutfitCond): void {
    const hits = this.unsupportedHits;
    const walk = (c: OutfitCond): void => {
      if (c.k === "unsupported") hits.set(c.why, (hits.get(c.why) ?? 0) + 1);
      if (c.k === "and" || c.k === "or") c.items.forEach(walk);
      if (c.k === "not") walk(c.item);
    };
    walk(cond);
  }

  private emit(token: OutfitToken, where: string): void {
    const cond = this.current();
    this.note(cond);
    if (typeof token !== "string") this.note(token.when);
    this.rules.push({ token, when: cond });
    void where;
  }

  /**
   * 条件可以跨行续写，两种写法都要吃：
   *
   * 1. 括号没配平 / 行尾是悬空运算符（`&&`、`||`）就继续拼下一行：
   *    ```
   *    IF (A &&
   *        C)
   *    ```
   * 2. `{` … `}` 包住**整个分支头**（Emuera 多行条件）：
   *    ```
   *    ELSEIF X
   *        RESULTS = _…
   *    {
   *    ELSEIF (A &&
   *             B) &&
   *             C
   *    }
   *        …
   *    ```
   *    `{` 单独占一行、跟在**上一个分支体之后**，所以它属于下一个分支头。
   *    这里一路吃到配平的 `}` 为止，返回的下标指向 `}` 那一行。
   *
   * 返回拼好的文本和**最后一行**的下标（块体起点 = end + 1）。
   */
  private joinCondition(i: number, first: string): { text: string; end: number } {
    let text = first;
    let end = i;
    for (;;) {
      if (end + 1 >= this.body.length) break;
      // 括号没配平，或行尾是悬空运算符 → 条件还没写完，继续吃下一行
      const dangling = /(?:&&|\|\|)$/u.test(text);
      if (!dangling && parensBalanced(text)) break;
      end += 1;
      text += ` ${this.body[end]!.trim()}`;
    }
    if (!parensBalanced(text)) {
      throw new Error(`条件括号没配平 @ ${this.at(i)}: ${text.slice(0, 160)}`);
    }
    return { text, end };
  }

  /** 消费直到块终止符或函数体结束；**不**消费终止符本身。 */
  private block(i: number, depth = 0): number {
    if (TRACE) console.error(`${"  ".repeat(depth)}block(${i})`);
    while (i < this.body.length) {
      const line = this.body[i]!.trim();
      if (TERMINATOR.test(line)) {
        if (TRACE) console.error(`${"  ".repeat(depth)}  stop at ${i}: ${JSON.stringify(line)}`);
        return i;
      }
      if (/^END/u.test(line) && TRACE) {
        console.error(
          `${"  ".repeat(depth)}  !! END 行没被识别为终止符: ${JSON.stringify(line)} ` +
          `codes=[${[...line].map((c) => c.codePointAt(0)!.toString(16)).join(" ")}] ` +
          `test=${TERMINATOR.test(line)} flags=${TERMINATOR.flags} re=${TERMINATOR.source} ` +
          `inline=${/^(ELSEIF\s+|ELSE$|ENDIF$|CASE\s|CASEELSE$|ENDSELECT$)/u.test(line)}`,
        );
      }
      i = this.statement(i, depth + 1);
    }
    return i;
  }

  /** 消费恰好一条语句（可能是一个完整块）。 */
  private statement(i: number, depth = 0): number {
    const raw = this.body[i]!;
    const line = raw.trim();
    const at = this.at(i);
    if (TRACE) console.error(`${"  ".repeat(depth)}stmt(${i}) ${JSON.stringify(line)}`);

    if (!line) return i + 1;
    if (line.startsWith(";") || line.startsWith("#")) return i + 1;

    // `[SKIPSTART]` … `[SKIPEND]` 是 eraTW 版 Emuera 的**加载期注释块**：
    // 引擎词法表里 `SKIPSTART` / `SKIPEND` 就紧挨着 `IF` / `ELSEIF` / `ELSE`，
    // 所以整段在运行期不执行。上游作者也这么用它（`Chara_data_59_小悪魔.ERB:214`
    // 那个块包着「KOJO_IMAGE 接口示例」，作者注释写明是留着当范例的）。
    //
    // 整块**不解析**（里面的代码可能是故意写坏的），也不计入覆盖率期望值。
    if (/^\[SKIPSTART\]/u.test(line)) {
      let j = i + 1;
      while (j < this.body.length && !/^\[SKIPEND\]/u.test(this.body[j]!.trim())) j++;
      if (j >= this.body.length) throw new Error(`[SKIPSTART] 没有 [SKIPEND] 闭合 @ ${at}`);
      this.skipped.push(`${at}: [SKIPSTART..SKIPEND] ${j - i - 1} 行（运行期不执行）`);
      return j + 1;
    }
    if (/^\[SKIPEND\]/u.test(line)) {
      throw new Error(`孤立的 [SKIPEND]（没有配对的 [SKIPSTART]）@ ${at}`);
    }

    // `{` / `}` 是**透明标记**，直接跳过。
    //
    // 上游有两种用法，实测都是透明的：
    //  - `Chara_data_10_萃香.ERB:200-205`：`{` 紧跟在一个分支体之后，里面是
    //    下一个 `ELSEIF` 的跨行条件 —— 跳过 `{` 后它就是普通分支头。
    //  - `Chara_data_26_紫.ERB:180-186`：`{` 里面是一个完整 `IF`，而它的
    //    `ELSEIF` 链**延伸到 `}` 之后**（`:188` 起）—— 跳过 `{}` 后
    //    IF 链就是普通的一条。
    if (line === "{" || line === "}") return i + 1;

    if (/^VARSET\b/u.test(line)) return i + 1;
    if (/^RETURN\b/u.test(line)) return i + 1;

    // 与「选哪个 token」无关的副作用语句：跳过，但**记录**。
    // 典型是 OWO / EagloV 的运行期图层合成（`LOCAL = 0` + `CALL 画像合成(…)`
    // 注册一张合成好的精灵图）。它们不写 RESULTS，所以对条件树没有影响；
    // 万一某个 RESULTS 藏在里面，下面的覆盖率自检（源里 RESULTS= 的条数
    // 必须等于抽出的规则数）会立刻失败，不会静默丢。
    if (SIDE_EFFECT_ONLY.test(line)) {
      this.skipped.push(`${this.at(i)}: ${line}`);
      return i + 1;
    }

    // 无条件循环块：循环体不引入条件，递归消费掉。
    // 必须显式处理，否则循环体会被当成兄弟语句解析，条件作用域会泄漏。
    const loop = /^(LOOP|FOR|WHILE)\b/u.exec(line);
    if (loop) {
      this.skipped.push(`${this.at(i)}: ${line}`);
      const closer = new RegExp(`^END${loop[1]!}\\b`, "u");
      let j = i + 1;
      while (j < this.body.length && !closer.test(this.body[j]!.trim())) {
        j = this.statement(j, depth + 1);
      }
      return j + 1;
    }

    const res = /^RESULTS(?:\s*=|:\d+\s*=)\s*(.+)$/u.exec(line);
    if (res) {
      this.emit(parseToken(res[1]!, at), at);
      return i + 1;
    }

    // Emuera 用 `{` … `}` 包一个跨行条件（`{` 单独占一行）：
    // ```
    // ELSEIF (!EQUIP:CHARA:上半身上着１ && !EQUIP:CHARA:上半身上着２ &&
    // {
    //          !EQUIP:CHARA:外搭 && … && EQUIP:CHARA:下半身内衣２ != 0
    // }
    // ```
    // 这**不是**作用域块，是条件续写，所以要拼进条件文本而不是当成语句。
    // `}` 留在 TERMINATOR 里只作保险：万一有裸 `}`，让块停下来报错，
    // 而不是被当成普通语句吞掉。
    if (line === "{") {
      const ctx = this.body
        .slice(Math.max(0, i - 4), i + 4)
        .map((l, k) => `      ${Math.max(0, i - 4) + k}| ${l}`)
        .join("\n");
      throw new Error(
        `孤立的 { —— 上游的 { } 是条件续写，必须紧跟在 IF/ELSEIF/SIF 头之后\n  上下文:\n${ctx}`,
      );
    }

    // SIF 只包裹紧随其后的**一条**语句 —— 作用域必须收窄，
    // 否则后面的兄弟语句会全部继承这个条件（条件放宽 = 画错图）。
    const sif = /^SIF\s+(.+)$/u.exec(line);
    if (sif) {
      const head = this.joinCondition(i, sif[1]!);
      this.stack.push(parseCond(head.text, at));
      const next = this.statement(head.end + 1, depth + 1);
      this.stack.pop();
      return next;
    }

    const ifHead = /^IF\s+(.+)$/u.exec(line);
    if (ifHead) {
      const head = this.joinCondition(i, ifHead[1]!);
      return this.ifStatement(i, parseCond(head.text, at), depth, head.end);
    }

    const sel = /^SELECTCASE\s+(.+)$/u.exec(line);
    if (sel) {
      const head = this.joinCondition(i, sel[1]!);
      return this.selectStatement(i, head.text, at, depth, head.end);
    }

    const ctx = this.body
      .slice(Math.max(0, i - 6), i + 3)
      .map((l, k) => `      ${Math.max(0, i - 6) + k}| ${l}`)
      .join("\n");
    // 不是控制语句、也不是 RESULTS：当成副作用跳过并**记录**。
    // 这样未知的新语法不会卡死构建，同时 `skipped` 清单让每一次跳过可审。
    // 安全性由覆盖率自检保证：源里 `RESULTS =` 的条数必须等于抽出的规则数。
    if (/^[A-Z\u4e00-\u9fa5]/u.test(line) && !/^RESULTS\b/u.test(line)) {
      this.skipped.push(`${this.at(i)}: ${line}`);
      return i + 1;
    }
    throw new Error(
      `特殊服装函数里有没实现的语句: "${line}" @ ${at} (角色 ${this.charaNum})\n  上下文:\n${ctx}`,
    );
  }

  /**
   * IF / ELSEIF / ELSE / ENDIF。`branch` 是本分支进入时附加的条件。
   *
   * **进出必须严格配平条件栈**，这里踩过两个坑，都直接导致画错图：
   *
   * 1. ELSE 分支忘了 `push(cur)` —— `not(chain)` 算了却没压栈，块体继续
   *    沿用 IF 的条件，于是 `ELSE` 里的 `RESULTS` 被判成「IF 成立时」，
   *    正好画反（`Chara_data_61_妹紅.ERB:143` 的 `SIF DAY:2 == 2`）。
   * 2. 返回前忘了 `stack.length = base` —— 内层 IF 残留的条件泄漏给外层
   *    兄弟分支，同一个例子会多带一个 `FLAG:立絵種類`。
   *
   * 所以整个函数体包在 try/finally 里无条件收栈。
   */
  private ifStatement(i: number, branch: OutfitCond, depth = 0, headEnd = i): number {
    const base = this.stack.length;
    const chain: OutfitCond[] = [branch];
    let cur = branch;
    let j = headEnd + 1;

    try {
      for (;;) {
        this.stack.length = base;
        this.stack.push(cur);
        j = this.block(j, depth + 1);
        if (j >= this.body.length) throw new Error(`IF 未闭合 @ ${this.at(i)}`);

        const head = this.body[j]!.trim();
        const headAt = this.at(j);
        if (/^ENDIF$/u.test(head)) return j + 1;

        if (/^ELSE$/u.test(head)) {
          // ELSE = 前面所有分支条件的取反
          cur = {
            k: "not",
            item: chain.length === 1 ? chain[0]! : { k: "or", items: [...chain] },
          };
          this.stack.length = base;
          this.stack.push(cur);
          const k = this.block(j + 1, depth + 1);
          if (k >= this.body.length) throw new Error(`ELSE 未闭合 @ ${headAt}`);
          const l2 = this.body[k]!.trim();
          if (!/^ENDIF$/u.test(l2)) {
            throw new Error(`ELSE 块后不是 ENDIF，而是 "${l2}" @ ${this.at(k)}`);
          }
          return k + 1;
        }

        const elseIf = /^ELSEIF\s+(.+)$/u.exec(head);
        if (!elseIf) throw new Error(`IF 块里出现意外行 "${head}" @ ${headAt}`);
        const joined = this.joinCondition(j, elseIf[1]!);
        const own = parseCond(joined.text, headAt);
        // ELSEIF 链的**短路语义**：本分支只在前面所有分支都不成立时执行。
        // 所以要把「前序分支条件的取反」显式 AND 进来。
        //
        // 漏掉这一步的后果不是「多几条规则」，而是**画错图**：
        // `Chara_data_10_萃香.ERB:196-219` 里 `_下着` / `_ノーパン下着` /
        // `_固有下着` / `_ノーブラ下着` / `_バニー` 是一条链，只有一条该命中；
        // 不加取反时，穿了内衣的萃香也会命中后面的 `_バニー`。
        //
        // `chain` 存的是**各分支自身**的条件（不是累积后的），ELSE 取反时才对。
        const prev: OutfitCond =
          chain.length === 1 ? chain[0]! : { k: "or", items: [...chain] };
        cur = { k: "and", items: [own, { k: "not", item: prev }] };
        chain.push(own);
        j = joined.end + 1;
      }
    } finally {
      this.stack.length = base;
    }
  }

  /** SELECTCASE / CASE [lo [TO hi]] / CASEELSE / ENDSELECT。 */
  private selectStatement(
    i: number,
    subjectText: string,
    at: string,
    depth = 0,
    headEnd = i,
  ): number {
    const subject = parseSubject(subjectText, at);
    // 先扫一遍收集所有显式 CASE 值，CASEELSE 才有东西可取反
    const cases: Array<{ lo: number; hi: number }> = [];
    for (let j = headEnd + 1; j < this.body.length; j++) {
      const l = this.body[j]!.trim();
      if (/^ENDSELECT$/u.test(l)) break;
      const cv = parseCaseValues(l);
      if (cv) cases.push(...cv);
    }

    const base = this.stack.length;
    let j = headEnd + 1;
    try {
      for (;;) {
        if (j >= this.body.length) throw new Error(`SELECTCASE 未闭合 @ ${at}`);
        // CASE 之间常有整行注释（`CASE 4` 后面一行 `;差し替え画像`），跳过
        if (!this.body[j]!.trim() || this.body[j]!.trim().startsWith(";")) {
          j += 1;
          continue;
        }
        const l = this.body[j]!.trim();
        const lAt = this.at(j);

        if (/^ENDSELECT$/u.test(l)) return j + 1;

        if (/^CASEELSE$/u.test(l)) {
          const neg: OutfitCond = cases.length
            ? { k: "not", item: { k: "or", items: cases.map((c) => subject(c.lo, c.hi, lAt)) } }
            : { k: "always" };
          this.stack.length = base;
          this.stack.push(neg);
          j = this.block(j + 1, depth + 1);
          continue;
        }

        const cv = parseCaseValues(l);
        if (cv) {
          this.stack.length = base;
          this.stack.push(
            cv.length === 1
              ? subject(cv[0]!.lo, cv[0]!.hi, lAt)
              : { k: "or", items: cv.map((c) => subject(c.lo, c.hi, lAt)) },
          );
          j = this.block(j + 1, depth + 1);
          continue;
        }

        throw new Error(`SELECTCASE 块里出现意外行 "${l}" @ ${lAt}`);
      }
    } finally {
      this.stack.length = base;
    }
  }

  parse(): SpecialOutfitTable {
    const end = this.block(0, 0);
    if (end < this.body.length) {
      throw new Error(`函数体末尾有块终止符 "${this.body[end]!.trim()}" @ ${this.at(end)}`);
    }
    return { charaNum: this.charaNum, strategy, rules: this.rules, sourceLine: this.baseLine };
  }
}

function parseSubject(
  expr: string,
  at: string,
): (lo: number, hi: number, where: string) => OutfitCond {
  if (/^NUDITYCHECK\s*\(/u.test(expr)) {
    return (lo, hi) => ({ k: "nudityCheckCase", lo, hi });
  }
  if (/差し替え適用$/u.test(expr)) {
    return (lo, hi) => {
      if (lo === hi) return { k: "variantEq", v: lo };
      return { k: "unsupported", why: `SELECTCASE 差し替え適用 区间 ${lo}..${hi} @ ${at}` };
    };
  }
  // `SELECTCASE DAY:2` —— 按月份切冬夏校服（`Chara_data_139_典.ERB:201`）
  const dt = /^(DAY|TIME):(\d+)$/u.exec(expr.trim());
  if (dt) {
    const n = Number(dt[2]);
    return (lo, hi) => (dt[1] === "DAY" ? { k: "dayIn", n, lo, hi } : { k: "timeIn", n, lo, hi });
  }
  return (_lo, _hi, where) => ({ k: "unsupported", why: `未知 SELECTCASE 主体 "${expr}" @ ${where}` });
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 函数边界
// ---------------------------------------------------------------------------

/**
 * 找出 `@IMAGE_I<n>_特殊服装` 的函数体结束下标。
 *
 * **不能**简单用「下一个以 `@` 开头的行」：上游经常在两个函数之间放一个
 * 顶层的 `[SKIPSTART]`，用来注释掉后面**整个**函数
 * （`Chara_data_61_妹紅.ERB:177` 就把 `@IMAGE_I61_体形` 整段注释了，且没有
 * `[SKIPEND]`）。那样切会把 `[SKIPSTART]` 划进上一个函数体，解析器就会去
 * 找一个永远不存在的 `[SKIPEND]`。
 *
 * 规则：跟控制流嵌套深度，深度归零后再遇到**顶格**的 `@` / `[SKIPSTART]` /
 * `#` 就停；另外深度变负（说明是本函数最后一个 `ENDIF`）也停。
 *
 * `#` 那条要等「已经见过真实语句」之后才算边界 —— 函数头部的
 * `#LOCALSIZE 1` / `#DIM CHARA` 本身就是顶格的
 * （`Chara_data_61_妹紅.ERB:129-131`），不能一上来就截断。
 *
 * 切短了不要紧 —— 覆盖率自检会立刻报「丢规则」；切长了则由解析器在遇到
 * 顶层标记时报错。两边都有兜底。
 */
function functionEnd(lines: string[], startLine: number): number {
  let depth = 0;
  let seenCode = false;
  for (let i = startLine + 1; i < lines.length; i++) {
    const line = lines[i]!;
    const t = line.trim();
    const top = /^\S/u.test(line);
    if (depth === 0 && top) {
      if (/^[@[]/u.test(line)) return i;
      if (seenCode && /^#/u.test(line)) return i;
    }
    if (t && !t.startsWith(";") && !t.startsWith("#") && !/^\[/u.test(t)) seenCode = true;
    if (/^(?:IF|SELECTCASE|FOR|WHILE|LOOP|TRY|DO)\b/u.test(t)) depth++;
    else if (/^(?:ENDIF|ENDSELECT|NEXT|WEND|ENDLOOP|ENDTRY|ENDDO)\b/u.test(t)) depth--;
    if (depth < 0) return i + 1;
  }
  return lines.length;
}

// ---------------------------------------------------------------------------
// 键名 → 数字 id 的生成模块
// ---------------------------------------------------------------------------

/**
 * IR 里的变量键是**数字与中日文名混用**的，而现代 `GameState` 全是
 * `Record<number, number>`。实测同一个槽位有多个上游拼法：
 * `下半身下着２` 与 `下半身内衣２` 都是 6、`外搭` 与 `外衣` 都是 18、
 * `和服` 与 `着物` 都是 14、`連衣裙` 与 `ワンピース` 都是 13。
 *
 * 这张表**从 `AutoConst_*.ERH` 生成而不是手写** —— 那正是抽取器自己解析
 * `[[常量]]` 用的同一份数据，所以别名单一名字对不上的话这里会立刻炸，
 * 不会等到运行期静默读到 0。
 *
 * 任何 IR 里出现、但表里查不到的键 → **构建失败**。不能退化成 0：
 * `EQUIP:CHARA:上半身着衣１` 被当成槽 0 会去读「装饰品」，
 * 让「穿着上衣」的条件恒假，把穿衣角色画成裸体。
 */
async function writeKeyModule(tables: SpecialOutfitTable[]): Promise<void> {
  const FAMILIES = {
    equip: "Equip",
    tequip: "Tequip",
    tcvar: "TCVAR",
    talent: "Talent",
  } as const;

  const out = new Map<string, Map<string, number>>();
  const unresolved: string[] = [];
  const collect = (kind: keyof typeof FAMILIES, key: string, at: string): void => {
    const family = FAMILIES[kind];
    const trimmed = /^-?\d+$/u.test(key) ? null : varIndex(family, key);
    if (trimmed !== null) return; // 名字能解析
    if (/^-?\d+$/u.test(key)) return; // 本来就是数字
    unresolved.push(`${kind} "${key}" @ ${at}`);
  };

  const walk = (cond: OutfitCond, at: string): void => {
    switch (cond.k) {
      case "equipTruthy": case "equipEq": case "equipNe": case "equipMod":
        collect("equip", cond.slot, at); break;
      case "tequipTruthy": case "tequipEq": case "tequipMod":
        collect("tequip", cond.name, at); break;
      case "tcvarTruthy": case "tcvarEq": case "tcvarMod":
        collect("tcvar", cond.name, at); break;
      case "talentTruthy": case "talentCmp":
        collect("talent", cond.name, at); break;
      default: break;
    }
    if (cond.k === "and" || cond.k === "or") cond.items.forEach((c) => walk(c, at));
    if (cond.k === "not") walk(cond.item, at);
  };
  for (const table of tables) {
    const at = `Chara_data_${table.charaNum} @ ${table.sourceLine + 1}`;
    for (const rule of table.rules) walk(rule.when, at);
  }
  if (unresolved.length > 0) {
    throw new Error(
      `build-special-outfit: IR 里有 ${unresolved.length} 个变量名在 AutoConst 表里查不到，` +
        `运行期会退化成槽 0（读到不相干的变量）:\n      ${unresolved.slice(0, 20).join("\n      ")}`,
    );
  }

  for (const [kind, family] of Object.entries(FAMILIES)) {
    const tbl = upstreamVarNames.get(family);
    if (!tbl) throw new Error(`build-special-outfit: AutoConst_${family}.ERH 没读到`);
    out.set(kind, tbl);
  }

  const body = `/* eslint-disable */
// 自动生成 —— 不要手改。源：eratw-sub-modding-main/ERB/Headers/AutoConst_*.ERH
// 生成器：modernization/scripts/build-special-outfit.ts（writeKeyModule）
//
// 用途：把特殊服装 IR 里的「中日文变量名」解析成现代 GameState 用的数字下标。
// 同一槽位可能有多个上游拼法（例：\`下半身下着２\` 与 \`下半身内衣２\` 都是 6），
// 这里保留全部拼法，运行期按名字查表即可，不必在代码里硬编码别名。
//
// 本文件由构建期保证与 IR 一致：IR 里出现而这里没有的名字会让构建失败。

${[...out].map(([kind, tbl]) => {
  const rows = [...tbl].sort((a, b) => a[0].localeCompare(b[0], "zh"));
  return `/** \`${kind}\` 的名字 → 下标（${rows.length} 个名字）。 */\n` +
    `export const ${kind.toUpperCase()}_ID_BY_NAME: Readonly<Record<string, number>> = {\n` +
    rows.map(([name, id]) => `  ${JSON.stringify(name)}: ${id},`).join("\n") +
    `\n};`;
}).join("\n\n")}

/**
 * 解析一个可能带引号的变量名（IR 里既有 \`"10"\` 也有 \`10\`）。
 * 查不到返回 undefined —— 调用方**必须** fail-closed，绝不能当 0。
 */
export function outfitKeyId(
  table: Readonly<Record<string, number>>,
  key: string,
): number | undefined {
  if (/^-?\\d+$/u.test(key)) return Number(key);
  return table[key];
}
`;
  await fs.mkdir(path.dirname(KEYS_OUT_FILE), { recursive: true });
  await fs.writeFile(KEYS_OUT_FILE, body, "utf-8");
}

async function main(): Promise<void> {
  await loadUpstreamConstants();
  await loadUpstreamVarNames();
  const files = (await fs.readdir(CHARA_DIR)).filter((f) => /^Chara_data_\d+.*\.ERB$/u.test(f));
  const tables: SpecialOutfitTable[] = [];
  const unsupportedHints = new Map<string, number>();
  const skippedAll = new Set<string>();
  let totalResults = 0;

  for (const file of files) {
    const text = await fs.readFile(path.join(CHARA_DIR, file), "utf-8");
    const lines = text.split(/\r?\n/u);
    const charaNum = Number(/Chara_data_(\d+)/u.exec(file)?.[1]);
    if (!Number.isFinite(charaNum)) continue;

    for (let i = 0; i < lines.length; i++) {
      if (!/^@IMAGE_I\d+_特殊服装\(/u.test(lines[i]!.trim())) continue;
      const startLine = i;
      const end = functionEnd(lines, startLine);
      const body = lines.slice(startLine + 1, end);
      // 预先标出 `[SKIPSTART]…[SKIPEND]` 覆盖的行下标，供覆盖率自检排除。
      const skipRegion = new Set<number>();
      for (let k = 0; k < body.length; k++) {
        if (!/^\[SKIPSTART\]/u.test(body[k]!.trim())) continue;
        let e = k + 1;
        while (e < body.length && !/^\[SKIPEND\]/u.test(body[e]!.trim())) e++;
        for (let m = k; m <= e && m < body.length; m++) skipRegion.add(m);
        k = e;
      }
      // 覆盖率自检：函数体里每一条 RESULTS 都要进 rules。
      // 少一条 = 少一套美术（静默），所以这里直接失败而不是打日志。
      // `[SKIPSTART]…[SKIPEND]` 内的 RESULTS 运行期不执行，不计入。
      //
      // 注意必须单趟遍历：不能写成 `filter(...).filter((_, i) => ...)`，
      // 第二个 filter 拿到的 i 是**中间数组**的下标，不再是 body 下标。
      let expected = 0;
      for (let k = 0; k < body.length; k++) {
        if (skipRegion.has(k)) continue;
        if (/^RESULTS(?::\d+)?\s*=/u.test(body[k]!.trim())) expected++;
      }
      const parser = new BodyParser(body, charaNum, startLine, file, unsupportedHints);
      const table = parser.parse();
      for (const s of parser.skipped) skippedAll.add(s);
      if (table.rules.length !== expected) {
        throw new Error(
          `${file}:${startLine + 1} 抽取丢规则: 源里 RESULTS= 有 ${expected} 条，抽出 ${table.rules.length} 条`,
        );
      }
      totalResults += table.rules.length;
      tables.push(table);
      i = end - 1;
    }
  }

  tables.sort((a, b) => a.charaNum - b.charaNum || a.sourceLine - b.sourceLine);
  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
  await fs.writeFile(OUT_FILE, `${JSON.stringify(tables, null, 1)}\n`, "utf-8");
  await writeKeyModule(tables);

  const tokens = new Map<string, number>();
  for (const t of tables) for (const r of t.rules) {
    const k = typeof r.token === "string" ? r.token : `${r.token.then}|${r.token.otherwise}`;
    tokens.set(k, (tokens.get(k) ?? 0) + 1);
  }

  console.log(`build-special-outfit: ${tables.length} 个角色 / ${totalResults} 条规则 / ${tokens.size} 个不同词`);
  console.log(`  strategy = ${strategy}   -> ${path.relative(path.resolve(here, "../.."), OUT_FILE)}`);
  if (unsupportedHints.size) {
    // 按「去掉 @ 位置后的类别」聚合：位置是噪声，类别才是待办条目。
    const byKind = new Map<string, number>();
    const sample = new Map<string, string>();
    for (const [why, n] of unsupportedHints) {
      const kind = why.replace(/\s*@\s*.*$/u, "").trim();
      byKind.set(kind, (byKind.get(kind) ?? 0) + n);
      if (!sample.has(kind)) sample.set(kind, why);
    }
    const total = [...byKind.values()].reduce((a, b) => a + b, 0);
    console.log(
      `\n⚠️ ${byKind.size} 类条件尚未实现，共 ${total} 处（求值 false = 少画一张立绘，不会画错）：`,
    );
    for (const [kind, n] of [...byKind.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`  ${String(n).padStart(4)}  ${kind}\n         e.g. ${sample.get(kind)}`);
    }
  } else {
    console.log("  全部条件均已支持。");
  }
  if (skippedAll.size) {
    console.log(
      `\nℹ️ 跳过 ${skippedAll.size} 条与选 token 无关的副作用语句（OWO/EagloV 运行期图层合成等）。`,
    );
    for (const s of [...skippedAll].slice(0, 8)) console.log(`     ${s}`);
  }
}

void main();
