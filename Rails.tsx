import { Clock3, ExternalLink, Globe2, Megaphone, Timer, Trophy } from "lucide-react";
import { clock, type Snapshot } from "./shared";
import { Logo } from "./Sponsors";
import { countryName, flag } from "./Analytics";

// Side panels beside the button on wide screens. The full boards stay below.
function host(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
export function Rails({
  state,
  time,
  ended,
}: {
  state: Snapshot;
  time: number;
  ended: boolean;
}) {
  const live = state.sponsors.filter((s) => s.expires > time).slice(0, 4);
  const buy = (kind: "promote" | "buy-time") =>
    window.dispatchEvent(new Event(kind));
  return (
    <>
      <aside className="rail left" aria-label="Sponsors and closest saves">
        {(state.shop || live.length > 0) && (
          <section className="mini">
            <h2>
              <Megaphone /> Sponsors
            </h2>
            {live.length === 0 && <p>No sponsors yet. The top spot is open.</p>}
            {live.map((s, i) => (
              <a
                className="spot"
                key={s.id}
                href={s.url}
                target="_blank"
                rel="sponsored nofollow noopener noreferrer"
              >
                <span className="medal">
                  <Logo id={s.id} title={s.title} />
                  {i === 0 && <em>#1</em>}
                </span>
                <span>
                  <strong title={s.title}>{s.title}</strong>
                  <small>{host(s.url)}</small>
                </span>
                <ExternalLink />
              </a>
            ))}
            {state.shop && (
              <nav>
                <button onClick={() => buy("promote")}>
                  <Megaphone /> Promote
                </button>
                {!ended && (
                  <button onClick={() => buy("buy-time")}>
                    <Clock3 /> Buy time
                  </button>
                )}
              </nav>
            )}
          </section>
        )}
        <section className="mini">
          <h2>
            <Trophy /> Closest saves
          </h2>
          {state.hall.length === 0 && <p>No heroes yet.</p>}
          {state.hall.slice(0, 3).map((e, i) => (
            <div className="line" key={e.sequence}>
              <em>{i + 1}</em>
              {flag(e.country)}
              <span>{e.player}</span>
              <b>{clock(Math.ceil(e.remaining / 1000))}</b>
            </div>
          ))}
        </section>
      </aside>
      <aside className="rail right" aria-label="Top countries and recent presses">
        <section className="mini">
          <h2>
            <Globe2 /> Top countries
          </h2>
          {state.top.length === 0 && <p>Rankings start with the first press.</p>}
          {state.top.slice(0, 5).map(({ country, resets }, i) => (
            <div className="line" key={country}>
              <em>{i + 1}</em>
              {flag(country)}
              <span>{countryName(country)}</span>
              <b>{resets.toLocaleString("en-US")}</b>
            </div>
          ))}
        </section>
        <section className="mini">
          <h2>
            <Timer /> Recent presses
          </h2>
          {state.recent.length === 0 && <p>Waiting for the next press.</p>}
          {state.recent.slice(0, 5).map((item) => (
            <div className="line" key={item.sequence}>
              {flag(item.country)}
              <span>{item.player}</span>
              <small>
                {Math.max(0, Math.floor((time - item.stamp) / 1000))}s
              </small>
            </div>
          ))}
        </section>
      </aside>
    </>
  );
}
