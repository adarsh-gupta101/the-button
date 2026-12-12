import { Miniflare } from "miniflare";
import assert from "node:assert/strict";
const mf = new Miniflare({
  scriptPath: ".check/worker.js",
  modules: true,
  compatibilityDate: "2026-05-15",
  durableObjects: { ROOM: { className: "ButtonRoom", useSQLite: true } },
  // Small limits so the check can hit them quickly.
  ratelimits: {
    VISITS: { simple: { limit: 3, period: 60 } },
    PRESSES: { simple: { limit: 2, period: 60 } },
  },
  bindings: { GAME: "global" },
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
  return { ws, next, init: await next("init") };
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
  assert.equal(first.deadline, first.now + 86400000);
  assert.equal(first.lowest, first.recent[0].remaining);
  assert.ok(first.recent[0].remaining < 86400000);
  assert.equal(first.country, "IN");
  assert.equal(first.breaking.sequence, 1);
  const score = (await a.next("score")).personal;
  assert.equal(score.presses, 1);
  assert.equal(score.closest, first.lowest);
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
  console.log(
    "Passed live sync, presence, voting, country detection, time bonus, rate limits and 83 archived presses.",
  );
  for (const s of [a, b, duplicate]) s.ws.close();
} finally {
  await mf.dispose();
}
