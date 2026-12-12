import Daylight from "../src/main.ts";
import { key } from "../src/model.ts";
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
void p.onload().then(() => {
  if (location.hash !== "#test-sync") {
    p.history.createTodo("整理本周笔记");
    const item = p.data.todos[0];
    p.history.saveTodo(item.id, { ...item, completed: key() });
    p.history.createTodo("阅读一篇文献");
    p.history.createTodo("完成论文初稿");
  }
  if (innerWidth < 620) {
    select.value = "android";
    select.dispatchEvent(new Event("change"));
  }
  if (location.hash === "#stats") {
    (p as any).panel.panel.openReport();
  }
});
