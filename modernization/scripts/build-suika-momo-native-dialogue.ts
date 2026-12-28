/** Build the K10 MOMO custom-variant asset through the reusable indexed pipeline. */
import { buildNativeDialogueAsset } from "./build-native-dialogue.js";

buildNativeDialogueAsset({ charaNum: 10, variantCode: "1", calleeName: "萃香", assetName: "suika-momo" })
  .then((asset) => {
    console.log(`Suika MOMO native asset: ${asset.sourceRouteCount} indexed routes, ${Object.keys(asset.byCom).length} COM + ${Object.keys(asset.byScom).length} SCOM dispatches`);
  })
  .catch((error) => { console.error(error); process.exitCode = 1; });
