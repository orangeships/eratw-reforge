import { createReadStream } from "node:fs";
import type { BrowserKojoChara } from "../../web/app/game/kojo-router.js";

/** Read the generated Browser mirror one speaker at a time. This is the same
 * object copy-player-assets.mjs serializes into a player chunk. A new bundle
 * layout must not silently produce an empty or partially audited roster. */
export async function* browserEntries(path: string, only?: number) {
  let roster: "byChara" | "guestSpeakers" | undefined;
  let depth = 0, quoted = false, escaped = false, key = "", data = "";
  let speaker: number | undefined, matched = false;
  const seen = new Set<number>();
  for await (const chunk of createReadStream(path, { encoding: "utf8", highWaterMark: 256 * 1024 })) {
    let start = speaker === undefined ? -1 : 0;
    for (let i = 0; i < chunk.length; i++) {
      const char = chunk[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') quoted = false;
        else if (depth <= 2) key += char;
        continue;
      }
      if (char === '"') {
        quoted = true;
        if (depth <= 2) key = "";
      } else if (char === "{") {
        if (depth === 1 && (key === "byChara" || key === "guestSpeakers")) roster = key;
        if (depth === 2 && roster) {
          if (!/^\d+$/.test(key) || seen.has(Number(key))) throw new Error("Invalid or duplicate Browser speaker " + key);
          speaker = Number(key);
          seen.add(speaker);
          start = i;
        }
        depth++;
      } else if (char === "}") {
        depth--;
        if (depth === 2 && roster && speaker !== undefined) {
          if (only === undefined || only === speaker) {
            const actor: BrowserKojoChara = JSON.parse(data + chunk.slice(start, i + 1));
            if (!actor.variants) throw new Error("Missing Browser variants for K" + speaker);
            matched = true;
            yield { roster, speaker, actor };
            if (only !== undefined) return;
          }
          start = -1;
          data = "";
          speaker = undefined;
        }
        if (depth === 1) roster = undefined;
      }
    }
    if (start !== -1 && (only === undefined || only === speaker)) data += chunk.slice(start);
  }
  if (depth !== 0 || quoted || !matched) throw new Error("Incomplete Browser bundle or requested speaker missing");
}
