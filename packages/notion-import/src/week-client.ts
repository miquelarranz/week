import {
  type Quadrant,
  type Task,
  type TaskStatus,
  taskListSchema,
  taskSchema,
} from "@week/shared";

export class WeekApiError extends Error {}

export interface WeekOptions {
  baseUrl: string | undefined;
  token: string | undefined;
  fetch?: typeof fetch;
}

/** The few Week API calls the import needs. */
export class WeekClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: WeekOptions) {
    const token = options.token?.trim();
    if (!token) throw new WeekApiError("WEEK_API_TOKEN is not set.");
    const baseUrl = options.baseUrl?.trim();
    if (!baseUrl) {
      throw new WeekApiError("WEEK_API_URL is not set (for example http://localhost:3000).");
    }
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.token = token;
    this.fetchFn = options.fetch ?? fetch;
  }

  async listTasks(): Promise<Task[]> {
    return taskListSchema.parse(await this.request("GET", "/tasks")).tasks;
  }

  async addTask(input: { title: string; notes: string }): Promise<Task> {
    return taskSchema.parse(await this.request("POST", "/tasks", input));
  }

  async setQuadrant(id: string, quadrant: Quadrant): Promise<Task> {
    return taskSchema.parse(await this.request("PUT", `/tasks/${id}/quadrant`, { quadrant }));
  }

  async plan(id: string, plannedDate: string): Promise<Task> {
    return taskSchema.parse(
      await this.request("PUT", `/tasks/${id}/planned-date`, { plannedDate }),
    );
  }

  async setStatus(id: string, status: TaskStatus): Promise<Task> {
    return taskSchema.parse(await this.request("PUT", `/tasks/${id}/status`, { status }));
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
    if (response.ok && payload !== undefined) return payload;
    if (response.status === 401) {
      throw new WeekApiError("The Week API rejected the token. Check WEEK_API_TOKEN.");
    }
    const message =
      typeof payload === "object" && payload !== null && "message" in payload
        ? String((payload as { message: unknown }).message)
        : response.statusText;
    throw new WeekApiError(`The Week API returned ${response.status}: ${message}`);
  }
}
