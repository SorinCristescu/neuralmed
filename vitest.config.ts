import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` guards RSC-only modules in the app; in vitest (a
      // server-ish env) it must be inert.
      "server-only": fileURLToPath(
        new URL("./tests/server-only-stub.ts", import.meta.url),
      ),
    },
  },
  test: {
    // .tsx tests render components under jsdom via the per-file
    // @vitest-environment pragma (a11y: TASK-079 axe-core CI check).
    include: ["tests/unit/**/*.test.{ts,tsx}", "tests/a11y/**/*.test.tsx"],
    // Inert connection strings: the db clients validate these at import
    // time but postgres-js opens no socket until a query runs — unit tests
    // never touch a real database.
    env: {
      DATABASE_URL_TIER1: "postgresql://unit:unit@localhost:5432/unit",
      DATABASE_URL_TIER2: "postgresql://unit:unit@localhost:5432/unit",
      DATABASE_URL_AUDIT: "postgresql://unit:unit@localhost:5432/unit",
    },
  },
});
