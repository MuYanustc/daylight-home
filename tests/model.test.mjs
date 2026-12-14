import { weeklyLongest, statistics } from "../src/stats.ts";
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
  visibleTodos,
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
test("custom cleanup hour shifts the todo rollover, default stays at 06:00", () => {
  const items = [null, "2026-12-13", "2026-12-14"].map((completed, i) => ({
    id: String(i),
    created: i,
    completed,
  }));
  const list = (at, hour) => visibleTodos(items, at, hour).map((t) => t.id);
  assert.deepEqual(list(new Date(2026, 11, 14, 5), 4), ["0", "2"]);
  assert.deepEqual(list(new Date(2026, 11, 14, 3), 4), ["0", "2", "1"]);
  assert.deepEqual(list(new Date(2026, 11, 14, 5)), ["0", "2", "1"]);
  assert.deepEqual(list(new Date(2026, 11, 14, 6)), ["0", "2"]);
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
test("weekly best excludes the previous Sunday and stays independent of historical streaks", () => {
  const d = initial();
  const today = "2026-12-12";
  const dates = Array.from({ length: 7 }, (_, i) => shift(weekStart(today), i));
  const best = () => weeklyLongest(d, dates, "h0", today);
  assert.equal(best(), 0);
  for (const i of [-1, 0, 1, 2, 4, 5]) mark(d, shift(dates[0], i), "h0", 2);
  mark(d, dates[3], "h0", 0);
  mark(d, dates[3], "h1", 2);
  assert.equal(best(), 3);
  assert.equal(weeklyLongest(d, dates, "h1", today), 1);
  const history = statistics(d, "全部", today).habits[0];
  assert.equal(history.current, 2);
  assert.equal(history.longest, 4);
  mark(d, dates[3], "h0", 2);
  assert.equal(best(), 6);
  mark(d, dates[3], "h0", 0);
  assert.equal(best(), 3);
});
test("a cross-year week is at most seven days and excludes future completions", () => {
  const d = initial();
  const dates = Array.from({ length: 7 }, (_, i) => shift("2025-12-29", i));
  for (let i = -1; i <= 7; i++) mark(d, shift(dates[0], i), "h0", 2);
  assert.equal(weeklyLongest(d, dates, "h0", "2026-01-10"), 7);
  assert.equal(weeklyLongest(d, dates, "h0", "2026-01-01"), 4);
  assert.equal(weeklyLongest(d, dates, "h0", "2025-12-28"), 0);
});
