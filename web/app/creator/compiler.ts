import { inspectDocument, parseDocument, type Issue, type StoryCondition, type StoryDocument, type StoryNode } from "./model.js";

// Read-only mapping verified against upstream CSV/Flag.csv, Talent.csv,
// CFLAG.csv and the tutorial's owning ERB. These are export IDs, not GameState writes.
const KOJO_COLOR_FLAG = 1031;
const CONDITION_EXPRESSION: Record<StoryCondition["field"], string> = {
  lover: "(TALENT:TARGET:7 != 0)", admiration: "(TALENT:TARGET:3 != 0)", fondness: "(TALENT:TARGET:8 != 0)",
  favor: "CFLAG:TARGET:2", trust: "CFLAG:TARGET:4", season: "DAY:2", time: "TIME:2",
  outdoors: "(OUTROOF(CFLAG:MASTER:300) != 0)", bathroom: "(BATHROOM(CFLAG:TARGET:300) != 0)",
  asleep: "(CFLAG:TARGET:313 != 0)", angry: "(CFLAG:TARGET:318 != 0)", result: "TFLAG:193",
};
const SYMBOL = { eq: "==", ne: "!=", gte: ">=", lte: "<=" };
export function compileCondition(condition: StoryCondition): string {
  if (condition.field === "time") {
    const values = { morning: "1, 2", noon: "3, 4", night: "5, 6, 7" }[condition.value];
    return `${condition.operator === "ne" ? "!" : ""}GROUPMATCH(TIME:2, ${values})`;
  }
  return `${CONDITION_EXPRESSION[condition.field]} ${SYMBOL[condition.operator]} ${condition.value}`;
}
function unsupportedText(text: string): boolean {
  return /[{}%\\;]/.test(text.replaceAll("{玩家}", "").replaceAll("{角色}", ""));
}
function formatText(text: string): string {
  return text.replaceAll("{玩家}", "%CALLNAME:MASTER%").replaceAll("{角色}", "%CALLNAME:TARGET%");
}
function printedLines(node: StoryNode, text = node.text): string[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  return lines.map((line, index) => {
    const suffix = index === lines.length - 1 ? { line: "L", wait: "W", join: "" }[node.continuation] : "L";
    return `PRINTFORM${node.kind === "narration" ? "D" : ""}${suffix} ${formatText(line)}`.trimEnd();
  });
}
export function exportIssues(document: StoryDocument): Issue[] {
  let validated: StoryDocument;
  try { validated = parseDocument(document); } catch (error) { return [{ severity: "error", message: error instanceof Error ? error.message : "作品格式不正确。" }]; }
  const issues = inspectDocument(validated);
  for (const node of validated.nodes) {
    if (["dialogue", "narration", "choice"].includes(node.kind) && unsupportedText(node.text || (node.kind === "choice" ? node.title : ""))) issues.push({ severity: "error", nodeId: node.id, message: `「${node.title}」包含不能直接输出的格式符号，请使用称呼按钮或修改这些符号。` });
    if (node.kind === "choice" && node.options.some(option => unsupportedText(option.label))) issues.push({ severity: "error", nodeId: node.id, message: `「${node.title}」的选项包含不能直接输出的格式符号。` });
    if (node.kind === "image" && !/^[\p{L}\p{N}_./-]+$/u.test(node.resource)) issues.push({ severity: "error", nodeId: node.id, message: `「${node.title}」的资源名称不能包含空格、引号或控制符号。` });
  }
  return issues;
}
/** Generates an independent additional Kojo file; it never installs or rewrites upstream. */
export function compileDocument(input: StoryDocument): string {
  const document = parseDocument(input);
  const issues = exportIssues(document);
  if (issues.some(issue => issue.severity === "error")) throw new Error(issues.map(issue => issue.message).join("\n"));
  const prefix = `M_KOJO_${document.signature}`;
  const character = `K${document.characterId}`;
  const entry = document.nodes.find(node => node.kind === "entry")!;
  const nodes = document.nodes.filter(node => node.kind !== "note");
  const labels = new Map(nodes.map((node, index) => [node.id, `KS_${index}`]));
  const next = (node: StoryNode, port = "next") => `GOTO ${labels.get(document.edges.find(edge => edge.source === node.id && edge.port === port)!.target)}`;
  const output = [
    `; ${document.title.replace(/[\r\n]/g, " ")}`, "; 口上工作台导出 / UTF-8 / 独立追加口上", "; 追加版本编号须确认未被原项目占用，图片资源须在原项目注册。", "",
    `@M_KOJO_${character}_${document.variant}(ARG)`, `RESULTS = _${document.signature}`, `RESULTS:1 = ${document.title.replace(/[\r\n;]/g, " ")}`, "RETURN 1", "",
    `@${prefix}_FLAGSETTING_${character}`, "RETURN 1", "",
    `@${prefix}_COLOR_${character}`, "SETCOLOR 0xA15D47", "RETURN 1", "",
  ];
  if (document.trigger === "command") output.push(
    `@${prefix}_SUCCESS_COM_${character}_${document.commandId}`, "TFLAG:192 = 0", "RETURN 0", "",
    `@${prefix}_MESSAGE_MESSAGECHECK_COM_${character}_${document.commandId}`, `RETURN ${document.baseText}`, "",
    `@${prefix}_MESSAGE_COM_${character}_${document.commandId}`,
  );
  else output.push(`@${prefix}_ENCOUNTER_${character}`);
  output.push(`GOTO ${labels.get(entry.id)}`);
  for (const node of nodes) {
    output.push("", `$${labels.get(node.id)}`, `; ${node.title.replace(/[\r\n]/g, " ")}`);
    switch (node.kind) {
      case "entry": output.push(next(node)); break;
      case "dialogue":
        output.push(`IF FLAG:${KOJO_COLOR_FLAG}`, `\tSETCOLOR 0x${node.color.slice(1).toUpperCase()}`, "ENDIF", ...printedLines(node), next(node)); break;
      case "narration": output.push(...printedLines(node), next(node)); break;
      case "condition":
        output.push(`IF ${node.conditions.map(condition => `(${compileCondition(condition)})`).join(node.match === "all" ? " && " : " || ")}`, `\t${next(node, "yes")}`, "ELSE", `\t${next(node, "no")}`, "ENDIF"); break;
      case "choice":
        output.push(...printedLines({ ...node, continuation: "line" }, node.text || node.title));
        node.options.forEach((option, index) => output.push(`PRINTFORML [${index}] ${formatText(option.label)}`));
        output.push("INPUT", "SELECTCASE RESULT");
        node.options.forEach((option, index) => output.push(`CASE ${index}`, `\t${next(node, option.id)}`));
        output.push("CASEELSE", `\tGOTO ${labels.get(node.id)}`, "ENDSELECT"); break;
      case "random":
        output.push(`SELECTCASE RAND:${node.options.length}`);
        node.options.forEach((option, index) => output.push(`CASE ${index}`, `\t${next(node, option.id)}`));
        output.push("ENDSELECT"); break;
      case "image": output.push(`CALL PRINT_IMAGE("${node.resource}", ${node.imageHeight}, "${node.alignment}")`, next(node)); break;
      case "end": output.push("RETURN 1"); break;
    }
  }
  return `${output.join("\r\n")}\r\n`;
}

/** Bridge a validated free-form visual draft into a source-backed project.
 * Pack registration/color functions are deliberately excluded. */
export function compileDraftBody(input: StoryDocument): string {
  const document = parseDocument(input);
  const output = compileDocument(document);
  const name = `M_KOJO_${document.signature}_${document.trigger === "command" ? `MESSAGE_COM_K${document.characterId}_${document.commandId}` : `ENCOUNTER_K${document.characterId}`}`;
  const marker = `@${name}\r\n`;
  const start = output.indexOf(marker);
  if (start < 0) throw new Error("找不到草稿的入口正文");
  return output.slice(start + marker.length);
}
