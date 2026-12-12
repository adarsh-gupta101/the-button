import { test } from "node:test";
import assert from "node:assert/strict";
import { alias, bonus, day, extend, forecast, clock } from "./shared.ts";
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
