import { describe, expect, it } from "vitest";
import {
  buildMobGirlBasePersonaCompletion,
  buildMobGirlProfileCompletion,
  fallbackMobGirlBasePersona,
  fallbackMobGirlProfile,
  parseMobGirlBasePersona,
  parseMobGirlProfile,
} from "./mob-girl-profile.js";
import { DEFAULT_AI_SETTINGS } from "./store.js";
import type { MobGirlCandidateProfile } from "../../../modernization/runtime/world/dynamic-characters.js";

const profile: MobGirlCandidateProfile = {
  charaNum: 10_000,
  seed: 7,
  callName: "小春",
  species: "村姑",
  region: "人間之里",
  location: "人間之里:中央広場",
  encounterType: "同行可带出",
  stamina: { value: 800, max: 900 },
  will: { value: 700, max: 800 },
  favor: 12,
  trust: 4,
  abilities: [
    { key: "亲密", value: 0 },
    { key: "従順", value: 2 },
    { key: "欲望", value: 1 },
    { key: "技巧", value: 3 },
    { key: "奉仕精神", value: 2 },
    { key: "战斗能力", value: 1 },
  ],
  encounterSummary: "小春：相遇的村姑",
};

describe("mob girl candidate profile copy", () => {
  it("parses only the two safe display fields", () => {
    expect(parseMobGirlProfile("```json\n{\"selfIntro\":\"我是个爱笑的村姑。\",\"preference\":\"要是骑乘时被亲吻挑逗，我会一直想象那种发热感。\"}\n```"))
      .toMatchObject({ selfIntro: "我是个爱笑的村姑。", preference: "要是骑乘时被亲吻挑逗，我会一直想象那种发热感。", source: "ai" });
    expect(() => parseMobGirlProfile("{\"selfIntro\":\"\",\"preference\":\"x\"}"))
      .toThrow();
    expect(() => parseMobGirlProfile("{\"selfIntro\":\"我是小春\",\"preference\":\"我偏爱骑乘\"}"))
      .toThrow();
    expect(() => parseMobGirlProfile("{\"selfIntro\":\"我是小春\",\"preference\":\"我喜欢骑乘时被亲吻挑逗\"}"))
      .toThrow();
  });

  it("uses a stable local fallback and keeps candidate facts in the prompt", () => {
    const fallback = fallbackMobGirlProfile(profile);
    expect(fallback.source).toBe("fallback");
    expect(fallback.selfIntro).toContain("小春");
    const completion = buildMobGirlProfileCompletion(profile, DEFAULT_AI_SETTINGS);
    expect(completion.jsonMode).toBe(true);
    expect(completion.user).toContain("种族：村姑");
    expect(completion.user).toContain("能力倾向：");
    expect(completion.system).toContain("不得改变好感、信赖、能力、位置");
    expect(completion.system).toContain("中意的体位");
    const base = fallbackMobGirlBasePersona(profile);
    expect(base.persona).toContain("村姑");
    expect(parseMobGirlBasePersona('{"persona":"小春是个嘴硬心软的村姑。"}').source).toBe("ai");
    expect(buildMobGirlBasePersonaCompletion(profile, DEFAULT_AI_SETTINGS).user).toContain("种族：村姑");
  });
});
