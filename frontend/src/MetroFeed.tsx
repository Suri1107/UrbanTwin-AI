import { useEffect, useState, type ReactNode } from "react";
import type { Network } from "./metro";
import { bengaluruTime } from "./bengaluruTime";

type Feed = { network: Network | null; stale: boolean; updating: boolean };

export function MetroFeed({
  children,
}: {
  children: (network: Network) => ReactNode;
}) {
  const [feed, setFeed] = useState<Feed>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    let timer: number,
      polls = 0;
    async function load() {
      let delay = 3600000;
      try {
        const response = await fetch("/api/v1/city/metro", {
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(12000)]),
        });
        if (!response.ok) throw Error();
        const next: Feed = await response.json();
        if (ctrl.signal.aborted) return;
        if (next.updating && ++polls <= 15) delay = 2000;
        else {
          polls = 0;
          next.updating = false;
          if (next.stale) delay = 900000;
        }
        setFeed(next);
      } catch {
        if (ctrl.signal.aborted) return;
        setFeed((old) => ({
          network: old?.network ?? null,
          stale: true,
          updating: false,
        }));
        delay = 60000;
      }
      timer = window.setTimeout(load, delay);
    }
    void load();
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [attempt]);
  if (!feed || (!feed.network && feed.updating))
    return <span role="status">Loading Metro routes…</span>;
  if (!feed.network)
    return (
      <span role="status">
        Metro routes unavailable.{" "}
        <button
          onClick={() => {
            setFeed(undefined);
            retry((n) => n + 1);
          }}
        >
          Retry Metro
        </button>
      </span>
    );
  const n = feed.network;
  return (
    <>
      {children(n)}
      <small className="metro-source">
        {feed.stale && (
          <strong role="status">
            {feed.updating
              ? "Checking for updates · "
              : "Saved map · update unavailable · "}
          </strong>
        )}
        Scheduled network · Checked {bengaluruTime(n.checked_at)} ·{" "}
        <a
          href="https://github.com/reclaimchennai/India_GTFS/tree/main/karnataka/bengaluru"
          target="_blank"
          rel="noreferrer"
        >
          Reclaim City {n.version}
        </a>{" "}
        ·{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          © OpenStreetMap contributors
        </a>{" "}
        ·{" "}
        <a
          href="https://english.bmrc.co.in/schematic-route-map/"
          target="_blank"
          rel="noreferrer"
        >
          BMRCL map
        </a>
      </small>
    </>
  );
}
