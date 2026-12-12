import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const b = await chromium.launch({ channel: process.env.BROWSER || "chrome" });
try {
  for (const [look, width] of [
    ["android", 320],
    ["android", 390],
    ["windows", 1060],
    ["mac", 860],
  ]) {
    const android = look === "android";
    const p = await b.newPage({
      viewport: { width, height: 844 },
      hasTouch: android,
      reducedMotion: width === 320 ? "reduce" : "no-preference",
    });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(4000);
    await p.clock.install({ time: new Date(2026, 11, 13, 23, 59, 5) });
    await p.goto(pathToFileURL("dist/Daylight.html").href);
    await p.locator(".dh-clock").waitFor();
    await p.selectOption("#device", look);
    const button = (name) => p.getByRole("button", { name, exact: true });
    const click = (name) => (android ? button(name).tap() : button(name).click());
    const closed = () => p.locator("dialog").waitFor({ state: "detached" });
    const current = () => p.locator(".dh-week [aria-current=date]").textContent();
    const selected = () =>
      p.locator(".dh-grid:not(.dh-leaving) [aria-pressed=true]").getAttribute("aria-label");
    const backfill = p.locator('.dh-mark[aria-label^="运动 2026-12-07"]');
    assert.equal(await current(), "日");
    assert.equal(await p.locator(".dh-week button.dh-col").count(), 0);
    if (android) {
      assert.equal(await p.locator(".dh-calendar").count(), 0);
      assert.ok(await p.locator(".dh-habits").evaluate((el) => el.getBoundingClientRect().top < 700));
      await click("查看日历");
      assert.equal(await selected(), "2026-12-13");
      assert.ok(await p.locator("dialog").evaluate((el) => el.scrollWidth <= el.clientWidth));
      await p.locator(".dh-month-viewport").evaluate((el) => {
        const point = (x) => new Touch({ identifier: 0, target: el, clientX: x, clientY: 124 });
        el.dispatchEvent(new TouchEvent("touchstart", { touches: [point(36)] }));
        el.dispatchEvent(new TouchEvent("touchend", { changedTouches: [point(177)] }));
      });
      assert.equal(await selected(), "2026-11-13");
      const grip = await p.locator(".dh-sheet-grip").boundingBox();
      await p.mouse.move(grip.x + 55, grip.y + 14);
      await p.mouse.down();
      await p.mouse.move(grip.x + 55, grip.y + 130, { steps: 4 });
      await p.mouse.up();
      await closed();
      await click("查看日历");
      assert.equal(await selected(), "2026-12-13");
      await click("2026-12-06");
      assert.match(await p.locator(".dh-summary").innerText(), /12月6日/);
      await click("关闭");
      await closed();
    } else {
      await click("2026-12-06");
    }
    await backfill.click();
    assert.equal(await current(), "日");
    if (!android) assert.equal(await selected(), "2026-12-06");
    if (android) await click("查看日历");
    await click("上个月");
    await p.clock.fastForward(60000);
    assert.equal(await current(), "一");
    assert.equal(await backfill.count(), 0);
    assert.equal(await p.locator(".dh-mark:enabled").count(), 3);
    assert.match(await selected(), /^2026-11-/);
    await click("今天");
    assert.equal(await selected(), "2026-12-14");
    assert.ok(await button("下个月").isDisabled());
    assert.deepEqual(errors, []);
    console.log(look, width, "read-only history, current week and Monday rollover passed");
    await p.close();
  }
} finally {
  await b.close();
}
