import { Miniflare, Response } from "miniflare";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
// A stand-in for Dodo Payments' API.
const signingKey = randomBytes(24);
const dodo = { checkouts: [], refunds: [], payments: new Map() };
// Stand-ins for sponsors' websites, for logo fetching.
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
let siteFetches = 0;
function fakeSite(u) {
  siteFetches++;
  if (u.hostname === "acme.example" && u.pathname === "/")
    return new Response(
      '<html><head><link rel="icon" href="/small.png" sizes="16x16"><link rel="apple-touch-icon" href="/big.png"></head></html>',
      { headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  if (u.hostname === "acme.example" && u.pathname === "/big.png")
    return new Response(png, { headers: { "Content-Type": "image/png" } });
  if (u.hostname === "noicon.example" && u.pathname === "/")
    return new Response("<html></html>", { headers: { "Content-Type": "text/html" } });
  return new Response("not found", { status: 404 });
}
// A stand-in for Turnstile: the token "human" passes, anything else fails.
const verified = [];
async function fakeTurnstile(req) {
  const form = await req.formData();
  verified.push(form.get("response"));
  return Response.json({
    success: form.get("secret") === "ts_secret" && form.get("response") === "human",
  });
}
async function fakeDodo(req) {
  const u = new URL(req.url);
  if (u.hostname === "challenges.cloudflare.com") return fakeTurnstile(req);
  if (u.hostname.endsWith(".example")) return fakeSite(u);
  if (
    u.origin !== "https://test.dodopayments.com" ||
    req.headers.get("authorization") !== "Bearer dodo_test_key"
  )
    return new Response(null, { status: 401 });
  if (req.method === "POST" && u.pathname === "/checkouts") {
    const body = await req.json();
    if (body.discount_codes?.includes("BADCODE"))
      return Response.json(
        { code: "INVALID_DISCOUNT_CODE", message: "Invalid Discount Code" },
        { status: 422 },
      );
    const n = dodo.checkouts.push(body);
    return Response.json({
      session_id: "cks_" + n,
      checkout_url: "https://test.checkout.dodopayments.com/" + n,
    });
  }
  if (req.method === "GET" && u.pathname.startsWith("/payments/")) {
    const payment = dodo.payments.get(u.pathname.slice("/payments/".length));
    return payment ? Response.json(payment) : new Response(null, { status: 404 });
  }
  if (req.method === "POST" && u.pathname === "/refunds") {
    dodo.refunds.push(await req.json());
    return Response.json({ refund_id: "rf_" + dodo.refunds.length });
  }
  return new Response(null, { status: 404 });
}
let mf = new Miniflare({
  scriptPath: ".check/worker.js",
  modules: true,
  compatibilityDate: "2026-05-15",
  durableObjects: { ROOM: { className: "ButtonRoom", useSQLite: true } },
  // Small limits so the check can hit them quickly.
  ratelimits: {
    VISITS: { simple: { limit: 3, period: 60 } },
    PRESSES: { simple: { limit: 2, period: 60 } },
  },
  bindings: {
    GAME: "global",
    DODO_MODE: "test",
    DODO_API_KEY: "dodo_test_key",
    DODO_WEBHOOK_SECRET: "whsec_" + signingKey.toString("base64"),
    DODO_SPONSOR_PRODUCT: "pdt_sponsor",
    DODO_SAVE_PRODUCT: "pdt_save",
    ADMIN_TOKEN: "let-me-in",
  },
  outboundService: fakeDodo,
  cf: false,
});
const url = "https://example.com";
let addresses = 0;
function open(id, country, ip = "10.0." + addresses++ + ".1") {
  return mf.dispatchFetch(url + "/api/live", {
    cf: { country },
    headers: {
      "cf-connecting-ip": ip,
      Origin: url,
      Upgrade: "websocket",
      "Sec-WebSocket-Protocol": id.length === 32 ? id : id.repeat(32),
    },
  });
}
async function join(id, country, ip) {
  const r = await open(id, country, ip);
  if (!r.webSocket) throw Error(await r.text());
  const ws = r.webSocket;
  const messages = [];
  ws.addEventListener("message", (e) => messages.push(JSON.parse(e.data)));
  ws.accept();
  async function next(type) {
    for (let i = 0; i < 150; i++) {
      const index = messages.findIndex((m) => m.type === type);
      if (index >= 0) return messages.splice(index, 1)[0];
      await new Promise((done) => setTimeout(done, 20));
    }
    throw Error("Timeout: " + type + JSON.stringify(messages).slice(0, 220));
  }
  const drain = () => messages.splice(0);
  return { ws, next, drain, init: await next("init") };
}
try {
  const a = await join("a", "IN"),
    b = await join("b", "US");
  assert.equal(b.init.state.watching, 2);
  await new Promise((done) => setTimeout(done, 120));
  a.ws.send("press");
  const first = (await b.next("state")).state;

  assert.equal(first.clicks, 1);
  // The clock started full, so the press can only top it back up to 24 hours.
  // State is batched, so the snapshot is taken a moment after the press.
  assert.ok(first.deadline <= first.now + 86400000);
  assert.ok(first.deadline > first.now + 86400000 - 1000);
  assert.equal(first.lowest, first.recent[0].remaining);
  assert.ok(first.recent[0].remaining < 86400000);
  assert.equal(first.country, "IN");
  assert.equal(first.breaking.sequence, 1);
  const score = (await a.next("score")).personal;
  assert.equal(score.presses, 1);
  assert.equal(score.closest, first.lowest);
  // The same browser must wait out the cooldown before pressing again.
  a.ws.send("press");
  const cooldown = await a.next("skip");
  assert.ok(cooldown.wait > 4000 && cooldown.wait <= 5000);
  b.ws.send("react:1:2");
  assert.equal((await a.next("reaction")).emoji, 2);
  b.ws.send("react:1:3");
  const duplicate = await join("b", "US");
  assert.equal(duplicate.init.state.watching, 2);
  assert.deepEqual(duplicate.init.state.breaking.counts, [0, 0, 1, 0, 0]);
  b.ws.send("press");
  assert.equal((await b.next("state")).state.clicks, 2);
  const history = await (
    await mf.dispatchFetch(url + "/api/history?before=2")
  ).json();
  assert.equal(history.length, 1);
  assert.equal(history[0].player, first.player);
  assert.equal(history[0].duration, first.longest);
  for (let i = 0; i < 81; i++) {
    const client = await join(
      i.toString(16).padStart(32, "0").slice(0, 32),
      "IN",
    );
    client.ws.send("press");
    await client.next("score");
    client.ws.close();
  }
  const recent = await (
    await mf.dispatchFetch(url + "/api/history", {
      headers: { "cf-connecting-ip": "10.9.9.9" },
    })
  ).json();
  const older = await (
    await mf.dispatchFetch(
      url + "/api/history?before=" + recent.at(-1).sequence,
    )
  ).json();
  assert.equal(recent.length, 80);
  assert.deepEqual(
    older.map((row) => row.sequence),
    [3, 2, 1],
  );
  assert.equal(
    new Set([...recent, ...older].map((row) => row.sequence)).size,
    83,
  );
  // One address with many browser IDs: presses past the per-address limit are skipped.
  const bot = await join("c", "IN", "10.6.6.6");
  bot.ws.send("press");
  await bot.next("score");
  const second = await join("d", "IN", "10.6.6.6");
  second.ws.send("press");
  await second.next("score");
  const third = await join("e", "IN", "10.6.6.6");
  third.ws.send("press");
  await third.next("skip");
  // A fourth connection from the same address within a minute is refused.
  assert.equal((await open("f", "IN", "10.6.6.6")).status, 429);
  for (let i = 0; i < 3; i++)
    await mf.dispatchFetch(url + "/api/history", {
      headers: { "cf-connecting-ip": "10.7.7.7" },
    });
  assert.equal(
    (
      await mf.dispatchFetch(url + "/api/history", {
        headers: { "cf-connecting-ip": "10.7.7.7" },
      })
    ).status,
    429,
  );
  for (const s of [bot, second, third]) s.ws.close();

  // Payments: checkout, signed webhook, moderation, paid time and refunds.
  let callers = 0;
  const call = (path, init = {}) =>
    mf.dispatchFetch(url + path, {
      ...init,
      headers: { "cf-connecting-ip": "10.8." + callers++ + ".1", ...init.headers },
    });
  const buy = (order, origin = url) =>
    call("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(origin && { Origin: origin }) },
      body: JSON.stringify(order),
    });
  function pay(payment, session, total, key = signingKey, discounts = null, tax = 0, currency = "USD") {
    dodo.payments.set(payment, {
      payment_id: payment,
      status: "succeeded",
      currency,
      total_amount: total,
      tax,
      checkout_session_id: session,
      discounts,
    });
    const body = JSON.stringify({
      business_id: "bus_test",
      type: "payment.succeeded",
      timestamp: new Date().toISOString(),
      data: { payload_type: "Payment", payment_id: payment },
    });
    const id = "msg_" + payment + Math.random();
    const stamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", key)
      .update(id + "." + stamp + "." + body)
      .digest("base64");
    return mf.dispatchFetch(url + "/api/dodo/webhook", {
      method: "POST",
      headers: {
        "webhook-id": id,
        "webhook-timestamp": stamp,
        "webhook-signature": "v1," + signature,
      },
      body,
    });
  }
  const admin = (path, body, token = "let-me-in") =>
    call(path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
  const viewer = await join("9", "IN", "10.5.5.5");
  // Let any batched press updates from earlier tests arrive and drop them.
  await new Promise((done) => setTimeout(done, 400));
  viewer.drain();
  const sponsor = {
    kind: "sponsor",
    title: "Acme Rockets",
    url: "https://acme.example/",
    description: "We go up.",
    amount: 2000,
  };
  assert.equal((await buy(sponsor, null)).status, 403);
  assert.equal((await buy({ ...sponsor, url: "javascript:alert(1)" })).status, 400);
  assert.equal((await buy({ ...sponsor, amount: 100 })).status, 400);
  assert.equal((await buy({ ...sponsor, amount: 550 })).status, 400);
  const checkout = await buy(sponsor);
  assert.equal(checkout.status, 200);
  assert.match((await checkout.json()).url, /^https:\/\/test\.checkout/);
  assert.deepEqual(dodo.checkouts[0].product_cart, [
    { product_id: "pdt_sponsor", quantity: 1, amount: 2000 },
  ]);
  assert.equal(dodo.checkouts[0].discount_codes, undefined);
  assert.equal(dodo.checkouts[0].feature_flags.allow_discount_code, false);
  assert.equal(dodo.checkouts[0].feature_flags.allow_currency_selection, false);
  assert.equal(dodo.checkouts[0].billing_currency, "USD");
  assert.equal((await pay("pay_1", "cks_1", 2000, randomBytes(24))).status, 401);
  assert.equal((await pay("pay_1", "cks_1", 2000)).status, 200);
  assert.equal((await pay("pay_1", "cks_1", 2000)).status, 200);
  assert.equal((await admin("/api/admin/orders", undefined, "wrong")).status, 401);
  let orders = await (await admin("/api/admin/orders")).json();
  assert.deepEqual(orders.map((o) => o.status), ["paid"]);
  assert.equal(viewer.init.state.sponsors.length, 0);
  assert.equal(viewer.init.state.shop, true);
  assert.equal((await admin("/api/admin/decide", { id: orders[0].id, approve: true })).status, 200);
  let board = (await viewer.next("state")).state.sponsors;
  assert.equal(board[0].title, "Acme Rockets");
  assert.ok(board[0].expires - Date.now() > 6.9 * 86400000);

  // A $10 save buys 2 hours, capped at 24:00:00 on the clock.
  assert.equal((await buy({ ...sponsor, kind: "save", title: "Time Lord", amount: 1000 })).status, 200);
  assert.equal(dodo.checkouts[1].product_cart[0].product_id, "pdt_save");
  assert.equal((await pay("pay_2", "cks_2", 1000)).status, 200);
  const boosted = (await viewer.next("state")).state;
  assert.ok(boosted.deadline <= boosted.now + 86400000);
  assert.equal((await viewer.next("boost")).hours, 2);
  orders = await (await admin("/api/admin/orders")).json();
  const save = orders.find((o) => o.kind === "save");
  assert.equal(save.status, "paid");
  await admin("/api/admin/decide", { id: save.id, approve: true });
  board = (await viewer.next("state")).state.sponsors;
  assert.deepEqual(board.map((s) => s.title), ["Acme Rockets", "Time Lord"]);

  // Rejecting a sponsor spot refunds it and keeps it off the board.
  await buy({ ...sponsor, title: "Spam", amount: 500 });
  await pay("pay_3", "cks_3", 500);
  orders = await (await admin("/api/admin/orders")).json();
  const spam = orders.find((o) => o.title === "Spam");
  assert.equal((await admin("/api/admin/decide", { id: spam.id, approve: false })).status, 200);
  assert.deepEqual(dodo.refunds.map((r) => r.payment_id), ["pay_3"]);
  orders = await (await admin("/api/admin/orders")).json();
  assert.equal(orders.find((o) => o.id === spam.id).status, "refunded");
  assert.equal((await admin("/api/admin/decide", { id: spam.id, approve: true })).status, 409);
  // Discount codes: invalid ones get a clear message. The board ranks by what
  // was actually paid before tax; equal amounts go to whoever paid first.
  const bad = await buy({ ...sponsor, title: "Bad", code: "badcode" });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, "That discount code isn't valid.");
  assert.equal((await buy({ ...sponsor, title: "Half Off", code: "half50" })).status, 200);
  assert.deepEqual(dodo.checkouts[3].discount_codes, ["HALF50"]);
  await pay("pay_4", "cks_4", 1000, signingKey, [{ code: "HALF50", type: "percentage" }]);
  // Without a code, only what was charged counts.
  await buy({ ...sponsor, title: "Lowballer", amount: 3000 });
  await pay("pay_5", "cks_5", 500);
  orders = await (await admin("/api/admin/orders")).json();
  const half = orders.find((o) => o.title === "Half Off");
  assert.equal(half.code, "HALF50");
  assert.equal(half.amount, 2000);
  assert.equal(half.paid_amount, 1000);
  assert.equal(orders.find((o) => o.title === "Lowballer").paid_amount, 500);
  await admin("/api/admin/decide", { id: half.id, approve: true });
  board = (await viewer.next("state")).state.sponsors;
  // Time Lord and Half Off both paid $10; Time Lord paid first.
  assert.deepEqual(
    board.map((s) => [s.title, s.amount]),
    [["Acme Rockets", 2000], ["Time Lord", 1000], ["Half Off", 1000]],
  );
  // Tax added at checkout doesn't count; a 100%-off code paid $0 and ranks last.
  await buy({ ...sponsor, title: "Taxed", amount: 1500 });
  await pay("pay_6", "cks_6", 1770, signingKey, null, 270);
  await buy({ ...sponsor, title: "Freebie", amount: 50000, code: "FREE100" });
  await pay("pay_7", "cks_7", 0, signingKey, [{ code: "FREE100", type: "percentage" }]);
  orders = await (await admin("/api/admin/orders")).json();
  for (const title of ["Taxed", "Freebie"]) {
    await admin("/api/admin/decide", { id: orders.find((o) => o.title === title).id, approve: true });
    board = (await viewer.next("state")).state.sponsors;
  }
  assert.deepEqual(
    board.map((s) => [s.title, s.amount]),
    [
      ["Acme Rockets", 2000],
      ["Taxed", 1500],
      ["Time Lord", 1000],
      ["Half Off", 1000],
      ["Freebie", 0],
    ],
  );
  // A payment in another currency still counts, at the dollar amount chosen
  // (less any percentage discount).
  await buy({ ...sponsor, title: "Rupee Co", amount: 700 });
  await pay("pay_8", "cks_8", 58100, signingKey, null, 0, "INR");
  await buy({ ...sponsor, title: "Rupee Half", amount: 2000, code: "HALF50" });
  await pay("pay_9", "cks_9", 83000, signingKey, [{ code: "HALF50", type: "percentage", amount: 5000 }], 0, "INR");
  orders = await (await admin("/api/admin/orders")).json();
  assert.equal(orders.find((o) => o.title === "Rupee Co").paid_amount, 700);
  assert.equal(orders.find((o) => o.title === "Rupee Half").paid_amount, 1000);
  // A notice for a checkout this site never started is acknowledged and ignored.
  assert.equal((await pay("pay_x", "cks_unknown", 500)).status, 200);
  // Logos come from the sponsor's own site, best icon first, and are cached.
  const acme = orders.find((o) => o.title === "Acme Rockets");
  const logo = await call("/api/logo/" + acme.id);
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get("content-type"), "image/png");
  assert.match(logo.headers.get("content-security-policy"), /sandbox/);
  assert.deepEqual(new Uint8Array(await logo.arrayBuffer()), png);
  const fetched = siteFetches;
  assert.equal((await call("/api/logo/" + acme.id)).status, 200);
  assert.equal(siteFetches, fetched, "second logo request is served from cache");
  assert.equal((await call("/api/logo/00000000-0000-0000-0000-000000000000")).status, 404);
  assert.equal((await call("/api/logo/not-an-id")).status, 404);
  await buy({ ...sponsor, title: "No Icon", url: "https://noicon.example/" });
  await pay("pay_10", "cks_10", 500);
  orders = await (await admin("/api/admin/orders")).json();
  const noIcon = await call("/api/logo/" + orders.find((o) => o.title === "No Icon").id);
  assert.equal(noIcon.status, 404);

  // The admin can set the time left by hand.
  assert.equal((await admin("/api/admin/clock", { seconds: 60 }, "wrong")).status, 401);
  assert.equal((await admin("/api/admin/clock", { seconds: 0 })).status, 400);
  assert.equal((await admin("/api/admin/clock", { seconds: 86401 })).status, 400);
  assert.equal((await admin("/api/admin/clock", { seconds: "60" })).status, 400);
  viewer.drain();
  const set = await admin("/api/admin/clock", { seconds: 3600 });
  assert.equal(set.status, 200);
  const { deadline: setTo } = await set.json();
  assert.ok(Math.abs(setTo - Date.now() - 3600000) < 5000);
  assert.equal((await viewer.next("state")).state.deadline, setTo);
  viewer.ws.close();
  console.log(
    "Passed live sync, presence, voting, country detection, time bonus, cooldown, batching, rate limits, payments, moderation and 83 archived presses.",
  );
  for (const s of [a, b, duplicate]) s.ws.close();
  await mf.dispose();

  // With Turnstile keys set, presses need a human pass.
  mf = new Miniflare({
    scriptPath: ".check/worker.js",
    modules: true,
    compatibilityDate: "2026-05-15",
    durableObjects: { ROOM: { className: "ButtonRoom", useSQLite: true } },
    ratelimits: {
      VISITS: { simple: { limit: 30, period: 60 } },
      PRESSES: { simple: { limit: 30, period: 60 } },
    },
    bindings: { GAME: "human", TURNSTILE_SITE_KEY: "ts_site", TURNSTILE_SECRET: "ts_secret" },
    outboundService: fakeDodo,
    cf: false,
  });
  const visitor = "ab".repeat(16);
  const person = await join(visitor, "IN");
  assert.equal(person.init.human, "ts_site");
  person.ws.send("press");
  await person.next("verify");
  const ask = (body, origin = url) =>
    mf.dispatchFetch(url + "/api/human", {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal((await ask({ token: "human", id: visitor }, "https://evil.example")).status, 403);
  assert.equal((await ask({ token: "robot", id: visitor })).status, 403);
  assert.equal((await ask({ token: "human", id: "nope" })).status, 400);
  const { pass } = await (await ask({ token: "human", id: visitor })).json();
  assert.match(pass, /^\d{13}\.[\w-]{43}$/);
  // A pass for someone else, or a tampered one, is refused.
  const other = await join("cd".repeat(16), "IN");
  other.ws.send("human:" + pass);
  assert.equal((await other.next("human")).ok, false);
  other.ws.send("press");
  await other.next("verify");
  person.ws.send("human:" + pass.slice(0, -1) + (pass.endsWith("A") ? "B" : "A"));
  assert.equal((await person.next("human")).ok, false);
  person.ws.send("human:" + pass);
  assert.equal((await person.next("human")).ok, true);
  person.ws.send("press");
  assert.equal((await person.next("score")).personal.presses, 1);
  // The pass also works on a new connection from the same browser.
  const again = await join(visitor, "IN");
  again.ws.send("human:" + pass);
  assert.equal((await again.next("human")).ok, true);
  for (const s of [person, other, again]) s.ws.close();
  console.log("Passed the Turnstile human check.");
} finally {
  await mf.dispose();
}
