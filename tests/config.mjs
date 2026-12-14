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
  await page.clock.install({ time: new Date(2026, 11, 14, 10) });
  await page.goto(pathToFileURL(resolve("dist/Daylight.html")).href);
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => btn(name).click();
  const option = (text) => page.locator('label.dh-option:has-text("' + text + '")');
  const caption = () => page.locator(".dh-caption").textContent();
  const dialog = page.locator("dialog");
  await page.waitForSelector(".dh-clock");

  await click("主页设置");
  for (const text of ["番茄完成后自动开始休息", "休息结束后自动开始下一轮"])
    assert.equal(await option(text).locator('input[type="checkbox"]').count(), 1);
  assert.equal(await option("默认计时模式").locator("select").count(), 1);
  assert.equal(await option("待办清理时间（点）").locator('input[type="number"]').count(), 1);
  assert.equal(await option("图片附件目录").locator('input[type="text"]').count(), 1);
  const defaultMode = option("默认计时模式").locator("select");
  assert.equal(await defaultMode.inputValue(), "focus");
  await defaultMode.selectOption("free");
  await click("关闭");
  await dialog.waitFor({ state: "detached" });
  await click("主页设置");
  assert.equal(await option("默认计时模式").locator("select").inputValue(), "free");
  await option("默认计时模式").locator("select").selectOption("focus");
  await option("番茄时长（分钟）").locator("input").fill("1");
  await option("番茄完成后自动开始休息").locator("input").check();
  await click("关闭");
  await dialog.waitFor({ state: "detached" });
  assert.equal(await page.locator(".dh-clock").textContent(), "01:00");
  // A one-minute pomodoro stays below the 10-minute stats threshold, so the round caption is unchanged.
  const roundCaption = await caption();
  assert.match(roundCaption, /第 \d+ 个番茄/);

  await click("开始专注");
  await page.clock.fastForward(62000);
  assert.equal(await btn("暂停").count(), 1);
  assert.equal(await caption(), "放松一下");

  await click("主页设置");
  await option("休息结束后自动开始下一轮").locator("input").check();
  await click("关闭");
  await dialog.waitFor({ state: "detached" });
  await page.clock.fastForward(302000);
  assert.equal(await btn("暂停").count(), 1);
  assert.equal(await caption(), roundCaption);
  await page.clock.fastForward(3000);
  assert.notEqual(await page.locator(".dh-clock").textContent(), "01:00");

  await click("主页设置");
  const cleanup = option("待办清理时间（点）").locator("input");
  assert.equal(await cleanup.inputValue(), "6");
  await cleanup.fill("0");
  await cleanup.press("Tab");
  assert.equal(await cleanup.inputValue(), "0");
  const attachments = option("图片附件目录").locator("input");
  const notices = page.locator("body > output");
  const before = await notices.count();
  await attachments.fill(".hidden");
  await attachments.press("Tab");
  assert.match(await notices.last().textContent(), /附件目录/);
  assert.equal(await attachments.inputValue(), "");
  await attachments.fill("Assets");
  await attachments.press("Tab");
  assert.equal(await attachments.inputValue(), "Assets");
  assert.equal(await notices.count(), before + 1);
  await click("关闭");
  await dialog.waitFor({ state: "detached" });
  assert.match(await page.locator(".dh-todo-count").getAttribute("title"), /每天 0 点/);
  assert.deepEqual(errors, []);
  console.log("Passed behavior settings: auto break/next chain, default mode, cleanup hour, attachments.");
} finally {
  await browser.close();
}
