import { createTaskInputSchema } from "@week/shared";

/** The outcome of one attempt to create a task. */
export type PostResult =
  | { kind: "saved" }
  | { kind: "empty" }
  | { kind: "too-long" }
  | { kind: "rejected" }
  | { kind: "unauthorized" }
  | { kind: "network" }
  | { kind: "server" };

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export type PostTaskInput = {
  apiUrl: string;
  token: string;
  title: string;
  /** A UUID kept across retries of the same task, so a retry that did reach the server adds no second task. */
  idempotencyKey: string;
  fetch?: FetchLike;
  timeoutMs?: number;
};

/** Creates a backlog task with `POST /tasks`. Never throws, never includes the token in a result. */
export async function postTask(input: PostTaskInput): Promise<PostResult> {
  const body = createTaskInputSchema.safeParse({ title: input.title });
  if (!body.success) {
    const tooLong = input.title.trim() !== "";
    return { kind: tooLong ? "too-long" : "empty" };
  }
  const doFetch = input.fetch ?? fetch;
  try {
    const response = await doFetch(`${input.apiUrl}/tasks`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${input.token}`,
        "content-type": "application/json",
        "idempotency-key": input.idempotencyKey,
      },
      body: JSON.stringify({ title: body.data.title }),
      signal: AbortSignal.timeout(input.timeoutMs ?? 10_000),
    });
    if (response.status === 200 || response.status === 201) return { kind: "saved" };
    if (response.status === 401 || response.status === 403) return { kind: "unauthorized" };
    if (response.status === 400 || response.status === 413 || response.status === 422) {
      return { kind: "rejected" };
    }
    return { kind: "server" };
  } catch {
    return { kind: "network" };
  }
}
