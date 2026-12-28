/** Generate a recorder checklist from one source-backed native dialogue route. */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { collectKojoPredicateInventory, planKojoFixtureLeaves } from "../oracle/fixture-plan.js";
import type { GeneratedNativeDialogueAssets } from "../runtime/kojo/native-packs/generated-assets.js";

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));

async function main(): Promise<void> {
  const [assetName, commandNo] = process.argv.slice(2);
  if (!assetName || !commandNo || !/^\d+$/.test(commandNo)) {
    throw new Error("usage: build-kojo-trace-fixture-plan <asset-name> <command-no>");
  }

  const assetPath = resolve(root, "web/app/game", `${assetName}.native-dialogue.json`);
  const outputPath = resolve(root, "modernization/out", `${assetName}.com${commandNo}.trace-plan.json`);
  const assets = JSON.parse(await readFile(assetPath, "utf8")) as GeneratedNativeDialogueAssets;
  const node = assets.byCom[commandNo];
  if (!node) throw new Error(`${assetName} has no COM ${commandNo} route`);

  const plan = {
    assetName,
    commandNo: Number(commandNo),
    sourceRouteCount: assets.sourceRouteCount,
    evidence: "Source predicates and reachable AST leaves identify fixture state axes; real Emuera traces remain required to prove each selected branch.",
    predicates: collectKojoPredicateInventory(node),
    fixturePlan: planKojoFixtureLeaves(node),
  };
  await writeFile(outputPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
  console.log(`${outputPath}: ${plan.predicates.length} source-state predicate(s)`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
