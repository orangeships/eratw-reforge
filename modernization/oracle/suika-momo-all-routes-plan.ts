import type { GeneratedNativeDialogueAssets } from "../runtime/kojo/native-packs/generated-assets.js";
import type { KojoEffectTarget, KojoNode } from "../runtime/kojo/types.js";
import {
  ABL_ID,
  BASE_ID,
  CFLAG_ID,
  TALENT_ID,
} from "../runtime/state/settlement.js";
import { TFLAG_ID } from "../runtime/state/tflag.js";
import type {
  KojoOracleCase,
  KojoOracleCategory,
  KojoOracleStateRef,
  KojoOracleStateValue,
} from "./kojo-batch-protocol.js";
import {
  SUIKA_MOMO_CHARA_NUM,
  SUIKA_MOMO_ORACLE_SEED,
  SUIKA_MOMO_VARIANT,
} from "./suika-momo-batch-plan.js";

const COUNTER_ACTION_TCVAR_ID = 20;
const PALAM_DETAIL_TCVAR_ID = 50;

const REPRESENTATIVE_STATE: readonly KojoOracleStateValue[] = [
  // Source CSV initialization: the default player has a penis and Suika has
  // a vagina. Formatter and anatomy gates must compare the same baseline.
  { scope: "MASTER", namespace: "TALENT", id: TALENT_ID.性別, value: 2 },
  { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.性別, value: 1 },
  { scope: "MASTER", namespace: "BASE", id: BASE_ID.体力, value: 10_000 },
  { scope: "MASTER", namespace: "MAXBASE", id: BASE_ID.体力, value: 10_000 },
  { scope: "MASTER", namespace: "BASE", id: BASE_ID.気力, value: 10_000 },
  { scope: "MASTER", namespace: "MAXBASE", id: BASE_ID.気力, value: 10_000 },
  { scope: "TARGET", namespace: "BASE", id: BASE_ID.体力, value: 10_000 },
  { scope: "TARGET", namespace: "MAXBASE", id: BASE_ID.体力, value: 10_000 },
  { scope: "TARGET", namespace: "BASE", id: BASE_ID.気力, value: 10_000 },
  { scope: "TARGET", namespace: "MAXBASE", id: BASE_ID.気力, value: 10_000 },
  { scope: "TARGET", namespace: "BASE", id: BASE_ID.酒気, value: 0 },
  { scope: "TARGET", namespace: "MAXBASE", id: BASE_ID.酒気, value: 3_000 },
  { scope: "TARGET", namespace: "ABL", id: ABL_ID.親密, value: 10 },
  { scope: "TARGET", namespace: "CFLAG", id: CFLAG_ID.好感度, value: 50_000 },
  { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.思慕, value: 1 },
  { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.恋慕, value: 1 },
  { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.恋人, value: 1 },
  { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.愛欲, value: 1 },
  { scope: "TARGET", namespace: "TALENT", id: TALENT_ID.炮友, value: 1 },
  { scope: "GLOBAL", namespace: "TFLAG", id: TFLAG_ID.SELECTCOM的分岐, value: 0 },
];

export interface SuikaMomoRouteOracleCase {
  readonly routeKey: string;
  readonly node: KojoNode;
  readonly fixture: KojoOracleCase;
  readonly palamKind?: "A" | "A2" | "B" | "B2" | "C" | "F";
  readonly palamDetail?: string;
  readonly markLevel?: 1 | 2 | 3;
}

function refKey(value: KojoOracleStateRef): string {
  return `${value.scope}:${value.namespace}:${value.id}`;
}

function stateWith(overrides: readonly KojoOracleStateValue[]): KojoOracleStateValue[] {
  const values = new Map(REPRESENTATIVE_STATE.map((entry) => [refKey(entry), entry]));
  for (const entry of overrides) values.set(refKey(entry), entry);
  return [...values.values()];
}

function watchForTarget(target: KojoEffectTarget): KojoOracleStateRef | null {
  if (target.ns === "FLAG" || target.ns === "TFLAG") {
    return { scope: "GLOBAL", namespace: target.ns, id: target.id };
  }
  const scope = target.scope === "MASTER" || target.scope === 0
    ? "MASTER"
    : target.scope === "TARGET" || target.scope === SUIKA_MOMO_CHARA_NUM
      ? "TARGET"
      : null;
  if (!scope) return null;
  return { scope, namespace: target.ns, id: target.id };
}

function nodeInstrumentation(node: KojoNode): {
  watch: KojoOracleStateRef[];
  additionalCharaNums: number[];
} {
  const watches = new Map<string, KojoOracleStateRef>();
  const additionalCharaNums = new Set<number>();
  const visit = (current: KojoNode): void => {
    switch (current.type) {
      case "effect": {
        const ref = watchForTarget(current.effect.target);
        if (ref) watches.set(refKey(ref), ref);
        const scope = current.effect.target.scope;
        if (typeof scope === "number" && scope !== 0 && scope !== SUIKA_MOMO_CHARA_NUM) {
          additionalCharaNums.add(scope);
        }
        return;
      }
      case "lines":
      case "break":
      case "continue":
      case "local-set":
      case "result-set":
      case "return":
      case "unsupported-effect":
        return;
      case "seq":
        current.children.forEach(visit);
        return;
      case "if":
        current.arms.forEach((arm) => visit(arm.body));
        return;
      case "rand":
        current.cases.forEach(visit);
        return;
      case "select":
        current.cases.forEach((entry) => visit(entry.body));
        if (current.defaultCase) visit(current.defaultCase);
        return;
      case "choice":
        current.options.forEach((option) => visit(option.body));
        return;
      case "input":
        current.options.forEach((option) => visit(option.body));
        return;
      case "for":
      case "repeat":
      case "while":
        visit(current.body);
        return;
    }
  };
  visit(node);
  return { watch: [...watches.values()], additionalCharaNums: [...additionalCharaNums].sort((a, b) => a - b) };
}

function makeFixture(
  id: string,
  category: KojoOracleCategory,
  timing: number,
  node: KojoNode,
  overrides: readonly KojoOracleStateValue[] = [],
  args: readonly number[] = [],
): KojoOracleCase {
  const instrumentation = nodeInstrumentation(node);
  return {
    id,
    targetCharaNum: SUIKA_MOMO_CHARA_NUM,
    ...(instrumentation.additionalCharaNums.length > 0
      ? { additionalCharaNums: instrumentation.additionalCharaNums }
      : {}),
    variantCode: SUIKA_MOMO_VARIANT,
    category,
    timing,
    args,
    rngSeed: SUIKA_MOMO_ORACLE_SEED,
    state: stateWith(overrides),
    watch: instrumentation.watch,
  };
}

function numericRoutes(
  family: "COM" | "SCOM" | "EVENT" | "SP_EVENT" | "COUNTER",
  category: KojoOracleCategory,
  values: Readonly<Record<string, KojoNode>>,
): SuikaMomoRouteOracleCase[] {
  return Object.entries(values)
    .sort(([left], [right]) => Number(left) - Number(right))
    .map(([key, node]) => {
      const value = Number(key);
      const counterState: KojoOracleStateValue[] = category === "COUNTER"
        ? [{ scope: "TARGET", namespace: "TCVAR", id: COUNTER_ACTION_TCVAR_ID, value }]
        : [];
      return {
        routeKey: `${family}:${key}`,
        node,
        fixture: {
          ...makeFixture(
          `k10-v1-${family.toLowerCase()}-${key}`,
          category,
          category === "COUNTER" ? 0 : value,
          node,
          counterState,
          ),
          // COM44's authored `STRCOUNT(CSTR:処女喪失履歴, "振动棒")`
          // base path is specifically the no-history state. It is explicit
          // here rather than relying on an absent CSTR becoming empty.
          ...(family === "COM" && value === 44
            ? { stringState: [{ scope: "TARGET" as const, namespace: "CSTR" as const, key: "処女喪失履歴", value: "" }] }
            : {}),
        },
      };
    });
}

function palamRoute(key: string, node: KojoNode): SuikaMomoRouteOracleCase {
  const [kind, detail = ""] = key.split(":") as [SuikaMomoRouteOracleCase["palamKind"], string];
  const overrides: KojoOracleStateValue[] = [];
  let timing: number;
  if (kind === "A" || kind === "A2") {
    timing = 1;
    overrides.push({
      scope: "TARGET",
      namespace: "TCVAR",
      id: PALAM_DETAIL_TCVAR_ID,
      value: 2 ** Number(detail),
    });
  } else if (kind === "B" || kind === "B2") {
    timing = 2;
  } else if (kind === "C") {
    timing = 3;
  } else if (kind === "F") {
    timing = 6;
  } else {
    throw new Error(`unsupported Suika PALAM route ${key}`);
  }
  if (kind === "A2" || kind === "B2") {
    overrides.push({ scope: "TARGET", namespace: "CFLAG", id: CFLAG_ID.恶作剧, value: 1 });
  }
  return {
    routeKey: `PALAM:${key}`,
    node,
    fixture: makeFixture(`k10-v1-palam-${kind.toLowerCase()}-${detail || "base"}`, "PALAM", timing, node, overrides),
    palamKind: kind,
    palamDetail: detail || undefined,
  };
}

export function buildSuikaMomoAllRoutesOracleCases(
  assets: GeneratedNativeDialogueAssets,
): SuikaMomoRouteOracleCase[] {
  const routes: SuikaMomoRouteOracleCase[] = [
    ...numericRoutes("COM", "COMMAND", assets.byCom),
    ...numericRoutes("SCOM", "SCOM", assets.byScom),
    ...numericRoutes("EVENT", "EVENT", assets.byEvent),
    ...numericRoutes("SP_EVENT", "SP_EVENT", assets.bySpEvent),
    ...numericRoutes("COUNTER", "COUNTER", assets.byCounter),
    ...Object.entries(assets.byPalam).map(([key, node]) => palamRoute(key, node)),
  ];
  if (assets.encounter) {
    const encounterFixture = makeFixture("k10-v1-encounter", "ENCOUNTER", 0, assets.encounter, [], [1, 0]);
    routes.push({
      routeKey: "ENCOUNTER",
      node: assets.encounter,
      fixture: { ...encounterFixture, input: { kind: "string", value: "0" } },
    });
  }
  if (assets.mark) {
    const level = 1 as const;
    routes.push({
      routeKey: "MARK",
      node: assets.mark,
      fixture: makeFixture("k10-v1-mark", "MARK", 0, assets.mark, [
        { scope: "GLOBAL", namespace: "TFLAG", id: TFLAG_ID.反発刻印取得, value: level },
      ]),
      markLevel: level,
    });
  }
  // UPDATE hooks are invoked directly by the shop updater, not through
  // KOJO_MESSAGE_SEND. The batch Oracle protocol only covers dispatcher
  // categories, so keep UPDATE visible in the asset count without pretending
  // it is executable as an ordinary kojo route.
  const oracleRouteCount = assets.sourceRouteCount - (assets.update ? 1 : 0);
  if (routes.length !== oracleRouteCount) {
    throw new Error(`Suika route plan generated ${routes.length}/${oracleRouteCount} dispatcher fixtures`);
  }
  return routes;
}
