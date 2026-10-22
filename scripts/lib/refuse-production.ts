// Side-effect guard for scripts that write TEST data. Import it FIRST in the
// script: ES modules evaluate in import order, so it throws before any
// database client module is loaded. src/lib/db/production-guard.ts says why.

import { refuseProductionDatabase } from "../../src/lib/db/production-guard";

const script = process.argv[1]?.split("/").pop() ?? "acest script";
try {
  refuseProductionDatabase(script);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
