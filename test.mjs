import { test } from "node:test";
import { readFileSync } from "node:fs";
import { checkPass, issuePass } from "./verify.ts";
import assert from "node:assert/strict";
import {
  alias,
  bonus,
  checkOrder,
  clock,
  day,
  dollars,
  extend,
  forecast,
  saveHours,
} from "./shared.ts";
test("each press adds time, capped at 24 hours", () => {
  assert.equal(bonus, 10000);
  assert.equal(extend(1000 + 60000, 1000), 1000 + 60000 + bonus);
  assert.equal(extend(1000 + day, 1000), 1000 + day);
  assert.equal(extend(1000 + day - 4000, 1000), 1000 + day);
});
test("forecast projects time left at the recent press rate", () => {
  const window = 15 * 60000;
  assert.equal(forecast(0, 0, window), "Zero reached");
  assert.equal(forecast(3600000, 0, window), "01:00:00");
  // 45 presses in 15 minutes add 450 s against 900 s of drain: half speed.
  assert.equal(forecast(3600000, 45, window), "02:00:00");
  assert.equal(forecast(3600000, 90, window), "Holding steady");
});
test("anonymous names and timer boundaries", () => {
  for (let i = 0; i < 256; i++) {
    const id = i.toString(16).padStart(2, "0").repeat(16);
    assert.match(alias(id), /^[A-Z][a-z]+ [A-Z][a-z]+$/);
  }
  assert.equal(clock(day / 1000), "24:00:00");
  assert.equal(clock(0), "00:00:00");
});
test("promotion orders are cleaned and checked", () => {
  const ok = {
    kind: "sponsor",
    title: "  Acme\n Rockets ",
    url: "https://acme.example",
    description: "",
    amount: 500,
  };
  assert.deepEqual(checkOrder(ok), {
    ...ok,
    title: "Acme Rockets",
    url: "https://acme.example/",
    code: "",
  });
  assert.equal(checkOrder({ ...ok, code: " spring-25 " }).code, "SPRING-25");
  assert.equal(typeof checkOrder({ ...ok, code: "no spaces!" }), "string");
  assert.equal(typeof checkOrder({ ...ok, amount: 550 }), "string");
  assert.equal(typeof checkOrder({ ...ok, url: "javascript:alert(1)" }), "string");
  assert.equal(typeof checkOrder({ ...ok, url: "acme.example" }), "string");
  assert.equal(typeof checkOrder({ ...ok, amount: 499 }), "string");
  assert.equal(typeof checkOrder({ ...ok, amount: 5.5 }), "string");
  assert.equal(typeof checkOrder({ ...ok, title: "x".repeat(61) }), "string");
  assert.equal(typeof checkOrder({ ...ok, kind: "free" }), "string");
  assert.equal(typeof checkOrder(null), "string");
  assert.equal(saveHours(500), 1);
  assert.equal(saveHours(999), 1);
  assert.equal(saveHours(50000), 3);
  assert.equal(dollars(500), "$5");
  assert.equal(dollars(1250), "$12.50");
});

test("human pass", async () => {
  const now = Date.now();
  const id = "ab".repeat(16);
  const pass = await issuePass("secret", id, now);
  assert.ok((await checkPass("secret", id, pass, now)) > now);
  // A pass from a server whose clock runs a little ahead still works.
  const ahead = await issuePass("secret", id, now + 2000);
  assert.ok((await checkPass("secret", id, ahead, now)) > now);
  assert.equal(await checkPass("other", id, pass, now), 0);
  assert.equal(await checkPass("secret", "cd".repeat(16), pass, now), 0);
  assert.equal(await checkPass("secret", id, pass, now + 25 * 3600000), 0);
});

test("the page's Turnstile key matches wrangler.jsonc", () => {
  const page = /name="turnstile-site-key" content="([^"]*)"/.exec(
    readFileSync("index.html", "utf8"),
  )?.[1];
  const config = /"TURNSTILE_SITE_KEY":\s*"([^"]*)"/.exec(
    readFileSync("wrangler.jsonc", "utf8"),
  )?.[1];
  assert.equal(page, config);
});
