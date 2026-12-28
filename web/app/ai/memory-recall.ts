import type { AgentMemoryBlockV1 } from "../../../modernization/runtime/agent/memory-archive.js";
import { isWorldMemoryExperience } from "../../../modernization/runtime/agent/world-memory.js";
import { conceptMatches, fuseMemoryRanks, memoryConcepts, memoryVectorCache, withoutDatePrefix, type LocalMemoryEncoder } from "./memory-hybrid.js";

export type { LocalMemoryEncoder } from "./memory-hybrid.js";

const IGNORED = new Set([
  "什么", "怎么", "我们", "你们", "可以", "今天", "昨天", "现在", "这个", "那个", "觉得",
  "说话", "聊天", "记得", "还记", "上次", "之前", "以前", "后来", "那件", "件事", "一样",
  "一下", "一起", "你好", "好的", "知道", "是不", "不是", "你还", "你记", "记不", "得吗",
  "们说", "说过", "说的", "过的", "还想", "想问", "the", "you", "and", "that", "what",
  "那天", "那次", "当时", "那时", "时候", "的事", "的时", "事情", "还没", "没有",
]);
const MAX_CANDIDATES = 64;
const MAX_POSTINGS_PER_TERM = 512;
const MAX_CANDIDATE_POOL = 512;
const EXCERPT_CHARS = 480;

function normalize(text: string): string {
  return text.normalize("NFKC").toLowerCase();
}

function terms(text: string): Set<string> {
  const result = new Set<string>();
  for (const run of normalize(text).match(/\p{Script=Han}+|[a-z0-9]{2,}/gu) ?? []) {
    if (/^\p{Script=Han}/u.test(run)) {
      for (let i = 0; i + 1 < run.length; i++) {
        const term = run.slice(i, i + 2);
        if (!IGNORED.has(term)) result.add(term);
      }
    } else if (!IGNORED.has(run)) result.add(run);
  }
  return result;
}

/** Remove the ordinary question frame so a two-character topic such as
 * “捕虫” can match a stored fact in “听说我捕虫的事了吗？”. */
function topicPhrase(cue: string): string {
  return withoutDatePrefix(normalize(cue).trim()
    .replace(/^(?:你)?(?:还|有没有|是否)?(?:记不记得|记得|听说|知道)(?:过|了)?(?:我们|我)?\s*/u, ""))
    .replace(/^(?:上次|之前|那天|那次|以前)(?:的)?/u, "")
    .replace(/[吗呢么?？!！。\s]+$/u, "")
    .replace(/(?:的)?(?:那件)?(?:事情|事)(?:了)?$/u, "");
}

const GREETING = /^(?:嗨|早|早安|早上好|午安|晚上好|晚安|你好|您好|在吗|在不在|好久不见|谢谢|多谢|没事|再见|拜拜|嗯嗯|哈哈|hello|hi)[哦啊呀啦呢嘛~～]*$/u;

function recallableKind(block: AgentMemoryBlockV1): boolean {
  return ["ai-dialogue", "ai-choice", "legacy-dialogue", "world-evidence"].includes(block.record.kind);
}

export interface MemoryRecallScope {
  /** World time and branch head are separate checks. */
  dayIndex?: number;
  tick?: number;
  excludeSourceIds?: ReadonlySet<string>;
  excludeSessionIds?: ReadonlySet<string>;
  includeWorldEvidence?: boolean;
  /** Explicit ordinary L1 opt-in. Never set by Night or the Director. */
  preferPinned?: boolean;
  /** Missing or cold encoders leave offline lexical + concept recall intact. */
  encoder?: LocalMemoryEncoder;
  /** Smaller batches leave room for a foreground turn's deadline. */
  documentBatch?: number;
  signal?: AbortSignal;
}

function playerDialogue(block: AgentMemoryBlockV1): boolean {
  const { record } = block;
  return (record.kind === "ai-dialogue" || record.kind === "ai-choice") && !record.incomplete
    && record.lines.some(line => line.speaker === "player" && line.text.trim())
    && record.lines.some(line => line.speaker === "character" && line.text.trim());
}

function eligible(block: AgentMemoryBlockV1, scope: MemoryRecallScope): boolean {
  const { record } = block;
  return (scope.dayIndex === undefined || record.dayIndex <= scope.dayIndex)
    && (scope.tick === undefined || record.tick <= scope.tick)
    && (scope.includeWorldEvidence !== false || record.kind !== "world-evidence")
    && !scope.excludeSourceIds?.has(record.sourceId)
    && !(record.sessionId && scope.excludeSessionIds?.has(record.sessionId));
}

function transcript(block: AgentMemoryBlockV1): string {
  if (block.record.kind === "world-evidence") return block.record.lines[0]!.text;
  return block.record.lines.map(line => `${line.speaker === "player" ? "玩家" : "角色"}：${line.text}`).join("\n");
}

function vectorText(block: AgentMemoryBlockV1): string {
  const full = transcript(block);
  return full.length <= EXCERPT_CHARS ? full : full.slice(0, EXCERPT_CHARS - 1) + "…";
}

export interface RecalledMemory {
  sourceId: string;
  sessionId?: string;
  dayIndex: number;
  tick: number;
  kind: string;
  text: string;
  incomplete?: true;
  followUp?: Pick<RecalledMemory, "sourceId" | "dayIndex" | "tick" | "text">;
}

export interface SharedExchangeMemory {
  sourceId: string;
  sessionId?: string;
  dayIndex: number;
  tick: number;
  location: string | null;
  kind: "dialogue" | "experience";
  detail?: string;
}

function sharedExchange(block: AgentMemoryBlockV1): SharedExchangeMemory | undefined {
  const { record } = block;
  const isDialogue = ["ai-dialogue", "ai-choice", "legacy-dialogue"].includes(record.kind)
    && !record.incomplete && record.lines.some(line => line.speaker === "player")
    && record.lines.some(line => line.speaker === "character");
  const fact = record.kind === "world-evidence" && isWorldMemoryExperience(record.details) ? record.details : undefined;
  const isSharedFact = fact && fact.kind !== "reported-observation" && fact.actorIds.includes(0)
    && fact.actorIds.includes(record.charaNum) && fact.visibility.participantIds.includes(0)
    && fact.visibility.participantIds.includes(record.charaNum);
  if (!isDialogue && !isSharedFact) return;
  return { sourceId: record.sourceId, sessionId: record.sessionId, dayIndex: record.dayIndex,
    tick: record.tick, location: record.location, kind: isDialogue ? "dialogue" : "experience",
    ...(isSharedFact ? { detail: record.lines[0]!.text } : {}) };
}

/** Keep the speaker and the strongest matching original sentence. When an
 * unusually long unpunctuated line must be excerpted, mark the omission. */
function excerpt(block: AgentMemoryBlockV1, query: readonly string[], phrase: string): string {
  // Evidence prose is a labeled observation, not a character's utterance.
  if (block.record.kind === "world-evidence") return block.record.lines[0]!.text;
  const full = transcript(block);
  if (full.length <= EXCERPT_CHARS) return full;
  if (!query.length) return vectorText(block);
  let best: { text: string; speaker: string; score: number } | undefined;
  for (const line of block.record.lines) {
    const speaker = line.speaker === "player" ? "玩家：" : "角色：";
    for (const sentence of line.text.match(/[^。！？!?；;\n]+[。！？!?；;]*|[。！？!?；;]+/gu) ?? []) {
      const normalized = normalize(sentence);
      const score = query.filter(term => normalized.includes(term)).length + (phrase && normalized.includes(phrase) ? 4 : 0);
      if (score > 0 && (!best || score > best.score)) best = { text: sentence, speaker, score };
    }
  }
  if (!best) return "";
  const budget = EXCERPT_CHARS - best.speaker.length - 2;
  if (best.text.length <= budget) return best.speaker + best.text;
  const normalized = normalize(best.text);
  // A full-width/Unicode normalization may change offsets. In that case,
  // locate the same term in the original where possible.
  const original = best.text.toLowerCase();
  const hits = [phrase, ...query].filter(Boolean).map(term =>
    (normalized.length === original.length ? normalized : original).indexOf(term)).filter(i => i >= 0);
  const start = Math.max(0, (hits.length ? Math.min(...hits) : 0) - 120);
  return best.speaker + (start ? "…" : "") + best.text.slice(start, start + budget)
    + (start + budget < best.text.length ? "…" : "");
}

/** Derived, disposable index for exactly one character's reachable branch.
 * No cross-character document statistics or unrelated future postings. */
export class CharacterMemoryIndex {
  private readonly byId = new Map<string, AgentMemoryBlockV1>();
  private readonly bySource = new Map<string, AgentMemoryBlockV1>();
  private readonly evidenceGroups = new Map<string, AgentMemoryBlockV1[]>();
  private readonly sharedExchanges: SharedExchangeMemory[] = [];
  private readonly postings = new Map<string, { ids: Set<string>; count: number }>();
  private readonly warmPool: string[] = [];
  private readonly recentDialogs: string[] = [];
  head: string | null = null;

  constructor(readonly actor: number) {}

  has(id: string): boolean { return this.byId.has(id); }
  source(id: string): AgentMemoryBlockV1 | undefined { return this.bySource.get(id); }

  playerBlock(id: string, scope: MemoryRecallScope): AgentMemoryBlockV1 | undefined {
    const block = this.byId.get(id);
    return block && playerDialogue(block) && eligible(block, scope) ? block : undefined;
  }

  recentPlayerBlocks(scope: MemoryRecallScope): AgentMemoryBlockV1[] {
    return this.recentDialogs.flatMap(id => this.playerBlock(id, scope) ?? []).reverse();
  }

  append(block: AgentMemoryBlockV1): void {
    if (block.parentId !== this.head || block.record.charaNum !== this.actor || this.byId.has(block.id)) {
      throw new Error("Invalid memory index ancestry");
    }
    this.head = block.id;
    this.byId.set(block.id, block);
    if (!this.bySource.has(block.record.sourceId)) this.bySource.set(block.record.sourceId, block);
    if (!recallableKind(block)) return;
    if (playerDialogue(block)) {
      this.recentDialogs.push(block.id);
      if (this.recentDialogs.length > MAX_CANDIDATES) this.recentDialogs.shift();
    }
    const shared = sharedExchange(block);
    if (shared) {
      let low = 0, high = this.sharedExchanges.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (this.sharedExchanges[mid]!.tick <= shared.tick) low = mid + 1;
        else high = mid;
      }
      this.sharedExchanges.splice(low, 0, shared);
    }
    if (block.record.kind === "world-evidence" && block.record.sessionId) {
      const previous = this.evidenceGroups.get(block.record.sessionId) ?? [];
      previous.push(block);
      this.evidenceGroups.set(block.record.sessionId, previous);
    }
    this.warmPool.push(block.id);
    if (this.warmPool.length > MAX_CANDIDATE_POOL) this.warmPool.shift();
    const text = block.record.lines.map(line => line.text).join("\n");
    for (const term of [...terms(text), ...memoryConcepts(text).map(key => "#" + key)]) {
      let posting = this.postings.get(term);
      if (!posting) this.postings.set(term, posting = { ids: new Set(), count: 0 });
      posting.count++;
      posting.ids.add(block.id);
      if (posting.ids.size > MAX_POSTINGS_PER_TERM) posting.ids.delete(posting.ids.values().next().value!);
    }
  }

  /** Prefer new, visible originals. A topic found through an old rare
   * posting can enter the vector cache even beyond this recent window. */
  vectorSeeds(cue: string, scope: MemoryRecallScope, encoder: LocalMemoryEncoder): { id: string; text: string }[] {
    const cached = memoryVectorCache(encoder).documents;
    const seeds: { id: string; text: string }[] = [];
    let visible: AgentMemoryBlockV1 | undefined;
    const add = (id: string) => {
      const block = this.byId.get(id)!;
      if (!eligible(block, scope)) return;
      visible ??= block;
      if (!cached.has(id) && !seeds.some(row => row.id === id)) seeds.push({ id, text: vectorText(block) });
    };
    for (const term of this.queryTerms(cue).slice(0, 3)) {
      const ids = this.postings.get(term)!.ids;
      if (ids.size <= 8) for (const id of ids) add(id);
      if (seeds.length >= 4) break;
    }
    for (let i = this.warmPool.length - 1; i >= 0 && seeds.length < 8; i--) add(this.warmPool[i]!);
    if (!seeds.length && visible) seeds.push({ id: visible.id, text: vectorText(visible) });
    return seeds.slice(0, 8);
  }

  private queryTerms(cue: string): string[] {
    return [...terms(cue)].filter(term => this.postings.has(term))
      .sort((a, b) => this.postings.get(a)!.count - this.postings.get(b)!.count || a.localeCompare(b))
      .slice(0, 32);
  }

  latestSharedExchange(scope: MemoryRecallScope): SharedExchangeMemory | undefined {
    let low = 0, high = this.sharedExchanges.length;
    const cutoff = scope.tick ?? Infinity;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.sharedExchanges[mid]!.tick <= cutoff) low = mid + 1;
      else high = mid;
    }
    for (let i = low - 1; i >= 0; i--) {
      const exchange = this.sharedExchanges[i]!;
      if ((scope.dayIndex !== undefined && exchange.dayIndex > scope.dayIndex)
        || (scope.includeWorldEvidence === false && exchange.kind === "experience")) continue;
      return exchange;
    }
  }

  latestWorldEvidence(group: string, scope: MemoryRecallScope): RecalledMemory | undefined {
    const latest = (this.evidenceGroups.get(group) ?? []).filter(block => eligible(block, scope))
      .sort((a, b) => b.record.tick - a.record.tick || b.record.sourceId.localeCompare(a.record.sourceId))[0];
    if (!latest) return;
    const { record } = latest;
    return { sourceId: record.sourceId, sessionId: record.sessionId, dayIndex: record.dayIndex,
      tick: record.tick, kind: record.kind, text: record.lines[0]!.text };
  }

  recall(cue: string, limit: number, scope: MemoryRecallScope,
    options: { playerOnly?: boolean; pins?: ReadonlySet<string> } = {}): RecalledMemory[] {
    if (limit <= 0 || scope.signal?.aborted) return [];
    const phrase = topicPhrase(cue);
    const concepts = memoryConcepts(phrase);
    if (GREETING.test(phrase) || (!concepts.length && !terms(phrase).size)) return [];
    const query = this.queryTerms(phrase);
    const visible = (id: string) => {
      const block = this.byId.get(id);
      return !!block && recallableKind(block) && eligible(block, scope) && (!options.playerOnly || playerDialogue(block));
    };
    const vectors = scope.encoder ? memoryVectorCache(scope.encoder).similarities(this.actor, cue, visible) : new Map<string, number>();
    // Rare terms seed a small candidate pool. Large common-term lists are
    // never expanded on the interaction path.
    const candidates = new Set<string>();
    const pins = options.pins;
    if (pins) for (const id of pins) if (this.playerBlock(id, scope)) candidates.add(id);
    for (const term of [...query, ...concepts.map(key => "#" + key)]) {
      const posting = this.postings.get(term);
      if (!posting) continue;
      const ids = posting.count > MAX_POSTINGS_PER_TERM ? [...posting.ids].slice(-MAX_CANDIDATES) : posting.ids;
      for (const id of ids) {
        if (visible(id)) candidates.add(id);
        if (candidates.size >= MAX_CANDIDATE_POOL) break;
      }
      if (candidates.size >= MAX_CANDIDATE_POOL) break;
    }
    const vectorIds = [...vectors.keys()].sort((a, b) => vectors.get(b)! - vectors.get(a)!).slice(0, MAX_CANDIDATES);
    for (const id of vectorIds) candidates.add(id);
    const ranked = [...candidates].map(id => {
      const block = this.byId.get(id)!;
      const hits = query.filter(term => this.postings.get(term)!.ids.has(id));
      const score = hits.reduce((sum, term) => sum + 1 / Math.sqrt(this.postings.get(term)!.count), 0);
      const exact = phrase.length >= 2 && phrase.length <= 80 && block.record.lines.some(line => normalize(line.text).includes(phrase));
      const aliases = concepts.length ? conceptMatches(block.record.lines.map(line => line.text).join("\n"), concepts) : [];
      return { block, hits, score, exact, aliases };
    }).filter(row => !concepts.length || row.exact || row.aliases.length === concepts.length)
      .sort((a, b) => Number(b.exact) - Number(a.exact) || b.score - a.score || b.hits.length - a.hits.length
      || b.block.record.dayIndex - a.block.record.dayIndex || b.block.record.tick - a.block.record.tick
      || a.block.id.localeCompare(b.block.id));
    const byId = new Map(ranked.map(row => [row.block.id, row]));
    const lexical = ranked.filter(row => row.exact || row.hits.length >= 2);
    const aliases = ranked.filter(row => row.aliases.length);
    const fused = fuseMemoryRanks([
      lexical.slice(0, MAX_CANDIDATES).map(row => row.block.id),
      aliases.slice(0, MAX_CANDIDATES).map(row => row.block.id),
      vectorIds.filter(id => byId.has(id)),
    ]);
    // One relevant pin gets priority. A pin by itself is never a match,
    // and even a pinned original must pass the current scope and session gates.
    if (pins?.size) {
      const first = fused.find(id => pins.has(id))
        ?? [...lexical, ...aliases].find(row => pins.has(row.block.id))?.block.id;
      if (first) {
        const previous = fused.indexOf(first);
        if (previous >= 0) fused.splice(previous, 1);
        fused.unshift(first);
      }
    }
    const result: RecalledMemory[] = [], sessions = new Set<string>();
    for (const id of fused) {
      const { block, hits, aliases } = byId.get(id)!;
      const { record } = block;
      const session = record.sessionId ?? record.sourceId;
      if (sessions.has(session)) continue;
      const text = excerpt(block, [...aliases, ...hits], phrase);
      if (!text) continue;
      sessions.add(session);
      result.push({ sourceId: record.sourceId, ...(record.sessionId ? { sessionId: record.sessionId } : {}),
        dayIndex: record.dayIndex, tick: record.tick,
        kind: record.kind, text, ...(record.incomplete ? { incomplete: true as const } : {}) });
      if (result.length >= limit) break;
    }
    return result;
  }
}

/** Compare independently indexed cold and queued hits without scanning old
 * archives. Prefer topical overlap, then original time. */
export function mergeMemoryRecall(cue: string, recalled: RecalledMemory[], limit: number, priority?: string): RecalledMemory[] {
  const phrase = topicPhrase(cue);
  const query = terms(phrase);
  const concepts = memoryConcepts(phrase);
  const score = (entry: RecalledMemory) => {
    const present = terms(entry.text);
    return [...query].filter(term => present.has(term)).length + conceptMatches(entry.text, concepts).length;
  };
  const groups = new Set<string>();
  return recalled.sort((a, b) => Number(b.sourceId === priority) - Number(a.sourceId === priority)
    || score(b) - score(a) || b.tick - a.tick || a.sourceId.localeCompare(b.sourceId))
    .filter(entry => {
      const id = entry.sessionId ?? entry.sourceId;
      if (groups.has(id)) return false;
      groups.add(id);
      return true;
    }).slice(0, limit);
}
