import source from "./world-lore.json";

type Audience = "speaker" | "director" | "player";
export interface LoreEntry {
  id: string;
  kind: "lore" | "rule";
  title: string;
  text: string;
  keys: string[];
  places?: string[];
  audience: "public" | "director" | number[];
}

const normalize = (text: string) => text.normalize("NFKC").toLowerCase();
/** Authored reference material, never history, activity evidence or a state overlay.
 * Character-only entries stay out of shared director and out-of-character requests. */
export function retrieveWorldLore({ cue, location, audience, actorId }: {
  cue: string; location?: string; audience: Audience; actorId?: number;
}, entries: readonly LoreEntry[] = source as LoreEntry[]): Pick<LoreEntry, "id" | "title" | "kind" | "text">[] {
  if (!cue.trim()) return [];
  const query = normalize(cue.slice(0, 2000));
  return entries.flatMap(entry => {
    if (!entry || typeof entry.text !== "string" || !entry.text.trim() || entry.text.length > 200 ||
        typeof entry.title !== "string" || !entry.title || entry.title.length > 40 || typeof entry.id !== "string" || !/^[\w-]{1,64}$/.test(entry.id) ||
        !["lore", "rule"].includes(entry.kind) || !Array.isArray(entry.keys)) return [];
    if (entry.audience !== "public" && !(audience === "director" && entry.audience === "director")
        && !(audience === "speaker" && actorId && Array.isArray(entry.audience) && entry.audience.includes(actorId))) return [];
    if (audience === "speaker" && entry.kind === "rule") return [];
    const hits = entry.keys.filter(key => typeof key === "string" && key.trim().length >= 2 && query.includes(normalize(key)));
    if (!hits.length) return [];
    const nearby = location && Array.isArray(entry.places) && entry.places.some(place => location.startsWith(place));
    const score = Math.max(...hits.map(k => k.length)) + hits.length + (nearby ? 2 : 0);
    return [{ entry, score }];
  }).sort((a, b) => b.score - a.score)
    .slice(0, audience === "speaker" ? 1 : 3)
    .map(({ entry: { id, title, kind, text } }) => ({ id, title, kind, text }));
}
