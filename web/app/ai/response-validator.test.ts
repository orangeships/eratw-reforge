import { describe, expect, it } from "vitest";
import { validateAiKojoDocument, createAiKojoStreamParser, parseAiKojoActionProposal, parseAiKojoResponse, parsePartialAiKojoResponse, parseAiKojoRelationshipProposal } from "./response-validator.js";

it("defers unwritten replies exclusively for live scenes and rejects malformed or bound branches", () => {
  const options = ["循声追上去", "蹲下比对脚印", "喊她的名字"].map(label => ({ label }));
  const live = { lines: [{ text: "「刚才是谁在喊？」" }], choice: { options } };
  expect(validateAiKojoDocument(live, [], undefined, [], true)[0]?.aiChoice?.options)
    .toEqual(options.map(o => ({ ...o, lines: [] })));
  expect(() => validateAiKojoDocument(live)).toThrow();
  expect(() => validateAiKojoDocument({ ...live, choice: { options, storyArcId: "a" } }, [], undefined, [], true)).toThrow();
  expect(() => validateAiKojoDocument({ ...live, choice: { options: options.map(o => ({ ...o, lines: null })) } },
    [], undefined, [], true)).toThrow();
});

it("keeps internal choice categories and reasoning out of streamed lines and visible menus", () => {
  const lines = [{ text: "先看看再说。" }];
  const bad = "混沌邪恶：强行打断。";
  const blocked = JSON.stringify({ lines: [{ text: bad }] });
  expect(createAiKojoStreamParser()(blocked)).toEqual([]);
  expect(parsePartialAiKojoResponse(blocked)).toEqual([]);
  expect(() => validateAiKojoDocument({ lines: [{ text: "中立：不表态。" }] })).toThrow();
  expect(() => validateAiKojoDocument({ lines, choice: [
    { label: bad, lines }, { label: "继续走", lines },
  ] })).toThrow();
  expect(() => validateAiKojoDocument({ lines, choice: [
    { label: "留下来", lines }, { label: "继续走", lines: [{ text: "选项依据：当前比较安全。" }] },
  ] })).toThrow();
  expect(validateAiKojoDocument({ lines: [{ text: "那家店会保持中立。" }] })[0]?.text).toBe("那家店会保持中立。");
});

it("only publishes bounded performance cues anchored in spoken text, including during streaming", () => {
  const performance = { emotion: "苦恼", beats: [["明明", "重读"], ["说好的", "低落"]] };
  const line = { form: "PRINTFORML", performance, text: "明明是说好的。" };
  const raw = JSON.stringify({ lines: [line] });
  const parse = createAiKojoStreamParser();
  expect(parse(raw.slice(0, raw.indexOf("说好的。")))).toEqual([{
    form: line.form, text: "明明是", performance: { emotion: "苦恼", beats: [performance.beats[0]] },
  }]);
  expect(parse(raw)).toEqual([line]);
  expect(parseAiKojoResponse(raw)).toEqual([line]);
  expect(validateAiKojoDocument({ lines: [{ ...line, form: "PRINTFORMDL" }] })[0]).not.toHaveProperty("performance");
  const bad = { emotion: "css", html: "<style>", beats: [["明明", "重读"], ["明明是", "轻声"], ["缺字", "低落"], ["是", "url()"], ["说好", "闪亮"]] };
  expect(validateAiKojoDocument({ lines: [{ ...line, performance: bad }] })[0]?.performance).toEqual({ beats: [["明明", "重读"]] });
  expect(createAiKojoStreamParser()('{"lines":[{"performance":{"text":"不可显示')).toEqual([]);
  expect(parsePartialAiKojoResponse('{"lines":[{"performance":{"text":"不可显示')).toEqual([]);
  expect(parsePartialAiKojoResponse(raw.slice(0, -1))).toEqual([{ form: line.form, text: line.text }]);
  expect(validateAiKojoDocument({ lines: [{ text: "好好", performance: { beats: [["好", "轻声"]] } }] })[0]).not.toHaveProperty("performance");
});

it("keeps independently authorized relationship proposals compatible with narrative speech metadata", () => {
  const item = { grant_id: "known", favor_delta: 1, trust_delta: 0, evidence_ids: ["known-evidence"], reason: "明确回应" };
  expect(parseAiKojoRelationshipProposal({ lines: [{ text: "可以，我答应。" }], relationship_changes: [item], storyProgress: [] }, true))
    .toEqual({ status: "accepted", item });
  expect(parseAiKojoRelationshipProposal({ lines: [], relationship_changes: [item], storyProgress: [] }, false).status).toBe("skipped");
  expect(parseAiKojoRelationshipProposal({ lines: [], relationship_changes: [item], money: 999 }, true).status).toBe("skipped");
});

it("allows bounded guest replies without reindexing evidence or accepting an absent speaker", () => {
  const lines = [
    { text: "看这边。", replies: [{ speakerId: 2, text: "看到了！" }, { speakerId: 99, text: "不在场" }] },
    { text: "别出声。", replies: [{ speakerId: 2, text: "重复" }, { speakerId: 3, text: "嘘。" }] },
  ];
  const validated = validateAiKojoDocument({ lines }, [2, 3]);
  expect(validated.map(l => l.replies)).toEqual([[lines[0]!.replies[0]], [lines[1]!.replies[1]]]);
  expect(validateAiKojoDocument({ lines }).every(l => !l.replies)).toBe(true);
  const parse = createAiKojoStreamParser([2, 3]);
  expect(parse('{"lines":[{"replies":[{"speakerId":99,"text":"不在场')).toEqual([]);
  expect(createAiKojoStreamParser([2, 3])(JSON.stringify({ lines }))).toEqual(validated);
});

describe("parseAiKojoResponse", () => {
  it("accepts a direct choice array only through the normal menu and branch validators", () => {
    const lines = [
      { text: "咦？" }, { text: "书落在地上。", form: "PRINTFORMDL" },
      { text: "这是哪一本？" }, { text: "让我看看。" }, { text: "你还记得吗？" },
    ];
    const options = [
      { label: "翻到书签处", lines: [{ text: "找到了。" },
        { text: "在这里。", performance: { emotion: "惊讶", beats: [["这里", "重读"]] } }] },
      { label: "递还给她", lines: [{ text: "谢谢你。" }] },
      { label: "看看封面", lines: [{ text: "字已经模糊了。", form: "PRINTFORMDL" }] },
    ];
    const parse = (choice: unknown) => parseAiKojoResponse(JSON.stringify({ lines, choice }));
    expect(parse(options)).toEqual(parse({ options }));
    expect(parse(options).map(line => line.aiChoice?.options.length)).toEqual([undefined, undefined, undefined, undefined, 3]);
    expect(parse(options.slice(1)).at(-1)?.aiChoice?.options).toHaveLength(2);
    expect(() => parse(options.slice(0, 1))).toThrow(/2-3 options/);
    expect(() => parse([...options, options[0]])).toThrow(/2-3 options/);
    expect(() => parse([options[0], options[0]])).toThrow(/distinct/);
    expect(() => parse([options[0], { label: "合上书", lines: [] }])).toThrow(/option 2/);
    expect(() => parse({})).toThrow(/choice.options must be an array/);
  });
  it("never recovers unchosen replies as dialogue from an interrupted menu", () => {
    const main = [{ text: "哪一本？", form: "PRINTFORML" }];
    const options = [{ label: "左边", lines: [{ text: "这是第一册。" }] }];
    for (const choice of [options, { options }]) {
      const raw = JSON.stringify({ lines: main, choice }).slice(0, -2);
      expect(parseAiKojoResponse(raw)).toEqual(main);
      expect(createAiKojoStreamParser()(raw)).toEqual(main);
    }
  });
  it("keeps literary action options and their current story binding", () => {
    const label = "先不急着分辨谁对谁错，在草席旁蹲下来，看看被压坏的边角；再请她指一指，究竟是哪一处最让她舍不得。";
    const parsed = parseAiKojoResponse(JSON.stringify({ lines: [{ text: "你也觉得该先看看吗？" }],
      choice: { storyArcId: "arc:current", options: [{ label, lines: [{ text: "她指了指席边松开的草绳。" }] },
        { label: "把声音放低，先请她把刚才没说完的那半句话讲完。", lines: [{ text: "她沉默片刻，重新开口。" }] }] } }));
    expect(label.length).toBeGreaterThan(36);
    expect(parsed[0]?.aiChoice?.storyArcId).toBe("arc:current");
    expect(parsed[0]?.aiChoice?.options[0]?.label).toBe(label);
  });
  it("does not offer two punctuation variants as different decisions", () => {
    const parse = (labels: string[]) => parseAiKojoResponse(JSON.stringify({ lines: [{ text: "要怎么做？" }],
      choice: { options: labels.map(label => ({ label, lines: [{ text: "我听到了。" }] })) } }));
    expect(parse(["「我来。」", "我来！"])[0]).not.toHaveProperty("aiChoice");
    expect(parse(["「我来。」", "我来！", "请她示范一下。"])[0]?.aiChoice?.options.map(option => option.label))
      .toEqual(["「我来。」", "请她示范一下。"]);
  });
  it("rejects duplicate, excessive, or invalidly bound action options", () => {
    const option = { label: "先听她说完", lines: [{ text: "她接着说了下去。" }] };
    const reply = (choice: unknown) => JSON.stringify({ lines: [{ text: "要怎么办？" }], choice });
    expect(() => parseAiKojoResponse(reply({ options: [option, option] }))).toThrow(/distinct/);
    expect(() => parseAiKojoResponse(reply({ options: [{ ...option, label: "字".repeat(201) }, { ...option, label: "另一个" }] }))).toThrow(/label/);
    expect(() => parseAiKojoResponse(reply({ storyArcId: "invented id", options: [option, { ...option, label: "再问细处" }] }))).toThrow(/Arc ID/);
  });
  it("accepts a bounded structured response", () => {
    expect(parseAiKojoResponse(JSON.stringify({
      lines: [
        { text: "……真拿你没办法。", form: "PRINTFORML" },
        { text: "她轻轻叹了口气。", form: "PRINTFORMDL" },
      ],
    }))).toEqual([
      { text: "……真拿你没办法。", form: "PRINTFORML" },
      { text: "她轻轻叹了口气。", form: "PRINTFORMDL" },
    ]);
  });

  it("accepts a bounded presentation-only choice branch", () => {
    const lines = parseAiKojoResponse(JSON.stringify({
      lines: [{ text: "你想先听哪一件？", form: "PRINTFORML" }],
      choice: {
        options: [
          { label: "问近况", lines: [{ text: "最近还算清闲。", form: "PRINTFORML" }] },
          { label: "问工作", lines: [{ text: "工作可没少过。", form: "PRINTFORML" }] },
        ],
      },
    }));
    expect(lines[0]?.aiChoice?.options.map((option) => option.label)).toEqual(["问近况", "问工作"]);
    expect(lines[0]?.aiChoice).toEqual({ options: lines[0]?.aiChoice?.options });
  });

  it("drops a legacy choice question before it reaches the UI", () => {
    const lines = parseAiKojoResponse(JSON.stringify({
      lines: [{ text: "她把两本书摆在桌上。" }],
      choice: {
        question: "要接哪句？",
        options: [
          { label: "问左边那本", lines: [{ text: "这是旧书。" }] },
          { label: "问右边那本", lines: [{ text: "这是新书。" }] },
        ],
      },
    }));
    expect(lines[0]?.aiChoice).toEqual({ options: expect.any(Array) });
  });

  it("fails closed on oversized or malformed AI branches", () => {
    expect(() => parseAiKojoResponse(JSON.stringify({
      lines: [{ text: "选吧。" }],
      choice: { question: "选什么？", options: [{ label: "只有一个", lines: [{ text: "不够。" }] }] },
    }))).toThrow(/2-3 options/);
  });

  it("fails closed on prose, metadata and overlong output", () => {
    expect(() => parseAiKojoResponse("普通文本")).toThrow(/JSON/);
    expect(() => parseAiKojoResponse(JSON.stringify({ lines: [{ text: "作为AI，我认为……" }] }))).toThrow(/meta/);
    expect(() => parseAiKojoResponse(JSON.stringify({ lines: Array.from({ length: 25 }, (_, index) => index) }))).toThrow(/1-24/);
  });

  it("never renders provider error payloads as character dialogue", () => {
    const raw = JSON.stringify({ lines: [{ text: "Error: input new_sensitive (1026)" }] });
    expect(() => parseAiKojoResponse(raw)).toThrow(/meta/);
    expect(parsePartialAiKojoResponse(raw)).toEqual([]);
  });

  it("drops blank rows and safely splits provider rows longer than 600 characters", () => {
    const long = "甲".repeat(601);
    expect(parseAiKojoResponse(JSON.stringify({
      lines: [{ text: "" }, { text: long, form: "PRINTFORML" }],
    }))).toEqual([
      { text: "甲".repeat(600), form: "PRINTFORML" },
      { text: "甲", form: "PRINTFORML" },
    ]);
  });

  it("explains a malformed second row instead of stringifying it", () => {
    expect(() => parseAiKojoResponse(JSON.stringify({
      lines: [{ text: "第一句" }, { text: { provider: "bad-payload" } }],
    }))).toThrow("AI line 2 must contain 1-600 characters");
  });

  it("accepts longer dialogue while keeping a total safety ceiling", () => {
    expect(parseAiKojoResponse(JSON.stringify({
      lines: Array.from({ length: 12 }, () => ({ text: "甲".repeat(500) })),
    }))).toHaveLength(12);
    expect(() => parseAiKojoResponse(JSON.stringify({
      lines: Array.from({ length: 21 }, () => ({ text: "甲".repeat(600) })),
    }))).toThrow(/12000 characters in total/);
  });

  it("accepts a complete JSON object after a DeepSeek reasoning block or prose wrapper", () => {
    const payload = JSON.stringify({ lines: [{ text: "她若有所思地停了停。" }] });
    expect(parseAiKojoResponse(`<think>先分析角色语气。</think>\n${payload}`)).toEqual([
      { text: "她若有所思地停了停。", form: "PRINTFORML" },
    ]);
    expect(parseAiKojoResponse(`回复如下：\n${payload}`)).toEqual([
      { text: "她若有所思地停了停。", form: "PRINTFORML" },
    ]);
  });

  it("recovers safe dialogue lines when a provider drops JSON separators", () => {
    const malformed = '{"lines":[{"text" "第一句"} {"text":"第二句"}]}';
    expect(parseAiKojoResponse(malformed)).toEqual([
      { text: "第一句", form: "PRINTFORML" },
      { text: "第二句", form: "PRINTFORML" },
    ]);
  });

  it("extracts safe text from incomplete streamed JSON", () => {
    expect(parsePartialAiKojoResponse('{"lines":[{"text":"正在回')).toEqual([
      { text: "正在回", form: "PRINTFORML" },
    ]);
    expect(parsePartialAiKojoResponse('{"lines":[{"text":"第一句"},{"text":"第二')).toEqual([
      { text: "第一句", form: "PRINTFORML" },
      { text: "第二", form: "PRINTFORML" },
    ]);
  });

  it("accepts only an exact runtime-authored action selection", () => {
    const offers = [{
      version: 1 as const,
      id: "agent-action:1:move-self",
      kind: "move-self" as const,
      actorId: 1,
      label: "移动",
      contextHash: "live",
      idempotencyKey: "once",
      parameters: [{ id: "destination", label: "目的地", required: true as const, options: [{ id: "神社:境内", label: "境内" }] }],
    }];
    const raw = JSON.stringify({ lines: [{ text: "那就走吧。" }], action: { offerId: offers[0]!.id, parameters: { destination: "神社:境内" } } });
    expect(parseAiKojoActionProposal(raw, offers)).toEqual({ version: 1, offerId: offers[0]!.id, contextHash: "live", parameters: { destination: "神社:境内" } });
    expect(parseAiKojoActionProposal(raw.replace("神社:境内", "不存在:房间"), offers)).toBeNull();
    expect(parseAiKojoActionProposal(JSON.stringify({ lines: [{ text: "旧格式。" }], action: {
      version: 1, offerId: offers[0]!.id, contextHash: "live", parameters: { destination: "神社:境内" },
    } }), offers)).toEqual({ version: 1, offerId: offers[0]!.id, contextHash: "live", parameters: { destination: "神社:境内" } });
    expect(parseAiKojoActionProposal(JSON.stringify({ lines: [{ text: "过期。" }], action: {
      version: 1, offerId: offers[0]!.id, contextHash: "stale", parameters: { destination: "神社:境内" },
    } }), offers)).toBeNull();
  });
});
