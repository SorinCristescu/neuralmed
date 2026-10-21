import "server-only";

import { and, type SQL } from "drizzle-orm";

import type { Conditions } from "@/features/workflows/conditions";
import {
  buildWhere,
  orderOf,
  rowToItem,
  selection,
  type DataSource,
} from "@/features/workflows/sources";
import type { Item } from "@/features/workflows/types";
import { db1 } from "@/lib/db/tier1/client";

/** Hard ceiling for one search, whatever the node asks for. */
export const MAX_ROWS = 5000;

export async function selectRows(
  source: DataSource,
  opts: { conditions: Conditions; sort?: { key: string; dir: "asc" | "desc" }; limit: number },
  now: Date,
): Promise<Item[]> {
  const where = [source.baseWhere, buildWhere(source, opts.conditions, now)].filter(
    (w): w is SQL => w !== undefined,
  );
  const rows = await db1
    .select(selection(source))
    .from(source.table)
    .where(where.length ? and(...where) : undefined)
    .orderBy(orderOf(source, opts.sort))
    .limit(Math.min(Math.max(1, opts.limit), MAX_ROWS));
  return rows.map((r) => rowToItem(r as Record<string, unknown>));
}
