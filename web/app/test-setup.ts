/**
 * Phase 4 — Vitest setup file.
 *
 * Loaded once per test file. Imports the @testing-library/jest-dom
 * matchers (`toBeInTheDocument`, `toHaveTextContent`, etc.) into
 * Vitest's `expect` so React component tests can use them.
 *
 * The setup file does NOT import React; per-test files do that
 * (so this setup is reusable for non-React tests too).
 */
import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
