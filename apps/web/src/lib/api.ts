/** Base URL of the API. Same-origin `/api` by default (Vite proxies it in dev). */
export const API_URL: string = import.meta.env.VITE_API_URL ?? "/api";

export class ApiUnreachableError extends Error {
  constructor() {
    super("API unreachable");
    this.name = "ApiUnreachableError";
  }
}

export async function checkApiHealth(signal?: AbortSignal): Promise<true> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/health`, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiUnreachableError();
  }
  if (!response.ok) throw new ApiUnreachableError();
  return true; // TanStack Query rejects undefined results
}
