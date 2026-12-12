import React, { useEffect, useRef, useState } from "react";
import { Megaphone, Clock3, X, ExternalLink } from "lucide-react";
import {
  checkOrder,
  dollars,
  hourPrice,
  maxSaveHours,
  minPrice,
  promoDays,
  saveHours,
  type Kind,
  type Sponsor,
} from "./shared";

// The sponsor's own site icon, or the first letter of the title if it has none.
export function Logo({ id, title }: { id: string; title: string }) {
  const [failed, setFailed] = useState(false);
  const letter = (title.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();
  return failed ? (
    <span className="logo letter" aria-hidden="true">
      {letter}
    </span>
  ) : (
    <img
      className="logo"
      src={"/api/logo/" + id}
      alt=""
      width={36}
      height={36}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function Buy({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const [form, setForm] = useState({
    kind,
    title: "",
    url: "",
    description: "",
    amount: String(minPrice / 100),
    code: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const cents = Math.round(Number(form.amount) * 100);
  const hours = saveHours(cents);
  const field =
    (name: keyof typeof form) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm({ ...form, [name]: e.target.value });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const order = checkOrder({ ...form, amount: cents });
    if (typeof order === "string") return setError(order);
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(order),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.url) throw Error(data.error || "Checkout failed.");
      location.href = data.url;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <form className="buy" onSubmit={submit}>
      <div className="choice" role="radiogroup" aria-label="What to buy">
        {(["sponsor", "save"] as const).map((k) => (
          <button
            type="button"
            key={k}
            role="radio"
            aria-checked={form.kind === k}
            onClick={() => setForm({ ...form, kind: k })}
          >
            {k === "sponsor" ? <Megaphone /> : <Clock3 />}
            {k === "sponsor" ? "Sponsor spot" : "Buy time"}
          </button>
        ))}
      </div>
      <p>
        {form.kind === "sponsor"
          ? "Your link and your site's logo on the sponsor board for " +
            promoDays +
            " days after approval. Ranked by amount paid; on a tie, whoever paid first ranks higher."
          : dollars(hourPrice) +
            " adds an hour to the clock the moment your payment clears (up to " +
            maxSaveHours +
            " hours, never past 24:00:00). Your link also joins the sponsor board."}
      </p>
      <label>
        Title
        <input
          required
          maxLength={60}
          value={form.title}
          onChange={field("title")}
        />
      </label>
      <label>
        Link
        <input
          required
          type="url"
          placeholder="https://"
          maxLength={200}
          value={form.url}
          onChange={field("url")}
        />
      </label>
      <label>
        Short description <small>{form.description.length}/140</small>
        <textarea
          maxLength={140}
          rows={2}
          value={form.description}
          onChange={field("description")}
        />
      </label>
      <div className="pair">
        <label>
          Amount (USD)
          <input
            required
            type="number"
            inputMode="numeric"
            min={minPrice / 100}
            step="1"
            value={form.amount}
            onChange={field("amount")}
          />
        </label>
        <label>
          Discount code <small>optional</small>
          <input
            maxLength={40}
            autoCapitalize="characters"
            spellCheck={false}
            value={form.code}
            onChange={(e) =>
              setForm({ ...form, code: e.target.value.toUpperCase() })
            }
          />
        </label>
      </div>
      <p>
        Minimum {dollars(minPrice)}, whole dollars.
        {form.code &&
          " Your code is applied at checkout. Your rank is based on what you pay after the discount" +
            (form.kind === "save"
              ? "; your hours still count the full " +
                (cents > 0 ? dollars(cents) : "amount")
              : "") +
            "."}
      </p>
      {form.kind === "save" && (
        <p>
          {hours >= 1
            ? "Adds " + hours + (hours === 1 ? " hour." : " hours.")
            : "Minimum " + dollars(hourPrice) + " for one hour."}
          {cents >= hourPrice * (maxSaveHours + 1) &&
            " Anything above " +
              dollars(hourPrice * maxSaveHours) +
              " only raises your rank."}
        </p>
      )}
      {error && <p className="error">{error}</p>}
      <nav>
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button className="primary" disabled={busy}>
          {busy
            ? "Opening checkout…"
            : form.code
              ? "Apply code and continue"
              : "Pay " + (cents > 0 ? dollars(cents) : "")}
        </button>
      </nav>
      <small>
        Payments by Dodo Payments. Every listing is reviewed; a rejected sponsor
        spot is refunded in full. <a href="/refund" target="_blank">Refund policy</a>
      </small>
    </form>
  );
}

function host(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
export function Sponsors({
  sponsors,
  time,
  ended,
  shop,
}: {
  sponsors: Sponsor[];
  time: number;
  ended: boolean;
  shop: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<Kind | null>(null);
  const live = sponsors.filter((s) => s.expires > time);
  function open(next: Kind) {
    setKind(next);
    dialog.current?.showModal();
  }
  // The game asks for this when someone presses during their cooldown.
  useEffect(() => {
    if (!shop || ended) return;
    const buy = () => open("save");
    window.addEventListener("buy-time", buy);
    return () => window.removeEventListener("buy-time", buy);
  }, [shop, ended]);
  // The side panel's Promote button.
  useEffect(() => {
    if (!shop) return;
    const promote = () => open("sponsor");
    window.addEventListener("promote", promote);
    return () => window.removeEventListener("promote", promote);
  }, [shop]);
  function close() {
    dialog.current?.close();
    setKind(null);
  }
  return (
    <section className="panel sponsors">
      <h2>
        <Megaphone />
        Sponsors<small>{promoDays}-day spots</small>
      </h2>
      {live.length === 0 && <p>No sponsors yet. Top spot is up for grabs.</p>}
      {live.length > 0 && (
        <div className="cards">
          {live.map((s, i) => (
            <article className={"card" + (i === 0 ? " top" : "")} key={s.id}>
              <header>
                <Logo id={s.id} title={s.title} />
                <span className="rank">#{i + 1}</span>
                <b>{dollars(s.amount)}</b>
              </header>
              <a
                href={s.url}
                target="_blank"
                rel="sponsored nofollow noopener noreferrer"
              >
                {s.title} <ExternalLink />
              </a>
              {s.description && <p>{s.description}</p>}
              <footer>
                <small>{host(s.url)}</small>
                {s.kind === "save" && s.added > 0 && (
                  <span
                    className="badge"
                    title="Time this sponsor added to the clock"
                  >
                    +
                    {s.added >= 3600000
                      ? Math.round(s.added / 360000) / 10 + "h"
                      : Math.max(1, Math.round(s.added / 60000)) + "m"}{" "}
                    added
                  </span>
                )}
              </footer>
            </article>
          ))}
        </div>
      )}
      {shop && (
      <nav>
        <button onClick={() => open("sponsor")}>
          <Megaphone /> Promote your link
        </button>
        {!ended && (
          <button onClick={() => open("save")}>
            <Clock3 /> Buy an hour
          </button>
        )}
      </nav>
      )}
      {shop && (
        <small className="policy">
          <a href="/refund">Refund policy</a>
        </small>
      )}
      <dialog ref={dialog} onClose={() => setKind(null)}>
        <h2>
          Promote on The Button
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </h2>
        {kind && <Buy key={kind} kind={kind} onClose={close} />}
      </dialog>
    </section>
  );
}
