/**
 * Build the source-backed native dialogue assets for the Hakurei Shrine
 * roster. Existing audited assets (K5 default and K10 variant 1) are kept by
 * their dedicated generators and deliberately omitted here to avoid changing
 * their reviewed source-text substitutions.
 */
import { buildNativeDialogueAsset, type NativeDialogueBuildTarget } from "./build-native-dialogue.js";

const TARGETS: readonly NativeDialogueBuildTarget[] = [
  { charaNum: 1, variantCode: "", calleeName: "灵梦", assetName: "hakurei-reimu" },
  { charaNum: 1, variantCode: "1", calleeName: "灵梦", assetName: "hakurei-reimu-variant-1" },
  { charaNum: 1, variantCode: "2", calleeName: "灵梦", assetName: "hakurei-reimu-variant-2" },
  { charaNum: 1, variantCode: "3", calleeName: "灵梦", assetName: "hakurei-reimu-variant-3" },
  { charaNum: 2, variantCode: "", calleeName: "留琴", assetName: "hakurei-rukoto" },
  { charaNum: 4, variantCode: "", calleeName: "魅魔", assetName: "mima" },
  { charaNum: 6, variantCode: "", calleeName: "露娜", assetName: "luna" },
  { charaNum: 7, variantCode: "", calleeName: "斯塔", assetName: "star" },
  { charaNum: 9, variantCode: "", calleeName: "梦美", assetName: "yumemi" },
  { charaNum: 10, variantCode: "", calleeName: "萃香", assetName: "suika" },
  { charaNum: 57, variantCode: "", calleeName: "心", assetName: "kokoro" },
  { charaNum: 71, variantCode: "", calleeName: "针妙丸", assetName: "shinmyoumaru" },
  { charaNum: 120, variantCode: "", calleeName: "阿吽", assetName: "aunn" },
  { charaNum: 120, variantCode: "1", calleeName: "阿吽", assetName: "aunn-overseas-source" },
  { charaNum: 159, variantCode: "", calleeName: "先代", assetName: "hakurei-former-reimu" },
];

async function main(): Promise<void> {
  for (const target of TARGETS) {
    const asset = await buildNativeDialogueAsset(target);
    console.log(`${target.assetName}: ${asset.sourceRouteCount} indexed routes, ${Object.keys(asset.byCom).length} COM + ${Object.keys(asset.byScom).length} SCOM dispatches`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
