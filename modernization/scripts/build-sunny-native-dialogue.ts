/** Build the K5 default-variant asset through the reusable indexed pipeline. */
import { buildNativeDialogueAsset } from "./build-native-dialogue.js";

buildNativeDialogueAsset({ charaNum: 5, variantCode: "", calleeName: "桑尼", assetName: "sunny" })
  .then((asset) => {
    console.log(`Sunny native asset: ${asset.sourceRouteCount} indexed routes, ${Object.keys(asset.byCom).length} COM + ${Object.keys(asset.byScom).length} SCOM dispatches`);
  })
  .catch((error) => { console.error(error); process.exitCode = 1; });
