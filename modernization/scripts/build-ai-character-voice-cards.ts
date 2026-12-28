import { readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const briefsDir = join(root, "modernization", "out", "character-briefs");
const sunnyPath = join(root, "modernization", "out", "sunny.character-brief.json");
const outputPath = join(root, "web", "app", "ai", "character-voice-cards.generated.ts");

type JsonRecord = Record<string, unknown>;

interface BriefInput {
  readonly file: string;
  readonly path: string;
  readonly charaNum?: number;
  readonly variantId?: string;
}

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as JsonRecord
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function texts(value: unknown, limit: number): string[] {
  return Array.isArray(value)
    ? value.map(text).filter(Boolean).slice(0, limit)
    : [];
}

function gradient(value: unknown) {
  const source = record(value);
  return {
    attitude: text(source.attitude),
    behaviors: texts(source.behaviors, 3),
    boundaries: text(source.boundaries),
  };
}

function compactBrief(raw: unknown, input: BriefInput): [number, string, object] {
  const sourceFile = input.file;
  const brief = record(raw);
  const character = record(brief.character);
  const personality = record(brief.personality);
  const cognition = record(brief.cognition);
  const habits = record(brief.habits);
  const speech = record(personality.speechStyle);
  const relationships = record(brief.relationshipGradients);
  const taboo = record(brief.tabooTopics);
  const guide = record(brief.aiGenerationGuide);
  const id = text(character.id);
  const charaNum = input.charaNum;
  const variantId = input.variantId;
  if (charaNum === undefined || variantId === undefined) {
    throw new Error(`${sourceFile}: missing character/variant key`);
  }
  const expectedId = variantId === "0" ? `K${charaNum}` : `K${charaNum}v${variantId}`;
  if (id !== expectedId) {
    throw new Error(`${sourceFile}: character.id ${JSON.stringify(id)} does not match ${expectedId}`);
  }
  for (const key of ["stranger", "friendly", "crush", "love", "angry"]) {
    if (!relationships[key]) throw new Error(`${sourceFile}: missing relationship gradient ${key}`);
  }
  const card = {
    variantId,
    identity: {
      name: text(character.name),
      species: text(character.species),
      group: text(character.group),
    },
    stableVoice: {
      coreTraits: texts(personality.core, 4),
      selfImage: text(cognition.selfImage),
      sentenceEndings: texts(speech.sentenceEndings, 8),
      exclamations: texts(speech.exclamations, 6),
      tone: text(speech.tone),
      volume: text(speech.volume),
    },
    relationshipGradients: {
      stranger: gradient(relationships.stranger),
      friendly: gradient(relationships.friendly),
      crush: gradient(relationships.crush),
      love: gradient(relationships.love),
      angry: gradient(relationships.angry),
    },
    habits: {
      interaction: texts(habits.interaction, 4),
    },
    tabooTopics: {
      neverSay: texts(taboo.neverSay, 4),
    },
    guidance: {
      emphasize: texts(guide.whatToEmphasize, 4),
      avoid: texts(guide.whatToAvoid, 4),
      referenceLines: texts(guide.referenceLines, 5),
    },
  };

  // K62's extracted briefs mix relationship-gated lines into the stable
  // persona. The authored scripts remain intact; curate AI-only references.
  if (charaNum === 62) {
    const { stableVoice, relationshipGradients: stages, habits, guidance } = card;
    if (variantId === "0") {
      stages.friendly.attitude = "愿意一起做事——泡茶、出门、闲谈";
      stages.friendly.behaviors = ["一起喝茶、出门闲逛，询问有没有有趣的事情", "从容地闲聊，偶尔开大小姐式的玩笑"];
      stages.angry.behaviors = ["「……辉夜没有生气哦」", "被冷落时会赌气抱怨"];
      stableVoice.tone = "公主式的优雅从容，日常以『我』自称，语气柔和、偶尔任性俏皮；未确立恋人关系时避免妾身、夫君等称呼";
      habits.interaction[0] = "日常自称『我』，关系亲密时偶尔自称『辉夜』";
      habits.interaction[1] = "当和主角已确立恋人关系时才称主角为『夫君大人』";
      guidance.emphasize = guidance.emphasize.filter(value => !value.includes("夫君大人"));
      guidance.referenceLines = guidance.referenceLines.slice(0, 2);
    } else if (variantId === "1") {
      // The v1 first-meeting event uses 妾身 as formal courtly speech.
      // Avoid turning that literal source line into a repeated AI catchphrase.
      stableVoice.coreTraits[0] = "永远和须臾的公主——月之出身、服用蓬莱之药后不老不死，举止娴静高贵，礼节周全";
      stableVoice.selfImage = "我是蓬莱山辉夜，原月之公主、永远亭的NEET姬和好事家，铃仙和妹红的玩伴。";
      stableVoice.tone = "古典敬语与现代口语交织，日常以『我』自称；爱用戏谑调侃和卖关子。未确立恋人关系时避免妾身、夫君等称呼；即使亲密也不把古典自称当作口癖";
      stages.stranger.behaviors[1] = "用『我』自称，礼貌地称呼对方";
      stages.stranger.boundaries += "；普通见面保持礼貌的称呼，不预设亲密关系";
      stages.friendly.behaviors = ["一起游戏、散步或赏月", "聊盆栽、游戏或有趣的小事，带些调侃"];
      stages.crush.behaviors[2] = "偶尔害羞地直呼对方的名字";
      stages.love.behaviors = ["在已确立恋人关系后才使用亲昵称呼", ...stages.love.behaviors.slice(0, 2)];
      habits.interaction[0] = "依当前关系决定对方称呼；普通交流用名字或你，自称我";
      guidance.emphasize[0] = "公主式的从容与宅文化反差，自然使用日常口语";
      guidance.emphasize[1] = "古典敬语与现代口语并存，偶尔用贵安、哒、嘛等语气";
      guidance.referenceLines = ["「初次见面，%CALLNAME:MASTER%大人」"];
    }
    guidance.avoid.unshift("未确立恋人关系时避免妾身式自称、夫君等亲密称呼及已婚身份；日常以『我』自称，不反复强调公主身份");
    guidance.avoid = guidance.avoid.slice(0, 4);
  }
  return [charaNum, variantId, card];
}

async function main(): Promise<void> {
  const files = (await readdir(briefsDir))
    .filter((file) => /^K\d+_v\d+\.character-brief\.json$/.test(file))
    .sort((left, right) => left.localeCompare(right, "en", { numeric: true }));
  const inputs: BriefInput[] = [
    { file: "sunny.character-brief.json", path: sunnyPath, charaNum: 5, variantId: "0" },
    ...files.map((file) => {
      const match = /^K(\d+)_v(\d+)\.character-brief\.json$/.exec(file);
      if (!match) throw new Error(`Invalid character brief filename: ${file}`);
      return {
        file,
        path: join(briefsDir, file),
        charaNum: Number(match[1]),
        variantId: match[2],
      };
    }),
  ];
  const cards: Record<string, Record<string, object>> = {};
  const skipped: string[] = [];
  for (const input of inputs) {
    try {
      const raw = JSON.parse(await readFile(input.path, "utf8")) as unknown;
      const [charaNum, variantId, card] = compactBrief(raw, input);
      const charaCards = cards[String(charaNum)] ?? {};
      if (charaCards[variantId]) {
        throw new Error(`${input.file}: duplicate character K${charaNum} variant ${variantId}`);
      }
      charaCards[variantId] = card;
      cards[String(charaNum)] = charaCards;
    } catch (error) {
      skipped.push(`${input.file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const defaultCount = Object.values(cards).filter((variants) => variants["0"]).length;
  const variantCount = Object.values(cards)
    .reduce((sum, variants) => sum + Object.keys(variants).length, 0);
  if (defaultCount < 100) {
    throw new Error(`Only ${defaultCount} usable default character briefs were found`);
  }
  const output = [
    "// Generated by modernization/scripts/build-ai-character-voice-cards.ts. Do not hand-edit.",
    "export const KOJO_VOICE_CARDS = Object.freeze(",
    `${JSON.stringify(cards, null, 2)},`,
    ");",
    "",
  ].join("\n");
  await writeFile(outputPath, output, "utf8");
  console.log(`Generated ${defaultCount} default and ${variantCount - defaultCount} variant kojo voice cards.`);
  if (skipped.length > 0) {
    console.warn(`Skipped ${skipped.length} invalid briefs:\n${skipped.join("\n")}`);
  }
}

void main();
