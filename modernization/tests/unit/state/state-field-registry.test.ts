import { describe, expect, it } from "vitest";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  STATE_FIELD_REGISTRY,
  stateFieldDefinition,
} from "../../../runtime/state/index.js";
import { GENERATED_STATE_FIELD_USAGE } from "../../../runtime/state/state-field-usage.generated.js";
import { TFLAG_FIELD_REGISTRY } from "../../../runtime/state/tflag.js";
import { collectStateFieldUsage } from "../../../scripts/build-state-field-usage.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../../..");

function usage(key: string) {
  const entry = GENERATED_STATE_FIELD_USAGE.find((item) => item.key === key);
  if (!entry) throw new Error(`missing generated field usage: ${key}`);
  return entry;
}

describe("state field lifecycle and producer/consumer registry", () => {
  it(
    "keeps the generated TypeScript cross-reference artifact current",
    async () => {
      expect(await collectStateFieldUsage(repoRoot)).toEqual(
        GENERATED_STATE_FIELD_USAGE,
      );
    },
    20_000,
  );

  it("has unique metadata and one generated entry per registered field", () => {
    expect(new Set(STATE_FIELD_REGISTRY.map((field) => field.key)).size)
      .toBe(STATE_FIELD_REGISTRY.length);
    expect(GENERATED_STATE_FIELD_USAGE.map((field) => field.key).sort())
      .toEqual(STATE_FIELD_REGISTRY.map((field) => field.key).sort());

    for (const field of STATE_FIELD_REGISTRY) {
      expect(stateFieldDefinition(field.namespace, field.name)).toBe(field);
      expect(usage(field.key)).toMatchObject({
        namespace: field.namespace,
        name: field.name,
        id: field.id,
        lifecycle: field.lifecycle,
        authority: field.authority,
        resetOwner: field.resetOwner,
      });
    }
  });

  it("keeps persisted derived relationship slots completely unused", () => {
    for (const key of [
      "CFLAG:態度",
      "CFLAG:合意判定",
      "TCVAR:亲热",
    ]) {
      expect(usage(key)).toMatchObject({
        lifecycle: "derived",
        authority: "deriveRelationshipAuthority",
        producers: [],
        consumers: [],
        references: [],
        directAccesses: [],
      });
    }
  });

  it("tracks live producers and consumers for relationship transition state", () => {
    for (const key of [
      "CFLAG:信頼度",
      "CFLAG:不機嫌",
      "CFLAG:勃然大怒",
      "MARK:反発刻印",
      "MARK:反発取得履歴",
    ]) {
      expect(usage(key).producers.length, `${key} has no producer`)
        .toBeGreaterThan(0);
      expect(usage(key).consumers.length, `${key} has no consumer`)
        .toBeGreaterThan(0);
    }
    expect(usage("TFLAG:反発刻印取得").producers).toContain(
      "modernization/runtime/kojo/mark-kojo.ts",
    );
  });

  it("tracks the global COMF336 cooldown writer and shared gate reader", () => {
    expect(usage("TFLAG:膝枕した").producers).toContain(
      "modernization/runtime/command/comf/defs/comf336.ts",
    );
    expect(usage("TFLAG:膝枕した").consumers).toContain(
      "modernization/runtime/command/comf/compile-gate.ts",
    );
    expect(usage("TFLAG:膝枕した").directAccesses).toEqual([]);
  });

  it("routes every registered TFLAG through lifecycle-owned accessors", () => {
    const tflags = GENERATED_STATE_FIELD_USAGE.filter(
      (field) => field.namespace === "TFLAG",
    );
    expect(tflags).toHaveLength(TFLAG_FIELD_REGISTRY.length);
    for (const field of tflags) {
      expect(field.directAccesses, field.key).toEqual([]);
      if (field.lifecycle === "turn") {
        expect(field.resetOwner).toBe("command-completed");
      } else if (field.lifecycle === "day") {
        expect(field.resetOwner).toBe("day-end");
      } else if (field.lifecycle === "session") {
        expect(field.resetOwner).toBe("session-owner");
      }
    }
  });
});
