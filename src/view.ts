import type Daylight from "./main.ts";
import {
  type Habit,
  type Mode,
  type Stage,
  clock,
  day,
  date,
  duration,
  elapsed,
  icons,
  key,
  mark,
  monthStart,
  shift,
  streak,
  weekStart,
} from "./model.ts";
import { box, btn, el, icon, landscape, svg } from "./dom.ts";
import { habitEditor, preferences, weatherEditor } from "./modals.ts";
import { condition } from "./weather.ts";

const weekdays = "一二三四五六日";
const md = (k: string) => date(k).getMonth() + 1 + "月" + date(k).getDate() + "日";
let accessibleId = 0;
const stages = ["待完成", "进行中", "已完成"];
export class Dashboard {
  root: HTMLElement;
  p: Daylight;
  selected = key();
  board = false;
  private rendered = false;
  private lastMode?: Mode;
  private lastBoard?: boolean;
  private marked?: string;
  private clockText?: HTMLElement;
  private ring?: SVGCircleElement;
  constructor(root: HTMLElement, p: Daylight) {
    this.root = root;
    this.p = p;
  }
  get habits() {
    return this.p.data.habits.filter((h) => !h.archived);
  }
  get future() {
    return this.selected > key();
  }
  render() {
    const r = this.root;
    const y = r.scrollTop;
    const old = r.ownerDocument.activeElement;
    const label =
      old && r.contains(old)
        ? (old.getAttribute("aria-label") ?? old.getAttribute("data-dh-focus"))
        : null;
    r.classList.add("dh-host");
    r.replaceChildren();
    const first = !this.rendered;
    this.rendered = true;
    const wrap = box(r, "dh-page dh-" + this.p.look);
    if (first) wrap.classList.add("dh-enter");
    this.hero(wrap);
    const top = box(wrap, "dh-top");
    this.timer(top);
    this.calendar(top);
    this.tracker(wrap);
    if (label)
      Array.from(r.querySelectorAll("button"))
        .find((b) => (b.getAttribute("aria-label") ?? b.getAttribute("data-dh-focus")) === label)
        ?.focus({ preventScroll: true });
    r.scrollTop = y;
  }
  private hero(parent: HTMLElement) {
    const h = box(parent, "dh-hero"),
      p = this.p,
      d = new Date(),
      hour = d.getHours();
    landscape(h);
    const intro = box(h, "dh-intro");
    el(
      intro,
      "h1",
      "dh-greeting",
      hour < 5 ? "夜深了" : hour < 11 ? "早上好" : hour < 14 ? "中午好" : hour < 18 ? "下午好" : "晚上好",
    );
    const details = box(intro, "dh-details");
    el(details, "span", "", md(key()) + " · 星期" + weekdays[(d.getDay() + 6) % 7]);
    const c = p.data.settings.city,
      w = p.weather;
    let text = "设置天气",
      ic = "cloud-sun";
    if (c) {
      text = c.name.split(" · ")[0] + "  ";
      if (w) {
        const [symbol, name] = condition(w);
        ic = symbol;
        text +=
          w.current +
          "° " +
          name +
          "  " +
          w.low +
          "° / " +
          w.high +
          "°" +
          (p.weatherError ? " · 缓存" : "");
      } else text += p.loading ? "更新中…" : "查询失败";
    }
    const link = btn(details, text, () => weatherEditor(p), "dh-weather", ic);
    if (w) link.title = "Open-Meteo · " + new Date(w.at).toLocaleString();
    btn(h, "主页设置", () => preferences(p), "dh-gear dh-square", "settings", true);
  }
  paintTime() {
    if (!this.clockText || !this.ring) return;
    const t = this.p.timer,
      ms = elapsed(t, Date.now());
    const text = clock(t.limit ? t.limit - ms : ms, !t.limit);
    if (this.clockText.textContent !== text) this.clockText.textContent = text;
    this.clockText.classList.toggle("dh-long", text.length > 5);
    const fraction = t.limit ? 1 - ms / t.limit : (ms % 3600000) / 3600000;
    this.ring.setAttribute("stroke-dasharray", String(100 * fraction) + " 100");
  }
  private timer(parent: HTMLElement) {
    const p = this.p,
      t = p.timer,
      running = t.start !== null;
    const card = box(parent, "dh-card dh-timer"),
      modes = box(card, "dh-segment");
    const labels = { focus: "番茄钟", free: "正计时", break: "休息" };
    for (const mode of ["focus", "free", "break"] as Mode[]) {
      const b = btn(modes, labels[mode], () => {
        if (mode !== t.mode) p.reset(mode);
      });
      b.setAttribute("aria-pressed", String(mode === t.mode));
      if (this.lastMode !== t.mode && mode === t.mode) b.classList.add("dh-selected-now");
    }
    this.lastMode = t.mode;
    const dial = box(card, "dh-dial");
    const ring = svg(dial, "svg", { viewBox: "0 0 200 200", "aria-hidden": "true" });
    const attrs = { cx: 100, cy: 100, r: 93, fill: "none", "stroke-width": 6, pathLength: 100 };
    svg(ring, "circle", { ...attrs, class: "dh-track" });
    this.ring = svg(ring, "circle", {
      ...attrs,
      class: "dh-progress",
      transform: "rotate(-90 100 100)",
      "stroke-linecap": "round",
    });
    svg(ring, "circle", {
      cx: 100,
      cy: 100,
      r: 82,
      fill: "none",
      "stroke-width": 4,
      pathLength: 60,
      "stroke-dasharray": "0.16 0.84",
      class: "dh-ticks",
    });
    this.clockText = box(dial, "dh-clock");
    const rounds = p.summary(key()).rounds;
    box(
      dial,
      "dh-caption",
      t.mode === "break" ? "放松一下" : t.mode === "free" ? "自由专注" : "第 " + (rounds + 1) + " 个番茄",
    );
    if (p.journal.failed) box(card, "dh-sync-alert", "计时文件读写异常，正在重试");
    this.paintTime();
    const controls = box(card, "dh-controls");
    const primary = running ? "暂停" : p.busy ? "继续" : t.mode === "break" ? "开始休息" : "开始专注";
    btn(controls, primary, () => p.toggle(), "dh-primary", running ? "pause" : "play");
    if (p.busy && t.mode !== "break")
      btn(controls, "结束并保存", () => p.stop(), "dh-soft dh-square", "square", true);
    if (t.mode === "break")
      btn(controls, "跳过休息", () => p.reset("focus"), "dh-soft dh-square", "skip-forward", true);
    else
      btn(controls, "重置计时", () => p.reset(t.mode), "dh-soft dh-square", "rotate-ccw", true).disabled =
        !p.busy;
  }
  private pick(k: string) {
    this.selected = k;
    this.render();
  }
  private calendar(parent: HTMLElement) {
    const p = this.p,
      selected = this.selected,
      today = key(),
      first = monthStart(selected),
      start = weekStart(first);
    const card = box(parent, "dh-card dh-calendar"),
      head = box(card, "dh-heading");
    el(head, "h2", "", date(selected).getFullYear() + " 年 " + (date(selected).getMonth() + 1) + " 月");
    const arrows = box(head, "dh-arrows");
    btn(arrows, "上个月", () => this.pick(monthStart(selected, -1)), "dh-square", "chevron-left", true);
    btn(arrows, "今天", () => this.pick(today), "dh-today");
    btn(arrows, "下个月", () => this.pick(monthStart(selected, 1)), "dh-square", "chevron-right", true);
    const grid = box(card, "dh-grid");
    for (const s of weekdays) el(grid, "span", "dh-weekday", s);
    const count = shift(start, 35) < monthStart(first, 1) ? 42 : 35;
    for (let i = 0; i < count; i++) {
      const k = shift(start, i),
        entry = p.summary(k);
      const b = btn(grid, String(date(k).getDate()), () => this.pick(k), "dh-date");
      b.setAttribute("aria-label", k);
      b.setAttribute("aria-pressed", String(k === selected));
      if (k === today) b.setAttribute("aria-current", "date");
      if (k.slice(0, 7) !== first.slice(0, 7)) b.classList.add("dh-outside");
      if (entry.ms || Object.values(entry.marks).includes(2)) b.classList.add("dh-record");
    }
    const info = box(card, "dh-summary");
    const entry = p.summary(selected);
    const completed = this.habits.filter((h) => entry.marks[h.id] === 2).length;
    for (const [ic, text] of [
      ["timer", duration(entry.ms)],
      ["circle-check", completed + " / " + this.habits.length + " 习惯"],
    ]) {
      const part = box(info, "dh-stat");
      icon(part, ic);
      el(part, "span", "", text);
    }
    info.title = md(selected) + " · 已完成 " + entry.rounds + " 个番茄";
  }
  private tracker(parent: HTMLElement) {
    const card = box(parent, "dh-card dh-habits"),
      head = box(card, "dh-heading");
    const title = box(head, "dh-title");
    el(title, "h2", "", "习惯");
    const start = weekStart(this.selected);
    const range = this.board
      ? this.selected === key()
        ? "今天"
        : md(this.selected)
      : md(start) + " – " + md(shift(start, 6));
    el(title, "span", "dh-muted", range);
    const tools = box(head, "dh-tools"),
      switcher = box(tools, "dh-segment");
    for (const [i, label] of ["周视图", "看板"].entries()) {
      const b = btn(switcher, label, () => {
        this.board = !!i;
        this.render();
      });
      b.setAttribute("aria-pressed", String(!!i === this.board));
      if (this.lastBoard !== this.board && !!i === this.board) b.classList.add("dh-selected-now");
    }
    this.lastBoard = this.board;
    btn(tools, "添加习惯", () => habitEditor(this.p), "dh-soft dh-square", "plus", true);
    if (!this.habits.length) {
      btn(card, "添加第一个习惯", () => habitEditor(this.p), "dh-empty", "plus");
      return;
    }
    if (this.board) this.kanban(card);
    else this.week(card, start);
  }
  private habit(parent: HTMLElement, h: Habit) {
    const b = btn(
      parent,
      h.name,
      () => habitEditor(this.p, h),
      "dh-habit dh-i" + icons.indexOf(h.icon),
      h.icon,
    );
    // Obsidian turns aria-label into a floating tooltip. Name the button via a
    // referenced hidden node instead, keeping the next habit unobstructed.
    const label = "编辑习惯 · " + h.name;
    b.removeAttribute("aria-label");
    b.dataset.dhFocus = label;
    const text = b.ownerDocument.createElement("span");
    text.hidden = true;
    text.id = "dh-habit-" + ++accessibleId;
    text.textContent = label;
    b.prepend(text);
    b.setAttribute("aria-labelledby", text.id);
    return b;
  }
  private change(h: Habit, k: string, state: Stage) {
    if (k > key()) return;
    this.selected = k;
    if (state === 2 && !this.board) this.marked = k + "-" + h.id;
    mark(this.p.data, k, h.id, state);
    this.p.save();
  }
  private week(card: HTMLElement, start: string) {
    const grid = box(card, "dh-week"),
      today = key(),
      data = this.p.data;
    box(grid, "dh-col", "每日打卡");
    const dates = Array.from({ length: 7 }, (_, i) => shift(start, i));
    dates.forEach((k, i) => {
      const b = btn(
        grid,
        weekdays[i],
        () => this.pick(k),
        "dh-col" + (k === this.selected ? " dh-active" : ""),
      );
      b.title = md(k);
      b.setAttribute("aria-label", "选择 " + k);
    });
    box(grid, "dh-col dh-tail", "连续");
    for (const h of this.habits) {
      this.habit(grid, h);
      for (const k of dates) {
        const stage = day(data, k).marks[h.id] ?? 0;
        const b = btn(
          grid,
          h.name + " " + k + " " + stages[stage],
          () => this.change(h, k, stage === 2 ? 0 : 2),
          "dh-mark dh-i" + icons.indexOf(h.icon),
          stage === 2 ? "check" : stage === 1 ? "minus" : undefined,
          true,
        );
        if (this.marked === k + "-" + h.id) {
          b.classList.add("dh-just-marked");
          this.marked = undefined;
        }
        b.disabled = k > today;
        b.dataset.stage = String(stage);
        b.setAttribute("aria-pressed", String(stage === 2));
      }
      const run = streak(data, this.selected > today ? today : this.selected, h.id);
      const end = box(grid, "dh-tail dh-count");
      icon(end, "flame");
      el(end, "span", "", String(run));
    }
  }
  private kanban(card: HTMLElement) {
    if (this.future) box(card, "dh-muted", "未来日期仅供查看，请选择今天或过去的日期打卡。");
    const board = box(card, "dh-board"),
      k = this.selected,
      entry = day(this.p.data, k);
    stages.forEach((stage, i) => {
      const lane = box(board, "dh-lane dh-lane" + i);
      const list = this.habits.filter((h) => (entry.marks[h.id] ?? 0) === i);
      const title = box(lane, "dh-lanehead");
      el(title, "span", "", stage);
      el(title, "span", "", String(list.length));
      for (const h of list) {
        const item = box(lane, "dh-ticket");
        this.habit(item, h);
        if (i > 0)
          btn(
            item,
            h.name + " 移到" + stages[i - 1],
            () => this.change(h, k, (i - 1) as Stage),
            "dh-square",
            "chevron-left",
            true,
          ).disabled = this.future;
        if (i < 2)
          btn(
            item,
            h.name + " 移到" + stages[i + 1],
            () => this.change(h, k, (i + 1) as Stage),
            "dh-square",
            i ? "check" : "chevron-right",
            true,
          ).disabled = this.future;
      }
    });
  }
}
