import { type Data, day, icons, duration, shift, weekStart, date } from "./model.ts";
import { activity, statistics, md, periods, type Period, type Stats } from "./stats.ts";
import { box, el, icon, btn, svg } from "./dom.ts";

let graphId = 0;
function heading(parent: HTMLElement, symbol: string, title: string, sub: string) {
  const h = box(parent, "dh-report-heading");
  icon(h, symbol);
  el(h, "h3", "", title);
  el(h, "span", "dh-sub", sub);
  return h;
}
function number(parent: HTMLElement, ms: number) {
  const m = Math.floor(ms / 60000);
  const row = box(parent, "dh-big");
  if (m >= 60) {
    el(row, "strong", "", Math.floor(m / 60).toLocaleString());
    el(row, "span", "", "小时");
  }
  el(row, "strong", "", ms > 0 && m === 0 ? "<1" : String(m % 60));
  el(row, "span", "", "分钟");
}
function trend(parent: HTMLElement, s: Stats) {
  const chart = box(parent, "dh-chart");
  if (!s.active) {
    box(chart, "dh-blank", "这段时间还没有专注记录");
    return;
  }
  const w = 520,
    h = 110,
    pad = 7,
    max = s.peak * 1.1;
  const plot = svg(chart, "svg", {
    viewBox: "0 0 520 110",
    preserveAspectRatio: "none",
    "aria-hidden": "true",
  });
  const id = "dh-trend-" + ++graphId;
  const gradient = svg(svg(plot, "defs", {}), "linearGradient", {
    id,
    x1: "0",
    y1: "0",
    x2: "0",
    y2: "1",
  });
  for (const [offset, opacity] of [
    [0, 0.32],
    [1, 0.015],
  ])
    svg(gradient, "stop", { offset, "stop-color": "currentColor", "stop-opacity": opacity });
  const x = (i: number) =>
    s.daily.length === 1 ? w / 2 : pad + ((w - 2 * pad) * i) / (s.daily.length - 1);
  const y = (v: number) => h - 3 - ((h - 7) * v) / max;
  const coords = s.daily.map(({ ms }, i) => x(i).toFixed(2) + " " + y(ms).toFixed(2));
  for (const v of [0.33, 0.66, 1])
    svg(plot, "line", { x1: 0, x2: w, y1: y(v * max), y2: y(v * max), stroke: "var(--dh-line)" });
  const path = "M" + coords.join(" L");
  svg(plot, "path", {
    d: path + " L" + x(coords.length - 1) + " " + h + " L" + x(0) + " " + h + " Z",
    fill: "url(#" + id + ")",
  });
  svg(plot, "line", {
    x1: 0,
    x2: w,
    y1: y(s.mean),
    y2: y(s.mean),
    stroke: "currentColor",
    "stroke-opacity": 0.48,
    "stroke-dasharray": "4 5",
  });
  svg(plot, "path", {
    d: path,
    fill: "none",
    stroke: "currentColor",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "stroke-width": 2,
    "vector-effect": "non-scaling-stroke",
  });
  const line = svg(plot, "line", { y1: 0, y2: h, stroke: "currentColor", "stroke-opacity": 0.4 });
  const dot = box(chart, "dh-cursor");
  const label = box(chart, "dh-readout");
  const axis = box(parent, "dh-axis");
  el(
    axis,
    "span",
    "",
    s.from.slice(0, 4) === s.today.slice(0, 4) ? md(s.from) : s.from.replaceAll("-", "/"),
  );
  el(axis, "span", "dh-mean", "日均 " + duration(s.mean));
  el(axis, "span", "", "今天");
  chart.tabIndex = 0;
  chart.setAttribute("role", "slider");
  chart.setAttribute("aria-label", "每日专注时长");
  chart.setAttribute("aria-valuemin", "0");
  chart.setAttribute("aria-valuemax", String(coords.length - 1));
  let index = s.daily.findIndex((d) => d.k === s.best);
  function show(i: number) {
    index = Math.max(0, Math.min(coords.length - 1, i));
    const d = s.daily[index],
      left = (100 * x(index)) / w;
    line.setAttribute("x1", String(x(index)));
    line.setAttribute("x2", String(x(index)));
    dot.style.left = left + "%";
    dot.style.top = (100 * y(d.ms)) / h + "%";
    label.textContent = (s.daily.length > 365 ? d.k : md(d.k)) + " · " + duration(d.ms);
    label.style.left = "clamp(min(50%,76px)," + left + "%,max(50%,calc(100% - 76px)))";
    chart.setAttribute("aria-valuenow", String(index));
    chart.setAttribute("aria-valuetext", label.textContent);
  }
  show(index);
  const read = (e: PointerEvent) => {
    const r = chart.getBoundingClientRect();
    show(
      Math.round(((((e.clientX - r.left) / r.width) * w - pad) / (w - 2 * pad)) * (coords.length - 1)),
    );
  };
  chart.onpointermove = read;
  chart.onpointerdown = read;
  chart.onkeydown = (e) => {
    if (["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      show(
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? coords.length - 1
            : index + (e.key === "ArrowRight" ? 1 : -1),
      );
    }
  };
}
function overview(parent: HTMLElement, s: Stats) {
  const area = box(parent, "dh-overview"),
    main = box(area, "dh-main-stat");
  box(main, "dh-sub", "区间专注时长");
  number(main, s.total);
  trend(main, s);
  const tools = box(area, "dh-metrics");
  function tile(title: string, value: string, sub: string) {
    const card = box(tools, "dh-tile");
    box(card, "dh-sub", title);
    el(card, "strong", "", value);
    box(card, "dh-sub", sub);
    return card;
  }
  const active = tile("专注天数", s.active + " 天", "共 " + s.daily.length + " 天");
  const ring = box(active, "dh-mini-ring");
  ring.style.setProperty("--ratio", (360 * s.active) / s.daily.length + "deg");
  tile("当前连续专注", s.current + " 天", "历史最长 " + s.longest + " 天");
  tile("完成番茄", s.rounds + " 个", "专注日均 " + duration(s.avg).replaceAll(" ", ""));
  tile("单日最高", s.peak ? duration(s.peak) : "—", s.best ? md(s.best) : "暂无记录");
}
export class Report {
  period: Period = "近 90 天";
  metric = "focus";
  private scroll?: number;
  private selected?: string;
  render(root: HTMLElement, data: Data, redraw: () => void) {
    const s = statistics(data, this.period);
    const panel = box(root, "dh-report");
    const header = box(panel, "dh-summary-top");
    const all = heading(header, "timer", "累计专注", duration(s.all));
    all.classList.add("dh-all");
    const range = box(header, "dh-segment dh-ranges");
    for (const period of periods) {
      const b = btn(range, period, () => {
        this.period = period;
        redraw();
      });
      b.setAttribute("aria-pressed", String(this.period === period));
    }
    overview(panel, s);
    const habitBlock = box(panel, "dh-section");
    heading(habitBlock, "flame", "习惯坚持", "按实际打卡天数统计");
    if (!s.habits.length) box(habitBlock, "dh-sub", "添加习惯后，在周视图打卡。");
    else {
      const head = box(habitBlock, "dh-stat-row dh-table-head");
      for (const t of ["习惯", "近 14 天", "区间打卡", "累计打卡", "当前连续", "最长连续"])
        el(head, "span", "", t);
      for (const { h, count, current, longest, selected } of s.habits) {
        const row = box(habitBlock, "dh-stat-row dh-i" + icons.indexOf(h.icon));
        const name = box(row, "dh-stat-name");
        icon(name, h.icon);
        el(name, "span", "", h.name + (h.archived ? " · 已归档" : ""));
        const strip = box(row, "dh-strip");
        strip.setAttribute("aria-hidden", "true");
        for (let i = -13; i <= 0; i++)
          el(strip, "i", day(data, shift(s.today, i)).marks[h.id] === 2 ? "is-filled" : "");
        for (const n of [selected, count, current, longest]) el(row, "span", "", n + " 天");
      }
    }
    this.heatmap(panel, data, s);
  }
  private heatmap(panel: HTMLElement, data: Data, s: Stats) {
    const section = box(panel, "dh-section");
    const head = heading(section, "calendar-days", "年度热力图", "最近 365 天");
    const select = el(head, "select", "dropdown");
    select.setAttribute("aria-label", "热力图指标");
    const metrics = [
      ["focus", "专注时长"],
      ["rounds", "番茄数"],
      ["marks", "习惯打卡"],
      ...s.habits.map(({ h }) => [h.id, h.name + (h.archived ? " · 已归档" : "")]),
    ];
    for (const [id, label] of metrics) el(select, "option", "", label).value = id;
    if (!metrics.some(([id]) => id === this.metric)) this.metric = "focus";
    select.value = this.metric;
    const wrap = box(section, "dh-heat-wrap"),
      labels = box(wrap, "dh-days"),
      scroll = box(wrap, "dh-heat-scroll"),
      grid = box(scroll, "dh-heat");
    for (const t of ["一", "", "三", "", "五", "", "日"]) el(labels, "span", "", t);
    const end = box(section, "dh-legend"),
      detail = el(end, "span", "dh-sub");
    const levels = box(end, "dh-levels");
    el(levels, "span", "", "少");
    for (let i = 0; i <= 4; i++) el(levels, "i", "dh-level-" + i);
    el(levels, "span", "", "多");
    const begin = shift(s.today, -364),
      start = weekStart(begin);
    let chosen: HTMLElement | undefined;
    const show = (d: string) => {
      this.selected = d;
      const offset = Math.round((date(d).getTime() - date(begin).getTime()) / 86400000);
      grid.setAttribute("aria-valuenow", String(offset));
      chosen?.classList.remove("is-chosen");
      chosen = grid.querySelectorAll<HTMLElement>(".dh-heat-cell")[offset];
      chosen?.classList.add("is-chosen");
      const v = activity(data, d, this.metric);
      detail.textContent =
        md(d) +
        " · " +
        (this.metric === "focus"
          ? duration(v)
          : this.metric === "rounds"
            ? v + " 个番茄"
            : this.metric === "marks"
              ? v + " 项打卡"
              : v
                ? "已打卡"
                : "未打卡");
      grid.setAttribute("aria-valuetext", detail.textContent);
    };
    const paint = () => {
      grid.replaceChildren();
      const values = Array.from({ length: 365 }, (_, i) => activity(data, shift(begin, i), this.metric));
      const max = Math.max(1, ...values);
      let previous = -4;
      for (let i = 0; i < 53; i++) {
        const k = shift(start, 7 * i);
        const month = date(k).getMonth() + 1;
        if ((i === 0 || date(k).getDate() < 8) && i - previous >= 3 && i < 52) {
          const label = el(grid, "span", "dh-month", month + "月");
          label.style.gridColumn = String(i + 1);
          label.style.gridRow = "1";
          previous = i;
        }
        for (let j = 0; j < 7; j++) {
          const d = shift(k, j);
          if (d < begin || d > s.today) continue;
          const value = activity(data, d, this.metric),
            level = value ? Math.max(1, Math.ceil((4 * value) / max)) : 0;
          const cell = el(grid, "i", "dh-heat-cell dh-level-" + level);
          cell.style.gridColumn = String(i + 1);
          cell.style.gridRow = String(j + 2);
          if (d < s.from) cell.classList.add("dh-faded");
          if (d === s.today) cell.classList.add("dh-now");
          cell.onpointerenter = () => show(d);
          cell.onclick = () => show(d);
        }
      }
      show(this.selected ?? s.today);
    };
    grid.tabIndex = 0;
    grid.setAttribute("role", "slider");
    grid.setAttribute("aria-label", "查看每日记录");
    grid.setAttribute("aria-valuemin", "0");
    grid.setAttribute("aria-valuemax", "364");

    grid.onkeydown = (e) => {
      const delta: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowDown: 1, ArrowUp: -1 };
      if (!(e.key in delta)) return;
      e.preventDefault();
      const d = shift(this.selected ?? s.today, delta[e.key]);
      if (d < begin || d > s.today) return;
      show(d);
      chosen?.scrollIntoView({ inline: "nearest", block: "nearest" });
    };
    select.onchange = () => {
      this.metric = select.value;
      paint();
    };
    paint();
    scroll.scrollLeft = this.scroll ?? scroll.scrollWidth;
    scroll.onscroll = () => {
      if (scroll.isConnected) this.scroll = scroll.scrollLeft;
    };
  }
}
