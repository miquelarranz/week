import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const quadrantEnum = pgEnum("quadrant", ["do", "schedule", "delegate", "eliminate"]);
export const taskStatusEnum = pgEnum("task_status", ["todo", "in_progress", "done"]);
export const taskEventEnum = pgEnum("task_event", [
  "planned",
  "unplanned",
  "rolled_over",
  "completed",
  "reopened",
  "deleted",
]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    /** Always lower-cased (enforced by the check), so lookups by email are exact. */
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    /** IANA zone the user's days and weeks are in. */
    timezone: text("timezone").notNull().default("Europe/Madrid"),
    /** Colour theme, follows the account across devices. */
    theme: text("theme").notNull().default("original"),
    /** The space new tasks go to; null means the first live space by position. */
    defaultSpaceId: uuid("default_space_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("users_email_lowercase", sql`${table.email} = lower(${table.email})`),
    check(
      "users_theme_check",
      sql`${table.theme} in ('original', 'paper', 'linen', 'slate', 'dune', 'fjord', 'bloom')`,
    ),
  ],
);

/**
 * A user's named bucket of tasks (ADR 0014). Names are unique per user; the cap on live spaces is
 * enforced by the space service. `(id, user_id)` is unique so tasks can point at it with a
 * composite key and never reference another user's space.
 */
export const spaces = pgTable(
  "spaces",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    name: text("name").notNull(),
    emoji: text("emoji"),
    accent: text("accent"),
    position: doublePrecision("position").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("spaces_user_name_idx").on(table.userId, table.name),
    uniqueIndex("spaces_id_user_idx").on(table.id, table.userId),
  ],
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
    /** Last authenticated request, written at most once a minute. Null if never used. */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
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
    /** When the task last became done (null while it is not). Restoring keeps it. */
    completedAt: timestamp("completed_at", { withTimezone: true }),
    /**
     * When the task was last restored from the archive (null if never, or reopened since). The
     * archive threshold counts from here when set, else from `completedAt`.
     */
    restoredAt: timestamp("restored_at", { withTimezone: true }),
    /** Set when archived (lazily after the threshold, or by hand); archived tasks leave every list. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    /** Client-generated `Idempotency-Key` of the request that created the task; null when none or expired. */
    idempotencyKey: uuid("idempotency_key"),
    /** SHA-256 of the creating request's body, to tell a retry from a reused key. */
    idempotencyHash: text("idempotency_hash"),
    /** When the key was stored; keys older than the retention period are cleared lazily. */
    idempotencyAt: timestamp("idempotency_at", { withTimezone: true }),
    /** Nullable until the backfill has run; a later migration makes it NOT NULL. */
    userId: uuid("user_id").references(() => users.id),
    /** The task's space. Always one of the owner's own (composite key with `user_id`). */
    spaceId: uuid("space_id").notNull(),
  },
  (table) => [
    index("tasks_user_id_idx").on(table.userId),
    index("tasks_space_id_idx").on(table.spaceId),
    foreignKey({
      name: "tasks_space_owner_fk",
      columns: [table.spaceId, table.userId],
      foreignColumns: [spaces.id, spaces.userId],
    }),
    uniqueIndex("tasks_user_idempotency_key_idx").on(table.userId, table.idempotencyKey),
  ],
);

/**
 * What the current row no longer says: one entry per change of plan or completion, and per
 * deletion (ADR 0017). Append-only, written in the same transaction as the change.
 */
export const taskHistory = pgTable(
  "task_history",
  {
    /** Also the order the entries were written in. */
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    /** No foreign key: entries outlive a deleted task. */
    taskId: uuid("task_id").notNull(),
    event: taskEventEnum("event").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * `planned`: the new day. `unplanned`, `rolled_over`: the day it had. `completed`, `reopened`,
     * `deleted`: the day it had then, if any.
     */
    plannedDate: date("planned_date", { mode: "string" }),
  },
  (table) => [index("task_history_user_occurred_idx").on(table.userId, table.occurredAt)],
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

/** An OAuth client registered through dynamic client registration (RFC 7591). Public clients only. */
export const oauthClients = pgTable("oauth_clients", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  /** JSON array of exact redirect URIs (https, or http on a loopback host). */
  redirectUris: text("redirect_uris").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Single-use authorization codes. Only the SHA-256 of the code is stored. */
export const oauthCodes = pgTable(
  "oauth_codes",
  {
    codeHash: text("code_hash").primaryKey(),
    /** The grant this code starts; its tokens are revoked together when the code is replayed. */
    grantId: uuid("grant_id").notNull(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => oauthClients.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    redirectUri: text("redirect_uri").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
  },
  (table) => [index("oauth_codes_expires_at_idx").on(table.expiresAt)],
);

/**
 * One row per access and refresh token pair issued to a grant (a user's approval of a client).
 * Refreshing marks the row's refresh token used and inserts the next pair in the same grant.
 * Only SHA-256 hashes of the tokens are stored.
 */
export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    id: uuid("id").primaryKey(),
    grantId: uuid("grant_id").notNull(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => oauthClients.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    accessHash: text("access_hash").notNull().unique(),
    accessExpiresAt: timestamp("access_expires_at", { withTimezone: true }).notNull(),
    refreshHash: text("refresh_hash").notNull().unique(),
    refreshExpiresAt: timestamp("refresh_expires_at", { withTimezone: true }).notNull(),
    refreshUsedAt: timestamp("refresh_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("oauth_tokens_user_id_idx").on(table.userId),
    index("oauth_tokens_grant_id_idx").on(table.grantId),
  ],
);
