import { test } from "node:test";
import assert from "node:assert/strict";
import { TimerJournal, project, uid, timerFile } from "../src/journal.ts";
import { initial, elapsed, pause, fresh, finish } from "../src/model.ts";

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
      assert(timerFile(path));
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
    new TimerJournal(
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
test("two vaults: delayed handoff, remote pause, resume, wake late and restart", async () => {
  const a = device(),
    b = device(),
    id = uid();
  a.j.record(id, start(), "live", "focus", T);
  await a.j.reload(true);
  const [path, raw] = [...a.files][0];
  b.files.set(path, raw);
  await b.j.reload(true);
  const seen = b.j.snapshot(s, T + 4 * M);
  assert.equal(seen.active, id);
  assert.equal(elapsed(seen.current, T + 4 * M), 4 * M);
  pause(seen.current, T + 4 * M);
  b.j.record(id, seen.current, "live", "focus", T + 4 * M);
  await b.j.reload(true);
  // A projected completion is reversible when a delayed pause arrives.
  assert.equal(a.j.snapshot(s, T + 30 * M).days[date].rounds, 1);
  const [bp, br] = [...b.files].find(([p]) => p !== path);
  a.files.set(bp, br);
  await a.j.reload(true);
  const paused = a.j.snapshot(s, T + 40 * M);
  assert.deepEqual(paused.days, {});
  assert.equal(paused.current.start, null);
  assert.equal(elapsed(paused.current, T + 40 * M), 4 * M);
  paused.current.start = T + 40 * M;
  a.j.record(id, paused.current, "live", "focus", T + 40 * M);
  await a.j.reload(true);
  b.files.set(path, a.files.get(path));
  await b.j.reload(true);
  assert.equal(b.j.snapshot(s, T + 61 * M - 1).active, id);
  for (const d of [a, b]) {
    const j = d.open();
    await j.reload(true);
    await j.reload(true);
    const result = j.snapshot(s, T + 61 * M);
    assert.equal(result.active, undefined);
    assert.equal(result.current.mode, "break");
    assert.deepEqual(result.days[date], { ms: 25 * M, rounds: 1, marks: {} });
  }
  b.files.set(path, raw);
  await b.j.reload(true);
  assert.equal(b.j.snapshot(s, T + 61 * M).days[date].rounds, 1);
  assert.equal(a.vault.writes + b.vault.writes, 3);
});
test("manual save, repeated reads and reset do not duplicate or credit discarded time", async () => {
  const a = device(),
    id = uid(),
    t = start("free");
  a.j.record(id, t, "live", "free", T);
  pause(t, T + 10 * M);
  a.j.record(id, t, "saved", "free", T + 10 * M);
  a.j.record(uid(), start("focus", T + 11 * M), "live", "focus", T + 11 * M);
  await a.j.reload(true);
  const state = a.j.snapshot(s, T + 23 * M);
  a.j.record(state.active, fresh("focus", s), "discarded", "free", T + 23 * M);
  await a.j.reload(true);
  await a.j.reload(true);
  const result = a.j.snapshot(s, T + 50 * M);
  assert.equal(result.active, undefined);
  assert.equal(result.current.mode, "free");
  assert.deepEqual(result.days[date], { ms: 10 * M, rounds: 0, marks: {} });
  assert.equal(a.files.size, 1);
});
test("offline queue survives restart, writes retry, malformed files remain intact", async () => {
  const a = device(),
    id = uid();
  a.vault.readonly = true;
  a.j.record(id, start(), "live", "focus", T);
  await a.j.reload(true);
  assert(a.j.failed && a.j.pending);
  assert.equal(a.errors.length, 1);
  a.j.close();
  a.vault.readonly = false;
  const j = a.open();
  await j.reload(true);
  assert(!j.failed && !j.pending);
  assert.equal(j.snapshot(s, T + M).active, id);
  const [path, raw] = [...a.files][0];
  a.files.set(path, "{");
  await j.reload(true);
  assert(j.failed);
  const t = start();
  pause(t, T + M);
  j.record(id, t, "live", "focus", T + M);
  await j.reload(true);
  assert.equal(a.files.get(path), "{");
  assert(j.pending);
  a.files.set(path, raw);
  await j.reload(true);
  assert(!j.pending && !j.failed);
  assert.equal(j.snapshot(s, T + M).current.start, null);
});
test("closed session beats stale resume regardless of delivery order", () => {
  const live = { writer: uid(), id: uid(), phase: "live", timer: start(), next: "focus", at: T + 12 * M };
  const saved = { ...structuredClone(live), phase: "saved", writer: uid(), at: T + 10 * M };
  pause(saved.timer, T + 10 * M);
  for (const records of [
    [live, saved],
    [saved, live, live],
  ]) {
    const out = project(records, s, T + 40 * M);
    assert.equal(out.active, undefined);
    assert.deepEqual(out.days[date], { ms: 10 * M, rounds: 0, marks: {} });
  }
});
