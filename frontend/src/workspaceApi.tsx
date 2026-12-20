import { RefreshCw } from "lucide-react";
import { workspaceRequest } from "./workspaceRequest";
export type Metric = "temperature" | "pm25";
type Settings = { metric: Metric; days: number };
export type Profile = {
  display_name: string;
  settings: Settings;
  demo: boolean;
  admin: boolean;
};
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function request(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const timeout = AbortSignal.timeout(path === "users/me" ? 60000 : 12000);
  const response = await workspaceRequest(path, {
    method,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ApiError(
      response.status,
      typeof error.detail === "string"
        ? error.detail
        : "The workspace could not complete this request.",
    );
  }
  return response;
}
export async function api<T>(...args: Parameters<typeof request>): Promise<T> {
  return (await request(...args)).json();
}
export function message(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "Couldn’t reach the workspace. Try again.";
}

export function LoadingPanel({ label }: { label: string }) {
  return (
    <div className="loading-panel" role="status">
      <span>{label}</span>
      <div aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}

export function LoadError({
  error,
  retry,
}: {
  error: string;
  retry: () => void;
}) {
  return (
    <div className="load-error" role="alert">
      <p>{error}</p>
      <button onClick={retry}>
        <RefreshCw size={14} /> Retry
      </button>
    </div>
  );
}
