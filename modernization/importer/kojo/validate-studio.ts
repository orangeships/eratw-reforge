import type { KojoNode } from "../../runtime/kojo/types.js";
import { isFunctionCallPredicateSupported, isFunctionCallValueSupported } from "../../runtime/kojo/static-router.js";

/** Validate ONLY Studio exports. Authored graphs must be acyclic. Use the
 * compiled choice options here: the ERB export includes an invalid-input
 * retry that is never an option in the player UI. No GameState or RNG. */
export function validateStudioKojoTree(tree: KojoNode): void {
  type Destination = KojoNode | undefined;
  const edges = new Map<KojoNode, Set<KojoNode>>();
  const visit = (node: KojoNode, next: Destination, scope: ReadonlyMap<string, Destination>) => {
    const targets = new Set<KojoNode>();
    edges.set(node, targets);
    const link = (target: Destination) => { if (target) targets.add(target); };
    const branch = (child: KojoNode) => { link(child); visit(child, next, scope); };
    switch (node.type) {
      case "unsupported-effect":
        throw new Error("第 " + node.line + " 行，" + node.reason + " " + node.raw.slice(0, 100));
      case "return": return;
      case "goto":
        if (!scope.has(node.label)) throw new Error("第 " + node.line + " 行找不到可达标签 $" + node.label);
        link(scope.get(node.label));
        return;
      case "seq": {
        const labels = new Map(scope);
        for (const [name, position] of Object.entries(node.labels ?? {})) {
          labels.set(name, node.children[position] ?? next);
        }
        link(node.children[0] ?? next);
        node.children.forEach((child, i) => visit(child, node.children[i + 1] ?? next, labels));
        return;
      }
      case "if":
        for (const arm of node.arms) branch(arm.body);
        if (!node.arms.some(arm => arm.predicate.kind === "always")) link(next);
        return;
      case "rand":
        node.cases.forEach(branch);
        return;
      case "select":
        for (const arm of node.cases) branch(arm.body);
        if (node.defaultCase) branch(node.defaultCase);
        else link(next);
        return;
      case "input":
      case "choice":
        if (!node.options.length) throw new Error("第 " + node.line + " 行的选项为空");
        for (const option of node.options) branch(option.body);
        return;
      case "call":
        visit(node.body, undefined, new Map());
        break;
      case "while": case "repeat": case "for": case "continue": case "break":
        throw new Error("工作台导出不支持循环指令 " + node.type);
    }
    link(next);
  };
  visit(tree, undefined, new Map());

  // Predicate/value failures can sit in an unselected branch or CALL argument.
  const checkValues = (item: unknown): void => {
    if (!item || typeof item !== "object") return;
    const value = item as { kind?: string; name?: string; node?: KojoNode };
    if (value.kind === "unknown" || value.kind === "unknown_var_nonzero") throw new Error("条件无法解析");
    if ((value.kind === "function-call-stub" && !isFunctionCallValueSupported(value.name!)) ||
        (value.kind === "function-call" && !isFunctionCallPredicateSupported(value.name!))) {
      throw new Error("未知函数 " + value.name);
    }
    if (value.kind === "linked-function" && value.node) visit(value.node, undefined, new Map());
    Object.values(item).forEach(checkValues);
  };
  checkValues(tree);

  // A backward jump is legal if it cannot lead back to itself. Check all
  // components, including labels only reachable via secondary answers.
  const incoming = new Map<KojoNode, number>();
  for (const targets of edges.values()) {
    for (const target of targets) incoming.set(target, (incoming.get(target) ?? 0) + 1);
  }
  const pending = [...edges.keys()].filter(node => !incoming.has(node));
  while (pending.length) {
    const current = pending.pop()!;
    for (const target of edges.get(current)!) {
      const count = incoming.get(target)! - 1;
      if (count === 0) pending.push(target);
      incoming.set(target, count);
    }
    edges.delete(current);
  }
  if (edges.size) {
    const jump = [...edges.keys()].find(node => node.type === "goto");
    throw new Error("工作台跳转形成循环" + (jump?.type === "goto" ? "，第 " + jump.line + " 行 GOTO " + jump.label : ""));
  }
}
