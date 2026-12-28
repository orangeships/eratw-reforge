import { evaluatePlayCondition } from "./conditions.js";
import type { PlayCatalog, PlayCondition, PlayInstance, PlayRuleV1, PlaySignalBinding } from "./types.js";
import type { PlayRecipeV1 } from "./recipe.js";

const FAMILY_LABELS: Record<string, string> = {
  "room.cleaned": "房间收拾妥当",
  "room.swept": "完成一次打扫",
  "dish.ready": "准备好一道料理",
  "tea.served": "一起喝茶",
  "meal.shared": "一起用餐",
  "meal.eaten": "吃一顿现成的饭",
  "conversation.shared": "聊上一会儿",
};

function transferredLabel(binding: PlaySignalBinding | undefined): string {
  return binding?.label ?? (binding?.family && FAMILY_LABELS[binding.family]) ?? "相应进展";
}

function localLabel(rule: PlayRuleV1, signals: Record<string, PlaySignalBinding>, ref: string): string {
  const labels = [...new Set(rule.on.filter(transition => transition.changes.some(change => Object.values(change)[0] === ref))
    .map(transition => transferredLabel(signals[transition.signal])))];
  return labels.join("或") || "相关进展";
}

export function describePlayCondition(rule: PlayRuleV1, signals: Record<string, PlaySignalBinding>, condition: PlayCondition): string {
  const name = (ref: string) => localLabel(rule, signals, ref);
  const describe = (child: PlayCondition) => describePlayCondition(rule, signals, child);
  if ("all" in condition) {
    const simple = condition.all.every(child => !("any" in child));
    return condition.all.map(describe).join(simple ? "，" : "，还要");
  }
  if ("any" in condition) return condition.any.map(child => "all" in child ? `（${describe(child)}）` : describe(child)).join("或");
  if ("has" in condition) return name(condition.has);
  if ("atLeast" in condition) {
    const [ref, threshold] = condition.atLeast;
    const type = rule.locals[ref]?.type;
    return type === "roots" ? `${name(ref)}（至少 ${threshold} 份独立依据）`
      : type === "round" ? `${name(ref)}（至少 ${threshold} 轮）` : `${name(ref)}（累计 ${threshold}）`;
  }
  if ("compare" in condition) {
    const [left, comparison, right] = condition.compare;
    const words = { eq: "等于", gt: "超过", gte: "不少于", lt: "少于", lte: "不超过" };
    return `${name(left)}${words[comparison]}${name(right)}`;
  }
  return "before" in condition ? `在开始后 ${condition.before} 分钟内` : `开始至少 ${condition.after} 分钟后`;
}

export function playGoalText(rule: PlayRuleV1, catalog: PlayCatalog): string {
  return describePlayCondition(rule, catalog.signals, rule.complete);
}

export function playMilestones(instance: PlayInstance): { label: string; done: boolean }[] {
  const goal = instance.rule.complete;
  const requirements = "all" in goal ? goal.all : [goal];
  return requirements.map(condition => ({
    label: describePlayCondition(instance.rule, instance.catalog.signals, condition),
    done: evaluatePlayCondition(condition, instance),
  }));
}

/** Saved recipes contain no prose. Their journal summary is rendered locally
 * from registered meanings, with actual labels supplied when rebound. */
export function portablePlayGoal(recipe: PlayRecipeV1): string {
  const signals: Record<string, PlaySignalBinding> = Object.fromEntries(Object.entries(recipe.signals).map(([key, binding]) =>
    [key, binding.kind === "points" ? { kind: "points", family: binding.family, max: 6 } : { kind: binding.kind, family: binding.family }]));
  return describePlayCondition(recipe.rule, signals, recipe.rule.complete);
}
