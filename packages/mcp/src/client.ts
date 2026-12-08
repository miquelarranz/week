import {
  type Quadrant,
  type Space,
  settingsSchema,
  spaceListSchema,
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

  /** Creates a task. `space` (name or id) is resolved first; without it the API picks the default space. */
  async addTask(input: { title: string; notes?: string; space?: string }): Promise<Task> {
    const { space, ...rest } = input;
    const spaceId = space === undefined ? undefined : (await this.resolveSpace(space)).id;
    return taskSchema.parse(
      await this.request("POST", "/tasks", { ...rest, ...(spaceId ? { spaceId } : {}) }),
    );
  }

  /** The caller's live spaces, by position (`GET /spaces`). */
  async listSpaces(): Promise<Space[]> {
    return spaceListSchema.parse(await this.request("GET", "/spaces")).spaces;
  }

  /** Finds a live space by id or by name (case-insensitive). Unknown or archived: a clear error. */
  async resolveSpace(ref: string): Promise<Space> {
    const spaces = await this.listSpaces();
    const wanted = ref.trim().toLowerCase();
    const found =
      spaces.find((s) => s.id === ref.trim()) ??
      spaces.find((s) => s.name.toLowerCase() === wanted);
    if (!found) {
      const known = spaces.map((s) => s.name).join(", ");
      throw new WeekApiError(
        `No live space "${ref}" (an archived space does not count). Your spaces: ${known || "none"}. Use list_spaces.`,
      );
    }
    return found;
  }

  /** The id of the user's default space (`GET /me`), or null. */
  async defaultSpaceId(): Promise<string | null> {
    return settingsSchema.pick({ defaultSpaceId: true }).parse(await this.request("GET", "/me"))
      .defaultSpaceId;
  }

  /** Moves a task to a space (`PUT /tasks/{id}/space`). */
  async moveToSpace(id: string, spaceId: string): Promise<Task> {
    return taskSchema.parse(
      await this.request("PUT", `/tasks/${encodeURIComponent(id)}/space`, { spaceId }),
    );
  }

  /** The backlog: tasks with no planned day that are not done. */
  async listBacklog(spaceId?: string): Promise<Task[]> {
    const tasks = await this.fetchTasks(spaceId);
    return tasks.filter((task) => task.plannedDate === null && task.status !== "done");
  }

  /** The token owner's IANA timezone (`GET /me`). */
  async timezone(): Promise<string> {
    return settingsSchema.pick({ timezone: true }).parse(await this.request("GET", "/me")).timezone;
  }

  /** Tasks planned for `date` (`YYYY-MM-DD`) that are not done. */
  async listDay(date: string, spaceId?: string): Promise<Task[]> {
    const tasks = await this.fetchTasks(spaceId);
    return tasks.filter((task) => task.plannedDate === date && task.status !== "done");
  }

  /** Plans a task onto a day (`PUT /tasks/{id}/planned-date`). */
  async planTask(id: string, plannedDate: string): Promise<Task> {
    return taskSchema.parse(
      await this.request("PUT", `/tasks/${encodeURIComponent(id)}/planned-date`, { plannedDate }),
    );
  }

  /** Sets a task's status (`PATCH /tasks/{id}/status`). `expectedStatus` makes a stale call a 409. */
  async setStatus(id: string, status: TaskStatus, expectedStatus?: TaskStatus): Promise<Task> {
    return taskSchema.parse(
      await this.request("PATCH", `/tasks/${encodeURIComponent(id)}/status`, {
        status,
        ...(expectedStatus ? { expectedStatus } : {}),
      }),
    );
  }

  /** Moves a task to another quadrant (`PUT /tasks/{id}/quadrant`). */
  async changeQuadrant(id: string, quadrant: Quadrant): Promise<Task> {
    return taskSchema.parse(
      await this.request("PUT", `/tasks/${encodeURIComponent(id)}/quadrant`, { quadrant }),
    );
  }

  /** Edits title and/or notes (`PATCH /tasks/{id}`). */
  async editTask(id: string, input: { title?: string; notes?: string }): Promise<Task> {
    return taskSchema.parse(await this.request("PATCH", `/tasks/${encodeURIComponent(id)}`, input));
  }

  /** Deletes a task (`DELETE /tasks/{id}`, 204). */
  async deleteTask(id: string): Promise<void> {
    await this.request("DELETE", `/tasks/${encodeURIComponent(id)}`);
  }

  /** Places a task between two neighbours of its column (`PUT /tasks/{id}/position`). */
  async reorderTask(
    id: string,
    input: { previousId: string | null; nextId: string | null },
  ): Promise<Task> {
    return taskSchema.parse(
      await this.request("PUT", `/tasks/${encodeURIComponent(id)}/position`, input),
    );
  }

  /** Every live task, ordered by position (`GET /tasks`). */
  async listAll(spaceId?: string): Promise<Task[]> {
    const tasks = await this.fetchTasks(spaceId);
    return [...tasks].sort((a, b) => a.position - b.position);
  }

  /** The archive, most recently archived first (`GET /tasks/archived`). */
  async listArchived(spaceId?: string): Promise<Task[]> {
    const { tasks } = taskListSchema.parse(await this.request("GET", "/tasks/archived"));
    return spaceId === undefined ? tasks : tasks.filter((t) => t.spaceId === spaceId);
  }

  private async fetchTasks(spaceId?: string): Promise<Task[]> {
    const query = spaceId === undefined ? "" : `?space=${encodeURIComponent(spaceId)}`;
    return taskListSchema.parse(await this.request("GET", `/tasks${query}`)).tasks;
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
    if (response.status === 204) return null;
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
    if (response.status === 403) {
      throw new WeekApiError(
        "The Week API refused this call (403): this token cannot do it. A capture token can only add tasks; create a full token.",
      );
    }
    const message =
      typeof payload === "object" && payload !== null && "message" in payload
        ? String((payload as { message: unknown }).message)
        : response.statusText;
    throw new WeekApiError(`The Week API returned ${response.status}: ${message}`);
  }
}
