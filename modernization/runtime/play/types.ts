/** A bounded, local event. All capability and receipt references originate
 * in the runtime's current binding catalog; a rule cannot name state fields. */
export type PlayLocal = { type: "flag" } | { type: "counter" | "roots" | "round"; cap: number };
export type PlayComparison = "lt" | "lte" | "eq" | "gte" | "gt";
export type PlayCondition =
  | { all: PlayCondition[] }
  | { any: PlayCondition[] }
  | { has: string }
  | { atLeast: [string, number] }
  | { compare: [string, PlayComparison, string] }
  | { before: number }
  | { after: number };

export type PlayChange = { set: string } | { add: string } | { insertRoot: string } | { advanceRound: string };

export interface PlayActionRule {
  ref: string;
  when?: PlayCondition;
}

export interface PlayRuleV1 {
  version: 1;
  cause: string;
  window: string;
  roles: string[];
  locals: Record<string, PlayLocal>;
  actions: PlayActionRule[];
  watch: string[];
  on: Array<{ signal: string; when?: PlayCondition; changes: PlayChange[] }>;
  complete: PlayCondition;
  onDeadline: { partialIf?: PlayCondition; else: "expired" };
  maxDecisions: number;
}

/** Signal types carry a runtime fact, a bounded contribution, or an actual
 * evidence root. A report of an existing fact keeps the original root. */
export type PlaySignalBinding = (
  { kind: "fact" } | { kind: "points"; max: number } | { kind: "root" }
) & { family?: string; label?: string };
export interface PlaySignal {
  ref: string;
  root?: string;
  points?: number;
}

/** Adapter-supplied, conservative possibilities for the rule's reachability
 * audit. These are never used to settle a real action. */
export interface PlayActionBinding {
  label: string;
  actorId: number;
  /** Stable capability name and other actual participants, supplied by the adapter. */
  family?: string;
  participantRoles?: string[];
  minutes: number;
  availableFrom: number;
  availableUntil: number;
  maxUses: number;
  costs: Record<string, number>;
  outcomes: PlaySignal[][];
}

export interface PlayWorldBinding {
  actorId: number;
  family?: string;
  participantRoles?: string[];
  earliestTick: number;
  latestTick: number;
  maxUses: number;
  costs: Record<string, number>;
  /** A forecast of work after an actual acceptance, or an ordinary command
   * with no prerequisite. Merely requesting help does not satisfy it. */
  afterAction?: { ref: string; signal: string };
  /** An observer-only receipt from a real ordinary action. The compiler
   * cannot assume that this external action will happen for free. */
  externalOnly?: boolean;
  outcomes: PlaySignal[][];
}

export interface PlayCatalog {
  cause: string;
  window: string;
  startTick: number;
  deadlineTick: number;
  roles: Record<string, number>;
  resources: Record<string, number>;
  /** Semantic resource classes. Equal concrete resource keys still share one budget. */
  resourceFamilies?: Record<string, string>;
  actions: Record<string, PlayActionBinding>;
  world: Record<string, PlayWorldBinding>;
  signals: Record<string, PlaySignalBinding>;
}

export type PlayLocalValue = boolean | number | string[];
export type PlayStatus = "active" | "complete" | "partial" | "expired" | "declined" | "superseded" | "abandoned";

export interface PlayReceipt {
  id: string;
  cause: string;
  window: string;
  tick: number;
  actorId: number;
  /** The action adapter identifies a selected action. World receipts may
   * satisfy a watched signal without consuming a player decision. */
  actionRef?: string;
  /** Actual command start time, retained by live adapters for save replay. */
  startedAt?: number;
  worldRef?: string;
  signals: PlaySignal[];
}

export interface PlayInstance {
  id: string;
  rule: PlayRuleV1;
  catalog: PlayCatalog;
  values: Record<string, PlayLocalValue>;
  status: PlayStatus;
  tick: number;
  decisions: number;
  uses: Record<string, number>;
  /** Bound resource budget for local planning. The actual world adapter is
   * still responsible for rechecking and spending inventory. */
  remainingResources: Record<string, number>;
  receipts: PlayReceipt[];
  pending?: { ref: string; requestId: string; startedAt: number; dueAt: number };
  revision: number;
}
