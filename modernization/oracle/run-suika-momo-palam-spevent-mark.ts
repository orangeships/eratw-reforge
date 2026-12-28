/** Run the Suika K10/1 PALAM / SP_EVENT / MARK shared-host Oracle batch.
 * Reads cases from `suika-momo-palam-spevent-mark-plan.ts` and prints a
 * compact summary to stdout. Run with:
 *   npx tsx modernization/oracle/run-suika-momo-palam-spevent-mark.ts
 */
import { SUIKA_MOMO_PALAM_SPEVENT_MARK_CASES } from "./suika-momo-palam-spevent-mark-plan.js";
import { runKojoBatchOracle } from "./run-kojo-batch-oracle.js";

async function main(): Promise<void> {
  const summary = await runKojoBatchOracle(SUIKA_MOMO_PALAM_SPEVENT_MARK_CASES);
  console.log(`Oracle finished in ${summary.preparationMs.toFixed(0)}ms prep + ${summary.engineMs.toFixed(0)}ms engine`);
  for (const result of summary.results) {
    console.log(
      `  [${result.category} timing=${result.timing} variant=${result.variantCode}] ${result.id}` +
        ` → ${result.dispatcherReturn} lines=${result.lines.length}`,
    );
    if (result.lines.length > 0) {
      for (const line of result.lines) {
        console.log(`    | ${line}`);
      }
    }
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});