import { chromium, devices } from "playwright-core";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const b = await chromium.launch({ channel: process.env.BROWSER || "chrome", headless: true });
try {
  for (const width of [320, 360, 412]) {
    const p = await b.newPage({
      ...devices["Pixel 7"],
      viewport: { width, height: 840 },
      locale: "zh-CN",
    });
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.clock.install();
    await p.goto(pathToFileURL(resolve("dist/Daylight.html")).href);
    await p.locator(".dh-android").waitFor();
    const tap = (name) => p.getByRole("button", { name, exact: true }).tap();
    const noScroll = async () =>
      assert.equal(
        await p.evaluate(() =>
          [...document.querySelectorAll(".dh-page,.dh-host,.dh-card,.dh-week,.dh-board,dialog")].every(
            (e) => e.scrollWidth <= e.clientWidth + 1,
          ),
        ),
        true,
      );
    await noScroll();
    await tap("添加习惯");
    await p.getByLabel("习惯名称").fill("晨间散步与每日阅读·很长的习惯名称测试");
    await noScroll();
    await tap("保存");
    // Obsidian's floating toolbar can cover the bottom of the scroll view.
    const clearance = await p.locator(".dh-host").evaluate((host) => {
      const height = host.style.height;
      host.style.height = "600px";
      host.scrollTop = host.scrollHeight;
      const gap =
        host.getBoundingClientRect().bottom - host.querySelector(".dh-habits").getBoundingClientRect().bottom;
      host.style.height = height;
      return gap;
    });
    assert.ok(clearance >= 80, `Only ${clearance}px below habits at ${width}px`);
    await tap("看板");
    await noScroll();
    await tap("近 7 天");
    await p.getByLabel("热力图指标").selectOption("marks");
    await p.locator(".dh-heat-cell").last().tap();
    await noScroll();
    await p
      .locator(".dh-habits")
      .screenshot({ path: "dist/phone-" + width + ".png", animations: "disabled" });
    await tap("周视图");
    await noScroll();
    const longName = "晨间散步与每日阅读·很长的习惯名称测试";
    await tap("编辑习惯 · " + longName);
    await noScroll();
    await tap("归档");
    await tap("主页设置");
    await noScroll();
    await tap("永久删除 " + longName);
    await noScroll();
    assert.match(await p.locator("dialog").last().textContent(), /已归档/);
    await tap("确认永久删除");
    assert.equal(await p.locator(".dh-archived").count(), 0);
    await tap("关闭");
    await tap("开始专注");
    await p.clock.fastForward(20000);
    await tap("暂停");
    const paused = await p.locator(".dh-clock").textContent();
    await p.clock.fastForward(30000);
    assert.equal(await p.locator(".dh-clock").textContent(), paused);
    await tap("继续");
    await p.clock.fastForward(26 * 60000);
    assert.equal(await p.locator(".dh-clock").textContent(), "05:00");
    await p.setViewportSize({ width: 840, height: width });
    await tap("深色");
    await noScroll();
    assert.deepEqual(errors, []);
    console.log("Touch, modal, long labels, board, auto-completion and rotation passed", width);
    await p.close();
  }
} finally {
  await b.close();
}
