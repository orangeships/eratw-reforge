import { gunzipSync } from "node:zlib";
import { readEraHeader, readEraPayload } from "./era-save-reader.js";
import type { LegacySaveSnapshot } from "./types.js";

/** Synchronous Node entry point for offline conversion. */
export function parseEraSave(input: Uint8Array): LegacySaveSnapshot {
  const { compressed, payloadBytes } = readEraHeader(input);
  let payload: Uint8Array;
  try {
    payload = compressed ? gunzipSync(payloadBytes) : payloadBytes;
  } catch (error) {
    throw new Error(`Could not decompress ERAZIP payload: ${error instanceof Error ? error.message : String(error)}`);
  }
  return readEraPayload(payload, compressed);
}
