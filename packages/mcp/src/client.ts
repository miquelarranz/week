import {
  settingsSchema,
  type Task,
  type TaskStatus,
  taskListSchema,
  taskSchema,
} from "@week/shared";

/** An error whose message is safe and useful to show to the model as a tool error. */
export class WeekApiError extends Error {}

export interface WeekClientOptions {
  baseUrl: string | undefined;
  token: string | undefined;
  fetch?: typeof fetch;
}

export class WeekClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: WeekClientOptions) {
    const token = options.token?.trim();
    if (!token) {
      throw new WeekApiError(
        "WEEK_API_TOKEN is not set. Create a personal access token and set it in the MCP server's environment.",
      );
    }
    const baseUrl = options.baseUrl?.trim();
    if (!baseUrl) {
      throw new WeekApiError("WEEK_API_URL is not set (for example http://localhost:3000).");
    }
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.token = token;
    this.fetchFn = options.fetch ?? fetch;
  }

  async addTask(input: { title: string; notes?: string }): Promise<Task> {
    return taskSchema.parse(await this.request("POST", "/tasks", input));
  }

  /** The backlog: tasks with no planned day that are not done. */
  async listBacklog(): Promise<Task[]> {
    const { tasks } = taskListSchema.parse(await this.request("GET", "/tasks"));
    return tasks.filter((task) => task.plannedDate === null && task.status !== "done");
  }

  /** The token owner's IANA timezone (`GET /me`). */
  async timezone(): Promise<string> {
    return settingsSchema.parse(await this.request("GET", "/me")).timezone;
  }

  /** Tasks planned for `date` (`YYYY-MM-DD`) that are not done. */
  async listDay(date: string): Promise<Task[]> {
    const { tasks } = taskListSchema.parse(await this.request("GET", "/tasks"));
    return tasks.filter((task) => task.plannedDate === date && task.status !== "done");
  }

  /** Plans a task onto a day (`PUT /tasks/{id}/planned-date`). */
  async planTask(id: string, plannedDate: string): Promise<Task> {
    return taskSchema.parse(
      await this.request("PUT", `/tasks/${encodeURIComponent(id)}/planned-date`, { plannedDate }),
    );
  }

  /** Sets a task's status (`PUT /tasks/{id}/status`). */
  async setStatus(id: string, status: TaskStatus): Promise<Task> {
    return taskSchema.parse(
      await this.request("PUT", `/tasks/${encodeURIComponent(id)}/status`, { status }),
    );
  }

  /** The archive, most recently archived first (`GET /tasks/archived`). */
  async listArchived(): Promise<Task[]> {
    return taskListSchema.parse(await this.request("GET", "/tasks/archived")).tasks;
  }

  /** Restores an archived task (`POST /tasks/{id}/restore`). */
  async restoreTask(id: string): Promise<Task> {
    return taskSchema.parse(await this.request("POST", `/tasks/${encodeURIComponent(id)}/restore`));
  }

  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${this.token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new WeekApiError(`Cannot reach the Week API at ${this.baseUrl}. Is it running?`);
    }
    const payload: unknown = await response.json().catch(() => undefined);
    if (response.ok) {
      if (payload === undefined) {
        throw new WeekApiError("The Week API returned an invalid response.");
      }
      return payload;
    }
    if (response.status === 401) {
      throw new WeekApiError(
        "The Week API rejected the token (missing, invalid or revoked). Create a new personal access token and update WEEK_API_TOKEN.",
      );
    }
    const message =
      typeof payload === "object" && payload !== null && "message" in payload
        ? String((payload as { message: unknown }).message)
        : response.statusText;
    throw new WeekApiError(`The Week API returned ${response.status}: ${message}`);
  }
}
