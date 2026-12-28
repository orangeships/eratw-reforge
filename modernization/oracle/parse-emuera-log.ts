/**
 * parse-emuera-log.ts — 前端输出 oracle: 从 emuera.log 提取"原版一屏该显示什么"。
 *
 * 动机 (用户 2026-06-23): 状态数值对 ≠ 玩家看到的对。原版每回合输出非常丰富——
 * 场景描述、今日运势、状态条、命令菜单、角色行动口上、离场提示——这些"氛围/演出
 * 层"才是"像不像 eraTW"的关键，而我们的状态 oracle (BASE/CFLAG/PALAM) 完全看不到
 * 它们。emuera.log 记录了玩家屏幕的完整文本流 (含 <shape> 血条绘制 / <img> 立绘 /
 * 文字)，是现成的前端输出真相。
 *
 * 这个解析器把 log 的一屏界面拆成结构化的「应显示元素清单」，让前端知道自己缺哪些
 * 元素 (比如缺了今日运势、缺了场景天气描述、缺了角色离场提示)。
 *
 * 这是 oracle/诊断工具，不改游戏。输出供人对照，不做断言。
 *
 * 元素分类 (从 emuera.log 实测):
 *   - sceneTitle  场景标题+清洁度   "伊川的仓库 清洁度:最高"
 *   - statusBar   角色状态条         "伊川 体(3100)气(3200)酒(0)精(1445)清醒梆硬 1000"
 *   - fortune     今日运势           "伊川：<今日运势：377>"
 *   - sceneDesc   场景描述 (◆ 开头)  "◆将不怎么用的储物间收拾出来…"
 *   - actCom      Act_COM 命令菜单   "休憩[403]日记本[406]…"
 *   - exCom       Ex_COM 命令菜单    "移动[400]外出[405]…"
 *   - lastCommand 上回指令           "＜上回指令:移動＞"
 *   - dialogue    口上/角色台词/旁白  (◇/「」/角色名: 开头的文字)
 *   - mapAscii    ASCII 地图          (■田┃ 等制表符画)
 *   - divider     分区线/标题栏       (▼[－][Status] / ===== 等)
 *   - image       立绘                <img src='...'>
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface ScreenElement {
  kind:
    | "sceneTitle" | "statusBar" | "fortune" | "sceneDesc"
    | "actCom" | "exCom" | "lastCommand" | "dialogue"
    | "mapAscii" | "divider" | "image" | "text";
  text: string;
  line: number;
}

/** Strip Emuera inline render tags (<shape>/<img>/<space>) to recover the text. */
function stripTags(raw: string): string {
  return raw
    .replace(/<shape[^>]*>/g, "")
    .replace(/<img[^>]*src=['"]?([^'">]*)['"]?[^>]*>/g, "")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .trimEnd();
}

/** Does the line contain an <img> tag (a 立绘 / sprite)? */
function imageSrc(raw: string): string | null {
  const m = raw.match(/<img\s+src=['"]?([^'">\s]+)/i);
  return m ? m[1]! : null;
}

const BAR_CHARS = /[▅█]/;
const CJK = /[一-鿿぀-ヿ]/;
const MAP_CHARS = /[■田┃┏┓┗┛━┳┻┫┣≡∽оノ◎]/;

/** Classify one (tag-stripped) screen line. */
function classify(raw: string, lineNo: number): ScreenElement | null {
  if (imageSrc(raw)) return { kind: "image", text: imageSrc(raw)!, line: lineNo };
  const t = stripTags(raw).trim();
  if (!t) return null;

  // dividers / section bars: ▼[－][Status], ===, ---, ▼[－] Ex_COM
  if (/^[=\-]{3,}/.test(t) || /^▼\[/.test(t) || /={5,}/.test(t)) {
    // Act_COM / Ex_COM headers are dividers but we tag the command list lines
    // below; the header line itself stays a divider.
    return { kind: "divider", text: t, line: lineNo };
  }
  // 今日运势
  if (/今日运势|今日運勢|運勢|运势/.test(t)) return { kind: "fortune", text: t, line: lineNo };
  // 状态条 (含血条字符)
  if (BAR_CHARS.test(t)) return { kind: "statusBar", text: t, line: lineNo };
  // 上回指令
  if (/＜上回指令|<上回指令|前回コマンド/.test(t)) return { kind: "lastCommand", text: t, line: lineNo };
  // 场景描述 (◆ 开头)
  if (/^◆/.test(t)) return { kind: "sceneDesc", text: t.replace(/^◆/, "").trim(), line: lineNo };
  // 命令菜单行: 含 [数字] 的多命令行 (休憩[403]日记本[406]…)
  if (/\[\d{2,4}\]/.test(t) && (t.match(/\[\d{2,4}\]/g)?.length ?? 0) >= 1 && !/^\[\s*\d+\]\s/.test(t)) {
    // Act_COM 区命令 vs Ex_COM 区命令 — caller groups by preceding divider;
    // here we tag generically as actCom (refined in extractScreen by context).
    return { kind: "actCom", text: t, line: lineNo };
  }
  // ASCII 地图 (大量制表符/地图字符)
  if ((t.match(MAP_CHARS)?.length ?? 0) >= 3) return { kind: "mapAscii", text: t, line: lineNo };
  // 口上/台词: 「」/◇/角色名： 开头
  if (/「.*」|^◇|^[一-鿿]{1,6}[：:]/.test(t)) return { kind: "dialogue", text: t, line: lineNo };
  // 场景标题+清洁度 (含 清洁度/清潔度)
  if (/清洁度|清潔度/.test(t)) return { kind: "sceneTitle", text: t, line: lineNo };
  // 其余含中日文的当 text
  if (CJK.test(t)) return { kind: "text", text: t, line: lineNo };
  return null;
}

/**
 * Parse emuera.log into a flat list of screen elements (tag-stripped, classified).
 * Refines actCom→exCom by the Ex_COM divider boundary.
 */
export function parseEmueraLog(text: string): ScreenElement[] {
  const lines = text.split(/\r?\n/);
  const out: ScreenElement[] = [];
  let inExCom = false;
  for (let i = 0; i < lines.length; i++) {
    const el = classify(lines[i]!, i + 1);
    if (!el) continue;
    if (el.kind === "divider") {
      if (/Ex_COM/.test(el.text)) inExCom = true;
      else if (/Act_COM/.test(el.text)) inExCom = false;
    }
    if (el.kind === "actCom" && inExCom) el.kind = "exCom";
    out.push(el);
  }
  return out;
}

/** Summary: count of each element kind + the distinct sample texts. */
export function summarizeScreen(elements: ScreenElement[]): Record<string, { count: number; samples: string[] }> {
  const acc: Record<string, { count: number; samples: string[] }> = {};
  for (const el of elements) {
    const e = (acc[el.kind] ??= { count: 0, samples: [] });
    e.count++;
    if (e.samples.length < 3 && el.text) e.samples.push(el.text.slice(0, 80));
  }
  return acc;
}

// --- CLI: node/tsx parse-emuera-log.ts [path] ------------------------------
// (Windows-safe entry check: compare resolved basenames, not file:// URL.)
const invoked = process.argv[1]?.replace(/\\/g, "/").endsWith("parse-emuera-log.ts");
if (invoked) {
  const logPath = process.argv[2]
    ? resolve(process.argv[2])
    : resolve(import.meta.dirname, "../../eratw-sub-modding-main/emuera.log");
  let raw = readFileSync(logPath, "utf-8");
  if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
  const elements = parseEmueraLog(raw);
  const summary = summarizeScreen(elements);
  console.log(`emuera.log: ${elements.length} 个界面元素\n`);
  console.log("=== 应显示元素清单 (按类型) ===");
  const order = ["sceneTitle", "statusBar", "fortune", "sceneDesc", "lastCommand", "actCom", "exCom", "dialogue", "mapAscii", "image", "divider", "text"];
  for (const kind of order) {
    const s = summary[kind];
    if (!s) continue;
    console.log(`\n[${kind}] ×${s.count}`);
    for (const sample of s.samples) console.log(`   ${sample}`);
  }
}
