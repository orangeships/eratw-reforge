import { describe, expect, it } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { parseCharaStatsDir } from "../../../importer/csv/chara-stats.js";
import { CFLAG_ID } from "../../../runtime/state/settlement.js";
import { resolveConfiguredHomeLocation } from "../../../runtime/world/configured-room-locations.js";
import { mapIdOfLocation } from "../../../runtime/world/location-predicates.js";
import { CONFIGURED_ROSTER_IDS } from "../../../runtime/world/configured-roster.js";
import charaBundle from "../../../../web/app/game/charas.bundle.json";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, "..", "..", "..", "..");
const projectRoot =
  process.env.ERA_TW_PROJECT_ROOT ?? path.resolve(repoRoot, "eratw-sub-modding-main");

function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

describe("configured roster integrity", () => {
  it("bundles exactly the characters whose CSV initial location resolves to built mapId 0-10", async () => {
    const manifest = await parseCharaStatsDir(path.join(projectRoot, "CSV"));
    const expected: number[] = [];
    const intentionallyExcluded: number[] = [];

    for (const entry of manifest.entries) {
      if (entry.id === 0) continue;
      const roomId = entry.CFLAG[CFLAG_ID.初期位置];
      const location = resolveConfiguredHomeLocation(entry.CFLAG);
      const mapId = location ? mapIdOfLocation(location) : null;
      const isMakaiRoom = typeof roomId === "number" && roomId >= 1100 && roomId < 1200;
      const isPlaceholder = roomId === 99 || roomId === 70;

      // Placeholder / makai rooms are checked FIRST. The room catalog covers
      // `P70 神社:贝子的暂居处` for map completeness, which would otherwise
      // route 渡里 贝子 (166) into the include branch — but she is a base-game
      // character with no assigned home who shows up through events, and
      // bundling her would fabricate a home she does not have
      // (DEBUG-BOARD 2026-07-04 裁决：「ニナ=70 = 未分配住所…硬塞=造伪值，故放弃」).
      if (isMakaiRoom || isPlaceholder) {
        intentionallyExcluded.push(entry.id);
      } else if (mapId !== null && mapId >= 0 && mapId <= 10) {
        expected.push(entry.id);
      } else {
        throw new Error(
          `chara ${entry.id} has unresolved non-placeholder initial room ${roomId ?? "<missing>"}`,
        );
      }
    }
    expected.sort((a, b) => a - b);

    const configuredIds = [...CONFIGURED_ROSTER_IDS];
    const bundleIds = Object.keys(charaBundle).map(Number).sort((a, b) => a - b);

    expect(expected).toHaveLength(145);
    expect(intentionallyExcluded.sort((a, b) => a - b)).toEqual([
      45, 46, 47, 48, 102, 103, 104, 105, 106, 122, 123, 124, 141, 144, 146,
      147, 148, 149, 150, 151, 166, 167,
    ]);
    expect(sameNumbers(configuredIds, expected)).toBe(true);
    expect(sameNumbers(bundleIds, expected)).toBe(true);
  });
});
