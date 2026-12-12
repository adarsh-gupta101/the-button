import React from "react";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Share2,
  Volume2,
  VolumeX,
  MousePointerClick,
  Timer,
  Hourglass,
  Fingerprint,
  Globe2,
  X,
  Copy,
  Check,
  Sun,
  Moon,
  Clock3,
} from "lucide-react";

import { bonus, clock, cooldown, day, forecast, type Snapshot } from "./shared";
import { Sponsors } from "./Sponsors";
import { Dial } from "./Dial";
import { Celebrate } from "./Celebrate";
import { Rails } from "./Rails";
import { forgetPass, getPass, savedPass } from "./captcha";
import {
  World,
  Hall,
  Timeline,
  Reactions,
  flag,
  countryName,
} from "./Analytics";
function visitorId() {
  let id = localStorage.getItem("button-visitor");
  if (!id) {
    id = crypto.randomUUID().replaceAll("-", "");
    localStorage.setItem("button-visitor", id);
  }
  return id;
}
export default function Home() {
  const [state, setState] = useState<Snapshot>();
  const [time, setTime] = useState(0);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [sound, setSound] = useState(true);
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);
  // Back from checkout: what was bought and whether it went through.
  const [paid, setPaid] = useState<{ kind: string; ok: boolean } | null>(null);
  // When this browser may press again (server time).
  const [readyAt, setReadyAt] = useState(0);
  // Set when someone presses during their cooldown.
  const [nag, setNag] = useState(false);
  // The shown time glides to the real one: down from 24 hours on load, and up
  // when presses add time.
  const tween = useRef({ from: day, start: 0, duration: 0 });
  const shownRef = useRef(day);
  const [, setFrame] = useState(0);
  // Floating "+10s" when time is added.
  const [pop, setPop] = useState({ key: 0, text: "" });
  // Light by default; index.html applies the saved choice before first paint.
  const [theme, setTheme] = useState(
    () => document.documentElement.dataset.theme || "light",
  );
  // Digital or analog countdown, remembered per browser.
  const [face, setFace] = useState(() =>
    localStorage.getItem("button-face") === "clock" ? "clock" : "digital",
  );
  function chooseFace(next: "digital" | "clock") {
    localStorage.setItem("button-face", next);
    setFace(next);
  }
  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("button-theme", next);
    setTheme(next);
  }
  const dialog = useRef<HTMLDialogElement>(null);
  // Turnstile human check, on when the server sends a site key.
  const siteKey = useRef<string>();
  const humanBox = useRef<HTMLDivElement>(null);
  // The server accepted our pass on this connection.
  const verified = useRef(false);
  // Press again once the server accepts the pass.
  const wantPress = useRef(false);
  const retries = useRef(0);
  function proveHuman() {
    if (!siteKey.current || !humanBox.current) return;
    getPass(siteKey.current, visitorId(), humanBox.current, (shown) =>
      // Cloudflare wants a tick: say so, or it looks stuck.
      setMessage(
        shown
          ? "Tick the box below to confirm you're human."
          : wantPress.current
            ? "Checking you're human… the first check can take a few seconds."
            : "",
      ),
    )
      .then((pass) => send("human:" + pass))
      .catch((error: Error) => {
        if (!wantPress.current) return;
        wantPress.current = false;
        setBusy(false);
        announce(error.message || "Couldn't confirm you're human. Try again.");
      });
  }
  const offset = useRef(0);
  const socket = useRef<WebSocket | null>(null);
  const previous = useRef(-1);
  const audio = useRef<AudioContext | null>(null);
  const clear = useRef(0);
  // Pop-up notes for time being added, newest last, a few at a time.
  type Toast = {
    id: number;
    badge: string;
    text: string;
    who?: string;
    country?: string;
    mine?: boolean;
  };
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const me = useRef("");
  function toast(note: Omit<Toast, "id">) {
    const id = ++toastId.current;
    setToasts((old) => [...old.slice(-2), { ...note, id }]);
    window.setTimeout(
      () => setToasts((old) => old.filter((t) => t.id !== id)),
      3500,
    );
  }
  function announce(text: string) {
    setMessage(text);
    window.clearTimeout(clear.current);
    clear.current = window.setTimeout(() => setMessage(""), 2400);
  }
  function clickSound() {
    try {
      const ctx = (audio.current ??= new AudioContext());
      void ctx.resume();
      for (const delay of [0, 0.12]) {
        const tone = ctx.createOscillator(),
          gain = ctx.createGain();
        const start = ctx.currentTime + delay;
        tone.frequency.setValueAtTime(delay ? 350 : 185, start);
        tone.frequency.exponentialRampToValueAtTime(45, start + 0.09);
        gain.gain.setValueAtTime(0.3, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
        tone.connect(gain).connect(ctx.destination);
        tone.start(start);
        tone.stop(start + 0.13);
      }
    } catch {}
  }

  // Start the human check as the page opens, before the game connects, so
  // it's usually finished by the first press.
  useEffect(() => {
    const key = document
      .querySelector<HTMLMetaElement>('meta[name="turnstile-site-key"]')
      ?.content;
    // The real key only works on the live domains.
    const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
    if (!key || local || savedPass() || !humanBox.current) return;
    siteKey.current ??= key;
    proveHuman();
  }, []);
  // Returning from Dodo checkout.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (!params.has("order")) return;
    window.history.replaceState(null, "", location.pathname);
    setPaid({
      kind: params.get("kind") ?? "sponsor",
      // Dodo adds status=succeeded; anything else means it didn't go through.
      ok: (params.get("status") ?? "succeeded") === "succeeded",
    });
  }, []);
  function send(message: string) {
    if (socket.current?.readyState === WebSocket.OPEN)
      socket.current.send(message);
  }
  function press() {
    if (socket.current?.readyState !== WebSocket.OPEN) return;
    // Still cooling down: say how long, and offer to buy time instead.
    if (wait > 0) {
      setNag(true);
      return;
    }
    setBusy(true);
    if (sound) clickSound();
    send("press");
  }
  useEffect(() => {
    let stopped = false;
    let reconnect = 0;
    let attempts = 0;
    let lastSeen = Date.now();
    function connect() {
      if (stopped || document.hidden) return;
      const ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/api/live",
        visitorId(),
      );
      socket.current = ws;
      lastSeen = Date.now();
      ws.onmessage = (e) => {
        if (socket.current !== ws) return;
        lastSeen = Date.now();
        if (e.data === "pong") return;
        const msg = JSON.parse(e.data);
        if (msg.type === "state" || msg.type === "init") {
          const next: Snapshot = msg.state;
          attempts = 0;
          if (msg.type === "init") {
            siteKey.current = msg.human;
            verified.current = false;
            if (msg.human) {
              // Reuse this session's pass, or get one now so the first press
              // doesn't wait.
              const saved = savedPass();
              if (saved) send("human:" + saved);
              else proveHuman();
            }
          }
          if (msg.personal?.name) me.current = msg.personal.name;
          const added = next.clicks - previous.current;
          // Our own press already got its note from the score message.
          if (msg.type === "state" && previous.current >= 0 && added > 0) {
            if (added > 1)
              toast({
                badge: "+" + (added * bonus) / 1000 + "s",
                text: added + " people just added time",
              });
            else if (next.player !== me.current)
              toast({
                badge: "+" + bonus / 1000 + "s",
                who: next.player,
                country: next.country,
                text: "added " + bonus / 1000 + " seconds",
              });
          }
          previous.current = next.clicks;
          offset.current = next.now - Date.now();
          setTime(next.now);
          setState((old) => ({
            ...next,
            personal: msg.personal ?? old?.personal,
          }));
          setOffline(false);
        } else if (msg.type === "boost") {
          toast({
            badge: "+" + msg.hours + "h",
            text:
              "A sponsor just bought " +
              msg.hours +
              (msg.hours === 1 ? " hour" : " hours") +
              " of time!",
          });
        } else if (msg.type === "watch") {
          setState((old) => (old ? { ...old, watching: msg.watching } : old));
        } else if (msg.type === "reaction") {
          setState((old) => {
            if (!old?.breaking || old.breaking.sequence !== msg.sequence)
              return old;
            const counts = [...old.breaking.counts];
            counts[msg.emoji]++;
            return { ...old, breaking: { ...old.breaking, counts } };
          });
        } else if (msg.type === "score") {
          setBusy(false);
          setReadyAt(Date.now() + offset.current + cooldown);
          setState((old) => (old ? { ...old, personal: msg.personal } : old));
          if (msg.personal?.name) me.current = msg.personal.name;
          toast({
            mine: true,
            badge: "+" + bonus / 1000 + "s",
            text: "You added " + bonus / 1000 + " seconds",
          });
        } else if (msg.type === "verify") {
          wantPress.current = true;
          setMessage("Checking you're human… the first check can take a few seconds.");
          const saved = savedPass();
          if (saved && !verified.current) send("human:" + saved);
          else {
            forgetPass();
            proveHuman();
          }
        } else if (msg.type === "human") {
          if (msg.ok) {
            verified.current = true;
            retries.current = 0;
            if (wantPress.current) {
              wantPress.current = false;
              setMessage("");
              send("press");
            }
          } else {
            verified.current = false;
            forgetPass();
            if (retries.current++ < 2) proveHuman();
            else if (wantPress.current) {
              wantPress.current = false;
              setBusy(false);
              announce("Couldn't confirm you're human. Refresh and try again.");
            }
          }
        } else if (msg.type === "skip") {
          setBusy(false);
          if (msg.wait) {
            setReadyAt(Date.now() + offset.current + msg.wait);
            setNag(true);
          }
        }
      };
      ws.onclose = () => {
        if (stopped || socket.current !== ws) return;
        socket.current = null;
        setOffline(true);
        setBusy(false);
        reconnect = window.setTimeout(
          connect,
          Math.min(15000, 750 * 2 ** attempts++),
        );
      };
    }
    function visibility() {
      clearTimeout(reconnect);
      if (document.hidden) {
        socket.current?.close();
        socket.current = null;
        setOffline(true);
        setBusy(false);
      } else if (!socket.current) connect();
    }
    connect();
    const ping = setInterval(() => {
      if (Date.now() - lastSeen > 55000) socket.current?.close();
      else send("ping");
    }, 20000);
    const ticker = setInterval(() => setTime(Date.now() + offset.current), 250);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stopped = true;
      clearInterval(ping);
      clearInterval(ticker);
      clearTimeout(reconnect);
      socket.current?.close();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  const deadline = state?.deadline;
  const lastDeadline = useRef<number>();
  const added = useRef(0);
  // Start the glide in the same render the new deadline arrives, from what was
  // on screen just before it.
  if (deadline !== undefined && deadline !== lastDeadline.current) {
    const before = lastDeadline.current;
    lastDeadline.current = deadline;
    added.current = before === undefined ? 0 : deadline - before;
    if (before === undefined || added.current >= 1000) {
      // Counting digits isn't motion, so this runs even with reduced motion on.
      tween.current = {
        from: shownRef.current,
        start: performance.now(),
        duration: before === undefined ? 2200 : 1100,
      };
    }
  }
  useEffect(() => {
    if (deadline === undefined) return;
    const gain = added.current;
    if (gain >= 1000)
      setPop((old) => ({
        key: old.key + 1,
        text:
          "+" +
          (gain >= 3600000
            ? Math.round(gain / 360000) / 10 + "h"
            : gain >= 60000
              ? Math.round(gain / 60000) + "m"
              : Math.round(gain / 1000) + "s"),
      }));
    let frame = 0;
    const step = () => {
      setFrame((n) => n + 1);
      if (performance.now() - tween.current.start < tween.current.duration)
        frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [deadline]);
  const remaining = state
    ? Math.max(0, Math.min(day, state.deadline - time))
    : day;
  const { from, start, duration } = tween.current;
  const progress =
    state && duration
      ? Math.min(1, (performance.now() - start) / duration)
      : state
        ? 1
        : 0;
  // Ease out; time added counts up more evenly so each second is visible.
  const ease =
    duration > 1500 ? 1 - (1 - progress) ** 3 : 1 - (1 - progress) ** 1.6;
  const shown =
    progress >= 1 ? remaining : from + (remaining - from) * ease;
  shownRef.current = shown;
  const wait = Math.max(0, Math.ceil((readyAt - time) / 1000));
  useEffect(() => {
    if (wait === 0) setNag(false);
  }, [wait]);
  const silence = state ? Math.max(0, time - state.started) : 0;
  const lowest = Math.min(state?.lowest ?? day, remaining);
  const ended = !!state && remaining === 0;
  const digits = clock(Math.ceil(shown / 1000)).split(":");
  const shift = state
    ? Math.max(0, Math.floor(time / 60000) - state.minute)
    : 0;
  const activity = Array.from(
    { length: 15 },
    (_, i) => state?.history[i + shift] ?? 0,
  );
  const peak = Math.max(1, ...activity);
  const total = activity.reduce((sum, n) => sum + n, 0);
  const shareText = state?.personal.presses
    ? "I’ve kept the internet’s clock alive " +
      state.personal.presses +
      " " +
      (state.personal.presses === 1 ? "time" : "times") +
      (state.personal.closest !== null
        ? ". Closest save: " +
          clock(Math.ceil(state.personal.closest / 1000)) +
          " left"
        : "") +
      ". Help keep it from hitting zero."
    : "Every press adds " +
      bonus / 1000 +
      " seconds. Can the internet keep this clock from hitting zero?";
  return (
    <main>
      <header>
        <strong>
          <img src="/favicon.svg" width="32" alt="" />
          The Button
        </strong>
        <nav>
          <button
            className="icon"
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={theme === "dark" ? "Light mode" : "Dark mode"}
            onClick={toggleTheme}
          >
            {theme === "dark" ? <Sun /> : <Moon />}
          </button>
          <button
            className="icon"
            aria-label={sound ? "Mute sound" : "Enable sound"}
            onClick={() => {
              if (!sound) clickSound();
              setSound(!sound);
            }}
          >
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          <button
            onClick={() => {
              setCopied(false);
              dialog.current?.showModal();
            }}
          >
            <Share2 /> Share
          </button>
        </nav>
      </header>
      {paid && (
        <Celebrate kind={paid.kind} ok={paid.ok} onClose={() => setPaid(null)} />
      )}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div className={"toast" + (t.mine ? " mine" : "")} key={t.id}>
            <b>{t.badge}</b>
            <span>
              {t.country && flag(t.country)} {t.who && <strong>{t.who}</strong>}{" "}
              {t.text}
            </span>
          </div>
        ))}
        {/* Pressed during the cooldown: a countdown, and time for sale. */}
        {nag && wait > 0 && !ended && (
          <div className="toast wait" role="status">
            <b>{wait}s</b>
            <span>
              <strong>Wait {wait}s</strong> to press again. One press every{" "}
              {cooldown / 1000} seconds.
            </span>
            {state?.shop && (
              <button
                className="buy-time"
                onClick={() => window.dispatchEvent(new Event("buy-time"))}
              >
                <Clock3 /> Buy an hour
              </button>
            )}
          </div>
        )}
      </div>
      <section className="game">
        {state && <Rails state={state} time={time} ended={ended} />}
        <div className="watch">
          <i className={offline ? "lost" : ""} />
          {offline
            ? "Reconnecting…"
            : state
              ? state.watching.toLocaleString("en-US") + " watching now"
              : "Connecting…"}
        </div>
        <div className="faces" role="group" aria-label="Countdown style">
          <button
            aria-pressed={face === "digital"}
            onClick={() => chooseFace("digital")}
          >
            <Timer /> Digital
          </button>
          <button
            aria-pressed={face === "clock"}
            onClick={() => chooseFace("clock")}
          >
            <Clock3 /> Clock
          </button>
        </div>
        <div className="readout">
          {pop.key > 0 && (
            <b className="pop" key={pop.key} aria-hidden="true">
              {pop.text}
            </b>
          )}
        {face === "clock" ? (
          <Dial remaining={shown} />
        ) : (
          <h1 aria-label={digits.join(":")} role="timer">
            {digits.map((digit, index) => (
              <React.Fragment key={index}>
                {index > 0 && <i className="sep" aria-hidden="true" />}
                <span className="unit">
                  <b>{digit}</b>
                  <small aria-hidden="true">
                    {["hours", "minutes", "seconds"][index]}
                  </small>
                </span>
              </React.Fragment>
            ))}
          </h1>
        )}
        </div>
        <div className="stage">
          <div className="radar" />
          {/* A hand-drawn nudge for people who haven't pressed yet. */}
          {state && !ended && !state.personal.presses && (
            <div className="nudge" aria-hidden="true">
              <span>Go on, press it!</span>
              <svg viewBox="0 0 120 100" fill="none">
                <path d="M104 8 C 108 48, 78 78, 18 84" />
                <path d="M32 72 L 16 84 L 33 95" />
              </svg>
            </div>
          )}
          <button
            className="base"
            draggable={false}
            onDragStart={(e) => e.preventDefault()}
            onContextMenu={(e) => e.preventDefault()}
            aria-label={"Add " + bonus / 1000 + " seconds to the global timer"}
            disabled={!state || busy || ended || offline}
            onClick={press}
          >
            <span className="rim">
              <span className="socket" />
            </span>
            <span className="cap">
              <span />
            </span>
          </button>
        </div>
        <div className="rules" aria-live="polite">
          <b>
            {ended
              ? "The clock hit zero."
              : message ||
                  "Every press adds " +
                    bonus / 1000 +
                    " seconds. The clock holds 24 hours at most."}
          </b>
          <div className="human-box" ref={humanBox} />
          <p>
            {ended
              ? "The internet stopped pressing in time."
              : "Nobody knows what happens at zero."}
          </p>
        </div>
      </section>
      <section className="stats">
        <article>
          <label>
            <MousePointerClick />
            Total clicks
          </label>
          <strong>{state?.clicks.toLocaleString("en-US") ?? "—"}</strong>
        </article>
        <article>
          <label>
            <Timer />
            Closest to zero
          </label>
          <strong>{clock(Math.ceil(lowest / 1000))}</strong>
        </article>
        <article>
          <label>
            <Hourglass />
            Longest silence
          </label>
          <strong>
            {clock(Math.floor(Math.max(state?.longest ?? 0, silence) / 1000))}
          </strong>
        </article>
        <article>
          <label>
            <Fingerprint />
            Last press
          </label>
          <strong className="person">
            {state?.player ? (
              <>
                <span title={countryName(state.country)}>
                  {flag(state.country)}
                </span>{" "}
                {state.player}
              </>
            ) : (
              "No presses yet"
            )}
          </strong>
        </article>
      </section>
      {state && (
        <>
          {(state.shop || state.sponsors.length > 0) && (
            <div className="insights single">
              <Sponsors
                sponsors={state.sponsors}
                time={time}
                ended={ended}
                shop={state.shop}
              />
            </div>
          )}
          <section className="panel probability">
            <div>
              <h2>At this pace, zero arrives in</h2>
              <details>
                <summary>How the estimate works</summary>
                <p>
                  The clock drains one second every second, and each press
                  adds {bonus / 1000}. Holding steady takes{" "}
                  {60000 / bonus} presses a minute. This projects the time
                  left at the press rate of the last 15 minutes. A burst of
                  traffic or a quiet hour changes it quickly.
                </p>
              </details>
            </div>
            <strong>
              {offline
                ? "Offline"
                : forecast(remaining, total, 15 * 60000)}
            </strong>
          </section>
          <div className="insights">
            <World state={state} />
            <Hall hall={state.hall} />
          </div>
          <Timeline state={state} time={time} />
          {state.breaking &&
            time - state.breaking.stamp < 60000 &&
            !offline && (
              <Reactions
                key={state.breaking.sequence}
                record={state.breaking}
                send={send}
              />
            )}
        </>
      )}
      <div className="insights">
        <section className="panel">
          <h2>
            <Activity />
            Global activity<small>15 min</small>
          </h2>
          <strong>
            {total.toLocaleString("en-US")} {total === 1 ? "press" : "presses"}
          </strong>
          <div className="chart" aria-label="Presses per minute">
            {activity.map((count, index) => {
              const title =
                (index === 14 ? "This minute" : 14 - index + " min ago") +
                " · " +
                count +
                (count === 1 ? " press" : " presses");
              return (
                <div
                  key={index}
                  tabIndex={0}
                  aria-label={title}
                  data-tip={title}
                >
                  <span
                    style={{
                      height: Math.max(3, (100 * count) / peak) + "%",
                      opacity: count ? 1 : 0.22,
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div className="scale">
            14 min ago <small>Now</small>
          </div>
        </section>
        <section className="panel">
          <h2>
            <Fingerprint />
            Your impact
            <small>
              {state && (
                <>
                  {flag(state.personal.country)} {state.personal.name}
                </>
              )}
            </small>
          </h2>
          <div className="row">
            Your presses<b>{state?.personal.presses ?? 0}</b>
          </div>
          <div className="row">
            Your closest save
            <b>
              {state?.personal.closest != null
                ? clock(Math.ceil(state.personal.closest / 1000)) + " left"
                : "—"}
            </b>
          </div>
          <button
            onClick={() => {
              setCopied(false);
              dialog.current?.showModal();
            }}
          >
            <Share2 />
            {state?.personal.presses ? "Share my stats" : "Challenge a friend"}
          </button>
        </section>
      </div>
      <div className="insights boards">
        <section className="panel countries">
          <h2>
            <Timer />
            Recent presses<small>Time left</small>
          </h2>
          {!state?.recent.length && <p>Waiting for the next press.</p>}
          {state?.recent.map((item) => (
            <div className="row" key={item.sequence}>
              <span title={countryName(item.country)}>
                {flag(item.country)}
              </span>
              {item.player}
              <small>
                {Math.max(0, Math.floor((time - item.stamp) / 1000))}s ago
              </small>
              <b>{clock(Math.ceil(item.remaining / 1000))}</b>
            </div>
          ))}
        </section>
        <section className="panel countries">
          <h2>
            <Globe2 />
            Top countries <small>Presses</small>
          </h2>
          {!state?.top.length && (
            <p>Country rankings appear after the first press.</p>
          )}
          {state?.top.slice(0, 10).map(({ country, resets }, index) => (
            <div className="row" key={country}>
              <small>{index + 1}</small>
              {flag(country)} {countryName(country)}
              <b>{resets.toLocaleString("en-US")}</b>
            </div>
          ))}
        </section>
      </div>
      <dialog ref={dialog}>
        <h2>
          Share The Button
          <button aria-label="Close" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </h2>
        <p>{shareText}</p>
        <input
          aria-label="Link"
          readOnly
          value={typeof window === "undefined" ? "" : window.location.origin}
          onFocus={(e) => e.target.select()}
        />
        <nav>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(
                  shareText + " " + location.origin,
                );
                setCopied(true);
              } catch {
                dialog.current?.querySelector("input")?.select();
              }
            }}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied" : "Copy post"}
          </button>
          <button
            onClick={() =>
              window.open(
                "https://twitter.com/intent/tweet?text=" +
                  encodeURIComponent(shareText + " " + location.origin),
                "_blank",
                "noopener",
              )
            }
          >
            Post on 𝕏
          </button>
        </nav>
      </dialog>
    </main>
  );
}
