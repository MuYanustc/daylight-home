export type Mode = "focus" | "break" | "free";
export type Stage = 0 | 2;
export type Look = "auto" | "windows" | "mac" | "android";
export interface Todo {
  id: string;
  title: string;
  content?: string;
  created: number;
  completed: string | null;
  remindAt?: number;
}
// Before the cleanup hour (06:00 by default) yesterday's completions are still
// visible. A task checked after midnight belongs to today, even if it was
// created weeks ago.
export function visibleTodos(items: Todo[], now = new Date(), cutoffHour = 6) {
  const today = key(now);
  const cutoff = now.getHours() < cutoffHour ? shift(today, -1) : today;
  return items
    .filter((t) => !t.completed || t.completed >= cutoff)
    .sort(
      (a, b) =>
        Number(!!a.completed) - Number(!!b.completed) ||
        b.created - a.created ||
        a.id.localeCompare(b.id),
    );
}
export interface Habit {
  id: string;
  name: string;
  icon: string;
  archived?: boolean;
}
export interface HabitTimeline {
  since?: string;
  changes: Record<string, boolean>;
}
export interface Day {
  ms: number;
  rounds: number;
  marks: Record<string, Stage>;
}
export interface City {
  name: string;
  lat: number;
  lon: number;
}
export interface Settings {
  checkpointSeconds: number;
  focus: number;
  break: number;
  startup: boolean;
  hideHistoryFolder: boolean;
  look: Look;
  city?: City;
  memoPath?: string;
  chime?: boolean;
  autoBreak?: boolean;
  autoNext?: boolean;
  defaultMode?: "focus" | "free";
  cleanupHour?: number;
  attachmentPath?: string;
}
export interface Data {
  todos: Todo[];
  taskTime: Record<string, Record<string, number>>;
  settings: Settings;
  habits: Habit[];
  habitTimeline: Record<string, HabitTimeline>;
  days: Record<string, Day>;
}
export interface Timer {
  taskId?: string;
  mode: Mode;
  start: number | null;
  limit: number;
  // Paused work is kept separate until the session is actually saved.
  parts: Record<string, number>;
}
export const icons = [
  "book-open",
  "dumbbell",
  "pen-line",
  "droplets",
  "moon",
  "footprints",
  "music",
  "leaf",
];
export function initial(): Data {
  return {
    todos: [],
    taskTime: {},
    habitTimeline: {},
    settings: {
      focus: 25,
      break: 5,
      checkpointSeconds: 60,
      startup: true,
      hideHistoryFolder: true,
      look: "auto",
    },
    days: {},
    habits: ["阅读", "运动", "写作"].map((name, i) => ({ id: "h" + i, name, icon: icons[i] })),
  };
}
export const pad = (n: number) => String(n).padStart(2, "0");
export function key(d = new Date()) {
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
}
export function date(k: string) {
  return new Date(k + "T12:00:00");
}
export function shift(k: string, n: number) {
  const d = date(k);
  d.setDate(d.getDate() + n);
  return key(d);
}
export function weekStart(k: string) {
  return shift(k, -((date(k).getDay() + 6) % 7));
}
export function monthStart(k: string, delta = 0) {
  const d = date(k);
  return key(new Date(d.getFullYear(), d.getMonth() + delta, 1));
}
export function day(data: Data, k: string): Day {
  return data.days[k] ?? { ms: 0, rounds: 0, marks: {} };
}
export function mark(data: Data, k: string, id: string, stage: Stage) {
  const entry = day(data, k);
  if (stage === 2) entry.marks[id] = stage;
  else delete entry.marks[id];
  if (entry.ms || entry.rounds || Object.keys(entry.marks).length) data.days[k] = entry;
  else delete data.days[k];
}
export function fresh(mode: Mode, s: Settings): Timer {
  return { mode, start: null, limit: mode === "free" ? 0 : s[mode] * 60000, parts: {} };
}
export function banked(t: Timer) {
  return Object.values(t.parts).reduce((a, b) => a + b, 0);
}
export function elapsed(t: Timer, now: number) {
  const total = banked(t) + (t.start === null ? 0 : Math.max(0, now - t.start));
  return t.limit ? Math.min(total, t.limit) : total;
}
export function due(t: Timer, now: number) {
  return t.start !== null && t.limit > 0 && elapsed(t, now) >= t.limit;
}
export function pause(t: Timer, now: number) {
  if (t.start === null) return;
  let cursor = t.start;
  const stop = cursor + (elapsed(t, now) - banked(t));
  while (cursor < stop) {
    const current = new Date(cursor);
    const end = new Date(cursor);
    end.setHours(24, 0, 0, 0);
    const next = Math.min(end.getTime(), stop);
    const k = key(current);
    t.parts[k] = (t.parts[k] || 0) + next - cursor;
    cursor = next;
  }
  t.start = null;
}
export const MIN_FOCUS_MS = 10 * 60_000;
export function qualifies(t: Timer) {
  return t.mode !== "break" && banked(t) >= MIN_FOCUS_MS;
}
export function finish(t: Timer, data: Data, now: number) {
  pause(t, now);
  if (qualifies(t)) {
    for (const [k, ms] of Object.entries(t.parts)) {
      const entry = day(data, k);
      entry.ms += ms;
      data.days[k] = entry;
    }
  }
  const complete = t.limit > 0 && banked(t) >= t.limit;
  if (complete && qualifies(t)) {
    const k = Object.keys(t.parts).sort().pop()!;
    data.days[k].rounds++;
  }
  return fresh(t.mode === "break" ? "focus" : complete ? "break" : t.mode, data.settings);
}
export function clock(ms: number, up = false) {
  const seconds = Math.max(0, up ? Math.floor(ms / 1000) : Math.ceil(ms / 1000));
  return (
    (seconds >= 3600 ? pad(Math.floor(seconds / 3600)) + ":" : "") +
    pad(Math.floor(seconds / 60) % 60) +
    ":" +
    pad(seconds % 60)
  );
}
export function duration(ms: number) {
  const m = Math.floor(ms / 60000);
  if (m === 0 && ms > 0) return "< 1 分钟";
  return (
    (m >= 60 ? Math.floor(m / 60) + " 小时 " : "") + (m % 60 || !m ? (m % 60) + " 分钟" : "")
  ).trim();
}

export function taskTime(data: Data, id: string, today = key()) {
  const parts = data.taskTime[id] ?? {};
  return { today: parts[today] ?? 0, total: Object.values(parts).reduce((a, b) => a + b, 0) };
}
export function compactTime(ms: number) {
  const m = Math.floor(ms / 60000);
  return m >= 60 ? Math.floor(m / 60) + "h" + (m % 60 ? " " + (m % 60) + "m" : "") : m + "m";
}
export function reminderText(at: number, now = new Date()) {
  const d = new Date(at),
    k = key(d);
  const label =
    k === key(now)
      ? "今天"
      : k === shift(key(now), 1)
        ? "明天"
        : (d.getFullYear() === now.getFullYear() ? "" : d.getFullYear() + "年") +
          (d.getMonth() + 1) +
          "月" +
          d.getDate() +
          "日";
  return label + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}
