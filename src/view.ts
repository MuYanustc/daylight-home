import { ReviewCalendar } from "./calendar.ts";
import { weeklyLongest } from "./stats.ts";
import { activeOn } from "./habit-day.ts";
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
  shift,
  weekStart,
  visibleTodos,
  taskTime,
  compactTime,
  reminderText,
} from "./model.ts";
import { box, btn, el, icon, landscape, svg, detailGesture } from "./dom.ts";
import { moveTimer, tickTask } from "./motion.ts";
import { quickMemo } from "./memos.ts";
import {
  editTodo,
  pickTask,
  pickReminder,
  timeDetail,
  habitEditor,
  preferences,
  weatherEditor,
  backfillFocus,
} from "./modals.ts";
import { condition } from "./weather.ts";

const weekdays = "一二三四五六日";
const md = (k: string) => date(k).getMonth() + 1 + "月" + date(k).getDate() + "日";
let accessibleId = 0;
export class Dashboard {
  root: HTMLElement;
  p: Daylight;
  readonly calendar: ReviewCalendar;
  board = false;
  private report = new Report();
  private rendered = false;
  private lastMode?: Mode;
  private timerKey?: string;
  private taskKey?: string;
  private taskChange?: string;
  private lastBoard?: boolean;
  private marked?: string;
  private weekAnchor?: string;
  private clockText?: HTMLElement;
  private ring?: SVGCircleElement;
  constructor(root: HTMLElement, p: Daylight) {
    this.root = root;
    this.p = p;
    this.calendar = new ReviewCalendar(p);
  }
  get habits() {
    return this.p.data.habits.filter((h) => !h.archived);
  }
  private reportLoading = false;
  private reportRequest = 0;
  private switchBoard(board: boolean) {
    if (this.board === board) return;
    this.board = board;
    this.reportLoading = board;
    const request = ++this.reportRequest;
    this.render();
    void this.p.updateRange().then(() => {
      if (board && request === this.reportRequest && this.p.views.has(this)) {
        this.reportLoading = false;
        this.render();
      }
    });
  }
  openReport() {
    this.switchBoard(true);
    this.root.querySelector(".dh-habits")?.scrollIntoView({ block: "start" });
  }
  range() {
    const dates = this.calendar.range();
    return this.weekAnchor ? [...dates, this.weekAnchor, shift(this.weekAnchor, 6)] : dates;
  }
  private goWeek(anchor?: string) {
    this.weekAnchor = anchor;
    this.render();
    void this.p.updateRange().then(() => {
      if (this.p.views.has(this)) this.render();
    });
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
      p.timer.taskId,
      p.target?.title,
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
    this.calendar.render(top);
    wrap.querySelector(".dh-habits")?.remove();
    this.tracker(wrap);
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
    const stamp = md(key()) + " · 星期" + weekdays[(d.getDay() + 6) % 7];
    if (p.look === "android") {
      const entry = btn(
        details,
        stamp,
        () => this.calendar.open(),
        "dh-review-trigger",
        "calendar-days",
      );
      icon(entry, "chevron-down");
      entry.setAttribute("aria-label", "查看日历");
      entry.setAttribute("aria-description", stamp);
      entry.setAttribute("aria-haspopup", "dialog");
    } else el(details, "span", "", stamp);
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
    const feather = btn(
      h,
      "灵感速记",
      () => void quickMemo(p),
      "dh-gear dh-square dh-feather",
      "feather",
      true,
    );
    feather.classList.toggle("has-draft", !!p.app.loadLocalStorage("daylight-memo-draft"));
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
    const task = btn(
      card,
      p.target?.title ?? (t.taskId ? "已结束的待办" : "自由专注"),
      () => pickTask(p),
      "dh-target",
    );
    task.setAttribute("aria-label", "选择专注任务");
    task.title = task.textContent!;
    icon(task, "chevron-down");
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
    btn(controls, "补记专注", () => backfillFocus(p), "dh-soft dh-square", "history", true);
  }
  private todos(parent: HTMLElement) {
    const p = this.p;
    let card = parent.querySelector<HTMLElement>(".dh-todos");
    if (!card) {
      card = box(parent, "dh-card dh-todos");
      const header = box(card, "dh-heading");
      el(header, "h2", "", "待办");
      const count = box(header, "dh-todo-count");
      count.setAttribute("aria-live", "polite");
      const list = box(card, "dh-task-list");
      list.setAttribute("role", "list");
      const add = box(card, "dh-compose");
      const field = el(add, "input", "dh-new-todo");
      field.type = "text";
      field.placeholder = "添加待办";
      field.setAttribute("aria-label", "新待办");
      field.enterKeyHint = "done";
      field.maxLength = 240;
      const content = el(card, "textarea", "dh-body-input dh-new-content");
      content.placeholder = "补充内容（可选）";
      content.setAttribute("aria-label", "新待办内容");
      content.hidden = true;
      const more = btn(
        add,
        "补充待办内容",
        () => {
          content.hidden = !content.hidden;
          more.setAttribute("aria-expanded", String(!content.hidden));
          (content.hidden ? field : content).focus();
        },
        "dh-square",
        "file-text",
        true,
      );
      content.oninput = () => more.classList.toggle("is-set", !!content.value.trim());
      let remindAt: number | undefined;
      const bell = btn(
        add,
        "设置待办提醒",
        () =>
          pickReminder(p, remindAt, (at) => {
            remindAt = at;
            updateBell();
            field.focus();
          }),
        "dh-square dh-bell",
        "bell",
        true,
      );
      const updateBell = () => {
        bell.classList.toggle("is-set", !!remindAt);
        bell.title = remindAt ? reminderText(remindAt) : "设置待办提醒";
        bell.querySelector(".dh-due")?.remove();
        if (remindAt) el(bell, "span", "dh-due", reminderText(remindAt));
      };
      const save = () => {
        const text = field.value.trim();
        if (text) {
          field.value = "";
          p.history.createTodo(text, remindAt, content.value);
          content.value = "";
          content.hidden = true;
          more.setAttribute("aria-expanded", "false");
          more.classList.remove("is-set");
          remindAt = undefined;
          updateBell();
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
    const cutoffHour = p.data.settings.cleanupHour ?? 6;
    const items = visibleTodos(p.data.todos, new Date(), cutoffHour);
    card.querySelector<HTMLElement>(".dh-todo-count")!.title =
      "每天 " + cutoffHour + " 点移出之前完成的待办，未完成的继续保留";
    // Each row binds its platform gestures when created. Keep the composer mounted.
    const signature = JSON.stringify([
      p.look,
      items,
      p.data.taskTime,
      key(),
      p.timer.taskId,
      p.timer.start,
      p.timer.mode,
      p.busy,
      items.map((i) => !!i.remindAt && i.remindAt <= Date.now()),
    ]);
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
      row.dataset.id = item.id;
      const active = p.timer.taskId === item.id && p.timer.mode !== "break" && p.busy;
      row.classList.toggle("is-focusing", active);
      const toggle = btn(
        row,
        (item.completed ? "撤销完成 " : "完成 ") + item.title,
        () => {
          this.taskChange = item.id;
          p.toggleTodo(item);
        },
        "dh-task-toggle dh-square",
        item.completed ? "check" : undefined,
        true,
      );
      toggle.setAttribute("aria-pressed", String(!!item.completed));
      const title = btn(row, item.title, () => editTodo(p, item), "dh-task-text");
      title.removeAttribute("aria-label");
      title.setAttribute("aria-description", "点按展开，长按编辑。鼠标悬停展开，点击编辑。");
      if (item.content) el(title, "span", "dh-entry-content", item.content);
      detailGesture(title, p.look, () => editTodo(p, item));
      if (item.remindAt && !item.completed) {
        const tag = el(title, "small", "dh-remind" + (item.remindAt <= Date.now() ? " is-late" : ""));
        icon(tag, "bell");
        el(tag, "span", "", reminderText(item.remindAt));
      }
      const time = taskTime(p.data, item.id);
      if (time.total) {
        const total = btn(row, compactTime(time.total), () => timeDetail(p, item), "dh-time-detail");
        total.title = "今日 " + duration(time.today) + " · 累计 " + duration(time.total);
        total.setAttribute("aria-label", item.title + " 专注时长");
        total.dataset.today = "今日 " + compactTime(time.today);
      }
      if (!item.completed) {
        const running = active && p.timer.start !== null;
        btn(
          row,
          (running ? "暂停任务 " : active ? "继续任务 " : "开始任务 ") + item.title,
          () => (active ? p.toggle() : p.chooseTask(item.id, true)),
          "dh-square dh-task-start",
          running ? "pause" : "play",
          true,
        );
      }
      if (this.taskChange === item.id) {
        tickTask(toggle, p.look);
        toggle.focus({ preventScroll: true });
      }
    }
    this.taskChange = undefined;
    list.scrollTop = previous;
  }
  private tracker(parent: HTMLElement) {
    const card = box(parent, "dh-card dh-habits"),
      head = box(card, "dh-heading");
    const title = box(head, "dh-title");
    el(title, "h2", "", this.board ? "统计看板" : "习惯");
    const start = this.weekAnchor ?? weekStart(key());
    if (!this.board) {
      el(title, "span", "dh-muted", md(start) + " – " + md(shift(start, 6)));
      const nav = box(title, "dh-week-nav");
      btn(nav, "上一周", () => this.goWeek(shift(start, -7)), "dh-square", "chevron-left", true);
      if (this.weekAnchor) btn(nav, "本周", () => this.goWeek(), "dh-today");
      const forward = btn(
        nav,
        "下一周",
        () => {
          const next = shift(start, 7);
          this.goWeek(next >= weekStart(key()) ? undefined : next);
        },
        "dh-square",
        "chevron-right",
        true,
      );
      forward.disabled = start >= weekStart(key());
    }
    const tools = box(head, "dh-tools"),
      switcher = box(tools, "dh-segment");
    for (const [i, label] of ["周视图", "看板"].entries()) {
      const b = btn(switcher, label, () => {
        this.switchBoard(!!i);
      });
      b.setAttribute("aria-pressed", String(!!i === this.board));
      if (this.lastBoard !== this.board && !!i === this.board) b.classList.add("dh-selected-now");
    }
    this.lastBoard = this.board;
    btn(tools, "添加习惯", () => habitEditor(this.p), "dh-soft dh-square", "plus", true);
    if (this.board) {
      if (this.reportLoading) {
        box(card, "dh-muted", "正在读取历史记录…");
        return;
      }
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
    if (state === 2 && !this.board) this.marked = k + "-" + h.id;
    this.p.history.check(k, h.id, state);
  }
  private week(card: HTMLElement, start: string) {
    const grid = box(card, "dh-week"),
      today = key(),
      data = this.p.data;
    if (this.p.look === "android") {
      let origin: Touch | undefined;
      grid.ontouchstart = (e) => {
        origin = e.touches.length === 1 ? e.touches[0] : undefined;
      };
      grid.ontouchcancel = () => {
        origin = undefined;
      };
      grid.ontouchend = (e) => {
        if (!origin) return;
        const dx = e.changedTouches[0].clientX - origin.clientX,
          dy = e.changedTouches[0].clientY - origin.clientY;
        origin = undefined;
        if (Math.abs(dx) <= 48 || Math.abs(dx) <= Math.abs(dy) * 1.6) return;
        if (dx > 0) this.goWeek(shift(start, -7));
        else {
          const next = shift(start, 7);
          if (next < weekStart(key())) this.goWeek(next);
        }
      };
    }
    box(grid, "dh-col", "每日打卡");
    const dates = Array.from({ length: 7 }, (_, i) => shift(start, i));
    dates.forEach((k, i) => {
      const label = box(grid, "dh-col" + (k === today ? " dh-active" : ""), weekdays[i]);
      label.title = md(k);
      if (k === today) label.setAttribute("aria-current", "date");
    });
    box(grid, "dh-col dh-tail", "周最长").title = "所示周最长连续打卡天数（周一至周日）";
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
        b.disabled = k > today || (!done && !activeOn(h, data.habitTimeline[h.id], k));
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
