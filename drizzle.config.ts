import { defineConfig } from "drizzle-kit";

// Read-only inspection config for Drizzle Studio (`npm run db:studio`).
// Uses the admin/superuser connection so Studio shows every row across both
// schemas (RLS is bypassed for this role) — this is a god-view for looking at
// data, NOT how the app connects. Migrations remain SQL-first in db/migrations.
export default defineConfig({
  dialect: "postgresql",
  schema: ["./src/lib/db/tier1/schema.ts", "./src/lib/db/tier2/schema.ts"],
  dbCredentials: {
    url: process.env.DATABASE_URL_ADMIN!,
  },
});
