import { z } from "zod";

export const quadrantSchema = z.enum(["do", "schedule", "delegate", "eliminate"]);
export type Quadrant = z.infer<typeof quadrantSchema>;

export const taskStatusSchema = z.enum(["todo", "in_progress", "done"]);
export type TaskStatus = z.infer<typeof taskStatusSchema>;

export const TITLE_MAX_LENGTH = 200;
export const NOTES_MAX_LENGTH = 10_000;

/** A calendar day, `YYYY-MM-DD` (Europe/Madrid). Not a weekday name. */
export const plannedDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }, "not a real calendar date");

export const taskSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  notes: z.string(),
  quadrant: quadrantSchema,
  plannedDate: plannedDateSchema.nullable(),
  status: taskStatusSchema,
  /** The space the task lives in (ADR 0014). */
  spaceId: z.string().uuid(),
  position: z.number(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  /** When the task was archived; null for a live task. Archived tasks are only listed by `GET /tasks/archived`. */
  archivedAt: z.string().datetime().nullable(),
});
export type Task = z.infer<typeof taskSchema>;

export const createTaskInputSchema = z.object({
  title: z.string().trim().min(1, "title must not be empty").max(TITLE_MAX_LENGTH),
  notes: z.string().max(NOTES_MAX_LENGTH).default(""),
  /** One of the caller's live spaces; omitted means their default space. Not allowed for capture tokens. */
  spaceId: z.string().uuid().optional(),
  /** Plan the task to this day on creation; omitted means the backlog. Not allowed for capture tokens. */
  plannedDate: plannedDateSchema.optional(),
});
export type CreateTaskInput = z.input<typeof createTaskInputSchema>;

export const updateTaskStatusInputSchema = z.object({
  status: taskStatusSchema,
  /** The status the client last saw. When set and the task has moved on, the API answers 409. */
  expectedStatus: taskStatusSchema.optional(),
});
export type UpdateTaskStatusInput = z.input<typeof updateTaskStatusInputSchema>;

/** A partial edit. At least one field is required; omitted fields stay unchanged. */
export const updateTaskInputSchema = z
  .object({
    title: z.string().trim().min(1, "title must not be empty").max(TITLE_MAX_LENGTH).optional(),
    notes: z.string().max(NOTES_MAX_LENGTH).optional(),
  })
  .refine((value) => value.title !== undefined || value.notes !== undefined, {
    message: "provide a title or notes to update",
  });
export type UpdateTaskInput = z.input<typeof updateTaskInputSchema>;

/** Body of `PUT /tasks/{id}/planned-date`. `null` sends the task back to the backlog. */
export const setPlannedDateInputSchema = z.object({ plannedDate: plannedDateSchema.nullable() });
export type SetPlannedDateInput = z.infer<typeof setPlannedDateInputSchema>;

/** Body of `PUT /tasks/{id}/quadrant`. */
export const setQuadrantInputSchema = z.object({ quadrant: quadrantSchema });
export type SetQuadrantInput = z.infer<typeof setQuadrantInputSchema>;

/**
 * Body of `PUT /tasks/{id}/position`: the task now sits between `previousId` (above it, null at
 * the top) and `nextId` (below it, null at the bottom) in its column.
 */
export const reorderTaskInputSchema = z.object({
  previousId: z.string().uuid().nullable(),
  nextId: z.string().uuid().nullable(),
});
export type ReorderTaskInput = z.infer<typeof reorderTaskInputSchema>;

export const taskIdParamSchema = z.object({ id: z.string().uuid("id must be a UUID") });

export const taskListSchema = z.object({ tasks: z.array(taskSchema) });
export type TaskList = z.infer<typeof taskListSchema>;

/** How many tasks the weekly rollover moved to the backlog and the user has not seen yet. */
export const rolloverNoticeSchema = z.object({ moved: z.number().int().min(0) });
export type RolloverNotice = z.infer<typeof rolloverNoticeSchema>;

export const errorSchema = z.object({ error: z.string(), message: z.string() });
export type ApiError = z.infer<typeof errorSchema>;

export const healthSchema = z.object({ status: z.enum(["ok", "degraded"]), database: z.boolean() });
export type Health = z.infer<typeof healthSchema>;

export const statusSchema = z.object({ name: z.string(), health: z.string() });
export type ApiStatus = z.infer<typeof statusSchema>;
