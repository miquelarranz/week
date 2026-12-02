import { sql } from "drizzle-orm";
import {
  check,
  date,
  doublePrecision,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

export const quadrantEnum = pgEnum("quadrant", ["do", "schedule", "delegate", "eliminate"]);
export const taskStatusEnum = pgEnum("task_status", ["todo", "in_progress", "done"]);

export const accessTokens = pgTable("access_tokens", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  /** SHA-256 of the token. The token itself is never stored. */
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey(),
  title: text("title").notNull(),
  notes: text("notes").notNull().default(""),
  quadrant: quadrantEnum("quadrant").notNull().default("do"),
  /** Real calendar date; null means backlog. */
  plannedDate: date("planned_date", { mode: "string" }),
  status: taskStatusEnum("status").notNull().default("todo"),
  position: doublePrecision("position").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One row (id 1): the last week the rollover ran, and the moved tasks not yet shown to the user. */
export const rolloverState = pgTable(
  "rollover_state",
  {
    id: smallint("id").primaryKey().default(1),
    /** Monday (Europe/Madrid) of the latest week whose rollover has run. */
    weekStart: date("week_start", { mode: "string" }).notNull(),
    pendingMoved: integer("pending_moved").notNull().default(0),
  },
  (table) => [check("rollover_state_single_row", sql`${table.id} = 1`)],
);
