export const sessionExpired = "urbantwin-session-expired";

// Only named interactions. Do not attach URLs, input values or user identifiers.
export function recordActivity(action: string) {
  void workspaceRequest("activity", {
    method: "POST",
    body: JSON.stringify({ action }),
    keepalive: true,
  }).catch(() => undefined);
}

export async function workspaceRequest(
  path: string,
  options: RequestInit = {},
) {
  const headers = new Headers(options.headers);
  if (options.method && options.method !== "GET") {
    if (!headers.has("Content-Type"))
      headers.set("Content-Type", "application/json");
    headers.set("X-UrbanTwin-Request", "workspace");
  }
  const response = await fetch("/api/v1/" + path, {
    ...options,
    headers,
    cache: "no-store",
    credentials: "same-origin",
  });
  if (
    response.status === 401 &&
    !path.startsWith("auth/") &&
    !options.signal?.aborted
  )
    window.dispatchEvent(new Event(sessionExpired));
  return response;
}
