import type { App } from "obsidian";
import {
  type Data,
  type Habit,
  type Settings,
  type Stage,
  type Timer,
  type Todo,
  initial,
  icons,
  key,
  date,
  mark,
  qualifies,
  banked,
  MIN_FOCUS_MS,
} from "./model.ts";
import { type Frame, decode as decodeOld, project } from "./legacy.ts";

// Keep the live timer in local storage. Only history changes can enter this journal.
const DIR = "Daylight",
  CACHE = "daylight-home-history-v2";
const ID = /^[a-f0-9]{24}$/;
export const historyFile = (path: string) => /^Daylight\/(timer|history)-[a-f0-9]{24}\.json$/.test(path);
export function uid() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
type Event =
  | { kind: "todo"; id: string; task: Todo | null }
  | { kind: "focus"; id: string; parts: Timer["parts"]; round: boolean }
  | { kind: "habit"; habit: Habit }
  | { kind: "mark"; day: string; id: string; stage: Stage }
  | { kind: "legacy"; day: string; ms: number; rounds: number };
type Item = Event & { at: number; writer: string };
interface Local {
  writer: string;
  pending: Item[];
  migrated?: boolean;
  deletedHabits?: string[];
  publishDeletion?: boolean;
}
const fileName = (writer: string) => DIR + "/history-" + writer + ".json";
const validDay = (v: string) =>
  typeof v === "string" && v >= "1900-01-01" && /^\d{4}-\d\d-\d\d$/.test(v) && key(date(v)) === v;
const validHabit = (id: string) => typeof id === "string" && /^h[a-zA-Z0-9_-]{1,64}$/.test(id);
// Old journals used 1 for partial progress. Preserve the timestamp of the
// unchecked event so an older completed mark cannot reappear after sync.
function binaryStage(value: Stage | 1): Stage {
  return value === 1 ? 0 : value;
}
function readRecord(e: Item): Item {
  return e?.kind === "mark" ? { ...e, stage: binaryStage(e.stage) } : e;
}
function valid(e: Item, writer: string) {
  if (
    !e ||
    e.writer !== writer ||
    !Number.isSafeInteger(e.at) ||
    e.at < 0 ||
    e.at > Date.now() + 86400000
  )
    return false;
  switch (e.kind) {
    case "todo": {
      const t = e.task;
      return (
        typeof e.id === "string" &&
        ID.test(e.id) &&
        (t === null ||
          (t?.id === e.id &&
            typeof t.title === "string" &&
            !!t.title.trim() &&
            t.title.length <= 240 &&
            Number.isSafeInteger(t.created) &&
            t.created >= 0 &&
            (t.completed === null || validDay(t.completed))))
      );
    }
    case "habit":
      return (
        validHabit(e.habit?.id) &&
        typeof e.habit.name === "string" &&
        e.habit.name.length > 0 &&
        e.habit.name.length <= 100 &&
        icons.includes(e.habit.icon) &&
        (e.habit.archived === undefined || typeof e.habit.archived === "boolean")
      );
    case "mark":
      return validHabit(e.id) && validDay(e.day) && [0, 2].includes(e.stage);
    case "legacy":
      return (
        validDay(e.day) &&
        Number.isSafeInteger(e.ms) &&
        e.ms >= MIN_FOCUS_MS &&
        Number.isSafeInteger(e.rounds) &&
        e.rounds >= 0
      );
    case "focus":
      return (
        typeof e.id === "string" &&
        ID.test(e.id) &&
        typeof e.round === "boolean" &&
        e.parts &&
        typeof e.parts === "object" &&
        !Array.isArray(e.parts) &&
        Object.entries(e.parts).every(
          ([d, n]) => validDay(d) && Number.isSafeInteger(n) && n > 0 && n <= 2 * 86400000,
        ) &&
        Object.values(e.parts).reduce((a, b) => a + b, 0) >= MIN_FOCUS_MS
      );
    default:
      return false;
  }
}
function validDeletions(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.every(validHabit);
}
function removed(e: Event, deleted: Set<string>) {
  return e.kind === "habit" ? deleted.has(e.habit.id) : e.kind === "mark" && deleted.has(e.id);
}
// Optional metadata keeps version 2 records readable by older releases.
function decode(raw: string, path: string): { records: Item[]; deletedHabits: string[] } {
  const j = JSON.parse(raw);
  if (Array.isArray(j?.records)) j.records = j.records.map(readRecord);
  if (
    j?.version !== 2 ||
    !ID.test(j.writer) ||
    fileName(j.writer) !== path ||
    (j.deletedHabits !== undefined && !validDeletions(j.deletedHabits)) ||
    !Array.isArray(j.records) ||
    !j.records.every((r: Item) => valid(r, j.writer)) ||
    (j.todos !== undefined &&
      (!Array.isArray(j.todos) || !j.todos.every((r: Item) => r?.kind === "todo" && valid(r, j.writer))))
  )
    throw Error("Invalid history");
  return { records: j.records.concat(j.todos ?? []), deletedHabits: j.deletedHabits ?? [] };
}
function identity(e: Item) {
  switch (e.kind) {
    case "todo":
      return "t:" + e.id;
    case "habit":
      return "h:" + e.habit.id;
    case "mark":
      return "m:" + e.id + ":" + e.day;
    case "legacy":
      return "d:" + e.day;
    case "focus":
      return "f:" + e.id;
  }
}
function winners(entries: Item[]) {
  const byId = new Map<string, Item>();
  for (const e of entries) {
    const k = identity(e),
      prev = byId.get(k);
    // 0.1 stored daily aggregates without IDs. Never add copies of the same day.
    if (
      !prev ||
      (e.kind === "legacy" && prev.kind === "legacy"
        ? (e.ms - prev.ms || e.rounds - prev.rounds) > 0
        : e.at > prev.at || (e.at === prev.at && e.writer > prev.writer))
    )
      byId.set(k, e);
  }
  return [...byId.values()];
}
export class History {
  private app: App;
  private changed: () => void;
  private warning: (message: string) => void;
  private local: Local;
  // Deletion always wins over a stale edit, even with a newer timestamp.
  private deleted: Set<string>;
  private writtenDeletes = new Set<string>();
  private files = new Map<string, Item[]>();
  private old = new Map<string, Frame[]>();
  private seen = new Map<string, string>();
  private task = Promise.resolve();
  private lastAt = 0;
  private closed = false;
  private warned = false;
  private unreadable = false;
  get pending() {
    // A device that only reads history should not create a journal on sync.
    const ownJournal = this.local.publishDeletion || this.files.has(fileName(this.local.writer));
    return (
      this.local.pending.length > 0 || (ownJournal && this.deleted.size !== this.writtenDeletes.size)
    );
  }
  get failed() {
    return this.warned;
  }
  get count() {
    return this.files.size + this.old.size;
  }
  constructor(app: App, changed: () => void, warning: (s: string) => void) {
    this.app = app;
    this.changed = changed;
    this.warning = warning;
    this.local = app.loadLocalStorage(CACHE) ?? { writer: uid(), pending: [] };
    if (!ID.test(this.local.writer) || !Array.isArray(this.local.pending))
      throw Error("Invalid local history");
    if (!validDeletions(this.local.deletedHabits ?? [])) throw Error("Invalid deleted habits");
    this.local.pending = this.local.pending.map(readRecord);
    this.deleted = new Set(this.local.deletedHabits);
    this.lastAt = this.local.pending.reduce((n, e) => Math.max(n, e.at), 0);
  }
  private rememberDeletes(ids: string[], publish = false) {
    const before = this.deleted.size;
    for (const id of ids) this.deleted.add(id);
    if (before === this.deleted.size) return false;
    if (publish) this.local.publishDeletion = true;
    this.local.deletedHabits = [...this.deleted];
    this.local.pending = this.local.pending.filter((e) => !removed(e, this.deleted));
    this.persist();
    return true;
  }
  private persist() {
    this.app.saveLocalStorage(CACHE, this.local);
  }
  // Import 0.1 data once per installation. Its low priority lets later corrections win.
  migrate(data: Data) {
    if (this.local.migrated) return;
    const seed: Event[] = [];
    const defaults = initial().habits;
    for (const h of data.habits)
      if (!defaults.some((x) => x.id === h.id && x.icon === h.icon && x.name === h.name && !h.archived))
        seed.push({ kind: "habit", habit: { ...h } });
    for (const [day, d] of Object.entries(data.days)) {
      if (d.ms >= MIN_FOCUS_MS) seed.push({ kind: "legacy", day, ms: d.ms, rounds: d.rounds });
      for (const [id, stage] of Object.entries(d.marks))
        seed.push({ kind: "mark", day, id, stage: binaryStage(stage) });
    }
    this.local.migrated = true;
    const safe = seed.filter((e) =>
      valid({ ...e, writer: this.local.writer, at: 1 }, this.local.writer),
    );
    if (safe.length !== seed.length)
      this.warning("部分旧数据格式异常，已跳过。原始数据仍保留在插件目录。");
    if (safe.length) this.add(safe, true);
    else this.persist();
  }
  snapshot(settings: Settings) {
    const entries = winners([...this.files.values()].flat().concat(this.local.pending));
    const data = initial();
    data.settings = settings;
    const habits = new Map(data.habits.map((h) => [h.id, h]));
    for (const id of this.deleted) habits.delete(id);
    const legacy = [...this.old.values()].flat();
    if (legacy.length) data.days = project(legacy, settings, Date.now());
    const add = (d: string, ms: number, rounds: number) => {
      const entry = (data.days[d] ??= { ms: 0, rounds: 0, marks: {} });
      entry.ms += ms;
      entry.rounds += rounds;
    };
    for (const e of entries) {
      this.lastAt = Math.max(this.lastAt, e.at);
      if (removed(e, this.deleted)) continue;
      switch (e.kind) {
        case "todo":
          if (e.task) data.todos.push({ ...e.task });
          break;
        case "focus": {
          const last = Object.keys(e.parts).sort().pop();
          for (const [d, ms] of Object.entries(e.parts)) add(d, ms, Number(e.round && d === last));
          break;
        }
        case "legacy":
          add(e.day, e.ms, e.rounds);
          break;
        case "habit":
          habits.set(e.habit.id, { ...e.habit });
          break;
        case "mark":
          mark(data, e.day, e.id, e.stage);
          break;
      }
    }
    data.habits = [...habits.values()].sort(
      (a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id),
    );
    return data;
  }
  createTodo(title: string) {
    const id = uid();
    this.saveTodo(id, { id, title: title.trim(), created: Date.now(), completed: null });
  }
  saveTodo(id: string, task: Todo | null) {
    this.add([{ kind: "todo", id, task: task && { ...task } }]);
  }
  saveFocus(id: string, t: Timer) {
    if (t.start !== null || !qualifies(t)) return;
    this.add([
      { kind: "focus", id, parts: { ...t.parts }, round: t.mode === "focus" && banked(t) >= t.limit },
    ]);
  }
  deleteHabit(id: string) {
    if (!validHabit(id)) throw Error("Invalid habit ID");
    if (!this.rememberDeletes([id], true)) return;
    this.changed();
    void this.queue(false, false);
  }
  edit(h: Habit) {
    this.add([
      { kind: "habit", habit: { id: h.id, name: h.name, icon: h.icon, archived: !!h.archived } },
    ]);
  }
  check(day: string, id: string, stage: Stage) {
    this.add([{ kind: "mark", day, id, stage: binaryStage(stage) }]);
  }
  private add(events: Event[], seed = false) {
    const batch = events.map((e) => ({
      ...e,
      writer: this.local.writer,
      at: seed ? 1 : (this.lastAt = Math.max(this.lastAt + 1, Date.now())),
    }));
    if (!batch.every((e) => valid(e, this.local.writer))) throw Error("Invalid history entry");
    const kept = batch.filter((e) => !removed(e, this.deleted));
    this.local.pending = winners([...this.local.pending, ...kept]);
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
          this.warning("历史文件读写失败，已保留本机记录。请检查 Daylight 文件夹。");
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
    const paths = (await adapter.list(DIR)).files.filter(historyFile);
    let changed = false,
      bad = false;
    for (const path of paths) {
      try {
        const meta = await adapter.stat(path);
        if (!meta) continue;
        const marker = meta.mtime + ":" + meta.size;
        if (!force && this.seen.get(path) === marker) continue;
        const content = await adapter.read(path);
        if (path.startsWith("Daylight/timer-")) {
          this.old.set(path, decodeOld(content, path).records);
          this.seen.set(path, marker);
          changed = true;
          continue;
        }
        const { records, deletedHabits } = decode(content, path);
        if (this.rememberDeletes(deletedHabits)) changed = true;
        if (path === fileName(this.local.writer)) {
          this.writtenDeletes = new Set(deletedHabits);
          // An old client may have put marks back in this device's journal.
          if (records.some((e) => removed(e, this.deleted))) this.writtenDeletes.clear();
        }
        // Sync can temporarily deliver an older revision of a file.
        const prev = this.files.get(path) ?? [];
        const merged = winners([...prev, ...records]);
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
    if (bad && !this.warned && !this.closed) this.warning("有历史文件暂时无法读取，稍后自动重试。");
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
    const encode = (old: Item[]) => {
      const entries = winners([...(this.files.get(path) ?? []), ...old, ...batch]).filter(
        (e) => !removed(e, this.deleted),
      );
      // Older readers reject unknown event kinds in records. Keep tasks separate.
      const todos = entries.filter((e) => e.kind === "todo");
      return JSON.stringify({
        deletedHabits: this.deleted.size ? [...this.deleted] : undefined,
        version: 2,
        writer,
        records: entries.filter((e) => e.kind !== "todo"),
        todos: todos.length ? todos : undefined,
      });
    };
    const file = vault.getFileByPath(path);
    let raw: string;
    if (file)
      raw = await vault.process(file, (existing) => {
        const { records, deletedHabits } = decode(existing, path);
        this.rememberDeletes(deletedHabits);
        return encode(records);
      });
    else {
      if (await vault.adapter.exists(path)) throw Error("Waiting for vault index");
      raw = encode([]);
      await vault.create(path, raw);
    }
    const saved = decode(raw, path);
    this.writtenDeletes = new Set(saved.deletedHabits);
    this.files.set(path, saved.records);
    if (this.deleted.size === this.writtenDeletes.size) delete this.local.publishDeletion;
    this.local.pending = this.local.pending.filter((r) => !batch.includes(r));
    this.persist();
    return true;
  }
}
