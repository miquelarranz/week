import { sql } from "drizzle-orm";
import {
  check,
  date,
  doublePrecision,
  index,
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

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    /** Always lower-cased (enforced by the check), so lookups by email are exact. */
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    /** IANA zone the user's days and weeks are in. */
    timezone: text("timezone").notNull().default("Europe/Madrid"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("users_email_lowercase", sql`${table.email} = lower(${table.email})`)],
);

export const accessTokens = pgTable(
  "access_tokens",
  {
    id: uuid("id").primaryKey(),
    name: text("name").notNull(),
    /** SHA-256 of the token. The token itself is never stored. */
    tokenHash: text("token_hash").notNull().unique(),
    /** `full` or `capture` (only POST /tasks). Existing rows are `full`. */
    scope: text("scope").notNull().default("full"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** Nullable until the backfill has run; a later migration makes it NOT NULL. */
    userId: uuid("user_id").references(() => users.id),
  },
  (table) => [
    index("access_tokens_user_id_idx").on(table.userId),
    check("access_tokens_scope_check", sql`${table.scope} in ('full', 'capture')`),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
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
    /** Nullable until the backfill has run; a later migration makes it NOT NULL. */
    userId: uuid("user_id").references(() => users.id),
  },
  (table) => [index("tasks_user_id_idx").on(table.userId)],
);

/**
 * Legacy single-row state from before tasks had owners. No longer read: `backfillOwner` copies it
 * into `user_rollover_state` for the owner. A later migration drops it.
 */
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

/** Per user: the last week the rollover ran, and the moved tasks not yet shown to them. */
export const userRolloverState = pgTable("user_rollover_state", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id),
  /** Monday (Europe/Madrid) of the latest week whose rollover has run for this user. */
  weekStart: date("week_start", { mode: "string" }).notNull(),
  pendingMoved: integer("pending_moved").notNull().default(0),
});
