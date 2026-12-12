import type Daylight from "./main.ts";
import { box, btn, el, icon } from "./dom.ts";
import { type Timer, type Todo, duration, banked, qualifies, key, reminderText } from "./model.ts";

const seenKey = "daylight-home-reminders";
export class Alerts {
  private p: Daylight;
  private seen: Record<string, number>;
  private root?: HTMLElement;
  private reminder?: HTMLElement;
  private timerCard?: HTMLElement;
  private pending: Todo[] = [];
  private sound?: AudioContext;
  constructor(p: Daylight) {
    this.p = p;
    this.seen = p.app.loadLocalStorage(seenKey) ?? {};
  }
  dispose() {
    this.root?.remove();
    void this.sound?.close().catch(() => {});
  }
  tone() {
    try {
      const ctx = (this.sound ??= new AudioContext());
      void ctx.resume().catch(() => {});
      for (const [i, hz] of [660, 880].entries()) {
        const start = ctx.currentTime + i * 0.15;
        const osc = ctx.createOscillator(),
          vol = ctx.createGain();
        osc.frequency.value = hz;
        vol.gain.setValueAtTime(0, start);
        vol.gain.linearRampToValueAtTime(0.068, start + 0.025);
        vol.gain.exponentialRampToValueAtTime(0.00001, start + 0.85);
        osc.connect(vol).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.9);
      }
    } catch {
      /* A silent device still gets the card. */
    }
  }
  private card(
    symbol: string,
    title: string,
    subtitle: string,
    detail: string,
    actions: [string, () => void][],
    close: () => void,
  ) {
    const p = this.p;
    const host = (this.root ??= box(document.body, "dh-alerts"));
    host.className = "dh-alerts dh-" + p.look;
    const card = box(host, "dh-options dh-alert dh-" + p.look);
    card.setAttribute("role", "status");
    const badge = box(card, "dh-alert-badge");
    icon(badge, symbol);
    const main = box(card, "dh-alert-main");
    el(main, "strong", "", title);
    box(main, "dh-alert-text", subtitle);
    if (detail) box(main, "dh-muted", detail);
    btn(card, "关闭通知", close, "dh-square dh-close", "x", true);
    const row = box(main, "dh-actions");
    for (const [i, [name, action]] of actions.entries())
      btn(
        row,
        name,
        () => {
          close();
          action();
        },
        i === 0 ? "dh-primary" : "dh-soft",
      );
    {
      let start = 0;
      card.ontouchstart = (e) => {
        start = e.touches[0].clientY;
      };
      card.ontouchend = (e) => {
        if (p.look === "android" && start - e.changedTouches[0].clientY > 34) close();
      };
    }
    if (p.data.settings.chime) this.tone();
    return card;
  }
  updateLook() {
    if (!this.root) return;
    const look = "dh-" + this.p.look;
    for (const el of [this.root, ...this.root.children]) {
      if (el.classList.contains(look)) continue;
      el.classList.remove("dh-windows", "dh-android", "dh-mac");
      el.classList.add(look);
    }
  }
  clearTimer() {
    this.timerCard?.remove();
    this.timerCard = undefined;
  }
  finish(t: Timer, next: Timer) {
    this.clearTimer();
    const p = this.p,
      rest = t.mode === "break";
    const name = p.data.todos.find((i) => i.id === t.taskId)?.title;
    this.timerCard = this.card(
      rest ? "coffee" : "timer",
      rest ? "休息结束" : "专注完成",
      rest ? (name ? "继续 · " + name : "准备好下一轮了吗？") : name || "自由专注",
      rest
        ? ""
        : "本次 " +
            duration(banked(t)) +
            (qualifies(t)
              ? " · 今日共 " + duration(p.summary(key()).ms)
              : " · 不足 10 分钟，未计入统计"),
      [
        [
          rest ? "开始专注" : "开始休息",
          () => {
            if (p.timer.mode === next.mode && !p.busy) p.toggle();
          },
        ],
        ["稍后再说", () => {}],
      ],
      () => this.clearTimer(),
    );
  }
  check() {
    if (document.hidden) return;
    const p = this.p,
      now = Date.now();
    const due = p.data.todos.filter((i) => !i.completed && i.remindAt && i.remindAt <= now);
    const batch = due.filter(
      (t) =>
        this.seen[t.id] !== t.remindAt ||
        this.pending.some((i) => i.id === t.id && i.remindAt === t.remindAt),
    );
    if (
      batch.length === this.pending.length &&
      batch.every(
        (t, i) =>
          this.pending[i].id === t.id &&
          this.pending[i].remindAt === t.remindAt &&
          this.pending[i].title === t.title,
      )
    )
      return;
    this.pending = batch;
    this.reminder?.remove();
    if (!batch.length) return;
    this.seen = Object.fromEntries(due.map((t) => [t.id, t.remindAt!]));
    p.app.saveLocalStorage(seenKey, this.seen);
    const first = batch[0],
      multiple = batch.length > 1;
    const update = (complete: boolean) => {
      for (const t of batch) {
        const current = p.data.todos.find((i) => i.id === t.id);
        if (current && !current.completed && current.remindAt === t.remindAt) {
          if (complete) p.toggleTodo(current);
          else p.history.saveTodo(current.id, { ...current, remindAt: Date.now() + 600000 });
        }
      }
    };
    this.reminder = this.card(
      "bell",
      multiple ? batch.length + " 条待办已到提醒时间" : "待办提醒",
      batch
        .slice(0, 3)
        .map((i) => i.title)
        .join(" · ") + (batch.length > 3 ? "…" : ""),
      multiple ? "" : reminderText(first.remindAt!),
      [
        [
          multiple ? "查看待办" : "标记完成",
          () => (multiple ? void p.showTodos(first.id) : update(true)),
        ],
        [multiple ? "全部延后 10 分钟" : "10 分钟后提醒", () => update(false)],
      ],
      () => {
        this.pending = [];
        this.reminder?.remove();
      },
    );
    p.refresh();
  }
}
