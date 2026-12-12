import { Modal } from "obsidian";
import Daylight from "../src/main.ts";
import { uid } from "../src/journal.ts";
import { annualPath, writeMemo } from "../src/memo-format.ts";
import { quickMemo } from "../src/memos.ts";
import { key, shift, fresh, banked, visibleTodos } from "../src/model.ts";
const p = new Daylight();
// Only the in-memory preview participates in the simulated two-vault test.
if (location.hash === "#test-sync")
  Object.assign(window, { testVault: p.app.vault, unloadDaylight: () => p.onunload() });
const select = document.querySelector<HTMLSelectElement>("#device")!;
const root = document.querySelector<HTMLElement>("#preview")!;
const theme = document.querySelector<HTMLButtonElement>("#dark")!;
theme.onclick = () => {
  const dark = document.body.classList.toggle("theme-dark");
  document.body.classList.toggle("theme-light", !dark);
  theme.textContent = dark ? "浅色" : "深色";
};
select.onchange = () => {
  p.data.settings.look = select.value as any;
  root.style.maxWidth = select.value === "android" ? "412px" : "1080px";
  p.refresh();
};
void p.onload().then(async () => {
  if (location.hash !== "#test-sync") {
    p.history.createTodo("整理本周笔记", undefined, "把零散摘录归入项目笔记，标出未解决的问题。");
    const item = p.data.todos[0];
    p.history.saveTodo(item.id, { ...item, completed: key() });
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    const read = p.history.createTodo(
      "阅读一篇文献",
      d.getTime(),
      "重点看实验设计和对照组，记下可以复用的指标。",
    );
    const write = p.history.createTodo(
      "完成论文初稿",
      undefined,
      "先补齐实验结果，再检查引言里的每项贡献是否都有数据支持。",
    );
    p.history.saveFocus(uid(), {
      ...fresh("focus", p.data.settings),
      taskId: write,
      parts: { [key()]: 1500000 },
    });
    for (const [taskId, m] of [
      [write, 60],
      [read, 30],
    ] as const)
      p.history.saveFocus(uid(), {
        ...fresh("free", p.data.settings),
        taskId,
        parts: { [shift(key(), -1)]: m * 60000 },
      });
    let notes = "";
    [
      ["番茄钟提示音", "给专注结束的提示音试试木琴音色。 #Daylight"],
      ["论文配图", "用一张图解释检索和精修之间的关系。 [[毕业论文]]"],
      ["晨间阅读", "明天试试把晨间阅读放在第一轮专注里。"],
    ].forEach(([title, body], i) => {
      notes = writeMemo(notes, uid(), body, undefined, new Date(Date.now() - (3 - i) * 3660000), title);
    });
    await p.app.vault.createFolder("00_Inbox");
    await p.app.vault.create(annualPath("00_Inbox/灵感速记.md"), notes);
  }
  if (innerWidth < 620) {
    select.value = "android";
    select.dispatchEvent(new Event("change"));
  }
  if (location.hash === "#stats") {
    (p as any).panel.panel.openReport();
  }
});

document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "m") {
    e.preventDefault();
    void quickMemo(p);
  }
});
const demo = document.querySelector<HTMLSelectElement>("#simulate")!;
demo.onchange = () => {
  const action = demo.value;
  demo.value = "";
  if (!action) return;
  if (action === "files") {
    void showFiles();
    return;
  }
  if (action === "many") {
    const samples = [
      "阅读一篇英文论文并整理研究笔记，把关键结论写进文献综述",
      "晨间拉伸与肩颈放松",
      "复习昨天记录的英语生词",
      "午饭后散步二十分钟",
      "完成当天的毕业论文写作计划",
      "练习吉他",
      "整理灵感速记并归入知识库",
      "晚间冥想十分钟",
      "睡前半小时放下手机",
    ];
    samples.forEach((name, i) => {
      const id = "hpreview" + i;
      if (p.data.habits.some((h) => h.id === id || h.name === name)) return;
      p.history.edit({
        id,
        name,
        icon: [
          "book-open",
          "dumbbell",
          "pen-line",
          "footprints",
          "pen-line",
          "music",
          "book-open",
          "leaf",
          "moon",
        ][i],
      });
      if (i < 6) p.history.check(key(), id, 2);
    });
    const click = (s: string) => document.querySelector<HTMLButtonElement>(s)?.click();
    click(".dh-review-trigger");
    click(".dh-today");
    document.querySelector(".dh-calendar")?.scrollIntoView({ block: "nearest" });
    click('.dh-day-habits[aria-expanded="false"]');
    return;
  }
  if (action === "memo") {
    void quickMemo(p);
    return;
  }
  if (action === "task" || action === "missed") {
    const tasks = visibleTodos(p.data.todos).filter((t) => !t.completed);
    const count = action === "task" ? 1 : 3;
    for (let i = 0; i < count; i++) {
      const remindAt = Date.now() - (i + 1) * 60000;
      if (tasks[i]) p.history.saveTodo(tasks[i].id, { ...tasks[i], remindAt });
      else p.history.createTodo(["提交中期材料", "给导师发邮件", "准备下周组会"][i], remindAt);
    }
    p.alerts.check();
    return;
  }
  const mode = action === "finish" ? "focus" : "break";
  if (p.busy && p.timer.mode !== mode) {
    if (!window.confirm("演示会重置当前模拟计时，继续吗？")) return;
    p.stop();
  }
  if (p.timer.mode !== mode) p.reset(mode);
  if (!p.busy && mode === "focus" && !p.target)
    p.chooseTask(visibleTodos(p.data.todos).find((t) => !t.completed)?.id);
  if (p.timer.start === null) p.toggle();
  p.timer.start = Date.now() - Math.max(0, p.timer.limit - banked(p.timer));
  p.stop();
};

async function showFiles() {
  await p.history.reload();
  const v = p.app.vault as unknown as { files: Map<string, string>; images: Map<string, string> };
  const m = new Modal(p.app);
  m.open();
  m.modalEl.classList.add("file-demo");
  const files = [...v.files].map(([path, raw]) => ({
    path,
    size: new TextEncoder().encode(raw).length,
  }));
  for (const [path, uri] of v.images)
    files.push({ path, size: atob(uri.slice(uri.indexOf(",") + 1)).length });
  const fmt = (n: number) =>
    n < 1000 ? n + " B" : n < 1e6 ? (n / 1e3).toFixed(1) + " KB" : (n / 1e6).toFixed(2) + " MB";
  m.titleEl.textContent = "示例存储用量";
  const label = (s: string, tag = "p", host = m.contentEl) => {
    const node = document.createElement(tag);
    node.textContent = s;
    host.append(node);
    return node;
  };
  label(
    files.length +
      " 个文件 · 共 " +
      fmt(files.reduce((sum, f) => sum + f.size, 0)) +
      "。仅统计此页面的模拟数据，刷新后重置。",
  );
  const groups = new Map<string, typeof files>();
  for (const file of files) {
    const path = file.path.replace(/^Daylight\/devices\/[a-f0-9]{24}\//, "本机/");
    const dir = path.slice(0, path.lastIndexOf("/")) || "库根目录";
    if (!groups.has(dir)) groups.set(dir, []);
    groups.get(dir)!.push({ ...file, path: path.split("/").pop()! });
  }
  for (const [dir, items] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    label(dir, "h3");
    for (const f of items.sort((a, b) => b.path.localeCompare(a.path))) {
      const row = label("", "div");
      row.className = "file-line";
      label(f.path, "span", row);
      label(fmt(f.size), "strong", row);
    }
  }
  label("试试补打卡或保存速记，再打开这里对比文件大小。");
}
