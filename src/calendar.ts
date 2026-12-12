import { Modal } from "obsidian";
import type Daylight from "./main.ts";
import { habitDay } from "./habit-day.ts";
import { box, btn, el, icon } from "./dom.ts";
import { date, duration, key, monthStart, shift, weekStart } from "./model.ts";
import { moveCalendar } from "./motion.ts";

const weekdays = "一二三四五六日";

// Browsing history never changes the dashboard's editable week or report.
export class ReviewCalendar {
  private p: Daylight;
  private selected = key();
  private today = key();
  private sheet?: Modal;
  private card?: HTMLElement;
  private expanded = false;
  private outside?: AbortController;

  constructor(p: Daylight) {
    this.p = p;
  }

  range() {
    if (this.p.look === "android" && !this.sheet) return [];
    const month = monthStart(this.selected);
    if (month === monthStart(key())) return [];
    return [monthStart(month, -1), month, monthStart(month, 1)];
  }
  render(top: HTMLElement) {
    const now = key();
    if (this.selected === this.today || this.selected > now) this.selected = now;
    this.today = now;
    if (this.p.look === "android") {
      top.querySelector(".dh-calendar")?.remove();
      if (!this.sheet) {
        this.outside?.abort();
        this.expanded = false;
        this.card = undefined;
        return;
      }
      this.draw(this.sheet.contentEl);
    } else {
      if (this.sheet) this.close();
      this.draw(top);
    }
  }

  close() {
    this.expanded = false;
    this.outside?.abort();
    this.sheet?.close();
  }

  open() {
    if (this.sheet) return;
    const sheet = new Modal(this.p.app);
    this.sheet = sheet;
    this.selected = this.today = key();
    sheet.onClose = () => {
      if (this.sheet !== sheet) return;
      this.sheet = undefined;
      void this.p.updateRange();
      this.expanded = false;
      this.outside?.abort();
      if (this.card?.parentElement === sheet.contentEl) this.card = undefined;
    };
    sheet.open();
    sheet.titleEl.textContent = "日历回顾";
    sheet.modalEl.classList.add("dh-review-modal");
    sheet.contentEl.classList.add("dh-page", "dh-android", "dh-review-body");
    this.draw(sheet.contentEl);
    const surface = sheet.modalEl;
    const handle = surface.ownerDocument.createElement("div");
    handle.className = "dh-sheet-grip";
    surface.prepend(handle);
    let start: number | undefined;
    const settle = (dismiss: boolean) => {
      if (start === undefined) return;
      start = undefined;
      const reduced =
        surface.ownerDocument.body.classList.contains("reduce-motion") ||
        surface.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const from = surface.style.transform || "translateY(0)";
      surface.style.transform = "";
      if (reduced || !surface.animate) {
        if (dismiss) sheet.close();
        return;
      }
      const slide = surface.animate(
        [{ transform: from }, { transform: dismiss ? "translateY(100%)" : "translateY(0)" }],
        { duration: dismiss ? 170 : 210, easing: "cubic-bezier(.2,0,0,1)", fill: "forwards" },
      );
      slide.onfinish = () => {
        if (dismiss) sheet.close();
        slide.cancel();
      };
    };
    handle.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      handle.setPointerCapture(e.pointerId);
      start = e.clientY;
    };
    handle.onpointermove = (e) => {
      if (start !== undefined && e.isPrimary)
        surface.style.transform = "translateY(" + Math.max(0, e.clientY - start) + "px)";
    };
    handle.onpointerup = (e) => {
      if (e.isPrimary && start !== undefined) settle(e.clientY - start > 66);
    };
    handle.onpointercancel = () => settle(false);
    sheet.modalEl.addEventListener("click", (e) => {
      if (e.target !== sheet.modalEl) return;
      const r = sheet.modalEl.getBoundingClientRect();
      if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right) sheet.close();
    });
  }

  private pick(k: string) {
    const prev = this.card,
      parent = prev?.parentElement;
    if (!prev || !parent || k === this.selected || k > key()) return;
    const from = this.selected;
    if (this.p.look !== "android") this.expanded = false;
    this.selected = k;
    const next = this.draw(parent);
    moveCalendar(prev, next, from, k, this.p.look);
    void this.p.updateRange();
  }
  private draw(parent: HTMLElement) {
    this.outside?.abort();
    const old = this.card;
    const scroll =
      old?.dataset.day === this.selected ? (old.querySelector(".dh-review-list")?.scrollTop ?? 0) : 0;
    const wasInList = old?.querySelector(".dh-review-list") === parent.ownerDocument.activeElement;
    const active = parent.ownerDocument.activeElement;
    const focus = active && old?.contains(active) ? active.getAttribute("aria-label") : null;
    old?.remove();
    const p = this.p,
      selected = this.selected,
      today = key();
    const first = monthStart(selected),
      start = weekStart(first),
      end = monthStart(first, 1);
    const card = (this.card = box(parent, "dh-card dh-calendar"));
    card.dataset.day = selected;
    const head = box(card, "dh-heading");
    el(head, "h2", "", date(first).getFullYear() + " 年 " + (date(first).getMonth() + 1) + " 月");
    const arrows = box(head, "dh-arrows");
    const turn = (delta: number) => {
      const month = monthStart(first, delta);
      if (month > today) return;
      const last = shift(monthStart(month, 1), -1);
      const same = month.slice(0, 8) + selected.slice(8);
      this.pick([last, same, today].sort()[0]);
    };
    btn(arrows, "上个月", () => turn(-1), "dh-square", "chevron-left", true);
    btn(arrows, "今天", () => this.pick(key()), "dh-today");
    const forward = btn(arrows, "下个月", () => turn(1), "dh-square", "chevron-right", true);
    forward.disabled = end > today;
    const viewport = box(card, "dh-month-viewport");
    const labels = box(viewport, "dh-weekdays");
    for (const s of weekdays) el(labels, "span", "dh-weekday", s);
    const grid = box(viewport, "dh-grid");
    const count = shift(start, 35) < end ? 42 : 35;
    const records = (k: string) => {
      const entry = p.summary(k);
      return { ...entry, ...habitDay(p.data, k) };
    };
    for (let i = 0; i < count; i++) {
      const k = shift(start, i);
      const b = btn(grid, String(date(k).getDate()), () => this.pick(k), "dh-date");
      b.setAttribute("aria-label", k);
      b.setAttribute("aria-pressed", String(k === selected));
      if (k === today) b.setAttribute("aria-current", "date");
      if (k < first || k >= end) b.classList.add("dh-outside");
      if (k > today) {
        b.disabled = true;
        continue;
      }
      const entry = records(k);
      const summary =
        "专注 " +
        duration(entry.ms) +
        " · " +
        (entry.total ? "习惯 " + entry.done + " / " + entry.total : "无习惯");
      b.title = summary;
      b.setAttribute("aria-description", summary);
      if (entry.ms || entry.done) {
        const marks = el(b, "span", "dh-activity");
        marks.setAttribute("aria-hidden", "true");
        if (entry.ms)
          el(marks, "i", "dh-focus-line").style.width =
            Math.max(2, Math.round(18 * Math.min(1, entry.ms / 7200000))) + "px";
        if (entry.done)
          el(marks, "i", "dh-habit-line").style.width = Math.max(2, Math.round(18 * entry.ratio)) + "px";
      }
    }
    if (p.look === "android") {
      let origin: Touch | undefined;
      viewport.ontouchstart = (e) => {
        origin = e.touches.length === 1 ? e.touches[0] : undefined;
      };
      viewport.ontouchcancel = () => {
        origin = undefined;
      };
      viewport.ontouchend = (e) => {
        if (!origin) return;
        const dx = e.changedTouches[0].clientX - origin.clientX,
          dy = e.changedTouches[0].clientY - origin.clientY;
        origin = undefined;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.6) turn(dx > 0 ? -1 : 1);
      };
    }
    const info = box(card, "dh-summary");
    info.setAttribute("aria-live", "polite");
    const entry = records(selected),
      d = date(selected);
    const stamp = box(info, "dh-stamp");
    el(stamp, "strong", "", selected === today ? "今天" : d.getMonth() + 1 + "月" + d.getDate() + "日");
    el(stamp, "span", "dh-muted", "星期" + weekdays[(d.getDay() + 6) % 7]);
    const time = box(info, "dh-day-focus");
    el(time, "span", "dh-stat-label", "专注" + (entry.rounds ? " · " + entry.rounds + " 个番茄" : ""));
    el(time, "strong", "", duration(entry.ms));
    const habits = btn(info, "查看习惯明细", () => (this.expanded ? hide() : show()), "dh-day-habits");
    habits.replaceChildren();
    el(habits, "span", "dh-stat-label", "习惯");
    el(habits, "strong", "", entry.total ? entry.done + " / " + entry.total + " 项" : "无习惯");
    habits.setAttribute("aria-expanded", "false");
    habits.setAttribute(
      "aria-description",
      entry.total ? "已完成 " + entry.done + " 项，共 " + entry.total + " 项" : "当天无习惯",
    );
    habits.disabled = !entry.total;
    if (entry.total) icon(habits, "chevron-right", "dh-disclosure");
    else this.expanded = false;
    const mobile = p.look === "android";
    const hide = (refocus = true) => {
      this.outside?.abort();
      this.expanded = false;
      card.querySelector(".dh-review-detail")?.remove();
      habits.setAttribute("aria-expanded", "false");
      if (refocus) habits.focus({ preventScroll: true });
    };
    const show = (refresh = false) => {
      this.expanded = true;
      habits.setAttribute("aria-expanded", "true");
      const detail = box(card, "dh-review-detail" + (refresh ? " is-restored" : ""));
      const title = d.getMonth() + 1 + "月" + d.getDate() + "日 · 习惯明细";
      detail.setAttribute("role", "region");
      detail.setAttribute("aria-label", title);
      if (!mobile) {
        const header = box(detail, "dh-heading");
        el(header, "strong", "", title);
        btn(header, "收起明细", () => hide(), "dh-square", "x", true);
      }
      const list = box(detail, "dh-review-list");
      list.tabIndex = 0;
      list.setAttribute("aria-label", title);
      for (const [name, items, done] of [
        ["已完成", entry.completed, true],
        ["未完成", entry.remaining, false],
      ] as const) {
        if (!items.length) continue;
        const group = box(list, "dh-review-group" + (done ? " is-complete" : ""));
        el(group, "div", "dh-group-name", name + " · " + items.length);
        const rows = el(group, "ul");
        for (const h of items) {
          const row = el(rows, "li");
          icon(row, h.icon);
          el(row, "span", "dh-review-name", h.name);
          if (done) icon(row, "check");
        }
      }
      const doc = card.ownerDocument;
      const { signal } = (this.outside = new AbortController());
      doc.addEventListener(
        "keydown",
        (e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          hide();
        },
        { signal, capture: true },
      );
      if (!mobile)
        doc.addEventListener(
          "pointerdown",
          (e) => {
            if (!detail.contains(e.target as Node) && !habits.contains(e.target as Node)) hide(false);
          },
          { signal, capture: true },
        );
      if (refresh) list.scrollTop = scroll;
      const edges = () => {
        list.classList.toggle("can-scroll", list.scrollHeight > list.clientHeight + 1);
        list.classList.toggle("more-below", list.scrollTop + list.clientHeight < list.scrollHeight - 1);
      };
      list.onscroll = edges;
      edges();
      const observer = new ResizeObserver(edges);
      observer.observe(list);
      signal.addEventListener("abort", () => observer.disconnect(), { once: true });
      if (wasInList || (!refresh && !mobile)) list.focus({ preventScroll: true });
      if (!refresh && mobile)
        requestAnimationFrame(() => {
          if (detail.isConnected) detail.scrollIntoView({ block: "nearest" });
        });
    };
    if (this.expanded) show(true);
    if (focus) {
      const target = Array.from(card.querySelectorAll("button")).find(
        (b) => !b.disabled && b.getAttribute("aria-label") === focus,
      );
      (target ?? card.querySelector<HTMLButtonElement>('[aria-pressed="true"]'))?.focus({
        preventScroll: true,
      });
    }
    return card;
  }
}
