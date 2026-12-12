import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: process.env.BROWSER || "chrome", headless: true });
try {
  const desktop = await browser.newPage({ viewport: { width: 1060, height: 920 } });
  const phone = await browser.newPage({
    viewport: { width: 390, height: 820 },
    hasTouch: true,
    isMobile: true,
  });
  const devices = [desktop, phone],
    errors = [];
  const click = (p, name) => p.getByRole("button", { name, exact: true }).click();
  const timer = (p) => p.locator(".dh-clock").textContent();
  const summary = (p) => p.locator(".dh-summary").textContent();
  async function advance(ms) {
    await Promise.all(devices.map((p) => p.clock.fastForward(ms)));
  }
  async function sync(src, dst) {
    const data = await src.evaluate(() => Array.from(window.testVault.files));
    assert(data.length > 0);
    await dst.evaluate((data) => {
      for (const [path, text] of data) window.testVault.files.set(path, text);
      document.dispatchEvent(new Event("visibilitychange"));
    }, data);
  }
  for (const p of devices) {
    p.setDefaultTimeout(5000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.clock.install({ time: new Date(2025, 0, 3, 10) });
    await p.clock.pauseAt(new Date(2025, 0, 3, 10, 1));
    await p.goto(pathToFileURL(resolve("dist/Daylight.html")).href + "#test-sync");
    await p.locator(".dh-clock").waitFor();
  }
  const files = (p) => p.evaluate(() => Array.from(window.testVault.files));
  assert.deepEqual(await files(desktop), []);
  await click(desktop, "看板");
  assert.match(await desktop.locator(".dh-blank").textContent(), /没有专注/);
  await click(desktop, "周视图");
  await click(desktop, "开始专注");
  await advance(4 * 60000);
  await click(desktop, "暂停");
  await advance(7 * 60000);
  await desktop.reload();
  await desktop.locator(".dh-clock").waitFor();
  assert.equal(await timer(desktop), "21:00");
  await click(desktop, "继续");
  await advance(6 * 60000);
  assert.deepEqual(await files(desktop), []);
  assert.equal(await timer(phone), "25:00");
  assert.equal(await timer(desktop), "15:00");
  await click(desktop, "结束并保存");
  const first = await files(desktop);
  assert.equal(first.length, 1);
  assert(!/phase|start|limit|city|settings/.test(first[0][1]));
  await click(phone, "正计时");
  await click(phone, "开始专注");
  await sync(desktop, phone);
  await sync(desktop, phone);
  await advance(12000);
  assert.equal(await timer(phone), "00:12");
  for (const p of devices) assert.match(await summary(p), /10 分钟/);
  await click(phone, "结束并保存");
  assert.deepEqual(await files(phone), first);
  await click(desktop, "开始专注");
  await advance(599999);
  await click(desktop, "结束并保存");
  assert.deepEqual(await files(desktop), first);
  await click(desktop, "开始专注");
  await advance(26 * 60000);
  await click(desktop, "添加习惯");
  await desktop.getByLabel("习惯名称").fill("散步");
  await click(desktop, "保存");
  await click(desktop, "散步 2025-01-03 待完成");
  await sync(desktop, phone);
  for (const p of devices) {
    assert.match(await summary(p), /35 分钟/);
    await click(p, "看板");
    assert.match(await p.locator(".dh-all").textContent(), /35 分钟/);
    assert.match(await p.locator(".dh-stat-row").last().textContent(), /散步.*1 天/);
    assert.equal(await p.locator(".dh-heat-cell").count(), 365);
  }
  assert.equal(await timer(phone), "00:00");
  assert.equal(await timer(desktop), "05:00");
  await click(phone, "周视图");
  await click(phone, "散步 2025-01-03 已完成");
  await sync(phone, desktop);
  assert.match(await desktop.locator(".dh-stat-row").last().textContent(), /散步.*0 天/);
  assert.deepEqual(errors, []);
  console.log(
    "Two independent clocks, zero writes during focus, history-only transfer, graph reconstruction and undo passed.",
  );
} finally {
  await browser.close();
}
