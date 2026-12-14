import { chromium } from "playwright-core";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const b = await chromium.launch({ channel: process.env.BROWSER || "chrome" });
try {
  const p = await b.newPage({
    offline: true,
    viewport: { width: 390, height: 800 },
    hasTouch: true,
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.clock.install({ time: new Date(2026, 11, 31, 23, 58) });
  await p.goto(pathToFileURL("dist/Daylight.html").href + "#test-sync");
  await p.locator(".dh-clock").waitFor();
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  // The memo, year picker and preview can overlap until their close events run.
  const closed = () => p.waitForFunction(() => !document.querySelector("dialog"));
  const save = async () => {
    await click("保存");
    await closed();
  };
  const files = () => p.evaluate(() => Object.fromEntries(window.testVault.files));
  const images = () => p.evaluate(() => [...window.testVault.images.keys()]);
  const start = "00_Inbox/灵感速记-2026.md",
    end = "00_Inbox/灵感速记-2027.md";
  const field = p.getByLabel("速记内容");
  await click("灵感速记");
  await field.fill("上一年");
  await save();
  assert.match((await files())[start], /上一年/);
  await click("灵感速记");
  await field.fill("跨年保存");
  await p.clock.fastForward(180000);
  await save();
  assert.match((await files())[end], /跨年保存/);
  await click("灵感速记");
  const prior = p.locator(".dh-memo-row").filter({ hasText: "上一年" });
  await prior.locator("button[aria-label='灵感操作']").click();
  await prior.getByRole("button", { name: "编辑", exact: true }).click();
  await field.fill("旧年修订");
  await save();
  assert.match((await files())[start], /旧年修订/);
  assert.doesNotMatch((await files())[end], /旧年修订/);
  await click("灵感速记");
  await click("查看全部");
  await click("灵感速记-2026.md");
  assert.match(await p.locator(".dh-md-preview").innerText(), /旧年修订/);
  await p.keyboard.press("Escape");
  await closed();
  await click("灵感速记");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const large = async () =>
    p
      .locator("input[type=file]")
      .setInputFiles({
        name: "large.png",
        mimeType: "image/png",
        buffer: Buffer.concat([png, Buffer.alloc(5000000)]),
      });
  await large();
  await click("取消");
  assert.equal((await images()).length, 0);
  await large();
  await click("压缩副本");
  await p.locator(".dh-attachments img").waitFor({ state: "attached" });
  assert.match((await images())[0], /附件\/2027-01\/[a-f0-9]{24}\.webp$/);
  await save();
  assert.match((await files())[end], /附件\/2027-01/);
  await p.selectOption("#simulate", "files");
  const info = p.locator(".file-demo");
  assert.match(await info.innerText(), /灵感速记-2026/);
  assert.ok(await info.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  assert.deepEqual(errors, []);
  console.log(
    "Year rollover, source-aware edits, attachment cancellation, WebP and storage preview passed.",
  );
} finally {
  await b.close();
}
