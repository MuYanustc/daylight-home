import type { App } from "obsidian";
import {
  type Timer,
  type Mode,
  type Settings,
  banked,
  finish,
  initial,
  fresh,
  elapsed,
} from "./model.ts";

// Nutstore synchronizes regular vault files, but may exclude .obsidian/plugins.
// A writer only updates its own file. A session keeps its ID across handoffs.
const DIR = "Daylight",
  CACHE = "daylight-home-journal-v1";
const ID = /^[a-f0-9]{24}$/;
export const timerFile = (path: string) => /^Daylight\/timer-[0-9a-f]{24}\.json$/.test(path);
export function uid() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
export type Phase = "live" | "saved" | "discarded";
export interface Frame {
  id: string;
  writer: string;
  at: number;
  phase: Phase;
  timer: Timer;
  next: Mode;
}
interface Journal {
  version: 1;
  writer: string;
  records: Frame[];
}
interface Local {
  writer: string;
  pending: Frame[];
}
const validMode = (m: Mode) => ["break", "free", "focus"].includes(m);
const validTime = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < 8640000000000000;
function valid(r: Frame, writer: string) {
  const t = r?.timer;
  return (
    r?.writer === writer &&
    ID.test(r.id) &&
    validTime(r.at) &&
    r.at <= Date.now() + 86400000 &&
    ["live", "saved", "discarded"].includes(r.phase) &&
    validMode(r.next) &&
    t &&
    validMode(t.mode) &&
    (t.mode === "free"
      ? t.limit === 0
      : Number.isSafeInteger(t.limit) && t.limit >= 60000 && t.limit <= 10800000) &&
    (t.start === null || (r.phase === "live" && validTime(t.start) && t.start <= r.at)) &&
    t.parts &&
    typeof t.parts === "object" &&
    !Array.isArray(t.parts) &&
    Object.entries(t.parts).every(
      ([k, n]) => /^\d{4}-\d\d-\d\d$/.test(k) && Number.isSafeInteger(n) && n > 0 && n <= 2 * 86400000,
    ) &&
    (!t.limit || banked(t) <= t.limit)
  );
}
function decode(raw: string, path: string): Journal {
  const j: Journal = JSON.parse(raw);
  if (
    j?.version !== 1 ||
    !ID.test(j.writer) ||
    path !== fileName(j.writer) ||
    !Array.isArray(j.records) ||
    !j.records.every((r) => valid(r, j.writer))
  )
    throw Error("Invalid Daylight journal");
  return j;
}
const fileName = (writer: string) => DIR + "/timer-" + writer + ".json";
const priority = (r: Frame) => (r.phase === "live" ? 0 : 1);
function compare(a: Frame, b: Frame) {
  return (
    a.at - b.at ||
    priority(a) - priority(b) ||
    (a.writer > b.writer ? 1 : a.writer < b.writer ? -1 : 0) ||
    (a.id > b.id ? 1 : a.id < b.id ? -1 : 0)
  );
}
function winners(records: Frame[]) {
  const ids = new Map<string, Frame>();
  for (const r of records) {
    const prev = ids.get(r.id);
    // A stale device cannot reopen a session that another device has closed.
    if (!prev || (priority(r) - priority(prev) || compare(r, prev)) > 0) ids.set(r.id, r);
  }
  return [...ids.values()].sort(compare);
}
export const copyTimer = (t: Timer): Timer => ({ ...t, parts: { ...t.parts } });
export function due(t: Timer, now: number) {
  return t.start !== null && t.limit > 0 && elapsed(t, now) >= t.limit;
}
// Completion follows the absolute deadline. No auto-write from a sleeping device
// can overwrite a pause issued on a different device.
export function project(records: Frame[], s: Settings, now: number) {
  const all = winners(records),
    last = all[all.length - 1] as Frame | undefined;
  const summary = initial();
  summary.settings = s;
  let current = fresh("focus", s),
    active: string | undefined;
  for (let i = 0; i < all.length; i++) {
    const r = all[i],
      t = copyTimer(r.timer);
    // Don't settle an abandoned timer over a second device's new session.
    const until = Math.min(now, all[i + 1]?.at ?? now);
    if (r.phase === "saved" || (r.phase === "live" && due(t, until))) {
      current = finish(t, summary, until);
    } else if (r.phase === "discarded") current = fresh(r.next, s);
    else if (r === last) {
      current = t;
      active = r.id;
    }
  }
  return {
    current,
    active,
    days: summary.days,
    latest: last,
    stamp: last ? [last.id, last.writer, last.at, active ?? "ended"].join(":") : "",
  };
}

export class TimerJournal {
  private local: Local;
  private files = new Map<string, Frame[]>();
  private seen = new Map<string, string>();
  private task = Promise.resolve();
  private lastAt = 0;
  private closed = false;
  private app: App;
  private changed: () => void;
  private warning: (message: string) => void;
  private warned = false;
  private unreadable = false;
  get pending() {
    return this.local.pending.length > 0;
  }
  get failed() {
    return this.warned;
  }
  get count() {
    return this.files.size;
  }
  private latest?: Frame;
  get lastAction() {
    if (!this.latest) return "";
    const who = this.latest.writer === this.local.writer ? "本机" : "其他设备";
    return "上次操作来自" + who + "，时间为 " + new Date(this.latest.at).toLocaleString() + "。";
  }
  constructor(app: App, changed: () => void, warning: (s: string) => void) {
    this.app = app;
    this.changed = changed;
    this.warning = warning;
    this.local = app.loadLocalStorage(CACHE) ?? { writer: uid(), pending: [] };
    if (!ID.test(this.local.writer) || !Array.isArray(this.local.pending))
      throw Error("Invalid local timer cache");
    this.lastAt = this.local.pending.reduce((n, r) => Math.max(n, r.at), 0);
    this.persist();
  }
  private persist() {
    this.app.saveLocalStorage(CACHE, this.local);
  }
  snapshot(s: Settings, now = Date.now()) {
    const entries = [...this.files.values()].flat().concat(this.local.pending);
    const state = project(entries, s, now);
    this.latest = state.latest;
    this.lastAt = Math.max(this.lastAt, state.latest?.at ?? 0);
    return state;
  }
  record(id: string, t: Timer, phase: Phase, next: Mode = t.mode, now = Date.now()) {
    this.lastAt = Math.max(now, this.lastAt + 1);
    const frame: Frame = {
      id,
      writer: this.local.writer,
      at: this.lastAt,
      phase,
      next,
      timer: copyTimer(t),
    };
    this.local.pending = winners([...this.local.pending, frame]);
    this.persist();
    this.changed();
    void this.queue(false, false);
  }
  close() {
    this.closed = true;
  }
  reload(force = false) {
    return this.queue(true, force);
  }
  private queue(scan: boolean, force: boolean) {
    this.task = this.task
      .then(async () => {
        const previous = this.warned;
        const changed = scan && (await this.readFiles(force));
        const wrote = await this.flush();
        this.warned = this.unreadable;
        if (!this.closed && (changed || wrote || previous !== this.warned)) this.changed();
      })
      .catch(() => {
        if (!this.closed && !this.warned)
          this.warning("计时文件读写失败，已保留本机记录。请检查 Daylight 文件夹。");
        this.warned = true;
        if (!this.closed) this.changed();
      });
    return this.task;
  }
  private async readFiles(force: boolean) {
    const adapter = this.app.vault.adapter;
    if (!(await adapter.exists(DIR))) {
      this.unreadable = false;
      return false;
    }
    const paths = (await adapter.list(DIR)).files.filter(timerFile);
    let changed = false,
      bad = false;
    for (const path of paths) {
      try {
        const meta = await adapter.stat(path);
        if (!meta) continue;
        const marker = meta.mtime + ":" + meta.size;
        if (!force && this.seen.get(path) === marker) continue;
        const j = decode(await adapter.read(path), path);
        // Sync can temporarily deliver an older revision of a file.
        const prev = this.files.get(path) ?? [];
        const merged = winners([...prev, ...j.records]);
        if (
          !this.files.has(path) ||
          merged.length !== prev.length ||
          merged.some((v, i) => v !== prev[i])
        ) {
          this.files.set(path, merged);
          changed = true;
        }
        this.seen.set(path, marker);
      } catch {
        bad = true;
      }
    }
    this.unreadable = bad;
    if (bad && !this.warned && !this.closed) this.warning("有计时文件暂时无法读取，稍后自动重试。");
    return changed;
  }
  private async flush() {
    if (!this.pending) return false;
    const { vault } = this.app;
    const writer = this.local.writer,
      path = fileName(writer);
    const batch = this.local.pending.slice();
    if (!(await vault.adapter.exists(DIR))) {
      try {
        await vault.createFolder(DIR);
      } catch (e) {
        if (!(await vault.adapter.exists(DIR))) throw e;
      }
    }
    const encode = (old: Frame[]) =>
      JSON.stringify({
        version: 1,
        writer,
        records: winners([...(this.files.get(path) ?? []), ...old, ...batch]),
      });
    const file = vault.getFileByPath(path);
    let raw: string;
    if (file) raw = await vault.process(file, (existing) => encode(decode(existing, path).records));
    else {
      if (await vault.adapter.exists(path)) throw Error("Waiting for vault index");
      raw = encode([]);
      await vault.create(path, raw);
    }
    this.files.set(path, decode(raw, path).records);
    this.local.pending = this.local.pending.filter((r) => !batch.includes(r));
    this.persist();
    return true;
  }
}
