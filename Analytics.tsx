import React, { memo, useEffect, useState } from "react";

import { Globe2, ChartNoAxesCombined, Trophy } from "lucide-react";
import {
  bonus,
  clock,
  emojis,
  day,
  pageSize,
  type Press,
  type Snapshot,
  type Breaking,
} from "./shared";
const regions = new Intl.DisplayNames(["en"], { type: "region" });
export function countryName(code: string) {
  return code === "XX" ? "Unknown region" : regions.of(code);
}
export function flag(code: string) {
  const name = countryName(code);
  return (
    <img
      className="flag"
      src={"/flags/" + code.toLowerCase() + ".svg"}
      alt={name}
      title={name}
      onError={(e) => {
        e.currentTarget.onerror = null;
        e.currentTarget.hidden = true;
      }}
    />
  );
}
export const World = memo(function World({ state }: { state: Snapshot }) {
  const [selected, select] = useState("");
  const [world, setWorld] = useState<{
    viewBox: string;
    locations: { name: string; id: string; path: string }[];
  }>();
  const [mapError, setMapError] = useState(false);
  useEffect(() => {
    import("@svg-maps/world")
      .then((module) => setWorld(module.default))
      .catch(() => setMapError(true));
  }, []);
  if (!world)
    return (
      <section className="panel">
        <h2>Live world map</h2>
        <p>
          {mapError ? "Map unavailable. Reload to try again." : "Loading map…"}
        </p>
      </section>
    );
  const counts = new Map(state.top.map((row) => [row.country, row.resets]));
  const current = selected || state.country;
  return (
    <section className="panel globe">
      <h2>
        <Globe2 />
        Live world map
        <small>
          {(() => {
            const n = state.top.filter((row) => row.country !== "XX").length;
            return n + (n === 1 ? " country" : " countries");
          })()}
        </small>
      </h2>
      <svg
        viewBox={world.viewBox}
        aria-label="Countries by number of presses"
        onMouseLeave={() => select("")}
      >
        {world.locations.map(({ id, path, name }) => {
          const code = id.toUpperCase();
          const count = counts.get(code) || 0;
          const flash = state.country === code;
          const intensity = count
            ? 0.3 + 0.7 * Math.sqrt(count / state.top[0].resets)
            : 0;
          return (
            <path
              key={flash ? id + state.clicks : id}
              className={flash ? "flash" : ""}
              d={path}
              style={{
                fill: count
                  ? "rgba(229, 36, 27, " + intensity.toFixed(2) + ")"
                  : "var(--map-empty)",
              }}
              onMouseEnter={() => select(code)}
              onClick={() => select(code)}
            >
              <title>
                {name} · {count} {count === 1 ? "press" : "presses"}
              </title>
            </path>
          );
        })}
      </svg>
      <div className="mapKey">
        {current !== "XX" ? (
          <>
            {flag(current)}
            {countryName(current)} · {counts.get(current) || 0}{" "}
            {counts.get(current) === 1 ? "press" : "presses"}
          </>
        ) : (
          "Waiting for a mapped press"
        )}
      </div>
      <small>
        Map adapted from <a href="https://mapsvg.com/maps/world">MapSVG</a> via
        @svg-maps/world ·{" "}
        <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
      </small>
    </section>
  );
});
export function Hall({ hall }: { hall: Press[] }) {
  return (
    <section className="panel hall">
      <h2>
        <Trophy />
        Closest saves
      </h2>
      <p>Presses made with the least time left on the clock</p>
      {hall.length === 0 && <p>No heroes yet.</p>}
      {hall.map((event, i) => (
        <div className="row" key={event.sequence}>
          <em>{i + 1}</em>
          {flag(event.country)}
          {event.player}
          <b>{clock(Math.ceil(event.remaining / 1000))}</b>
        </div>
      ))}
    </section>
  );
}
export function Reactions({
  record,
  send,
}: {
  record: Breaking;
  send: (s: string) => void;
}) {
  const [dismissed, dismiss] = useState(false);
  const [voted, setVote] = useState<string | null>(() =>
    localStorage.getItem("button-vote")?.split(":")[0] ===
    String(record.sequence)
      ? localStorage.getItem("button-vote")!.split(":")[1]
      : null,
  );
  if (dismissed) return null;
  return (
    <aside className="popup" aria-live="polite">
      <button
        className="dismiss"
        onClick={() => dismiss(true)}
        aria-label="Dismiss record"
      >
        ×
      </button>
      <b>
        {flag(record.country)} {record.player} made the closest save yet!
      </b>
      <p>Only {clock(Math.ceil(record.remaining / 1000))} left on the clock.</p>
      <div>
        {emojis.map((emoji, i) => (
          <button
            key={emoji}
            disabled={voted !== null}
            aria-pressed={voted === String(i)}
            onClick={() => {
              send("react:" + record.sequence + ":" + i);
              localStorage.setItem("button-vote", record.sequence + ":" + i);
              setVote(String(i));
            }}
          >
            {emoji} {record.counts[i]}
          </button>
        ))}
      </div>
    </aside>
  );
}
export function Timeline({ state, time }: { state: Snapshot; time: number }) {
  const [boundaries, setBoundaries] = useState<number[]>([]);
  const [data, setData] = useState<Press[]>([]);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<number>();
  const before = boundaries.at(-1);
  const latest = state.recent[0];
  const pageKey = before ?? (latest?.sequence || 0);
  const lastFetched = data[0]?.sequence ?? 0;
  useEffect(() => {
    if (!pageKey) return;
    if (!before && latest && lastFetched >= latest.sequence) return;
    if (
      !before &&
      latest &&
      lastFetched &&
      latest.sequence === lastFetched + 1
    ) {
      setData((rows) => [latest, ...rows].slice(0, pageSize));
      return;
    }
    const controller = new AbortController();
    setError(false);
    fetch("/api/history" + (before ? "?before=" + before : ""), {
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((rows) => {
        if (!controller.signal.aborted) setData(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [before, retry, pageKey]);
  const events = before ? data.filter((e) => e.sequence < before) : data;
  const first = events.at(-1);
  const start = first ? first.stamp - first.duration : state.launch;
  const end = before && events.length ? events[0].stamp : time;
  const x = (stamp: number) =>
    Math.max(
      0,
      Math.min(1000, ((stamp - start) * 1000) / Math.max(1, end - start)),
    );
  // The clock drains steadily between presses, so the time left when a window
  // opens is the first press's time left plus the gap before it.
  const opening = first
    ? Math.min(day, first.remaining + first.duration)
    : Math.min(day, state.deadline - state.launch);
  const live = Math.max(0, Math.min(day, state.deadline - time));
  // Plot depth below a full 24-hour clock.
  const depth = Math.max(
    1000,
    day - opening,
    ...events.map((e) => day - e.remaining),
    before ? 0 : day - live,
  );
  const y = (left: number) => Math.min(160, ((day - left) * 160) / depth);
  const points = events
    .slice()
    .reverse()
    .map(
      (e) =>
        "L" +
        x(e.stamp) +
        " " +
        y(e.remaining) +
        "L" +
        x(e.stamp) +
        " " +
        y(Math.min(day, e.remaining + bonus)),
    )
    .join("");
  const chosen = events.find((e) => e.sequence === selected) ?? events[0];
  function change(next: number[]) {
    setBoundaries(next);
    setSelected(undefined);
    setData([]);
  }
  return (
    <section className="panel timeline">
      <h2>
        <ChartNoAxesCombined />
        Countdown history<small>{before ? "Archive" : "Live"}</small>
      </h2>
      <p>
        Time left on the clock. Each press tops it up by {bonus / 1000}{" "}
        seconds. Select a press to see who did it.
      </p>
      {error ? (
        <button onClick={() => setRetry((r) => r + 1)}>Retry history</button>
      ) : (
        <>
          <div className="plot">
            <div>
              <small>24:00:00</small>
              <small>
                {clock(Math.max(0, Math.ceil((day - depth) / 1000)))}
              </small>
            </div>
            <svg
              viewBox="0 -4 1000 168"
              preserveAspectRatio="none"
              role="img"
              aria-label="Time left on the clock over time"
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const stamp =
                  start +
                  ((end - start) * (e.clientX - rect.left)) / rect.width;
                if (events.length)
                  setSelected(
                    events.reduce((a, b) =>
                      Math.abs(a.stamp - stamp) < Math.abs(b.stamp - stamp)
                        ? a
                        : b,
                    ).sequence,
                  );
              }}
            >
              <path
                d={
                  "M0 " +
                  y(opening) +
                  points +
                  (before ? "" : "L1000 " + y(live))
                }
                fill="none"
                style={{ stroke: "var(--accent)" }}
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
              {chosen && (
                <line
                  x1={x(chosen.stamp)}
                  x2={x(chosen.stamp)}
                  y1={0}
                  y2={160}
                  stroke="currentColor"
                  className="cursor"
                  strokeDasharray="4 4"
                />
              )}
            </svg>
          </div>
          <div className="scale">
            {new Date(start).toLocaleString()}
            <small>{new Date(end).toLocaleString()}</small>
          </div>
          {chosen ? (
            <div className="detail">
              {flag(chosen.country)}
              <select
                aria-label="Inspect a press"
                value={chosen.sequence}
                onChange={(e) => setSelected(Number(e.target.value))}
              >
                {events.map((e) => (
                  <option key={e.sequence} value={e.sequence}>
                    {e.sequence} · {e.player}
                  </option>
                ))}
              </select>
              <span>
                {new Date(chosen.stamp).toLocaleString()} · saved at{" "}
                {clock(Math.ceil(chosen.remaining / 1000))}
              </span>
            </div>
          ) : (
            <p>{state.clicks ? "Loading presses…" : "No presses yet."}</p>
          )}
        </>
      )}
      <nav>
        <button
          disabled={!first || first.sequence === 1}
          onClick={() => first && change([...boundaries, first.sequence])}
        >
          Older
        </button>
        <button
          disabled={!before}
          onClick={() => change(boundaries.slice(0, -1))}
        >
          Newer
        </button>
        {before && <button onClick={() => change([])}>Live</button>}
      </nav>
    </section>
  );
}
