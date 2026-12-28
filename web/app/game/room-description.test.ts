/**
 * _ROOM_DESCRIPTION kojo — extraction into kojo-index.json + runtime
 * resolution + the private-room scene trigger.
 *
 * The 10MB real bundle can't be Vite-imported in tests, so:
 *   1. the extraction is asserted by reading `modernization/out/kojo-index.json`
 *      (rebuilt by `pnpm build:kojo`) and counting `roomDescription` entries;
 *   2. the router + trigger are exercised against a small synthetic bundle
 *      whose `byRoomDescription` node comes from a real `@K{n}_ROOM_DESCRIPTION`
 *      source (the same parser the bundle build uses).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { extractFuncs } from "../../../modernization/importer/kojo/extractor.js";
import { parseFunc } from "../../../modernization/importer/kojo/parser.js";
import { DEFAULT_CONTEXT } from "../../../modernization/importer/kojo/substitute.js";
import { createBrowserKojoRouter, type BrowserKojoBundle } from "./kojo-router.js";
import { privateRoomDescriptionProse } from "./room-description.js";
import { emptyCharaSlotState } from "../../../modernization/runtime/state/game-state.js";
import { mockEmptyWorldSnapshot } from "../../../modernization/schemas/mock.js";
import type { Rng } from "../../../modernization/runtime/command/types.js";

const rng: Rng = {
  next: () => 0,
  int: () => 0,
  pick: <T>(values: readonly T[]) => values[0]!,
};

const ROOM_DESC_SOURCE = `@K30_ROOM_DESCRIPTION
LOCALS = "这间安静的房间里，书籍堆叠在书架上。"
LOCALS += "　扉页上写着主人的名字。"
PRINTFORML %LOCALS%
`;

function parseRoomDesc(name: string) {
  const funcs = extractFuncs(ROOM_DESC_SOURCE);
  const fn = funcs.find((f) => f.name === name) ?? funcs[0]!;
  // `LOCALS` is a string-slot (no named symbols needed for the simple body).
  return parseFunc(fn, DEFAULT_CONTEXT).body;
}

function bundleWithRoomDesc(): BrowserKojoBundle {
  return {
    byChara: {
      30: {
        variantId: "0",
        variantCode: "",
        defaultVariantId: "0",
        variants: {
          0: { variantId: "0", variantCode: "", byCommand: {}, byRoomDescription: parseRoomDesc("K30_ROOM_DESCRIPTION") },
        },
      },
    },
  } as unknown as BrowserKojoBundle;
}

function stateWithOwner(owner: number, location: string) {
  return {
    time: { tickValue: 0, dayIndex: 0, hourOfDay: 12 },
    master: { charaNum: 0, location, homeLocation: "神社:自室", state: emptyCharaSlotState() },
    charas: {
      [owner]: {
        charaNum: owner,
        callName: "映姫",
        location,
        homeLocation: location,
        state: emptyCharaSlotState(),
      },
    },
    flagStore: {},
    money: 0,
    eventLog: [],
    readOnlyMetadata: mockEmptyWorldSnapshot(),
  } as never;
}

describe("_ROOM_DESCRIPTION — kojo-index extraction", () => {
  it("kojo-index.json contains roomDescription for the authored charas", () => {
    const indexPath = resolve(__dirname, "../../../modernization/out/kojo-index.json");
    const index = JSON.parse(readFileSync(indexPath, "utf8")) as {
      variants: Record<string, Array<{ roomDescription?: unknown }>>;
    };
    let found = 0;
    for (const vs of Object.values(index.variants)) {
      for (const v of vs) if (v.roomDescription) found += 1;
    }
    // Rebuilt with 24 charas (Eiki K30, Luna K6, …).
    expect(found).toBeGreaterThan(20);
  });
});

describe("_ROOM_DESCRIPTION — router resolution", () => {
  it("resolves the authored room description via the bundle router", () => {
    const router = createBrowserKojoRouter(bundleWithRoomDesc());
    const state = stateWithOwner(30, "是非曲直厅:映姫私室");
    const lines = router.resolveRoomDescriptionKojo?.(30, state, rng) ?? [];
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.map((l) => l.text).join("")).toContain("书籍堆叠");
  });

  it("a chara without byRoomDescription resolves empty", () => {
    const router = createBrowserKojoRouter(bundleWithRoomDesc());
    const state = stateWithOwner(999, "未知房间");
    expect(router.resolveRoomDescriptionKojo?.(999, state, rng) ?? []).toEqual([]);
  });
});

describe("_ROOM_DESCRIPTION — scene trigger", () => {
  it("privateRoomDescriptionProse returns prose in the owner's room", () => {
    const router = createBrowserKojoRouter(bundleWithRoomDesc());
    const location = "是非曲直厅:映姫私室";
    const state = stateWithOwner(30, location);
    const prose = privateRoomDescriptionProse(state, location, router);
    expect(prose).toContain("书籍堆叠");
  });

  it("returns null for a public room with no owner", () => {
    const router = createBrowserKojoRouter(bundleWithRoomDesc());
    const state = stateWithOwner(30, "是非曲直厅:映姫私室");
    expect(privateRoomDescriptionProse(state, "神社:境内", router)).toBeNull();
  });

  it("returns null without a router", () => {
    const state = stateWithOwner(30, "是非曲直厅:映姫私室");
    expect(privateRoomDescriptionProse(state, "是非曲直厅:映姫私室", undefined)).toBeNull();
  });
});
