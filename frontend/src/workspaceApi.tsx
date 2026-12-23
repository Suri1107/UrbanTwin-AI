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

function waitForRetry(delay: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, delay);
    const abort = () => {
      window.clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function request(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const wakingRequest =
    (path === "users/me" && method === "GET") ||
    (path.startsWith("auth/signin") && method === "POST");
  const timeout = AbortSignal.timeout(wakingRequest ? 70000 : 12000);
  const requestSignal = signal
    ? AbortSignal.any([signal, timeout, controller.signal])
    : AbortSignal.any([timeout, controller.signal]);
  const canRetry = wakingRequest;
  const delays = [0, 1000, 3000, 7000, 12000, 15000, 15000];
  let response: Response | undefined;
  try {
    for (const delay of delays) {
      if (delay) await waitForRetry(delay, requestSignal);
      try {
        response = await workspaceRequest(path, {
          method,
          signal: requestSignal,
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (error) {
        if (!canRetry || requestSignal.aborted || delay === delays.at(-1))
          throw error;
        continue;
      }
      if (
        !canRetry ||
        ![502, 503, 504].includes(response.status) ||
        delay === delays.at(-1)
      )
        break;
    }
  } finally {
    controller.abort();
  }
  if (!response) throw new Error("The workspace could not be reached.");
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ApiError(
      response.status,
      typeof error.detail === "string"
        ? error.detail
        : [502, 503, 504].includes(response.status) && wakingRequest
          ? "The hosted workspace is still waking up. Try again in about a minute."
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
