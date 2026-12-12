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
