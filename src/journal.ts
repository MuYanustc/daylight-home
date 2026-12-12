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
  monthStart,
  visibleTodos,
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
const DEVICES = DIR + "/devices";
const SHARD =
  /^Daylight\/devices\/([a-f0-9]{24})\/(habits|todos|history\/(\d{4}-(?:0[1-9]|1[012])))\.json$/;
const base = (writer: string) => DEVICES + "/" + writer + "/";
const monthly = (writer: string, month: string) => base(writer) + "history/" + month + ".json";
export const historyFile = (path: string) =>
  SHARD.test(path) || /^Daylight\/(timer|history)-[a-f0-9]{24}\.json$/.test(path);
export function uid() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
type Event =
  | { kind: "todo"; id: string; task: Todo | null }
  | { kind: "focus"; id: string; taskId?: string; span?: number; parts: Timer["parts"]; round: boolean }
  | { kind: "habit"; habit: Habit }
  | { kind: "availability"; id: string; day: string; active: boolean; since?: string }
  | { kind: "mark"; day: string; id: string; stage: Stage }
  | { kind: "legacy"; day: string; ms: number; rounds: number };
type Item = Event & { at: number; writer: string };
interface Local {
  writer: string;
  pending: Item[];
  migrated?: boolean;
  deletedHabits?: string[];
  publishDeletion?: boolean;
  purge?: boolean;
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
    case "availability":
      return (
        validHabit(e.id) &&
        validDay(e.day) &&
        typeof e.active === "boolean" &&
        (e.since === undefined || (validDay(e.since) && e.since <= e.day))
      );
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
            (t.remindAt === undefined ||
              (Number.isSafeInteger(t.remindAt) && t.remindAt > 0 && t.remindAt < 8640000000000000)) &&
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
        (e.taskId === undefined || (typeof e.taskId === "string" && ID.test(e.taskId))) &&
        typeof e.round === "boolean" &&
        e.parts &&
        typeof e.parts === "object" &&
        !Array.isArray(e.parts) &&
        Object.entries(e.parts).every(
          ([d, n]) => validDay(d) && Number.isSafeInteger(n) && n > 0 && n <= 2 * 86400000,
        ) &&
        (Object.values(e.parts).reduce((a, b) => a + b, 0) >= MIN_FOCUS_MS ||
          (Number.isSafeInteger(e.span) && e.span! >= MIN_FOCUS_MS))
      );
    default:
      return false;
  }
}
function validDeletions(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.every(validHabit);
}
function removed(e: Event, deleted: Set<string>) {
  return e.kind === "habit"
    ? deleted.has(e.habit.id)
    : (e.kind === "mark" || e.kind === "availability") && deleted.has(e.id);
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
    (j.availability !== undefined &&
      (!Array.isArray(j.availability) ||
        !j.availability.every((r: Item) => r?.kind === "availability" && valid(r, j.writer)))) ||
    (j.todos !== undefined &&
      (!Array.isArray(j.todos) || !j.todos.every((r: Item) => r?.kind === "todo" && valid(r, j.writer))))
  )
    throw Error("Invalid history");
  return {
    records: j.records.concat(j.todos ?? [], j.availability ?? []),
    deletedHabits: j.deletedHabits ?? [],
  };
}
function identity(e: Item) {
  switch (e.kind) {
    case "availability":
      return "a:" + e.id + ":" + e.day;
    case "todo":
      return "t:" + e.id;
    case "habit":
      return "h:" + e.habit.id;
    case "mark":
      return "m:" + e.id + ":" + e.day;
    case "legacy":
      return "d:" + e.day;
    case "focus":
      return "f:" + e.id + ":" + Object.keys(e.parts).sort()[0].slice(0, 7);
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
        : e.at > prev.at ||
          (e.at === prev.at &&
            (e.writer > prev.writer ||
              (e.writer === prev.writer &&
                e.kind === "todo" &&
                prev.kind === "todo" &&
                e.task !== null &&
                prev.task === null))))
    )
      byId.set(k, e);
  }
  return [...byId.values()];
}
type Links = Record<string, string[]>;
type Shard = { records: Item[]; deletedHabits: string[]; links: Links };
// Split only after qualifying the entire session. Its final day alone receives the round.
function split(e: Item): Item[] {
  if (e.kind !== "focus") return [e];
  const days = Object.keys(e.parts).sort();
  const first = days[0].slice(0, 7),
    last = days[days.length - 1].slice(0, 7);
  if (first === last) return [e];
  const parts = new Map<string, Record<string, number>>();
  for (const d of days) {
    const month = d.slice(0, 7);
    if (!parts.has(month)) parts.set(month, {});
    parts.get(month)![d] = e.parts[d];
  }
  const span = Object.values(e.parts).reduce((a, b) => a + b, 0);
  return [...parts].map(([month, part]) => ({
    ...e,
    parts: part,
    span,
    round: e.round && month === last,
  }));
}
function destination(e: Item) {
  const dir = base(e.writer);
  switch (e.kind) {
    case "habit":
    case "availability":
      return dir + "habits.json";
    case "todo":
      return e.task?.completed ? monthly(e.writer, e.task.completed.slice(0, 7)) : dir + "todos.json";
    case "focus":
      return monthly(e.writer, Object.keys(e.parts)[0].slice(0, 7));
    default:
      return monthly(e.writer, e.day.slice(0, 7));
  }
}
function decodeShard(raw: string, path: string): Shard {
  const match = SHARD.exec(path)!;
  const j = JSON.parse(raw),
    writer = match[1],
    kind = match[2];
  if (
    j?.version !== 3 ||
    j.writer !== writer ||
    j.file !== kind ||
    !Array.isArray(j.records) ||
    !j.records.every(
      (e: Item) =>
        valid(e, writer) &&
        destination(e) === path &&
        (e.kind !== "focus" || Object.keys(e.parts).every((d) => d.slice(0, 7) === match[3])),
    ) ||
    (j.deletedHabits !== undefined && (kind !== "habits" || !validDeletions(j.deletedHabits))) ||
    (j.closed !== undefined &&
      (kind !== "todos" || !j.closed || typeof j.closed !== "object" || Array.isArray(j.closed))) ||
    (j.links !== undefined &&
      (kind !== "todos" || !j.links || typeof j.links !== "object" || Array.isArray(j.links)))
  )
    throw Error("Invalid shard");
  const links: Links = j.links ?? {};
  for (const [id, months] of Object.entries(links))
    if (
      !ID.test(id) ||
      !Array.isArray(months) ||
      !months.every((m) => typeof m === "string" && validDay(m + "-01"))
    )
      throw Error("Invalid task months");
  for (const [id, value] of Object.entries(j.closed ?? {})) {
    const record: Item = { kind: "todo", id, at: value as number, writer, task: null };
    if (!valid(record, writer)) throw Error("Invalid task marker");
    j.records.push(record);
  }
  return { records: j.records, deletedHabits: j.deletedHabits ?? [], links };
}
function mergeLinks(...sources: (Links | undefined)[]) {
  const out: Links = {};
  for (const source of sources)
    for (const [id, months] of Object.entries(source ?? {}))
      out[id] = [...new Set([...(out[id] ?? []), ...months])].sort();
  return out;
}
async function folders(app: App, path: string) {
  const v = app.vault;
  let parent = "";
  for (const segment of path.split("/").slice(0, -1)) {
    parent += (parent ? "/" : "") + segment;
    if (await v.adapter.exists(parent)) continue;
    try {
      await v.createFolder(parent);
    } catch (err) {
      if (!(await v.adapter.exists(parent))) throw err;
    }
  }
}
async function discover(app: App) {
  const a = app.vault.adapter;
  if (!(await a.exists(DIR))) return [];
  const root = await a.list(DIR);
  const paths = new Set(root.files.filter(historyFile));
  if (await a.exists(DEVICES)) {
    const devices = await a.list(DEVICES);
    for (const path of devices.folders) {
      if (!/^Daylight\/devices\/[a-f0-9]{24}$/.test(path)) continue;
      for (const file of (await a.list(path)).files) if (SHARD.test(file)) paths.add(file);
      if (await a.exists(path + "/history"))
        for (const file of (await a.list(path + "/history")).files)
          if (SHARD.test(file)) paths.add(file);
    }
  }
  return [...paths];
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
  private cleanup = new Set<string>();
  private retired = new Map<string, number>();
  private links = new Map<string, Links>();
  private months: Set<string> | null = null;
  private bad = new Set<string>();
  // null requests the full archive. A bounded view always includes the current and prior month.
  setRange(dates: string[] | null) {
    const next =
      dates === null
        ? null
        : new Set([key(), monthStart(key(), -1), ...dates].map((k) => k.slice(0, 7)));
    if (
      this.months === next ||
      (next &&
        this.months &&
        next.size === this.months.size &&
        [...next].every((k) => this.months!.has(k)))
    )
      return this.task;
    this.months = next;
    return this.reload();
  }
  invalidate(path: string) {
    this.seen.delete(path);
  }

  private lastAt = 0;
  private closed = false;
  private warned = false;
  private unreadable = false;
  get pending() {
    // A device that only reads history should not create a journal on sync.
    const ownJournal =
      this.local.publishDeletion || this.files.has(base(this.local.writer) + "habits.json");
    return (
      this.local.pending.length > 0 ||
      this.cleanup.size > 0 ||
      !!this.local.purge ||
      (ownJournal && this.deleted.size !== this.writtenDeletes.size)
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
    this.local.pending = this.local.pending.map(readRecord).flatMap(split);
    this.deleted = new Set(this.local.deletedHabits);
    this.lastAt = this.local.pending.reduce((n, e) => Math.max(n, e.at), 0);
  }
  private rememberDeletes(ids: string[], publish = false) {
    const before = this.deleted.size;
    for (const id of ids) this.deleted.add(id);
    if (before === this.deleted.size) return false;
    if (publish) this.local.publishDeletion = true;
    this.local.purge = true;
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
    const lastEdit = new Map<string, string>();
    const earliestMark = new Map<string, string>();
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
          for (const [d, ms] of Object.entries(e.parts)) {
            add(d, ms, Number(e.round && d === last));
            if (e.taskId) {
              const days = (data.taskTime[e.taskId] ??= {});
              days[d] = (days[d] ?? 0) + ms;
            }
          }
          break;
        }
        case "legacy":
          add(e.day, e.ms, e.rounds);
          break;
        case "availability": {
          const life = (data.habitTimeline[e.id] ??= { changes: {} });
          if (e.since && (!life.since || e.since < life.since)) life.since = e.since;
          life.changes[e.day] = e.active;
          break;
        }
        case "habit":
          if (e.at > 1) lastEdit.set(e.habit.id, key(new Date(e.at)));
          habits.set(e.habit.id, { ...e.habit });
          break;
        case "mark":
          if (!earliestMark.has(e.id) || e.day < earliestMark.get(e.id)!) earliestMark.set(e.id, e.day);
          mark(data, e.day, e.id, e.stage);
          break;
      }
    }
    data.habits = [...habits.values()].sort(
      (a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id),
    );
    // Older journals kept only the last edit. IDs generated by the editor
    // encode creation time; legacy imports may only have dated check-ins.
    for (const h of data.habits) {
      const life = (data.habitTimeline[h.id] ??= { changes: {} });
      const edited = lastEdit.get(h.id);
      if (!life.since && !/^h[012]$/.test(h.id)) {
        const encoded = /^h([0-9a-z]{8,9})-[0-9a-z]+$/.exec(h.id);
        const time = encoded && parseInt(encoded[1], 36);
        life.since =
          time && time <= Date.now() + 86400000
            ? key(new Date(time))
            : (earliestMark.get(h.id) ?? edited);
      }
      if (!Object.keys(life.changes).length && h.archived) {
        life.inferredArchive = edited ?? life.since ?? "1900-01-01";
        life.changes[life.inferredArchive] = false;
      }
    }
    return data;
  }
  createTodo(title: string, remindAt?: number) {
    const id = uid();
    this.saveTodo(id, { id, title: title.trim(), created: Date.now(), completed: null, remindAt });
    return id;
  }
  saveTodo(id: string, task: Todo | null) {
    this.add([
      {
        kind: "todo",
        id,
        task: task && { ...task, remindAt: task.completed ? undefined : task.remindAt },
      },
    ]);
  }
  saveFocus(id: string, t: Timer) {
    if (t.start !== null || !qualifies(t)) return;
    this.add([
      {
        kind: "focus",
        id,
        taskId: t.taskId,
        parts: { ...t.parts },
        round: t.mode === "focus" && banked(t) >= t.limit,
      },
    ]);
  }
  deleteHabit(id: string) {
    if (!validHabit(id)) throw Error("Invalid habit ID");
    if (!this.rememberDeletes([id], true)) return;
    this.changed();
    void this.queue(true, false);
  }
  edit(h: Habit) {
    const current = this.snapshot(initial().settings);
    const old = current.habits.find((item) => item.id === h.id);
    const changes: Event[] = [
      { kind: "habit", habit: { id: h.id, name: h.name, icon: h.icon, archived: !!h.archived } },
    ];
    if (!old || !!old.archived !== !!h.archived) {
      const day = key();
      const life = current.habitTimeline[h.id];
      // Preserve an inferred legacy archive before a restore replaces its only timestamp.
      if (life?.inferredArchive && life.inferredArchive < day) {
        changes.push({ kind: "availability", id: h.id, day: life.inferredArchive, active: false });
      }
      const since = old ? life?.since : day;
      changes.push({
        kind: "availability",
        id: h.id,
        day,
        active: !h.archived,
        since: since && since <= day ? since : undefined,
      });
    }
    this.add(changes);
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
    const kept = batch.flatMap(split).filter((e) => !removed(e, this.deleted));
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
        const changed = (scan || this.local.purge) && (await this.readFiles(force));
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
    const a = this.app.vault.adapter,
      paths = await discover(this.app);
    const own = base(this.local.writer);
    let changed = false;
    const loaded = new Set<string>();
    for (const path of this.bad) if (!paths.includes(path)) this.bad.delete(path);
    const read = async (path: string) => {
      if (loaded.has(path)) return;
      loaded.add(path);
      try {
        const meta = await a.stat(path);
        if (!meta) return;
        const marker = meta.mtime + ":" + meta.size;
        if (!force && !this.bad.has(path) && this.seen.get(path) === marker) return;
        const content = await a.read(path);
        if (path.startsWith(DIR + "/timer-")) {
          this.old.set(path, decodeOld(content, path).records);
          changed = true;
        } else {
          const shard = SHARD.exec(path);
          const data = shard ? decodeShard(content, path) : { ...decode(content, path), links: {} };
          if (this.rememberDeletes(data.deletedHabits)) changed = true;
          const records = data.records.flatMap(split);
          if (path === own + "habits.json") this.writtenDeletes = new Set(data.deletedHabits);
          if (path.startsWith(own) && records.some((e) => removed(e, this.deleted)))
            this.cleanup.add(path);
          if (shard?.[2] === "todos") this.links.set(path, mergeLinks(this.links.get(path), data.links));
          const prev = this.files.get(path) ?? [];
          const merged = winners([...prev, ...records]);
          if (
            !this.files.has(path) ||
            merged.length !== prev.length ||
            merged.some((e, i) => e !== prev[i])
          ) {
            this.files.set(path, merged);
            changed = true;
          }
        }
        this.seen.set(path, marker);
        this.bad.delete(path);
      } catch {
        this.bad.add(path);
      }
    };
    // Read status and compact completion markers before deciding which months are needed.
    const months = new Set<string>();
    for (const path of paths) {
      if (SHARD.exec(path)?.[3]) months.add(path);
      else await read(path);
    }
    // A different device may have completed a task we created. Discard our stale
    // title only after seeing a durable closing marker, never from a pending edit.
    const todoPath = own + "todos.json";
    this.retired.clear();
    const localTasks = this.files.get(todoPath) ?? [];
    if (localTasks.some((e) => e.kind === "todo" && e.task)) {
      const foreign = winners(
        [...this.files]
          .filter(([path]) => path.endsWith("/todos.json") && path !== todoPath)
          .flatMap(([, items]) => items),
      );
      const ended = new Map(
        foreign.flatMap((e) => (e.kind === "todo" && !e.task ? [[e.id, e] as const] : [])),
      );
      for (const item of localTasks) {
        if (item.kind !== "todo" || !item.task) continue;
        const remote = ended.get(item.id);
        if (remote && (remote.at > item.at || (remote.at === item.at && remote.writer > item.writer))) {
          this.retired.set(item.id, item.at);
          this.cleanup.add(todoPath);
        }
      }
    }
    const wanted = new Set<string>();
    for (const path of months) {
      const month = SHARD.exec(path)![3];
      if (!this.months || this.months.has(month)) wanted.add(path);
      if (wanted.has(path) || (this.local.purge && path.startsWith(own))) await read(path);
    }
    if (this.months) {
      // A task can live longer than the recent calendar window. Its index lists
      // just the months in which that device actually focused on the task.
      const state = winners(
        [...this.files.values()]
          .flat()
          .concat(this.local.pending)
          .filter((e) => e.kind === "todo"),
      );
      const live = visibleTodos(state.flatMap((e) => (e.kind === "todo" && e.task ? [e.task] : [])));
      for (const [file, links] of this.links) {
        const writer = SHARD.exec(file)![1];
        for (const task of live)
          for (const month of links[task.id] ?? []) {
            const path = monthly(writer, month);
            wanted.add(path);
            if (months.has(path)) await read(path);
          }
      }
    }
    for (const [path, items] of this.files) {
      if (path.startsWith(own) && items.some((e) => removed(e, this.deleted))) this.cleanup.add(path);
      if (this.months && SHARD.exec(path)?.[3] && !wanted.has(path) && !this.cleanup.has(path)) {
        this.files.delete(path);
        this.seen.delete(path);
        changed = true;
      }
    }
    this.unreadable = this.bad.size > 0;
    if (this.unreadable && !this.warned && !this.closed)
      this.warning("有历史文件暂时无法读取，稍后自动重试。");
    return changed;
  }
  private async flush() {
    if (!this.pending) return false;
    const writer = this.local.writer,
      own = base(writer);
    const batch = this.local.pending.slice();
    const jobs = new Map<string, Item[]>();
    const enqueue = (path: string, e?: Item) => {
      if (!jobs.has(path)) jobs.set(path, []);
      if (e) jobs.get(path)!.push(e);
    };
    const habitPath = own + "habits.json",
      todoPath = own + "todos.json";
    const links: Links = {};
    for (const e of batch) {
      const path = destination(e);
      if (!path.startsWith(own)) throw Error("Foreign pending entry");
      enqueue(path, e);
      if (e.kind === "todo" && e.task?.completed) {
        // Store the full text in the archive and only the winning timestamp in the live index.
        enqueue(todoPath, { ...e, task: null });
      }
      if (e.kind === "focus" && e.taskId) {
        const month = SHARD.exec(path)![3];
        if (!this.links.get(todoPath)?.[e.taskId]?.includes(month)) {
          (links[e.taskId] ??= []).push(month);
          enqueue(todoPath);
        }
      }
    }
    const deleting = this.deleted.size;
    if (
      this.local.publishDeletion ||
      (this.files.has(habitPath) && this.writtenDeletes.size !== deleting)
    )
      enqueue(habitPath);
    for (const path of this.cleanup) enqueue(path);
    // Publish habit tombstones first. Archive completed tasks before retiring their live copy.
    const order = (path: string) => (path === habitPath ? 0 : path === todoPath ? 2 : 1);
    const errors: unknown[] = [];
    const failed = new Set<string>();
    for (const [path, items] of [...jobs].sort(([a], [b]) => order(a) - order(b))) {
      // Never expose a completion marker until its matching body is durable.
      // A corrupt month must not prevent writes to unrelated files.
      let output = items;
      if (path === todoPath && failed.size) {
        const blocked = new Set(
          batch.flatMap((e) =>
            e.kind === "todo" && e.task?.completed && failed.has(destination(e)) ? [e.id] : [],
          ),
        );
        output = items.filter((e) => e.kind !== "todo" || !blocked.has(e.id));
        for (const [id, months] of Object.entries(links)) {
          links[id] = months.filter((m) => !failed.has(monthly(writer, m)));
          if (!links[id].length) delete links[id];
        }
        if (!output.length && !Object.keys(links).length) continue;
      }
      try {
        await this.writeShard(path, output, links);
      } catch (error) {
        errors.push(error);
        failed.add(path);
      }
    }
    if (errors.length) {
      const retry = new Set(
        batch.filter(
          (e) =>
            failed.has(destination(e)) ||
            (failed.has(todoPath) && (e.kind === "todo" || (e.kind === "focus" && !!e.taskId))),
        ),
      );
      this.local.pending = this.local.pending.filter((e) => !batch.includes(e) || retry.has(e));
      this.persist();
      throw errors[0];
    }
    if (deleting === this.deleted.size && !this.unreadable) delete this.local.purge;
    if (this.deleted.size === this.writtenDeletes.size) delete this.local.publishDeletion;
    const saved = new Set(batch);
    this.local.pending = this.local.pending.filter((e) => !saved.has(e));
    this.persist();
    return jobs.size > 0;
  }
  private async writeShard(path: string, batch: Item[], links: Links) {
    const writer = this.local.writer,
      kind = SHARD.exec(path)?.[2];
    if (!kind || !path.startsWith(base(writer))) throw Error("Invalid write target");
    const vault = this.app.vault;
    await folders(this.app, path);
    const encode = (previous?: string) => {
      const old = previous === undefined ? undefined : decodeShard(previous, path);
      if (old) this.rememberDeletes(old.deletedHabits);
      const entries = winners([
        ...(this.files.get(path) ?? []),
        ...(old?.records ?? []),
        ...batch,
      ]).filter((e) => !removed(e, this.deleted));
      const closed: Record<string, number> = {};
      const records = entries.filter((e) => {
        if (kind === "todos" && e.kind === "todo" && (!e.task || this.retired.get(e.id) === e.at)) {
          closed[e.id] = e.at;
          return false;
        }
        return true;
      });
      const index = kind === "todos" ? mergeLinks(this.links.get(path), old?.links, links) : {};
      return JSON.stringify({
        version: 3,
        writer,
        file: kind,
        records,
        deletedHabits: kind === "habits" && this.deleted.size ? [...this.deleted] : undefined,
        closed: Object.keys(closed).length ? closed : undefined,
        links: Object.keys(index).length ? index : undefined,
      });
    };
    const file = vault.getFileByPath(path);
    let raw: string;
    if (file) raw = await vault.process(file, encode);
    else {
      if (await vault.adapter.exists(path)) throw Error("Waiting for vault index");
      raw = encode();
      await vault.create(path, raw);
    }
    const saved = decodeShard(raw, path);
    this.files.set(path, saved.records);
    if (kind === "habits") this.writtenDeletes = new Set(saved.deletedHabits);
    if (kind === "todos") this.links.set(path, saved.links);
    this.cleanup.delete(path);
    this.seen.delete(path);
    this.bad.delete(path);
  }
}
