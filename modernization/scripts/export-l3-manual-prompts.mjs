/** Read-only source extraction. No provider, secrets or saved game data are loaded. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ts = createRequire(path.join(root, "web/package.json"))("typescript");
const memorySource = "web/app/ai/story-memory.ts";
const files = ["web/app/ai/story-runtime.ts", "web/app/ai/state-context.ts", "web/app/ai/player-facing-prose.ts",
  "web/app/ai/story-writing-guidance.ts", "modernization/runtime/story/director.ts", "modernization/runtime/story/background-evolution.ts", "modernization/runtime/story/types.ts", memorySource];
const texts = Object.fromEntries(files.map(p => [p, fs.readFileSync(path.join(root, p), "utf8")]));
const parsed = Object.fromEntries(files.map(p => [p, ts.createSourceFile(p, texts[p], ts.ScriptTarget.Latest, true)]));
const story = parsed[files[0]];
function fn(sf, name) {
  const result = sf.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
  if (!result) throw new Error(`Missing source function ${name}`);
  return result;
}
function variable(sf, name) {
  for (const s of sf.statements) if (ts.isVariableStatement(s)) {
    const d = s.declarationList.declarations.find(d => d.name.getText(sf) === name);
    if (d) return d.initializer.getText(sf);
  }
  throw new Error(`Missing source constant ${name}`);
}
function propertyExpression(name, key) {
  let result;
  function visit(node) {
    if (ts.isPropertyAssignment(node) && node.name.getText(story) === key) result ??= node.initializer.getText(story);
    ts.forEachChild(node, visit);
  }
  visit(fn(story, name));
  if (!result) throw new Error(`Missing ${key} in ${name}`);
  return result;
}
const names = ["buildNarrativeSituationsCompletion", "buildNarrativeOpeningCompletion", "buildStoryGraphCompletion",
  "buildStoryExpressionCompletion", "buildStoryAutonomousChoiceCompletion", "buildNarrativeArcEvolutionCompletion"];
const constants = [
  [files[6], "NARRATIVE_MAX_PARTICIPANTS"], [files[6], "NARRATIVE_MAX_NPCS"],
  [files[1], "STATE_CONTEXT_GUIDANCE"], [files[2], "PLAYER_FACING_PROSE_GUIDANCE"], [files[0], "L3_NARRATIVE_LIMITS"],
  ...["L3_STORY_BACKGROUND_GUIDANCE", "L3_STORY_CRAFT_GUIDANCE", "L3_BACKGROUND_CRAFT_GUIDANCE"].map(name => [files[3], name]),
];
const code = [
  ...constants.map(([p, name]) => `const ${name} = ${variable(parsed[p], name)};`),
  "function narrativePromptContext() { return {}; }",
  "function storyReferences() { return { lore: {}, forCharacter: () => ({}) }; }",
  "function attachStateContext(request) { return {...request, system: request.system + '\\n' + STATE_CONTEXT_GUIDANCE}; }",
  fn(story, "meetingRooms").getText(story),
  fn(story, "intentForPrompt").getText(story),
  fn(story, "acceptedStoryContext").getText(story),
  ...names.map(name => fn(story, name).getText(story).replace(/^export /, "")),
  `({${[...names, "STATE_CONTEXT_GUIDANCE"].join(",")}})`,
].join("\n");
const api = vm.runInNewContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText);
const settings = { temperature: 1, maxTokens: 8192 };
const context = { snapshot: { contextHash: "{{contextHash}}", activeArcs: [], characters: [], rooms: [], dayIndex: 0 }, capabilities: [] };
const situation = { participantIds: [0, 1], locationIds: ["{{locationId}}"] };
const intent = "{{玩家输入，最多10000字符}}";
const state = { master: { charaNum: 0 }, charas: { 1: { callName: "{{角色名}}" } } };
const routes = [
  ["1. 候选方向", names[0], api[names[0]](context, settings, "free", intent), "点击手动入口首先只执行这一步；空白输入省略 playerIntent 条件句。"],
  ["2. 开场呈现", names[1], api[names[1]](context, situation, settings, intent), "选定方向后执行；原始输入与稳定背景均作为必要创作信息。"],
  ["3. 本幕剧情结构", names[2], api[names[2]](context, situation, settings, "{{phaseGoal}}", intent), "开场之后执行；实际发送时追加公共状态规则。"],
  ["4. 角色演出", names[3], api[names[3]](state, { actorId: 1, maxLines: 2 }, settings), "仅在剧情产生表达请求且开关允许时调用。示例 maxLines=2，真实值由当前 beat 限定为 1～8。"],
  ["5a. L2 角色选择", names[4], api[names[4]](state, { owner: "agent", actorId: 1, options: [] }, settings), "仅在接受的 agent-choice 节点到达时调用。"],
  ["5b. L3 导演选择", names[4], api[names[4]](state, { owner: "director", options: [] }, settings), "仅在接受的 director-choice 节点到达时调用。"],
  ["7. 后台演化", names[5], api[names[5]](context, { participantIds: [], capabilities: [] }, settings), "由 Runtime 条件、窗口和预算触发；完整背景来自 runtime.arc.background。"],
];
const fence = (lang, body) => `\`\`\`${lang}\n${body}\n\`\`\`\n\n`;
let md = "# 手动 L3 入口及后续 AI 提示词原文\n\n";
md += "由 `modernization/scripts/export-l3-manual-prompts.mjs` 从当前源码生成。只读取提示词源码，不读取存档/密钥，不调用模型。System 展开共享规则，User 保留实际 TypeScript 构造表达式；动态状态不是一份虚构的玩家请求。\n\n";
md += "流程：候选方向 → 玩家选定 → 开场 → 本幕结构 → Runtime 校验/执行；随后可产生演出、分支选择、续幕、后台演化。后三类并非每次点击都执行。\n\n";
md += "## 稳定背景与创作技法\n\n";
md += "StoryArc.background 长期绑定创作底稿。source=player 保存明确手动输入全文（最多10000字符）；source=generated 从选定的已验证候选建立背景；source=legacy 只使用旧档可恢复记录。后续阶段通过当前 Arc 读取完整背景，机会摘要不会覆盖它。背景不是已发生事实、角色共有知识或 gameplay authority。\n\n";
md += "创作指导采用本地 `claude-screenwriting-main` 中的欲望/需求、压力选择、场景价值转变、铺垫/兑现、类型承诺与节奏原则，适配开放式日常互动，不强制十五节拍、创伤设定或玩家结局。详见 [提炼与实现说明](L3-STORY-BACKGROUND-AND-CRAFT.md)。\n\n";
for (const [title, name, completion, note] of routes) {
  md += `## ${title}\n\n${note}\n\n源码：\`${files[0]}::${name}\`。\n\n### System 原文\n\n${fence("text", completion.system)}`;
  md += `### User 模板原文\n\n${fence("typescript", propertyExpression(name, "user"))}`;
  md += `参数：temperature=${propertyExpression(name, "temperature")}；maxTokens=${propertyExpression(name, "maxTokens")}；jsonMode=true。\n\n`;
  if (title.startsWith("1.")) md += "已承诺窗口的条件附加句（普通新手动故事不带此绑定）：\n\n" + fence("typescript", fn(story, name).body.statements.find(s => ts.isVariableStatement(s)
    && s.declarationList.declarations.some(d => d.name.getText(story) === "promisedLine")).getText(story));
  if (title.startsWith("5b.")) md += "## 6. 后续续幕\n\n复用第3节的结构提示词。没有新的 playerIntent 也会通过 runtime.currentStory.background 读取当前 Arc 的完整底稿；只延续当前幕的实际结果，不能重演开场。\n\n" + fence("typescript", fn(story, "requestNarrativeContinuation").getText(story));
}
md += "## 8. 实际发送前的附加规则与补查\n\n公共状态规则：\n\n" + fence("text", api.STATE_CONTEXT_GUIDANCE);
for (const name of ["requestNarrativeSituations", "requestNarrativeOpening"]) md += `### ${name}\n\n` + fence("typescript", fn(story, name).getText(story));
md += "演出/封闭分支选择调用 attachStateContext(..., false)，添加按观察者可见性筛选的 semantic_state，不开放补查：\n\n" + fence("typescript", fn(parsed[files[1]], "attachStateContext").getText(parsed[files[1]]));
md += "启用补查且模型合法请求 need_context 时，只允许一次后续请求。System 追加：\n\n" + fence("text", "补查已用完，现在必须输出最终答案；不得再次请求补查。");
md += "User 追加：\n\n" + fence("text", "state_query_result: {{经可见性与预算筛选的JSON结果}}");
md += "## 9. runtime 动态上下文\n\nruntime.currentStory 只绑定本次请求的 Arc；其他故事线可作为已知环境，但不得移植其底稿。完整投影与记忆检索辅助函数：\n\n";
md += "世界资料只作创作参考。每位角色只从自己的存档分支读取快照时刻前的可见记忆。玩家定稿的跑团叙述留在当幕记录里，不会结算成游戏状态。\n\n";
for (const name of ["topics", "storyQueries", "storyReferences", "warmStoryMemory"]) md += fence("typescript", fn(parsed[memorySource], name).getText(parsed[memorySource]));
for (const name of ["intentForPrompt", "narrativePromptContext", "acceptedStoryContext"]) md += fence("typescript", fn(story, name).getText(story));
md += "## 10. 阶段目标与自动窗口意图的构造\n\n";
for (const [p, name] of [[files[4], "compileNarrativeDirectorRequest"], [files[4], "compileNarrativeContinuationRequest"], [files[5], "describeArcInteractionIntent"]]) {
  md += `### ${name}\n\n源码：\`${p}\`。\n\n` + fence("typescript", fn(parsed[p], name).getText(parsed[p]));
}
md += "## 11. 范围\n\n- 导出6个构建器；封闭分支选择展开agent/director两种情况。旧短事件模板排序 buildStorySelectionCompletion 不由当前113入口调用。\n- 玩家另行点击COM300/AI Chat属于L1对话请求，不是113自行执行的步骤。\n- 所有新故事采用自由候选生成并以Arc保存背景，不自动选择天气调查/七夕/短故事剧情模板；待命名故事只是接受前的占位标题。确定性的基础节日和测试用 authored fixture 不改变，旧Arc沿用其已保存背景。\n- goals 的短摘要仍供兼容使用，不能代替 background 全文。结构校验保证合法性，不是文学质量或意图忠实度的语义审核。\n\n## 源文件校验值\n\n";
for (const p of files) md += `- \`${p}\` SHA-256: \`${crypto.createHash("sha256").update(texts[p]).digest("hex")}\`\n`;
const output = path.join(root, "modernization/docs/L3-MANUAL-PROMPTS-CURRENT.md");
if (process.argv.includes("--check")) {
  if (!fs.existsSync(output) || fs.readFileSync(output, "utf8").replaceAll("\r\n", "\n") !== md.replaceAll("\r\n", "\n")) {
    throw new Error("L3 prompt export is stale; run export-l3-manual-prompts.mjs");
  }
} else fs.writeFileSync(output, md, "utf8");
console.log(`L3 prompts: ${names.length} builders, ${routes.length} expanded systems, ${md.split("\n").length} lines${process.argv.includes("--check") ? " (current)" : " (written)"}`);
