import { habitDay } from "../src/habit-day.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { History, uid, historyFile } from "../src/journal.ts";
import { initial, pause, fresh, finish, taskTime, monthStart } from "../src/model.ts";

const T = new Date(2025, 0, 3, 10).getTime(),
  M = 60000,
  date = "2025-01-03";
const s = initial().settings;
const start = (mode = "focus", at = T) => ({ ...fresh(mode, s), start: at });
function device() {
  const files = new Map(),
    local = new Map(),
    errors = [];
  const dirs = new Set();
  const reads = [];
  const writes = [];
  const vault = {
    readonly: false,
    writes: 0,
    adapter: {
      async exists(path) {
        return (
          dirs.has(path) || files.has(path) || [...files.keys()].some((p) => p.startsWith(path + "/"))
        );
      },
      async list(path) {
        const children = [...files.keys()].filter((p) => p.startsWith(path + "/"));
        const next = (p) => p.slice(path.length + 1);
        return {
          files: children.filter((p) => !next(p).includes("/")),
          folders: [
            ...new Set(
              children
                .filter((p) => next(p).includes("/"))
                .map((p) => path + "/" + next(p).split("/")[0]),
            ),
          ],
        };
      },
      async stat(path) {
        return { mtime: vault.writes, size: files.get(path).length };
      },
      async read(path) {
        reads.push(path);
        return files.get(path);
      },
    },
    async createFolder(path) {
      assert.ok(/^Daylight(\/devices(\/[a-f0-9]{24}(\/history)?)?)?$/.test(path));
      dirs.add(path);
    },
    getFileByPath(path) {
      return files.has(path) ? { path } : null;
    },
    async create(path, raw) {
      if (this.readonly) throw Error("write failed");
      assert(historyFile(path));
      assert(!files.has(path));
      files.set(path, raw);
      writes.push(path);
      this.writes++;
    },
    async process({ path }, fn) {
      if (this.readonly) throw Error("write failed");
      const result = fn(files.get(path));
      files.set(path, result);
      writes.push(path);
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
  return { files, vault, errors, open, reads, writes, j: open() };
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
  assert.equal(d.vault.writes, 2);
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
  const list = [...d.files.values()].map((raw) => JSON.parse(raw));
  assert.ok(!JSON.stringify(list).includes(h.name));
  const file = list.find((f) => f.file === "history/2025-01");
  assert.deepEqual(list.find((f) => f.file === "habits").deletedHabits, [h.id]);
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
  assert.equal(
    [...a.files.values()].map((raw) => JSON.parse(raw)).find((f) => f.file === "todos").records.length,
    1,
  );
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

test("task attribution survives renaming, midnight, retries, completion and sync", async () => {
  const a = device(),
    b = device(),
    session = uid(),
    remindAt = Date.now() + M * 30;
  const id = a.j.createTodo("旧名", remindAt);
  const t = { ...fresh("free", s), taskId: id, parts: { "2025-01-02": 5 * M, [date]: 8 * M } };
  a.j.saveFocus(session, t);
  a.j.saveFocus(session, t);
  a.j.saveTodo(id, { ...a.j.snapshot(s).todos[0], title: "新名" });
  await a.j.reload(true);
  for (const [path, raw] of a.files) b.files.set(path, raw);
  await b.j.reload(true);
  const data = b.j.snapshot(s);
  assert.equal(data.todos[0].title, "新名");
  assert.equal(data.todos[0].remindAt, remindAt);
  assert.deepEqual(taskTime(data, id, date), { today: 8 * M, total: 13 * M });
  b.j.saveTodo(id, { ...data.todos[0], completed: date });
  assert.equal(b.j.snapshot(s).todos[0].remindAt, undefined);
  b.j.saveTodo(id, null);
  assert.equal(b.j.snapshot(s).days[date].ms, 8 * M);
  assert.equal(taskTime(b.j.snapshot(s), id, date).total, 13 * M);
  assert.deepEqual([...a.errors, ...b.errors], []);
});

test("the original roster survives later edits, archival, restore, late sync and replay", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T });
  const a = device(),
    b = device(),
    h = { id: "hsport", name: "晨跑", icon: "footprints" };
  const stamp = (j, k) => {
    const day = habitDay(j.snapshot(s), k);
    return [day.done, day.total];
  };
  a.j.check(date, "h0", 2);
  assert.deepEqual(stamp(a.j, date), [1, 3]);
  t.mock.timers.tick(86400000);
  a.j.edit(h);
  a.j.check("2025-01-04", h.id, 2);
  assert.deepEqual(stamp(a.j, date), [1, 3]);
  assert.deepEqual(stamp(a.j, "2025-01-04"), [1, 4]);
  await a.j.reload(true);
  const stale = [...a.files];
  for (const [path, raw] of stale) b.files.set(path, raw);
  await b.j.reload(true);
  t.mock.timers.tick(86400000);
  b.j.edit({ ...h, archived: true });
  await b.j.reload(true);
  assert.deepEqual(stamp(b.j, "2025-01-05"), [0, 3]);
  t.mock.timers.tick(86400000);
  b.j.edit({ ...h, name: "长距离慢跑" });
  b.j.edit({ ...h, name: "跑步" });
  await b.j.reload(true);
  for (const [path, raw] of b.files) a.files.set(path, raw);
  await a.j.reload(true);
  const fresh = a.open();
  await fresh.reload(true);
  assert.deepEqual(stamp(fresh, date), [1, 3]);
  assert.deepEqual(stamp(fresh, "2025-01-04"), [1, 4]);
  assert.deepEqual(stamp(fresh, "2025-01-05"), [0, 3]);
  assert.deepEqual(stamp(fresh, "2025-01-06"), [0, 4]);
  fresh.check("2025-01-06", h.id, 2);
  fresh.edit({ ...h, archived: true });
  assert.deepEqual(stamp(fresh, "2025-01-06"), [1, 4]);
  fresh.deleteHabit(h.id);
  await fresh.reload(true);
  assert.deepEqual(stamp(fresh, "2025-01-04"), [0, 3]);
  for (const [path, raw] of a.files) b.files.set(path, raw);
  await b.j.reload(true);
  assert.deepEqual(stamp(b.j, "2025-01-06"), [0, 3]);
  for (const raw of b.files.values())
    assert.ok(!JSON.parse(raw).availability?.some((e) => e.id === h.id));
  assert.deepEqual([...a.errors, ...b.errors], []);
});
test("an old archive survives restoration and a legacy id supplies its start", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T });
  const d = device(),
    writer = uid(),
    id = "h" + (T - 2 * 86400000).toString(36) + "-a2";
  const habit = { id, icon: "book-open", name: "旧版习惯", archived: true };
  d.files.set(
    "Daylight/history-" + writer + ".json",
    JSON.stringify({
      version: 2,
      writer,
      records: [{ writer, kind: "habit", habit, at: T - 86400000 }],
    }),
  );
  await d.j.reload(true);
  d.j.edit({ ...habit, archived: false });
  await d.j.reload(true);
  const j = d.open();
  await j.reload(true);
  const data = j.snapshot(s);
  assert.deepEqual(
    ["2024-12-31", "2025-01-01", "2025-01-02", date].map((k) => habitDay(data, k).total),
    [3, 4, 3, 4],
  );
});
test("no active habits has a finite zero ratio, and explicit backfills count once", () => {
  const data = initial();
  data.habits = [];
  assert.equal(habitDay(data, date).ratio, 0);
  data.habits = [{ id: "hexample", name: "补记", icon: "leaf" }];
  data.habitTimeline.hexample = { since: "2025-01-05", changes: {} };
  data.days[date] = { ms: 0, rounds: 0, marks: { hexample: 2 } };
  assert.equal(habitDay(data, date).ratio, 1);
  assert.equal(habitDay(data, "2025-01-04").total, 0);
});

test("v3 saves a cross-year focus as two independently readable parts with one round, retry-safe", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T });
  const d = device(),
    id = uid(),
    session = { ...fresh("focus", s), parts: { "2024-12-31": 4 * M, "2025-01-01": 21 * M } };
  const create = d.vault.create;
  d.vault.create = async function (p, raw) {
    if (p.endsWith("2025-01.json")) throw Error("second file offline");
    return create.call(this, p, raw);
  };
  d.j.saveFocus(id, session);
  await d.j.reload(true);
  assert.equal(d.files.size, 1);
  assert.ok(d.j.pending && d.j.failed);
  d.j.close();
  d.vault.create = create;
  const reader = d.open();
  await reader.setRange([]);
  assert.equal(reader.pending, false);
  assert.equal(d.files.size, 2);
  for (const [path, raw] of d.files) {
    const f = JSON.parse(raw);
    assert.equal(f.version, 3);
    assert.equal(f.records.length, 1);
    const e = f.records[0];
    assert.equal(e.id, id);
    assert.equal(Object.keys(e.parts).length, 1);
    assert.ok(path.endsWith(Object.keys(e.parts)[0].slice(0, 7) + ".json"));
  }
  const data = reader.snapshot(s);
  assert.equal(data.days["2024-12-31"].rounds, 0);
  assert.equal(data.days["2024-12-31"].ms, 4 * M);
  assert.equal(data.days["2025-01-01"].rounds, 1);
  assert.equal(data.days["2025-01-01"].ms, 21 * M);
  const count = d.writes.length;
  reader.check("2024-12-31", "h0", 2);
  await reader.reload(true);
  assert.equal(d.writes.length - count, 1);
  assert.ok(d.writes.at(-1).endsWith("/2024-12.json"));
});
test("five years: home reads only two months; calendar, full report and return release cold history", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T });
  const d = device(),
    w = uid(),
    path = (m) => "Daylight/devices/" + w + "/history/" + m + ".json";
  for (let i = 0; i < 60; i++) {
    const m = monthStart(date, -i).slice(0, 7);
    d.files.set(
      path(m),
      JSON.stringify({
        file: "history/" + m,
        version: 3,
        writer: w,
        records: [{ kind: "mark", day: m + "-01", id: "h0", stage: 2, writer: w, at: T - i * 100 }],
      }),
    );
  }
  await d.j.setRange([]);
  assert.equal(d.reads.length, 2);
  assert.equal(d.j.count, 2);
  assert.equal(d.writes.length, 0);
  await d.j.setRange(["2021-06-01"]);
  assert.equal(d.reads.length, 3);
  assert.equal(d.j.snapshot(s).days["2021-06-01"].marks.h0, 2);
  await d.j.setRange(null);
  assert.equal(Object.keys(d.j.snapshot(s).days).length, 60);
  await d.j.setRange([]);
  assert.equal(d.j.count, 2);
  assert.equal(d.reads.length, 60);
  d.j.check(date, "h1", 2);
  await d.j.reload();
  assert.equal(d.writes.length, 1);
  assert.ok(d.writes[0].endsWith("/history/2025-01.json"));
});
test("linked months, remote completion, stale active copy and reopen without loading every archive", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T });
  const a = device(),
    b = device(),
    id = a.j.createTodo("跨月任务");
  const item = a.j.snapshot(s).todos[0];
  a.j.saveFocus(uid(), { ...fresh("free", s), taskId: id, parts: { "2024-07-01": 18 * M } });
  a.j.check("2023-02-01", "h0", 2);
  await a.j.reload(true);
  for (const [p, r] of a.files) b.files.set(p, r);
  await b.j.setRange([]);
  assert.equal(taskTime(b.j.snapshot(s), id, date).total, 18 * M);
  assert.ok(!b.reads.some((p) => p.endsWith("2023-02.json")));
  b.j.saveTodo(id, { ...item, completed: "2024-09-30" });
  await b.j.reload(true);
  const index = [...b.files.entries()].find(([p]) => !a.files.has(p) && p.endsWith("/todos.json"));
  assert.ok(index);
  assert.ok(!index[1].includes("跨月任务"));
  assert.ok(JSON.parse(index[1]).closed[id]);
  const archive = [...b.files.entries()].find(([p]) => p.endsWith("/2024-09.json"));
  assert.equal(JSON.parse(archive[1]).records[0].task.title, "跨月任务");
  a.files.set(...index);
  const reader = a.open();
  await reader.setRange([]);
  assert.deepEqual(reader.snapshot(s).todos, []);
  a.files.set(...archive);
  await reader.setRange(null);
  assert.equal(reader.snapshot(s).todos[0].completed, "2024-09-30");
  reader.saveTodo(id, item);
  await reader.reload(true);
  await reader.setRange([]);
  assert.equal(reader.snapshot(s).todos[0].completed, null);
  assert.equal(taskTime(reader.snapshot(s), id, date).total, 18 * M);
});
test("a broken month is never overwritten; a foreign writer cannot inject events via a renamed shard", async () => {
  const d = device();
  d.j.check(date, "h0", 2);
  await d.j.reload(true);
  const [[path, raw]] = [...d.files];
  const bad = path.replace("2025-01", "2025-02");
  d.files.set(bad, raw);
  await d.j.reload(true);
  assert.ok(d.j.failed);
  d.j.check("2025-02-03", "h1", 2);
  await d.j.reload(true);
  assert.equal(d.files.get(bad), raw);
  assert.ok(d.j.pending);
});
test("deleting an old habit purges owned cold months without touching other writers", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: T });
  const a = device(),
    b = device();
  a.j.check("2020-02-01", "h0", 2);
  await a.j.reload(true);
  const [[path, raw]] = [...a.files];
  b.files.set(path, raw);
  await b.j.setRange([]);
  b.j.deleteHabit("h0");
  await b.j.reload(true);
  assert.equal(b.files.get(path), raw);
  for (const [p, r] of b.files) a.files.set(p, r);
  const reader = a.open();
  await reader.setRange([]);
  assert.deepEqual(JSON.parse(a.files.get(path)).records, []);
  assert.equal(reader.pending, false);
});

test("a damaged archive keeps its body pending without blocking independent files or retiring a live task", async () => {
  const d = device(),
    id = d.j.createTodo("保留原文");
  const task = d.j.snapshot(s).todos[0];
  d.j.check(date, "h0", 2);
  await d.j.reload(true);
  const month = [...d.files.keys()].find((p) => p.endsWith("2025-01.json"));
  const active = [...d.files.keys()].find((p) => p.endsWith("todos.json"));
  const before = d.files.get(month);
  d.files.set(month, "{");
  d.j.saveTodo(id, { ...task, completed: date });
  d.j.createTodo("新任务");
  d.j.check("2025-02-02", "h0", 2);
  await d.j.reload(true);
  assert.ok(d.j.pending && d.j.failed);
  assert.match(d.files.get(active), /保留原文/);
  assert.match(d.files.get(active), /新任务/);
  assert.ok([...d.files.keys()].some((p) => p.endsWith("2025-02.json")));
  d.files.set(month, before);
  await d.j.reload(true);
  assert.ok(!d.j.pending && !d.j.failed);
  assert.doesNotMatch(d.files.get(active), /保留原文/);
  assert.match(d.files.get(month), /保留原文/);
});
