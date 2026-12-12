import { type Timer, type Mode, type Settings, banked, finish, initial, due } from "./model.ts";

// Read-only support for completed sessions from 0.2.0.
const ID = /^[a-f0-9]{24}$/;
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
export function decode(raw: string, path: string): Journal {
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
const fileName = (writer: string) => "Daylight/timer-" + writer + ".json";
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
const copyTimer = (t: Timer): Timer => ({ ...t, parts: { ...t.parts } });

// Completion follows the absolute deadline. No auto-write from a sleeping device
// can overwrite a pause issued on a different device.
export function project(records: Frame[], s: Settings, now: number) {
  const all = winners(records);
  const summary = initial();
  summary.settings = s;
  for (let i = 0; i < all.length; i++) {
    const r = all[i],
      t = copyTimer(r.timer);
    // Don't settle an abandoned timer over a second device's new session.
    const until = Math.min(now, all[i + 1]?.at ?? now);
    if (r.phase === "saved" || (r.phase === "live" && due(t, until))) {
      finish(t, summary, until);
    }
  }
  return summary.days;
}
