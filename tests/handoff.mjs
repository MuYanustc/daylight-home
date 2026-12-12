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
  const summary = async (p) => {
    if (p === phone) await click(p, "查看日历");
    const text = await p.locator(".dh-summary").textContent();
    if (p === phone) {
      await click(p, "关闭");
      await p.locator("dialog").waitFor({ state: "detached" });
    }
    return text;
  };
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
  const mountExplorer = async (p) => {
    await p.evaluate(() => {
      const pane = document.createElement("aside");
      pane.dataset.type = "file-explorer";
      pane.innerHTML = '<div class="nav-files-container"></div>';
      const tree = pane.firstElementChild;
      for (const path of ["Daylight", "Notes/Daylight", "Daylight Archive", "daylight"]) {
        const folder = document.createElement("div");
        folder.className = "tree-item nav-folder";
        folder.innerHTML =
          '<div class="tree-item-self nav-folder-title"><span>▾</span><span class="tree-item-inner"></span></div><div class="tree-item-children nav-folder-children">child</div>';
        folder.firstElementChild.dataset.path = path;
        folder.querySelector(".tree-item-inner").textContent = path;
        tree.append(folder);
      }
      const other = pane.cloneNode(true);
      other.dataset.type = "other";
      document.body.append(pane, other);
      window.dispatchEvent(new Event("mock-layout-change"));
    });
    const rows = p.locator('[data-type="file-explorer"] .nav-folder');
    assert.equal(await rows.count(), 4);
    assert.equal(await rows.first().isVisible(), false);
    assert.equal(await rows.first().locator(".nav-folder-children").isVisible(), false);
    assert.equal(await rows.first().evaluate((el) => el.offsetHeight), 0);
    assert.equal(await p.locator('[data-type="file-explorer"] .nav-folder:visible').count(), 3);
    assert.equal(await p.locator('[data-type="other"] .nav-folder:visible').count(), 4);
    await click(p, "主页设置");
    const hide = p.getByRole("checkbox", { name: "在文件列表中隐藏 Daylight 文件夹" });
    assert(await hide.isChecked());
    await hide.uncheck();
    assert(await rows.first().isVisible());
    await hide.check();
    assert.equal(await rows.first().isVisible(), false);
    await click(p, "关闭");
  };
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
  for (const p of devices) await mountExplorer(p);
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
  await click(desktop, "散步 2025-01-03 未完成");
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
  await click(phone, "散步 2025-01-03 未完成");
  await sync(phone, desktop);
  assert.match(await desktop.locator(".dh-stat-row").last().textContent(), /散步.*1 天/);
  await desktop.getByLabel("热力图指标").selectOption({ label: "散步" });
  await click(phone, "编辑习惯 · 散步");
  await click(phone, "永久删除");
  const confirm = phone.locator("dialog").last();
  assert.match(await confirm.textContent(), /散步.*已完成 1 天/);
  assert.equal(await phone.evaluate(() => document.activeElement?.textContent), "取消");
  const beforeCancel = await files(phone);
  await confirm.getByRole("button", { name: "取消", exact: true }).click();
  assert.deepEqual(await files(phone), beforeCancel);
  await click(phone, "永久删除");
  await click(phone, "确认永久删除");
  assert.equal(await phone.locator(".dh-habit").filter({ hasText: "散步" }).count(), 0);
  await sync(phone, desktop);
  assert.equal(await desktop.locator(".dh-stat-row").filter({ hasText: "散步" }).count(), 0);
  assert.equal(await desktop.getByLabel("热力图指标").inputValue(), "focus");
  assert.match(await desktop.locator(".dh-all").textContent(), /35 分钟/);
  await click(desktop, "周视图");
  await click(desktop, "添加习惯");
  await desktop.getByLabel("习惯名称").fill("散步");
  await click(desktop, "保存");
  await sync(desktop, phone);
  for (const p of devices) {
    assert(await p.getByRole("button", { name: "散步 2025-01-03 未完成", exact: true }).isVisible());
  }
  console.log(
    "Delete confirmation, cancel, sync, chart fallback and independent same-name recreation passed.",
  );
  for (const p of devices) {
    const row = p.locator('[data-type="file-explorer"] .nav-folder').first();
    assert.equal(await row.isVisible(), false);
    const before = await files(p);
    await p.evaluate(() => window.unloadDaylight());
    assert(await row.isVisible());
    assert.deepEqual(await files(p), before);
  }
  console.log(
    "File Explorer hides the entire root folder only, updates immediately, and restores it on unload.",
  );
  // Simulate a killed renderer by booting a fresh page with only its checkpoint.
  const now = Date.now();
  for (const [ms, mode] of [
    [720000, "free"],
    [599000, "focus"],
    [1500000, "focus"],
    [900000, "break"],
  ]) {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.addInitScript(
      ({ now, ms, mode }) => {
        sessionStorage.setItem(
          "daylight-home-timer",
          JSON.stringify({
            session: "b".repeat(24),
            mode,
            parts: {},
            limit: mode === "free" ? 0 : 1500000,
            start: now - 3600000 - ms,
            checkpoint: now - 3600000,
          }),
        );
      },
      { now, ms, mode },
    );
    await page.goto(pathToFileURL(resolve("dist/Daylight.html")).href + "#test-sync");
    await page.locator(".dh-clock").waitFor();
    assert.equal(
      await page.evaluate(() => JSON.parse(sessionStorage.getItem("daylight-home-timer")).start),
      null,
    );
    const records = (await files(page)).flatMap(([, raw]) => JSON.parse(raw).records);
    assert.equal(
      records.flatMap((e) => Object.values(e.parts)).reduce((a, b) => a + b, 0),
      ms < 600000 || mode === "break" ? 0 : ms,
    );
    assert.equal(records.filter((e) => e.round).length, Number(ms === 1500000));
    await page.close();
  }
  const quit = await browser.newPage();
  await quit.clock.install({ time: new Date(2025, 0, 5, 14) });
  await quit.clock.pauseAt(new Date(2025, 0, 5, 14, 1));
  await quit.goto(pathToFileURL(resolve("dist/Daylight.html")).href + "#test-sync");
  await click(quit, "开始专注");
  await quit.clock.fastForward(12 * 60000);
  assert.deepEqual(await files(quit), []);
  const stamp = await quit.evaluate(() => JSON.parse(sessionStorage.getItem("daylight-home-timer")));
  assert.equal(stamp.checkpoint - stamp.start, 720000);
  await quit.evaluate(() => window.unloadDaylight());
  await quit.waitForFunction(() => window.testVault.files.size === 1);
  assert.equal(JSON.parse((await files(quit))[0][1]).records[0].parts["2025-01-05"], 720000);
  console.log("Interrupted focus checkpoint, cutoff, break, completed round and unload passed.");
  assert.deepEqual(errors, []);
  console.log(
    "Two independent clocks, zero writes during focus, history-only transfer, graph reconstruction and undo passed.",
  );
} finally {
  await browser.close();
}
