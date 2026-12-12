import React, { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { dollars } from "./shared";
import { Logo } from "./Sponsors";

type Order = {
  id: string;
  kind: "sponsor" | "save";
  title: string;
  url: string;
  description: string;
  amount: number;
  status: string;
  payment: string | null;
  paid: number | null;
  expires: number | null;
  added: number;
  code: string | null;
  paid_amount: number | null;
};
const labels: Record<string, string> = {
  paid: "Waiting for review",
  approved: "Live",
  hidden: "Rejected (time kept, not shown)",
  rejecting: "Rejected, refund failed: reject again to retry",
  refund: "Refund pending (paid after zero)",
  refunded: "Refunded",
};

// Moderation page, opened at /#admin. The password is ADMIN_TOKEN.
export default function Admin() {
  const [token, setToken] = useState(
    () => sessionStorage.getItem("button-admin") ?? "",
  );
  const [draft, setDraft] = useState("");
  const [orders, setOrders] = useState<Order[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [time, setTime] = useState({ h: "24", m: "0", s: "0" });
  const [note, setNote] = useState("");
  async function call(path: string, body?: unknown) {
    const r = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (r.status === 401) {
      sessionStorage.removeItem("button-admin");
      setToken("");
    }
    if (!r.ok) throw Error(data.error || "Request failed (" + r.status + ").");
    return data;
  }
  async function load() {
    try {
      setOrders(await call("/api/admin/orders"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    if (token) void load();
  }, [token]);
  async function decide(id: string, approve: boolean) {
    setBusy(id);
    try {
      await call("/api/admin/decide", { id, approve });
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy("");
  }
  async function setClock(e: React.FormEvent) {
    e.preventDefault();
    const seconds =
      Number(time.h || 0) * 3600 + Number(time.m || 0) * 60 + Number(time.s || 0);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 86400)
      return setError("Pick a time from 1 second to 24 hours.");
    const label = [time.h, time.m, time.s]
      .map((n) => String(Number(n || 0)).padStart(2, "0"))
      .join(":");
    if (!confirm("Set the clock to " + label + " left for everyone?")) return;
    setBusy("clock");
    try {
      await call("/api/admin/clock", { seconds });
      setError("");
      setNote("Clock set to " + label + " left at " + new Date().toLocaleTimeString() + ".");
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy("");
  }
  if (!token)
    return (
      <main className="admin">
        <h1>
          <ShieldCheck /> Moderation
        </h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            // Spaces copied along with the password would make it fail.
            const password = draft.trim();
            sessionStorage.setItem("button-admin", password);
            setToken(password);
          }}
        >
          <input
            type="password"
            aria-label="Admin password"
            placeholder="Admin password"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button>Sign in</button>
        </form>
        {error && <p className="error">{error}</p>}
      </main>
    );
  return (
    <main className="admin">
      <h1>
        <ShieldCheck /> Moderation
        <button onClick={load}>Refresh</button>
      </h1>
      <p>
        Approve to show a listing for 7 days. Rejecting a sponsor spot refunds
        it in full. Rejecting a bought hour hides the listing; the time it added
        stays, so refund it in the Dodo dashboard if you want to.
      </p>
      <section className="panel">
        <h2>Set the clock</h2>
        <p>
          Sets the time left for everyone, right now. Up to 24 hours. If the
          clock already hit zero, this starts it again.
        </p>
        <form className="clock-form" onSubmit={setClock}>
          {(["h", "m", "s"] as const).map((unit) => (
            <label key={unit}>
              <input
                type="number"
                min={0}
                max={unit === "h" ? 24 : 59}
                value={time[unit]}
                onChange={(e) => setTime({ ...time, [unit]: e.target.value })}
              />
              {{ h: "hours", m: "minutes", s: "seconds" }[unit]}
            </label>
          ))}
          <button className="primary" disabled={!!busy}>
            Set clock
          </button>
        </form>
        {note && <p>{note}</p>}
      </section>
      {error && <p className="error">{error}</p>}
      {orders?.length === 0 && <p>No paid orders yet.</p>}
      {orders?.map((o) => (
        <section className="panel" key={o.id}>
          <h2>
            <Logo id={o.id} title={o.title} />
            {o.title}
            <small>
              {o.kind === "save" ? "Bought time" : "Sponsor spot"} · paid{" "}
              {dollars(o.paid_amount ?? o.amount)}
            </small>
          </h2>
          <a href={o.url} target="_blank" rel="noopener noreferrer nofollow">
            {o.url}
          </a>
          {o.description && <p>{o.description}</p>}
          <p>
            <small>
              {labels[o.status] ?? o.status}
              {o.paid && " · paid " + new Date(o.paid).toLocaleString()}
              {o.kind === "save" &&
                " · added " + Math.round(o.added / 60000) + " min"}
              {o.status === "approved" &&
                o.expires &&
                " · until " + new Date(o.expires).toLocaleString()}
              {o.code && " · code " + o.code}
              {o.paid_amount != null &&
                o.paid_amount !== o.amount &&
                " · chose " + dollars(o.amount)}
              {o.payment && " · " + o.payment}
            </small>
          </p>
          {(o.status === "paid" || o.status === "rejecting") && (
            <nav>
              {o.status === "paid" && (
                <button
                  className="primary"
                  disabled={!!busy}
                  onClick={() => decide(o.id, true)}
                >
                  Approve
                </button>
              )}
              <button disabled={!!busy} onClick={() => decide(o.id, false)}>
                {o.kind === "save" ? "Reject (hide)" : "Reject and refund"}
              </button>
            </nav>
          )}
        </section>
      ))}
    </main>
  );
}
