// Explicit, offline browser check. Run after install:local-embedding, with Edge or CHROME_PATH.
// Only an isolated fixture bundle and the installed model are served. No game saves or provider.
import { build } from "vite";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../", import.meta.url));
const browser = [process.env.CHROME_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/chromium", "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find(path => path && existsSync(path));
if (!browser) throw Error("Set CHROME_PATH to an installed Chromium browser");
if (!existsSync(resolve(web, "embedding.local/version.txt"))) throw Error("Run pnpm run install:local-embedding first");

// Runs in the disposable browser profile. Report actual misses and extra hits, never assert quality by fiat.
async function check(encoder, archive, createRuntime) {
  const groups = [
    [
      ["那天大雨，我在桥头把红伞借给你了。", "借出去的那把雨具呢？", "还记得红伞吗？"],
      ["昨天你没来，我一个人等到天黑。", "上回我放你鸽子了，生气吗？", "你还记得等到天黑的事吗？"],
      ["下周是姐姐的生日，我想送她一条围巾。", "给家里人庆生的礼物挑好了吗？", "还记得围巾吗？"],
      ["我从图书馆借了两本关于草药的书。", "那几册讲药材的读完了吗？", "还记得图书馆吗？"],
      ["昨晚屋顶漏水，我们一起换了三块瓦片。", "之前修房子的地方还渗雨吗？", "还记得屋顶漏水吗？"],
      ["后天清晨在神社门口见，一起去赶集。", "咱俩约好去逛市集，在哪儿碰头？", "还记得赶集吗？"],
    ],
    [
      ["我的木屐掉进河里，只好赤着脚回来。", "当时你怎么没穿鞋就回家了？", "那双木屐呢？"],
      ["今早收到了母亲从故乡寄来的信，封口都没拆。", "老家的家书你打开看了吗？", "还记得那封信的封口吗？"],
      ["我在院子里埋了两坛梅酒，过年再挖出来。", "藏在地下的酒什么时候能喝？", "你还记得梅酒吗？"],
      ["昨天我把受伤的小猫送到医馆包扎了。", "那只受伤的动物现在好了吗？", "还记得医馆吗？"],
      ["输给你那局将棋，我不服。", "上次棋局分出胜负，你是不是不甘心？", "还记得将棋吗？"],
      ["我昨夜一直发烧，清晨才退。", "你的体温现在恢复正常了吗？", "还记得发烧吗？"],
    ],
  ];
  const controls = ["今晚的烛光晚餐如何？", "对方赢了比赛吗？", "你还记得我吗？", "昨晚下雪了吗？"];
  const start = performance.now();
  if (await encoder.embedLocalTexts(["冷启动"], "query") !== null) throw Error("A cold call waited for the model");
  if (!await encoder.warmLocalEmbedding()) throw Error("Worker warm-up failed");
  const warmMs = Math.round(performance.now() - start);
  const results = [];
  for (const samples of groups) {
    archive.clearMemoryArchiveCache();
    const runtime = createRuntime();
    runtime.settings.masterEnabled = true;
    runtime.memoryArchive = await archive.prepareMemoryRecords(runtime, samples.map(([text], i) => ({
      kind: "ai-dialogue", charaNum: 1, sourceId: "s" + i, sessionId: "s" + i,
      dayIndex: 1, tick: 1441 + i, location: "神社:境内", lines: [{ speaker: "character", text }],
    })));
    const local = archive.getLocalMemoryEncoder();
    if (!local) throw Error("Encoder not exposed to the archive");
    const scope = { encoder: local, dayIndex: 1, tick: 1500 };
    const docs = await local.encode(samples.map(([text]) => "角色：" + text));
    if (docs.length !== samples.length || docs.some(v => v.length !== 512 || Math.abs(Math.hypot(...v) - 1) > 0.001)) {
      throw Error("Invalid BGE document embeddings");
    }
    const rows = [];
    for (const [i, cue] of [...samples.map(s => s[1]), ...samples.map(s => s[2]), ...controls].entries()) {
      const kind = i < 6 ? "paraphrase" : i < 12 ? "literal" : "control";
      const expected = kind === "control" ? null : "s" + (i % samples.length);
      const read = opts => archive.retrieveCharacterMemories(runtime, 1, cue, 3, opts).map(hit => hit.sourceId);
      const lexical = read({ ...scope, encoder: undefined });
      const begin = performance.now();
      await archive.warmCharacterMemoryVectors(runtime, 1, cue, local, scope);
      const hybrid = read(scope);
      const ms = Math.round(performance.now() - begin);
      if (read({ ...scope, tick: 1440 }).length ||
          read({ ...scope, excludeSessionIds: new Set(samples.map((_, n) => "s" + n)) }).length ||
          archive.retrieveCharacterMemories(runtime, 2, cue, 3, scope).length) throw Error("Scope leak: " + cue);
      const [query] = await local.encode([cue], "query");
      const rawCosines = docs.map(doc => doc.reduce((sum, x, n) => sum + x * query[n], 0));
      const rawFirst = "s" + rawCosines.indexOf(Math.max(...rawCosines));
      rows.push({ kind, cue, expected, lexical, hybrid, ms, rawFirst, rawCosines: rawCosines.map(n => +n.toFixed(3)) });
    }
    function summary(kind) {
      const subset = rows.filter(r => r.kind === kind);
      return { count: subset.length,
        lexicalCorrect: subset.filter(r => (r.lexical[0] ?? null) === r.expected).length,
        hybridCorrect: subset.filter(r => (r.hybrid[0] ?? null) === r.expected).length,
        ...(kind === "control" ? {} : { rawFirstCorrect: subset.filter(r => r.rawFirst === r.expected).length }) };
    }
    results.push({ paraphrase: summary("paraphrase"), literal: summary("literal"), control: summary("control"), rows });
  }
  encoder.disposeLocalEmbedding();
  return { model: encoder.LOCAL_EMBEDDING_MODEL, warmMs, results };
}

const entry = resolve(web, "local-embedding-check.js").replaceAll("\\", "/");
const bundle = await build({
  root: web, base: "./", configFile: false, publicDir: false, logLevel: "error",
  build: { write: false, target: "es2022", rollupOptions: { input: entry, output: { entryFileNames: "check.js" } } },
  plugins: [{
    name: "isolated-memory-check",
    resolveId: id => id === entry ? id : null,
    load: id => id !== entry ? null : [
      'import * as encoder from "./app/ai/local-embedding.ts";',
      'import * as archive from "./app/ai/memory-archive.ts";',
      'import { createAgentRuntimeState } from "../modernization/runtime/agent/init.ts";',
      "const check = " + check.toString() + ";",
      'check(encoder, archive, createAgentRuntimeState).catch(error => ({ error: String(error) }))',
      '.then(report => fetch("./result", { method: "POST", body: JSON.stringify(report) }));',
    ].join("\n"),
  }],
});
const assets = new Map(bundle.output.map(item => ["/check/" + item.fileName, item.code ?? item.source]));
assets.set("/check/index.html", '<!doctype html><meta charset="utf-8"><script type="module" src="./check.js"></script>');
let done, fail;
const report = new Promise((resolve, reject) => { done = resolve; fail = reject; });
const server = createServer(async (req, res) => {
  try {
    const url = req.url;
    if (req.method === "POST" && url === "/check/result") {
      let data = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        data += chunk;
        if (data.length > 100_000) throw Error("Unexpected report size");
      }
      res.end();
      done(JSON.parse(data));
      return;
    }
    const file = /^\/check\/embedding\.local\/[a-zA-Z0-9][\w.-]*$/.test(url)
      ? await readFile(resolve(web, "embedding.local", basename(url))) : assets.get(url);
    if (!file) return res.writeHead(404).end();
    res.setHeader("Content-Type", url.endsWith(".html") ? "text/html" : url.endsWith(".js") || url.endsWith(".mjs")
      ? "text/javascript" : "application/octet-stream");
    res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'");
    res.end(file);
  } catch (error) {
    res.writeHead(500).end();
    fail(error);
  }
});

const profile = await mkdtemp(resolve(tmpdir(), "eratw-bge-check-"));
const timer = setTimeout(() => fail(Error("Embedding probe timed out")), 60_000);
let child;
try {
  await new Promise((ok, reject) => server.once("error", reject).listen(0, "127.0.0.1", ok));
  child = spawn(browser, [
    "--headless=new", "--disable-background-networking", "--no-first-run", "--disable-extensions",
    "--user-data-dir=" + profile, "http://127.0.0.1:" + server.address().port + "/check/index.html",
  ], { windowsHide: true, stdio: "ignore" });
  child.on("error", fail).on("exit", () => fail(Error("Browser exited before reporting")));
  const result = await report;
  if (result.error) throw Error(result.error);
  console.log(JSON.stringify(result, null, 2));
} finally {
  clearTimeout(timer);
  child?.kill();
  server.close();
  server.closeAllConnections();
  if (dirname(profile) === resolve(tmpdir()) && basename(profile).startsWith("eratw-bge-check-")) {
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
}

