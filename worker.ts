import { DurableObject } from "cloudflare:workers";
import {
  alias,
  checkOrder,
  cooldown,
  day,
  emojis,
  extend,
  pageSize,
  promoDays,
  saveHours,
  start,
  type OrderInput,
  type Press,
  type Sponsor,
} from "./shared";
import {
  checkPass,
  humanReady,
  issuePass,
  siteverify,
  type HumanEnv,
} from "./verify";
import {
  dodo,
  DodoError,
  paymentsReady,
  same,
  verifyWebhook,
  type PayEnv,
} from "./payments";
import { logo } from "./logos";

// Cloudflare's rate limiting binding. Limits are set in wrangler.jsonc and are
// counted per Cloudflare location, so they stop floods rather than enforce exact caps.
type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> };
type Env = PayEnv &
  HumanEnv & {
  ROOM: DurableObjectNamespace<ButtonRoom>;
  // Which game the site serves. A new name starts a fresh, empty game.
  GAME: string;
  VISITS: Limiter;
  PRESSES: Limiter;
  // Password for the moderation page at /#admin.
  ADMIN_TOKEN?: string;
};
const routes = [
  "/api/live",
  "/api/history",
  "/api/checkout",
  "/api/human",
  "/api/dodo/webhook",
  "/api/admin/orders",
  "/api/admin/decide",
  "/api/admin/clock",
];
function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
async function readBody(req: Request, limit: number) {
  const text = await req.text();
  return text.length > limit ? null : text;
}
export default {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url);
    const logoId = /^\/api\/logo\/([0-9a-f-]{36})$/.exec(url.pathname)?.[1];
    if (!routes.includes(url.pathname) && !logoId)
      return new Response(null, { status: 404 });
    const room = env.ROOM.getByName(env.GAME || "global");
    // Dodo's servers call this; its signature check replaces the rate limit.
    if (url.pathname === "/api/dodo/webhook") return webhook(req, env, room);
    const ip = req.headers.get("cf-connecting-ip") ?? "unknown";
    if (!(await env.VISITS.limit({ key: url.pathname + ":" + ip })).success)
      return new Response(null, {
        status: 429,
        headers: { "Retry-After": "60" },
      });
    if (url.pathname === "/api/history") return room.fetch(req);
    if (logoId) {
      // Only listings that are paid or live have a logo, so this can't be used
      // to fetch arbitrary sites.
      const site = await room.logoSite(logoId);
      return site ? logo(site) : new Response(null, { status: 404 });
    }
    if (url.pathname === "/api/checkout") return checkout(req, env, room, url);
    if (url.pathname === "/api/human") return human(req, env, url, ip);
    if (url.pathname.startsWith("/api/admin/")) return admin(req, env, room);
    if (
      req.headers.get("Upgrade")?.toLowerCase() !== "websocket" ||
      req.headers.get("Origin") !== url.origin
    )
      return new Response(null, { status: 403 });
    const country = String(req.cf?.country ?? "XX");
    const headers = new Headers(req.headers);
    headers.set("x-region", /^[A-Z]{2}$/.test(country) ? country : "XX");
    // Kept only on the live connection for press limits, never written to storage.
    headers.set("x-ip", ip);
    return room.fetch(new Request(req, { headers }));
  },
};
type Room = ReturnType<Env["ROOM"]["getByName"]>;
// Swaps a solved Turnstile challenge for a pass the game server accepts.
async function human(req: Request, env: Env, url: URL, ip: string) {
  if (req.method !== "POST" || req.headers.get("Origin") !== url.origin)
    return json({ error: "Not allowed." }, 403);
  if (!humanReady(env)) return json({ error: "Not needed." }, 404);
  const body = await readBody(req, 4000);
  let input: { token?: unknown; id?: unknown } = {};
  try {
    input = (body && JSON.parse(body)) || {};
  } catch {}
  const { token, id } = input;
  if (
    typeof token !== "string" ||
    !token ||
    token.length > 2048 ||
    typeof id !== "string" ||
    !/^[a-f0-9]{32}$/.test(id)
  )
    return json({ error: "Bad request." }, 400);
  if (!(await siteverify(env.TURNSTILE_SECRET!, token, ip)))
    return json({ error: "Couldn't confirm you're human. Try again." }, 403);
  return json({ pass: await issuePass(env.TURNSTILE_SECRET!, id, Date.now()) });
}
async function checkout(req: Request, env: Env, room: Room, url: URL) {
  if (req.method !== "POST" || req.headers.get("Origin") !== url.origin)
    return json({ error: "Not allowed." }, 403);
  if (!paymentsReady(env))
    return json({ error: "Payments aren't set up yet." }, 503);
  const body = await readBody(req, 4000);
  let input: unknown = null;
  try {
    input = body && JSON.parse(body);
  } catch {}
  const order = checkOrder(input);
  if (typeof order === "string") return json({ error: order }, 400);
  if (order.kind === "save" && (await room.over()))
    return json({ error: "The clock already hit zero." }, 409);
  const id = crypto.randomUUID();
  let session;
  try {
    session = await dodo(env, "POST", "/checkouts", {
    product_cart: [
      {
        product_id:
          order.kind === "save"
            ? env.DODO_SAVE_PRODUCT
            : env.DODO_SPONSOR_PRODUCT,
        quantity: 1,
        amount: order.amount,
      },
    ],
    return_url: url.origin + "/?order=" + id + "&kind=" + order.kind,
    metadata: { order: id, kind: order.kind },
    // Codes come only from our form, so every order records its code.
    ...(order.code && { discount_codes: [order.code] }),
    // Charge in dollars so amounts on the board compare fairly.
    billing_currency: "USD",
    feature_flags: { allow_discount_code: false, allow_currency_selection: false },
  });
  } catch (error) {
    console.error("Checkout failed: " + String(error));
    if (
      order.code &&
      error instanceof DodoError &&
      /DISCOUNT/.test(error.code)
    )
      return json(
        {
          error: /EXPIRED/.test(error.code)
            ? "That discount code has expired."
            : /LIMIT/.test(error.code)
              ? "That discount code has been used up."
              : "That discount code isn't valid.",
        },
        400,
      );
    // Include Dodo's status and error code so problems can be diagnosed from
    // the message alone. It names no secrets.
    const detail =
      error instanceof DodoError
        ? " (Dodo " + error.status + (error.code ? " " + error.code : "") + ")"
        : "";
    return json({ error: "Couldn't start checkout" + detail + ". Try again." }, 502);
  }
  await room.addOrder(id, session.session_id, order);
  return json({ url: session.checkout_url });
}
async function webhook(req: Request, env: Env, room: Room) {
  if (req.method !== "POST" || !paymentsReady(env)) {
    console.error("Webhook refused: payments are not configured.");
    return new Response(null, { status: 404 });
  }
  const body = await readBody(req, 200000);
  if (
    !body ||
    !(await verifyWebhook(env.DODO_WEBHOOK_SECRET!, req.headers, body))
  ) {
    console.error(
      "Webhook refused: bad signature. Check DODO_WEBHOOK_SECRET matches this endpoint's signing secret in Dodo.",
    );
    return new Response(null, { status: 401 });
  }
  const event = JSON.parse(body);
  const id = event?.data?.payment_id;
  if (event?.type !== "payment.succeeded" || typeof id !== "string") {
    console.log("Webhook ignored: event type " + event?.type);
    return json({ ignored: true });
  }
  // Ask Dodo directly rather than trusting the event body.
  const payment = await dodo(
    env,
    "GET",
    "/payments/" + encodeURIComponent(id),
  );
  if (
    payment.status !== "succeeded" ||
    typeof payment.checkout_session_id !== "string"
  ) {
    console.error(
      "Webhook ignored: payment " + id + " has status " + payment.status +
        " and checkout session " + payment.checkout_session_id,
    );
    return json({ ignored: true });
  }
  const discounts: { type?: string; amount?: number }[] = Array.isArray(
    payment.discounts,
  )
    ? payment.discounts
    : [];
  const discounted = discounts.length > 0 || !!payment.discount_id;
  // Checkout is pinned to USD, but if a payment arrives in another currency its
  // amount can't be compared in dollars. Dodo converted the dollar price we set,
  // so estimate what was paid from that price and any percentage discounts.
  let estimate: number | undefined;
  if (payment.currency !== "USD") {
    const factor = discounts.reduce(
      (f, d) => (d.type === "percentage" ? f * (1 - Number(d.amount) / 10000) : f),
      1,
    );
    estimate = factor;
    console.log(
      "Webhook: payment " + id + " was in " + payment.currency +
        "; estimating the dollar amount paid.",
    );
  }
  const result = await room.markPaid(
    payment.checkout_session_id,
    payment.payment_id,
    Number(payment.total_amount),
    Number(payment.tax) || 0,
    discounted,
    estimate,
  );
  if (result.unknown)
    console.error(
      "Webhook: no order for checkout session " + payment.checkout_session_id +
        ". Was the checkout started on a different GAME or site?",
    );
  if (result.refund) await refund(env, room, result.refund, id, result.reason);
  return json({ ok: true });
}
async function refund(
  env: Env,
  room: Room,
  order: string,
  payment: string,
  reason: string,
) {
  await dodo(env, "POST", "/refunds", { payment_id: payment, reason });
  await room.markRefunded(order);
}
async function admin(req: Request, env: Env, room: Room) {
  // Ignore spaces or a line break pasted in with the secret.
  const password = env.ADMIN_TOKEN?.trim();
  if (
    !password ||
    !same(req.headers.get("Authorization") ?? "", "Bearer " + password)
  )
    return json({ error: "Wrong password." }, 401);
  if (new URL(req.url).pathname === "/api/admin/orders")
    return json(await room.listOrders());
  if (req.method !== "POST") return json({ error: "Not allowed." }, 405);
  let input: { id?: unknown; approve?: unknown; seconds?: unknown } = {};
  try {
    input = JSON.parse((await readBody(req, 1000)) ?? "{}");
  } catch {}
  // Sets the time left by hand. This also restarts a clock that hit zero.
  if (new URL(req.url).pathname === "/api/admin/clock") {
    const seconds = input.seconds;
    if (
      typeof seconds !== "number" ||
      !Number.isInteger(seconds) ||
      seconds < 1 ||
      seconds > day / 1000
    )
      return json({ error: "Pick a time from 1 second to 24 hours." }, 400);
    const result = await room.setClock(seconds * 1000);
    if ("error" in result) return json(result, 409);
    return json(result);
  }
  if (typeof input.id !== "string") return json({ error: "Missing id." }, 400);
  const result = await room.decide(input.id, input.approve === true);
  if ("error" in result) return json(result, 409);
  if (result.refund)
    await refund(
      env,
      room,
      input.id,
      result.refund,
      "The promotion was not approved.",
    );
  return json({ ok: true });
}
type Session = {
  id: string;
  country: string;
  ip?: string;
  // When this connection's human pass runs out.
  human?: number;
};
type Order = OrderInput & {
  id: string;
  session: string;
  // refund: paid save arrived after zero. rejecting: rejected, refund pending.
  status:
    | "open"
    | "paid"
    | "approved"
    | "refund"
    | "rejecting"
    | "refunded"
    | "hidden";
  payment: string | null;
  created: number;
  paid: number | null;
  approved: number | null;
  expires: number | null;
  added: number;
  // `amount` is what the buyer chose. `paid_amount` is what Dodo charged after
  // any discount code, before tax. The board ranks and shows paid_amount.
  paid_amount: number | null;
};
type Clock = {
  launch: number;
  started: number;
  clicks: number;
  longest: number;
  record: number;
  deadline: number;
  lowest: number;
};
export class ButtonRoom extends DurableObject<Env> {
  sql = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec(`
 CREATE TABLE IF NOT EXISTS clock (launch INTEGER,started INTEGER,clicks INTEGER,longest INTEGER,record INTEGER);
 CREATE TABLE IF NOT EXISTS events(sequence INTEGER PRIMARY KEY,stamp INTEGER,duration INTEGER,player TEXT,country TEXT);
 CREATE TABLE IF NOT EXISTS scores(id TEXT PRIMARY KEY,presses INTEGER,best INTEGER,last INTEGER);
 CREATE TABLE IF NOT EXISTS countries(country TEXT PRIMARY KEY,resets INTEGER);
 CREATE TABLE IF NOT EXISTS activity(minute INTEGER PRIMARY KEY,presses INTEGER);
 CREATE TABLE IF NOT EXISTS votes(id TEXT PRIMARY KEY,record INTEGER,emoji INTEGER);`);
    // Upgrade from the reset-to-24-hours game. Under the old rules the time left
    // at each press was always 24 hours minus the gap since the previous press.
    const columns = (table: string) =>
      new Set(
        this.sql
          .exec<{ name: string }>(`PRAGMA table_info(${table})`)
          .toArray()
          .map((row) => row.name),
      );
    if (!columns("clock").has("deadline"))
      this.sql.exec(`
 ALTER TABLE clock ADD COLUMN deadline INTEGER;
 ALTER TABLE clock ADD COLUMN lowest INTEGER;
 UPDATE clock SET deadline=started+${day},lowest=${day}-longest;`);
    if (!columns("events").has("remaining"))
      this.sql.exec(`
 ALTER TABLE events ADD COLUMN remaining INTEGER;
 UPDATE events SET remaining=${day}-duration;`);
    if (!columns("scores").has("closest"))
      this.sql.exec(`
 ALTER TABLE scores ADD COLUMN closest INTEGER;
 UPDATE scores SET closest=${day}-best;`);
    this.sql.exec(`
 DROP INDEX IF EXISTS high;
 CREATE INDEX IF NOT EXISTS saves ON events(remaining ASC,sequence ASC);
 CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,session TEXT UNIQUE,kind TEXT,title TEXT,url TEXT,description TEXT,amount INTEGER,status TEXT,payment TEXT,created INTEGER,paid INTEGER,approved INTEGER,expires INTEGER,added INTEGER);
 DROP INDEX IF EXISTS board;`);
    if (!columns("orders").has("code"))
      this.sql.exec("ALTER TABLE orders ADD COLUMN code TEXT");
    if (!columns("orders").has("paid_amount"))
      this.sql.exec("ALTER TABLE orders ADD COLUMN paid_amount INTEGER");
    this.sql.exec(
      "CREATE INDEX IF NOT EXISTS ranking ON orders(status,paid_amount DESC,paid)",
    );
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
  }
  clock() {
    return this.sql.exec<Clock>("SELECT * FROM clock").one();
  }
  started() {
    return this.sql.exec("SELECT 1 FROM clock").toArray().length > 0;
  }
  sponsors(now: number) {
    return this.sql
      .exec<Sponsor>(
        // Highest paid first; for equal amounts, whoever paid first.
        "SELECT id,kind,title,url,description,coalesce(paid_amount,amount) AS amount,added,expires FROM orders WHERE status='approved' AND expires>? ORDER BY coalesce(paid_amount,amount) DESC,paid,id LIMIT 10",
        now,
      )
      .toArray();
  }
  // Sends every viewer the latest state, if the game has started.
  update(now: number) {
    if (this.started()) this.broadcast({ type: "state", state: this.snapshot(now) });
  }
  // The methods below are called by the Worker for payments and moderation.
  setClock(left: number): { error: string } | { deadline: number } {
    if (!this.started()) return { error: "The game hasn't started yet." };
    const now = Date.now();
    const deadline = now + Math.min(day, Math.max(1000, left));
    this.sql.exec("UPDATE clock SET deadline=?", deadline);
    this.update(now);
    return { deadline };
  }
  over() {
    return this.started() && this.clock().deadline <= Date.now();
  }
  addOrder(id: string, session: string, order: OrderInput) {
    const now = Date.now();
    // Checkouts nobody finished within two days are dropped.
    this.sql.exec(
      "DELETE FROM orders WHERE status='open' AND created<?",
      now - 2 * day,
    );
    this.sql.exec(
      "INSERT INTO orders(id,session,kind,title,url,description,amount,code,status,created,added) VALUES(?,?,?,?,?,?,?,?,'open',?,0)",
      id,
      session,
      order.kind,
      order.title,
      order.url,
      order.description,
      order.amount,
      order.code || null,
      now,
    );
  }
  // Safe to call more than once for the same payment: Dodo retries webhooks.
  markPaid(
    session: string,
    payment: string,
    total: number,
    tax: number,
    discounted: boolean,
    // For payments not in USD: the share of the chosen amount that was paid.
    share?: number,
  ): { refund?: string; reason: string; unknown?: boolean } {
    const order = this.sql
      .exec<Order>("SELECT * FROM orders WHERE session=?", session)
      .toArray()[0];
    const late = "The clock had already reached zero.";
    if (!order) return { reason: "", unknown: true };
    if (order.status === "refund") return { refund: order.id, reason: late };
    if (order.status !== "open") return { reason: "" };
    const now = Date.now();
    // Paid before tax, never more than the amount chosen. A 100%-off code pays 0.
    const paid =
      share === undefined
        ? Math.max(0, Math.min(order.amount, total - tax))
        : Math.max(0, Math.round(order.amount * share));
    if (order.kind !== "save") {
      this.sql.exec(
        "UPDATE orders SET status='paid',payment=?,paid=?,paid_amount=? WHERE id=?",
        payment,
        now,
        paid,
        order.id,
      );
      return { reason: "" };
    }
    // A discount code buys the chosen hours for less; otherwise hours follow
    // what was paid.
    const hours = saveHours(discounted ? order.amount : paid);
    if (this.over() || !this.started() || hours < 1) {
      this.sql.exec(
        "UPDATE orders SET status='refund',payment=?,paid=?,paid_amount=? WHERE id=?",
        payment,
        now,
        paid,
        order.id,
      );
      return { refund: order.id, reason: late };
    }
    const { deadline } = this.clock();
    const next = Math.min(now + day, deadline + hours * 3600000);
    this.ctx.storage.transactionSync(() => {
      this.sql.exec("UPDATE clock SET deadline=?", next);
      this.sql.exec(
        "UPDATE orders SET status='paid',payment=?,paid=?,paid_amount=?,added=? WHERE id=?",
        payment,
        now,
        paid,
        next - deadline,
        order.id,
      );
    });
    this.update(now);
    this.broadcast({ type: "boost", hours, added: next - deadline });
    return { reason: "" };
  }
  markRefunded(id: string) {
    this.sql.exec("UPDATE orders SET status='refunded' WHERE id=?", id);
  }
  logoSite(id: string) {
    const row = this.sql
      .exec<{ url: string }>(
        "SELECT url FROM orders WHERE id=? AND status IN ('paid','approved')",
        id,
      )
      .toArray()[0];
    return row?.url ?? null;
  }
  listOrders() {
    return this.sql
      .exec<Order>(
        "SELECT * FROM orders WHERE status!='open' ORDER BY (status='paid') DESC,paid DESC LIMIT 200",
      )
      .toArray();
  }
  // Approve shows a paid order on the board for promoDays. Rejecting a sponsor
  // spot refunds it. A rejected save keeps the time it bought but is never shown.
  decide(id: string, approve: boolean): { error: string } | { refund?: string } {
    const order = this.sql
      .exec<Order>("SELECT * FROM orders WHERE id=?", id)
      .toArray()[0];
    // "rejecting" means an earlier refund call failed, so rejecting can be retried.
    const retry = order?.status === "rejecting" && !approve;
    if (!order || (order.status !== "paid" && !retry))
      return { error: "Only paid orders waiting for review can be decided." };
    const now = Date.now();
    if (approve) {
      this.sql.exec(
        "UPDATE orders SET status='approved',approved=?,expires=? WHERE id=?",
        now,
        now + promoDays * day,
        id,
      );
      this.update(now);
      return {};
    }
    if (order.kind === "save") {
      this.sql.exec("UPDATE orders SET status='hidden' WHERE id=?", id);
      return {};
    }
    this.sql.exec("UPDATE orders SET status='rejecting' WHERE id=?", id);
    return { refund: order.payment! };
  }
  viewers(exclude?: WebSocket) {
    return new Set(
      this.ctx
        .getWebSockets()
        .filter((ws) => ws !== exclude && ws.readyState === 1)
        .map((ws) => this.ctx.getTags(ws)[0]),
    ).size;
  }
  broadcast(data: unknown, exclude?: WebSocket) {
    const message = JSON.stringify(data);
    for (const ws of this.ctx.getWebSockets())
      if (ws !== exclude && ws.readyState === 1) {
        try {
          ws.send(message);
        } catch {
          ws.close(1011, "Reconnect");
        }
      }
  }
  // Presses are sent to viewers in batches, at most four times a second, so a
  // busy minute costs the same number of broadcasts as a quiet one.
  flushing = false;
  flushSoon() {
    if (this.flushing) return;
    this.flushing = true;
    setTimeout(() => {
      this.flushing = false;
      this.broadcast({ type: "state", state: this.snapshot(Date.now()) });
    }, 250);
  }
  personal({ id, country }: Session) {
    const score = this.sql
      .exec("SELECT presses,closest FROM scores WHERE id=?", id)
      .toArray()[0];
    return { name: alias(id), country, presses: 0, closest: null, ...score };
  }
  snapshot(now: number) {
    const clock = this.clock();
    const minute = Math.floor(now / 60000);
    const buckets = new Map(
      this.sql
        .exec("SELECT * FROM activity WHERE minute>=?", minute - 14)
        .toArray()
        .map((row) => [row.minute, row.presses]),
    );
    const recent = this.sql
      .exec<Press>("SELECT * FROM events ORDER BY sequence DESC LIMIT 5")
      .toArray();
    const hall = this.sql
      .exec<Press>(
        "SELECT * FROM events ORDER BY remaining,sequence LIMIT 5",
      )
      .toArray();
    const winner = hall[0];
    let breaking = null;
    if (
      winner &&
      winner.sequence === clock.record &&
      now - winner.stamp < 60000
    ) {
      const counts = emojis.map(() => 0);
      for (const row of this.sql.exec(
        "SELECT emoji,count(*) AS total FROM votes WHERE record=? GROUP BY emoji",
        clock.record,
      ))
        counts[Number(row.emoji)] = Number(row.total);
      breaking = { ...winner, counts };
    }
    return {
      ...clock,
      now,
      minute,
      recent,
      hall,
      breaking,
      watching: this.viewers(),
      player: recent[0]?.player ?? null,
      country: recent[0]?.country ?? "XX",
      top: this.sql
        .exec("SELECT * FROM countries ORDER BY resets DESC,country")
        .toArray(),
      sponsors: this.sponsors(now),
      shop: paymentsReady(this.env),
      history: Array.from(
        { length: 15 },
        (_, i) => buckets.get(minute - 14 + i) ?? 0,
      ),
    };
  }
  fetch(req: Request) {
    const url = new URL(req.url);
    if (url.pathname === "/api/history") {
      const before = Number(
        url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER,
      );
      if (!Number.isSafeInteger(before) || before < 1)
        return new Response(null, { status: 400 });
      return Response.json(
        this.sql
          .exec(
            "SELECT * FROM events WHERE sequence<? ORDER BY sequence DESC LIMIT ?",
            before,
            pageSize,
          )
          .toArray(),
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    const id = req.headers.get("Sec-WebSocket-Protocol") ?? "";
    if (!/^[a-f0-9]{32}$/.test(id)) return new Response(null, { status: 400 });
    const now = Date.now();
    this.sql.exec(
      "INSERT INTO clock(launch,started,clicks,longest,record,deadline,lowest) SELECT ?,?,0,0,0,?,? WHERE NOT EXISTS(SELECT 1 FROM clock)",
      now,
      now,
      now + start,
      start,
    );
    const session: Session = {
      id,
      country: req.headers.get("x-region")!,
      ip: req.headers.get("x-ip") ?? undefined,
    };
    const [client, ws] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(ws, [id]);
    ws.serializeAttachment(session);
    const state = this.snapshot(now);
    ws.send(
      JSON.stringify({
        type: "init",
        state,
        personal: this.personal(session),
        // Present only when the human check is on.
        human: humanReady(this.env) ? this.env.TURNSTILE_SITE_KEY : undefined,
      }),
    );
    this.broadcast({ type: "watch", watching: state.watching }, ws);
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { "Sec-WebSocket-Protocol": id },
    });
  }
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== "string" || message.length > 90) return;
    const session = ws.deserializeAttachment() as Session;
    const { id, country } = session;
    if (message.startsWith("human:")) {
      if (!humanReady(this.env)) return;
      const expires = await checkPass(
        this.env.TURNSTILE_SECRET!,
        id,
        message.slice(6),
        Date.now(),
      );
      session.human = expires || undefined;
      ws.serializeAttachment(session);
      ws.send(JSON.stringify({ type: "human", ok: !!expires }));
      return;
    }
    // Presses need a valid human pass when the check is on.
    if (
      message === "press" &&
      humanReady(this.env) &&
      !((session.human ?? 0) > Date.now())
    ) {
      ws.send(JSON.stringify({ type: "verify" }));
      return;
    }
    // Other messages can run while this waits, so everything after it reads
    // fresh state and stays synchronous.
    if (
      message === "press" &&
      !(await this.env.PRESSES.limit({ key: session.ip ?? id })).success
    ) {
      ws.send(JSON.stringify({ type: "skip" }));
      return;
    }
    const now = Date.now();
    const clock = this.clock();
    const duration = now - clock.started;
    const remaining = clock.deadline - now;
    if (message === "press") {
      const previous = this.sql
        .exec("SELECT last FROM scores WHERE id=?", id)
        .toArray()[0];
      const wait = previous ? Number(previous.last) + cooldown - now : 0;
      if (remaining <= 0 || wait > 0) {
        ws.send(JSON.stringify({ type: "skip", wait: Math.max(0, wait) }));
        return;
      }
      const sequence = clock.clicks + 1;
      const minute = Math.floor(now / 60000);
      // A record is the closest save: a press with less time left than ever before.
      const record = remaining < clock.lowest ? sequence : clock.record;
      this.ctx.storage.transactionSync(() => {
        this.sql.exec(
          "INSERT INTO events(sequence,stamp,duration,player,country,remaining) VALUES(?,?,?,?,?,?)",
          sequence,
          now,
          duration,
          alias(id),
          country,
          remaining,
        );
        this.sql.exec(
          "UPDATE clock SET started=?,clicks=?,longest=?,record=?,deadline=?,lowest=?",
          now,
          sequence,
          Math.max(clock.longest, duration),
          record,
          extend(clock.deadline, now),
          Math.min(clock.lowest, remaining),
        );
        this.sql.exec(
          "INSERT INTO scores(id,presses,best,last,closest) VALUES(?,1,?,?,?) ON CONFLICT(id) DO UPDATE SET presses=presses+1,best=max(best,excluded.best),last=excluded.last,closest=min(closest,excluded.closest)",
          id,
          duration,
          now,
          remaining,
        );
        this.sql.exec(
          "INSERT INTO countries VALUES(?,1) ON CONFLICT(country) DO UPDATE SET resets=resets+1",
          country,
        );
        this.sql.exec("DELETE FROM activity WHERE minute<?", minute - 14);
        this.sql.exec(
          "INSERT INTO activity VALUES(?,1) ON CONFLICT(minute) DO UPDATE SET presses=presses+1",
          minute,
        );
        if (record === sequence) this.sql.exec("DELETE FROM votes");
      });
      this.flushSoon();
      const score = JSON.stringify({
        type: "score",
        personal: this.personal(session),
      });
      for (const peer of this.ctx.getWebSockets(id))
        if (peer.readyState === 1) peer.send(score);
      return;
    }
    const reaction = /^react:(\d+):(\d)$/.exec(message);
    if (
      !reaction ||
      !clock.record ||
      Number(reaction[1]) !== clock.record ||
      Number(reaction[2]) >= emojis.length
    )
      return;
    const stamp = this.sql
      .exec("SELECT stamp FROM events WHERE sequence=?", clock.record)
      .one().stamp;
    if (now - Number(stamp) >= 60000) return;
    const emoji = Number(reaction[2]);
    if (
      this.sql.exec(
        "INSERT OR IGNORE INTO votes VALUES(?,?,?)",
        id,
        clock.record,
        emoji,
      ).rowsWritten
    )
      this.broadcast({ type: "reaction", sequence: clock.record, emoji });
  }
  webSocketClose(ws: WebSocket) {
    ws.close();
    this.broadcast({ type: "watch", watching: this.viewers(ws) }, ws);
  }
  webSocketError(ws: WebSocket) {
    this.webSocketClose(ws);
  }
}
