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
import { settings, confirmReset } from "./modals.ts";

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
  private activeId?: string;
  private status?: HTMLElement;
  private nextScan = Infinity;
  private original?: Data;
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
    const saved: Data | null = await this.loadData();
    this.disposed = false;
    this.original = saved ?? initial();
    this.data = initial();
    this.data.settings = { ...initial().settings, ...saved?.settings };
    const stored = this.app.loadLocalStorage(TIMER);
    this.timer = stored?.parts ? stored : fresh(stored?.mode ?? "focus", this.data.settings);
    if (this.timer.start !== null || banked(this.timer) > 0 || stored?.session)
      this.activeId = stored?.session ?? uid();
    if (this.activeId) this.persistTimer();
    else this.timer = fresh(this.timer.mode, this.data.settings);
    this.history = new History(
      this.app,
      () => this.applyHistory(),
      (msg) => new Notice(msg),
    );
    await this.history.reload(true);
    this.history.migrate(this.original);
    this.applyHistory();
    const schedule = (path: string) => {
      if (historyFile(path) || path === "Daylight") this.nextScan = Date.now() + 450;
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
    this.addCommand({ id: "open-home", name: "打开主页", callback: () => void this.open() });
    this.addCommand({ id: "show-stats", name: "打开统计看板", callback: () => void this.open(true) });
    this.addCommand({ id: "toggle-clock", name: "开始或暂停计时", callback: () => this.toggle() });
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
      if (!document.hidden) {
        this.nextScan = 0;
        this.tick();
      }
    });
    this.tick();
  }
  onunload() {
    this.disposed = true;
    this.updateExplorer();
    this.history?.close();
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
    if (!data?.days || !data?.settings || !Array.isArray(data.habits)) return;
    this.original = data;
    this.data.settings = { ...initial().settings, ...data.settings };
    this.updateExplorer();
    if (!this.busy) this.timer = fresh(this.timer.mode, data.settings);
    this.cityChanged();
  }
  save() {
    this.revision++;
    const snapshot = JSON.parse(JSON.stringify({ ...this.original, settings: this.data.settings }));
    this.writes = this.writes
      .then(() => this.saveData(snapshot))
      .catch(() => {
        new Notice("Daylight 未能保存。请检查库的写入权限，再重试。");
      });
    this.refresh();
  }
  refresh() {
    for (const v of this.views) v.render();
  }
  persistTimer() {
    this.app.saveLocalStorage(TIMER, { ...this.timer, session: this.activeId });
    this.refresh();
    this.updateStatus();
  }
  toggle() {
    if (this.completeIfDue()) return;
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
      this.timer = fresh(mode, this.data.settings);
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
    // Queue the immutable result before clearing the local clock. Its ID survives a crash.
    if (qualifies(t)) this.history.saveFocus(this.activeId, t);
    this.activeId = undefined;
    this.timer = next;
    this.persistTimer();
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
      void this.history.reload(true);
    }
    if (this.history.failed && this.nextScan === Infinity) {
      this.nextScan = Date.now() + 30000;
    }
    this.completeIfDue();
    const now = new Date(),
      k = key(now);
    if (this.today !== k || this.hour !== now.getHours()) {
      for (const v of this.views) if (v.selected === this.today) v.selected = k;
      this.today = k;
      this.hour = now.getHours();
      this.refresh();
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
    this.hostPlugin.views.delete(this.panel);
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
