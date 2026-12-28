/**
 * build-dishes — extract the DISHDATA 料理 menu (101-355, ~174 通用菜) from
 * `ERB/コマンド関連/COMF/日常系/DISHDATA.ERB` into
 * `web/app/game/dishes.bundle.json`, consumed by `runtime/state/dish-menu.ts`
 * (COMF413 料理を作る real menu — the P1 cook slice).
 *
 * Upstream shape (per dish, inside `@DISHDATA`'s SELECTCASE DISH_NUM):
 *
 *   CASE 101
 *       DISH_NAME = 飯団
 *       CALL 材料設定("汎用")
 *       DISH_TASTE = 和食/米/咸/简易/質素/機能的/家庭的/
 *       DISH_TIME = 10
 *       DISH_COMMENT = 将米饭握成球型…
 *
 * **DISH_TYPE / TYPECHECK derivation** (the crux — verified against
 * DISHDATA.ERB:1121-1156):
 *   - A dish may set `TYPECHECK = 軽食|主食|甜点` explicitly (跳蛋 351-355 do).
 *   - Otherwise TYPECHECK defaults by DISH_NUM range:
 *       101 TO 200 → 軽食 / 201 TO 300 → 主食 / 301 TO 350 → 甜点.
 *   - `SKILL_LV` default by type when not set: 軽食 0 / 主食 2 / 甜点 3.
 *   - `DISH_TIME` default by type when not set: 軽食 20 / 主食 40 / 甜点 40.
 *   - `DISH_MAXLIMIT` default 120.
 *
 * **材料設定 (ingredient category → ITEM ids)** — verified DISHDATA:1216-1252:
 *   - `汎用/泛用` → 高级食材 / 优质食材 / 平价食材
 *   - `魚/鱼`     → 好吃的魚 / 魚
 *   - `虫`        → 稀有昆虫 / 虫
 *   - `卵`        → 卵 / 奇妙な卵
 *   - `作成不能`   → none (shown but uncookable)
 *   - else       → the explicit item-name list, resolved via Item.csv.
 *   - 卵/ taste → 少女の卵 fallback ingredient (DISHDATA:1111-1118).
 *   The player owning ANY one ingredient can cook it (`RESULT=10`).
 *
 * **Deferred (P2+):** 400+ 固有料理 (角色 SP dishes, kojo-provided) — skipped.
 * Conditional dishes (345 Tarte Lune/Soleil location branch, 346 festival
 * taste) — first DISH_NAME + base DISH_TASTE taken, logged.
 *
 * Run via `pnpm build-dishes -- --project-root "<eraTW root>"`.
 */

import { fileURLToPath } from "node:url";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { readCsvText, splitLines } from "../importer/encoding/read-text.js";
import { parseItemsFile } from "../importer/csv/items.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const outFile = path.resolve(here, "../../web/app/game/dishes.bundle.json");

function resolveProjectRoot(): string {
  const flagIdx = process.argv.indexOf("--project-root");
  if (flagIdx >= 0 && process.argv[flagIdx + 1]) return path.resolve(process.argv[flagIdx + 1]);
  if (process.env.ERA_TW_PROJECT_ROOT) return path.resolve(process.env.ERA_TW_PROJECT_ROOT);
  return path.resolve(here, "../../eratw-sub-modding-main");
}

type DishType = "軽食" | "主食" | "甜点";

interface DishIngredient {
  id: number;
  name: string;
  /** `食材レベル(id)` — ingredient quality → DISH_RANK (DISHDATA:1818-1909). */
  rank: number;
}

/**
 * `@食材レベル` explicit table (DISHDATA:1820-1894), name → rank. Names not
 * here fall back to a price tier (`ITEMPRICE`): <500→1 / <1000→2 / <5000→3 /
 * <10000→4 / else→5 (DISHDATA:1896-1907).
 */
const INGREDIENT_RANK: Record<string, number> = {
  平价食材: 1, 优质食材: 3, 高级食材: 5, 甜味料: 3,
  魚: 2, 好吃的魚: 4, 虫: 2, 稀有昆虫: 4, 青蛙: 2, 跳蛋: 4,
  卷心菜: 3, 芜菁: 3, 黄瓜: 3, 番茄: 3, 洋葱: 3, 茄子: 3, 南瓜: 3,
  大麦: 3, 白菜: 3, 胡萝卜: 3, 葱: 3, 草莓: 3, 西瓜: 3,
  鳥肉: 3, 獣肉: 3, 來歷不明的肉: 3, 野雞肉: 4, 牛肉: 5,
  卵: 3, 奇妙な卵: 3, 少女の卵: 4,
  浊酒: 2, 甜酒: 2,
  清酒: 3, 红酒: 3, 梅酒: 3, 蒸馏酒: 3, 蜂蜜酒: 3, 果酒: 3, 强化红酒: 3,
  药酒: 4, 烧酒: 4, 白朗姆酒: 4, 金朗姆酒: 4, 陈酿红酒: 4,
  鬼杀酒: 5, 神酒: 5, 莓子酒: 5, "フラゴリーノ": 5, 黑朗姆酒: 5, "白兰地VS": 5, "白兰地VSOP": 5,
  贵腐红酒: 6, 优质陈酿红酒: 6, "白兰地XO": 6,
  巧克力: 3, 高級巧克力: 5, 冰淇淋: 3, 糖: 3,
  薬水: 2, 魔法薬水: 4, 万能药: 5, 仙丹: 5, 奇跡之石: 4,
  普通的菌菇: 2, 毒菌菇: 2, 黏性菌菇: 2, 薬草: 2, 毒草: 2, 苦根: 2,
  可疑菌菇: 3, 山菜: 3, 山芋: 3, 姜黄: 3, 树莓: 3, 蜂蜜: 3, 木通果: 3, 竹笋: 3, 山葡萄: 3,
  冬虫夏草: 4, 魔法菌菇: 4, 高級薬草: 4, 彼岸花: 4, 曼陀罗草: 4, 悪華乳液: 4, 仙桃: 4, 彷徨灵魂: 4, 暗黑物质: 4,
  龍之爪: 5, 氷之鱗: 5, 特薬草: 5, 雪霊草: 5, 高麗人参: 5, 竜血: 5, "鳳凰の尾": 5,
};

/** `食材レベル(name)` with the ITEMPRICE fallback (DISHDATA:1896-1907). */
function ingredientRank(name: string, price: number): number {
  const explicit = INGREDIENT_RANK[name];
  if (explicit !== undefined) return explicit;
  if (price < 500) return 1;
  if (price < 1000) return 2;
  if (price < 5000) return 3;
  if (price < 10000) return 4;
  return 5;
}

interface DishEntry {
  no: number;
  name: string;
  type: DishType;
  skillLv: number;
  time: number;
  maxLimit: number;
  taste: string;
  comment: string;
  /** The raw 材料設定 category label (汎用/魚/虫/卵/作成不能/自定义). */
  ingredientCategory: string;
  /** Resolved candidate ingredients — owning ANY one makes the dish cookable. */
  ingredients: DishIngredient[];
  /** true when 材料設定("作成不能") — shown but never cookable. */
  uncookable: boolean;
  /** For 固有料理 (400+): the owner chara num. Gated by LEARNED_MENU≥100. */
  spChara?: number;
}

/** SKILL_LV / DISH_TIME defaults by type (DISHDATA:1137-1156). */
const SKILL_DEFAULT: Record<DishType, number> = { 軽食: 0, 主食: 2, 甜点: 3 };
const TIME_DEFAULT: Record<DishType, number> = { 軽食: 20, 主食: 40, 甜点: 40 };

/** Special 材料設定 categories → fixed ingredient name lists (DISHDATA:1218-1234). */
const SPECIAL_CATEGORY: Record<string, string[]> = {
  汎用: ["高级食材", "优质食材", "平价食材"],
  泛用: ["高级食材", "优质食材", "平价食材"],
  魚: ["好吃的魚", "魚"],
  鱼: ["好吃的魚", "魚"],
  虫: ["稀有昆虫", "虫"],
  卵: ["卵", "奇妙な卵"],
};

/** Default TYPECHECK by DISH_NUM range (DISHDATA:1122-1128). */
function typeByRange(no: number): DishType | null {
  if (no >= 101 && no <= 200) return "軽食";
  if (no >= 201 && no <= 300) return "主食";
  if (no >= 301 && no <= 350) return "甜点";
  return null;
}

/** Strip a trailing era comment (` ;…`) and trim. Names/taste never contain `;`. */
function rhs(line: string, key: string): string | null {
  // Match `KEY = value` (single `=`, not `+=`), value = rest of line.
  const m = new RegExp(`^${key}\\s*=\\s*(.*)$`).exec(line.trim());
  if (!m || line.trim().startsWith(`${key} +`)) return null;
  let v = m[1]!.trim();
  const semi = v.indexOf(" ;");
  if (semi >= 0) v = v.slice(0, semi).trim();
  return v;
}

/** Parse `材料設定("a", "b", …)` → arg list, or null if the line isn't a call. */
const MATSET_RE = /材料(?:設|设)定\s*\(([^)]*)\)/;
function parseMatSet(line: string): string[] | null {
  const m = MATSET_RE.exec(line);
  if (!m) return null;
  return m[1]!
    .split(",")
    .map((s) => s.trim().replace(/^["']|["']$/g, "").trim())
    .filter((s) => s.length > 0);
}

async function main(): Promise<void> {
  const root = resolveProjectRoot();
  const dishFile = path.resolve(root, "ERB/コマンド関連/COMF/日常系/DISHDATA.ERB");
  const itemFile = path.resolve(root, "CSV/Item.csv");

  // Item name → id map (for ingredient resolution). Same importer the P1 shop
  // slice uses, so異体字 encoding matches the ERB read exactly.
  const itemsManifest = await parseItemsFile(itemFile);
  const nameToId = new Map<string, number>();
  const nameToPrice = new Map<string, number>();
  for (const it of itemsManifest.entries) {
    nameToId.set(it.name, it.id);
    nameToPrice.set(it.name, it.price);
  }

  const text = await readCsvText(dishFile);
  const lines = splitLines(text);

  // Isolate the @DISHDATA function body (from its @ line to the next @).
  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (/^@DISHDATA\b/.test(lines[i]!.trim())) start = i;
    else if (start >= 0 && /^@/.test(lines[i]!.trim())) {
      end = i;
      break;
    }
  }
  if (start < 0) throw new Error("@DISHDATA not found in DISHDATA.ERB");

  const dishes: Record<string, DishEntry> = {};
  const conditional: string[] = [];
  const unresolved: string[] = [];

  /** Resolve a 材料設定 arg list → {category, ingredients, uncookable}. Shared
   *  by the DISHDATA CASE walk and the SPECIAL_MENU (固有料理) pass. */
  const resolveIng = (
    args: string[],
    taste: string,
    label: string,
  ): { category: string; ingredients: DishIngredient[]; uncookable: boolean } => {
    const category = args[0] ?? "";
    let uncookable = false;
    let ingNames: string[] = [];
    if (category === "作成不能") uncookable = true;
    else if (SPECIAL_CATEGORY[category]) ingNames = [...SPECIAL_CATEGORY[category]!];
    else ingNames = args;
    if (/(^|\/)卵\//.test(taste)) ingNames.push("少女の卵");
    const ingredients: DishIngredient[] = [];
    for (const nm of ingNames) {
      const id = nameToId.get(nm);
      if (id === undefined) {
        unresolved.push(`${label}: ingredient "${nm}" not in Item.csv`);
        continue;
      }
      if (!ingredients.some((x) => x.id === id)) {
        ingredients.push({ id, name: nm, rank: ingredientRank(nm, nameToPrice.get(nm) ?? 0) });
      }
    }
    return { category, ingredients, uncookable };
  };

  // Walk the SELECTCASE: each `CASE <single-int>` in [101,399] starts a block.
  let curNo = -1;
  let block: string[] = [];

  const flush = (): void => {
    if (curNo < 0) return;
    const b = block;
    block = [];
    const name = firstRhs(b, "DISH_NAME");
    if (!name) return; // no name → not a real dish (e.g. 401 TO … SP arm)

    const explicitType = firstRhs(b, "TYPECHECK") as DishType | null;
    const type = (explicitType && ["軽食", "主食", "甜点"].includes(explicitType))
      ? explicitType
      : typeByRange(curNo);
    if (!type) {
      conditional.push(`CASE ${curNo} (${name}): no TYPECHECK & out of range — skipped`);
      return;
    }

    const skillRaw = firstRhs(b, "SKILL_LV");
    const timeRaw = firstRhs(b, "DISH_TIME");
    const maxRaw = firstRhs(b, "DISH_MAXLIMIT");
    const taste = firstRhs(b, "DISH_TASTE") ?? "";
    const comment = firstRhs(b, "DISH_COMMENT") ?? "";

    const matLine = b.find((l) => MATSET_RE.test(l));
    const args = matLine ? parseMatSet(matLine) ?? [] : [];
    const { category, ingredients, uncookable } = resolveIng(args, taste, `CASE ${curNo} (${name})`);

    const hasBranch = b.some((l) => /^(IF|SIF|SELECTCASE)\b/.test(l.trim()));
    if (hasBranch) conditional.push(`CASE ${curNo} (${name}): conditional block — took first values`);

    dishes[String(curNo)] = {
      no: curNo,
      name,
      type,
      skillLv: skillRaw ? Number(skillRaw) : SKILL_DEFAULT[type],
      time: timeRaw ? Number(timeRaw) : TIME_DEFAULT[type],
      maxLimit: maxRaw ? Number(maxRaw) : 120,
      taste,
      comment,
      ingredientCategory: category,
      ingredients,
      uncookable,
    };
  };

  for (let i = start + 1; i < end; i++) {
    const t = lines[i]!.trim();
    const cm = /^CASE\s+(\d+)\s*$/.exec(t);
    if (cm) {
      flush();
      const no = Number(cm[1]);
      curNo = no >= 101 && no <= 399 ? no : -1;
      continue;
    }
    // A `CASE … TO …` or CASEELSE / ENDSELECT ends the current single-num block.
    if (/^CASE\b/.test(t) || /^CASEELSE\b/.test(t) || /^ENDSELECT\b/.test(t)) {
      flush();
      curNo = -1;
      continue;
    }
    if (curNo >= 0) block.push(lines[i]!);
  }
  flush();

  // -------------------------------------------------------------------------
  // 固有料理 (SPECIAL_MENU_N) pass — scan キャラデータ/Chara_data_*.ERB. Each
  // file has one `@SPECIAL_MENU_{N}` function (DISH_NAME / RESULTS=type /
  // 材料設定 / DISH_TASTE / DISH_COMMENT / RETURN 1) → dish no = 400+N,
  // gated at runtime by LEARNED_MENU:N ≥ 100 (COMF413/DISHDATA:1194).
  // -------------------------------------------------------------------------
  const charaDir = path.resolve(root, "ERB/キャラデータ");
  let spCount = 0;
  const charaFiles = (await fs.readdir(charaDir)).filter((f) => /^Chara_data_\d+_.*\.ERB$/i.test(f));
  for (const file of charaFiles) {
    const ftext = await readCsvText(path.resolve(charaDir, file));
    const flines = splitLines(ftext);
    // Find the @SPECIAL_MENU_{N} function body (to the next @ or RETURN).
    let s = -1;
    let charaNum = -1;
    for (let i = 0; i < flines.length; i++) {
      const mm = /^@SPECIAL_MENU_(\d+)\b/.exec(flines[i]!.trim());
      if (mm) {
        s = i;
        charaNum = Number(mm[1]);
        break;
      }
    }
    if (s < 0) continue;
    const body: string[] = [];
    for (let i = s + 1; i < flines.length; i++) {
      const t = flines[i]!.trim();
      if (/^@/.test(t)) break;
      body.push(flines[i]!);
      if (/^RETURN\b/.test(t)) break;
    }
    const name = firstRhs(body, "DISH_NAME");
    if (!name) continue; // 募集中 placeholder (no DISH_NAME) → skip.
    const rawType = firstRhs(body, "RESULTS");
    const type = rawType && ["軽食", "主食", "甜点"].includes(rawType) ? (rawType as DishType) : null;
    if (!type) {
      conditional.push(`SP ${charaNum} (${name}): RESULTS not a plain type ("${rawType}") — skipped`);
      continue;
    }
    const taste = firstRhs(body, "DISH_TASTE") ?? "";
    const comment = firstRhs(body, "DISH_COMMENT") ?? "";
    const matLine = body.find((l) => MATSET_RE.test(l));
    const args = matLine ? parseMatSet(matLine) ?? [] : [];
    const { category, ingredients, uncookable } = resolveIng(args, taste, `SP ${charaNum} (${name})`);
    const timeRaw = firstRhs(body, "DISH_TIME");
    if (body.some((l) => /^(IF|SIF|SELECTCASE)\b/.test(l.trim()))) {
      conditional.push(`SP ${charaNum} (${name}): conditional block — took first values`);
    }
    dishes[String(400 + charaNum)] = {
      no: 400 + charaNum,
      name,
      type,
      skillLv: SKILL_DEFAULT[type],
      time: timeRaw ? Number(timeRaw) : TIME_DEFAULT[type],
      maxLimit: 120,
      taste,
      comment,
      ingredientCategory: category,
      ingredients,
      uncookable,
      spChara: charaNum,
    };
    spCount++;
  }

  const bundle = {
    generatedAt: new Date().toISOString(),
    source: "ERB/コマンド関連/COMF/日常系/DISHDATA.ERB",
    count: Object.keys(dishes).length,
    dishes,
  };

  await fs.mkdir(path.dirname(outFile), { recursive: true });
  await fs.writeFile(outFile, JSON.stringify(bundle, null, 0) + "\n", "utf-8");

  const byType = { 軽食: 0, 主食: 0, 甜点: 0 } as Record<DishType, number>;
  for (const d of Object.values(dishes)) byType[d.type]++;
  // eslint-disable-next-line no-console
  console.log(
    `build-dishes: ${bundle.count} dishes (軽食 ${byType.軽食} / 主食 ${byType.主食} / 甜点 ${byType.甜点}; 固有料理 ${spCount}) -> ${outFile}`,
  );
  if (unresolved.length) {
    // eslint-disable-next-line no-console
    console.log(`  UNRESOLVED ingredients (${unresolved.length}):\n  ` + unresolved.join("\n  "));
  }
  if (conditional.length) {
    // eslint-disable-next-line no-console
    console.log(`  conditional dishes (${conditional.length}):\n  ` + conditional.join("\n  "));
  }
}

/** First `KEY = value` in a block (skips `KEY += …`). */
function firstRhs(block: string[], key: string): string | null {
  for (const l of block) {
    const v = rhs(l, key);
    if (v !== null) return v;
  }
  return null;
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
