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
  const dialog = page.locator("dialog");
  const range = () => page.locator(".dh-habits .dh-title .dh-muted").textContent();
  await page.waitForSelector(".dh-clock");

  await click("补记专注");
  await page.getByLabel("补记日期").fill("2026-12-13");
  await page.getByLabel("补记时长（分钟）").fill("30");
  await click("保存");
  await dialog.waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  await click("补记专注");
  assert.equal(await page.getByLabel("补记日期").inputValue(), "2026-12-14");
  assert.equal(await page.getByLabel("补记时长（分钟）").inputValue(), "25");
  assert.equal(await page.getByLabel("关联待办").inputValue(), "");
  await page.getByLabel("补记时长（分钟）").fill("5");
  await click("保存");
  assert.equal(await dialog.count(), 1);
  assert.equal(
    await page.locator("dialog .dh-sync-alert").textContent(),
    "时长需在 10 到 1440 分钟之间",
  );
  await page.getByLabel("补记时长（分钟）").fill("30");
  await page.getByLabel("补记日期").fill("2026-12-15");
  await click("保存");
  assert.equal(await dialog.count(), 1);
  assert.equal(await page.locator("dialog .dh-sync-alert").textContent(), "请选择今天或更早的日期");
  await click("取消");
  await dialog.waitFor({ state: "detached" });

  assert.equal(await range(), "12月14日 – 12月20日");
  assert.ok(await btn("下一周").isDisabled());
  await click("上一周");
  assert.equal(await range(), "12月7日 – 12月13日");
  assert.ok(await btn("下一周").isEnabled());
  const cell = page.locator('.dh-habits .dh-mark:enabled[data-stage="0"]').first();
  const label = (await cell.getAttribute("aria-label")).replace("未完成", "已完成");
  await cell.click();
  const marked = page.locator('.dh-habits .dh-mark[aria-label="' + label + '"]');
  await marked.waitFor();
  assert.equal(await marked.getAttribute("data-stage"), "2");
  await click("本周");
  assert.equal(await range(), "12月14日 – 12月20日");
  assert.equal(await btn("本周").count(), 0);
  await click("上一周");
  assert.equal(await range(), "12月7日 – 12月13日");
  assert.equal(await marked.getAttribute("data-stage"), "2");
  assert.equal(await marked.getAttribute("aria-pressed"), "true");

  await page.selectOption("#device", "android");
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const offsets = await page.evaluate(() =>
      Array.from(document.querySelectorAll(".dh-host,.dh-card,.dh-heading,.dh-page"))
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className),
    );
    assert.deepEqual(offsets, [], String(width));
  }
  assert.deepEqual(errors, []);
  console.log("Passed backfill dialog validation, week navigation, backdated check-in and layout.");
} finally {
  await browser.close();
}
