import Daylight from "../src/main.ts";
const p = new Daylight();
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
  if (innerWidth < 620) {
    select.value = "android";
    select.dispatchEvent(new Event("change"));
  }
});
