import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { todayIn } from "@week/core";
import { createTaskInputSchema, plannedDateSchema, type Task } from "@week/shared";
import { z } from "zod";
import { WeekApiError, type WeekClient } from "./client";

function text(value: string, isError = false) {
  return { content: [{ type: "text" as const, text: value }], ...(isError ? { isError } : {}) };
}

function failure(err: unknown) {
  if (err instanceof WeekApiError) return text(err.message, true);
  return text("Unexpected error talking to the Week API.", true);
}

function line(task: Task): string {
  return `- ${task.title} (id ${task.id})${task.notes ? `: ${task.notes}` : ""}`;
}

export function createServer(client: WeekClient): McpServer {
  const server = new McpServer({ name: "week", version: "0.0.0" });

  server.registerTool(
    "add_task",
    {
      title: "Add task",
      description:
        "Add a task to the Week backlog. It can be planned onto a day later in the web app.",
      inputSchema: createTaskInputSchema.shape,
    },
    async (input) => {
      try {
        const task = await client.addTask(input);
        return text(`Added to the backlog: ${task.title} (id ${task.id})`);
      } catch (err) {
        return failure(err);
      }
    },
  );

  server.registerTool(
    "list_backlog",
    {
      title: "List backlog",
      description: "List the tasks in the Week backlog (not planned onto a day, not done).",
    },
    async () => {
      try {
        const tasks = await client.listBacklog();
        return text(tasks.length === 0 ? "The backlog is empty." : tasks.map(line).join("\n"));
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
      description: "List the tasks planned for today (in the user's timezone) that are not done.",
    },
    async () => {
      try {
        const tasks = await client.listDay(todayIn(new Date(), await client.timezone()));
        return text(
          tasks.length === 0 ? "Nothing is planned for today." : tasks.map(line).join("\n"),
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
      description: "List the archived tasks, most recently archived first.",
    },
    async () => {
      try {
        const tasks = await client.listArchived();
        return text(tasks.length === 0 ? "The archive is empty." : tasks.map(line).join("\n"));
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

  return server;
}
