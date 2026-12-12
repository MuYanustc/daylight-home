import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: process.env.BROWSER || "chrome", headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 930 } });
  page.setDefaultTimeout(3500);
  const errors = [];
  page.on("pageerror", (e) => {
    console.error(e);
    errors.push(e.message);
  });
  await page.clock.install();
  await page.goto(pathToFileURL(resolve("dist/Daylight.html")).href);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).click();
  const check = async (device) => {
    await page.selectOption("#device", device);
    assert.equal(await page.locator(".dh-mark").count(), 21);
    assert.equal(await page.locator('.dh-mark:not([data-stage="0"], [data-stage="2"])').count(), 0);
    assert.equal(await page.locator('.dh-mark[data-stage="0"] svg').count(), 0);
    const size = await page.locator(".dh-host").evaluate((e) => [e.clientWidth, e.scrollWidth]);
    assert.equal(size[0], size[1], device + " layout overflows");
    await page.locator(".dh-page").screenshot({ path: "dist/" + device + ".png" });
  };
  await page.waitForSelector(".dh-clock");
  await check("windows");
  await click("深色");
  await check("mac");
  await click("浅色");
  await check("android");
  for (const width of [320, 360, 390, 650, 651, 820, 1040]) {
    await page.setViewportSize({ width, height: 900 });
    await page.selectOption("#device", width < 500 ? "android" : "windows");
    const offsets = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".dh-host,.dh-card,.dh-heading,.dh-page"))
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className),
    );
    assert.deepEqual(offsets, [], String(width));
  }
  await click("开始专注");
  await click("暂停");
  await click("继续");
  await click("结束并保存");
  await click("正计时");
  await click("开始专注");
  await click("重置计时");
  await click("放弃计时");
  assert.equal(await page.locator(".dh-clock").textContent(), "00:00");
  await click("主页设置");
  await page.locator('input[type="number"]').first().fill("1");
  await click("关闭");
  await click("番茄钟");
  assert.equal(await page.locator(".dh-clock").textContent(), "01:00");
  await click("开始专注");
  await page.clock.fastForward(62000);
  assert.equal(await page.locator(".dh-clock").textContent(), "05:00");
  await click("跳过休息");
  await click("上个月");
  const editable = await page.locator(".dh-mark:enabled").count();
  assert.ok(editable > 0);
  await click("下个月");
  assert.ok(await btn("下个月").isDisabled());
  assert.equal(await page.locator(".dh-mark:enabled").count(), editable);
  await click("今天");
  await click("添加习惯");
  await page.getByLabel("习惯名称").fill("散步");
  await click("保存");
  await page.locator('.dh-mark:enabled[aria-label^="散步 "]').last().click();
  await click("看板");
  await page.locator(".dh-report").waitFor();
  assert.equal(await page.locator(".dh-heat-cell").count(), 365);
  assert.match(await page.locator(".dh-stat-row").last().textContent(), /散步.*1 天/);
  for (const period of ["近 7 天", "近 30 天", "今年", "近一年", "全部", "近 90 天"])
    await click(period);
  await page.getByLabel("热力图指标").selectOption("h0");
  await page.locator(".dh-heat-cell").last().hover();
  assert.match(await page.locator(".dh-legend").textContent(), /打卡/);
  await page.locator(".dh-chart").press("End");
  assert.match(await page.locator(".dh-readout").textContent(), /1 小时 2 分钟/);

  await click("周视图");
  assert.equal((await page.locator(".dh-week .dh-mark[data-stage='2']").count()) > 0, true);
  await click("编辑习惯 · 散步");
  await click("归档");
  await click("主页设置");
  await click("恢复 散步");
  await click("关闭");
  await page.locator(".dh-weather").click();
  await click("关闭天气");
  await click("设置天气");
  await page.getByLabel("城市名", { exact: true }).fill("南京");
  await click("搜索");
  await click("南京 · 示例");
  assert.match(await page.locator(".dh-weather").textContent(), /南京/);
  if (process.env.CUPERTINO) {
    await page.reload();
    await page.waitForSelector(".dh-clock");
    await page.selectOption("#device", "windows");
    await page.evaluate(() => document.body.classList.add("mod-windows"));
    await page.addStyleTag({ path: process.env.CUPERTINO });
    await page.addStyleTag({ path: "styles.css" });
    const habit = btn("编辑习惯 · 阅读");
    assert.equal(await habit.getAttribute("title"), null);
    assert.equal(await habit.getAttribute("aria-label"), null);
    await habit.hover();
    await page.clock.fastForward(1000);
    await habit.hover();
    assert(
      await habit.evaluate(
        (el) =>
          Math.abs(
            el.getBoundingClientRect().width -
              parseFloat(getComputedStyle(el.parentElement).gridTemplateColumns),
          ) < 1,
      ),
    );
    await page.locator(".dh-page").screenshot({ path: "dist/theme.png", animations: "disabled" });
    await page
      .locator(".dh-habits")
      .screenshot({ path: "dist/hover-light.png", animations: "disabled" });
    await click("看板");
    await page.mouse.move(0, 0);
    await page.locator(".dh-habits").screenshot({ path: "dist/stats.png", animations: "disabled" });
    await click("深色");
    await page.locator(".dh-habits").screenshot({ path: "dist/stats-dark.png", animations: "disabled" });
    await click("周视图");
    await habit.hover();
    await page.locator(".dh-habits").screenshot({ path: "dist/hover-dark.png", animations: "disabled" });
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await habit.evaluate((el) => getComputedStyle(el).transitionDuration), "0s");
  }
  const week = await browser.newPage({
    viewport: { width: 1060, height: 920 },
    reducedMotion: "reduce",
  });
  week.setDefaultTimeout(3500);
  week.on("pageerror", (e) => errors.push(e.message));
  await week.clock.install({ time: new Date(2026, 11, 12, 15) });
  await week.goto(pathToFileURL(resolve("dist/Daylight.html")).href + "#test-sync");
  const press = (name) => week.getByRole("button", { name, exact: true }).click();
  const best = () => week.locator(".dh-week .dh-count").first().textContent();
  assert.equal(await week.locator(".dh-week .dh-col.dh-tail").textContent(), "周最长");
  const sat = "运动 2026-12-12 ";
  await press(sat + "未完成");
  assert.equal(await week.locator(".dh-week .dh-count").nth(1).textContent(), "1");
  await press(sat + "已完成");
  assert.equal(await week.locator(".dh-week .dh-count").nth(1).textContent(), "0");
  assert(await week.getByRole("button", { name: "运动 2026-12-13 未完成" }).isDisabled());
  await press("2026-12-06");
  assert.equal(await week.locator('.dh-mark[aria-label*="2026-12-06"]').count(), 0);
  await press("今天");
  for (const n of ["07", "08", "09", "11", "12"]) await press("阅读 2026-12-" + n + " 未完成");
  for (const n of ["07", "08", "09", "10", "11", "12"]) {
    await press("2026-12-" + n);
    assert.equal(await week.locator(".dh-col.dh-active").textContent(), "六");
    assert.equal(await best(), "3");
  }
  await press("运动 2026-12-08 未完成");
  assert.equal(await best(), "3");
  await press("阅读 2026-12-10 未完成");
  assert.equal(await best(), "6");
  await press("阅读 2026-12-10 已完成");
  assert.equal(await best(), "3");
  await press("2026-12-06");
  assert.equal(await best(), "3");
  assert.ok(await week.getByRole("button", { name: "2026-12-14" }).isDisabled());
  await press("上个月");
  await press("运动 2026-12-08 已完成");
  assert.equal(await week.locator(".dh-col.dh-active").textContent(), "六");
  assert.equal(
    await week.locator(".dh-date[aria-pressed=true]").getAttribute("aria-label"),
    "2026-11-06",
  );
  assert.equal(await best(), "3");
  await week.close();
  console.log("Weekly best remains stable across selection and unrelated check-ins, updates on edits.");
  assert.deepEqual(errors, []);
  console.log(
    "Passed desktop / phone layout and timer, preferences, habit, board, calendar and weather flows.",
  );
} finally {
  await browser.close();
}
