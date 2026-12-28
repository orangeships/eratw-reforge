/** Optional local-only encoder. The synchronous read path never starts it. */
export interface LocalMemoryEncoder {
  readonly modelId: string;
  encode(texts: readonly string[], kind?: "query" | "document"): Promise<readonly ArrayLike<number>[] | null>;
}

/** A concept denotes a specific event, never a person, a location or a
 * mood. Keep the object and the action together. A rainy day, a borrowed
 * book or feeding pigeons must not become a loan or a broken appointment.
 * These aliases retrieve originals only. They never assert an outcome. */
const CONCEPTS: Record<string, RegExp> = {
  umbrellaLoan: /(?:借(?:出[去来]?|来)?|递|塞|送|给|还给|归还|交还)[我你他她给过了的那这把一柄油纸红蓝黑旧小雨]{0,9}(?:伞|雨具)|(?:伞|雨具)[^。！？\n]{0,6}(?:借|还给|归还|交还|拿去|带走|给你|给我|拿着|收下|先用)/u,
  missedMeeting: /爽约|失约|放[了我你他她的]{0,5}鸽子(?!飞)|白等|空等|未赴约|没[有能]?赴约|约定未兑现|(?:等|约好)[^。！？\n]{0,16}(?:没[有能]?(?:来|出现|到)|不见人影)|(?:没[有能]?(?:来|出现|到)|不见人影)[^。！？\n]{0,16}(?:等[到候了]|约好)/u,
  bookLoan: /(?:借|归还|交还)[了我你她给那这本一的]{0,6}书|书[^。！？\n]{0,4}(?:借给|还给|归还)/u,
  insectHunt: /捕虫|捉虫|抓虫|(?:捕|捉|抓)[到了一只那这]{0,5}(?:蝴蝶|萤火虫|独角仙|蜻蜓|昆虫)/u,
  tea: /泡茶|沏茶|煮茶|泡[的了杯一壶红绿]{1,5}茶|沏[的了杯一壶红绿]{1,5}茶/u,
  duel: /弹幕(?:对决|战|决斗|比赛)|符卡(?:对决|战|决斗|比赛)/u,
  cooking: /料理|下厨|做饭|做菜|烹饪|烧菜/u,
};

export function memoryConcepts(text: string): string[] {
  return Object.keys(CONCEPTS).filter(key => CONCEPTS[key]!.test(text));
}

export function conceptMatches(text: string, keys: readonly string[]): string[] {
  return keys.flatMap(key => CONCEPTS[key]!.exec(text)?.[0] ?? []);
}

/** Reciprocal rank fusion. Only candidates that already passed a channel's
 * relevance gate get votes. The exact lexical lane breaks equal ranks. */
export function fuseMemoryRanks(lanes: readonly string[][]): string[] {
  const scores = new Map<string, number>();
  for (const lane of lanes) {
    lane.forEach((id, rank) => scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + rank + 1)));
  }
  return [...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)!);
}

const MAX_DOCUMENTS = 1024;
const MAX_QUERIES = 32;
const MAX_BATCH = 8;
const MAX_ACTIVE = 4;
const MAX_DIMENSIONS = 4096;
const MAX_CUE_CHARS = 384;

/** Time remains in the original and world-time filter. A shared relative
 * date alone is a poor topic for either Chinese bigrams or an embedding. */
export function withoutDatePrefix(cue: string): string {
  return cue.trim().replace(/^(?:(?:今|昨|明|前|后)(?:天|日|晚|夜|早|晨|儿)|(?:这|上|下)(?:星期|周|个月))(?:凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|夜里)?(?:的)?[，,\s]*/u, "");
}

function unitVector(raw: ArrayLike<number>): Float32Array | undefined {
  if (!raw?.length || raw.length > MAX_DIMENSIONS) return;
  const vector = Float32Array.from(raw);
  let squared = 0;
  for (const component of vector) squared += component * component;
  if (!Number.isFinite(squared) || squared <= 0) return;
  const norm = Math.sqrt(squared);
  for (let i = 0; i < vector.length; i++) vector[i] /= norm;
  return vector;
}

function queryKey(actor: number, cue: string): string {
  return actor + ":" + cue.trim().slice(0, MAX_CUE_CHARS);
}

/** Disposable sidecar. Document keys are content IDs covering the owner,
 * parent and original. Candidates must still pass the requesting index's
 * ancestry and scope checks before comparison, even on a cache hit. */
class VectorCache {
  readonly documents = new Map<string, Float32Array>();
  private readonly queries = new Map<string, Float32Array>();
  private readonly pending = new Map<string, Promise<void>>();
  private active = 0;

  constructor(readonly encoder: LocalMemoryEncoder, readonly modelId: string) {}

  private batch(kind: "query" | "document", rows: { id: string; text: string }[]): Promise<void> {
    const cache = kind === "query" ? this.queries : this.documents;
    const capacity = kind === "query" ? MAX_QUERIES : MAX_DOCUMENTS;
    const waiting = new Set<Promise<void>>();
    const missing: typeof rows = [];
    for (const row of rows) {
      if (cache.has(row.id)) continue;
      const current = this.pending.get(row.id);
      if (current) waiting.add(current);
      else missing.push(row);
      if (missing.length >= MAX_BATCH) break;
    }
    if (missing.length && this.active < MAX_ACTIVE) {
      this.active++;
      const operation = Promise.resolve().then(async () => {
        const encoded = await this.encoder.encode(missing.map(row => row.text), kind);
        if (encoded?.length !== missing.length) return;
        missing.forEach(({ id }, index) => {
          const vector = unitVector(encoded[index]!);
          if (!vector) return;
          if (cache.size >= capacity) cache.delete(cache.keys().next().value!);
          cache.set(id, vector);
        });
      }).catch(() => { /* The original and concept indexes remain available. */ }).finally(() => {
        this.active--;
        for (const row of missing) this.pending.delete(row.id);
      });
      for (const row of missing) this.pending.set(row.id, operation);
      waiting.add(operation);
    }
    return Promise.all(waiting).then(() => undefined);
  }

  async warm(actor: number, cue: string, rows: { id: string; text: string }[], signal?: AbortSignal) {
    if (signal?.aborted || !rows.length) return;
    const topic = withoutDatePrefix(cue);
    if (topic) await this.batch("query", [{ id: queryKey(actor, cue), text: topic.slice(0, MAX_CUE_CHARS) }]);
    if (!signal?.aborted) await this.batch("document", rows);
  }

  similarities(actor: number, cue: string, visible: (id: string) => boolean): Map<string, number> {
    const query = this.queries.get(queryKey(actor, cue));
    const scores = new Map<string, number>();
    if (!query) return scores;
    let first = "", best = -Infinity, next = -Infinity;
    for (const [id, vector] of this.documents) {
      if (vector.length !== query.length || !visible(id)) continue;
      let cosine = 0;
      for (let i = 0; i < vector.length; i++) cosine += query[i]! * vector[i]!;
      if (cosine >= 0.50) scores.set(id, cosine);
      if (cosine > best) {
        next = best;
        best = cosine;
        first = id;
      } else if (cosine > next) next = cosine;
    }
    // A weaker match needs an actual runner-up in the same visible scope.
    // Otherwise a lone unrelated document would always win by default.
    if (!scores.size && best >= 0.45 && Number.isFinite(next) && best - next >= 0.10) scores.set(first, best);
    return scores;
  }
}

let cache: VectorCache | undefined;

export function memoryVectorCache(encoder: LocalMemoryEncoder): VectorCache {
  if (!cache || cache.encoder !== encoder || cache.modelId !== encoder.modelId) {
    cache = new VectorCache(encoder, encoder.modelId);
  }
  return cache;
}

export function clearMemoryVectorCache(): void { cache = undefined; }
