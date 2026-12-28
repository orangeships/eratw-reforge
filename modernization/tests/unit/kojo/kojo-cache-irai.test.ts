import { describe, expect, it } from "vitest";
import { KojoCache } from "../../../runtime/kojo/kojo-cache.js";
import type {
  IraiSceneLocation,
  KojoCommandIndex,
} from "../../../runtime/kojo/types.js";
import type { GameState } from "../../../runtime/state/game-state.js";
import { emptyCharaSlotState } from "../../../runtime/state/game-state.js";
import { CFLAG_ID, FLAG_ID } from "../../../runtime/state/settlement.js";
import { buildSeededGameState } from "../_helpers/build-game-state.js";

const IRAI_FILE = "個人口上/005 Sunny [サニー]/サニーミルク/M_KOJO_K5_依頼.ERB";
const IRAI_BLOCKED_FILE = "個人口上/005 Sunny [サニー]/サニーミルク/M_KOJO_K5_事件系.ERB";
const IRAI_BLOCKED_TEXT = `@M_KOJO_CHECK_K5_IRAI_BLOCKED(ARGS, ARG, ARG:1)
SIF ARG == 14
	RETURN 1
RETURN 0
`;
const IRAI_TEXT = `@M_KOJO_IRAI_14_K5(ROLE, SCENE, IRAI_ID)
SELECTCASE SCENE
CASE "依頼提示時"
  PRINTFORMW %CALLNAME:MASTER%に薪を頼みたいみたいだ。
CASE "依頼受託時"
  PRINTFORMW ありがとう、と%CALLNAME:TARGET%は笑った。
CASE "依頼実行直前"
  IF ROLE == "CLIENT"
    PRINTL 我来委托你。
  ELSEIF ROLE == "TARGET"
    PRINTL 我来配合。
  ENDIF
CASE "TEXTR"
  PRINTFORMW %TEXTR(@"未選択/%CALLNAME:CLIENT_ID%から%CALLNAME:CHARA%へ")%
ENDSELECT
`;

function sceneLocation(scene: string): IraiSceneLocation {
  const lines = IRAI_TEXT.split(/\r?\n/);
  const caseLine = lines.findIndex((line) => line.trim() === `CASE "${scene}"`);
  if (caseLine < 0) throw new Error(`missing IRAI scene fixture: ${scene}`);
  const endLine = lines.findIndex(
    (line, index) => index > caseLine && /^(CASE\b|ENDSELECT\b)/.test(line.trim()),
  );
  return {
    filePath: IRAI_FILE,
    funcName: "@M_KOJO_IRAI_14_K5",
    lineStart: 1,
    lineEnd: lines.length + 1,
    comType: "IRAI",
    sceneLineStart: caseLine + 2,
    sceneLineEnd: endLine + 1,
  };
}

const index: KojoCommandIndex = {
  generatedAt: "test",
  projectRoot: "test",
  charaNums: [5],
  variants: {
    5: [
      {
        variantCode: "",
        label: "default",
        description: "",
        resultsSuffix: "",
        files: [IRAI_FILE, IRAI_BLOCKED_FILE],
        commands: {},
        iraiBlocked: {
          filePath: IRAI_BLOCKED_FILE,
          funcName: "@M_KOJO_CHECK_K5_IRAI_BLOCKED",
          lineStart: 1,
          lineEnd: IRAI_BLOCKED_TEXT.split(/\r?\n/).length,
          comType: "IRAI_BLOCKED",
        },
        irai: {
          "id:14": {
            "*": {
              "依頼提示時": sceneLocation("依頼提示時"),
              "依頼受託時": sceneLocation("依頼受託時"),
              "依頼実行直前": sceneLocation("依頼実行直前"),
              TEXTR: sceneLocation("TEXTR"),
            },
          },
        },
      },
    ],
  },
  eventMessages: {},
};

const rng = { next: () => 0, int: () => 0, pick: <T>(a: readonly T[]) => a[0]! };

function state(): GameState {
  const s = buildSeededGameState();
  s.master.callName = "主人公";
  s.charas[5] = {
    charaNum: 5,
    callName: "桑尼",
    location: "神社:居間",
    state: emptyCharaSlotState(),
  };
  return s;
}

function cache(): KojoCache {
  return new KojoCache(index, "test", {
    nameResolver: (id) => (id === 5 ? "桑尼" : undefined),
    readText: (filePath) => {
      if (filePath === IRAI_FILE) return IRAI_TEXT;
      if (filePath === IRAI_BLOCKED_FILE) return IRAI_BLOCKED_TEXT;
      throw new Error("unexpected file");
    },
  });
}

describe("KojoCache resolveIraiKojo", () => {
  it("evaluates the authored IRAI_BLOCKED hook with the local request id", () => {
    expect(cache().resolveIraiBlocked!(5, 14, state(), rng)).toMatchObject({
      status: "resolved",
      returnValue: 1,
    });
    expect(cache().resolveIraiBlocked!(5, 13, state(), rng)).toMatchObject({
      status: "resolved",
      returnValue: 0,
    });
  });

  it("binds the actual participant role for each invocation of a shared scene", () => {
    const router = cache();
    const resolve = (role: string) => router.resolveIraiKojoDetailed(5, role, "依頼実行直前", 5014, state(), rng);
    expect(resolve("CLIENT").lines.map((line) => line.text)).toEqual(["我来委托你。"]);
    expect(resolve("TARGET").lines.map((line) => line.text)).toEqual(["我来配合。"]);
    expect(resolve("NO_REPORT").status).toBe("gated");
    expect(resolve("UNKNOWN")).toMatchObject({ status: "unsupported", lines: [], effects: [] });
  });

  it("reads commission scene lines from the local IRAI source file", () => {
    const lines = cache().resolveIraiKojo(5, "IRAI", "依頼提示時", 5014, state(), rng);
    expect(lines.map((l) => l.text)).toEqual(["主人公に薪を頼みたいみたいだ。"]);
    expect(cache().resolveIraiKojoDetailed(5, "IRAI", "依頼提示時", 5014, state(), rng)).toMatchObject({
      status: "resolved",
      lines: [{ text: "主人公に薪を頼みたいみたいだ。" }],
    });
    expect(cache().resolveIraiKojoDetailed(5, "IRAI", "存在しない場面", 5014, state(), rng).status)
      .toBe("not-authored");
  });

  it("honors disabledKojo", () => {
    const s = state();
    s.disabledKojo = { 5: true };
    expect(cache().resolveIraiKojo(5, "IRAI", "依頼提示時", 5014, s, rng)).toEqual([]);
    expect(cache().resolveIraiKojoDetailed(5, "IRAI", "依頼提示時", 5014, s, rng).status).toBe("gated");
  });

  it("honors the roleplay kojo hiding gate", () => {
    const s = state();
    s.flagStore[FLAG_ID.扮演] = 1;
    expect(cache().resolveIraiKojo(5, "IRAI", "依頼提示時", 5014, s, rng)).toEqual([]);

    s.charas[5]!.state.CFLAG[CFLAG_ID.扮演口上有] = 1;
    expect(cache().resolveIraiKojo(5, "IRAI", "依頼受託時", 5014, s, rng).map((l) => l.text)).toEqual([
      "ありがとう、と桑尼は笑った。",
    ]);
  });

  it("renders TEXTR and nested IRAI CALLNAME aliases", () => {
    const pickSecond = {
      next: () => 0,
      int: () => 1,
      pick: <T>(a: readonly T[]) => a[0]!,
    };
    expect(cache().resolveIraiKojo(5, "IRAI", "TEXTR", 5014, state(), pickSecond)
      .map((line) => line.text)).toEqual(["桑尼から桑尼へ"]);
  });
});
