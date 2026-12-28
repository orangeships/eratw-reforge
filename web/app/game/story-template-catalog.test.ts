import { describe, expect, it } from "vitest";
import { STORY_TEMPLATE_BUNDLE_V2 } from "./story-template-catalog.js";

describe("StoryTemplate V2 generated catalog", () => {
  it("loads the shared Browser/Tauri bundle through the strict runtime validator", () => {
    expect(STORY_TEMPLATE_BUNDLE_V2.version).toBe(2);
    expect(STORY_TEMPLATE_BUNDLE_V2.templates).toEqual([]);
    expect(Object.isFrozen(STORY_TEMPLATE_BUNDLE_V2)).toBe(true);
  });
});
