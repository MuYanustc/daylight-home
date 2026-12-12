import { weeklyLongest } from "./stats.ts";
import { Report } from "./board.ts";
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
  monthStart,
  shift,
  weekStart,
  visibleTodos,
} from "./model.ts";
import { box, btn, el, icon, landscape, svg } from "./dom.ts";
import { moveCalendar, moveTimer, tickTask } from "./motion.ts";
import { editTodo, habitEditor, preferences, weatherEditor } from "./modals.ts";
import { condition } from "./weather.ts";

const weekdays = "一二三四五六日";
const md = (k: string) => date(k).getMonth() + 1 + "月" + date(k).getDate() + "日";
let accessibleId = 0;
export class Dashboard {
  root: HTMLElement;
  p: Daylight;
  selected = key();
  board = false;
  private report = new Report();
  private rendered = false;
  private lastMode?: Mode;
  private timerKey?: string;
  private taskKey?: string;
  private lastDay?: string;
  private taskChange?: string;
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
  openReport() {
    this.board = true;
    this.render();
    this.root.querySelector(".dh-habits")?.scrollIntoView({ block: "start" });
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
    const first = !this.rendered;
    this.rendered = true;
    // Keep the composer mounted through weather, sync and timer refreshes
    // so the on-screen keyboard and ongoing IME composition survive.
    const wrap = r.querySelector<HTMLElement>(".dh-page") ?? box(r, "dh-page");
    wrap.className = "dh-page dh-" + this.p.look;
    if (first) wrap.classList.add("dh-enter");
    const top = wrap.querySelector<HTMLElement>(".dh-top") ?? box(wrap, "dh-top");
    const stack = top.querySelector<HTMLElement>(".dh-stack") ?? box(top, "dh-stack");
    wrap.querySelector(".dh-hero")?.remove();
    this.hero(wrap);
    wrap.prepend(wrap.lastElementChild!);
    const oldTimer = stack.querySelector<HTMLElement>(".dh-timer");
    const p = this.p;
    const timerKey = [
      p.timer.mode,
      p.timer.limit,
      p.timer.start,
      p.busy,
      p.summary(key()).rounds,
      p.history.failed,
    ].join("/");
    if (!oldTimer || this.timerKey !== timerKey) {
      oldTimer?.remove();
      this.timer(stack);
      const timer = stack.lastElementChild as HTMLElement;
      stack.prepend(timer);
      if (oldTimer && this.lastMode && this.lastMode !== p.timer.mode)
        moveTimer(oldTimer, timer, p.look);
      this.timerKey = timerKey;
    } else this.paintTime();
    this.todos(stack);
    const oldCalendar = top.querySelector<HTMLElement>(".dh-calendar");
    oldCalendar?.remove();
    this.calendar(top);
    wrap.querySelector(".dh-habits")?.remove();
    this.tracker(wrap);
    if (oldCalendar && this.lastDay && this.lastDay !== this.selected)
      moveCalendar(
        oldCalendar,
        top.lastElementChild as HTMLElement,
        this.lastDay,
        this.selected,
        this.p.look,
      );
    this.lastDay = this.selected;
    this.lastMode = this.p.timer.mode;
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
      hour < 5
        ? "夜深了"
        : hour < 11
          ? "早上好"
          : hour < 14
            ? "中午好"
            : hour < 18
              ? "下午好"
              : "晚上好",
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
    }
    const thumb = box(modes, "dh-thumb");
    thumb.setAttribute("aria-hidden", "true");
    thumb.style.setProperty("--slot", String(["focus", "free", "break"].indexOf(t.mode)));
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
    const face = box(dial, "dh-face");
    this.clockText = box(face, "dh-clock");
    const rounds = p.summary(key()).rounds;
    box(
      face,
      "dh-caption",
      t.mode === "break"
        ? "放松一下"
        : t.mode === "free"
          ? "自由专注"
          : "第 " + (rounds + 1) + " 个番茄",
    );
    if (p.history.failed) box(card, "dh-sync-alert", "历史文件读写异常，正在重试");
    this.paintTime();
    const controls = box(card, "dh-controls");
    if (p.busy && t.mode !== "break") controls.classList.add("dh-busy");
    const primary = running ? "暂停" : p.busy ? "继续" : t.mode === "break" ? "开始休息" : "开始专注";
    btn(controls, primary, () => p.toggle(), "dh-primary", running ? "pause" : "play");
    if (p.busy && t.mode !== "break")
      btn(controls, "结束并保存", () => p.stop(), "dh-soft dh-square", "square", true);
    if (t.mode === "break")
      btn(controls, "跳过休息", () => p.reset("focus"), "dh-soft dh-square", "skip-forward", true);
    else
      btn(
        controls,
        "重置计时",
        () => p.reset(t.mode),
        "dh-soft dh-square",
        "rotate-ccw",
        true,
      ).disabled = !p.busy;
  }
  private todos(parent: HTMLElement) {
    const p = this.p;
    let card = parent.querySelector<HTMLElement>(".dh-todos");
    if (!card) {
      card = box(parent, "dh-card dh-todos");
      const header = box(card, "dh-heading");
      el(header, "h2", "", "今日待办");
      const count = box(header, "dh-todo-count");
      count.setAttribute("aria-live", "polite");
      count.title = "每天早上 6 点移出之前完成的待办，未完成的继续保留";
      const list = box(card, "dh-task-list");
      list.setAttribute("role", "list");
      const add = box(card, "dh-compose");
      const field = el(add, "input", "dh-new-todo");
      field.type = "text";
      field.placeholder = "添加待办";
      field.setAttribute("aria-label", "新待办");
      field.enterKeyHint = "done";
      field.maxLength = 240;
      const save = () => {
        const text = field.value.trim();
        if (text) {
          field.value = "";
          p.history.createTodo(text);
          list.scrollTop = 0;
        }
        field.focus({ preventScroll: true });
      };
      const button = btn(add, "添加待办", save, "dh-square", "plus", true);
      add.prepend(button);
      field.onkeydown = (e) => {
        if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          e.stopPropagation();
          save();
        }
      };
    }
    const items = visibleTodos(p.data.todos);
    const signature = JSON.stringify(items);
    if (signature === this.taskKey && card.querySelector(".dh-task-list")!.childElementCount) return;
    this.taskKey = signature;
    const count = card.querySelector<HTMLElement>(".dh-todo-count")!;
    const done = items.filter((t) => t.completed).length;
    count.textContent = items.length ? "已完成 " + done + " / " + items.length : "";
    const list = card.querySelector<HTMLElement>(".dh-task-list")!;
    const previous = list.scrollTop;
    list.replaceChildren();
    if (!items.length) box(list, "dh-no-tasks", "今天想完成什么？");
    for (const item of items) {
      const row = box(list, "dh-task" + (item.completed ? " is-done" : ""));
      row.setAttribute("role", "listitem");
      const toggle = btn(
        row,
        (item.completed ? "撤销完成 " : "完成 ") + item.title,
        () => {
          this.taskChange = item.id;
          p.history.saveTodo(item.id, { ...item, completed: item.completed ? null : key() });
        },
        "dh-task-toggle dh-square",
        item.completed ? "check" : undefined,
        true,
      );
      toggle.setAttribute("aria-pressed", String(!!item.completed));
      const title = btn(row, item.title, () => editTodo(p, item), "dh-task-text");
      title.setAttribute("aria-label", "编辑待办 " + item.title);
      if (this.taskChange === item.id) {
        tickTask(toggle, p.look);
        toggle.focus({ preventScroll: true });
      }
    }
    this.taskChange = undefined;
    list.scrollTop = previous;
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
    const viewport = box(card, "dh-month-viewport");
    const labels = box(viewport, "dh-weekdays");
    for (const s of weekdays) el(labels, "span", "dh-weekday", s);
    const grid = box(viewport, "dh-grid");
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
    el(title, "h2", "", this.board ? "统计看板" : "习惯");
    const start = weekStart(this.selected);
    if (!this.board) el(title, "span", "dh-muted", md(start) + " – " + md(shift(start, 6)));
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
    if (this.board) {
      this.report.render(card, this.p.data, () => this.render());
      return;
    }
    if (!this.habits.length) {
      btn(card, "添加第一个习惯", () => habitEditor(this.p), "dh-empty", "plus");
      return;
    }
    this.week(card, start);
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
    this.p.history.check(k, h.id, state);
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
    box(grid, "dh-col dh-tail", "周最长").title = "所示周内最长连续打卡天数（周一至周日）";
    for (const h of this.habits) {
      this.habit(grid, h);
      for (const k of dates) {
        const done = day(data, k).marks[h.id] === 2;
        const b = btn(
          grid,
          h.name + " " + k + (done ? " 已完成" : " 未完成"),
          () => this.change(h, k, done ? 0 : 2),
          "dh-mark dh-i" + icons.indexOf(h.icon),
          done ? "check" : undefined,
          true,
        );
        if (this.marked === k + "-" + h.id) {
          b.classList.add("dh-just-marked");
          this.marked = undefined;
        }
        b.disabled = k > today;
        b.dataset.stage = done ? "2" : "0";
        b.setAttribute("aria-pressed", String(done));
      }
      const longest = weeklyLongest(data, dates, h.id, today);
      const end = box(grid, "dh-tail dh-count");
      icon(end, "flame");
      el(end, "span", "", String(longest));
    }
  }
}
