import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createTaskInputSchema, type Task } from "@week/shared";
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

  return server;
}
