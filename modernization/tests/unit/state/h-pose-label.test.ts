/**
 * `TEQUIP:体位` id → display name.
 *
 * The repo has no standalone pose table: names are derived from the position-EXP
 * ladder so the two cannot drift apart. Reserved slots must stay undefined —
 * a caller that gets a name back is entitled to put it in a prompt.
 */

import { describe, expect, it } from "vitest";
import { hPoseLabel, knownHPoseIds } from "../../../runtime/state/h-pose-label.js";
import { H_POSITION_EXPERIENCE_TABLE } from "../../../runtime/state/h-position-experience.js";

describe("h-pose-label", () => {
  it("names exactly the poses upstream names", () => {
    expect(knownHPoseIds()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13]);
  });

  it("derives the name by stripping the EXP suffix, in both spellings", () => {
    expect(hPoseLabel(1)).toBe("正常位");
    expect(hPoseLabel(2)).toBe("後背位");
    expect(hPoseLabel(3)).toBe("騎乗位");
    expect(hPoseLabel(4)).toBe("対面座位");
    expect(hPoseLabel(5)).toBe("背面座位");
    // Simplified-character rows are derived the same way, not hand-copied.
    expect(hPoseLabel(6)).toBe("小人飞机杯");
    expect(hPoseLabel(13)).toBe("站式小人飞机杯");
  });

  it("returns undefined for reserved and out-of-range slots", () => {
    // 10 is a hole in the upstream ladder; 14-25 are reserved.
    expect(hPoseLabel(10)).toBeUndefined();
    expect(hPoseLabel(14)).toBeUndefined();
    expect(hPoseLabel(25)).toBeUndefined();
    expect(hPoseLabel(0)).toBeUndefined();
    expect(hPoseLabel(-1)).toBeUndefined();
    expect(hPoseLabel(1.5)).toBeUndefined();
  });

  it("never emits an un-stripped ladder label", () => {
    for (const pose of knownHPoseIds()) {
      const label = hPoseLabel(pose)!;
      expect(label).not.toMatch(/絶頂経験|绝顶经验/);
      expect(label.length).toBeGreaterThan(0);
    }
  });

  it("agrees with the ladder it derives from", () => {
    for (const slot of Object.values(H_POSITION_EXPERIENCE_TABLE)) {
      if (slot.status !== "source-backed") continue;
      expect(hPoseLabel(slot.pose)).toBeDefined();
    }
  });
});
