import { createMemoryArchive } from "../../../modernization/runtime/agent/memory-archive.js";
import { isExperienceVisibleTo } from "../../../modernization/runtime/experience.js";
import type {
  NarrativeArcEvolutionRequestV1, NarrativeCharacterSnapshotV1, NarrativeContextV1, NarrativeSituationOptionV1,
} from "../../../modernization/runtime/story/index.js";
import { getLocalMemoryEncoder, retrieveCharacterMemories, warmCharacterMemoryVectors } from "./memory-archive.js";
import type { RecalledMemory } from "./memory-recall.js";
import { retrieveWorldLore } from "./world-lore.js";

interface StoryTopics {
  playerIntent?: string;
  situation?: NarrativeSituationOptionV1;
  evolution?: NarrativeArcEvolutionRequestV1;
}

// Keep short subjects separate. A combined query can lose an exact two-character
// topic, especially when the player's latest action is a long paragraph.
function topics(values: Array<string | undefined>) {
  return [...new Set(values.flatMap(value => value?.trim() ? [value.trim().slice(-320)] : []))].slice(0, 5);
}

/** Read only the selected story's played prefix. Neither other active plots
 * nor unplayed branches or future beats supply retrieval terms. */
function storyQueries(context: NarrativeContextV1, { playerIntent, situation, evolution }: StoryTopics) {
  const { snapshot } = context;
  const arcId = evolution?.arcId ?? context.storyArcId;
  const arc = snapshot.activeArcs.find(entry => entry.id === arcId);
  const time = snapshot.createdAtTick;
  const continuation = arcId && snapshot.storyContinuation?.arcId === arcId ? snapshot.storyContinuation : undefined;
  const action = continuation?.playerInteraction;
  const rounds = continuation?.recentRounds.filter(r => r.resolvedAtTick <= time) ?? [];
  const lastRound = rounds.filter(r => r.outcomeId !== "open-reply").at(-1);
  // Only a committed pair from tableRecap is a cue. Keep the die and its
  // result in the original transcript, never match some unrelated D20.
  const latest = rounds.at(-1);
  const tableTopics = latest?.outcomeId === "open-reply" ? latest.narration.flatMap((line, i, lines) => {
    const scene = lines[i + 1];
    const attempt = /^你尝试「(.+)」(?: · D20 .*)?$/u.exec(line);
    return attempt && scene?.startsWith("主持叙述（仅本幕） ")
      ? [attempt[1], scene.slice("主持叙述（仅本幕） ".length)] : [];
  }).slice(-2) : [];
  const maintenance = arc?.maintenance;
  const issues = (evolution?.interaction?.issues ?? maintenance?.interaction?.issues ?? [])
    .filter(issue => issue.status === "open" || issue.status === "changed");
  const scene = maintenance?.recentScenes.filter(s => s.atTick <= time).at(-1);
  // Continuation carries a synthetic situation whose premise is a direction
  // for the writer, not a player-authored topic.
  const chosen = situation?.characters.length ? situation : undefined;
  const shared = topics([playerIntent, chosen?.premise, ...issues.slice(-2).map(issue => issue.description),
    ...(arc?.unresolvedThreads.slice(-2) ?? []), lastRound?.summary, scene?.summary,
    maintenance?.confirmedChanges.filter(change => change.atTick <= time).at(-1)?.text,
    chosen?.tension, arc?.background?.text]);
  const participants = evolution?.participantIds ?? situation?.participantIds;
  const actorQuery = (character: NarrativeCharacterSnapshotV1) => {
    const actor = character.id;
    if (!character.archiveHead || actor <= 0 || (participants && !participants.includes(actor))
      || (arc && !arc.participantRoles.some(role => role.characterId === actor))) return;
    const sessions = new Set<string>();
    const privateQuotes: string[] = [];
    for (const entry of evolution?.interaction?.evidence ?? []) {
      if (entry.kind !== "story-interaction" || entry.endTick > time || !isExperienceVisibleTo(entry, actor)
        || !("lines" in entry.payload) || entry.payload.speakerId !== actor) continue;
      sessions.add(entry.payload.sessionId);
      const line = entry.payload.lines.find(l => l.speaker === "player") ?? entry.payload.lines.at(-1);
      if (line) privateQuotes.push(line.text);
    }
    const addressed = action && action.tick <= time && action.targetId === actor;
    const cues = topics([...(addressed ? tableTopics : []), addressed && !tableTopics.length ? action.summary : undefined,
      ...privateQuotes.slice(0, 2), ...shared]);
    if (!cues.length) return;
    return {
      actor, cues,
      runtime: { memoryArchive: { ...createMemoryArchive(), heads: { [actor]: character.archiveHead } } },
      scope: { dayIndex: snapshot.dayIndex, tick: time, excludeSessionIds: sessions,
        excludeSourceIds: new Set(character.knownExperiences.map(entry => `world-evidence:${entry.id}`)) },
    };
  };
  return { shared, actorQuery };
}

/** A named character's history never joins the shared evidence or lore pool. */
export function storyReferences(context: NarrativeContextV1, options: StoryTopics) {
  const { shared, actorQuery } = storyQueries(context, options);
  const worldLore = retrieveWorldLore({ audience: "director", cue: shared.join("\n"),
    location: options.situation?.locationIds[0] ?? options.evolution?.locationIds[0] ?? context.snapshot.locationId });
  return {
    lore: worldLore.length ? { worldLore } : {},
    forCharacter(character: NarrativeCharacterSnapshotV1) {
      const query = actorQuery(character);
      if (!query) return {};
      const { runtime, actor, cues, scope } = query;
      const pastMemories: RecalledMemory[] = [];
      for (const cue of cues) {
        const hits = retrieveCharacterMemories(runtime, actor, cue, 2 - pastMemories.length,
          { ...scope, encoder: getLocalMemoryEncoder() });
        for (const hit of hits) {
          scope.excludeSourceIds.add(hit.sourceId);
          if (hit.sessionId) scope.excludeSessionIds.add(hit.sessionId);
          pastMemories.push(hit);
        }
        if (pastMemories.length >= 2) break;
      }
      return pastMemories.length ? { pastMemories,
        pastMemoryScope: "仅此角色可知的旧对话或经历。保留原日、转述与匿名范围，约定以可知的 followUp 为准。不能写入 factIds 或替旁人知情。" } : {};
    },
  };
}

/** Optional local vector work shares one short deadline across the cast.
 * Cold, busy and unavailable encoders leave the ordinary index usable. */
export function warmStoryMemory(context: NarrativeContextV1, options: StoryTopics, signal: AbortSignal,
  stillAuthorized?: () => boolean): Promise<void> | undefined {
  const encoder = getLocalMemoryEncoder();
  if (!encoder || signal.aborted) return;
  const { actorQuery } = storyQueries(context, options);
  const queries = context.snapshot.characters.flatMap(actor => actorQuery(actor) ?? []).slice(0, 2);
  if (!queries.length) return;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(cancel, 80);
  return Promise.race([
    new Promise<void>(resolve => controller.signal.addEventListener("abort", () => resolve(), { once: true })),
    Promise.allSettled(queries.map(async ({ runtime, actor, cues, scope }) =>
      warmCharacterMemoryVectors(runtime, actor, cues[0]!, encoder, { ...scope, signal: controller.signal }))),
  ]).then(() => {
    if (signal.aborted || stillAuthorized?.() === false) throw new DOMException("narrative request cancelled", "AbortError");
  }).finally(() => {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
  });
}
