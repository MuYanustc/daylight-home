import {
  Plugin,
  PluginSettingTab,
  ItemView,
  WorkspaceLeaf,
  Notice,
  Platform,
  requestUrl,
} from "obsidian";
import {
  type Data,
  type Mode,
  type Timer,
  type Todo,
  banked,
  clock,
  elapsed,
  day,
  qualifies,
  due,
  finish,
  fresh,
  initial,
  key,
  pause,
} from "./model.ts";
import { type Forecast, forecast, locationKey } from "./weather.ts";
import { History, uid, historyFile } from "./journal.ts";
import { Dashboard } from "./view.ts";
import { Alerts } from "./alerts.ts";
import { quickMemo } from "./memos.ts";
import { settings, confirmReset, confirmSwitch, backfillFocus } from "./modals.ts";

const VIEW = "daylight-home",
  TIMER = VIEW + "-timer",
  CACHE = VIEW + "-weather";
const HALF_HOUR = 1800000;
export async function getJson(url: string) {
  let timeout: number | undefined;
  try {
    const limit = new Promise<never>((_, reject) => {
      timeout = window.setTimeout(() => reject(Error("请求超时")), 12000);
    });
    return (await Promise.race([requestUrl({ url }), limit])).json;
  } finally {
    window.clearTimeout(timeout);
  }
}
export default class Daylight extends Plugin {
  data!: Data;
  timer!: Timer;
  weather?: Forecast;
  weatherError = false;
  loading = false;
  views = new Set<Dashboard>();
  history!: History;
  alerts!: Alerts;
  private loadingReminders = false;
  private activeId?: string;
  private status?: HTMLElement;
  private nextScan = Infinity;
  private forceScan = false;
  private fullReaders = 0;
  private pinnedMonths = new Set<string>();
  // Backfilled months stay loaded even when no view shows them anymore.
  pinMonth(k: string) {
    const month = k.slice(0, 7);
    if (this.pinnedMonths.has(month)) return;
    this.pinnedMonths.add(month);
    void this.updateRange();
  }
  updateRange() {
    if (this.disposed) return Promise.resolve();
    const views = [...this.views];
    return this.history.setRange(
      this.fullReaders || views.some((v) => v.board)
        ? null
        : [...this.pinnedMonths, ...views.flatMap((v) => v.range())],
    );
  }
  async fullHistory() {
    this.fullReaders++;
    await this.updateRange();
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.fullReaders--;
        void this.updateRange();
      }
    };
  }
  summary(k: string) {
    return day(this.data, k);
  }
  private explorers = new Set<HTMLElement>();
  updateExplorer() {
    const hide = !this.disposed && this.data.settings.hideHistoryFolder;
    const roots = new Set(
      hide
        ? this.app.workspace.getLeavesOfType("file-explorer").map((leaf) => leaf.view.containerEl)
        : [],
    );
    for (const root of this.explorers) if (!roots.has(root)) root.classList.remove("dh-hide-history");
    for (const root of roots) root.classList.add("dh-hide-history");
    this.explorers = roots;
  }
  private applyHistory() {
    if (this.disposed) return;
    this.data = this.history.snapshot(this.data.settings);
    if (this.timer.taskId && (!this.busy || this.timer.mode === "break") && !this.target) {
      this.timer.taskId = undefined;
      this.storeTimer();
    }
    this.refresh();
  }
  private writes = Promise.resolve();
  private revision = 0;
  private request = 0;
  private lastTry = 0;
  private today = key();
  private hour = new Date().getHours();
  private disposed = false;
  get look() {
    const look = this.data.settings.look;
    return look !== "auto"
      ? look
      : Platform.isAndroidApp
        ? "android"
        : Platform.isMacOS || Platform.isIosApp
          ? "mac"
          : "windows";
  }
  get busy() {
    return !!this.activeId || this.timer.start !== null || banked(this.timer) > 0;
  }
  async onload() {
    const saved: Pick<Data, "settings"> | null = await this.loadData();
    this.disposed = false;
    this.alerts = new Alerts(this);
    this.data = initial();
    this.data.settings = { ...initial().settings, ...saved?.settings };
    const stored = this.app.loadLocalStorage(TIMER);
    this.timer = stored?.parts
      ? stored
      : fresh(stored?.mode ?? this.data.settings.defaultMode ?? "focus", this.data.settings);
    if (this.timer.start !== null || banked(this.timer) > 0 || stored?.session)
      this.activeId = stored?.session ?? uid();
    if (!this.activeId)
      this.timer = { ...fresh(this.timer.mode, this.data.settings), taskId: stored?.taskId };
    this.history = new History(
      this.app,
      () => this.applyHistory(),
      (msg) => new Notice(msg),
    );
    this.history.cutoffHour = this.data.settings.cleanupHour ?? 6;
    await this.updateRange();
    if (this.timer.start !== null) {
      const last = Number.isSafeInteger(stored.checkpoint) ? stored.checkpoint : this.timer.start;
      this.endInterrupted(Math.max(this.timer.start, Math.min(Date.now(), last)), true);
    }
    this.applyHistory();
    const schedule = (path: string) => {
      if (historyFile(path) || path === "Daylight") {
        this.history.invalidate(path);
        this.nextScan = Date.now() + 450;
      }
    };
    const vault = this.app.vault;
    this.registerEvent(vault.on("create", (f) => schedule(f.path)));
    this.registerEvent(vault.on("modify", (f) => schedule(f.path)));
    this.registerEvent(
      vault.on("rename", (f, old) => {
        schedule(f.path);
        schedule(old);
      }),
    );
    this.weather = this.app.loadLocalStorage(CACHE) ?? undefined;
    const city = this.data.settings.city;
    if (!city || this.weather?.location !== locationKey(city)) this.weather = undefined;
    this.registerView(VIEW, (leaf) => new HomeView(leaf, this));
    this.addRibbonIcon("house", "打开主页", () => void this.open());
    this.addCommand({ id: "quick-memo", name: "灵感速记", callback: () => void quickMemo(this) });
    this.addCommand({ id: "open-home", name: "打开主页", callback: () => void this.open() });
    this.addCommand({ id: "show-stats", name: "打开统计看板", callback: () => void this.open(true) });
    this.addCommand({ id: "toggle-clock", name: "开始或暂停计时", callback: () => this.toggle() });
    this.addCommand({ id: "backfill-focus", name: "补记专注", callback: () => backfillFocus(this) });
    this.addCommand({
      id: "save-session",
      name: "结束并保存专注",
      checkCallback: (checking) => {
        if (!this.busy || this.timer.mode === "break") return false;
        if (!checking) this.stop();
        return true;
      },
    });
    this.addSettingTab(new Preferences(this.app, this));
    if (!Platform.isMobile) {
      this.status = this.addStatusBarItem();
      this.status.addClass("mod-clickable");
      this.status.onclick = () => void this.open();
    }
    this.registerEvent(this.app.workspace.on("layout-change", () => this.updateExplorer()));
    this.app.workspace.onLayoutReady(() => {
      this.updateExplorer();
      if (!this.disposed && this.data.settings.startup) void this.open();
    });
    this.registerInterval(window.setInterval(() => this.tick(), 1000));
    this.registerDomEvent(document, "visibilitychange", () => {
      if (document.hidden) {
        if (this.timer.start !== null) this.storeTimer();
      } else {
        this.forceScan = true;
        this.nextScan = 0;
        this.tick();
      }
    });
    this.registerDomEvent(window, "pagehide", (event) => {
      if (!event.persisted) this.endInterrupted(Date.now());
    });
    this.tick();
  }
  private endInterrupted(at: number, report = false) {
    if (!this.history || !this.activeId || this.timer.start === null) return;
    const t = this.timer;
    pause(t, at);
    const saved = qualifies(t);
    if (saved) this.history.saveFocus(this.activeId, t);
    this.activeId = undefined;
    this.timer = {
      ...fresh(t.mode === "free" ? "free" : "focus", this.data.settings),
      taskId: t.taskId,
    };
    this.storeTimer();
    if (report && t.mode !== "break")
      new Notice(
        saved
          ? "上次专注意外中断，已按最后记录的进度保存"
          : "上次专注中断，已记录进度不足 10 分钟，未计入统计",
      );
  }
  onunload() {
    this.disposed = true;
    this.endInterrupted(Date.now());
    this.updateExplorer();
    this.history?.close();
    this.alerts?.dispose();
    this.request++;
  }
  async open(report = false) {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      leaf = ws.getLeaf("tab");
      await leaf.setViewState({ type: VIEW, active: true });
    }
    await ws.revealLeaf(leaf);
    if (report && leaf.view instanceof HomeView) leaf.view.panel.openReport();
  }
  async onExternalSettingsChange() {
    const revision = this.revision;
    await this.writes;
    const data = await this.loadData();
    if (revision !== this.revision || this.disposed) return;
    if (!data?.settings || typeof data.settings !== "object" || Array.isArray(data.settings)) return;
    this.data.settings = { ...initial().settings, ...data.settings };
    this.history.cutoffHour = this.data.settings.cleanupHour ?? 6;
    this.updateExplorer();
    if (!this.busy)
      this.timer = { ...fresh(this.timer.mode, this.data.settings), taskId: this.timer.taskId };
    this.cityChanged();
  }
  save() {
    this.revision++;
    const settings = JSON.parse(JSON.stringify(this.data.settings));
    this.history.cutoffHour = settings.cleanupHour ?? 6;
    this.writes = this.writes
      .then(async () => this.saveData({ ...(await this.loadData()), settings }))
      .catch(() => {
        new Notice("Daylight 未能保存。请检查库的写入权限，再重试。");
      });
    this.refresh();
  }
  refresh() {
    this.alerts?.updateLook();
    for (const v of this.views) v.render();
  }
  private checkpoint = 0;
  private storeTimer() {
    this.checkpoint = Date.now();
    this.app.saveLocalStorage(TIMER, {
      ...this.timer,
      session: this.activeId,
      checkpoint: this.checkpoint,
    });
  }
  get target() {
    return this.data.todos.find((i) => i.id === this.timer.taskId && !i.completed);
  }
  async showTodos(id: string) {
    await this.open();
    for (const v of this.views) {
      const node = v.root.querySelector<HTMLElement>('.dh-task[data-id="' + id + '"]');
      node?.scrollIntoView({ block: "center" });
      node?.querySelector<HTMLButtonElement>(".dh-task-text")?.focus({ preventScroll: true });
    }
  }
  toggleTodo(item: Todo) {
    const commit = () => {
      const current = this.data.todos.find((i) => i.id === item.id);
      if (!current || current.completed !== item.completed) return;
      this.history.saveTodo(current.id, { ...current, completed: current.completed ? null : key() });
    };
    if (!item.completed && this.busy && this.timer.mode !== "break" && this.timer.taskId === item.id)
      confirmSwitch(this, "完成待办并结束专注？", () => {
        this.stop();
        commit();
      });
    else commit();
  }
  chooseTask(id?: string, start = false) {
    if (this.completeIfDue()) return;
    const previous = this.timer;
    const apply = () => {
      if (id && !this.data.todos.some((t) => t.id === id && !t.completed)) return;
      this.alerts.clearTimer();
      if (start && this.timer.mode === "break") {
        this.activeId = undefined;
        this.timer = fresh(this.data.settings.defaultMode ?? "focus", this.data.settings);
      }
      this.timer.taskId = id;
      if (start && this.timer.start === null) this.toggle();
      else this.persistTimer();
    };
    if (this.busy && previous.mode !== "break" && previous.taskId !== id) {
      confirmSwitch(this, "切换专注任务？", () => {
        this.stop();
        apply();
      });
    } else apply();
  }
  persistTimer() {
    this.storeTimer();
    this.refresh();
    this.updateStatus();
  }
  toggle() {
    if (this.completeIfDue()) return;
    this.alerts.clearTimer();
    this.activeId ??= uid();
    if (this.timer.start === null) this.timer.start = Date.now();
    else pause(this.timer, Date.now());
    this.persistTimer();
  }
  reset(mode: Mode) {
    const original = this.timer;
    const reset = () => {
      if (original !== this.timer || this.completeIfDue()) return;
      this.activeId = undefined;
      this.alerts.clearTimer();
      this.timer = { ...fresh(mode, this.data.settings), taskId: this.target?.id };
      this.persistTimer();
    };
    if (this.busy && this.timer.mode !== "break") confirmReset(this, reset);
    else reset();
  }
  stop() {
    if (!this.activeId) return;
    const t = this.timer;
    const scratch = initial();
    scratch.settings = this.data.settings;
    const next = finish(t, scratch, Date.now());
    next.taskId = this.target?.id;
    // Queue the immutable result before clearing the local clock. Its ID survives a crash.
    if (qualifies(t)) this.history.saveFocus(this.activeId, t);
    this.activeId = undefined;
    this.timer = next;
    this.persistTimer();
    if (t.limit && banked(t) >= t.limit) {
      // Only a fully elapsed countdown chains into the next session.
      if (t.mode === "break" ? this.data.settings.autoNext : this.data.settings.autoBreak) {
        this.activeId = uid();
        this.timer.start = Date.now();
        this.persistTimer();
      }
      this.alerts.finish(t, next);
      return;
    }
    new Notice(
      t.mode === "break"
        ? "休息结束，可以开始下一轮了"
        : !qualifies(t)
          ? "本次不足 10 分钟，未计入专注"
          : next.mode === "break"
            ? "番茄完成，休息一下吧"
            : "已保存本次专注",
    );
  }
  private completeIfDue() {
    if (!due(this.timer, Date.now())) return false;
    this.stop();
    return true;
  }
  private updateStatus() {
    if (!this.status) return;
    const t = this.timer,
      ms = elapsed(t, Date.now());
    this.status.hidden = !this.busy;
    this.status.textContent = !this.busy
      ? ""
      : (t.start === null ? "暂停 " : t.mode === "break" ? "休息 " : "专注 ") +
        clock(t.limit ? t.limit - ms : ms, !t.limit);
  }
  private tick() {
    if (this.disposed) return;
    if (!document.hidden && Date.now() >= this.nextScan) {
      this.nextScan = Infinity;
      this.loadingReminders = true;
      const force = this.forceScan;
      this.forceScan = false;
      void this.history.reload(force).finally(() => {
        this.loadingReminders = false;
        if (!this.disposed) this.alerts.check();
      });
    }
    if (this.history.failed && this.nextScan === Infinity) {
      this.nextScan = Date.now() + 30000;
    }
    this.completeIfDue();
    const interval = this.data.settings.checkpointSeconds * 1000;
    if (this.timer.start !== null && Date.now() - this.checkpoint >= interval) this.storeTimer();
    if (!this.loadingReminders) this.alerts.check();
    const now = new Date(),
      k = key(now);
    if (this.today !== k || this.hour !== now.getHours()) {
      this.today = k;
      this.hour = now.getHours();
      this.refresh();
      void this.updateRange();
    }
    if (this.busy) {
      this.updateStatus();
      for (const v of this.views) v.paintTime();
    }
    if (this.views.size) void this.updateWeather();
  }
  cityChanged() {
    this.request++;
    this.lastTry = 0;
    this.loading = false;
    this.weatherError = false;
    const c = this.data.settings.city;
    if (!c || this.weather?.location !== locationKey(c)) {
      this.weather = undefined;
      this.app.saveLocalStorage(CACHE, null);
    }
    this.refresh();
    void this.updateWeather();
  }
  async updateWeather(force = false) {
    const c = this.data.settings.city;
    if (!c || this.loading) return;
    if (
      !force &&
      (Date.now() - this.lastTry < 300000 ||
        (this.weather?.location === locationKey(c) && Date.now() - this.weather.at < HALF_HOUR))
    )
      return;
    const id = ++this.request;
    this.loading = true;
    this.lastTry = Date.now();
    this.refresh();
    try {
      const w = await forecast(c, getJson);
      if (this.request !== id) return;
      this.weather = w;
      this.weatherError = false;
      this.app.saveLocalStorage(CACHE, w);
    } catch {
      if (id === this.request) this.weatherError = true;
    } finally {
      if (id === this.request) {
        this.loading = false;
        this.refresh();
      }
    }
  }
}

class HomeView extends ItemView {
  panel: Dashboard;
  constructor(
    leaf: WorkspaceLeaf,
    private hostPlugin: Daylight,
  ) {
    super(leaf);
    this.panel = new Dashboard(this.contentEl, hostPlugin);
  }
  getViewType() {
    return VIEW;
  }
  getDisplayText() {
    return "主页";
  }
  getIcon() {
    return "house";
  }
  async onOpen() {
    this.hostPlugin.views.add(this.panel);
    this.panel.render();
    void this.hostPlugin.updateWeather();
  }
  async onClose() {
    this.panel.calendar.close();
    this.hostPlugin.views.delete(this.panel);
    void this.hostPlugin.updateRange();
    this.contentEl.replaceChildren();
  }
}
class Preferences extends PluginSettingTab {
  constructor(
    app: Daylight["app"],
    private hostPlugin: Daylight,
  ) {
    super(app, hostPlugin);
  }
  display() {
    this.containerEl.replaceChildren();
    settings(this.containerEl, this.hostPlugin);
  }
}
