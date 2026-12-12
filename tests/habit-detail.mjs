import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: process.env.BROWSER || "chrome" });
try {
  for (const [device, width] of [
    ["windows", 1080],
    ["mac", 820],
    ["android", 320],
    ["android", 390],
  ]) {
    const phone = device === "android";
    const p = await browser.newPage({
      viewport: { width, height: width === 320 ? 710 : 900 },
      hasTouch: phone,
      reducedMotion: width === 320 ? "reduce" : "no-preference",
    });
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.clock.install({ time: new Date(2026, 11, 12, 14, 35) });
    await p.goto(pathToFileURL("dist/Daylight.html").href);
    await p.locator(".dh-clock").waitFor();
    await p.selectOption("#device", device);
    if (device === "mac" || width === 390) await p.click("#dark");
    const click = (name) => p.getByRole("button", { name, exact: true }).click();
    const summary = p.locator(".dh-day-habits strong"),
      detail = p.locator(".dh-review-list");
    await p.selectOption("#simulate", "many");
    await detail.waitFor();
    assert.equal(await summary.textContent(), "8 / 12 项");
    assert.equal(await detail.locator(".is-complete li").count(), 8);
    assert.equal(await detail.locator("li").count(), 12);
    assert.ok(
      await detail.evaluate(
        (el) => el.scrollHeight > el.clientHeight && el.scrollWidth === el.clientWidth,
      ),
    );
    assert.ok(
      await detail
        .locator(".dh-review-name")
        .evaluateAll(
          (nodes) =>
            nodes.every((el) => el.scrollWidth <= el.clientWidth + 1) &&
            nodes.some((el) => el.clientHeight > 35),
        ),
    );
    assert.ok(await p.locator(".dh-calendar").evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert.equal(
      await p.locator(".dh-date[aria-current] .dh-habit-line").evaluate((el) => el.style.width),
      "12px",
    );
    assert.equal(await p.locator(".dh-date[aria-current] .dh-focus-line").count(), 1);
    await detail.evaluate((el) => (el.scrollTop = el.scrollHeight));
    assert.ok(
      await detail.evaluate(
        (el) =>
          el.lastElementChild.lastElementChild.lastElementChild.getBoundingClientRect().bottom <=
          el.getBoundingClientRect().bottom + 1,
      ),
    );
    if (phone) {
      await click("2026-12-11");
      assert.equal(await detail.locator("li").count(), 3);
      assert.equal(await detail.evaluate((e) => e.scrollTop), 0);
      await p.keyboard.press("Escape");
      await p.locator("dialog[open]").waitFor();
    } else {
      await p.mouse.click(5, 5);
      await click("2026-12-11");
    }
    assert.equal(await detail.count(), 0);
    assert.match(await summary.textContent(), /\/ 3 项/);
    await click("今天");
    await click("查看习惯明细");
    await detail.waitFor();
    await click(phone ? "查看习惯明细" : "收起明细");
    assert.equal(await detail.count(), 0);
    if (phone) {
      await click("关闭");
      await p.locator("dialog").waitFor({ state: "detached" });
    }
    await click("运动 2026-12-12 未完成");
    if (phone) await click("查看日历");
    assert.equal(await summary.textContent(), "9 / 12 项");
    assert.equal(
      await p.locator(".dh-date[aria-current] .dh-habit-line").evaluate((el) => el.style.width),
      "14px",
    );
    assert.deepEqual(errors, []);
    console.log(device, width, "daily counts, long labels, ratio, scrolling and dismissal passed");
    await p.close();
  }
} finally {
  await browser.close();
}
