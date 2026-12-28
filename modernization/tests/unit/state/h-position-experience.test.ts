import { describe, expect, it } from "vitest";
import {
  H_POSITION_EXPERIENCE_TABLE,
  hPositionExperienceId,
} from "../../../runtime/state/h-position-experience.js";

describe("upstream H position experience map", () => {
  it("documents every EXP slot from 101 through 150, including reserved ids", () => {
    const sourceBacked = new Set([
      101, 102, 103, 104, 105,
      106, 107, 108, 109, 110,
      111, 112, 113, 114, 116, 117, 118,
      131, 132, 133, 134, 136, 137, 138,
    ]);
    const rows = Object.values(H_POSITION_EXPERIENCE_TABLE).sort((a, b) => a.id - b.id);
    expect(rows.map((row) => row.id)).toEqual(Array.from({ length: 50 }, (_, offset) => 101 + offset));
    for (const row of rows) {
      const expectedChannel = row.id <= 105 || (row.id >= 111 && row.id <= 130) ? "v" : "a";
      const expectedPose = row.id <= 105
        ? row.id - 100
        : row.id <= 110
          ? row.id - 105
          : row.id <= 130
            ? row.id - 105
            : row.id - 125;
      expect(row).toMatchObject({
        channel: expectedChannel,
        pose: expectedPose,
        status: sourceBacked.has(row.id) ? "source-backed" : "reserved",
      });
      expect(hPositionExperienceId(row.pose, row.channel)).toBe(
        sourceBacked.has(row.id) ? row.id : undefined,
      );
    }
  });

  it("leaves formula slots unnamed by upstream EXP.csv and AutoConst_EXP empty", () => {
    for (const pose of [10, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25]) {
      expect(hPositionExperienceId(pose, "v")).toBeUndefined();
      expect(hPositionExperienceId(pose, "a")).toBeUndefined();
    }
    expect(hPositionExperienceId(0, "v")).toBeUndefined();
    expect(hPositionExperienceId(26, "a")).toBeUndefined();
    expect(hPositionExperienceId(1.5, "v")).toBeUndefined();
  });
});
