import { readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { YUUKA_ROOT, digest, type YuukaGolden } from "./kojo-4980-plan.js";
import { assertKojoOracleProjectRoot } from "./run-kojo-batch-oracle.js";

const destination = "sav/txt9986.txt";

export function instrumentRandomSelector(text: string): string {
  const helper = /^@yuka_sw_anytalk\b[^\r\n]*/im.exec(text);
  if (!helper) throw new Error("Missing yuka_sw_anytalk");
  const start = helper.index + helper[0].length;
  const end = text.indexOf("\n@", start);
  if (end < 0) throw new Error("Missing yuka_sw_anytalk end");
  const body = text.slice(start, end);
  const selector = /^([ \t]*)SELECTCASE RAND:15[ \t]*$/gim;
  if ([...body.matchAll(selector)].length !== 1) throw new Error("Story RAND:15 selector changed");
  const traced = body.replace(selector, [
    "$1ORACLE_DRAW_COUNT += 1",
    "$1ORACLE_DRAW_VALUE = RAND:15",
    "$1SELECTCASE ORACLE_DRAW_VALUE",
  ].join("\n"));
  return text.slice(0, start) + traced + text.slice(end);
}

/** Probe a second disposable run. One original draw at the original site,
 * with its bound and count checked before modern code can replay the value. */
export async function instrumentStoryCopy(repoRoot: string, project: string) {
  assertKojoOracleProjectRoot(repoRoot, project);
  const erb = resolve(project, YUUKA_ROOT, "M_KOJO_K68_2_重复事件.ERB");
  const dim = resolve(project, "ERB/DIM.ERH");
  const title = resolve(project, "ERB/TITLE.ERB");
  await rm(resolve(project, destination), { force: true });
  await writeFile(erb, instrumentRandomSelector(await readFile(erb, "utf8")));
  await writeFile(dim, (await readFile(dim, "utf8")) + "\n#DIM ORACLE_DRAW_COUNT\n#DIM ORACLE_DRAW_VALUE\n");
  const program = await readFile(title, "utf8");
  const record = 'SAVETEXT TOSTR(ORACLE_DRAW_COUNT) + "/" + TOSTR(ORACLE_DRAW_VALUE), 9986, 1, 1\n';
  await writeFile(title, program.replace("SAVETEXT ORACLE_BATCH_BUF,", record + "SAVETEXT ORACLE_BATCH_BUF,"));
}

export async function readStoryTrace(project: string, golden: YuukaGolden) {
  const token = (await readFile(resolve(project, destination), "utf8")).replace(/^\uFEFF/, "").trim();
  const match = /^1\/(\d+)$/.exec(token);
  if (!match || Number(match[1]) >= 15) throw new Error("Expected one native RAND:15 sample");
  return {
    id: "lost1", source: "yuka_sw_anytalk", max: 15, value: Number(match[1]),
    unmodifiedSnapshot: digest(JSON.stringify(golden)),
  };
}

export type StoryTrace = Awaited<ReturnType<typeof readStoryTrace>>;

const commandSelectors = [
  [599, 5, "SELECTCASE RAND:5"],
  [991, 4, "SELECTCASE RAND:4"],
  [1011, 3, "SELECTCASE RAND:3"],
  [1026, 4, "SIF RAND:4==2"],
] as const;

export function instrumentCommandSelectors(source: string) {
  const lines = source.split("\n");
  for (const [line, bound, selector] of commandSelectors) {
    if (lines[line - 1]?.trim() !== selector) throw new Error("Command selector changed at " + line);
    const draw = "RAND:" + bound;
    lines[line - 1] = [
      "ORACLE_DRAW_VALUE = " + draw,
      "ORACLE_SERIES '= ORACLE_SERIES + \"" + line + "/\" + TOSTR(ORACLE_DRAW_VALUE) + \",\"",
      selector.replace(draw, "ORACLE_DRAW_VALUE"),
    ].join("\n");
  }
  return lines.join("\n");
}

export async function instrumentCommandCopy(repoRoot: string, project: string) {
  assertKojoOracleProjectRoot(repoRoot, project);
  const erb = resolve(project, YUUKA_ROOT, "M_KOJO_K68_2_日常系指令.ERB");
  const dim = resolve(project, "ERB/DIM.ERH");
  const title = resolve(project, "ERB/TITLE.ERB");
  await rm(resolve(project, destination), { force: true });
  await writeFile(erb, instrumentCommandSelectors(await readFile(erb, "utf8")));
  await writeFile(dim, (await readFile(dim, "utf8")) + "\n#DIMS ORACLE_SERIES\n#DIM ORACLE_DRAW_VALUE\n");
  const program = await readFile(title, "utf8");
  await writeFile(title, program.replace("SAVETEXT ORACLE_BATCH_BUF,", "SAVETEXT ORACLE_SERIES, 9986, 1, 1\nSAVETEXT ORACLE_BATCH_BUF,"));
}

export async function readCommandTrace(project: string, golden: YuukaGolden) {
  const tokens = (await readFile(resolve(project, destination), "utf8")).replace(/^\uFEFF/, "").trim().split(",");
  const cases = golden.cases.map(row => {
    const selectors = row.timing === 301 ? commandSelectors.slice(0, 1) : commandSelectors.slice(1);
    const draws = selectors.map(([line, max]) => {
      const observed = /^(\d+)\/(\d+)$/.exec(tokens.shift() ?? "");
      if (!observed || Number(observed[1]) !== line || Number(observed[2]) >= max) {
        throw new Error("Expected exactly one native " + row.id + " draw at " + line);
      }
      return { line, max, value: Number(observed[2]) };
    });
    return { id: row.id, draws };
  });
  if (tokens.join("") !== "") throw new Error("Unconsumed native draws");
  return { cases, unmodifiedSnapshot: digest(JSON.stringify(golden)) };
}

export type CommandTrace = Awaited<ReturnType<typeof readCommandTrace>>;
