/**
 * One-shot migration script: convert English narration placeholders in
 * comf defs to Chinese. Run via:
 *   pnpm.cmd exec tsx modernization/scripts/translate-comf-narration.ts
 *
 * Idempotent — only operates on lines that still contain English narration
 * verbs (caressed, performed, used, etc.). Leaves already-Chinese strings
 * and the JP labels untouched.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEFS_DIR = "modernization/runtime/command/comf/defs";

// Phrase-level translations. Order matters — longer phrases before shorter
// substrings so "performed クンニ" is replaced before bare "performed".
const PHRASE_MAP: ReadonlyArray<readonly [RegExp, string]> = [
  // ====== single-verb full phrases ======
  [/\bcaressed %CALLNAME:TARGET% — 愛撫\b/g, "爱抚了%CALLNAME:TARGET% — 愛撫"],
  [/\bcaressed %CALLNAME:TARGET%'s breasts — 胸愛撫\b/g, "爱抚了%CALLNAME:TARGET%的胸部 — 胸愛撫"],
  [/\bcaressed %CALLNAME:TARGET%'s clitoris\b/g, "爱抚了%CALLNAME:TARGET%的阴蒂"],
  [/\bcaressed %CALLNAME:TARGET%'s anus\b/g, "爱抚了%CALLNAME:TARGET%的肛门"],
  [/\bcaressed their breasts — 胸愛撫\(慰\)/g, "爱抚了自己的胸部 — 胸愛撫(慰)"],
  [/\bcaressed their anus — アナル愛撫\(慰\)/g, "爱抚了自己的肛门 — アナル愛撫(慰)"],
  [/\bcaressed their breasts — 胸愛撫\(慰\)/g, "爱抚了自己的胸部 — 胸愛撫(慰)"],
  [/\bcaressed %CALLNAME:MASTER% — 愛撫させる\b/g, "%CALLNAME:TARGET%爱抚了%CALLNAME:MASTER% — 愛撫させる"],
  [/\bperformed クンニ on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%用了クンニ"],
  [/\bperformed フェラする on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%用了フェラする"],
  [/\bperformed アナル舐め on %CALLNAME:TARGET%/g, "舔舐了%CALLNAME:TARGET%的肛门 — アナル舐め"],
  [/\bperformed アナル開帳\(慰\)/g, "自己掰开了肛门 — アナル開帳(慰)"],
  [/\bperformed 手淫\(慰\)/g, "自己手淫了 — 手淫(慰)"],
  [/\bperformed self-fellatio — セルフフェラ\(慰\)/g, "对自己深喉 — セルフフェラ(慰)"],
  [/\bperformed 秘貝開帳\(慰\)/g, "自己掰开了阴唇 — 秘貝開帳(慰)"],
  [/\bperformed mock insertion on %CALLNAME:TARGET% — 疑似挿入/g, "对%CALLNAME:TARGET%进行了假装插入 — 疑似挿入"],
  [/\bfingered %CALLNAME:TARGET%/g, "用手指抚慰了%CALLNAME:TARGET%"],
  [/\binserted their fingers — 指挿れ\(慰\)/g, "将手指插入自己体内 — 指挿れ(慰)"],
  [/\bgently stroked %CALLNAME:TARGET%'s belly\b/g, "轻轻抚摸了%CALLNAME:TARGET%的肚子"],
  [/\bgently drugged tea to %CALLNAME:TARGET%/g, "给%CALLNAME:TARGET%端上了掺药的茶"],
  [/\bdrugged tea to %CALLNAME:TARGET%/g, "给%CALLNAME:TARGET%端上了掺药的茶"],
  [/\bsucked %CALLNAME:TARGET%'s nipple\b/g, "吮吸了%CALLNAME:TARGET%的乳头"],
  [/\bbegan sucking %CALLNAME:TARGET%'s nipple\b/g, "开始吮吸%CALLNAME:TARGET%的乳头"],
  [/\bbegan fondling %CALLNAME:TARGET%'s breasts\b/g, "开始揉弄%CALLNAME:TARGET%的胸部"],
  [/\bteased %CALLNAME:TARGET%'s nipples — 乳首責め\b/g, "玩弄了%CALLNAME:TARGET%的乳头 — 乳首責め"],
  [/\btormented their nipples — 乳首責め\(慰\)/g, "玩弄了自己的乳头 — 乳首責め(慰)"],
  [/\bspread %CALLNAME:TARGET%'s labia — 秘貝開帳\b/g, "掰开了%CALLNAME:TARGET%的阴唇 — 秘貝開帳"],
  [/\bflipped %CALLNAME:TARGET%'s skirt\b/g, "掀起了%CALLNAME:TARGET%的裙子"],
  [/\bspread %CALLNAME:TARGET%'s labia\b/g, "掰开了%CALLNAME:TARGET%的阴唇"],
  [/\bordered %CALLNAME:TARGET% to masturbate — 自慰\b/g, "命令%CALLNAME:TARGET%自慰 — 自慰"],
  [/\bused a rotor on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%使用了跳蛋"],
  [/\bused an electric massager on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%使用了电动按摩器"],
  [/\bused a clit cap on %CALLNAME:TARGET%/g, "给%CALLNAME:TARGET%戴上了阴蒂帽"],
  [/\bused an onahole on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%使用了飞机杯"],
  [/\bused a vibrator on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%使用了振动棒"],
  [/\bused an anal vibrator on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%使用了肛门振动棒"],
  [/\bused anal beads on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%使用了肛门拉珠"],
  [/\bused nipple caps on %CALLNAME:TARGET%/g, "给%CALLNAME:TARGET%戴上了乳头夹"],
  [/\bused a milking machine on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%使用了榨乳机"],
  [/\bused a nipple rotor on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%使用了乳头跳蛋"],
  [/\bused ローター\(慰\)/g, "对自己使用了跳蛋 — ローター(慰)"],
  [/\bused Ｅマッサージャ\(慰\)/g, "对自己使用了电动按摩器 — Ｅマッサージャ(慰)"],
  [/\battached a clit cap — クリキャップ\(慰\)/g, "给自己戴上了阴蒂帽 — クリキャップ(慰)"],
  [/\bused an onahole — オナホール\(慰\)/g, "对自己使用了飞机杯 — オナホール(慰)"],
  [/\bused a vibrator-dildo on themselves — バイブ\(慰\)/g, "对自己使用了振动棒 — バイブ(慰)"],
  [/\bused an anal vibrator on themselves — アナルバイブ\(慰\)/g, "对自己使用了肛门振动棒 — アナルバイブ(慰)"],
  [/\bused anal beads on themselves — アナルビーズ\(慰\)/g, "对自己使用了肛门拉珠 — アナルビーズ(慰)"],
  [/\bput nipple caps on themselves — ニプルキャップ\(慰\)/g, "给自己戴上了乳头夹 — ニプルキャップ(慰)"],
  [/\bused a milking machine on themselves — 搾乳機\(慰\)/g, "对自己使用了榨乳机 — 搾乳機(慰)"],
  [/\bused 乳首ローター\(慰\)/g, "对自己使用了乳头跳蛋 — 乳首ローター(慰)"],
  [/\bused 浣腸器＋プラグ on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%使用了浣腸器＋プラグ"],
  [/\bused 拡張バルーン on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%使用了拡張バルーン"],
  [/\bused アナル電極 on %CALLNAME:TARGET%/g, "对%CALLNAME:TARGET%使用了アナル電極"],
  [/\bused %CALLNAME:TARGET% as a sleeve — 小人オナホ/g, "把%CALLNAME:TARGET%当作了飞机杯 — 小人オナホ"],
  [/\bgave %CALLNAME:MASTER% a handjob — 手淫/g, "为%CALLNAME:MASTER%手淫 — 手淫"],
  [/\bgave %CALLNAME:MASTER% a fellatio — フェラチオ/g, "为%CALLNAME:MASTER%口交 — フェラチオ"],
  [/\bgave %CALLNAME:MASTER% a titjob — パイズリ/g, "为%CALLNAME:MASTER%乳交 — パイズリ"],
  [/\bgave %CALLNAME:MASTER% a thigh sex — 素股/g, "为%CALLNAME:MASTER%素股 — 素股"],
  [/\bgave %CALLNAME:MASTER% a bubble dance — 泡踊り/g, "为%CALLNAME:MASTER%跳了泡沫舞 — 泡踊り"],
  [/\bgave %CALLNAME:MASTER% a footjob — 足コキ/g, "为%CALLNAME:MASTER%足交 — 足コキ"],
  [/\bgave %CALLNAME:MASTER% a vacuum fellatio — バキュームフェラ/g, "为%CALLNAME:MASTER%深喉口交 — バキュームフェラ"],
  [/\bgave %CALLNAME:TARGET% a footjob — 足コキ/g, "为%CALLNAME:TARGET%足交 — 足コキ"],
  [/\bgave %CALLNAME:TARGET% a handjob — 手淫する/g, "为%CALLNAME:TARGET%手淫 — 手淫する"],
  [/\bgave %CALLNAME:TARGET% a titjob — パイズリ/g, "为%CALLNAME:TARGET%乳交 — パイズリ"],
  [/\bgave %CALLNAME:TARGET% an aphrodisiac — 媚薬/g, "给%CALLNAME:TARGET%下了媚药 — 媚薬"],
  [/\bgave %CALLNAME:TARGET% a diuretic — 利尿剤/g, "给%CALLNAME:TARGET%下了利尿剂 — 利尿剤"],
  [/\bgave %CALLNAME:TARGET% a sleeping pill — 睡眠薬/g, "给%CALLNAME:TARGET%下了安眠药 — 睡眠薬"],
  [/\bgave %CALLNAME:TARGET% an ovulation inducer — 排卵誘発剤/g, "给%CALLNAME:TARGET%下了排卵诱发剂 — 排卵誘発剤"],
  [/\bdrank the condom — ゴム精飲/g, "喝下了精液 — ゴム精飲"],
  [/\bcaressed %CALLNAME:MASTER%'s anus — アナル愛撫される/g, "爱抚了%CALLNAME:MASTER%的肛门 — アナル愛撫される"],
  [/\btook %CALLNAME:MASTER% in anal missionary — Ａ正常位される/g, "把%CALLNAME:MASTER%用肛门正常位对待 — Ａ正常位される"],
  [/\btook %CALLNAME:MASTER% in anal doggy — Ａ後背位される/g, "把%CALLNAME:MASTER%用肛门后背位对待 — Ａ後背位される"],
  [/\brode %CALLNAME:MASTER% in anal cowgirl — Ａ騎乗位する/g, "把%CALLNAME:MASTER%用肛门骑乘位主动对待 — Ａ騎乗位する"],
  [/\bwas forced to perform cunnilingus on %CALLNAME:MASTER% — クンニ強制/g, "%CALLNAME:TARGET%被迫为%CALLNAME:MASTER%口交 — クンニ強制"],
  [/\band %CALLNAME:TARGET% scissored — 貝あわせ/g, "与%CALLNAME:TARGET%互相贝合 — 貝あわせ"],
  [/\band %CALLNAME:TARGET% groped each other — 乳の揉み合い/g, "与%CALLNAME:TARGET%互相揉胸 — 乳の揉み合い"],
  [/\binserted anal beads into %CALLNAME:MASTER% — Ａパールを入れられる/g, "%CALLNAME:TARGET%把肛门拉珠塞入了%CALLNAME:MASTER%体内 — Ａパールを入れられる"],
  [/\bspanked %CALLNAME:TARGET% — スパンキング/g, "用巴掌打了%CALLNAME:TARGET% — スパンキング"],
  [/\bspanked %CALLNAME:TARGET%'s breasts — 乳スパンキング/g, "用巴掌打了%CALLNAME:TARGET%的胸部 — 乳スパンキング"],
  [/\bwhipped %CALLNAME:TARGET% — 鞭/g, "用鞭子抽了%CALLNAME:TARGET% — 鞭"],
  [/\bdripped candle wax on %CALLNAME:TARGET% — 蝋燭/g, "把蜡油滴在了%CALLNAME:TARGET%身上 — 蝋燭"],
  [/\bpricked %CALLNAME:TARGET% with needles — 針/g, "用针刺了%CALLNAME:TARGET% — 針"],
  [/\bblindfolded %CALLNAME:TARGET% — アイマスク/g, "给%CALLNAME:TARGET%戴上了眼罩 — アイマスク"],
  [/\bbound %CALLNAME:TARGET% with rope — 縄/g, "用绳子捆住了%CALLNAME:TARGET% — 縄"],
  [/\bgagged %CALLNAME:TARGET% — ボールギャグ/g, "给%CALLNAME:TARGET%戴上了口球 — ボールギャグ"],
  [/\brestrained %CALLNAME:TARGET% — 拘束プレイ/g, "拘束了%CALLNAME:TARGET% — 拘束プレイ"],
  [/\binvited %CALLNAME:TARGET% — 誘い受ける/g, "接受了%CALLNAME:TARGET%的邀请 — 誘い受ける"],
  [/\bface-fucked %CALLNAME:TARGET% — イラマチオ/g, "用%CALLNAME:TARGET%的嘴深喉了 — イラマチオ"],
  [/\btitfucked %CALLNAME:TARGET% — 胸の谷間/g, "在%CALLNAME:TARGET%的乳沟间抽插了 — 胸の谷間"],
  [/\bapplied lotion to %CALLNAME:TARGET% — ローション/g, "给%CALLNAME:TARGET%涂上了润滑液 — ローション"],
  [/\bset up the video camera — ビデオカメラ/g, "架设了摄像机 — ビデオカメラ"],
  [/\btook %CALLNAME:TARGET% outdoors — 野外プレイ/g, "把%CALLNAME:TARGET%带到了户外 — 野外プレイ"],
  [/\bstarted shame play with %CALLNAME:TARGET% — 羞恥プレイ/g, "与%CALLNAME:TARGET%开始了羞耻PLAY — 羞恥プレイ"],
  [/\bstarted bathroom play with %CALLNAME:TARGET% — お風呂場プレイ/g, "与%CALLNAME:TARGET%开始了浴室PLAY — お風呂場プレイ"],
  [/\bturned the shower on for %CALLNAME:TARGET% — シャワー/g, "给%CALLNAME:TARGET%打开了淋浴 — シャワー"],
  [/\bstarted newlywed play with %CALLNAME:TARGET% — 新妻プレイ/g, "与%CALLNAME:TARGET%开始了新妻PLAY — 新妻プレイ"],
  [/\bput an apron on %CALLNAME:TARGET% — エプロン/g, "给%CALLNAME:TARGET%系上了围裙 — エプロン"],
  [/\bfinished masturbating — 自慰終了/g, "结束了自慰 — 自慰終了"],
  [/\battached a clit cap/g, "给自己戴上了阴蒂帽"],
  [/\btouched themselves — 愛撫\(慰\)/g, "自慰式爱抚自己 — 愛撫(慰)"],
  [/\bfondled their own breasts — 胸揉み\(慰\)/g, "揉弄了自己的胸部 — 胸揉み(慰)"],

  // ====== bare single verbs (catch-all) ======
  [/\bcaressed\b/g, "爱抚了"],
  [/\btouched\b/g, "抚摸了"],
  [/\bpoked\b/g, "戳了戳"],
  [/\bpinched\b/g, "捏了捏"],
  [/\brested their head on %CALLNAME:TARGET%'s lap\b/g, "把头枕在了%CALLNAME:TARGET%的膝上"],
  [/\blet %CALLNAME:TARGET% rest their head on their lap\b/g, "让%CALLNAME:TARGET%把头枕在了自己的膝上"],
  [/\bnursed\b/g, "给%CALLNAME:TARGET%哺乳了"],
  [/\bnapped with %CALLNAME:TARGET%/g, "与%CALLNAME:TARGET%一起午睡"],
  [/\btook a nap\b/g, "独自打了个盹"],
  [/\bstudied with %CALLNAME:TARGET%/g, "与%CALLNAME:TARGET%一同学习"],
  [/\bstudied alone\b/g, "独自一人学习"],
  [/\battended a lesson\b/g, "独自上了一课"],
  [/\battended %CALLNAME:TARGET%'s lesson\b/g, "与%CALLNAME:TARGET%一同上课"],
  [/\bwaited\b/g, "等待了一会儿"],
  [/\bdid nothing\b/g, "什么都没做"],
  [/\binserted anal beads into\b/g, "把肛门拉珠塞入了"],

  // ====== ローション / 媚薬 restated ======
  [/\b^and\b/, "与"],

  // ====== punctuation: ASCII → CJK in H-mode + 好感度 context ======
  [/; 好感度/g, "；好感度"],
  [/;$/gm, "。"],
];

interface FileChange {
  path: string;
  changes: number;
  skipped: boolean;
}

const result: FileChange[] = [];

for (const entry of readdirSync(DEFS_DIR)) {
  if (!entry.startsWith("comf") || !entry.endsWith(".ts")) continue;
  const path = join(DEFS_DIR, entry);
  const original = readFileSync(path, "utf8");

  // Only operate inside the `narration:` function. Grab everything from
  // `narration:` to the closing `},` of that arrow body.
  const idx = original.indexOf("narration:");
  if (idx === -1) {
    result.push({ path, changes: 0, skipped: true });
    continue;
  }

  // Find the end of the narration arrow body — first standalone `},` on its own line.
  const searchFrom = idx;
  const closeIdx = original.indexOf("\n  },", searchFrom);
  if (closeIdx === -1) {
    result.push({ path, changes: 0, skipped: true });
    continue;
  }

  const before = original.slice(0, idx);
  const body = original.slice(idx, closeIdx);
  const after = original.slice(closeIdx);

  let changed = body;
  let hits = 0;
  for (const [pattern, replacement] of PHRASE_MAP) {
    changed = changed.replace(pattern, () => {
      hits += 1;
      return replacement;
    });
  }

  if (hits === 0) {
    result.push({ path, changes: 0, skipped: true });
    continue;
  }

  const next = before + changed + after;
  writeFileSync(path, next, "utf8");
  result.push({ path, changes: hits, skipped: false });
  console.log(`[ok ] ${entry}  ${hits} substitution(s)`);
}

const touched = result.filter((r) => !r.skipped).length;
const totalHits = result.reduce((acc, r) => acc + r.changes, 0);
console.log(`\n${touched} files updated, ${totalHits} substitutions total.`);