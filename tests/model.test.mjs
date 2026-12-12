import { test } from "node:test";
import assert from "node:assert/strict";
import {
  key,
  day,
  shift,
  weekStart,
  monthStart,
  mark,
  initial,
  fresh,
  pause,
  finish,
  elapsed,
  clock,
  streak,
} from "../src/model.ts";

test("Monday weeks, leap day, December rollover", () => {
  assert.equal(weekStart("2026-01-01"), "2025-12-29");
  assert.equal(shift("2024-03-01", -1), "2024-02-29");
  assert.equal(monthStart("2025-12-31", 1), "2026-01-01");
});
test("pause, restore, wake late, cap and exclude break", () => {
  const data = initial();
  let t = fresh("focus", data.settings);
  const n = new Date(2025, 3, 1, 10).getTime();
  t.start = n;
  pause(t, n + 60000);
  t = JSON.parse(JSON.stringify(t));
  assert.equal(elapsed(t, n + 90000), 60000);
  t.start = n + 90000;
  const rest = finish(t, data, n + 3e6);
  assert.equal(rest.mode, "break");
  rest.start = n + 3e6;
  assert.equal(finish(rest, data, n + 6e6).mode, "focus");
  assert.deepEqual(day(data, "2025-04-01"), { ms: 1500000, rounds: 1, marks: {} });
});
test("cross-midnight sessions split by local day", () => {
  const d = initial();
  const t = fresh("free", d.settings);
  t.start = new Date(2026, 11, 31, 23, 59).getTime();
  finish(t, d, t.start + 600000);
  assert.equal(d.days["2026-12-31"].ms, 60000);
  assert.equal(d.days["2027-01-01"].ms, 540000);
});
test("partial work counts, no full pomodoro, discard leaves no record", () => {
  const d = initial();
  const t = fresh("focus", d.settings);
  t.start = 100000;
  pause(t, 723456);
  assert.deepEqual(d.days, {});
  assert.equal(finish(t, d, 200000).mode, "focus");
  assert.equal(day(d, key(new Date(100000))).rounds, 0);
  assert.equal(day(d, key(new Date(100000))).ms, 623456);
  assert.equal(clock(1), "00:01");
  assert.equal(clock(3600001, true), "01:00:00");
});
test("weekly grid and board share stages and streaks", () => {
  const d = initial();
  const k = key();
  for (let i = 1; i < 4; i++) mark(d, shift(k, -i), "a", 2);
  mark(d, k, "a", 1);
  assert.equal(streak(d, k, "a"), 3);
  mark(d, k, "a", 2);
  assert.equal(streak(d, k, "a"), 4);
  mark(d, shift(k, -1), "a", 0);
  assert.equal(streak(d, k, "a"), 1);
});
