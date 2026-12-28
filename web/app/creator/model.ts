/** Authoring data only. This module never imports or mutates GameState. */
export type NodeKind = "entry" | "dialogue" | "narration" | "condition" | "choice" | "random" | "image" | "note" | "end";
export type ConditionField = "lover" | "admiration" | "fondness" | "favor" | "trust" | "season" | "time" | "outdoors" | "bathroom" | "asleep" | "angry" | "result";
export type Compare = "eq" | "ne" | "gte" | "lte";
export interface StoryCondition { field: ConditionField; operator: Compare; value: string }
export interface StoryOption { id: string; label: string }
export interface StoryNode {
  id: string;
  kind: NodeKind;
  title: string;
  text: string;
  position: { x: number; y: number };
  color: string;
  continuation: "line" | "wait" | "join";
  conditions: StoryCondition[];
  match: "all" | "any";
  options: StoryOption[];
  collapsed: boolean;
  resource: string;
  imageHeight: number;
  alignment: "left" | "center" | "right";
}
export interface StoryEdge { id: string; source: string; target: string; port: string }
export interface StoryDocument {
  version: 1;
  title: string;
  character: string;
  characterId: number;
  variant: number;
  signature: string;
  trigger: "command" | "encounter";
  commandId: number;
  baseText: 0 | 1;
  nodes: StoryNode[];
  edges: StoryEdge[];
}
export interface Issue { severity: "error" | "warning"; message: string; nodeId?: string }
export const DRAFT_KEY = "eratw:kojo-studio:draft:v1";
export const NODE_LIMIT = 80;
export const NODE_KINDS: NodeKind[] = ["entry", "dialogue", "narration", "condition", "choice", "random", "image", "note", "end"];
export const NODE_INFO: Record<NodeKind, { label: string; description: string; category: string; accent: string }> = {
  entry: { label: "故事入口", description: "这段互动从哪里开始", category: "组织", accent: "#6f7d69" },
  dialogue: { label: "角色台词", description: "让角色说出自己的话", category: "写作", accent: "#a15d47" },
  narration: { label: "旁白描写", description: "动作、环境与内心描写", category: "写作", accent: "#827260" },
  condition: { label: "条件分支", description: "在不同状态下，说不同的话", category: "分支", accent: "#6c7c99" },
  choice: { label: "玩家选择", description: "把接下来的方向交给玩家", category: "分支", accent: "#8d6fa0" },
  random: { label: "随机差分", description: "让每次相遇有一点变化", category: "分支", accent: "#a78443" },
  image: { label: "显示图片", description: "插入已注册的游戏图片", category: "素材", accent: "#5b8a83" },
  note: { label: "创作便签", description: "记下灵感与备注", category: "组织", accent: "#ab9354" },
  end: { label: "结束互动", description: "把控制交还给游戏", category: "组织", accent: "#788079" },
};
export const CONDITION_INFO: Record<ConditionField, { label: string; numeric?: boolean; values?: [string, string][] }> = {
  lover: { label: "恋人", values: [["1", "是"], ["0", "否"]] },
  admiration: { label: "恋慕", values: [["1", "拥有"], ["0", "未拥有"]] },
  fondness: { label: "思慕", values: [["1", "拥有"], ["0", "未拥有"]] },
  favor: { label: "好感度", numeric: true },
  trust: { label: "信赖度", numeric: true },
  season: { label: "季节", values: [["1", "春天"], ["2", "夏天"], ["3", "秋天"], ["4", "冬天"]] },
  time: { label: "时段", values: [["morning", "早晨"], ["noon", "白天"], ["night", "夜晚"]] },
  outdoors: { label: "所在环境", values: [["1", "室外"], ["0", "室内"]] },
  bathroom: { label: "位于浴室", values: [["1", "是"], ["0", "否"]] },
  asleep: { label: "角色睡眠", values: [["1", "睡着"], ["0", "清醒"]] },
  angry: { label: "角色生气", values: [["1", "是"], ["0", "否"]] },
  result: { label: "指令结果", values: [["1", "大成功"], ["0", "成功"], ["-1", "失败"], ["-2", "大失败"]] },
};
export const COMMANDS = [
  [300, "交谈"], [301, "泡茶"], [302, "身体接触"], [303, "道歉"], [304, "帮忙干活"],
  [305, "索求膝枕"], [309, "摸头"], [311, "拥抱"], [333, "听牢骚"],
  [403, "休憩"], [415, "招待吃饭"], [416, "演奏"], [436, "读书"],
] as const;
export const CHARACTERS = [[1, "博丽灵梦"], [11, "雾雨魔理沙"], [15, "十六夜咲夜"], [17, "爱丽丝"], [59, "小恶魔"], [62, "蓬莱山辉夜"], [68, "风见幽香"]] as const;
export const newId = () => `n${globalThis.crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
export const isBranch = (kind: NodeKind) => ["condition", "choice", "random"].includes(kind);
export function createNode(kind: NodeKind, position = { x: 0, y: 0 }): StoryNode {
  return {
    id: newId(), kind, position, title: NODE_INFO[kind].label,
    text: kind === "note" ? "在这里记下备注。" : "",
    color: "#a15d47", continuation: "line", conditions: [{ field: "trust", operator: "gte", value: "100" }],
    match: "all", options: [{ id: "a", label: kind === "random" ? "差分一" : "选项一" }, { id: "b", label: kind === "random" ? "差分二" : "选项二" }],
    collapsed: false, resource: "", imageHeight: 600, alignment: "left",
  };
}
export function ports(node: StoryNode): StoryOption[] {
  if (node.kind === "condition") return [{ id: "yes", label: "满足条件" }, { id: "no", label: "其他情况" }];
  if (node.kind === "choice" || node.kind === "random") return node.options;
  if (node.kind === "end" || node.kind === "note") return [];
  return [{ id: "next", label: "继续" }];
}
export function describeCondition(condition: StoryCondition): string {
  const info = CONDITION_INFO[condition.field];
  const value = info.values?.find(([id]) => id === condition.value)?.[1] ?? condition.value;
  const op = { eq: "为", ne: "不为", gte: "至少", lte: "至多" }[condition.operator];
  return `${info.label}${op}${value}`;
}
export function blankDocument(): StoryDocument {
  const entry = createNode("entry", { x: 320, y: 60 });
  entry.title = "故事入口";
  return { version: 1, title: "未命名的互动", character: "博丽灵梦", characterId: 1, variant: 99,
    signature: "KOJO_STUDIO", trigger: "command", commandId: 301, baseText: 0, nodes: [entry], edges: [] };
}
export function exampleDocument(theme: "tea" | "greeting" | "random" = "tea"): StoryDocument {
  const document = blankDocument();
  const entry = document.nodes[0];
  document.title = theme === "tea" ? "春日的一杯茶" : theme === "greeting" ? "在神社初次见面" : "每天都不一样的问候";
  if (theme === "greeting") document.trigger = "encounter";
  if (theme === "random") document.commandId = 300;
  entry.title = theme === "tea" ? "泡茶时" : theme === "greeting" ? "初次见面" : "交谈时";
  const narration = createNode("narration"); narration.title = "廊下的午后";
  narration.text = "春风越过廊下，茶香在两人之间慢慢散开。";
  const branch = createNode(theme === "random" ? "random" : "condition");
  branch.title = theme === "random" ? "今天会听到哪一句？" : "已经熟悉彼此了吗？";
  const warm = createNode("dialogue"); warm.title = "熟悉的邀请";
  warm.text = "「茶还热着呢，{玩家}。再坐一会儿吧。」"; warm.continuation = "wait";
  const reserved = createNode("dialogue"); reserved.title = "初识的客气";
  reserved.text = "「刚泡好的茶。你要是不赶时间，就喝一杯吧。」";
  const choice = createNode("choice"); choice.title = "要再坐一会儿吗？";
  choice.options = [{ id: "a", label: "再坐一会儿" }, { id: "b", label: "起身告辞" }];
  const stay = createNode("narration"); stay.title = "把时间留给这杯茶";
  stay.text = "你在她身边坐下。远处的风铃又轻轻响了一声。"; stay.continuation = "wait";
  const leave = createNode("dialogue"); leave.title = "留待下次的约定";
  leave.text = "「那就下次吧。茶叶……还有很多。」"; leave.continuation = "wait";
  const end = createNode("end"); end.title = "这段互动到此结束";
  document.nodes = [entry, narration, branch, warm, reserved, choice, stay, leave, end];
  const link = (source: StoryNode, target: StoryNode, port = "next") => document.edges.push({ id: newId(), source: source.id, target: target.id, port });
  link(entry, narration); link(narration, branch);
  link(branch, warm, theme === "random" ? "a" : "yes"); link(branch, reserved, theme === "random" ? "b" : "no");
  link(warm, choice); link(reserved, choice); link(choice, stay, "a"); link(choice, leave, "b"); link(stay, end); link(leave, end);
  return arrangeDocument(document);
}
export function reachable(document: StoryDocument, start: string, stopAtCollapsed = false): Set<string> {
  const visited = new Set<string>();
  const map = new Map(document.nodes.map(node => [node.id, node]));
  const pending = [start];
  while (pending.length) {
    const id = pending.pop()!;
    if (visited.has(id) || !map.has(id)) continue;
    visited.add(id);
    if (stopAtCollapsed && map.get(id)?.collapsed) continue;
    for (const edge of document.edges) if (edge.source === id) pending.push(edge.target);
  }
  return visited;
}
/** Reachability preserves shared merge nodes and keeps disconnected sketch cards visible. */
export function visibleNodeIds(document: StoryDocument): Set<string> {
  const incoming = new Set(document.edges.map(edge => edge.target));
  const roots = document.nodes.filter(node => node.kind === "entry" || node.kind === "note" || !incoming.has(node.id));
  return new Set(roots.flatMap(root => [...reachable(document, root.id, true)]));
}
export function connectDocument(document: StoryDocument, source: string, target: string, port: string): StoryDocument {
  const node = document.nodes.find(item => item.id === source);
  const destination = document.nodes.find(item => item.id === target);
  if (!node || !destination || ["note", "entry"].includes(destination.kind) || !ports(node).some(item => item.id === port)) throw new Error("这个连接点不能连接到该节点。");
  if (source === target || reachable(document, target).has(source)) throw new Error("这条连线会形成循环。");
  return { ...document, edges: [...document.edges.filter(edge => edge.source !== source || edge.port !== port), { id: newId(), source, target, port }] };
}
export function removeNodes(document: StoryDocument, ids: string[]): StoryDocument {
  const removable = new Set(ids.filter(id => document.nodes.find(node => node.id === id)?.kind !== "entry"));
  return { ...document, nodes: document.nodes.filter(node => !removable.has(node.id)), edges: document.edges.filter(edge => !removable.has(edge.source) && !removable.has(edge.target)) };
}
export function arrangeDocument(document: StoryDocument): StoryDocument {
  const depth = new Map<string, number>();
  const incoming = new Map(document.nodes.map(node => [node.id, document.edges.filter(edge => edge.target === node.id).length]));
  const pending = document.nodes.filter(node => incoming.get(node.id) === 0).map(node => node.id);
  for (const id of pending) depth.set(id, 0);
  for (let index = 0; index < pending.length; index++) {
    const id = pending[index];
    for (const edge of document.edges.filter(item => item.source === id)) {
      depth.set(edge.target, Math.max(depth.get(edge.target) ?? 0, (depth.get(id) ?? 0) + 1));
      incoming.set(edge.target, (incoming.get(edge.target) ?? 1) - 1);
      if (incoming.get(edge.target) === 0) pending.push(edge.target);
    }
  }
  const levels = new Map<number, StoryNode[]>();
  for (const node of document.nodes) {
    const level = depth.get(node.id) ?? 0;
    levels.set(level, [...levels.get(level) ?? [], node]);
  }
  const widest = Math.max(1, ...[...levels.values()].map(nodes => nodes.length));
  return { ...document, nodes: document.nodes.map(node => {
    const level = depth.get(node.id) ?? 0;
    const row = levels.get(level)!;
    return { ...node, position: { x: 70 + ((widest - row.length) / 2 + row.indexOf(node)) * 310, y: 45 + level * 205 } };
  }) };
}
export function inspectDocument(document: StoryDocument): Issue[] {
  const issues: Issue[] = [];
  const add = (message: string, nodeId?: string, severity: Issue["severity"] = "error") => issues.push({ message, nodeId, severity });
  if (document.nodes.filter(node => node.kind === "entry").length !== 1) add("作品需要且只能有一个故事入口。");
  const used = new Set<string>();
  for (const node of document.nodes) {
    if (used.has(node.id)) add("两个节点使用了同一个编号。", node.id);
    used.add(node.id);
    if (["dialogue", "narration"].includes(node.kind) && !node.text.trim()) add(`「${node.title}」还没有文本。`, node.id);
    if (node.kind === "condition" && !node.conditions.length) add(`「${node.title}」还没有判断条件。`, node.id);
    if (node.kind === "image" && !node.resource.trim()) add(`「${node.title}」需要已注册的图片资源名称。`, node.id);
    if (["choice", "random"].includes(node.kind) && (node.options.length < 2 || node.options.some(option => !option.label.trim()))) add(`「${node.title}」至少需要两个有名称的分支。`, node.id);
    for (const port of ports(node)) if (!document.edges.some(edge => edge.source === node.id && edge.port === port.id)) add(`「${node.title}」的「${port.label}」还没有连接。`, node.id);
  }
  const exits = new Set<string>();
  for (const edge of document.edges) {
    const source = document.nodes.find(node => node.id === edge.source);
    if (!source || !used.has(edge.target)) add("有一条连线找不到对应的节点。");
    else if (!ports(source).some(port => port.id === edge.port)) add("有一条连线使用了已删除的分支。", edge.source);
    if (["note", "entry"].includes(document.nodes.find(node => node.id === edge.target)?.kind ?? "")) add("故事连线不能进入便签或重新进入故事入口。", edge.source);
    const key = `${edge.source}:${edge.port}`;
    if (exits.has(key)) add("一个出口连接了多个目标，请改用分支组件。", edge.source);
    exits.add(key);
  }
  const entry = document.nodes.find(node => node.kind === "entry");
  if (entry) {
    const connected = reachable(document, entry.id);
    for (const node of document.nodes) if (!connected.has(node.id) && node.kind !== "note") add(`「${node.title}」还没有接入故事。`, node.id);
  }
  const visiting = new Set<string>(); const visited = new Set<string>();
  const walk = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    if (document.edges.some(edge => edge.source === id && walk(edge.target))) return true;
    visiting.delete(id); visited.add(id); return false;
  };
  if (document.nodes.some(node => walk(node.id))) add("故事中存在循环，请断开回到上游的连线。");
  return issues;
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("草稿内容格式不正确。");
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string {
  if (typeof value !== "string" || value.length > max) throw new Error("草稿中有缺失或过长的文字。");
  return value;
}
function integer(value: unknown, min: number, max: number): number {
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) throw new Error("草稿中有超出范围的数值。");
  return Number(value);
}
/** Parse external JSON into fresh allowlisted data; never spread an untrusted record. */
export function parseDocument(value: unknown): StoryDocument {
  const root = record(value);
  if (root.version !== 1) throw new Error("这个草稿版本暂时无法打开。");
  if (!Array.isArray(root.nodes) || !root.nodes.length || root.nodes.length > NODE_LIMIT || !Array.isArray(root.edges) || root.edges.length > NODE_LIMIT * 4) throw new Error("草稿节点或连线数量超出上限。");
  if (!["command", "encounter"].includes(String(root.trigger)) || (root.baseText !== 0 && root.baseText !== 1)) throw new Error("草稿的故事入口设置不正确。");
  const signature = text(root.signature, 48);
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(signature)) throw new Error("作品短名只能使用英文字母、数字和下划线。");
  const nodes = root.nodes.map(raw => {
    const item = record(raw); const kind = item.kind as NodeKind;
    if (!NODE_KINDS.includes(kind)) throw new Error("草稿包含暂不支持的组件。");
    const position = record(item.position);
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y) || Math.abs(Number(position.x)) > 100000 || Math.abs(Number(position.y)) > 100000) throw new Error("节点的位置不正确。");
    if (!/^#[\da-fA-F]{6}$/.test(String(item.color)) || !["line", "wait", "join"].includes(String(item.continuation)) || !["all", "any"].includes(String(item.match)) || !["left", "center", "right"].includes(String(item.alignment)) || typeof item.collapsed !== "boolean") throw new Error("组件的显示设置不正确。");
    if (!Array.isArray(item.conditions) || item.conditions.length > 8 || !Array.isArray(item.options) || item.options.length > 6) throw new Error("组件的分支数量不正确。");
    const conditions = item.conditions.map(rawCondition => {
      const condition = record(rawCondition); const field = condition.field as ConditionField;
      const info = CONDITION_INFO[field]; const operator = condition.operator as Compare;
      if (!info || !["eq", "ne", "gte", "lte"].includes(operator)) throw new Error("草稿包含暂不支持的判断条件。");
      const value = text(condition.value, 24);
      if (info.numeric ? !/^-?\d{1,7}$/.test(value) : !info.values?.some(([id]) => id === value) || !["eq", "ne"].includes(operator)) throw new Error("判断条件的取值不正确。");
      return { field, operator, value };
    });
    const options = item.options.map(rawOption => { const option = record(rawOption); return { id: text(option.id, 48), label: text(option.label, 100) }; });
    if (new Set(options.map(option => option.id)).size !== options.length || options.some(option => !option.id)) throw new Error("组件中有重复或空白的分支编号。");
    const id = text(item.id, 80); if (!id) throw new Error("节点缺少编号。");
    return { id, kind, title: text(item.title, 100), text: text(item.text, 16000), position: { x: Number(position.x), y: Number(position.y) },
      color: String(item.color), continuation: item.continuation as StoryNode["continuation"], conditions, match: item.match as StoryNode["match"], options,
      collapsed: item.collapsed, resource: text(item.resource, 120), imageHeight: integer(item.imageHeight, 16, 1600), alignment: item.alignment as StoryNode["alignment"] };
  });
  const edges = root.edges.map(raw => { const item = record(raw); return { id: text(item.id, 80), source: text(item.source, 80), target: text(item.target, 80), port: text(item.port, 48) }; });
  if (new Set(nodes.map(node => node.id)).size !== nodes.length || new Set(edges.map(edge => edge.id)).size !== edges.length) throw new Error("草稿中有重复的节点或连线编号。");
  const ids = new Set(nodes.map(node => node.id));
  if (edges.some(edge => !ids.has(edge.source) || !ids.has(edge.target) || ["note", "entry"].includes(nodes.find(node => node.id === edge.target)!.kind) || !ports(nodes.find(node => node.id === edge.source)!).some(port => port.id === edge.port))) throw new Error("草稿中有无效的连线。");
  return { version: 1, title: text(root.title, 120), character: text(root.character, 80), characterId: integer(root.characterId, 0, 999),
    variant: integer(root.variant, 1, 999), signature, trigger: root.trigger as StoryDocument["trigger"], commandId: integer(root.commandId, 0, 19999),
    baseText: root.baseText as 0 | 1, nodes, edges };
}
