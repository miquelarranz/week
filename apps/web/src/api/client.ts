import type {
  AccessToken,
  CreateAccessTokenInput,
  CreatedAccessToken,
  Quadrant,
  Space,
  Task,
  TaskStatus,
  UpdateTaskInput,
} from "@week/shared";
import createClient from "openapi-fetch";
import { API_URL } from "@/lib/api";
import type { paths } from "./schema";

/** A failed API call. `status` is 0 when the request never reached the server. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface WeekApi {
  /** The signed-in account, or null when there is no valid session. */
  session(): Promise<{ email: string; name?: string; timezone?: string } | null>;
  /** Saves the user's timezone (IANA name); rejects with ApiError 400 for an invalid one. */
  setTimezone(timezone: string): Promise<string>;
  logout(): Promise<void>;
  listTasks(): Promise<Task[]>;
  /**
   * `idempotencyKey` (a UUID) makes the call safe to retry: the same key and title return the same
   * task, a different title is rejected with ApiError 422.
   */
  createTask(
    input: { title: string; spaceId?: string },
    options?: { idempotencyKey?: string },
  ): Promise<Task>;
  updateTask(id: string, input: UpdateTaskInput): Promise<Task>;
  /** Sets a task's status. `expectedStatus` makes a stale edit fail with a 409. */
  setTaskStatus(id: string, status: TaskStatus, expectedStatus?: TaskStatus): Promise<Task>;
  /** Plans a task to a day (`YYYY-MM-DD`), or sends it back to the backlog with null. */
  setPlannedDate(id: string, plannedDate: string | null): Promise<Task>;
  /** The user's live spaces by position, and their default one (where new tasks go). */
  listSpaces(): Promise<{ spaces: Space[]; defaultSpaceId: string | null }>;
  /** Moves a task to another live space. Rejects with ApiError 404 when the task or space is gone. */
  setTaskSpace(id: string, spaceId: string): Promise<Task>;
  /** Moves a task to another Eisenhower quadrant. */
  setQuadrant(id: string, quadrant: Quadrant): Promise<Task>;
  /** Places a task between two neighbours of its column (null at an edge). */
  reorderTask(id: string, previousId: string | null, nextId: string | null): Promise<Task>;
  /** Rejects with ApiError 404 when the task does not exist. */
  deleteTask(id: string): Promise<void>;
  /** The archived tasks, most recently archived first. */
  listArchived(): Promise<Task[]>;
  /** Restores an archived task (back to Done). Rejects with ApiError 404 (gone) or 409 (not archived). */
  restoreTask(id: string): Promise<Task>;
  /** How many tasks the weekly rollover moved to the backlog that the user has not dismissed. */
  rolloverNotice(): Promise<number>;
  dismissRolloverNotice(): Promise<void>;
  /** The signed-in user's active (not revoked) access tokens, newest first. No secrets. */
  listTokens(): Promise<AccessToken[]>;
  /** Creates a token. The secret is in the response and is never available again. */
  createToken(input: CreateAccessTokenInput): Promise<CreatedAccessToken>;
  /** Revokes a token. Rejects with ApiError 404 when it does not exist (for example, already gone). */
  revokeToken(id: string): Promise<void>;
}

async function guard<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // A clear message for the online-only changes when the device has no connection.
    throw new ApiError(
      0,
      typeof navigator !== "undefined" && navigator.onLine === false
        ? "you're offline"
        : "could not reach the server",
    );
  }
}

function fail(status: number, body: unknown): never {
  const message =
    typeof body === "object" && body !== null && "message" in body
      ? String((body as { message: unknown }).message)
      : `request failed (${status})`;
  throw new ApiError(status, message);
}

/** The API client, typed from the generated OpenAPI schema (`pnpm --filter @week/web generate:api`). */
export function createApi(baseUrl = API_URL): WeekApi {
  const http = createClient<paths>({ baseUrl, credentials: "include" });
  return {
    session: () =>
      guard(async () => {
        const { data, error, response } = await http.GET("/auth/me");
        if (response.status === 401) return null;
        if (!data) return fail(response.status, error);
        return data;
      }),
    setTimezone: (timezone) =>
      guard(async () => {
        const { data, error, response } = await http.PATCH("/me", { body: { timezone } });
        if (!data) return fail(response.status, error);
        return data.timezone;
      }),
    logout: () =>
      guard(async () => {
        const { response } = await http.POST("/auth/logout");
        // 401: the session was already gone, which is what signing out wants.
        if (!response.ok && response.status !== 401) fail(response.status, null);
      }),
    listTasks: () =>
      guard(async () => {
        const { data, error, response } = await http.GET("/tasks");
        if (!data) return fail(response.status, error);
        return data.tasks as Task[];
      }),
    createTask: (input, options) =>
      guard(async () => {
        const { data, error, response } = await http.POST("/tasks", {
          body: input,
          params: { header: { "idempotency-key": options?.idempotencyKey } },
        });
        if (!data) return fail(response.status, error);
        return data as Task;
      }),
    listSpaces: () =>
      guard(async () => {
        const [spaces, me] = await Promise.all([http.GET("/spaces"), http.GET("/me")]);
        if (!spaces.data) return fail(spaces.response.status, spaces.error);
        // The default only decides where an unscoped add lands; without it the server still decides.
        return {
          spaces: spaces.data.spaces as Space[],
          defaultSpaceId: me.data?.defaultSpaceId ?? null,
        };
      }),
    setTaskSpace: (id, spaceId) =>
      guard(async () => {
        const { data, error, response } = await http.PUT("/tasks/{id}/space", {
          params: { path: { id } },
          body: { spaceId },
        });
        if (!data) return fail(response.status, error);
        return data as Task;
      }),
    setTaskStatus: (id, status, expectedStatus) =>
      guard(async () => {
        const { data, error, response } = await http.PATCH("/tasks/{id}/status", {
          params: { path: { id } },
          body: { status, expectedStatus },
        });
        if (!data) return fail(response.status, error);
        return data as Task;
      }),
    updateTask: (id, input) =>
      guard(async () => {
        const { data, error, response } = await http.PATCH("/tasks/{id}", {
          params: { path: { id } },
          body: input,
        });
        if (!data) return fail(response.status, error);
        return data as Task;
      }),
    setPlannedDate: (id, plannedDate) =>
      guard(async () => {
        const { data, error, response } = await http.PUT("/tasks/{id}/planned-date", {
          params: { path: { id } },
          body: { plannedDate },
        });
        if (!data) return fail(response.status, error);
        return data as Task;
      }),
    setQuadrant: (id, quadrant) =>
      guard(async () => {
        const { data, error, response } = await http.PUT("/tasks/{id}/quadrant", {
          params: { path: { id } },
          body: { quadrant },
        });
        if (!data) return fail(response.status, error);
        return data as Task;
      }),
    deleteTask: (id) =>
      guard(async () => {
        const { error, response } = await http.DELETE("/tasks/{id}", { params: { path: { id } } });
        if (!response.ok) return fail(response.status, error);
      }),
    reorderTask: (id, previousId, nextId) =>
      guard(async () => {
        const { data, error, response } = await http.PUT("/tasks/{id}/position", {
          params: { path: { id } },
          body: { previousId, nextId },
        });
        if (!data) return fail(response.status, error);
        return data as Task;
      }),
    listArchived: () =>
      guard(async () => {
        const { data, error, response } = await http.GET("/tasks/archived");
        if (!data) return fail(response.status, error);
        return data.tasks as Task[];
      }),
    restoreTask: (id) =>
      guard(async () => {
        const { data, error, response } = await http.POST("/tasks/{id}/restore", {
          params: { path: { id } },
        });
        if (!data) return fail(response.status, error);
        return data as Task;
      }),
    rolloverNotice: () =>
      guard(async () => {
        const { data, error, response } = await http.GET("/rollover/notice");
        if (!data) return fail(response.status, error);
        return data.moved;
      }),
    dismissRolloverNotice: () =>
      guard(async () => {
        const { error, response } = await http.DELETE("/rollover/notice");
        if (!response.ok) return fail(response.status, error);
      }),
    listTokens: () =>
      guard(async () => {
        const { data, error, response } = await http.GET("/tokens");
        if (!data) return fail(response.status, error);
        return (data.tokens as AccessToken[]).filter((token) => token.revokedAt === null);
      }),
    createToken: (input) =>
      guard(async () => {
        const { data, error, response } = await http.POST("/tokens", { body: input });
        if (!data) return fail(response.status, error);
        return data as CreatedAccessToken;
      }),
    revokeToken: (id) =>
      guard(async () => {
        const { error, response } = await http.DELETE("/tokens/{id}", {
          params: { path: { id } },
        });
        if (!response.ok) return fail(response.status, error);
      }),
  };
}
