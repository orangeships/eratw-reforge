/** Build the K70 (本居小鈴) native-dialogue asset through the reusable indexed pipeline. */
import { buildNativeDialogueAsset } from "./build-native-dialogue.js";

buildNativeDialogueAsset({ charaNum: 70, variantCode: "", calleeName: "小鈴", assetName: "kosuzu" })
  .then((asset) => {
    const com = Object.keys(asset.byCom).length;
    const scom = Object.keys(asset.byScom).length;
    const evt = Object.keys(asset.byEvent).length;
    const spev = Object.keys(asset.bySpEvent).length;
    const ctr = Object.keys(asset.byCounter).length;
    const palam = Object.keys(asset.byPalam).length;
    console.log(`Kosuzu native asset: ${asset.sourceRouteCount} indexed routes`);
    console.log(`  COM=${com} SCOM=${scom} EVENT=${evt} SPEVENT=${spev} COUNTER=${ctr} PALAM=${palam}`);
    console.log(`  hasEncounter=${!!asset.encounter} hasMark=${!!asset.mark}`);
  })
  .catch((error) => { console.error(error); process.exitCode = 1; });