import { test } from "node:test";
import assert from "node:assert/strict";
import { memos, writeMemo, validMemoPath, validAttachmentPath } from "../src/memo-format.ts";
const a = "1".repeat(24),
  b = "2".repeat(24),
  c = "3".repeat(24);
const now = new Date(2026, 11, 12, 9, 15);
test("memo directory is vault-relative and Markdown only", () => {
  for (const p of ["中文.md", "00_Inbox/灵感速记.md"]) assert.ok(validMemoPath(p));
  for (const p of [
    "/a.md",
    "b.txt",
    "../bad.md",
    "a/../../a.md",
    ".obsidian/n.md",
    "D:\\a.md",
    "x//b.md",
  ])
    assert.ok(!validMemoPath(p));
});
test("attachment directory allows empty and folder paths without Markdown suffix", () => {
  for (const p of ["", "Assets", "00_Inbox/附件", "a.md"]) assert.ok(validAttachmentPath(p));
  for (const p of [".hidden", "/Assets", "a//b", "../up", "D:\\a", "a/", ".obsidian/x", " x "])
    assert.ok(!validAttachmentPath(p));
});
test("memo insert, edit and removal preserve unrelated Markdown and reject stale edits", () => {
  const intro = "# 随手记\n\n外部内容 [[双链]]";
  const note = "## 标题\n第二行\n\n![[附件/图.png]] #灵感";
  let raw = writeMemo(intro, a, note, undefined, now);
  raw = writeMemo(raw, b, "同天", undefined, now);
  raw = writeMemo(raw, c, "次日", undefined, new Date(2026, 11, 13, 10, 5));
  assert.ok(raw.startsWith(intro));
  assert.equal(raw.match(/^## 2026-12-12$/gm).length, 1);
  raw = raw.replaceAll("\n", "\r\n");
  const entries = memos(raw);
  assert.deepEqual(
    entries.map((e) => e.text),
    ["次日", "同天", note],
  );
  const edited = writeMemo(raw, a, "$& 优化 $1", entries[2]);
  assert.equal(memos(edited)[2].text, "$& 优化 $1");
  assert.throws(() => writeMemo(edited, a, "", entries[2]));
  assert.deepEqual(
    memos(writeMemo(edited, b, "", entries[1])).map((e) => e.text),
    ["次日", "$& 优化 $1"],
  );
});
