import { describe, expect, it } from "vitest";
import { SHOP_CATALOG } from "../../../modernization/runtime/state/shop.js";
import items from "./items.bundle.json";
import notes from "./item-notes.json";
import { itemNote } from "./ItemIllustration.js";
import { itemPixels } from "./item-pixels.js";
import { buildEmptyGameState } from "../../../modernization/tests/unit/_helpers/build-game-state.js";
import { itemGuide } from "./item-guide.js";
import explanations from "./item-explanations.bundle.json";

describe("item illustrations", () => {
  it("covers the CSV, original explanations, supplemental shop goods and keys with distinct art and Chinese copy", () => {
    const ids = new Set<number | "key">([...Object.keys(items.byId).map(Number), ...Object.keys(explanations.byId).map(Number), ...SHOP_CATALOG.map(e => e.id), "key"]);
    const state = buildEmptyGameState();
    const seen = new Map<string, number | "key">();
    for (const id of ids) {
      const note = itemNote(id);
      expect(note, String(id)).not.toBe(notes.unknown);
      if (id !== "key") {
        const guide = itemGuide(state, id);
        expect(guide.explanation, String(id)).not.toBe(notes.unknown.text);
        expect(guide.name + guide.category + guide.explanation, String(id)).not.toMatch(/[ぁ-んァ-ヺ]|FLAG:|TALENT:|Custom content|未命名/);
      }
      const paths = itemPixels(note.icon);
      expect(paths, String(id)).not.toBe(itemPixels(notes.unknown.icon));
      for (const path of paths) {
        expect(path.fill).toMatch(/^#[0-9a-f]{6}$/i);
        expect(path.d).toMatch(/^(M(?:[0-9]|1[0-5]) (?:[0-9]|1[0-5])h1v1h-1z)+$/);
      }
      const image = JSON.stringify(paths);
      expect(seen.get(image), `duplicate artwork for ${id}`).toBeUndefined();
      seen.set(image, id);
    }
  });

  it("keeps safe artwork for unregistered inventory", () => {
    expect(itemNote(-1)).toBe(notes.unknown);
    expect(itemPixels("missing.red")).toBe(itemPixels(notes.unknown.icon));
  });
});
