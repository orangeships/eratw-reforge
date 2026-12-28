/**
 * Master 自室 indoor flag — 锁定"室内仍触发暴风雪文本"回归。
 *
 * Bug 历史 (2026-07-07): `神社:自室`（master 默认 home location）和
 * `神社:倉庫`（上游 P53 倉庫，master 初期位置）都漏注册 → outRoof 返回 1
 * → weatherCheckUmbrella 被调用 → 没伞 → 输出"暴风雪快把身体冻僵了"。
 *
 * 上游对应：神社基地 默认初期位置 = P53 倉庫
 * (`MOVEMENTS/物件関連/00神社/ROOMSETTING_0.ERB:257`)。
 */

import { describe, it, expect } from "vitest";
import {
  PLACE_INDOOR,
  PLACE_FUTON,
  PLACE_PRIVATE,
  hasPlace,
} from "../../../runtime/world/place-flags.js";
import { LOCATION_PLACE_FLAGS } from "../../../runtime/world/place-flags-data.js";
import {
  inRoom,
  outRoof,
  inHome,
} from "../../../runtime/world/location-predicates.js";
import type { GameState } from "../../../runtime/state/game-state.js";

function emptyState(): GameState {
  return {} as GameState;
}

describe("Master 自室 indoor flag (regression: indoor 仍触发暴风雪文本)", () => {
  it("神社:自室 注册了 PLACE_INDOOR | PLACE_FUTON | PLACE_PRIVATE", () => {
    const raw = LOCATION_PLACE_FLAGS["神社:自室"];
    expect(raw).toBeDefined();
    expect(raw & PLACE_INDOOR).not.toBe(0n);
    expect(raw & PLACE_FUTON).not.toBe(0n);
    expect(raw & PLACE_PRIVATE).not.toBe(0n);
  });

  it("神社:倉庫 (上游 P53) 注册了 PLACE_INDOOR | PLACE_FUTON | PLACE_PRIVATE", () => {
    const raw = LOCATION_PLACE_FLAGS["神社:倉庫"];
    expect(raw).toBeDefined();
    expect(raw & PLACE_INDOOR).not.toBe(0n);
    expect(raw & PLACE_FUTON).not.toBe(0n);
    expect(raw & PLACE_PRIVATE).not.toBe(0n);
  });

  it("神社:自室 inRoom 返回 1 (室内)", () => {
    expect(inRoom(emptyState(), "神社:自室")).toBe(1);
  });

  it("神社:倉庫 inRoom 返回 1 (室内)", () => {
    expect(inRoom(emptyState(), "神社:倉庫")).toBe(1);
  });

  it("神社:自室 outRoof 返回 0 (有屋顶，weatherCheckUmbrella 不应被调)", () => {
    // 关键修复点：这条之前返回 1 → umbrella 误触发暴风雪文本。
    expect(outRoof(emptyState(), "神社:自室")).toBe(0);
  });

  it("神社:倉庫 outRoof 返回 0 (有屋顶)", () => {
    expect(outRoof(emptyState(), "神社:倉庫")).toBe(0);
  });

  it("atHome(神社:自室) → true (master 默认 home 在基地)", () => {
    expect(inHome("神社:自室")).toBe(true);
  });

  it("atHome(神社:倉庫) → true", () => {
    expect(inHome("神社:倉庫")).toBe(true);
  });
});

/**
 * Cross-source invariant — `shrine-rooms.ts::SHRINE_ROOM_PROPS` is the
 * roomProps truth source; `place-flags-data.ts` is the
 * outRoof/inRoom/bathCheck/inToilet truth source. When one calls a
 * location "indoor", the other must agree (otherwise weather/umbrella
 * paths leak outdoor-side-effects into indoor rooms).
 */
describe("shrine-rooms ↔ place-flags-data indoor invariant", () => {
  it("every indoor shrine room has PLACE_INDOOR (or PLACE_WESTERN) registered", async () => {
    const { SHRINE_ROOM_PROPS } = await import(
      "../../../runtime/command/comable/shrine-rooms.js"
    );
    const gaps: string[] = [];
    for (const [loc, props] of Object.entries(SHRINE_ROOM_PROPS)) {
      if (!props.indoor) continue;
      const raw = LOCATION_PLACE_FLAGS[loc];
      if (raw === undefined) {
        gaps.push(`${loc} (P${props.pNum}): no entry in place-flags-data`);
        continue;
      }
      const ok =
        (raw & PLACE_INDOOR) !== 0n ||
        // PLACE_WESTERN auto-grants PLACE_INDOOR via expandPlaceFlags.
        (raw & (await import("../../../runtime/world/place-flags.js")).PLACE_WESTERN) !==
          0n;
      if (!ok) {
        gaps.push(
          `${loc} (P${props.pNum}): registered but no PLACE_INDOOR/PLACE_WESTERN`,
        );
      }
    }
    expect(gaps).toEqual([]);
  });
});