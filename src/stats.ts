import { type Data, day, key, shift, date } from "./model.ts";
export const periods = ["近 7 天", "近 30 天", "近 90 天", "今年", "近一年", "全部"] as const;
export type Period = (typeof periods)[number];
export function run(dates: string[], today: string) {
  let longest = 0,
    tail = 0,
    last = "";
  for (const d of dates) {
    if (d > today) break;
    tail = last && shift(last, 1) === d ? tail + 1 : 1;
    longest = Math.max(longest, tail);
    last = d;
  }
  return { current: last >= shift(today, -1) ? tail : 0, longest };
}
// The same Monday–Sunday dates that the week view displays, independent of the selected day.
export function weeklyLongest(data: Data, dates: string[], id: string, today: string) {
  return run(dates.filter((k) => data.days[k]?.marks[id] === 2), today).longest;
}
export function statistics(data: Data, period: Period, today = key()) {
  const dates = Object.keys(data.days)
    .filter((k) => k <= today)
    .sort();
  const yearStart = today.slice(0, 4) + "-01-01";
  const from =
    period === "今年"
      ? yearStart
      : period === "全部"
        ? (dates[0] ?? today)
        : shift(today, 1 - [7, 30, 90, 0, 365][periods.indexOf(period)]);
  const daily = [];
  let total = 0,
    rounds = 0,
    peak = 0,
    best = "",
    active = 0;
  for (let k = from; k <= today; k = shift(k, 1)) {
    const entry = day(data, k);
    daily.push({ k, ms: entry.ms });
    total += entry.ms;
    rounds += entry.rounds;
    if (entry.ms > peak) {
      best = k;
      peak = entry.ms;
    }
    if (entry.ms) active++;
  }
  const focus = dates.filter((k) => data.days[k].ms > 0);
  const habits = data.habits
    .map((h) => {
      const ticks = dates.filter((k) => data.days[k].marks[h.id] === 2);
      return {
        h,
        count: ticks.length,
        selected: ticks.filter((k) => k >= from).length,
        ...run(ticks, today),
      };
    })
    .filter((x) => !x.h.archived || x.count);
  return {
    from,
    today,
    daily,
    total,
    rounds,
    peak,
    best,
    active,
    avg: total / (active || 1),
    mean: total / daily.length,
    all: focus.reduce((a, k) => a + data.days[k].ms, 0),
    ...run(focus, today),
    habits,
  };
}
export type Stats = ReturnType<typeof statistics>;
export function activity(data: Data, k: string, metric: string) {
  const d = day(data, k);
  if (metric === "focus") return d.ms;
  if (metric === "rounds") return d.rounds;
  if (metric === "marks") return Object.values(d.marks).filter((v) => v === 2).length;
  return Number(d.marks[metric] === 2);
}
export const md = (d: string) => date(d).getMonth() + 1 + "月" + date(d).getDate() + "日";
