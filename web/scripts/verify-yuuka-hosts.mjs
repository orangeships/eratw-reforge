// From web/: PLAYWRIGHT_PATH can point to an existing Playwright package.
// node scripts/verify-yuuka-hosts.mjs [--chunks dist/kojo-chunks] [--out <screenshot directory>]
// Each viewport gets an ephemeral browser profile. Only the game served on loopback is reachable.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";

const { values } = parseArgs({ options: { out: { type: "string" }, chunks: { type: "string" } } });
const output = values.out ? resolve(values.out) : mkdtempSync(join(tmpdir(), "yuuka-player-"));
const chunks = values.chunks && resolve(values.chunks);
mkdirSync(output, { recursive: true });
console.log("Screenshots in", output);
process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");

async function compileRoutes() {
  require("tsx/cjs");
  const yuuka = await require("./yuuka-host-kojo.ts").yuukaHostKojo();
  return {
    "index.json": { version: 1, shared: true, charas: { 68: { callName: "幽香" } } },
    "shared.json": { byChara: { 68: yuuka } },
    "68.json": yuuka,
  };
}
const routes = chunks ? null : await compileRoutes();

async function verify(browser, origin, width, height) {
  const context = await browser.newContext({
    viewport: { width, height }, hasTouch: width < 600, isMobile: width < 600,
    locale: "zh-CN", reducedMotion: "reduce", serviceWorkers: "block",
  });
  const errors = [], requests = [], assets = new Set();
  const dates = [], chats = [], nights = [], flowers = [];
  await context.route("**/*", async route => {
    const { origin: requestOrigin, pathname } = new URL(route.request().url());
    if (requestOrigin !== origin) {
      requests.push(requestOrigin);
      return route.abort();
    }
    if (pathname.endsWith("/player-seed-save.json")) return route.fulfill({ status: 404, body: "" });
    const name = pathname.match(/\/kojo-chunks\/(index|shared|\d+)\.json$/)?.[1];
    if (name) {
      assets.add(name);
      const file = name + ".json";
      return chunks
        ? route.fulfill({ path: join(chunks, file), contentType: "application/json" })
        : route.fulfill({ json: routes[file] });
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (/kojo (chunks unavailable|room preload failed)/.test(message.text())) errors.push(message.text());
  });
  const test = id => page.getByTestId(id);
  const screenshot = label => page.screenshot({ path: join(output, width + "-" + label + ".png") });
  async function checkFocus() {
    const row = test("interaction-choice-row");
    const enabled = row.locator("button:enabled");
    await enabled.last().focus();
    await page.keyboard.press("Tab");
    assert.ok(await enabled.first().evaluate(button => document.activeElement === button));
    await page.keyboard.press("Shift+Tab");
    assert.ok(await enabled.last().evaluate(button => document.activeElement === button));
    await page.keyboard.press("ArrowDown");
    assert.ok(await enabled.first().evaluate(button => document.activeElement === button));
  }
  async function title() {
    await test("title-continue").waitFor({ timeout: 120000 });
    await page.waitForFunction(async () => !(await import("/app/state/game-state-store.ts")).useGameStateStore.getState().loading);
  }
  async function seed(ai, { met, daysApart, talk, duel, story, tea } = {}) {
    await page.evaluate(async ({ ai, met, daysApart, talk, duel, story, tea }) => {
      const { useGameStateStore: game, buildInitialState } = await import("/app/state/game-state-store.ts");
      const { useSceneStore } = await import("/app/state/scene-store.ts");
      const { useAiStore, DEFAULT_AI_SETTINGS } = await import("/app/ai/store.ts");
      const { yuukaDate, yuukaNight, yuukaTalk, yuukaDuel, yuukaTea } = await import("/scripts/yuuka-host-fixture.ts");
      const settings = { ...DEFAULT_AI_SETTINGS, enabled: false, apiKey: "", baseUrl: "" };
      useAiStore.getState().updateSettings(settings);
      game.getState().reset();
      const state = yuukaDate(buildInitialState(0));
      if (met != null) yuukaNight(state, met, daysApart);
      if (talk || duel || story || tea) yuukaTalk(state, daysApart ?? 0);
      if (duel) yuukaDuel(state);
      if (tea) yuukaTea(state);
      if (story) Object.assign(state.charas[68].state.CFLAG, { 1001: 4, 1101: 15, 1205: 1, 1215: 0 });
      game.setState({ state });
      if (ai) useAiStore.getState().updateSettings({ enabled: true, fullAiKojoEnabled: true });
      useSceneStore.getState().closeInteraction();
      useSceneStore.getState().setScreen(met == null ? "mainGame" : "nightSettlement");
    }, { ai, met, daysApart, talk, duel, story, tea });
  }
  const snapshot = () => page.evaluate(async () => {
    const { state, error } = (await import("/app/state/game-state-store.ts")).useGameStateStore.getState();
    const { TALENT_ID, CFLAG_ID } = await import("/scripts/yuuka-host-fixture.ts");
    const flags = state.charas[68].state.CFLAG;
    const flag = id => flags[id] ?? 0;
    return {
      error, step: state.dateSession?.confession?.step ?? (state.dateSession ? "dating" : "done"),
      place: state.master.location, time: state.time.tickValue, lover: state.master.state.TALENT[TALENT_ID.恋人] ?? 0,
      relationship: [flag(1001), flag(1003), flag(CFLAG_ID.好感度), flag(CFLAG_ID.信頼度)],
      night: [flag(1401), flag(1402) > 0, flag(1301), flag(1210), flag(1001)],
      returns: state.eventLog.filter(e => e.kind === "COMMAND_ISSUED" && e.commandNo === 19998).length,
      talks: state.eventLog.filter(e => e.kind === "COMMAND_ISSUED" && e.commandNo === 300).length,
      clock: flag(1402), privateScene: [flag(1101), flag(1205)],
      duels: state.eventLog.filter(e => e.kind === "COMMAND_ISSUED" && e.commandNo === 480).length,
      teas: state.eventLog.filter(e => e.kind === "COMMAND_ISSUED" && e.commandNo === 301).length,
      teaFlags: [flag(1001), flag(1002), flag(1103), flag(1104), flag(1207)],
    };
  });
  async function readDialogue() {
    const skip = test("interaction-skip-button");
    await test("interaction-stream").waitFor();
    for (let i = 0; i < 16 && await skip.isVisible(); i++) await skip.click();
  }
  async function pick(step) {
    await readDialogue();
    const row = test("interaction-choice-row");
    await row.waitFor();
    const labels = await row.getByRole("button").allTextContents();
    assert.equal(labels.length, 3);
    assert.match(labels[1], step === "answer" ? /拒绝/ : /沉默是今晚的康桥/);
    assert.match(labels[2], /取消回家/);
    const visible = await row.getByRole("button").evaluateAll(buttons => buttons.every(button => {
      const rect = button.getBoundingClientRect();
      return rect.left >= -1 && rect.right <= innerWidth + 1 && rect.top >= 0 && rect.bottom <= innerHeight + 1
        && rect.width > 0 && rect.height > 0 && button.scrollWidth <= button.clientWidth + 1;
    }) && document.documentElement.scrollWidth <= innerWidth + 1);
    assert.ok(visible, "choice cropped at " + width);
    const pending = await snapshot();
    assert.equal(pending.step, step);
    assert.equal(pending.returns, 0);
    assert.deepEqual(pending.relationship, [4, 0, 1500, 500]);
    return pending;
  }
  const answer = index => test("interaction-choice-" + index).click();
  async function goHome() {
    await test("excom-collapse").waitFor();
    if (!await test("date-return").isVisible()) await test("excom-collapse").click();
    await test("date-return").click();
    const prompt = test("prompt-menu");
    await prompt.locator(".prompt-menu__options button").first().click();
    await pick("answer");
    await test("interaction-stream").getByText(/要正视和幽香的感情吗/).first().waitFor();
  }
  async function checkResult(lover, affection, trust, stage, accepted) {
    const settled = await snapshot();
    assert.equal(settled.error, null);
    assert.equal(settled.step, "done");
    assert.equal(settled.returns, 1);
    assert.equal(settled.lover, lover);
    assert.deepEqual(settled.relationship, [stage, accepted, affection, trust]);
    dates.push({ lover, relationship: settled.relationship, returns: settled.returns });
  }
  async function restore(expected) {
    // No save button on an open dialogue. Use the same save action as the slot menu,
    // destroy the JS context, then load via the actual title and morning screens.
    assert.ok(await page.evaluate(async () =>
      (await import("/app/state/game-state-store.ts")).useGameStateStore.getState().save("browser-player", 1)));
    await page.reload();
    await title();
    await test("title-continue").click();
    await test("title-load-slot-1").click();
    await page.locator('[data-testid="morning-menu-command"][data-command-code="100"]').click();
    assert.deepEqual(await pick("refusal"), expected);
  }
  async function chat(ai, daysApart) {
    await seed(ai, { daysApart, talk: true });
    const before = await snapshot();
    const count = daysApart ? 1 : 5;
    const stages = [before.relationship[0]];
    for (let i = 1; i <= count; i++) {
      await page.locator('[data-testid="action-button"][data-command-no="300"]').click();
      await page.waitForFunction(async index => {
        const { state } = (await import("/app/state/game-state-store.ts")).useGameStateStore.getState();
        return state.eventLog.filter(e => e.kind === "COMMAND_ISSUED" && e.commandNo === 300).length === index;
      }, i);
      await readDialogue();
      const after = await snapshot();
      assert.equal(after.error, null);
      assert.equal(after.talks, i);
      assert.equal(after.time, before.time + i * 10);
      const increase = ai || daysApart >= 7 ? 0 : 5 * i;
      assert.equal(after.relationship[0], before.relationship[0] + increase);
      stages.push(after.relationship[0]);
      if (ai) assert.equal(after.clock, before.clock);
      else assert.ok(after.clock > 0);
      const stream = test("interaction-stream");
      if (daysApart === 7) await stream.getByText(/是幽香啊，好久不见/).first().waitFor();
      else assert.doesNotMatch(await stream.innerText(), /是幽香啊，好久不见/);
      if (i === count) await screenshot("talk-" + (daysApart || "five") + (ai ? "-ai" : ""));
      for (let n = 0; n < 6 && await test("interaction-stream").isVisible(); n++) {
        await readDialogue();
        if (n > 0) {
          assert.notEqual((await stream.innerText()).trim(), "幽香", "incomplete reaction");
          if (i === 1 && !daysApart && !ai) await screenshot("counter");
        }
        await test("interaction-exit-button").click();
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      }
    }
    chats.push({ ai, daysApart, count, stages });
    console.log(width, "COM300 passed", { ai, daysApart, count });
  }
  async function afterDuel() {
    await seed(false, { duel: true });
    await page.locator('[data-testid="action-button"][data-command-no="480"]').click();
    await readDialogue();
    const answers = test("interaction-choice-row").getByRole("button");
    await answers.first().waitFor();
    assert.equal(await answers.count(), 4);
    const disabled = await answers.evaluateAll(list => list.map(button => button.disabled));
    assert.deepEqual(disabled, [false, false, false, true]);
    await checkFocus();
    await screenshot("defeat");
    const waiting = await snapshot();
    assert.equal(waiting.duels, 1);
    assert.equal(waiting.privateScene[0], 0);
    await page.keyboard.press("4");
    await page.keyboard.press("Escape");
    assert.deepEqual(await snapshot(), waiting);
    assert.ok(await answers.last().isVisible());
    await answer(1);
    const after = await snapshot();
    assert.equal(after.duels, 1);
    assert.equal(after.time, waiting.time);
    assert.equal(after.privateScene[0], 1);
    console.log(width, "defeat and disabled answer passed");
    return { disabled, duels: after.duels, stage: after.privateScene[0] };
  }
  async function nestedTalk() {
    await seed(false, { story: true });
    await page.locator('[data-testid="action-button"][data-command-no="300"]').click();
    await readDialogue();
    await test("interaction-choice-1").waitFor();
    await checkFocus();
    const waiting = await snapshot();
    await test("interaction-choice-1").dblclick();
    await readDialogue();
    await test("interaction-choice-2").waitFor();
    assert.deepEqual(await snapshot(), waiting);
    await checkFocus();
    await screenshot("nickname");
    await page.keyboard.press("1");
    const after = await snapshot();
    assert.equal(after.talks, 1);
    assert.equal(after.time, waiting.time);
    assert.deepEqual(after.privateScene, [20, 2]);
    assert.equal(after.relationship[0], 9);
    console.log(width, "nested ASK_M passed");
    return { talks: after.talks, stage: after.relationship[0], flags: after.privateScene };
  }
  async function checkDrawing(art, rows) {
    assert.equal(await art.count(), 1);
    assert.equal(await art.textContent(), rows.join("\n"));
    const selected = await art.evaluate(el => {
      const selection = document.getSelection();
      selection.selectAllChildren(el);
      const text = selection.toString();
      selection.removeAllRanges();
      return text;
    });
    assert.equal(selected, rows.join("\n"));
    await art.evaluate(el => el.scrollIntoView({ block: "center" }));
    const measure = await art.evaluate(el => ({
      rows: Math.round(el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight)),
      frame: el.parentElement.clientWidth, width: el.scrollWidth,
      height: el.offsetHeight, viewport: (el.closest(".scene-dialogue__transcript") ?? el.closest(".interaction-box__stream")).clientHeight,
      font: getComputedStyle(el).fontFamily, size: getComputedStyle(el).fontSize,
      overflow: document.documentElement.scrollWidth - innerWidth,
    }));
    assert.equal(measure.rows, rows.length);
    assert.match(measure.font, /monospace/);
    assert.ok(measure.width <= measure.frame + 1, "drawing wider than its frame");
    assert.ok(measure.height <= measure.viewport + 1, "drawing taller than the reader");
    assert.ok(measure.overflow <= 1);
    return measure;
  }
  async function teaStory(choice, ai) {
    await seed(ai, { tea: true });
    const before = await snapshot();
    await page.locator('[data-testid="action-button"][data-command-no="301"]').click();
    await readDialogue();
    const row = test("interaction-choice-row");
    await row.waitFor();
    assert.equal(await row.getByRole("button").count(), 2);
    await test("interaction-stream").getByText(/你要向幽香承认吗/).first().waitFor();
    await checkFocus();
    const waiting = await snapshot();
    assert.equal(waiting.teas, 1);
    assert.equal(waiting.time, before.time + 30);
    assert.deepEqual(waiting.teaFlags, [6, 14, 0, 0, 1]);
    if (!ai && choice === 0) await screenshot("tea");
    await answer(choice);
    await readDialogue();
    const after = await snapshot();
    assert.equal(after.error, null);
    assert.equal(after.teas, 1);
    assert.equal(after.time, waiting.time);
    const expected = choice === 0 ? [7, 15, 0, 1, 2] : [5, 13, -1, 0, 1];
    assert.deepEqual(after.teaFlags, ai ? waiting.teaFlags : expected);
    const stream = test("interaction-stream");
    await stream.getByText(choice ? /你硬着脖子向幽香否认/ : /不要把时停的能力用在错误的地方/).first().waitFor();
    const art = stream.locator("pre");
    const rows = (await art.textContent()).split("\n");
    assert.equal(rows.length, 22);
    assert.ok(rows.some(line => line.includes("二二二二二")));
    const measure = await checkDrawing(art, rows);
    await screenshot("tea-" + choice + (ai ? "-ai" : ""));
    console.log(width, "COM301", { choice, ai }, after.teaFlags);
    return { choice, ai, teas: after.teas, flags: after.teaFlags, ...measure };
  }
  async function flowerField(owner) {
    // Direct EVENT:1 dispatch isolates the long-text reader from encounter scheduling.
    await seed(false, { talk: true });
    const original = await page.evaluate(async owner => {
      const { useGameStateStore: game } = await import("/app/state/game-state-store.ts");
      const { enqueueDialogueRequests } = await import("/app/state/dialogue-session.ts");
      const { yuukaFlower } = await import("/scripts/yuuka-host-fixture.ts");
      const state = structuredClone(game.getState().state);
      const result = yuukaFlower(state);
      const transcript = result.lines.map(line => ({
        kind: "DIALOGUE_LINE", timestamp: Date.now(), charaNum: 68, text: line.text, form: line.form,
      }));
      game.setState({ state, ...enqueueDialogueRequests({ dialogueQueue: [] }, [{ owner, transcript }], () => {}, 10) });
      return { count: transcript.length, rows: transcript.filter(line => line.form === "PRINTL").map(line => line.text) };
    }, owner);
    assert.equal(original.count, 73);
    assert.equal(original.rows.length, 40);
    assert.ok(original.rows.some(row => row.search(/\S/) >= 20), "missing PRINTL indentation");
    const more = test("interaction-more-button");
    await more.waitFor();
    assert.match(await more.innerText(), /1\/34/);
    await test("interaction-skip-button").click();
    await test("interaction-exit-button").waitFor();
    const measure = await checkDrawing(test("interaction-stream").locator("pre"), original.rows);
    flowers.push({ owner, lines: original.count, ...measure });
    await screenshot("flower-" + owner);
    await test("interaction-exit-button").click();
    console.log(width, "EVENT:1", owner, measure);
  }
  try {
    await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 120000 });
    await title();
    console.log(width, "title ready");
    const wired = page.waitForEvent("console", { predicate: message => message.text().includes("chunked player kojo router wired"), timeout: 90000 });
    await seed(false);
    await wired;
    const before = await snapshot();
    await goHome();
    await screenshot("question");
    await checkFocus();
    await page.keyboard.press("Escape");
    assert.deepEqual(await snapshot(), before);
    await goHome();
    await answer(2);
    assert.deepEqual(await snapshot(), before);
    await goHome();
    await answer(0);
    await checkResult(68, 1500, 500, 5, 1);
    await readDialogue();
    await test("interaction-stream").getByText(/我想进一步下去/).first().waitFor();
    await screenshot("accepted");
    console.log(width, "cancel and accept passed");
    for (const choice of [0, 1]) {
      await seed(false);
      await goHome();
      await test("interaction-choice-1").dblclick();
      const waiting = await pick("refusal");
      if (choice === 1) {
        await restore(waiting);
        await screenshot("restored");
      }
      await answer(choice);
      await checkResult(0, choice ? 1700 : 1300, choice ? 600 : 400, 3, 0);
      await readDialogue();
      await test("interaction-stream").getByText(choice ? /我会等着的/ : /你这个混蛋/).first().waitFor();
      await screenshot("refusal-" + choice);
    }
    console.log(width, "both refusal paths and reload passed");
    await seed(true);
    await goHome();
    await answer(0);
    await checkResult(68, 1500, 500, 4, 0);
    await readDialogue();
    await test("interaction-stream").getByText(/我想进一步下去/).first().waitFor();
    console.log(width, "AI protection passed");
    const defeat = await afterDuel();
    const nickname = await nestedTalk();
    const teas = [];
    for (const ai of [false, true]) for (const choice of [0, 1]) teas.push(await teaStory(choice, ai));
    await flowerField("event");
    await flowerField("encounter");
    for (const ai of [false, true]) {
      for (const days of [0, 6, 7]) await chat(ai, days);
    }
    for (const [ai, met, daysApart] of [[false, false, 6], [false, false, 7], [true, false, 7], [true, true, 0]]) {
      await seed(ai, { met, daysApart });
      const block = page.locator('[data-testid="night-block"][data-chara="68"]');
      await test("night-block").first().waitFor();
      for (let i = 0; i < 300 && !await block.isVisible() && await test("night-more").isVisible(); i++) {
        await test("night-more").click();
      }
      await block.waitFor();
      assert.equal(await block.count(), 1);
      const lines = await block.innerText();
      assert.match(lines, /幽香的呢喃/);
      if (daysApart === 6) assert.match(lines, /最近胃口不佳/);
      if (daysApart === 7) assert.match(lines, /幽香裹着被子/);
      await block.scrollIntoViewIfNeeded();
      const night = await snapshot();
      assert.equal(night.error, null);
      assert.deepEqual(night.night, ai ? [0, false, 0, 1, 4] : [daysApart, true, 1, 1, 4]);
      nights.push({ ai, met, daysApart, flags: night.night });
      await screenshot("night" + (daysApart === 6 ? "-6" : daysApart === 7 && ai ? "-7" : "") + (ai ? "-ai" : ""));
    }
    console.log(width, "night reports passed");
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    assert.ok(["index", "shared", "68"].every(name => assets.has(name)));
    return { width, height, assets: [...assets], errors, requests, dates, defeat, nickname, teas, chats, nights, flowers };
  } catch (error) {
    await screenshot("failure").catch(() => {});
    console.error("Failed at", width, await snapshot().catch(() => null), errors.slice(0, 3), requests);
    console.error((await page.locator("body").innerText()).slice(-180));
    throw error;
  } finally {
    await context.close();
  }
}

const server = await createServer({
  mode: "player", logLevel: "error",
  server: { host: "127.0.0.1", port: 14796, strictPort: false, hmr: false, watch: null },
});
let browser;
try {
  await server.listen();
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  browser = await chromium.launch({
    headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === "win32" ? "msedge" : undefined),
    args: ["--disable-background-networking", "--disable-gpu"],
  });
  const results = [await verify(browser, origin, 1280, 800), await verify(browser, origin, 390, 844)];
  writeFileSync(join(output, "results.json"), JSON.stringify({ chunks: chunks ?? "live ERB", results }, null, 2));
} finally {
  await browser?.close();
  await server.close();
}
