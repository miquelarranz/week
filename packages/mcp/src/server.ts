import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { todayIn, weekOf } from "@week/core";
import {
  createTaskInputSchema,
  NOTES_MAX_LENGTH,
  plannedDateSchema,
  quadrantSchema,
  type Task,
  TITLE_MAX_LENGTH,
  taskStatusSchema,
} from "@week/shared";
import { z } from "zod";
import { WeekApiError, type WeekClient } from "./client";

function text(value: string, isError = false) {
  return { content: [{ type: "text" as const, text: value }], ...(isError ? { isError } : {}) };
}

function failure(err: unknown) {
  if (err instanceof WeekApiError) return text(err.message, true);
  return text("Unexpected error talking to the Week API.", true);
}

/** Space names by id, for list output. */
type SpaceNames = Map<string, string>;

const inSpace = (task: Task, names: SpaceNames) => {
  const name = names.get(task.spaceId);
  return name ? ` (space ${name})` : "";
};

function line(task: Task, names: SpaceNames): string {
  return `- ${task.title} (id ${task.id})${inSpace(task, names)}${task.notes ? `: ${task.notes}` : ""}`;
}

/** One compact line for the list tools: id, title, status, quadrant, day. */
function short(task: Task, names: SpaceNames): string {
  return `- ${task.id} ${task.title} [${task.status}, ${task.quadrant}${task.plannedDate ? `, ${task.plannedDate}` : ""}]${inSpace(task, names)}`;
}

const spaceArg = z
  .string()
  .trim()
  .min(1)
  .optional()
  .describe("Space name or id. Omit for all spaces. See list_spaces.");

/** Resolves the optional `space` argument and loads the names to print. */
async function scope(client: WeekClient, space: string | undefined) {
  const spaces = await client.listSpaces();
  const names: SpaceNames = new Map(spaces.map((s) => [s.id, s.name]));
  const spaceId = space === undefined ? undefined : (await client.resolveSpace(space)).id;
  return { names, spaceId };
}

export function createServer(client: WeekClient): McpServer {
  const server = new McpServer({ name: "week", version: "0.0.0" });

  server.registerTool(
    "add_task",
    {
      title: "Add task",
      description:
        "Add a task to the Week backlog. It can be planned onto a day later in the web app. Optional space (name or id); omitted means the default space.",
      inputSchema: {
        ...createTaskInputSchema.omit({ spaceId: true }).shape,
        space: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Space name or id. Omit for the default space. See list_spaces."),
      },
    },
    async (input) => {
      try {
        const task = await client.addTask(input);
        // A capture token cannot read spaces: the confirmation then omits the name.
        const name = await client
          .listSpaces()
          .then((spaces) => spaces.find((s) => s.id === task.spaceId)?.name)
          .catch(() => undefined);
        const where = name
          ? ` in space ${name}${input.space === undefined ? " (default)" : ""}`
          : "";
        return text(`Added to the backlog${where}: ${task.title} (id ${task.id})`);
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "list_backlog",
    {
      title: "List backlog",
      description:
        "List the tasks in the Week backlog (not planned onto a day, not done). Optional space (name or id); omitted means all spaces.",
      inputSchema: { space: spaceArg },
    },
    async ({ space }) => {
      try {
        const { names, spaceId } = await scope(client, space);
        const tasks = await client.listBacklog(spaceId);
        return text(
          tasks.length === 0
            ? "The backlog is empty."
            : tasks.map((t) => line(t, names)).join("\n"),
        );
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "plan_task",
    {
      title: "Plan task",
      description:
        "Plan a task onto a day. The date is a real calendar date (YYYY-MM-DD, in the user's timezone), not a weekday name, and cannot be in the past.",
      inputSchema: { id: z.string().uuid("id must be a UUID"), date: plannedDateSchema },
    },
    async ({ id, date }) => {
      try {
        const task = await client.planTask(id, date);
        return text(`Planned for ${date}: ${task.title} (id ${task.id})`);
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "list_today",
    {
      title: "List today",
      description:
        "List the tasks planned for today (in the user's timezone) that are not done. Optional space (name or id); omitted means all spaces.",
      inputSchema: { space: spaceArg },
    },
    async ({ space }) => {
      try {
        const { names, spaceId } = await scope(client, space);
        const tasks = await client.listDay(todayIn(new Date(), await client.timezone()), spaceId);
        return text(
          tasks.length === 0
            ? "Nothing is planned for today."
            : tasks.map((t) => line(t, names)).join("\n"),
        );
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "complete_task",
    {
      title: "Complete task",
      description: "Mark a task as done.",
      inputSchema: { id: z.string().uuid("id must be a UUID") },
    },
    async ({ id }) => {
      try {
        const task = await client.setStatus(id, "done");
        return text(`Completed: ${task.title} (id ${task.id})`);
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "list_archived",
    {
      title: "List archive",
      description:
        "List the archived tasks, most recently archived first. Optional space (name or id); omitted means all spaces.",
      inputSchema: { space: spaceArg },
    },
    async ({ space }) => {
      try {
        const { names, spaceId } = await scope(client, space);
        const tasks = await client.listArchived(spaceId);
        return text(
          tasks.length === 0
            ? "The archive is empty."
            : tasks.map((t) => line(t, names)).join("\n"),
        );
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "restore_task",
    {
      title: "Restore task",
      description:
        "Restore an archived task (it goes back to Done, not archived). Fails if the task is unknown or not archived.",
      inputSchema: { id: z.string().uuid("id must be a UUID") },
    },
    async ({ id }) => {
      try {
        const task = await client.restoreTask(id);
        return text(`Restored: ${task.title} (id ${task.id})`);
      } catch (err) {
        return failure(err);
      }
    },
  );

  const idSchema = z.string().uuid("id must be a UUID");

  server.registerTool(
    "change_quadrant",
    {
      title: "Change quadrant",
      description:
        "Move a task to an Eisenhower quadrant: do (urgent, important), schedule (important), delegate (urgent) or eliminate (neither).",
      inputSchema: { id: idSchema, quadrant: quadrantSchema },
    },
    async ({ id, quadrant }) => {
      try {
        const task = await client.changeQuadrant(id, quadrant);
        return text(`Moved to ${quadrant}: ${task.title} (id ${task.id})`);
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "edit_task",
    {
      title: "Edit task",
      description:
        "Change a task's title and/or notes. Send only what changes; at least one is required.",
      inputSchema: {
        id: idSchema,
        title: z.string().trim().min(1, "title must not be empty").max(TITLE_MAX_LENGTH).optional(),
        notes: z.string().max(NOTES_MAX_LENGTH).optional(),
      },
    },
    async ({ id, title, notes }) => {
      if (title === undefined && notes === undefined) {
        return text("Provide a title or notes to update.", true);
      }
      try {
        const task = await client.editTask(id, {
          ...(title === undefined ? {} : { title }),
          ...(notes === undefined ? {} : { notes }),
        });
        return text(`Updated: ${task.title} (id ${task.id})`);
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "set_status",
    {
      title: "Set status",
      description:
        "Set a task's status: todo (also reopens a done task), in_progress or done. Pass expectedStatus (the status you last saw) to refuse the change if the task has moved on.",
      inputSchema: {
        id: idSchema,
        status: taskStatusSchema,
        expectedStatus: taskStatusSchema.optional(),
      },
    },
    async ({ id, status, expectedStatus }) => {
      try {
        const task = await client.setStatus(id, status, expectedStatus);
        return text(`Status ${task.status}: ${task.title} (id ${task.id})`);
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "delete_task",
    {
      title: "Delete task",
      description:
        "DESTRUCTIVE: permanently delete a task. It cannot be undone and is not archived. Prefer set_status done to finish a task. Only use when the user clearly asked to delete.",
      inputSchema: { id: idSchema },
      annotations: { destructiveHint: true },
    },
    async ({ id }) => {
      try {
        await client.deleteTask(id);
        return text(`Deleted task ${id}.`);
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "reorder_task",
    {
      title: "Reorder task",
      description:
        "Place a task between two neighbours of its day or quadrant column. previousId is the task above it (null for the top), nextId the one below (null for the bottom).",
      inputSchema: { id: idSchema, previousId: idSchema.nullable(), nextId: idSchema.nullable() },
    },
    async ({ id, previousId, nextId }) => {
      try {
        const task = await client.reorderTask(id, { previousId, nextId });
        return text(`Reordered: ${task.title} (id ${task.id})`);
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "list_week",
    {
      title: "List week",
      description:
        "List the open tasks of the current week (Monday to Sunday, in the user's timezone), grouped by day. Optional space (name or id); omitted means all spaces.",
      inputSchema: { space: spaceArg },
    },
    async ({ space }) => {
      try {
        const { names, spaceId } = await scope(client, space);
        const days = weekOf(todayIn(new Date(), await client.timezone()));
        const tasks = (await client.listAll(spaceId)).filter((t) => t.status !== "done");
        const out = days.map((day) => {
          const own = tasks.filter((t) => t.plannedDate === day);
          return `${day}:${own.length === 0 ? " -" : `\n${own.map((t) => short(t, names)).join("\n")}`}`;
        });
        return text(out.join("\n"));
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "list_matrix",
    {
      title: "List matrix",
      description:
        "List the open tasks grouped by Eisenhower quadrant (do, schedule, delegate, eliminate). Optional space (name or id); omitted means all spaces.",
      inputSchema: { space: spaceArg },
    },
    async ({ space }) => {
      try {
        const { names, spaceId } = await scope(client, space);
        const tasks = (await client.listAll(spaceId)).filter((t) => t.status !== "done");
        const out = quadrantSchema.options.map((q) => {
          const own = tasks.filter((t) => t.quadrant === q);
          return `${q}:${own.length === 0 ? " -" : `\n${own.map((t) => short(t, names)).join("\n")}`}`;
        });
        return text(out.join("\n"));
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "list_spaces",
    {
      title: "List spaces",
      description:
        "List the user's live spaces (name, emoji, id), by position, and say which one is the default. Archived spaces are not listed.",
    },
    async () => {
      try {
        const [spaces, defaultId] = await Promise.all([
          client.listSpaces(),
          client.defaultSpaceId(),
        ]);
        if (spaces.length === 0) return text("There are no spaces.");
        return text(
          spaces
            .map(
              (s) =>
                `- ${s.emoji ? `${s.emoji} ` : ""}${s.name} (id ${s.id})${s.id === defaultId ? " [default]" : ""}`,
            )
            .join("\n"),
        );
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "move_to_space",
    {
      title: "Move to space",
      description: "Move a task to another live space (name or id). See list_spaces.",
      inputSchema: {
        id: idSchema,
        space: z.string().trim().min(1).describe("Space name or id."),
      },
    },
    async ({ id, space }) => {
      try {
        const target = await client.resolveSpace(space);
        const task = await client.moveToSpace(id, target.id);
        return text(`Moved to space ${target.name}: ${task.title} (id ${task.id})`);
      } catch (err) {
        return failure(err);
      }
    },
  );

  return server;
}
