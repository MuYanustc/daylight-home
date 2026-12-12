import { test } from "node:test";
import assert from "node:assert/strict";
import { History, uid, historyFile } from "../src/journal.ts";
import { initial, pause, fresh, finish } from "../src/model.ts";

const T = new Date(2025, 0, 3, 10).getTime(),
  M = 60000,
  date = "2025-01-03";
const s = initial().settings;
const start = (mode = "focus", at = T) => ({ ...fresh(mode, s), start: at });
function device() {
  const files = new Map(),
    local = new Map(),
    errors = [];
  let dir = false;
  const vault = {
    readonly: false,
    writes: 0,
    adapter: {
      async exists(path) {
        return path === "Daylight" ? dir || files.size > 0 : files.has(path);
      },
      async list(path) {
        assert.equal(path, "Daylight");
        return { files: [...files.keys()] };
      },
      async stat(path) {
        return { mtime: vault.writes, size: files.get(path).length };
      },
      async read(path) {
        return files.get(path);
      },
    },
    async createFolder(path) {
      assert.equal(path, "Daylight");
      dir = true;
    },
    getFileByPath(path) {
      return files.has(path) ? { path } : null;
    },
    async create(path, raw) {
      if (this.readonly) throw Error("write failed");
      assert(historyFile(path));
      assert(!files.has(path));
      files.set(path, raw);
      this.writes++;
    },
    async process({ path }, fn) {
      if (this.readonly) throw Error("write failed");
      const result = fn(files.get(path));
      files.set(path, result);
      this.writes++;
      return result;
    },
  };
  const app = {
    vault,
    loadLocalStorage: (k) => structuredClone(local.get(k)),
    saveLocalStorage: (k, v) => local.set(k, structuredClone(v)),
  };
  const open = () =>
    new History(
      app,
      () => {},
      (msg) => errors.push(msg),
    );
  return { files, vault, errors, open, j: open() };
}
test("9:59.999 is ignored, 10:00 qualifies, pauses and breaks do not count", () => {
  for (const mode of ["free", "focus", "break"])
    for (const ms of [10 * M - 1, 10 * M, 10 * M + 1]) {
      const data = initial(),
        timer = start(mode);
      timer.limit = mode === "free" ? 0 : 25 * M;
      pause(timer, T + 4 * M);
      timer.start = T + 60 * M;
      finish(timer, data, timer.start + ms - 4 * M);
      if (mode === "break" || ms < 10 * M) assert.deepEqual(data.days, {});
      else assert.deepEqual(data.days[date], { ms, rounds: 0, marks: {} });
    }
});
test("a short completed pomodoro still enters break without credit", () => {
  const data = initial(),
    timer = start();
  timer.limit = 9 * M;
  assert.equal(finish(timer, data, T + 20 * M).mode, "break");
  assert.deepEqual(data.days, {});
});
import { statistics, run, activity } from "../src/stats.ts";
function completed(id = uid(), ms = 10 * M) {
  const t = start("free");
  pause(t, T + ms);
  return { id, t };
}
test("offline retry after restart and malformed history protection", async () => {
  const d = device(),
    { id, t } = completed();
  d.vault.readonly = true;
  d.j.saveFocus(id, t);
  await d.j.reload(true);
  assert(d.j.failed && d.j.pending);
  d.j.close();
  d.vault.readonly = false;
  const j = d.open();
  await j.reload(true);
  assert.equal(j.snapshot(s).days[date].ms, 10 * M);
  assert(!j.pending);
  const [p, text] = [...d.files][0];
  d.files.set(p, "{");
  await j.reload(true);
  j.check(date, "h0", 2);
  await j.reload(true);
  assert.equal(d.files.get(p), "{");
  assert(j.pending && j.failed);
  d.files.set(p, text);
  await j.reload(true);
  assert.equal(j.snapshot(s).days[date].marks.h0, 2);
});
test("distinct devices accumulate completed sessions, repeated transfers deduplicate and undo persists", async () => {
  const a = device(),
    b = device(),
    { id, t } = completed();
  a.j.saveFocus(id, t);
  a.j.saveFocus(id, t);
  a.j.check(date, "h0", 2);
  await a.j.reload(true);
  b.j.saveFocus(uid(), t);
  b.j.check(date, "h1", 2);
  await b.j.reload(true);
  for (const [p, r] of a.files) b.files.set(p, r);
  await b.j.reload(true);
  const data = b.j.snapshot(s);
  assert.equal(data.days[date].ms, 20 * M);
  assert.deepEqual(data.days[date].marks, { h0: 2, h1: 2 });
  b.j.check(date, "h0", 0);
  await b.j.reload(true);
  for (const [p, r] of b.files) a.files.set(p, r);
  const j = a.open();
  await j.reload(true);
  await j.reload(true);
  assert.deepEqual(j.snapshot(s).days[date], { ms: 20 * M, rounds: 0, marks: { h1: 2 } });
});
test("legacy 0.1 summaries import once, retaining habits and ignoring short days", async () => {
  const d = device(),
    data = initial();
  data.habits[0].name = "学习";
  data.habits[1].archived = true;
  data.days[date] = { ms: 5990, rounds: 0, marks: { h0: 2 } };
  data.days["2025-01-02"] = { ms: 25 * M, rounds: 1, marks: {} };
  d.j.migrate(data);
  await d.j.reload(true);
  const j = d.open();
  j.migrate(data);
  await j.reload(true);
  assert.equal(d.vault.writes, 1);
  const b = device();
  for (const [p, r] of d.files) b.files.set(p, r);
  b.j.migrate(data);
  await b.j.reload(true);
  const copy = b.j.snapshot(s);
  assert.equal(copy.days[date].ms, 0);
  assert.equal(copy.days[date].marks.h0, 2);
  assert.equal(copy.habits[0].name, "学习");
  assert(copy.habits[1].archived);
  assert.equal(copy.days["2025-01-02"].ms, 25 * M);
});
test("0.2 files stay read-only and do not restart timers", async () => {
  const d = device(),
    writer = uid(),
    path = "Daylight/timer-" + writer + ".json";
  const frame = { id: uid(), writer, at: T, phase: "live", timer: start(), next: "focus" };
  const raw = JSON.stringify({
    version: 1,
    writer,
    records: [frame, { ...frame, id: uid(), timer: start("free", T + 30 * M), at: T + 30 * M }],
  });
  d.files.set(path, raw);
  await d.j.reload(true);
  assert.equal(d.j.snapshot(s).days[date].ms, 25 * M);
  assert.equal(d.files.get(path), raw);
  assert.equal(d.vault.writes, 0);
});
test("year boundaries, active-only mean, current streak and cumulative days are independent", () => {
  const data = initial();
  for (const k of ["2024-12-28", "2024-12-29", "2024-12-30", "2025-01-01", "2025-01-02"])
    data.days[k] = { ms: 25 * M, rounds: 1, marks: { h0: 2 } };
  const report = statistics(data, "今年", date);
  assert.equal(report.all, 125 * M);
  assert.equal(report.total, 50 * M);
  assert.equal(report.daily.length, 3);
  assert.equal(report.avg, 25 * M);
  assert.equal(report.active, 2);
  assert.equal(report.current, 2);
  assert.equal(report.longest, 3);
  assert.equal(report.habits[0].count, 5);
  assert.equal(report.habits[0].selected, 2);
  assert.equal(activity(data, "2025-01-02", "marks"), 1);
  assert.equal(activity(data, "2025-01-02", "h0"), 1);
  assert.deepEqual(run(["2025-01-01"], date), { current: 0, longest: 1 });
  assert.equal(statistics(data, "近 7 天", date).daily.length, 7);
  assert.equal(statistics(data, "近一年", date).daily.length, 365);
  assert.equal(statistics(initial(), "全部", date).avg, 0);
});

test("permanent deletion scrubs default and archived habits but keeps focus, other marks and new IDs", async () => {
  const d = device(),
    { id, t } = completed();
  const h = { ...initial().habits[0], name: "已归档的阅读", archived: true };
  d.j.edit(h);
  d.j.check(date, h.id, 2);
  d.j.check("2025-01-02", h.id, 2);
  d.j.check("2025-01-01", h.id, 0);
  d.j.check(date, "h1", 2);
  d.j.saveFocus(id, t);
  await d.j.reload(true);
  d.j.deleteHabit(h.id);
  d.j.deleteHabit(h.id);
  assert(!d.j.snapshot(s).habits.some((x) => x.id === h.id));
  await d.j.reload(true);
  const [raw] = d.files.values();
  assert(!raw.includes(h.name));
  const file = JSON.parse(raw);
  assert.deepEqual(file.deletedHabits, [h.id]);
  assert.equal(file.records.length, 2);
  assert(!file.records.some((e) => e.id === h.id || e.habit?.id === h.id));
  const j = d.open();
  await j.reload(true);
  j.edit({ ...h, id: "hnew", archived: false });
  j.check(date, h.id, 2);
  j.edit({ ...h, archived: false });
  await j.reload(true);
  const data = j.snapshot(s);
  assert.deepEqual(data.days, { [date]: { ms: 10 * M, rounds: 0, marks: { h1: 2 } } });
  const report = statistics(data, "全部", date);
  assert.equal(report.all, 10 * M);
  assert.equal(activity(data, date, "marks"), 1);
  assert(!report.habits.some((x) => x.h.id === h.id));
  assert.equal(report.habits.find((x) => x.h.id === "hnew").count, 0);
});
test("synced deletion wins over offline edits, compacts each writer once and survives stale copies", async () => {
  const a = device(),
    b = device(),
    h = { ...initial().habits[0], id: "hshared", name: "旧习惯" };
  a.j.edit(h);
  a.j.check(date, h.id, 2);
  await a.j.reload(true);
  const [aPath, staleA] = [...a.files][0];
  b.files.set(aPath, staleA);
  await b.j.reload(true);
  b.j.deleteHabit(h.id);
  await b.j.reload(true);
  assert.equal(b.files.get(aPath), staleA);
  const bPath = [...b.files.keys()].find((p) => p !== aPath);
  a.j.edit({ ...h, name: "离线修改" });
  a.j.check("2025-01-02", h.id, 2);
  await a.j.reload(true);
  a.files.set(bPath, b.files.get(bPath));
  await a.j.reload(true);
  assert.deepEqual(JSON.parse(a.files.get(aPath)).records, []);
  assert.deepEqual(JSON.parse(a.files.get(aPath)).deletedHabits, [h.id]);
  assert.deepEqual(a.j.snapshot(s).days, {});
  const writes = a.vault.writes;
  await a.j.reload(true);
  assert.equal(a.vault.writes, writes);
  a.files.set(aPath, staleA);
  a.files.delete(bPath);
  const reopened = a.open();
  await reopened.reload(true);
  assert.deepEqual(reopened.snapshot(s).habits, initial().habits);
  assert.deepEqual(reopened.snapshot(s).days, {});
  assert.deepEqual(JSON.parse(a.files.get(aPath)).records, []);
  const freshDevice = device();
  freshDevice.files.set(aPath, staleA);
  freshDevice.files.set(bPath, b.files.get(bPath));
  await freshDevice.j.reload(true);
  assert.equal(freshDevice.vault.writes, 0);
  assert(!freshDevice.j.pending);
  assert.deepEqual(freshDevice.j.snapshot(s).habits, initial().habits);
  assert.deepEqual(freshDevice.j.snapshot(s).days, {});
});
test("a deletion with no file survives failed writes, pending marks, restart and legacy import", async () => {
  const d = device();
  d.vault.readonly = true;
  d.j.check(date, "h0", 2);
  d.j.deleteHabit("h0");
  await d.j.reload(true);
  assert(d.j.failed && d.j.pending);
  d.j.close();
  d.vault.readonly = false;
  const j = d.open();
  const seed = initial();
  seed.habits[0].name = "旧版";
  seed.days[date] = { marks: { h0: 2 }, ms: 0, rounds: 0 };
  j.migrate(seed);
  await j.reload(true);
  assert(!j.pending && !j.failed);
  assert.deepEqual(j.snapshot(s).days, {});
  assert.deepEqual(j.snapshot(s).habits, initial().habits.slice(1));
  const [raw] = d.files.values();
  assert.deepEqual(JSON.parse(raw).records, []);
  assert.deepEqual(JSON.parse(raw).deletedHabits, ["h0"]);
});
test("malformed deletion lists cannot delete habits or be overwritten", async () => {
  const d = device();
  d.j.check(date, "h0", 2);
  await d.j.reload(true);
  const [path, text] = [...d.files][0];
  const bad = JSON.stringify({ ...JSON.parse(text), deletedHabits: ["h0", null] });
  d.files.set(path, bad);
  await d.j.reload(true);
  assert(d.j.failed);
  assert.equal(d.j.snapshot(s).days[date].marks.h0, 2);
  d.j.deleteHabit("h1");
  await d.j.reload(true);
  assert.equal(d.files.get(path), bad);
  assert(d.j.pending);
  assert.throws(() => d.j.deleteHabit(""), /Invalid habit/);
});

import { visibleTodos } from "../src/model.ts";
test("06:00 local rollover keeps unfinished and post-midnight completions across New Year", () => {
  const items = [null, "2024-12-31", "2025-01-01", "2024-12-30"].map((completed, i) => ({
    id: String(i),
    created: i,
    completed,
  }));
  const list = (at) => visibleTodos(items, at).map((t) => t.id);
  assert.deepEqual(list(new Date(2025, 0, 1, 5, 59, 59)), ["0", "2", "1"]);
  assert.deepEqual(list(new Date(2025, 0, 1, 6)), ["0", "2"]);
  assert.deepEqual(list(new Date(2025, 0, 4, 9)), ["0"]);
});
test("todo create, offline edit, sync, reopen, completion, undo and deletion are independent of habit records", async () => {
  const a = device(),
    b = device();
  const transfer = async (src, dst) => {
    await src.j.reload(true);
    for (const [path, raw] of src.files) dst.files.set(path, raw);
    await dst.j.reload(true);
  };
  assert.throws(() => a.j.createTodo("   "));
  a.j.check(date, "h0", 2);
  a.j.createTodo("  读书  ");
  await transfer(a, b);
  const raw = JSON.parse([...a.files.values()][0]);
  assert.deepEqual(
    raw.records.map((e) => e.kind),
    ["mark"],
  );
  assert.equal(raw.todos.length, 1);
  const [item] = b.j.snapshot(s).todos;
  assert.equal(item.title, "读书");
  b.vault.readonly = true;
  b.j.saveTodo(item.id, { ...item, title: "读完第二章", completed: date });
  await b.j.reload(true);
  assert(b.j.pending);
  b.vault.readonly = false;
  b.j = b.open();
  await transfer(b, a);
  const done = a.j.snapshot(s).todos[0];
  assert.equal(done.title, "读完第二章");
  assert.equal(done.completed, date);
  a.j.saveTodo(item.id, { ...done, completed: null });
  await transfer(a, b);
  assert.equal(b.j.snapshot(s).todos[0].completed, null);
  b.j.saveTodo(item.id, null);
  await transfer(b, a);
  const reopened = a.open();
  await reopened.reload(true);
  assert.deepEqual(reopened.snapshot(s).todos, []);
  assert.equal(reopened.snapshot(s).days[date].marks.h0, 2);
});

test("legacy partial marks are unchecked on migration, sync and restart without losing adjacent records", async () => {
  const d = device();
  const data = initial();
  data.days[date] = { ms: 0, rounds: 0, marks: { h0: 1, h1: 2 } };
  d.j.migrate(data);
  await d.j.reload(true);
  assert.deepEqual(d.j.snapshot(s).days[date].marks, { h1: 2 });
  assert(![...d.files.values()].some((raw) => raw.includes('"stage":1')));
  const writer = uid();
  const record = { kind: "mark", id: "h0", day: date, writer, at: T, stage: 2 };
  const path = "Daylight/history-" + writer + ".json";
  const raw = JSON.stringify({
    version: 2,
    writer,
    records: [record, { ...record, at: T + 1, stage: 1 }, { ...record, id: "h2" }],
  });
  d.files.set(path, raw);
  await d.j.reload(true);
  const snapshot = d.j.snapshot(s);
  assert.deepEqual(snapshot.days[date].marks, { h1: 2, h2: 2 });
  assert.equal(activity(snapshot, date, "marks"), 2);
  assert.equal(statistics(snapshot, "全部", date).habits[0].longest, 0);
  d.j.check(date, "h0", 2);
  await d.j.reload(true);
  assert.equal(d.j.snapshot(s).days[date].marks.h0, 2);
  d.j.check(date, "h0", 0);
  await d.j.reload(true);
  const reopened = d.open();
  await reopened.reload(true);
  assert.deepEqual(reopened.snapshot(s).days[date].marks, { h1: 2, h2: 2 });
  assert.equal(d.files.get(path), raw);
  assert.deepEqual(d.errors, []);
});
