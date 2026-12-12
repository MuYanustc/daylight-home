import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const browser = await chromium.launch({ channel: process.env.BROWSER || "chrome" });
const errors = [];
try {
  for (const look of ["windows", "android", "mac"]) {
    const phone = look === "android";
    const p = await browser.newPage({
      viewport: { width: phone ? 320 : 1100, height: 800 },
      hasTouch: phone,
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(3500);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.clock.install({ time: new Date(2026, 11, 12, 10, 0) });
    await p.goto(pathToFileURL("dist/Daylight.html").href);
    await p.locator(".dh-clock").waitFor();
    await p.selectOption("#device", look);
    if (look === "windows") {
      // Switching the desktop preview must also replace the row gesture handlers.
      const task = p.locator(".dh-task-text").first();
      for (const style of ["windows", "android", "mac", "android", "windows"]) {
        await p.mouse.move(0, 0);
        await p.selectOption("#device", style);
        await task.hover();
        if (style === "android") {
          await p.clock.fastForward(400);
          assert.equal(await p.locator(".dh-peek").count(), 0);
          await task.click();
          assert.equal(await task.getAttribute("aria-expanded"), "true");
          assert.equal(await p.locator("dialog").count(), 0);
          await task.click();
          assert.equal(await task.getAttribute("aria-expanded"), "false");
        } else {
          await task.locator(".dh-peek-" + style).waitFor();
        }
      }
      await p.mouse.move(0, 0);
    }
    if (look === "mac") await p.click("#dark");
    const button = (name) => p.getByRole("button", { name, exact: true });
    const click = async (name) => (phone ? button(name).tap() : button(name).click());
    const close = async () => {
      await p.keyboard.press("Escape");
      await closed();
    };
    const closed = () => p.locator("dialog").waitFor({ state: "detached" });
    const card = p.locator(".dh-alert");
    const item = "完成论文初稿",
      other = "阅读一篇文献";
    const start = async (name) => {
      if (!phone) await p.locator(".dh-task").filter({ hasText: name }).hover();
      await click("开始任务 " + name);
    };
    await start(item);
    await start(other);
    assert.match(await p.locator("dialog").innerText(), /不足 10 分钟/);
    await click("取消");
    await closed();
    await click("灵感速记");
    const field = p.getByLabel("速记内容");
    await field.fill("灵感测试");
    await p.clock.fastForward(61000);
    await close();
    await click("灵感速记");
    assert.equal(await field.inputValue(), "灵感测试");
    await field.press(look === "mac" ? "Meta+Enter" : "Control+Enter");
    await closed();
    assert.match(await p.locator(".dh-clock").innerText(), /23:5/);
    await p.clock.fastForward(1441000);
    assert.match(await card.innerText(), /专注完成/);
    assert.equal(await button(item + " 专注时长").innerText(), "1h 50m");
    await card.locator(".dh-primary").click();
    await p.clock.fastForward(302000);
    assert.match(await card.innerText(), /休息结束/);
    await card.locator(".dh-primary").click();
    await button("暂停任务 " + item).waitFor();
    await start(other);
    await click("结束并继续");
    await closed();
    await button("暂停任务 " + other).waitFor();
    await click("设置待办提醒");
    await click("10 分钟后");
    await closed();
    const input = p.getByLabel("新待办", { exact: true });
    await input.fill("提醒用例");
    await input.press("Enter");
    await p.clock.fastForward(602000);
    assert.match(await card.innerText(), /提醒用例/);
    await click("10 分钟后提醒");
    await p.clock.fastForward(602000);
    await click("标记完成");
    await button("撤销完成 提醒用例").waitFor();
    await p.selectOption("#simulate", "missed");
    assert.match(await card.innerText(), /3 条待办/);
    await click("全部延后 10 分钟");
    await p.selectOption("#simulate", "finish");
    await p.selectOption("#simulate", "task");
    assert.equal(await card.count(), 2);
    await card.first().locator(".dh-close").click();
    await click("关闭通知");
    await click("灵感速记");
    const first = p.locator(".dh-memo-row").first();
    const act = async (name) => {
      await first.locator("button[aria-label='灵感操作']").click();
      await first.getByRole("button", { name, exact: true }).click();
    };
    await act("编辑");
    await field.fill("换个思路");
    await click("保存");
    await closed();
    await click("灵感速记");
    await act("转为待办");
    await act("编辑");
    await p.getByLabel("速记标题").fill("研究计划");
    await field.fill("第一行\n第二行");
    await click("保存并待办");
    await closed();
    const linked = p.locator(".dh-task-text").filter({ hasText: "研究计划" });
    await linked.waitFor();
    assert.equal(await p.locator(".dh-task-text").filter({ hasText: "换个思路" }).count(), 0);
    if (phone) await linked.tap();
    else await linked.hover();
    const expanded = linked.locator(phone ? ":scope > .dh-entry-content" : ".dh-peek .dh-entry-content");
    await expanded.waitFor({ state: "visible" });
    assert.equal(await expanded.innerText(), "第一行\n第二行");
    await click("灵感速记");
    await act("转为待办");
    await act("编辑");
    assert.equal(await field.inputValue(), "第一行\n第二行");
    assert.equal(await p.getByLabel("速记标题").inputValue(), "研究计划");
    await click("返回新速记");
    await p.locator("input[type=file]").setInputFiles({
      name: "image.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await p.locator(".dh-attachments img").waitFor({ state: "attached" });
    await click("保存");
    await closed();
    assert.equal(await linked.count(), 1);
    await click("灵感速记");
    await click("查看全部");
    const download = p.waitForEvent("download");
    await click("导出 Markdown");
    const raw = await fs.readFile(await (await download).path(), "utf8");
    assert.match(raw, /研究计划/);
    assert.match(raw, /data:image\/png;base64/);
    await close();
    await click("灵感速记");
    await act("删除");
    await click("确认删除");
    await first.getByText("研究计划").waitFor();
    await close();
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    console.log(look, "focus, reminders, quick memo, image and Markdown export passed");
    await p.close();
  }
} finally {
  await browser.close();
}
