// Explicit install only. Normal player/Tauri builds and the running game never contact a model host.
// --dist copies previously verified files offline. --from DIR installs from an offline mirror.
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = fileURLToPath(new URL("../", import.meta.url));
const installed = resolve(web, "embedding.local");
const model = "bge-small-zh-v1.5-q8-75c43b0-cls-v1";
const hub = "https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/75c43b069aac4d136ba6bc1122f995fedcfd2781";
const tokenizer = "https://cdn.jsdelivr.net/npm/@huggingface/tokenizers@0.3.0";
const ort = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist";
const notices = "https://raw.githubusercontent.com/microsoft/onnxruntime/v1.24.3";
const files = [
  ["model_quantized.onnx.bin", hub + "/onnx/model_quantized.onnx", "15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc"],
  ["tokenizer.json", hub + "/tokenizer.json", "48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26"],
  ["tokenizer_config.json", hub + "/tokenizer_config.json", "e6f3b96db926a37d4039995fbf5ad17de158dfb8f6343d607e4dbaad18d75f5a"],
  ["tokenizers.min.mjs", tokenizer + "/dist/tokenizers.min.mjs", "4878884d45fb48400e0cdb3c9ba1af906ea737260c7beda874aaae3b3490edd6"],
  ["ort.wasm.bundle.min.mjs", ort + "/ort.wasm.bundle.min.mjs", "9f716d6e3c4280dcced6f0fcb9814c1d7630de83d8177880a2ef445fe48ca913"],
  ["ort-wasm-simd-threaded.wasm.bin", ort + "/ort-wasm-simd-threaded.wasm", "be0e129949062ad50290ef94683fac8be5bb6156f709e030b7a5f1661a2f6c17"],
  ["tokenizers-LICENSE.txt", tokenizer + "/LICENSE", "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4"],
  ["BGE-LICENSE.txt", "https://raw.githubusercontent.com/FlagOpen/FlagEmbedding/c086741f5e117b7b8ce1745ea00b6c262f281a01/LICENSE", "587a673933425dbc36ec61268d3b954051b2d3ef3c9b322ede357976055ffdd5"],
  ["ORT-LICENSE.txt", notices + "/LICENSE", "2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c"],
  ["ThirdPartyNotices.txt", notices + "/ThirdPartyNotices.txt", "0e07b95f3a8d6230037707c5c4a2b554d12c4cb67369669ac255635528ffcee2"],
];

const args = process.argv.slice(2);
if (args[0] === "--if-enabled" && process.env.ERATW_INCLUDE_LOCAL_EMBEDDING !== "1") process.exit(0);
const copy = args[0] === "--dist" || args[0] === "--if-enabled";
const offline = args[0] === "--from" && args[1];
if (args.length && !(copy && args.length === 1) && !(offline && args.length === 2)) {
  throw Error("Usage: node scripts/install-local-embedding.mjs [--dist | --from DIR]");
}
if (copy && !(await stat(resolve(web, "dist/index.html"))).isFile()) throw Error("Build the player first");
const source = copy ? installed : offline;
const destination = copy ? resolve(web, "dist/embedding.local") : installed;
await mkdir(destination, { recursive: true });

async function download(url) {
  const result = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!result.ok) throw Error("HTTP " + result.status + " downloading " + url);
  return Buffer.from(await result.arrayBuffer());
}

for (const [file, url, hash] of files) {
  const target = resolve(destination, file);
  const existing = await readFile(target).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  const bytes = existing ?? (source ? await readFile(resolve(source, file)) : await download(url));
  if (createHash("sha256").update(bytes).digest("hex") !== hash) {
    throw Error("Unexpected SHA-256 for " + file + ". No files will be overwritten.");
  }
  if (!existing) await writeFile(target, bytes, { flag: "wx" });
  console.log("Verified", file, bytes.length);
}
// Write the readiness marker last. An interrupted installation stays disabled.
await writeFile(resolve(destination, "version.txt"), model + "\n");
console.log("Local Chinese embedding ready:", destination);

