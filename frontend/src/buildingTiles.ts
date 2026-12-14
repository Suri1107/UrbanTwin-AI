import { addProtocol, type RequestTransformFunction } from "maplibre-gl";

let worker: Worker | undefined;
let disabled = false;
let nextId = 0;
const pending = new Map<number, (data?: ArrayBuffer) => void>();

export function releaseBuildingWorker() {
  worker?.terminate();
  worker = undefined;
  for (const finish of pending.values()) finish();
}

function prepare(buffer: ArrayBuffer, path: string[], signal: AbortSignal) {
  signal.throwIfAborted();
  if (disabled || !buffer.byteLength) return buffer;
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const id = nextId++;
    function abort() {
      pending.delete(id);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
    pending.set(id, (data) => {
      pending.delete(id);
      signal.removeEventListener("abort", abort);
      resolve(data ?? buffer);
    });
    try {
      if (!worker) {
        worker = new Worker(
          new URL("./buildingTiles.worker.ts", import.meta.url),
          { type: "module" },
        );
        worker.onmessage = ({ data }) => pending.get(data.id)?.(data.data);
        worker.onerror = worker.onmessageerror = () => {
          disabled = true;
          releaseBuildingWorker();
        };
      }
      // Keep the original until the worker responds so a blocked worker
      // can fall back to the source tile without a second download.
      worker.postMessage({
        id,
        buffer,
        x: Number(path.at(-2)),
        y: parseInt(path.at(-1)!, 10),
      });
    } catch {
      disabled = true;
      releaseBuildingWorker();
    }
  });
}

addProtocol("cityfacade", async (params, controller) => {
  const url = params.url.slice("cityfacade://".length);
  const response = await fetch(url, { signal: controller.signal });
  if (!response.ok) throw new Error("Unable to load the building tile.");
  const bytes = await response.arrayBuffer();
  const path = new URL(url).pathname.split("/");
  return {
    data: await prepare(bytes, path, controller.signal),
    cacheControl: response.headers.get("Cache-Control"),
    expires: response.headers.get("Expires"),
  };
});

export const prepareBuildingTile: RequestTransformFunction = (url, type) => ({
  url:
    type === "Tile" && /\/14\/\d+\/\d+\.pbf(?:\?|$)/.test(url)
      ? "cityfacade://" + url
      : url,
});
