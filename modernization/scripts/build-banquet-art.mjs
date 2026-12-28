import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { printPlate, WIDTH, HEIGHT, COLORS } from "../scenes/banquet/print.mjs";

const { PNG } = createRequire(new URL("../../web/package.json", import.meta.url))("pngjs");
const root = new URL("../scenes/banquet/", import.meta.url);
const entries = JSON.parse(readFileSync(new URL("manifest.json", root), "utf8"));
const check = process.argv.includes("--check");
const plates = new Set(), venues = new Set();

function pixels(url) {
  const { width, height, data } = PNG.sync.read(readFileSync(url));
  if (width !== WIDTH || height !== HEIGHT || data.some((c, i) => i % 4 === 3 && c !== 255)) {
    throw new Error(`Expected opaque ${WIDTH}×${HEIGHT} PNG: ${url}`);
  }
  return data;
}

for (const entry of entries) {
  const { plate, templateId, venue, horizon = 288 } = entry;
  const key = `${templateId}/${venue}`;
  if (!/^[a-z]+$/.test(plate) || plates.has(plate) || venues.has(key)
    || !Number.isInteger(horizon) || horizon < 0 || horizon > HEIGHT) {
    throw new Error(`Invalid or duplicate banquet plate: ${key} (${plate})`);
  }
  plates.add(plate);
  venues.add(key);
  const target = new URL(plate + ".png", root);
  const data = printPlate(pixels(new URL("source/" + plate + ".png", root)), entry);
  const colors = new Set(new Uint32Array(data.buffer, data.byteOffset, WIDTH * HEIGHT)).size;
  if (colors !== COLORS) throw new Error(`${plate}: expected ${COLORS} inks, got ${colors}`);
  if (!check) {
    writeFileSync(target, PNG.sync.write({ data, width: WIDTH, height: HEIGHT }, { colorType: 2 }));
  } else if (!pixels(target).equals(data)) {
    throw new Error(`Stale banquet artwork: ${plate}. Run pnpm run build-banquet-art.`);
  }
}
console.log(`${check ? "Verified" : "Built"} ${entries.length} banquet plates (${WIDTH}×${HEIGHT}, ${COLORS} inks)`);
