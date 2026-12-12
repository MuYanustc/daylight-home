import { day, type Data, type Habit, type HabitTimeline } from "./model.ts";

// A check-in explicitly backfilled by the user counts only for that date.
// A later archive must never hide a check-in, even one made earlier that day.
export function activeOn(h: Habit, life: HabitTimeline | undefined, k: string) {
  if (!life) return !h.archived;
  if (life.since && k < life.since) return false;
  let latest = "";
  for (const date in life.changes) if (date <= k && date > latest) latest = date;
  return latest ? life.changes[latest] : true;
}
export function habitDay(data: Data, k: string) {
  const marks = day(data, k).marks;
  const all = data.habits.filter((h) => marks[h.id] === 2 || activeOn(h, data.habitTimeline[h.id], k));
  const completed = all.filter((h) => marks[h.id] === 2);
  const remaining = all.filter((h) => marks[h.id] !== 2);
  const total = all.length,
    done = completed.length;
  return { completed, remaining, total, done, ratio: total ? done / total : 0 };
}
