/**
 * `CFLAG:現在位置` numeric room id → modern location string, for oracle replay.
 *
 * The id↔location bridge now lives in the RUNTIME (`runtime/world/room-id-
 * location.ts`) as a single source of truth in BOTH directions — the same
 * `setSlotLocation` helper the scheduler / move handlers use to keep
 * `slot.location` and `CFLAG[300]` in sync (the 2026-06-23 two-track fix).
 * The oracle just re-exports the forward direction it needs for seeding.
 *
 * WHY the seed needs it (the 431 泡澡 false-positive): a golden dump carries
 * the player's room only as the number `CFLAG[300]現在位置`, not as the modern
 * location string. `goldenToGameState` seeds `location` from this so location-
 * gated commands (bathCheck / kitchen-dining / place gates) don't silently
 * BLOCK on an empty location and get blamed on the handler.
 */

export { roomIdToLocation } from "../runtime/world/room-id-location.js";
