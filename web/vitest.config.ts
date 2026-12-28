import { defineConfig } from "vitest/config";
import path from "node:path";

/** Same alias the kojo-studio Vite config exposes, so tests can import the
 *  pure source-structure layer without reaching into modernization/ by path. */
const KOJO_SOURCE = path.resolve(__dirname, "../modernization/importer/kojo-source/index.ts");

// Vitest config -- Phase 2.1 + Phase 4.
//
// Test files live in three trees:
//   0. modernization/oracle — protocol and trace tests (Node).
//   1. modernization/tests/unit — Node tests for the importer /
//      manifest / state pipelines. `environment: node` is fine.
//   2. web/app/**/*.{test.ts,test.tsx} — jsdom tests for the
//      React components (Phase 4+). They need a DOM to render
//      into and @testing-library/jest-dom matchers.
//
// `environmentMatchGlobs` switches per-glob, so the modernization
// tests stay on Node and the React tests get jsdom. The setup
// file pulls in jest-dom matchers.
export default defineConfig({
  resolve: {
    alias: { "#kojo-source": KOJO_SOURCE },
  },
  test: {
    include: [
      "../modernization/oracle/**/*.test.ts",
      "../modernization/tests/unit/**/*.{test.ts,test.mjs}",
      "app/**/*.{test.ts,test.tsx}",
    ],
    environment: "node",
    environmentMatchGlobs: [
      ["app/**/*.test.{ts,tsx}", "jsdom"],
    ],
    setupFiles: ["./app/test-setup.ts"],
    reporters: "default",
  },
});
