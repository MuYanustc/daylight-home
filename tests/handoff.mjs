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
  const before = await summary(phone);
  await click(desktop, "开始专注");
  await advance(4 * 60000);
  await sync(desktop, phone);
  assert.equal(await timer(phone), "21:00");
  await click(phone, "主页设置");
  assert.match(await phone.locator(".dh-sync").textContent(), /上次操作来自其他设备/);
  await click(phone, "重新读取本地计时文件");
  await click(phone, "关闭");
  await click(phone, "暂停");
  await advance(7 * 60000);
  await sync(phone, desktop);
  assert.equal(await timer(desktop), "21:00");
  await click(desktop, "继续");
  await advance(6 * 60000);
  await sync(desktop, phone);
  assert.equal(await timer(phone), "15:00");
  await click(phone, "结束并保存");
  await sync(phone, desktop);
  await sync(phone, desktop);
  assert.match(before, /1 小时 2 分钟/);
  for (const p of devices) {
    assert.equal(await timer(p), "25:00");
    assert.match(await summary(p), /1 小时 12 分钟/);
  }
  await click(phone, "开始专注");
  await advance(599999);
  await click(phone, "结束并保存");
  await sync(phone, desktop);
  for (const p of devices) assert.match(await summary(p), /1 小时 12 分钟/);
  await click(desktop, "开始专注");
  await advance(3000);
  await sync(desktop, phone);
  await advance(26 * 60000);
  for (const p of devices) {
    assert.equal(await timer(p), "05:00");
    assert.match(await summary(p), /1 小时 37 分钟/);
  }
  assert.deepEqual(errors, []);
  console.log(
    "Desktop and touch browser handoff passed with simulated vault transfer, pause, resume, short session and sleep.",
  );
} finally {
  await browser.close();
}
