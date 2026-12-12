import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const browser = await chromium.launch({ channel: process.env.BROWSER || "chrome", headless: true });
const url = pathToFileURL(resolve("dist/Daylight.html")).href + "#test-sync";
try {
  const errors = [];
  for (const [look, width] of [
    ["mac", 1040],
    ["android", 320],
    ["windows", 880],
  ]) {
    const p = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: look === "android" });
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(4000);
    await p.clock.install({ time: new Date(2025, 1, 28, 23, 50) });
    await p.goto(url);
    await p.locator(".dh-clock").waitFor();
    await p.selectOption("#device", look);
    const button = (name) => p.getByRole("button", { name, exact: true });
    const click = (name) => (look === "android" ? button(name).tap() : button(name).click());
    const input = p.getByLabel("新待办", { exact: true });
    const add = async (text) => {
      await input.fill(text);
      await input.press("Enter");
    };
    const text = () => p.locator(".dh-task-text").allTextContents();
    await add("   ");
    assert.deepEqual(await text(), []);
    await add("昨天");
    await click("完成 昨天");
    await input.fill("明天还要做");
    await click("添加待办");
    const edit = async (name) => {
      const target = button(name);
      if (look !== "android") return target.click();
      await target.tap();
      assert.equal(await target.getAttribute("aria-expanded"), "true");
      await target.dispatchEvent("pointerdown", { pointerType: "touch", button: 0 });
      await p.clock.fastForward(550);
      await target.dispatchEvent("pointerup", { pointerType: "touch" });
    };
    await edit("明天还要做");
    await p.getByLabel("待办标题").fill("未完成");
    await click("保存");
    await add("删除测试");
    await edit("删除测试");
    await click("删除");
    await click("确认删除");
    assert.deepEqual(await text(), ["未完成", "昨天"]);
    await p.clock.fastForward(15 * 60000);
    await add("今天");
    await click("完成 今天");
    await click("撤销完成 今天");
    await click("完成 今天");
    await p.clock.fastForward(5 * 3600000 + 54 * 60000);
    assert.equal((await text()).length, 3);
    await input.fill("留住输入中的文字");
    await p.clock.fastForward(61000);
    assert.deepEqual(await text(), ["未完成", "今天"]);
    assert.equal(await input.inputValue(), "留住输入中的文字");
    assert(await input.evaluate((el) => el === document.activeElement));
    await add("这是一条很长的待办".repeat(24));
    assert(
      await p.evaluate(() =>
        [...document.querySelectorAll(".dh-task-list,.dh-task,.dh-compose,.dh-timer,.dh-host")].every(
          (e) => e.scrollWidth <= e.clientWidth + 1,
        ),
      ),
    );
    const animations = () =>
      p.evaluate(() => {
        const run = (selector, part) => {
          document.querySelector(selector).click();
          return document
            .querySelector(part)
            .getAnimations()
            .map((a) => a.effect.getTiming().duration);
        };
        return [
          run('.dh-segment button[aria-label="正计时"]', ".dh-thumb"),
          (document.querySelector(".dh-review-trigger")?.click(),
          run('[aria-label="上个月"]', ".dh-grid:not(.dh-leaving)")),
        ];
      });
    const [timer, calendar] = await animations();
    assert.equal(timer[0], { windows: 245, mac: 380, android: 320 }[look]);
    assert.equal(calendar[0], timer[0]);
    const height = await p.locator(".dh-calendar").evaluate((el) => el.offsetHeight);
    await click("上个月");
    assert.equal(await p.locator(".dh-calendar").evaluate((el) => el.offsetHeight), height);
    await click("下个月");
    await p.locator(".dh-today").click();
    await p.waitForFunction(() => !document.querySelector(".dh-leaving"));
    assert.equal(await p.locator(".dh-clock").textContent(), "00:00");
    assert.equal(
      await p.locator(".dh-date[aria-pressed=true]").getAttribute("aria-label"),
      "2025-03-01",
    );
    assert.ok(await button("2025-03-02").isDisabled());
    await click("上个月");
    await click("2025-02-05");
    await p.waitForFunction(() => !document.querySelector(".dh-date-marker"));
    if (look === "android") {
      await click("关闭");
      await p.locator("dialog").waitFor({ state: "detached" });
    }
    await click("休息");
    await click("番茄钟");
    await p.waitForFunction(() => !document.querySelector(".dh-leaving"));
    assert.equal(await p.locator(".dh-clock").textContent(), "25:00");
    await p.emulateMedia({ reducedMotion: "reduce" });
    assert.deepEqual(await animations(), [[], []]);
    assert.equal(await p.locator(".dh-leaving").count(), 0);
    console.log(
      look,
      "todo flows, morning rollover, IME draft, rapid transitions and reduced motion passed",
    );
    await p.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
