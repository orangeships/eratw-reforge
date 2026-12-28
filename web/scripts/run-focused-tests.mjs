import { spawn } from "node:child_process";

// pnpm on Windows can forward the separator itself; never let a literal `--`
// terminate Vitest option parsing and accidentally expand this into a full run.
const filters = process.argv.slice(2).filter((arg) => arg !== "--");
if (filters.length === 0) {
  console.error("test:focused requires one or more explicit test file or directory filters");
  process.exit(2);
}
console.log(`Focused tests: ${filters.join(" ")}`);

const child = spawn(
  process.execPath,
  [
    "node_modules/vitest/vitest.mjs",
    "run",
    ...filters,
    "--maxWorkers=2",
    "--minWorkers=1",
    "--reporter=dot",
  ],
  { stdio: "inherit" },
);

const exitCode = await new Promise((resolve, reject) => {
  child.once("error", reject);
  child.once("exit", (code) => resolve(code ?? 1));
});
process.exit(exitCode);
