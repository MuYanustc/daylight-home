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
  MIN_FOCUS_MS,
  fresh,
  initial,
  key,
  pause,
} from "./model.ts";
import { type Forecast, forecast, locationKey } from "./weather.ts";
import { TimerJournal, uid, timerFile, due } from "./journal.ts";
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
  journal!: TimerJournal;
  private activeId?: string;
  private stamp = "";
  private totals: Data["days"] = {};
  private status?: HTMLElement;
  private nextScan = 0;
  private scanRequested = true;
  private previousJournalError = false;
  summary(k: string) {
    const base = day(this.data, k),
      extra = this.totals[k];
    return extra
      ? { marks: base.marks, ms: base.ms + extra.ms, rounds: base.rounds + extra.rounds }
      : base;
  }
  private applyJournal() {
    if (this.disposed) return;
    const result = this.journal.snapshot(this.data.settings);
    const changed = this.stamp !== result.stamp;
    const totalsChanged = JSON.stringify(result.days) !== JSON.stringify(this.totals);
    this.totals = result.days;
    if (changed) {
      this.stamp = result.stamp;
      this.timer = result.current;
      this.activeId = result.active;
      // Keep the local idle mode across restarts. It only applies to the exact same journal revision.
      if (this.app.loadLocalStorage(TIMER)?.parts) this.app.saveLocalStorage(TIMER, null);
      this.updateStatus();
    }
    if (changed || totalsChanged || this.previousJournalError !== this.journal.failed) this.refresh();
    this.previousJournalError = this.journal.failed;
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
    const saved = await this.loadData();
    this.disposed = false;
    this.data = saved ?? initial();
    this.data.settings = { ...initial().settings, ...this.data.settings };
    const stored = this.app.loadLocalStorage(TIMER);
    this.timer = stored?.parts ? stored : fresh("focus", this.data.settings);
    if (!this.busy) this.timer = fresh(this.timer.mode, this.data.settings);
    const legacy = this.busy ? this.timer : null;
    this.journal = new TimerJournal(
      this.app,
      () => this.applyJournal(),
      (message) => new Notice(message),
    );
    await this.journal.reload(true);
    this.applyJournal();
    if (stored?.stamp === this.stamp && !this.busy) this.timer = fresh(stored.mode, this.data.settings);
    if (legacy && !this.stamp) this.journal.record(uid(), legacy, "live");
    const schedule = (path: string) => {
      if (timerFile(path) || path === "Daylight") {
        this.nextScan = Date.now() + 200;
        this.scanRequested = true;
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
    this.addCommand({ id: "open-home", name: "打开主页", callback: () => void this.open() });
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
    this.app.workspace.onLayoutReady(() => {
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
    this.journal?.close();
    this.request++;
  }
  async open() {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      leaf = ws.getLeaf("tab");
      await leaf.setViewState({ type: VIEW, active: true });
    }
    await ws.revealLeaf(leaf);
  }
  async onExternalSettingsChange() {
    const revision = this.revision;
    await this.writes;
    const data = await this.loadData();
    if (revision !== this.revision || this.disposed) return;
    if (!data?.days || !data?.settings || !Array.isArray(data.habits)) return;
    this.data = data;
    if (!this.busy) this.timer = fresh(this.timer.mode, data.settings);
    this.cityChanged();
  }
  save() {
    this.revision++;
    const snapshot = JSON.parse(JSON.stringify(this.data));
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
    this.app.saveLocalStorage(TIMER, { mode: this.timer.mode, stamp: this.stamp });
    this.refresh();
    this.updateStatus();
  }
  toggle() {
    if (this.completeIfDue()) return;
    if (this.timer.start === null) this.timer.start = Date.now();
    else pause(this.timer, Date.now());
    this.journal.record(this.activeId ?? uid(), this.timer, "live");
  }
  reset(mode: Mode) {
    const original = this.timer;
    const reset = () => {
      if (original !== this.timer || this.completeIfDue()) return;
      if (this.activeId) {
        const t = { ...this.timer, start: null };
        this.journal.record(this.activeId, t, "discarded", mode);
        return;
      }
      this.timer = fresh(mode, this.data.settings);
      this.persistTimer();
    };
    if (this.busy && this.timer.mode !== "break") confirmReset(this, reset);
    else reset();
  }
  stop() {
    if (this.completeIfDue() || !this.activeId) return;
    const t = this.timer;
    pause(t, Date.now());
    this.journal.record(this.activeId, t, "saved");
    new Notice(
      t.mode === "break" ? "休息结束" : qualifies(t) ? "已保存本次专注" : "本次不足 10 分钟，未计入专注",
    );
  }
  private completeIfDue() {
    const t = this.timer;
    if (!due(t, Date.now())) return false;
    this.applyJournal();
    new Notice(
      t.mode === "break"
        ? "休息结束，可以开始下一轮了"
        : t.limit < MIN_FOCUS_MS
          ? "计时结束，不足 10 分钟，未计入专注"
          : "番茄完成，休息一下吧",
    );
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
      const force = this.nextScan === 0 || this.scanRequested;
      this.nextScan = Date.now() + 15000;
      this.scanRequested = false;
      void this.journal.reload(force);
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
