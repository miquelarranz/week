import { date, doublePrecision, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const quadrantEnum = pgEnum("quadrant", ["do", "schedule", "delegate", "eliminate"]);
export const taskStatusEnum = pgEnum("task_status", ["todo", "in_progress", "done"]);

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
