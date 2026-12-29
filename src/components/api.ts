export type ApiError = { code: string; message: string; fields?: Record<string, string> };
export type ApiResult<T> = { data: T; error?: never } | { data?: never; error: ApiError };

/** Calls the app's own API. Never throws: a lost connection is an error like any other. */
export async function send<T>(method: "POST" | "PUT", path: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`/api${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    const json = response.status === 204 ? {} : await response.json();
    return response.ok ? { data: json as T } : { error: json.error as ApiError };
  } catch {
    return { error: { code: "offline", message: "No answer from the clinic. Check your connection and try again." } };
  }
}
